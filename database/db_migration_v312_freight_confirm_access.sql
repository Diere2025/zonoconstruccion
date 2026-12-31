-- INC-5562: Allow Treasury / Administration users with financial operations permission
-- (can_manage_financial_operations) to confirm freight service costs in addition to logistics planners.
begin;

create or replace function public.confirm_logistics_payment_task(
  p_actor uuid,
  p_dispatch uuid,
  p_version integer,
  p_fee jsonb,
  p_summary text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  plan logistics_dispatch_plans%rowtype;
  old logistics_dispatch_liquidations%rowtype;
  recipient uuid;
  sector uuid;
  result jsonb;
  previous_claim text;
  code text;
  computed numeric;
begin
  if not (public.can_plan_logistics(p_actor) or public.can_manage_financial_operations(p_actor)) then
    raise exception 'Sin permiso para confirmar logística' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('sync_logistics_dispatch_links'));
  select * into plan from logistics_dispatch_plans where dispatch_id=p_dispatch for update;
  if not found or plan.status not in ('in_progress','completed') or coalesce((plan.planned->>'historicalImport')::boolean,false) then
    raise exception 'La tarea requiere una salida del ERP en recorrido o cerrada';
  end if;
  if plan.version is distinct from p_version then
    raise exception 'La salida cambió. Actualizá.' using errcode='40001';
  end if;
  computed=(p_fee->>'base')::numeric+coalesce((select sum((a->>'amount')::numeric) from jsonb_array_elements(coalesce(p_fee->'additions','[]'::jsonb)) a),0);
  if p_fee->>'status' is distinct from 'ready' or (p_fee->>'total')::numeric is distinct from computed or computed<=0 or computed>100000000 or length(p_summary)<10 then
    raise exception 'Importe o resumen inválido';
  end if;
  select * into old from logistics_dispatch_liquidations where dispatch_id=p_dispatch;
  if found then
    if old.total is distinct from computed or (old.fee-'approvedAt'-'dispatchId'-'version') is distinct from (p_fee-'approvedAt'-'dispatchId'-'version') then
      raise exception 'Ya existe un importe confirmado para esta salida';
    end if;
    return jsonb_build_object('ticketId',old.support_ticket_id,'replayed',true);
  end if;
  if exists(
    select 1 from logistics_dispatch_movements l
    join cash_transactions t on t.id=l.transaction_id
    where l.dispatch_id=p_dispatch and t.type='egreso' and t.currency='ARS' and t.amount>0 and t.reversal_of_transaction_id is null
      and not exists(select 1 from cash_transactions r where r.reversal_of_transaction_id=t.id)
      and (l.purpose='freight_fee' or lower(trim(t.category))='servicio de flete' or lower(trim(t.sub_category))='servicio de flete')
  ) then
    raise exception 'La salida ya tiene pagos: revisar su liquidación antes de crear otra tarea';
  end if;
  result=public.ensure_logistics_review_task(p_actor,p_dispatch);
  insert into logistics_dispatch_liquidations(dispatch_id,total,fee,support_ticket_id,approved_by)
  values(p_dispatch,computed,p_fee,(result->>'id')::uuid,p_actor);
  return jsonb_build_object('ticketId',result->>'id','replayed',false);
end;
$function$;

notify pgrst, 'reload schema';

commit;
