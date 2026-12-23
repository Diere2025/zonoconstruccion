-- Scrap exchange pending queue on receptions + automatic EERR scrap recovery on supplier credit notes.
begin;

alter table public.purchase_receptions
  add column if not exists is_scrap_exchange boolean not null default false;

create index if not exists purchase_receptions_scrap_exchange_idx
  on public.purchase_receptions (supplier_id, reception_date desc)
  where is_scrap_exchange = true;

alter table public.supplier_service_documents
  add column if not exists eerr_impact text,
  add column if not exists eerr_amount numeric(15,2);

alter table public.supplier_service_documents
  drop constraint if exists supplier_service_documents_eerr_impact_check;

alter table public.supplier_service_documents
  add constraint supplier_service_documents_eerr_impact_check
  check (
    eerr_impact is null
    or (
      document_type = 'Nota de Crédito'
      and eerr_impact = 'scrap_recovery'
      and eerr_amount is not null
      and eerr_amount > 0
    )
  );

create index if not exists supplier_service_documents_eerr_impact_idx
  on public.supplier_service_documents (eerr_impact, linked_purchase_id)
  where eerr_impact is not null;

create or replace function public.save_supplier_service(p_actor uuid, p_payload jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  request uuid := (p_payload->>'requestId')::uuid;
  bill uuid := (p_payload->>'id')::uuid;
  supplier uuid := (p_payload->>'supplierId')::uuid;
  prior supplier_service_events;
  existing supplier_bills;
  service supplier_service_documents;
  item jsonb;
  net numeric;
  tax numeric;
  net_total numeric := 0;
  total numeric := 0;
  declared numeric;
  qty numeric;
  price numeric;
  vat numeric;
  before_value jsonb;
  purchase uuid;
  kind text := p_payload->>'type';
  linked uuid := nullif(p_payload->>'linkedPurchaseId', '')::uuid;
  v_eerr_impact text := nullif(trim(coalesce(p_payload->>'eerrImpact', '')), '');
begin
  if not can_manage_financial_operations(p_actor) then
    raise exception 'Sin permiso para registrar servicios y ajustes.' using errcode = '42501';
  end if;
  if request is null or bill is null or supplier is null or length(trim(coalesce(p_payload->>'reason', ''))) not between 3 and 2000 then
    raise exception 'Datos de comprobante incompletos.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('financial_operations_write', 0));
  select * into prior from supplier_service_events where request_id = request;
  if found then
    if prior.actor_id <> p_actor or prior.payload <> p_payload then
      raise exception 'Solicitud reutilizada con otros datos.' using errcode = '23505';
    end if;
    return prior.bill_id;
  end if;
  perform 1 from suppliers where id = supplier for update;
  if not found then
    raise exception 'Proveedor inexistente.';
  end if;
  select * into existing from supplier_bills where id = bill for update;
  if coalesce((p_payload->>'void')::boolean, false) then
    select * into strict service from supplier_service_documents where bill_id = bill;
    if existing.supplier_id <> supplier or existing.status = 'Anulado' or existing.version is distinct from (p_payload->>'version')::integer then
      raise exception 'El servicio cambió. Actualizá la vista.' using errcode = '40001';
    end if;
    if supplier_purchase_cash_applied(service.purchase_id) > 0
      or supplier_purchase_credit_applied(service.purchase_id) > 0
      or exists(select 1 from supplier_credit_allocations where credit_id = service.purchase_id)
      or supplier_opening_source_used('credit:' || service.purchase_id) > 0 then
      raise exception 'Liberá los pagos y créditos antes de anular el servicio.';
    end if;
    before_value := jsonb_build_object('bill', to_jsonb(existing), 'service', to_jsonb(service));
    perform set_config('zono.service_write', 'on', true);
    update supplier_bills
      set status = 'Anulado', version = version + 1, updated_by = p_actor, updated_at = clock_timestamp(), resolution = p_payload->>'reason'
      where id = bill;
    update supplier_purchases set status = 'Anulado' where id = service.purchase_id;
  else
    if existing.id is not null then
      raise exception 'El comprobante ya existe. Para corregirlo anulalo con motivo.';
    end if;
    if coalesce(kind, '') not in ('Factura', 'Nota de Débito', 'Nota de Crédito')
      or coalesce(p_payload->>'currency', '') not in ('ARS', 'USD')
      or length(trim(coalesce(p_payload->>'number', ''))) not between 1 and 100
      or length(trim(coalesce(p_payload->>'description', ''))) not between 3 and 2000
      or length(trim(coalesce(p_payload->>'evidence', ''))) not between 3 and 2000
      or nullif(p_payload->>'date', '')::date is null
      or jsonb_typeof(p_payload->'lines') is distinct from 'array'
      or jsonb_array_length(p_payload->'lines') not between 1 and 100 then
      raise exception 'Completá referencia, servicio, respaldo y líneas.';
    end if;
    if v_eerr_impact is not null and (v_eerr_impact <> 'scrap_recovery' or kind <> 'Nota de Crédito') then
      raise exception 'El impacto por recupero de scrap solo aplica a Notas de Crédito.';
    end if;
    if linked is not null and not exists(
      select 1 from supplier_purchases
      where id = linked and supplier_id = supplier and currency = p_payload->>'currency'
        and status <> 'Anulado' and document_type is distinct from 'Nota de Crédito'
    ) then
      raise exception 'El documento relacionado no pertenece al proveedor o moneda.';
    end if;
    if exists(
      select 1 from supplier_purchases p
      where p.supplier_id = supplier and p.document_type = kind
        and lower(trim(p.invoice_number)) = lower(trim(p_payload->>'number'))
        and p.status <> 'Anulado'
    ) then
      raise exception 'Ya existe un documento vigente con ese tipo y número. Revisalo antes de registrar otro.' using errcode = '23505';
    end if;
    for item in select x from jsonb_array_elements(p_payload->'lines') x loop
      qty := (item->>'quantity')::numeric;
      price := (item->>'unitPrice')::numeric;
      vat := (item->>'vat')::numeric;
      if qty is null or price is null or vat is null or qty <= 0 or qty <> round(qty, 3)
        or price < 0 or price <> round(price, 2) or vat not between 0 and 100
        or qty >= 1000000000 or price >= 1000000000000
        or length(trim(coalesce(item->>'description', ''))) not between 1 and 500 then
        raise exception 'Cantidad, precio o IVA inválidos.';
      end if;
      net := round(qty * price, 2);
      tax := round(net * vat / 100, 2);
      net_total := net_total + net;
      total := total + net + tax;
    end loop;
    declared := (p_payload->>'total')::numeric;
    if declared is null or declared <= 0 or declared >= 1000000000000 or declared <> round(declared, 2) or total <> declared then
      raise exception 'Las líneas con IVA deben sumar exactamente el total declarado.';
    end if;
    if v_eerr_impact is not null and net_total <= 0 then
      raise exception 'El recupero de scrap requiere un importe neto positivo.';
    end if;
    purchase := gen_random_uuid();
    insert into supplier_purchases(id, supplier_id, invoice_number, purchase_date, due_date, total_amount, paid_amount, currency, status, notes, created_by, document_type)
      values(
        purchase,
        supplier,
        trim(p_payload->>'number'),
        ((p_payload->>'date')::date::timestamp at time zone 'America/Argentina/Buenos_Aires'),
        (nullif(p_payload->>'dueDate', '')::date::timestamp at time zone 'UTC'),
        declared,
        0,
        p_payload->>'currency',
        'Pendiente',
        trim(p_payload->>'description'),
        p_actor,
        kind
      );
    -- The bill header enables the same audited installment scheduler as merchandise bills.
    insert into supplier_bills(id, supplier_id, number, document_type, bill_date, due_date, currency, declared_total, calculated_total, status, notes, created_by, updated_by)
      values(
        bill,
        supplier,
        case when kind = 'Factura' then trim(p_payload->>'number') else kind || ' · ' || trim(p_payload->>'number') end,
        'Factura',
        (p_payload->>'date')::date,
        nullif(p_payload->>'dueDate', '')::date,
        p_payload->>'currency',
        declared,
        declared,
        'Conciliado',
        trim(p_payload->>'description'),
        p_actor,
        p_actor
      );
    insert into supplier_service_documents(bill_id, purchase_id, linked_purchase_id, description, evidence, document_type, eerr_impact, eerr_amount)
      values(
        bill,
        purchase,
        linked,
        trim(p_payload->>'description'),
        trim(p_payload->>'evidence'),
        kind,
        v_eerr_impact,
        case when v_eerr_impact is not null then net_total else null end
      );
  end if;
  insert into supplier_service_events(request_id, actor_id, bill_id, payload, before_value, after_value)
    select request, p_actor, bill, p_payload, before_value, jsonb_build_object('bill', to_jsonb(b), 'service', to_jsonb(s))
    from supplier_bills b
    join supplier_service_documents s on s.bill_id = b.id
    where b.id = bill;
  return bill;
end $$;

revoke all on function public.save_supplier_service(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.save_supplier_service(uuid, jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
