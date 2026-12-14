begin;
-- The server validates and prices a complete snapshot. Amounts in costs are integer cents.
create table if not exists public.payroll_months (
 month text primary key check(month ~ '^20[2-9][0-9]-(0[1-9]|1[0-2])$'),
 lines jsonb not null check(jsonb_typeof(lines)='array'),
 costs jsonb not null check(jsonb_typeof(costs)='object'),
 closed boolean not null default false,
 version integer not null default 1,
 updated_by uuid not null references auth.users(id),
 updated_at timestamptz not null default now()
);
create table if not exists public.payroll_links (
 transaction_id uuid primary key references public.cash_transactions(id) on delete cascade,
 month text not null references public.payroll_months(month),
 target text not null,
 amount numeric not null,
 category text not null,
 concept text
);
create index if not exists payroll_links_month on public.payroll_links(month);
create table if not exists public.payroll_events (
 id bigint generated always as identity primary key,
 month text not null, action text not null, snapshot jsonb not null,
 actor_id uuid not null references auth.users(id), created_at timestamptz not null default now()
);
alter table public.payroll_months enable row level security;
alter table public.payroll_links enable row level security;
alter table public.payroll_events enable row level security;
revoke all on public.payroll_months, public.payroll_links, public.payroll_events from public,anon,authenticated;
grant select on public.payroll_months,public.payroll_links to service_role;

-- The partner allocation extension is optional in older installations.
create or replace function public.payroll_has_partner_part(tx uuid) returns boolean
language plpgsql stable set search_path=public,pg_temp as $$
begin
 if to_regclass('public.financial_partner_allocations') is null then return false; end if;
 return exists(select from public.financial_partner_allocations a join public.financial_operations f on f.id=a.operation_id
   where a.cash_transaction_id=tx and a.reversed_at is null and f.status='posted');
end $$;
revoke all on function public.payroll_has_partner_part(uuid) from public,anon,authenticated;
grant execute on function public.payroll_has_partner_part(uuid) to service_role;

-- Resolve links against the live ledger so cancellations and reversals automatically reopen balances.
create or replace view public.payroll_payments with (security_invoker=true) as
with cash as (
 select t.id,coalesce(t.movement_code::text,t.id::text) code,
 (t.created_at at time zone 'America/Argentina/Buenos_Aires')::date as day,
 t.amount,t.concept,t.category,t.employee_id,t.category in ('Sueldos','Eventuales') as payroll,
 o.detail->>'payroll_kind' as kind,
 case when o.detail->>'period' ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then o.detail->>'period' end as period
 from public.cash_transactions t left join public.financial_operations o on o.id=t.operation_id
 where t.type='egreso' and t.currency='ARS' and upper(t.business_unit)='ZONO' and t.amount>0
 and t.category in ('Sueldos','Eventuales','Impuestos','IIGG','Gastos Operativos')
 and t.reversal_of_transaction_id is null and (t.operation_id is null or o.status='posted')
 and not exists(select from public.cash_transactions r where r.reversal_of_transaction_id=t.id)
 and not public.payroll_has_partner_part(t.id)
), resolved as (
 select c.*,coalesce(c.period,l.month,to_char(c.day,'YYYY-MM')) as month,
 case when c.payroll and c.period is not null and c.employee_id is not null then c.employee_id::text
      else l.target end as candidate, l.transaction_id is not null as manual
 from cash c left join public.payroll_links l on l.transaction_id=c.id
 and l.amount=c.amount and l.category=c.category and l.concept is not distinct from c.concept
 and (c.period is null or c.period=l.month)
 and (c.employee_id is null or c.employee_id::text=l.target)
 and not (c.payroll and c.period is not null and c.employee_id is not null)
)
select r.*,m.closed,
 case when exists(select from jsonb_array_elements(m.lines) item
   where item->>'key'=r.candidate and (r.payroll or item->>'kind' not in ('Mensual','Eventual')))
 then r.candidate end as target
from resolved r left join public.payroll_months m on m.month=r.month;
revoke all on public.payroll_payments from public,anon,authenticated;
grant select on public.payroll_payments to service_role;

create or replace function public.save_payroll_month(p_actor uuid,p_month text,p_version integer,p_action text,p_payload jsonb)
returns integer language plpgsql security definer set search_path=public,pg_temp as $$
declare
 old_month payroll_months;
 saved payroll_months;
 tx uuid;
 dest text;
 payment payroll_payments;
begin
 if not can_manage_financial_operations(p_actor) then raise exception 'Sin permiso' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('payroll:'||p_month,0));
 select * into old_month from payroll_months where month=p_month for update;
 if coalesce(old_month.version,0) is distinct from p_version then
   raise exception 'La liquidación cambió. Actualizá antes de continuar.' using errcode='40001';
 end if;
 if p_action in ('save','close') then
   if old_month.closed then raise exception 'Reabrí el período antes de modificarlo.'; end if;
   if p_action='close' and jsonb_array_length(p_payload->'lines')=0 then raise exception 'La nómina está vacía.'; end if;
   if exists(select from payroll_links l where l.month=p_month and not exists(
     select from jsonb_array_elements(p_payload->'lines') x where x->>'key'=l.target)) then
     raise exception 'Desvinculá los pagos manuales antes de quitar la fila.';
   end if;
   insert into payroll_months(month,lines,costs,closed,updated_by)
   values(p_month,p_payload->'lines',p_payload->'costs',p_action='close',p_actor)
   on conflict(month) do update set lines=excluded.lines,costs=excluded.costs,closed=excluded.closed,
   version=payroll_months.version+1,updated_by=p_actor,updated_at=now() returning * into saved;
 elsif old_month.month is not null and p_action in ('reopen','link','unlink') then
   if p_action='reopen' then
     if not old_month.closed then raise exception 'El período ya está abierto.'; end if;
   else
     tx:=(p_payload->>'id')::uuid;
     dest:=p_payload->>'target';
     perform 1 from cash_transactions where id=tx for update;
     if p_action='unlink' then
       delete from payroll_links where transaction_id=tx and month=p_month;
       if not found then raise exception 'No existe el vínculo manual.'; end if;
     else
       select * into payment from payroll_payments where id=tx;
       if not found or payment.target is not null or payment.amount is distinct from (p_payload->>'amount')::numeric
          or (payment.period is not null and payment.period<>p_month)
          or (payment.employee_id is not null and payment.employee_id::text<>dest)
          or not exists(select from jsonb_array_elements(old_month.lines) x where x->>'key'=dest
             and (payment.payroll or x->>'kind' not in ('Mensual','Eventual'))) then
         raise exception 'Movimiento incompatible, modificado o ya aplicado.';
       end if;
       insert into payroll_links(transaction_id,month,target,amount,category,concept)
       values(tx,p_month,dest,payment.amount,payment.category,payment.concept);
     end if;
   end if;
   update payroll_months set version=version+1,closed=case when p_action='reopen' then false else closed end,
     updated_by=p_actor,updated_at=now() where month=p_month returning * into saved;
 else raise exception 'Guardá el período antes de continuar.';
 end if;
 insert into payroll_events(month,action,snapshot,actor_id)
 values(p_month,p_action,jsonb_build_object('month',to_jsonb(saved),'links',
   (select jsonb_agg(to_jsonb(l)) from payroll_links l where l.month=p_month)),p_actor);
 return saved.version;
end $$;
revoke all on function public.save_payroll_month(uuid,text,integer,text,jsonb) from public,anon,authenticated;
grant execute on function public.save_payroll_month(uuid,text,integer,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
