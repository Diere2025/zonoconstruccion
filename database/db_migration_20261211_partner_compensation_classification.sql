begin;

create or replace function public.persist_partner_reimbursement(p_actor uuid,p_key uuid,p_input jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  source record;
  src_tx cash_transactions;
  src_snap financial_classification_snapshots;
  expense_concept financial_concepts;
  expense_concept_id uuid;
  reimb_tx_id uuid;
  reimb_category text;
  prior financial_operation_requests;
  destination financial_accounts;
  source_id uuid := (p_input->>'resource_id')::uuid;
  amount numeric := (p_input->>'amount')::numeric;
  effective_day date := (p_input->>'effective_date')::date;
  mode text := p_input->>'reimbursement_mode';
  vouchers jsonb := coalesce(p_input->'voucher_ids','[]'::jsonb);
  lines jsonb := '[]'::jsonb;
  extra_detail jsonb := '{}'::jsonb;
  result jsonb;
begin
  if not public.can_manage_financial_operations(p_actor) then
    raise exception 'No tenés permiso para guardar.' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('special-financial-operations',0));
  select * into prior from financial_operation_requests where actor_id=p_actor and request_key=p_key;
  if found then
    if prior.action<>'special.save' or prior.payload<>p_input then
      raise exception 'La solicitud ya fue usada con otros datos.' using errcode='23505';
    end if;
    return prior.result;
  end if;
  if p_input->>'operation_type' is distinct from 'partner_equity'
     or p_input->>'action' is distinct from 'reimbursement'
     or amount is null or amount<=0 or amount>=1e12 or amount<>round(amount,2)
     or effective_day is null or effective_day>(now() at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'Importe o fecha de reintegro inválidos.';
  end if;

  -- Use the same lock order as the financial core before locking a legacy movement.
  lock table public.cash_transactions in share row exclusive mode;
  perform 1 from financial_operations where id=source_id for update;
  if not found then perform 1 from cash_transactions where id=source_id for update; end if;
  select * into source from public.partner_withdrawal_balances(source_id);
  if not found then raise exception 'La extracción original no está disponible.'; end if;
  if effective_day<source.effective_date then raise exception 'La devolución no puede ser anterior a la extracción.'; end if;
  if amount>source.remaining then
    raise exception 'El reintegro supera el saldo pendiente de la extracción.' using errcode='40001';
  end if;

  -- Resolve the source withdrawal transaction so the reimbursement inherits its category/business unit.
  select * into src_tx from cash_transactions where id=source_id;
  if not found then
    select * into src_tx from cash_transactions
      where operation_id=source_id and operation_line='main' and type='egreso' and reversal_of_transaction_id is null
      order by created_at asc limit 1;
  end if;
  reimb_category := coalesce(nullif(trim(src_tx.category),''), 'Socios');

  if mode='cash' then
    select * into destination from financial_accounts where id=(p_input->>'account_id')::uuid
      and is_active and not is_custody and type in ('efectivo','banco','virtual');
    if not found or destination.currency<>source.currency then
      raise exception 'Elegí una cuenta de Tesorería en la moneda de la extracción.';
    end if;
    lines:=jsonb_build_array(jsonb_build_object('account_id',destination.id,'direction','ingreso',
      'amount',amount,'category',reimb_category,'line','main'));
  elsif mode='compensation' then
    if nullif(trim(p_input->>'reference'),'') is null then
      raise exception 'Ingresá la referencia del gasto.';
    end if;
    if nullif(trim(p_input->>'financial_concept_id'),'') is null then
      raise exception 'Elegí la categoría y concepto del gasto.';
    end if;
    begin
      expense_concept_id := (p_input->>'financial_concept_id')::uuid;
    exception when invalid_text_representation then
      raise exception 'El concepto de gasto seleccionado es inválido.';
    end;
    select * into expense_concept from financial_concepts where id=expense_concept_id and is_active;
    if not found then
      raise exception 'El concepto de gasto seleccionado no está disponible.';
    end if;
    if expense_concept.movement_type='Ingreso'
       or lower(trim(coalesce(expense_concept.category,''))) in (
         'extracciones','socios','movimiento de cuentas','fondos a rendir','recaudación','cobranza'
       ) then
      raise exception 'Elegí un concepto de gasto o bien de uso válido.';
    end if;

    if jsonb_array_length(vouchers)>0 then
      if exists (
        select 1 from operation_vouchers v join financial_operations o on o.id=v.operation_id
        where v.voucher_id in (select x::uuid from jsonb_array_elements_text(vouchers) x)
          and o.status='posted' and o.operation_type='partner_equity' and o.detail#>>'{input,action}'='reimbursement'
      ) then raise exception 'El comprobante ya está vinculado a otro reintegro vigente.'; end if;
      if exists (
        select 1 from jsonb_array_elements_text(vouchers) x
        where not exists(select 1 from treasury_vouchers v where v.id=x::uuid and v.currency=source.currency
          and v.status<>'rejected' and jsonb_typeof(to_jsonb(v.files))='array' and jsonb_array_length(to_jsonb(v.files))>0)
      ) then raise exception 'Adjuntá un comprobante de gasto en la moneda de la extracción.'; end if;
      if amount>(select coalesce(sum(v.amount),0) from treasury_vouchers v
        where v.id in (select x::uuid from jsonb_array_elements_text(vouchers) x)) then
        raise exception 'La compensación supera el importe respaldado por los comprobantes.';
      end if;
    end if;

    extra_detail := jsonb_build_object(
      'expense_concept_id', expense_concept.id,
      'expense_concept', expense_concept.concept,
      'expense_category', expense_concept.category,
      'expense_sub_category', expense_concept.sub_category,
      'expense_efe_category', expense_concept.efe_category,
      'business_unit', coalesce(nullif(trim(p_input->>'business_unit'),''), nullif(trim(src_tx.business_unit),''), 'ZONO'),
      'voucher_pending', (jsonb_array_length(vouchers)=0)
    );
  else raise exception 'Forma de reintegro inválida.';
  end if;

  result:=public.persist_special_financial_operation(p_actor,p_key,p_input,jsonb_build_object('lines',lines));
  perform set_config('zono.financial_write','on',true);
  perform set_config('zono.special_write','on',true);
  update financial_operations set detail=detail||jsonb_build_object(
      'withdrawal_reference',source.reference,
      'withdrawal_counterparty',source.counterparty,
      'withdrawal_currency',source.currency
    )||extra_detail
    where id=(result->>'operation_id')::uuid;

  if mode='cash' and src_tx.id is not null then
    update cash_transactions
      set category=reimb_category,
          sub_category=src_tx.sub_category,
          efe_category=src_tx.efe_category,
          business_unit=src_tx.business_unit,
          financial_concept_id=src_tx.financial_concept_id
      where operation_id=(result->>'operation_id')::uuid and operation_line='main'
      returning id into reimb_tx_id;

    if reimb_tx_id is not null then
      select * into src_snap from financial_classification_snapshots where transaction_id=src_tx.id;
      if found then
        insert into financial_classification_snapshots(transaction_id,preset_id,value,actor_id)
        values(reimb_tx_id,src_snap.preset_id,src_snap.value,p_actor)
        on conflict(transaction_id) do update
          set preset_id=excluded.preset_id,value=excluded.value,actor_id=excluded.actor_id,created_at=now();
      end if;
    end if;
  end if;

  perform set_config('zono.special_write','off',true);
  perform set_config('zono.financial_write','off',true);
  return result;
end
$$;

create or replace function public.attach_partner_reimbursement_vouchers(
  p_actor uuid,
  p_key uuid,
  p_operation uuid,
  p_voucher_ids uuid[]
)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_prior financial_operation_requests;
  v_op financial_operations;
  v_payload jsonb := jsonb_build_object('operation_id', p_operation, 'voucher_ids', to_jsonb(coalesce(p_voucher_ids, array[]::uuid[])));
  v_currency text;
  v_amount numeric;
  v_merged uuid[];
  v_result jsonb;
begin
  if not public.can_manage_financial_operations(p_actor) then
    raise exception 'No tenés permiso para guardar.' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('special-financial-operations',0));
  select * into v_prior from financial_operation_requests where actor_id=p_actor and request_key=p_key;
  if found then
    if v_prior.action<>'special.attach_vouchers' or v_prior.payload<>v_payload then
      raise exception 'La solicitud ya fue usada con otros datos.' using errcode='23505';
    end if;
    return v_prior.result;
  end if;

  if p_operation is null or coalesce(array_length(p_voucher_ids, 1), 0)=0 then
    raise exception 'Adjuntá al menos un comprobante.';
  end if;

  select * into v_op from financial_operations where id=p_operation for update;
  if not found
     or v_op.status<>'posted'
     or v_op.operation_type<>'partner_equity'
     or v_op.detail#>>'{input,action}'<>'reimbursement'
     or v_op.detail#>>'{input,reimbursement_mode}'<>'compensation' then
    raise exception 'La compensación no está disponible para adjuntar comprobantes.';
  end if;

  v_currency := coalesce(nullif(trim(v_op.detail->>'withdrawal_currency'),''), 'ARS');
  v_amount := (v_op.detail#>>'{input,amount}')::numeric;

  if exists (
    select 1 from operation_vouchers v join financial_operations o on o.id=v.operation_id
    where v.voucher_id = any(p_voucher_ids)
      and v.operation_id <> p_operation
      and o.status='posted' and o.operation_type='partner_equity' and o.detail#>>'{input,action}'='reimbursement'
  ) then
    raise exception 'El comprobante ya está vinculado a otro reintegro vigente.';
  end if;

  if exists (
    select 1 from unnest(p_voucher_ids) x
    where not exists(
      select 1 from treasury_vouchers v
      where v.id=x and v.currency=v_currency and v.status<>'rejected'
        and jsonb_typeof(to_jsonb(v.files))='array' and jsonb_array_length(to_jsonb(v.files))>0
    )
  ) then
    raise exception 'Adjuntá un comprobante de gasto en la moneda de la extracción.';
  end if;

  select array_agg(distinct x) into v_merged
  from (
    select voucher_id as x from operation_vouchers where operation_id=p_operation
    union all
    select unnest(p_voucher_ids) as x
  ) combined;

  if v_amount > (select coalesce(sum(v.amount),0) from treasury_vouchers v where v.id = any(v_merged)) then
    raise exception 'La compensación supera el importe respaldado por los comprobantes.';
  end if;

  perform set_config('zono.financial_write','on',true);
  perform set_config('zono.special_write','on',true);

  insert into operation_vouchers(operation_id, voucher_id)
  select p_operation, x from unnest(p_voucher_ids) x
  on conflict (operation_id, voucher_id) do nothing;

  update financial_operations
    set detail = jsonb_set(
          detail || jsonb_build_object('voucher_pending', false),
          '{input,voucher_ids}',
          to_jsonb(v_merged),
          true
        )
    where id = p_operation;

  v_result := jsonb_build_object(
    'operation_id', p_operation,
    'voucher_ids', to_jsonb(v_merged),
    'voucher_pending', false
  );

  insert into financial_operation_events(operation_id, action, after_value, actor_id)
  values(p_operation, 'special.attach_vouchers', v_result, p_actor);

  insert into financial_operation_requests(actor_id, request_key, action, payload, result)
  values(p_actor, p_key, 'special.attach_vouchers', v_payload, v_result);

  perform set_config('zono.special_write','off',true);
  perform set_config('zono.financial_write','off',true);
  return v_result;
end
$$;

revoke all on function public.persist_partner_reimbursement(uuid,uuid,jsonb),
  public.attach_partner_reimbursement_vouchers(uuid,uuid,uuid,uuid[])
  from public,anon,authenticated;
grant execute on function public.persist_partner_reimbursement(uuid,uuid,jsonb),
  public.attach_partner_reimbursement_vouchers(uuid,uuid,uuid,uuid[])
  to service_role;

notify pgrst, 'reload schema';
commit;
