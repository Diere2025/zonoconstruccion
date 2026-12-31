-- Fix sync_mp_reserve_ledger & mp_reserve_transfer_candidates:
-- 1) 'MP - Intereses Ganados' belongs to category 'Intereses ganados' (not 'Inversiones').
--    Since v302, any new reserve yield row raised "query returned no rows" and rolled back capture_mp_reserve_web.
-- 2) Allow same-minute K-to-K bijection in mp_reserve_transfer_candidates even when one of the
--    zero-sum 'Movimiento desconocido' pairs lacked a counterparty_name ('Reserva ...').
begin;

create or replace function public.mp_reserve_transfer_candidates(p_mp text)
returns table(reserve_row_id uuid, bank_capture_id uuid)
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
 with valid_ops as materialized (
  select
   x.operation_id,
   min(x.occurred_at) as occurred_at,
   max(abs(x.amount)) as abs_amount
  from public.mp_bank_web_rows x
  where x.mp_account_id = p_mp
  group by x.operation_id
  having count(*) = 2
   and sum(x.amount) = 0
   and min(x.occurred_at) = max(x.occurred_at)
 ),
 pairs as (
  select r.id as reserve_row_id, w.id as bank_capture_id, w.operation_id
  from public.mp_reserve_web_rows r
  join public.mp_reserve_accounts cfg
   on cfg.mp_account_id = r.mp_account_id
   and cfg.reserve_id = r.reserve_id
   and cfg.enabled
  join public.mp_bank_web_rows w
   on w.mp_account_id = r.mp_account_id
   and w.amount = r.amount
   and w.occurred_at between r.occurred_at - interval '2 minutes' and r.occurred_at + interval '2 minutes'
  join valid_ops vo on vo.operation_id = w.operation_id
  where r.mp_account_id = p_mp
   and r.kind in ('deposit', 'withdrawal')
   and (r.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date >= cfg.history_from
 ),
 unique_pairs as (
  select
   reserve_row_id,
   bank_capture_id,
   operation_id,
   count(*) over (partition by reserve_row_id) as reserve_matches,
   count(*) over (partition by operation_id) as operation_matches
  from pairs
 ),
 direct_matches as (
  select reserve_row_id, bank_capture_id, operation_id
  from unique_pairs
  where reserve_matches = 1 and operation_matches = 1
 ),
 unlinked_res as (
  select
   r.id as reserve_row_id,
   r.reserve_id,
   r.occurred_at,
   abs(r.amount) as abs_amount,
   r.amount,
   row_number() over (partition by r.reserve_id, r.occurred_at, abs(r.amount) order by r.kind, r.occurrence, r.id) as rn,
   count(*) over (partition by r.reserve_id, r.occurred_at, abs(r.amount)) as res_cnt
  from public.mp_reserve_web_rows r
  join public.mp_reserve_accounts cfg
   on cfg.mp_account_id = r.mp_account_id
   and cfg.reserve_id = r.reserve_id
   and cfg.enabled
  where r.mp_account_id = p_mp
   and r.kind in ('deposit', 'withdrawal')
   and (r.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date >= cfg.history_from
   and not exists (select 1 from public.mp_reserve_ledger_links l where l.reserve_row_id = r.id)
   and not exists (select 1 from direct_matches dm where dm.reserve_row_id = r.id)
 ),
 unlinked_ops as (
  select
   vo.operation_id,
   vo.occurred_at,
   vo.abs_amount,
   row_number() over (partition by vo.occurred_at, vo.abs_amount order by vo.operation_id) as rn,
   count(*) over (partition by vo.occurred_at, vo.abs_amount) as op_cnt
  from valid_ops vo
  where exists (
    select 1
    from public.mp_bank_web_rows w
    where w.mp_account_id = p_mp
     and w.operation_id = vo.operation_id
     and (w.operation_kind = 'reserve_transfer' or w.description = 'Movimiento desconocido')
   )
   and not exists (select 1 from direct_matches dm where dm.operation_id = vo.operation_id)
   and not exists (
    select 1
    from public.mp_bank_web_rows w
    join public.bank_entry_ledger_links l on l.entry_id = coalesce(w.statement_entry_id, w.prepared_entry_id)
    join public.mp_reserve_ledger_links rl
     on rl.cash_transaction_id = l.cash_transaction_id
     or rl.counterpart_transaction_id = l.cash_transaction_id
    where w.mp_account_id = p_mp
     and w.operation_id = vo.operation_id
   )
 ),
 same_minute_bijection as (
  select ur.reserve_row_id, w.id as bank_capture_id
  from unlinked_res ur
  join unlinked_ops uo
   on uo.occurred_at = ur.occurred_at
   and uo.abs_amount = ur.abs_amount
   and uo.op_cnt = ur.res_cnt
   and uo.rn = ur.rn
  join public.mp_bank_web_rows w
   on w.mp_account_id = p_mp
   and w.operation_id = uo.operation_id
   and w.amount = ur.amount
   and w.occurred_at = ur.occurred_at
  where ur.res_cnt > 1
 )
 select reserve_row_id, bank_capture_id from direct_matches
 union all
 select reserve_row_id, bank_capture_id from same_minute_bijection;
$function$;

create or replace function public.sync_mp_reserve_ledger(p_mp text)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
 cfg public.mp_reserve_accounts;
 r public.mp_reserve_web_rows;
 t public.cash_transactions;
 c public.financial_concepts;
 n integer;
 bid uuid;
 tx uuid;
 peer uuid;
 op uuid;
 changed integer := 0;
 candidate_map jsonb := '{}'::jsonb;
 duplicate_ids uuid[];
begin
 perform pg_advisory_xact_lock(hashtextextended('bank_statement_commit', 0));
 perform public.mark_mp_bank_reserve_pairs(p_mp);

 select coalesce(jsonb_object_agg(candidate.reserve_row_id::text, candidate.bank_capture_id::text), '{}'::jsonb)
 into candidate_map
 from public.mp_reserve_transfer_candidates(p_mp) candidate;

 select coalesce(array_agg(d.id), '{}'::uuid[])
 into duplicate_ids
 from (
  select x.id, count(*) over (partition by x.reserve_id, x.kind, x.amount, x.occurred_at) as cnt
  from public.mp_reserve_web_rows x
  where x.mp_account_id = p_mp
 ) d
 where d.cnt <> 1;

 for cfg in select * from public.mp_reserve_accounts where mp_account_id = p_mp and enabled loop
  if not public.can_manage_financial_operations(cfg.actor_id)
   or not exists (
    select 1 from public.financial_accounts
    where id = cfg.reserve_account_id and is_active and currency = 'ARS' and type in ('virtual', 'banco')
   )
  then
   raise exception 'Caja de reserva no disponible';
  end if;

  for r in
   select w.*
   from public.mp_reserve_web_rows w
   where w.mp_account_id = p_mp
    and w.reserve_id = cfg.reserve_id
    and (w.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date >= cfg.history_from
    and not exists (select 1 from public.mp_reserve_ledger_links l where l.reserve_row_id = w.id)
   order by w.occurred_at, w.id
   for update
  loop
   tx := null;
   bid := null;
   peer := null;

   -- Allow repeated same-minute transfers when mp_reserve_transfer_candidates proved an exact K-to-K bijection.
   if r.id = any(duplicate_ids) and not (candidate_map ? r.id::text) then continue; end if;

   if r.kind = 'yield' then
    select count(*), min(w.id::text)::uuid
    into n, bid
    from public.mp_bank_web_rows w
    where w.mp_account_id = p_mp
     and w.amount = r.amount
     and w.occurred_at = r.occurred_at
     and w.description ~* 'rendimiento|intereses';
   else
    bid := nullif(candidate_map ->> r.id::text, '')::uuid;
    n := case when bid is not null then 1 else 0 end;
   end if;

   if n = 1 then
    select l.cash_transaction_id
    into tx
    from public.mp_bank_web_rows w
    join public.bank_entry_ledger_links l on l.entry_id = coalesce(w.statement_entry_id, w.prepared_entry_id)
    where w.id = bid;
    if r.kind <> 'yield' then
     select count(*), min(l.cash_transaction_id::text)::uuid
     into n, peer
     from public.mp_bank_web_rows w
     join public.mp_bank_web_rows matched on matched.id = bid
     join public.bank_entry_ledger_links l on l.entry_id = coalesce(w.statement_entry_id, w.prepared_entry_id)
     where w.mp_account_id = p_mp
      and w.operation_id = matched.operation_id
      and w.operation_kind = 'reserve_transfer'
      and w.occurred_at = matched.occurred_at
      and w.amount = -r.amount;
     if n <> 1 then continue; end if;
    end if;
   elsif n = 0 and (r.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date < '2026-09-30' then
    bid := null;
    select count(*), min(x.id::text)::uuid
    into n, tx
    from public.cash_transactions x
    where x.financial_account_id = cfg.main_account_id
     and x.currency = 'ARS'
     and x.amount = abs(r.amount)
     and x.type = case when r.amount > 0 then 'ingreso' else 'egreso' end
     and (x.created_at at time zone 'America/Argentina/Buenos_Aires')::date = (r.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date
     and x.concept = case when r.kind = 'yield' then 'MP - Intereses Ganados' else 'Movimiento de cuentas' end;
    if n <> 1 then continue; end if;
    if r.kind <> 'yield' then
     select count(*), min(x.id::text)::uuid
     into n, peer
     from public.cash_transactions x
     where x.financial_account_id = cfg.main_account_id
      and x.currency = 'ARS'
      and x.amount = abs(r.amount)
      and x.type = case when r.amount > 0 then 'egreso' else 'ingreso' end
      and (x.created_at at time zone 'America/Argentina/Buenos_Aires')::date = (r.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date
      and x.concept = 'Movimiento de cuentas';
     if n <> 1 then continue; end if;
    end if;
   else
    continue;
   end if;

   if tx is null or exists (select 1 from public.mp_reserve_ledger_links where cash_transaction_id = tx) then continue; end if;
   select * into strict t from public.cash_transactions where id = tx for update;
   if t.financial_account_id <> cfg.main_account_id
    or t.amount <> abs(r.amount)
    or t.type <> (case when r.amount > 0 then 'ingreso' else 'egreso' end)
    or t.currency <> 'ARS'
    or t.reversal_of_transaction_id is not null
    or exists (select 1 from public.cash_transactions where reversal_of_transaction_id = t.id)
   then
    raise exception 'Movimiento de reserva inconsistente';
   end if;
   if peer is not null and not exists (
    select 1 from public.cash_transactions x
    where x.id = peer
     and x.financial_account_id = cfg.main_account_id
     and x.amount = t.amount
     and x.type <> t.type
     and x.currency = t.currency
     and x.reversal_of_transaction_id is null
   ) then
    raise exception 'Contraparte de reserva inconsistente';
   end if;
   select * into strict c
   from public.financial_concepts
   where is_active
    and concept = case when r.kind = 'yield' then 'MP - Intereses Ganados' else 'Movimiento de cuentas' end
    and (
      case
        when r.kind = 'yield' then category in ('Intereses ganados', 'Inversiones')
        else category = 'Movimiento de cuentas'
      end
    )
   order by id
   limit 1;
   if t.operation_id is not null then
    perform 1 from public.financial_operations where id = t.operation_id and status = 'posted' for update;
    if not found then raise exception 'Operación anulada'; end if;
   end if;
   insert into public.mp_reserve_ledger_links(reserve_row_id, cash_transaction_id, bank_capture_id, counterpart_transaction_id, original_account_id, created_by)
   values (r.id, t.id, bid, peer, cfg.main_account_id, cfg.actor_id);
   perform set_config('zono.reserve_write', 'on', true);
   perform set_config('zono.financial_write', 'on', true);
   update public.cash_transactions
   set
    financial_account_id = cfg.reserve_account_id,
    financial_concept_id = c.id,
    concept = c.concept,
    category = c.category,
    sub_category = nullif(c.sub_category, ''),
    efe_category = nullif(c.efe_category, '')
   where id = t.id;
   perform set_config('zono.reserve_write', 'off', true);
   perform set_config('zono.financial_write', 'off', true);
   if t.operation_id is not null then
    update public.financial_operations set version = version + 1, updated_at = clock_timestamp() where id = t.operation_id;
    insert into public.financial_operation_events(operation_id, action, before_value, after_value, reason, actor_id)
    values (t.operation_id, 'reserve.allocate', jsonb_build_object('account', cfg.main_account_id), jsonb_build_object('account', cfg.reserve_account_id, 'reserve_row', r.id), 'Asignación de movimiento existente a su caja de reserva', cfg.actor_id);
   end if;
   insert into public.mp_reserve_ledger_events(reserve_row_id, cash_transaction_id, before_value, after_value, actor_id)
   values (r.id, t.id, to_jsonb(t), (select to_jsonb(x) from public.cash_transactions x where x.id = t.id), cfg.actor_id);
   update public.bank_statement_entries e
   set financial_concept_id = c.id, version = version + 1
   from public.bank_entry_ledger_links l
   where l.entry_id = e.id and l.cash_transaction_id = t.id and e.financial_concept_id is distinct from c.id;
   update public.mp_bank_web_rows w
   set proposed_concept_id = c.id, review_version = review_version + 1
   where w.id = bid and w.proposed_concept_id is distinct from c.id;
   changed := changed + 1;
  end loop;
 end loop;
 return jsonb_build_object('allocated', changed, 'createdMovements', 0);
end;
$function$;

notify pgrst, 'reload schema';

commit;
