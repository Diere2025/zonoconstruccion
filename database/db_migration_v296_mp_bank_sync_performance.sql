begin;

-- Optimize Mercado Pago bank capture reconciliation and reserve ledger sync so
-- large accounts stay well under the 8s PostgREST statement_timeout without
-- altering any matching, posting, classification, or permission rule.

create or replace function public.canonical_mp_bank_activity(p_mp text)
returns setof public.mp_bank_activity_rows
language sql
stable
security definer
set search_path = public, pg_temp
as $$
 with base as (
  select
   a as rec,
   a.id,
   a.occurred_at,
   a.amount,
   a.operation_id,
   a.review_version,
   a.proposed_concept_id,
   bank_reference_key(a.name) as name_key,
   bank_reference_key(a.description) as desc_key
  from public.mp_bank_activity_rows a
  where a.mp_account_id = p_mp
 ),
 grouped as (
  select
   b.*,
   count(*) over (partition by b.occurred_at, b.amount, b.name_key) as grp_cnt,
   bool_or(b.desc_key <> b.name_key) over (partition by b.occurred_at, b.amount, b.name_key) as has_rich_peer,
   max(case when b.desc_key <> b.name_key then b.operation_id end) over (partition by b.occurred_at, b.amount, b.name_key) as rich_peer_op
  from base b
 )
 select (g.rec).*
 from grouped g
 where not (
  g.desc_key = g.name_key
  and g.review_version = 1
  and g.proposed_concept_id is null
  and g.grp_cnt = 2
  and g.has_rich_peer
  and (g.operation_id is null or g.rich_peer_op is null or g.operation_id = g.rich_peer_op)
  and not exists (
   select 1 from public.mp_bank_activity_links l where l.activity_id = g.id
  )
 );
$$;

create or replace function public.repair_mp_bank_capture_decimals(p_mp text)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
 w public.mp_bank_web_rows;
 e public.bank_statement_entries;
 fixed jsonb;
 new_key text;
 repaired integer := 0;
 bid uuid;
begin
 perform pg_advisory_xact_lock(hashtextextended('bank_statement_commit', 0));
 for w in
  select *
  from public.mp_bank_web_rows
  where mp_account_id = p_mp
   and parser_original is null
   and description ~ '[[:space:]]+,[[:space:]]*[0-9]{2}[[:space:]]*$'
  order by id
  for update
 loop
  -- Confirmed sources and decided/posted drafts require manual review, never a silent rewrite.
  if w.statement_entry_id is not null then continue; end if;
  if w.prepared_entry_id is not null then
   select * into strict e from public.bank_statement_entries where id = w.prepared_entry_id for update;
   if e.source->>'origin' is distinct from 'web'
    or e.resolution <> 'pending'
    or e.target_transaction_id is not null
    or exists (select 1 from public.bank_entry_ledger_links where entry_id = e.id)
   then
    continue;
   end if;
  end if;
  fixed := public.canonical_mp_bank_capture(
   jsonb_build_object('description', w.description, 'amount', to_char(w.amount, 'FM999999999999990.00'))
  );
  if fixed->>'description' = w.description then continue; end if;
  new_key := md5(jsonb_build_array(w.operation_id, w.occurred_at, (fixed->>'amount')::numeric, fixed->>'description', w.occurrence)::text);
  if exists (select 1 from public.mp_bank_web_rows where mp_account_id = p_mp and capture_key = new_key and id <> w.id) then continue; end if;
  update public.mp_bank_web_rows
  set
   parser_original = jsonb_build_object('description', w.description, 'amount', w.amount, 'captureKey', w.capture_key),
   description = fixed->>'description',
   amount = (fixed->>'amount')::numeric,
   capture_key = new_key
  where id = w.id;
  if w.prepared_entry_id is not null then
   -- Preserve any manual concept, raw source, and original capture in the repair evidence.
   update public.bank_statement_entries
   set
    signed_amount = (fixed->>'amount')::numeric,
    description = case when description = w.description then fixed->>'description' else description end,
    source = source || jsonb_build_object(
     'parserOriginal', jsonb_build_object('description', w.description, 'amount', w.amount),
     'amount', fixed->>'amount',
     'cents', (fixed->>'amount')::numeric * 100,
     'description', case when description = w.description then fixed->>'description' else description end
    ),
    version = version + 1
   where id = e.id;
   update public.bank_import_batch_rows
   set
    source = source || jsonb_build_object(
     'parserOriginal', jsonb_build_object('description', w.description, 'amount', w.amount),
     'amount', fixed->>'amount',
     'cents', (fixed->>'amount')::numeric * 100,
     'description', fixed->>'description'
    )
   where entry_id = e.id;
  end if;
  repaired := repaired + 1;
 end loop;
 if repaired > 0 then
  for bid in
   select distinct b.id
   from public.bank_import_batches b
   join public.bank_import_batch_rows r on r.batch_id = b.id
   join public.bank_statement_entries be on be.id = r.entry_id
   join public.mp_bank_web_rows cw on cw.prepared_entry_id = be.id
   where cw.mp_account_id = p_mp
    and cw.parser_original is not null
    and b.parser_version = 'mp-web-v1'
  loop
   update public.bank_import_batches b
   set totals = totals || (
    select jsonb_build_object(
     'incoming', coalesce(sum(greatest(be.signed_amount, 0) * 100), 0),
     'outgoing', coalesce(sum(greatest(-be.signed_amount, 0) * 100), 0),
     'net', coalesce(sum(be.signed_amount * 100), 0)
    )
    from public.bank_import_batch_rows r
    join public.bank_statement_entries be on be.id = r.entry_id
    where r.batch_id = bid and r.result = 'valid'
   )
   where b.id = bid;
  end loop;
 end if;
 return repaired;
end;
$$;

create or replace function public.reconcile_mp_bank_web(p_mp text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
 linked integer := 0;
begin
 perform pg_advisory_xact_lock(hashtextextended('bank_statement_commit', 0));

 with act_base as materialized (
  select
   a.operation_id,
   a.amount,
   date_trunc('minute', a.occurred_at) as occ_min,
   a.name,
   a.description,
   a.is_reserve
  from public.canonical_mp_bank_activity(p_mp) a
 ),
 web_base as materialized (
  select
   w.id,
   w.operation_id,
   w.occurred_at,
   date_trunc('minute', w.occurred_at) as occ_min,
   date_trunc('minute', w.occurred_at at time zone 'America/Argentina/Buenos_Aires') as occ_min_arg,
   w.amount,
   w.description,
   w.payment_id,
   w.counterparty_name,
   w.activity_type,
   w.operation_kind,
   w.statement_entry_id,
   count(*) over (partition by w.amount, date_trunc('minute', w.occurred_at)) as web_amt_min_cnt,
   count(*) over (partition by w.operation_id, w.amount, date_trunc('minute', w.occurred_at)) as web_op_amt_min_cnt
  from public.mp_bank_web_rows w
  where w.mp_account_id = p_mp
 ),
 act_agg as (
  select
   w.id,
   count(*) as act_cnt,
   min(a.name) as act_name,
   min(a.description) as act_desc,
   bool_or(a.is_reserve) as has_reserve_act,
   bool_or(not a.is_reserve and lower(trim(a.description)) in ('transferencia recibida', 'cobro')) as has_collection_act
  from web_base w
  join act_base a
   on a.amount = w.amount
   and a.occ_min = w.occ_min
   and (a.operation_id is null or a.operation_id = w.operation_id)
  group by w.id
 ),
 pay_agg as (
  select
   w.id,
   min(x.id) as new_payment_id
  from web_base w
  left join act_agg aa on aa.id = w.id
  join public.mp_payments x
   on x.account_id = p_mp
   and x.amount = w.amount
   and x.is_verified is true
   and not coalesce(x.is_hidden, false)
   and not coalesce(x.is_internal, false)
   and date_trunc('minute', x.received_at) = w.occ_min
   and (x.mp_operation_id is null or x.mp_operation_id = w.operation_id)
  where w.amount > 0
   and w.web_amt_min_cnt = 1
   and not coalesce(aa.has_reserve_act, false)
   and (
    lower(trim(w.description)) in ('cobro', 'dinero recibido', 'ingreso de dinero')
    or coalesce(aa.has_collection_act, false)
   )
  group by w.id
  having count(*) = 1
 ),
 non_web_entries as (
  select
   e.id,
   e.related_operation_id,
   e.signed_amount,
   date_trunc('minute', e.occurred_at at time zone 'UTC') as occ_min_utc
  from public.bank_statement_entries e
  join public.bank_statement_mp_accounts m on m.financial_account_id = e.financial_account_id
  where m.mp_account_id = p_mp
   and e.source->>'origin' is distinct from 'web'
   and exists (
    select 1
    from public.bank_import_batch_rows br
    join public.bank_import_batches b on b.id = br.batch_id
    where br.entry_id = e.id and br.result = 'valid' and b.deleted_at is null
   )
 ),
 stmt_agg as (
  select
   w.id,
   min(e.id::text)::uuid as new_statement_entry_id
  from web_base w
  join non_web_entries e
   on e.related_operation_id = w.operation_id
   and e.signed_amount = w.amount
   and e.occ_min_utc = w.occ_min_arg
  where w.web_op_amt_min_cnt = 1
  group by w.id
  having count(*) = 1
 ),
 desired_raw as (
  select
   w.id,
   w.operation_id,
   pa.new_payment_id,
   case when aa.act_cnt = 1 then aa.act_name else null end as new_counterparty_name,
   case when aa.act_cnt = 1 then aa.act_desc else null end as new_activity_type,
   case when aa.act_cnt = 1 and aa.has_reserve_act then 'reserve_transfer' else null end as raw_operation_kind,
   sa.new_statement_entry_id
  from web_base w
  left join act_agg aa on aa.id = w.id
  left join pay_agg pa on pa.id = w.id
  left join stmt_agg sa on sa.id = w.id
 ),
 desired as materialized (
  select
   d.id,
   d.operation_id,
   d.new_payment_id,
   d.new_counterparty_name,
   d.new_activity_type,
   case
    when bool_or(d.raw_operation_kind = 'reserve_transfer') over (partition by d.operation_id)
    then 'reserve_transfer'
    else null
   end as new_operation_kind,
   d.new_statement_entry_id
  from desired_raw d
 ),
 upd_payments as (
  update public.mp_payments p
  set mp_operation_id = d.operation_id
  from desired d
  where p.id = d.new_payment_id
   and p.mp_operation_id is null
  returning p.id
 ),
 upd_web as (
  update public.mp_bank_web_rows w
  set
   payment_id = d.new_payment_id,
   counterparty_name = d.new_counterparty_name,
   activity_type = d.new_activity_type,
   operation_kind = d.new_operation_kind,
   statement_entry_id = d.new_statement_entry_id
  from desired d
  where w.id = d.id
   and (
    w.payment_id is distinct from d.new_payment_id
    or w.counterparty_name is distinct from d.new_counterparty_name
    or w.activity_type is distinct from d.new_activity_type
    or w.operation_kind is distinct from d.new_operation_kind
    or w.statement_entry_id is distinct from d.new_statement_entry_id
   )
  returning w.id
 )
 select
  (select count(*)::integer from desired where new_payment_id is not null)
  + coalesce((select 0 from upd_payments limit 1), 0)
  + coalesce((select 0 from upd_web limit 1), 0)
 into linked;

 return jsonb_build_object('matched', linked);
end;
$$;

create or replace function public.enrich_mp_bank_reference_metadata(p_mp text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
 with combined as (
  select
   a.amount,
   date_trunc('minute', a.occurred_at) as occ_min,
   a.id as act_id,
   a.operation_id as act_op,
   null::text as web_op,
   1 as is_act,
   0 as is_web
  from public.canonical_mp_bank_activity(p_mp) a
  union all
  select
   w.amount,
   date_trunc('minute', w.occurred_at) as occ_min,
   null::uuid as act_id,
   null::text as act_op,
   w.operation_id as web_op,
   0 as is_act,
   1 as is_web
  from public.mp_bank_web_rows w
  where w.mp_account_id = p_mp
 ),
 matched as (
  select
   min(c.act_id::text)::uuid as act_id,
   min(c.web_op) as op
  from combined c
  group by c.amount, c.occ_min
  having sum(c.is_act) = 1
   and sum(c.is_web) = 1
   and bool_and(c.act_op is null)
 )
 update public.mp_bank_activity_rows t
 set operation_id = m.op
 from matched m
 where t.id = m.act_id
  and t.operation_id is null;

 with act as materialized (
  select
   a.operation_id,
   (a.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date as arg_date,
   a.amount,
   a.is_reserve,
   a.name,
   a.description
  from public.canonical_mp_bank_activity(p_mp) a
  where a.operation_id is not null
 ),
 web_base as (
  select
   w.id,
   w.operation_id,
   w.amount,
   w.operation_kind,
   w.counterparty_name,
   w.activity_type,
   (w.occurred_at at time zone 'America/Argentina/Buenos_Aires')::date as arg_date,
   count(*) over (partition by w.operation_id, w.amount, date_trunc('minute', w.occurred_at)) as web_cnt
  from public.mp_bank_web_rows w
  where w.mp_account_id = p_mp
 ),
 matched as (
  select
   w.id,
   min(a.name) as person,
   min(a.description) as kind
  from web_base w
  join act a
   on a.operation_id = w.operation_id
   and a.arg_date = w.arg_date
   and (a.amount = w.amount or (a.is_reserve and w.operation_kind = 'reserve_transfer'))
  where w.web_cnt = 1
  group by w.id
  having count(*) = 1
 )
 update public.mp_bank_web_rows w
 set
  counterparty_name = m.person,
  activity_type = m.kind
 from matched m
 where w.id = m.id
  and (
   w.counterparty_name is distinct from m.person
   or w.activity_type is distinct from m.kind
  );
end;
$$;

create or replace function public.mp_reserve_transfer_candidates(p_mp text)
returns table(reserve_row_id uuid, bank_capture_id uuid)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
 with valid_ops as materialized (
  select x.operation_id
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
   *,
   count(*) over (partition by reserve_row_id) as reserve_matches,
   count(*) over (partition by operation_id) as operation_matches
  from pairs
 )
 select reserve_row_id, bank_capture_id
 from unique_pairs
 where reserve_matches = 1 and operation_matches = 1;
$$;

create or replace function public.mark_mp_bank_reserve_pairs(p_mp text)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
 with named_ops as (
  select x.operation_id
  from public.mp_bank_web_rows x
  where x.mp_account_id = p_mp
  group by x.operation_id
  having count(*) = 2
   and sum(x.amount) = 0
   and min(x.amount) < 0
   and max(x.amount) > 0
   and min(date_trunc('minute', x.occurred_at)) = max(date_trunc('minute', x.occurred_at))
   and bool_or(bank_reference_key(x.counterparty_name) ~ '^reserva( |$)')
 ),
 candidate_ops as (
  select distinct matched.operation_id
  from public.mp_reserve_transfer_candidates(p_mp) candidate
  join public.mp_bank_web_rows matched on matched.id = candidate.bank_capture_id
 ),
 all_ops as (
  select operation_id from named_ops
  union
  select operation_id from candidate_ops
 )
 update public.mp_bank_web_rows w
 set operation_kind = 'reserve_transfer'
 from all_ops ao
 where w.mp_account_id = p_mp
  and w.operation_id = ao.operation_id
  and w.operation_kind is distinct from 'reserve_transfer';

 update public.mp_bank_web_rows w
 set proposed_concept_id = (
  select min(id::text)::uuid
  from public.financial_concepts
  where is_active and concept = 'Movimiento de cuentas' and category = 'Movimiento de cuentas'
  having count(*) = 1
 )
 where w.mp_account_id = p_mp
  and w.operation_kind = 'reserve_transfer'
  and w.review_version = 1
  and w.proposed_concept_id is null
  and w.statement_entry_id is null
  and not exists (select 1 from public.bank_entry_ledger_links l where l.entry_id = w.prepared_entry_id)
  and (
   select count(*)
   from public.financial_concepts
   where is_active and concept = 'Movimiento de cuentas' and category = 'Movimiento de cuentas'
  ) = 1;
$$;

create or replace function public.sync_mp_reserve_ledger(p_mp text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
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

 -- Compute reserve transfer candidates and indistinguishable duplicate keys once
 -- per sync instead of repeating the full scan for every unlinked reserve row.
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
   -- Repeated indistinguishable reserve events require review, never guessing.
   if r.id = any(duplicate_ids) then continue; end if;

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
    and category = case when r.kind = 'yield' then 'Inversiones' else 'Movimiento de cuentas' end;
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
   -- Source entries remain attached to the originating MP account; only their
   -- classification is synchronized if a reserve transfer was misclassified.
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
$$;

-- Preserve existing grants explicitly.
revoke all on function public.mp_reserve_transfer_candidates(text), public.sync_mp_reserve_ledger(text) from public, anon, authenticated, service_role;
revoke all on function public.repair_mp_bank_capture_decimals(text) from public, anon, authenticated;
grant execute on function public.repair_mp_bank_capture_decimals(text) to service_role;
revoke all on function public.canonical_mp_bank_activity(text), public.reconcile_mp_bank_web(text), public.enrich_mp_bank_reference_metadata(text), public.mark_mp_bank_reserve_pairs(text) from public, anon, authenticated;
grant execute on function public.canonical_mp_bank_activity(text), public.reconcile_mp_bank_web(text), public.enrich_mp_bank_reference_metadata(text), public.mark_mp_bank_reserve_pairs(text) to service_role;

notify pgrst, 'reload schema';
commit;
