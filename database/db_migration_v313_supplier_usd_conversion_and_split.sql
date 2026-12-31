-- v313: Pagos a proveedores en ARS imputables en USD (cotizacion BNA Venta editable)
--       y desglose / reimputacion multi-proveedor de un mismo pago sin alterar caja/bancos.
-- Resuelve INC-5585 y INC-5580.

alter table public.supplier_payments
  add column if not exists source_amount numeric(14,2),
  add column if not exists source_currency text,
  add column if not exists exchange_rate numeric(14,4),
  add column if not exists exchange_rate_source text;

comment on column public.supplier_payments.source_amount is 'Importe original desembolsado en la cuenta financiera cuando difiere de la moneda acreditada al proveedor.';
comment on column public.supplier_payments.source_currency is 'Moneda de origen del desembolso (ej. ARS cuando se acredita USD).';
comment on column public.supplier_payments.exchange_rate is 'Tipo de cambio utilizado para convertir source_amount a amount en la moneda acreditada.';
comment on column public.supplier_payments.exchange_rate_source is 'Fuente de cotizacion utilizada (ej. BNA Venta).';

create or replace function public.mutate_financial_operation(
  p_actor uuid,
  p_key uuid,
  p_action text,
  p_payload jsonb,
  p_target jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
 v_req public.financial_operation_requests; v_request jsonb;
 v_op public.financial_operations; v_tx public.cash_transactions; v_old public.cash_transactions;
 v_account public.financial_accounts; v_dest public.financial_accounts; v_concept public.financial_concepts;
 v_order public.orders; v_purchase public.supplier_purchases; v_payment public.client_payments;
 v_type text; v_direction text; v_amount numeric; v_date date; v_timestamp timestamptz;
 v_account_id uuid; v_pm uuid; v_supplier uuid; v_order_id uuid; v_employee uuid;
 v_client uuid; v_applied numeric; v_credit numeric; v_cp uuid; v_sp uuid; v_ids uuid[]:='{}'; v_purchases uuid[]:='{}'; v_orders uuid[]:='{}';
 v_alloc jsonb; v_sum numeric:=0; v_paid numeric; v_group text; v_before jsonb; v_result jsonb;
 v_alloc_id uuid; v_currency text; v_linked boolean; v_count integer; v_id uuid;
 v_sp_currency text; v_sp_amount numeric; v_fx numeric; v_fx_source text; v_sp_notes text;
begin
 if not public.can_manage_financial_operations(p_actor) then raise exception 'No tenés permisos para gestionar Movimientos.' using errcode='42501'; end if;
 if p_action not in ('save','link','cancel') or p_key is null then raise exception 'Acción inválida.'; end if;
 v_request:=jsonb_build_object('payload',p_payload,'target',p_target,'reason',p_reason);
 perform pg_advisory_xact_lock(hashtextextended(p_actor::text||':'||p_key::text,0));
 select * into v_req from public.financial_operation_requests where actor_id=p_actor and request_key=p_key;
 if found then
   if v_req.action<>p_action or v_req.payload<>v_request then raise exception 'Clave reutilizada con otros datos.' using errcode='23505'; end if;
   return v_req.result;
 end if;
 perform set_config('zono.financial_write','on',true);

 if nullif(p_target->>'transaction_id','') is not null then
   -- Serialize all postings before taking any dependent row locks, preventing
   -- competing mutations from acquiring document locks in opposite orders.
   perform pg_advisory_xact_lock(hashtextextended('financial_operations_write',0));
   select * into strict v_tx from public.cash_transactions where id=(p_target->>'transaction_id')::uuid for update;
   if v_tx.treasury_settlement_id is not null then raise exception 'Corregí este movimiento desde Rendiciones.'; end if;
   if v_tx.reversal_of_transaction_id is not null then raise exception 'Una compensación no admite edición.'; end if;
   if v_tx.register_id is not null then raise exception 'Corregí este movimiento desde la caja de vendedores.'; end if;
   if v_tx.operation_id is null then
     if p_target->'expected_transaction' is null or p_target->'expected_transaction'<>to_jsonb(v_tx) then raise exception 'El movimiento cambió. Volvé a abrirlo.' using errcode='40001'; end if;
     v_ids:=array[v_tx.id];
     if v_tx.notes like '%TRF-GROUP:%' then
       v_group:=substring(v_tx.notes from 'TRF-GROUP: ([0-9a-fA-F-]{36})');
       if v_group is null then raise exception 'Transferencia histórica sin grupo verificable.'; end if;
       perform 1 from public.cash_transactions where substring(notes from 'TRF-GROUP: ([0-9a-fA-F-]{36})')=v_group order by id for update;
       select array_agg(id order by type),count(*) into v_ids,v_count from public.cash_transactions
        where substring(notes from 'TRF-GROUP: ([0-9a-fA-F-]{36})')=v_group and operation_id is null;
       if v_count<>2 or (select count(distinct type) from public.cash_transactions where id=any(v_ids))<>2
        or (select count(distinct financial_account_id) from public.cash_transactions where id=any(v_ids))<>2
        or exists(select 1 from public.cash_transactions where id=any(v_ids) and (amount<>v_tx.amount or currency<>v_tx.currency or treasury_settlement_id is not null or register_id is not null)) then
         raise exception 'El grupo histórico no es una transferencia consistente.';
       end if;
     end if;
     if exists(select 1 from public.payment_planning_realizations where cash_transaction_id=any(v_ids)) then raise exception 'Desconciliá primero el movimiento desde Planificación.'; end if;
     insert into public.financial_operations(operation_type,effective_date,created_by,origin)
       values(case when v_group is not null then 'internal_transfer' else coalesce(p_payload->>'operation_type','general') end,
        (v_tx.created_at at time zone 'America/Argentina/Buenos_Aires')::date,p_actor,'legacy') returning * into v_op;
     update public.cash_transactions set operation_id=v_op.id,operation_line=case when v_group is null then 'main' else type end where id=any(v_ids);
   else
     select * into strict v_op from public.financial_operations where id=v_tx.operation_id for update;
     if nullif(p_target->>'operation_id','')::uuid is distinct from v_op.id or (p_target->>'expected_version')::integer is distinct from v_op.version then raise exception 'La operación cambió. Volvé a abrirla.' using errcode='40001'; end if;
     if v_op.status<>'posted' then raise exception 'La operación ya está anulada.'; end if;
     select array_agg(id order by id) into v_ids from public.cash_transactions where operation_id=v_op.id and reversal_of_transaction_id is null;
     perform 1 from public.cash_transactions where id=any(v_ids) order by id for update;
   end if;
   if exists(select 1 from public.payment_planning_realizations where cash_transaction_id=any(v_ids))
     or exists(select 1 from public.payment_planning_source_rows where cash_transaction_id=any(v_ids)) then raise exception 'Corregí primero el vínculo desde Planificación.'; end if;
   v_before:=jsonb_build_object('operation',to_jsonb(v_op),'transactions',(select jsonb_agg(to_jsonb(t)) from public.cash_transactions t where id=any(v_ids)),
     'supplier_payments',(select jsonb_agg(to_jsonb(p)) from public.supplier_payments p where cash_transaction_id=any(v_ids)),
     'allocations',(select jsonb_agg(to_jsonb(a)) from public.supplier_payment_allocations a join public.supplier_payments p on p.id=a.payment_id where p.cash_transaction_id=any(v_ids)),
     'client_payments',(select jsonb_agg(to_jsonb(p)) from public.client_payments p where cash_transaction_id=any(v_ids)));
 else
   if p_action<>'save' then raise exception 'Elegí un movimiento.'; end if;
   perform pg_advisory_xact_lock(hashtextextended('financial_operations_write',0));
 end if;

 select coalesce(array_agg(distinct a.purchase_id),'{}') into v_purchases from public.supplier_payment_allocations a
 join public.supplier_payments p on p.id=a.payment_id where p.cash_transaction_id=any(v_ids) and p.reversed_at is null;
 select coalesce(array_agg(distinct order_id) filter(where order_id is not null),'{}') into v_orders
 from public.client_payments where cash_transaction_id=any(v_ids) and reversed_at is null;
 perform 1 from public.supplier_purchases where id=any(v_purchases) order by id for update;
 perform 1 from public.orders where id=any(v_orders) order by id for update;

 if p_action='cancel' then
   if length(trim(p_reason))<3 then raise exception 'Indicá el motivo de anulación.'; end if;
   update public.supplier_payments set reversed_at=clock_timestamp() where cash_transaction_id=any(v_ids) and reversed_at is null;
   update public.client_payments set reversed_at=clock_timestamp(),status='Rechazado' where cash_transaction_id=any(v_ids) and reversed_at is null;
   for v_old in select * from public.cash_transactions where id=any(v_ids) loop
     insert into public.cash_transactions(type,category,amount,currency,payment_method_id,financial_account_id,
       concept,notes,created_by,created_at,sub_category,efe_category,business_unit,cost_center_id,operation_id,operation_line,reversal_of_transaction_id)
     values(case when v_old.type='ingreso' then 'egreso' else 'ingreso' end,v_old.category,v_old.amount,v_old.currency,
       v_old.payment_method_id,v_old.financial_account_id,'Anulación: '||left(coalesce(v_old.concept,''),220),p_reason,p_actor,v_old.created_at,
       v_old.sub_category,v_old.efe_category,v_old.business_unit,v_old.cost_center_id,v_op.id,'reverse-'||v_old.id,v_old.id);
   end loop;
   update public.financial_operations set status='cancelled',version=version+1,updated_at=clock_timestamp() where id=v_op.id returning * into v_op;
   perform public.recalculate_operation_documents(v_purchases,v_orders);
 else
   if jsonb_typeof(p_payload)<>'object' then raise exception 'Datos inválidos.'; end if;
   v_type:=p_payload->>'operation_type';v_direction:=p_payload->>'direction';v_amount:=(p_payload->>'amount')::numeric;
   v_account_id:=(p_payload->>'account_id')::uuid;v_pm:=(p_payload->>'payment_method_id')::uuid;v_date:=(p_payload->>'effective_date')::date;
   v_supplier:=nullif(p_payload->>'supplier_id','')::uuid;v_order_id:=nullif(p_payload->>'order_id','')::uuid;v_employee:=nullif(p_payload->>'employee_id','')::uuid;
   if v_type is null or v_type not in ('general','supplier_payment','customer_collection','payroll_payment','operating_expense','tax_payment','internal_transfer')
     or v_direction is null or v_direction not in ('ingreso','egreso') or v_date is null
     or v_amount is null or v_amount<=0 or v_amount>=1e12 or v_amount<>round(v_amount,2) or v_amount::text in ('NaN','Infinity','-Infinity') then raise exception 'Operación inválida.'; end if;
   if (v_type='customer_collection' and v_direction<>'ingreso') or (v_type in ('supplier_payment','payroll_payment','operating_expense','tax_payment') and v_direction<>'egreso') then raise exception 'Dirección incompatible con la operación.'; end if;
   if length(trim(coalesce(p_payload->>'concept','')))<2 or length(p_payload->>'concept')>240 or length(trim(coalesce(p_payload->>'category','')))=0 then raise exception 'Indicá concepto y categoría.'; end if;
   if jsonb_typeof(p_payload->'detail') is distinct from 'object' then raise exception 'Detalle inválido.'; end if;
   if p_payload#>>'{detail,supplier_kind}' is not null and
     (v_type<>'supplier_payment' or p_payload#>>'{detail,supplier_kind}' not in ('registered','eventual')) then
     raise exception 'Variante de proveedor inválida.';
   end if;
   if p_payload#>>'{detail,supplier_kind}'='eventual' then
     if v_supplier is not null or jsonb_typeof(coalesce(p_payload->'allocations','[]'))<>'array'
       or jsonb_array_length(coalesce(p_payload->'allocations','[]'))>0
       or length(coalesce(p_payload#>>'{detail,supplier_name}',''))>240 then
       raise exception 'Compra eventual incompatible con proveedor registrado o imputaciones.';
     end if;
   end if;

   if v_type in ('payroll_payment','tax_payment') and coalesce(p_payload#>>'{detail,period}','') !~ '^\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Indicá el período.'; end if;
   if v_type='payroll_payment' and (coalesce(p_payload#>>'{detail,payroll_kind}','') not in ('salary','advance','temporary','agreement') or (v_employee is null and length(trim(coalesce(p_payload#>>'{detail,beneficiary}','')))=0)) then raise exception 'Identificá al personal y el concepto.'; end if;
   if v_type='tax_payment' and length(trim(coalesce(p_payload#>>'{detail,organism}','')))=0 then raise exception 'Indicá el organismo.'; end if;
   select * into strict v_account from public.financial_accounts where id=v_account_id and is_active for update;
   v_currency:=v_account.currency;
   perform 1 from public.payment_methods where id=v_pm;
   if not found then raise exception 'Medio de pago inexistente.'; end if;
   if v_employee is not null and not exists(select 1 from public.employees where id=v_employee and is_active) then raise exception 'Empleado no disponible.'; end if;
   if v_type<>'payroll_payment' and v_employee is not null then raise exception 'Empleado incompatible con el tipo de operación.'; end if;
   if v_type<>'supplier_payment' and (v_supplier is not null or jsonb_array_length(coalesce(p_payload->'allocations','[]'))>0) then raise exception 'Proveedor incompatible con el tipo de operación.'; end if;
   if v_type<>'customer_collection' and v_order_id is not null then raise exception 'Pedido incompatible con el tipo de operación.'; end if;
   if nullif(p_payload->>'financial_concept_id','') is not null then
     select * into strict v_concept from public.financial_concepts where id=(p_payload->>'financial_concept_id')::uuid and is_active;
     if v_concept.category is distinct from p_payload->>'category' or v_concept.sub_category is distinct from coalesce(p_payload->>'sub_category','')
       or v_concept.efe_category is distinct from coalesce(p_payload->>'efe_category','') then raise exception 'La clasificación no coincide con el concepto.'; end if;
     if v_type<>'general' and not exists(select 1 from public.financial_concept_operation_types where financial_concept_id=v_concept.id and operation_type=v_type) then raise exception 'Concepto incompatible con la operación.'; end if;
   end if;

   -- Customer refunds can be saved while their order is pending identification.
   if coalesce(v_concept.category='Recaudación' and v_concept.movement_type='Egreso'
       and v_concept.concept in ('Devolución de cobro','Devolución parcial de cobro'),false) then
     if v_type<>'general' or v_direction<>'egreso' then raise exception 'La devolución debe registrarse como egreso.'; end if;
   elsif nullif(p_payload->>'refund_order_id','') is not null then
     raise exception 'El pedido de devolución no corresponde a la clasificación.';
   end if;
   if v_type='internal_transfer' then
     if v_account_id=(p_payload->>'destination_account_id')::uuid then raise exception 'Elegí dos cuentas distintas.'; end if;
     select * into strict v_dest from public.financial_accounts where id=(p_payload->>'destination_account_id')::uuid and is_active for update;
     if v_dest.currency<>v_currency then raise exception 'La transferencia debe usar la misma moneda.'; end if;
   end if;
   if v_op.id is not null and (v_type='internal_transfer') is distinct from (v_op.operation_type='internal_transfer') then raise exception 'No se puede convertir una transferencia en un movimiento simple.'; end if;
   if p_action='link' and (v_amount<>v_tx.amount or v_direction<>v_tx.type or v_account_id<>v_tx.financial_account_id or v_date<>(v_tx.created_at at time zone 'America/Argentina/Buenos_Aires')::date) then raise exception 'La vinculación no puede modificar el dinero registrado.'; end if;
   -- Count cutoffs require actual time for entries recorded today.
   v_timestamp:=case
    when v_tx.id is not null and v_date=(v_tx.created_at at time zone 'America/Argentina/Buenos_Aires')::date then v_tx.created_at
    when v_date=(clock_timestamp() at time zone 'America/Argentina/Buenos_Aires')::date then clock_timestamp()
    else make_timestamptz(extract(year from v_date)::int,extract(month from v_date)::int,extract(day from v_date)::int,12,0,0,'America/Argentina/Buenos_Aires') end;

   -- Remove prior effects only inside this transaction. All validations below
   -- can fail safely: PostgreSQL rolls every prior change back on exception.
   update public.supplier_payments set reversed_at=clock_timestamp() where cash_transaction_id=any(v_ids) and reversed_at is null;
   update public.client_payments set reversed_at=clock_timestamp(),status='Rechazado' where cash_transaction_id=any(v_ids) and reversed_at is null;
   if v_type='supplier_payment' and coalesce(p_payload#>>'{detail,supplier_kind}','registered')<>'eventual' then
     if v_supplier is null then raise exception 'Elegí un proveedor.'; end if;
     perform 1 from public.suppliers where id=v_supplier for update;
     if not found then raise exception 'Proveedor inexistente.'; end if;

     v_sp_currency:=coalesce(nullif(p_payload#>>'{detail,supplier_credit_currency}',''), v_currency);
     if v_sp_currency not in ('ARS','USD') then
       raise exception 'Moneda de acreditación inválida.';
     end if;
     if v_sp_currency<>v_currency then
       if v_currency<>'ARS' or v_sp_currency<>'USD' then
         raise exception 'Solo se admite conversión de pagos en ARS a cuentas en USD.';
       end if;
       if nullif(p_payload#>>'{detail,exchange_rate}','') is null then
         raise exception 'Indicá la cotización para convertir el pago en ARS a USD.';
       end if;
       v_fx:=(p_payload#>>'{detail,exchange_rate}')::numeric;
       if v_fx is null or v_fx<=0 or v_fx>=1e9 or v_fx<>round(v_fx,4) or v_fx::text in ('NaN','Infinity','-Infinity') then
         raise exception 'Indicá una cotización válida (positiva, hasta 4 decimales).';
       end if;
       v_sp_amount:=round(v_amount / v_fx, 2);
       if v_sp_amount<=0 then
         raise exception 'El importe convertido en USD debe ser mayor a cero.';
       end if;
       v_fx_source:=coalesce(nullif(trim(coalesce(p_payload#>>'{detail,exchange_rate_source}','')),''), 'BNA Venta');
       v_sp_notes:=trim(p_payload->>'concept')||' · Pago ARS '||replace(to_char(v_amount,'FM999G999G999D00'),',','.')||' · TC '||v_fx_source||' $'||v_fx::text;
     else
       v_sp_amount:=v_amount;
       v_fx:=null;
       v_fx_source:=null;
       v_sp_notes:=p_payload->>'concept';
     end if;

     -- supplier opening FIFO v256: discard client-provided internal plans.
     p_payload:=p_payload#-'{detail,supplier_opening_allocations}';
     if p_payload#>>'{detail,supplier_allocation_mode}'='oldest_first' then
       declare plan jsonb;
       begin
         perform 1 from supplier_account_starts where supplier_id=v_supplier for update;
         perform 1 from supplier_purchases where supplier_id=v_supplier order by id for update;
         plan:=plan_supplier_account_fifo(v_supplier,v_sp_currency,v_sp_amount,v_date);
         p_payload:=jsonb_set(p_payload,'{allocations}',plan->'documents');
         p_payload:=jsonb_set(p_payload,'{detail,supplier_opening_allocations}',plan->'opening');
       end;
     elsif p_payload#>>'{detail,supplier_allocation_mode}' is not null and p_payload#>>'{detail,supplier_allocation_mode}'<>'documents' then
       raise exception 'Forma de aplicar el pago a proveedor inválida.';
     end if;

     if jsonb_typeof(coalesce(p_payload->'allocations','[]'))<>'array' or jsonb_array_length(coalesce(p_payload->'allocations','[]'))>100 then raise exception 'Imputaciones inválidas.'; end if;
     for v_alloc in select value from jsonb_array_elements(coalesce(p_payload->'allocations','[]')) order by value->>'purchase_id' loop
       v_alloc_id:=(v_alloc->>'purchase_id')::uuid;
       select * into strict v_purchase from public.supplier_purchases where id=v_alloc_id for update;
       select public.supplier_purchase_cash_applied(v_alloc_id) into v_paid;
       if v_purchase.supplier_id<>v_supplier or v_purchase.currency<>v_sp_currency or v_purchase.status='Anulado'
         or not public.supplier_document_in_account(v_purchase.id) or v_purchase.document_type='Nota de Crédito' or (v_alloc->>'amount')::numeric<=0
         or (v_alloc->>'amount')::numeric<>round((v_alloc->>'amount')::numeric,2)
         or (v_alloc->>'amount')::numeric>round(v_purchase.total_amount,2)-v_paid-public.supplier_purchase_credit_applied(v_purchase.id) then raise exception 'Documento, moneda o saldo de imputación inválido.'; end if;
       v_sum:=v_sum+(v_alloc->>'amount')::numeric;v_purchases:=array_append(v_purchases,v_alloc_id);
     end loop;
     if v_sum>v_sp_amount then raise exception 'Las imputaciones superan el pago.'; end if;
   end if;

   -- customer credit v159: receipt allocation and unassigned credit share one cash entry.
   if v_type='customer_collection' then
     v_client:=nullif(p_payload->>'client_id','')::uuid;
     v_cp:=nullif(p_payload->>'client_payment_id','')::uuid;
     v_applied:=0;
     if v_currency<>'ARS' then raise exception 'Los cobros de clientes deben ser en ARS.'; end if;
     if v_order_id is not null then
       select * into strict v_order from public.orders where id=v_order_id for update;
       if v_order.status in ('Cancelado','Anulado') or v_order.client_id is null then raise exception 'Pedido no disponible para cobro.'; end if;
       if v_client is not null and v_client<>v_order.client_id then raise exception 'El cliente no corresponde al pedido.'; end if;
       v_client:=v_order.client_id;
       v_orders:=array_append(v_orders,v_order_id);
       -- customer advances v223: only linking infers an existing receipt.
       if v_cp is null and p_action='link' then
         select count(*) into v_count from public.client_payments where order_id=v_order_id and cash_transaction_id is null
           and status='Aprobado' and reversed_at is null and currency=v_currency;
         if v_count>0 then
           select count(*),min(id::text)::uuid into v_count,v_cp from public.client_payments where order_id=v_order_id and cash_transaction_id is null
             and status='Aprobado' and reversed_at is null and currency=v_currency and amount=v_amount;
           if v_count<>1 then raise exception 'Hay cobros previos: seleccioná el comprobante exacto antes de vincularlo.'; end if;
         end if;
       end if;
       if v_cp is not null then
         select * into strict v_payment from public.client_payments where id=v_cp for update;
         if v_payment.order_id is distinct from v_order_id or v_payment.client_id is distinct from v_client or v_payment.currency is distinct from v_currency
           or (v_payment.cash_transaction_id is not null and not coalesce(v_payment.cash_transaction_id=any(v_ids),false)) then raise exception 'Ese cobro ya está vinculado o no coincide.'; end if;
         if not coalesce(v_payment.cash_transaction_id=any(v_ids),false) then
           if v_payment.status<>'Aprobado' or v_payment.reversed_at is not null then raise exception 'El cobro no está aprobado.'; end if;
           if v_amount<v_payment.amount then raise exception 'El importe recibido es menor que el comprobante vinculado.'; end if;
           v_applied:=v_payment.amount;
         else
           select coalesce(sum(amount),0) into v_paid from public.client_payments where order_id=v_order_id and status='Aprobado' and reversed_at is null;
           v_applied:=least(v_amount,greatest(0,v_order.total_amount-v_paid));
           if v_applied=0 then v_cp:=null; end if;
         end if;
       else
         select coalesce(sum(amount),0) into v_paid from public.client_payments where order_id=v_order_id and status='Aprobado' and reversed_at is null;
         v_applied:=least(v_amount,greatest(0,v_order.total_amount-v_paid));
       end if;
     elsif v_cp is not null then raise exception 'Elegí el pedido del cobro existente.';
     end if;
     if v_client is null then raise exception 'Elegí un pedido o cliente.'; end if;
     perform 1 from public.clients where id=v_client;
     if not found then raise exception 'Cliente inexistente.'; end if;
     v_credit:=v_amount-v_applied;
   end if;

   if v_op.id is null then
     insert into public.financial_operations(operation_type,effective_date,detail,created_by)
      values(v_type,v_date,p_payload->'detail',p_actor) returning * into v_op;
     if v_type='internal_transfer' then
       insert into public.cash_transactions(type,category,amount,currency,payment_method_id,financial_account_id,concept,created_by,created_at,operation_id,operation_line)
       values('egreso','Movimiento de cuentas',v_amount,v_currency,v_pm,v_account.id,trim(p_payload->>'concept'),p_actor,v_timestamp,v_op.id,'egreso'),
        ('ingreso','Movimiento de cuentas',v_amount,v_currency,v_pm,v_dest.id,trim(p_payload->>'concept'),p_actor,v_timestamp,v_op.id,'ingreso');
     else
       insert into public.cash_transactions(type,category,amount,currency,payment_method_id,financial_account_id,concept,created_by,created_at,operation_id,operation_line)
        values(v_direction,p_payload->>'category',v_amount,v_currency,v_pm,v_account.id,trim(p_payload->>'concept'),p_actor,v_timestamp,v_op.id,'main');
     end if;
   else
     update public.financial_operations set operation_type=v_type,effective_date=v_date,detail=p_payload->'detail',version=version+1,updated_at=clock_timestamp() where id=v_op.id returning * into v_op;
   end if;
   update public.cash_transactions set type=case when v_type='internal_transfer' then type else v_direction end,
     financial_account_id=case when v_type='internal_transfer' and type='ingreso' then v_dest.id else v_account.id end,
     amount=v_amount,currency=v_currency,payment_method_id=v_pm,category=case when v_type='internal_transfer' then 'Movimiento de cuentas' else p_payload->>'category' end,
     sub_category=nullif(p_payload->>'sub_category',''),efe_category=nullif(p_payload->>'efe_category',''),financial_concept_id=v_concept.id,
     concept=trim(p_payload->>'concept'),notes=nullif(p_payload->>'notes',''),created_at=v_timestamp,
     cost_center_id=nullif(p_payload->>'cost_center_id','')::uuid,route_sheet_id=nullif(p_payload->>'route_sheet_id','')::uuid,
     refund_order_id=nullif(p_payload->>'refund_order_id','')::uuid, employee_id=v_employee,business_unit=coalesce((select code from public.cost_centers where id=nullif(p_payload->>'cost_center_id','')::uuid),'ZONO')
     where operation_id=v_op.id and reversal_of_transaction_id is null;
   select id into v_id from public.cash_transactions where operation_id=v_op.id and reversal_of_transaction_id is null order by operation_line limit 1;
   if v_type='supplier_payment' and coalesce(p_payload#>>'{detail,supplier_kind}','registered')<>'eventual' then
     insert into public.supplier_payments(
       supplier_id,amount,currency,payment_method_id,cash_transaction_id,financial_account_id,notes,created_by,created_at,
       source_amount,source_currency,exchange_rate,exchange_rate_source
     ) values(
       v_supplier,v_sp_amount,v_sp_currency,v_pm,v_id,v_account.id,v_sp_notes,p_actor,v_timestamp,
       case when v_fx is not null then v_amount else null end,
       case when v_fx is not null then v_currency else null end,
       v_fx,
       v_fx_source
     ) returning id into v_sp;
     insert into public.supplier_payment_allocations(payment_id,purchase_id,amount)
      select v_sp,(a->>'purchase_id')::uuid,(a->>'amount')::numeric from jsonb_array_elements(coalesce(p_payload->'allocations','[]')) a;
     if jsonb_array_length(coalesce(p_payload#>'{detail,supplier_opening_allocations}','[]'))>0 then
      perform save_supplier_opening_applications(p_actor,p_key,jsonb_build_object('sourceKey','payment:'||v_sp,
       'signature',supplier_opening_application_signature('payment:'||v_sp),'reason','Aplicación automática por antigüedad',
       'allocations',p_payload#>'{detail,supplier_opening_allocations}'));
      select * into v_op from financial_operations where id=v_op.id;
     end if;

   elsif v_type='customer_collection' then
     if v_applied>0 then
       if v_cp is not null then
         update public.client_payments set amount=v_applied,cash_transaction_id=v_id,financial_account_id=v_account.id,payment_method_id=v_pm,status='Aprobado',reversed_at=null where id=v_cp;
       else
         insert into public.client_payments(client_id,order_id,amount,currency,payment_method_id,cash_transaction_id,financial_account_id,status,notes,created_by,created_at)
           values(v_client,v_order_id,v_applied,v_currency,v_pm,v_id,v_account.id,'Aprobado',p_payload->>'concept',p_actor,v_timestamp);
       end if;
     end if;
     if v_credit>0 then
       insert into public.client_payments(client_id,order_id,amount,currency,payment_method_id,cash_transaction_id,financial_account_id,status,notes,created_by,created_at)
         values(v_client,null,v_credit,v_currency,v_pm,v_id,v_account.id,'Aprobado','Saldo a favor sin imputar · '||coalesce(p_payload->>'concept',''),p_actor,v_timestamp);
     end if;
   end if;
   delete from public.operation_vouchers where operation_id=v_op.id;
   insert into public.operation_vouchers(operation_id,voucher_id)
     select distinct v_op.id,v::uuid from jsonb_array_elements_text(coalesce(p_payload->'voucher_ids','[]')) v;
   perform public.recalculate_operation_documents(v_purchases,v_orders);
 end if;
 v_result:=jsonb_build_object('operation_id',v_op.id,'version',v_op.version,'status',v_op.status,'transaction_ids',
   (select jsonb_agg(id order by operation_line) from public.cash_transactions where operation_id=v_op.id and reversal_of_transaction_id is null));
 insert into public.financial_operation_events(operation_id,action,before_value,after_value,reason,actor_id)
  values(v_op.id,p_action,v_before,jsonb_build_object('result',v_result,'payload',p_payload),coalesce(p_reason,''),p_actor);
 insert into public.financial_operation_requests(actor_id,request_key,action,payload,result) values(p_actor,p_key,p_action,v_request,v_result);
 perform set_config('zono.financial_write','off',true);
 return v_result;
end;
$function$;

create or replace function public.split_supplier_payment_imputations(
  p_actor uuid,
  p_cash_transaction_id uuid,
  p_splits jsonb,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_tx public.cash_transactions;
  v_op_status text;
  v_existing_ids uuid[] := '{}';
  v_purchases uuid[] := '{}';
  v_created_ids uuid[] := '{}';
  v_before jsonb;
  v_item jsonb;
  v_supplier_id uuid;
  v_source_amount numeric;
  v_credit_currency text;
  v_fx numeric;
  v_fx_source text;
  v_credit_amount numeric;
  v_calc_usd numeric;
  v_notes text;
  v_sum_source numeric := 0;
  v_new_id uuid;
  v_result jsonb;
begin
  if not public.can_manage_financial_operations(p_actor) then
    raise exception 'No tenés permisos para reimputar pagos a proveedores.' using errcode = '42501';
  end if;
  if p_cash_transaction_id is null then
    raise exception 'Elegí un movimiento de pago.';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 2000 then
    raise exception 'Indicá el motivo del desglose o reimputación.';
  end if;
  if jsonb_typeof(p_splits) <> 'array' or jsonb_array_length(p_splits) < 1 or jsonb_array_length(p_splits) > 20 then
    raise exception 'Indicá entre 1 y 20 imputaciones válidas.';
  end if;

  perform set_config('zono.financial_write', 'on', true);
  perform pg_advisory_xact_lock(hashtextextended('financial_operations_write', 0));

  select * into strict v_tx from public.cash_transactions where id = p_cash_transaction_id for update;
  if v_tx.type <> 'egreso' or v_tx.reversal_of_transaction_id is not null then
    raise exception 'Solo se pueden desglosar egresos vigentes.';
  end if;
  if v_tx.operation_id is not null then
    select status into v_op_status from public.financial_operations where id = v_tx.operation_id for update;
    if v_op_status is distinct from 'posted' then
      raise exception 'El movimiento está anulado y no puede reimputarse.';
    end if;
  end if;

  select coalesce(array_agg(id order by id), '{}') into v_existing_ids
  from public.supplier_payments
  where cash_transaction_id = v_tx.id and reversed_at is null;

  if array_length(v_existing_ids, 1) is not null then
    if exists (
      select 1 from public.supplier_opening_applications
      where source_key = any(select 'payment:' || u::text from unnest(v_existing_ids) u)
    ) then
      raise exception 'Quitá primero las aplicaciones al saldo inicial de este pago antes de desglosarlo.';
    end if;
    if exists (
      select 1 from public.supplier_payment_reservations
      where payment_id = any(v_existing_ids)
    ) then
      raise exception 'Liberá primero las reservas en órdenes de compra de este pago antes de desglosarlo.';
    end if;
    select coalesce(array_agg(distinct purchase_id), '{}') into v_purchases
    from public.supplier_payment_allocations
    where payment_id = any(v_existing_ids);
  end if;

  select coalesce(jsonb_agg(to_jsonb(p)), '[]'::jsonb) into v_before
  from public.supplier_payments p
  where p.id = any(v_existing_ids);

  -- Validar cada línea antes de modificar
  for v_item in select value from jsonb_array_elements(p_splits) loop
    v_supplier_id := nullif(v_item->>'supplier_id', '')::uuid;
    if v_supplier_id is null or not exists(select 1 from public.suppliers where id = v_supplier_id) then
      raise exception 'Proveedor inexistente en el desglose.';
    end if;
    v_source_amount := (v_item->>'source_amount')::numeric;
    if v_source_amount is null or v_source_amount <= 0 or v_source_amount <> round(v_source_amount, 2) then
      raise exception 'Cada línea del desglose debe tener un importe positivo con hasta 2 decimales.';
    end if;
    v_credit_currency := coalesce(nullif(v_item->>'credit_currency', ''), v_tx.currency);
    if v_credit_currency not in ('ARS', 'USD') then
      raise exception 'Moneda de acreditación inválida.';
    end if;
    if v_credit_currency <> v_tx.currency then
      if v_tx.currency <> 'ARS' or v_credit_currency <> 'USD' then
        raise exception 'Solo se admite conversión de pagos en ARS a USD.';
      end if;
      v_fx := nullif(v_item->>'exchange_rate', '')::numeric;
      if v_fx is null or v_fx <= 0 or v_fx >= 1e9 or v_fx <> round(v_fx, 4) then
        raise exception 'Indicá una cotización válida para la porción convertida a USD.';
      end if;
      v_calc_usd := round(v_source_amount / v_fx, 2);
      v_credit_amount := coalesce(nullif(v_item->>'credit_amount', '')::numeric, v_calc_usd);
      if v_credit_amount <= 0 or v_credit_amount <> round(v_credit_amount, 2) or abs(v_credit_amount - v_calc_usd) > 0.02 then
        raise exception 'El importe en USD no coincide con la cotización indicada.';
      end if;
    end if;
    v_sum_source := v_sum_source + v_source_amount;
  end loop;

  if round(v_sum_source, 2) <> round(v_tx.amount, 2) then
    raise exception 'La suma del desglose (%) no coincide con el importe original del movimiento (%).',
      round(v_sum_source, 2), round(v_tx.amount, 2);
  end if;

  if array_length(v_purchases, 1) is not null then
    perform 1 from public.supplier_purchases where id = any(v_purchases) order by id for update;
  end if;

  -- Reversar imputaciones anteriores del mismo movimiento (sin tocar cash_transactions)
  update public.supplier_payments
  set reversed_at = clock_timestamp()
  where id = any(v_existing_ids) and reversed_at is null;

  -- Insertar las nuevas líneas desglosadas
  for v_item in select value from jsonb_array_elements(p_splits) loop
    v_supplier_id := (v_item->>'supplier_id')::uuid;
    v_source_amount := round((v_item->>'source_amount')::numeric, 2);
    v_credit_currency := coalesce(nullif(v_item->>'credit_currency', ''), v_tx.currency);
    if v_credit_currency <> v_tx.currency then
      v_fx := round((v_item->>'exchange_rate')::numeric, 4);
      v_fx_source := coalesce(nullif(trim(coalesce(v_item->>'exchange_rate_source', '')), ''), 'BNA Venta');
      v_credit_amount := round(coalesce(nullif(v_item->>'credit_amount', '')::numeric, round(v_source_amount / v_fx, 2)), 2);
      v_notes := coalesce(
        nullif(trim(coalesce(v_item->>'notes', '')), ''),
        coalesce(v_tx.concept, 'Pago a proveedor') || ' · Desglose ARS ' || v_source_amount::text || ' · TC ' || v_fx_source || ' $' || v_fx::text
      );
    else
      v_fx := null;
      v_fx_source := null;
      v_credit_amount := v_source_amount;
      v_notes := coalesce(
        nullif(trim(coalesce(v_item->>'notes', '')), ''),
        coalesce(v_tx.concept, 'Pago a proveedor') || ' · Desglose pago parcial'
      );
    end if;

    insert into public.supplier_payments(
      supplier_id, amount, currency, payment_method_id, cash_transaction_id, financial_account_id,
      notes, created_by, created_at,
      source_amount, source_currency, exchange_rate, exchange_rate_source
    ) values (
      v_supplier_id, v_credit_amount, v_credit_currency, v_tx.payment_method_id, v_tx.id, v_tx.financial_account_id,
      v_notes, p_actor, v_tx.created_at,
      v_source_amount, v_tx.currency, v_fx, v_fx_source
    ) returning id into v_new_id;

    v_created_ids := array_append(v_created_ids, v_new_id);
  end loop;

  if array_length(v_purchases, 1) is not null then
    perform public.recalculate_operation_documents(v_purchases, '{}'::uuid[]);
  end if;

  v_result := jsonb_build_object(
    'cash_transaction_id', v_tx.id,
    'reversed_payment_ids', to_jsonb(v_existing_ids),
    'created_payment_ids', to_jsonb(v_created_ids),
    'total_source_amount', round(v_sum_source, 2)
  );

  if v_tx.operation_id is not null then
    insert into public.financial_operation_events(operation_id, action, before_value, after_value, reason, actor_id)
    values (
      v_tx.operation_id,
      'split_supplier_payment',
      jsonb_build_object('supplier_payments', v_before),
      jsonb_build_object('result', v_result, 'splits', p_splits),
      trim(p_reason),
      p_actor
    );
  end if;

  perform set_config('zono.financial_write', 'off', true);
  return v_result;
end;
$function$;
