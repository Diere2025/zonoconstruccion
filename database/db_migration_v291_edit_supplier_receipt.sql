-- Atomic edition of an existing supplier reception (remito), recalculating
-- purchase order quantities/statuses, stock transactions, payable amount,
-- and re-enqueuing Google Sheets mirror sync.
begin;

create table if not exists public.purchase_reception_edit_events (
  id uuid primary key default gen_random_uuid(),
  reception_id uuid not null references public.purchase_receptions(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  reason text not null default '',
  before_data jsonb not null,
  after_data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists purchase_reception_edit_events_rec_idx
  on public.purchase_reception_edit_events(reception_id, created_at desc);
alter table public.purchase_reception_edit_events enable row level security;
revoke all on public.purchase_reception_edit_events from public, anon, authenticated;
grant select, insert on public.purchase_reception_edit_events to service_role;

create or replace function public.update_supplier_receipt(
  p_id uuid,
  p_slip text,
  p_date date,
  p_currency text,
  p_stock boolean,
  p_close boolean,
  p_notes text,
  p_items jsonb,
  p_user uuid,
  p_reason text default ''
) returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_rec public.purchase_receptions%rowtype;
  v_purchase public.supplier_purchases%rowtype;
  v_has_purchase boolean := false;
  v_paid numeric := 0;
  v_before jsonb;
  v_after jsonb;
  v_old_pos uuid[];
  v_new_pos uuid[];
  v_all_pos uuid[];
  v_po_id uuid;
  v_po public.purchase_orders%rowtype;
  v_item jsonb;
  v_item_id uuid;
  v_line_id uuid;
  v_product uuid;
  v_line public.purchase_order_items%rowtype;
  v_qty numeric;
  v_cost numeric;
  v_other_received numeric;
  v_keep_ids uuid[] := '{}'::uuid[];
  v_total numeric := 0;
  v_header_po uuid;
  v_payload jsonb;
  v_prod_row record;
  v_clean_slip text;
begin
  if p_id is null or p_user is null or p_date is null or p_stock is null or p_close is null
    or p_currency is null or p_currency not in ('ARS', 'USD') then
    raise exception 'Datos de recepción incompletos';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Ingresá al menos un artículo recibido';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) x
    where nullif(x->>'poItemId', '') is not null
    group by x->>'poItemId'
    having count(*) > 1
  ) then
    raise exception 'Línea de OC repetida en la recepción';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 291));

  select * into v_rec
  from public.purchase_receptions
  where id = p_id
  for update;

  if not found then
    raise exception 'Recepción inexistente';
  end if;

  perform 1 from public.suppliers where id = v_rec.supplier_id for update;

  v_clean_slip := nullif(trim(coalesce(p_slip, '')), '');
  if v_clean_slip is not null and exists (
    select 1
    from public.purchase_receptions
    where supplier_id = v_rec.supplier_id
      and id <> p_id
      and lower(trim(delivery_slip_number)) = lower(v_clean_slip)
  ) then
    raise exception 'El número de remito ya está registrado para este proveedor';
  end if;

  -- Block editing if any item is referenced by a non-voided supplier bill
  if exists (
    select 1
    from public.purchase_reception_items ri
    join public.supplier_bill_lines bl on bl.receipt_item_id = ri.id
    join public.supplier_bills b on b.id = bl.bill_id
    where ri.purchase_reception_id = p_id
      and b.status <> 'Anulado'
  ) then
    raise exception 'Esta recepción tiene un comprobante activo en conciliación. Anulá primero el comprobante en "Completar comprobante y conciliar" para poder editarla.';
  end if;

  -- Lock associated payable if present
  select * into v_purchase
  from public.supplier_purchases
  where purchase_reception_id = p_id
    and status is distinct from 'Anulado'
    and document_type is distinct from 'Nota de Crédito'
  for update;

  if found then
    v_has_purchase := true;
    v_paid := round(coalesce(v_purchase.paid_amount, 0) + coalesce(v_purchase.credit_applied_amount, 0), 2);
    if v_purchase.currency is distinct from p_currency and v_paid > 0 then
      raise exception 'No se puede cambiar la moneda de una recepción que ya tiene pagos o créditos aplicados.';
    end if;
  end if;

  -- Gather all currently linked OCs
  select coalesce(array_agg(distinct x order by x), '{}'::uuid[])
  into v_old_pos
  from (
    select v_rec.purchase_order_id as x where v_rec.purchase_order_id is not null
    union
    select purchase_order_id from public.purchase_reception_orders where purchase_reception_id = p_id
    union
    select poi.purchase_order_id
    from public.purchase_reception_items ri
    join public.purchase_order_items poi on poi.id = ri.purchase_order_item_id
    where ri.purchase_reception_id = p_id
  ) t;

  -- Gather OCs referenced by incoming items
  select coalesce(array_agg(distinct poi.purchase_order_id order by poi.purchase_order_id), '{}'::uuid[])
  into v_new_pos
  from jsonb_array_elements(p_items) x
  join public.purchase_order_items poi on poi.id = nullif(x->>'poItemId', '')::uuid;

  -- Union of old and new OCs so every affected OC is locked and recalculated
  select coalesce(array_agg(distinct x order by x), '{}'::uuid[])
  into v_all_pos
  from (
    select unnest(v_old_pos) as x
    union
    select unnest(v_new_pos) as x
  ) u;

  foreach v_po_id in array v_all_pos loop
    select * into v_po from public.purchase_orders where id = v_po_id for update;
    if not found or v_po.supplier_id <> v_rec.supplier_id then
      raise exception 'OC incompatible con el proveedor de la recepción';
    end if;
    if v_po_id = any(v_new_pos) and v_po.status = 'Cancelado' then
      raise exception 'No se puede vincular una OC cancelada';
    end if;
    if v_po_id = any(v_new_pos) and v_po.currency is not null and v_po.currency <> p_currency then
      raise exception 'La moneda de la recepción debe coincidir con la moneda de sus OCs';
    end if;
  end loop;

  -- Snapshot before state
  select jsonb_build_object(
    'reception', to_jsonb(v_rec),
    'orders', to_jsonb(v_old_pos),
    'items', coalesce((select jsonb_agg(to_jsonb(ri) order by ri.id) from public.purchase_reception_items ri where ri.purchase_reception_id = p_id), '[]'::jsonb),
    'payable', case when v_has_purchase then to_jsonb(v_purchase) else null end
  ) into v_before;

  v_header_po := case when cardinality(v_new_pos) = 1 then v_new_pos[1] else null end;
  v_payload := jsonb_build_object(
    'supplier', v_rec.supplier_id,
    'pos', to_jsonb(v_new_pos),
    'slip', v_clean_slip,
    'date', p_date,
    'currency', p_currency,
    'stock', p_stock,
    'close', p_close,
    'notes', coalesce(p_notes, ''),
    'items', p_items
  );

  -- Update reception header
  update public.purchase_receptions
  set
    purchase_order_id = v_header_po,
    delivery_slip_number = v_clean_slip,
    reception_date = p_date::timestamp at time zone 'America/Argentina/Buenos_Aires',
    currency = p_currency,
    impacts_stock = p_stock,
    notes = coalesce(p_notes, ''),
    request_payload = v_payload
  where id = p_id;

  -- Sync purchase_reception_orders links
  delete from public.purchase_reception_orders where purchase_reception_id = p_id;
  if cardinality(v_new_pos) > 0 then
    insert into public.purchase_reception_orders(purchase_reception_id, purchase_order_id)
    select p_id, unnest(v_new_pos)
    on conflict do nothing;
  end if;

  -- Clear shortfall_closed on affected OCs before recalculating
  if cardinality(v_all_pos) > 0 then
    update public.purchase_order_items
    set shortfall_closed = false
    where purchase_order_id = any(v_all_pos)
      and status <> 'Cancelado'
      and shortfall_closed = true;
  end if;

  -- Collect existing item IDs to preserve
  select coalesce(array_agg(distinct nullif(x->>'id', '')::uuid), '{}'::uuid[])
  into v_keep_ids
  from jsonb_array_elements(p_items) x
  where nullif(x->>'id', '') is not null;

  -- Delete removed items first (triggers sync PO quantities & stock)
  delete from public.purchase_reception_items
  where purchase_reception_id = p_id
    and not (id = any(v_keep_ids));

  -- Upsert incoming items
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := round((v_item->>'quantity')::numeric, 3);
    v_cost := round((v_item->>'unitCost')::numeric, 2);
    if v_qty is null or v_cost is null or v_qty <= 0 or v_cost < 0
      or v_qty::text in ('NaN', 'Infinity', '-Infinity')
      or v_cost::text in ('NaN', 'Infinity', '-Infinity') then
      raise exception 'Cantidad o costo inválidos';
    end if;

    v_item_id := nullif(v_item->>'id', '')::uuid;
    v_line_id := nullif(v_item->>'poItemId', '')::uuid;
    v_product := nullif(v_item->>'productId', '')::uuid;

    if v_line_id is not null then
      select * into v_line from public.purchase_order_items where id = v_line_id for update;
      if not found or not (v_line.purchase_order_id = any(v_new_pos)) or v_line.status = 'Cancelado' then
        raise exception 'Artículo ajeno a la OC o cancelado';
      end if;
      if v_product is distinct from v_line.product_id then
        raise exception 'Producto incompatible con la OC';
      end if;

      select coalesce(sum(quantity_received), 0) + coalesce(v_line.legacy_received_quantity, 0)
      into v_other_received
      from public.purchase_reception_items
      where purchase_order_item_id = v_line_id
        and purchase_reception_id <> p_id;

      if v_qty > greatest(0, v_line.quantity_ordered - v_other_received) then
        raise exception 'La cantidad recibida (%) supera la cantidad pendiente (%) en la OC',
          v_qty, greatest(0, v_line.quantity_ordered - v_other_received);
      end if;
    end if;

    if p_stock and v_product is null then
      raise exception 'Vinculá el artículo a un producto para impactar stock';
    end if;

    if v_item_id is not null and exists (
      select 1 from public.purchase_reception_items
      where id = v_item_id and purchase_reception_id = p_id
    ) then
      update public.purchase_reception_items
      set
        purchase_order_item_id = v_line_id,
        product_id = v_product,
        product_name = case when v_line_id is not null then v_line.raw_product_name else coalesce(v_item->>'productName', product_name) end,
        quantity_received = v_qty,
        unit_cost = v_cost
      where id = v_item_id;
    else
      insert into public.purchase_reception_items(
        purchase_reception_id, purchase_order_item_id, product_id, product_name, quantity_received, unit_cost
      )
      values (
        p_id,
        v_line_id,
        v_product,
        case when v_line_id is not null then v_line.raw_product_name else v_item->>'productName' end,
        v_qty,
        v_cost
      );
    end if;

    v_total := v_total + round(v_qty * v_cost, 2);
  end loop;

  -- Ensure inventory_transactions reflect current impacts_stock even if toggled
  if p_stock is false then
    delete from public.inventory_transactions
    where reference_id = p_id and type = 'Compra';
  elsif v_rec.impacts_stock is false and p_stock is true then
    delete from public.inventory_transactions
    where reference_id = p_id and type = 'Compra';
    for v_prod_row in
      select product_id, sum(quantity_received) as qty
      from public.purchase_reception_items
      where purchase_reception_id = p_id and product_id is not null
      group by product_id
      having sum(quantity_received) > 0
    loop
      insert into public.inventory_transactions(product_id, quantity, type, reference_id, user_id, created_at)
      values (v_prod_row.product_id, v_prod_row.qty, 'Compra', p_id, v_rec.created_by, now());
    end loop;
  end if;

  -- Apply explicit shortfall closure if requested, and recalculate all affected POs
  if p_close and cardinality(v_new_pos) > 0 then
    update public.purchase_order_items
    set status = 'Cumplido', shortfall_closed = true
    where purchase_order_id = any(v_new_pos)
      and status <> 'Cancelado'
      and quantity_received < quantity_ordered;
  end if;

  foreach v_po_id in array v_all_pos loop
    update public.purchase_order_items
    set status = case
      when shortfall_closed or quantity_received >= quantity_ordered then 'Cumplido'
      when quantity_received > 0 then 'Parcial'
      else 'Pendiente'
    end
    where purchase_order_id = v_po_id
      and status <> 'Cancelado';

    perform public.recalculate_purchase_order_status(v_po_id);
  end loop;

  -- Update associated payable in supplier_purchases
  if v_has_purchase then
    if v_total < v_paid - 0.01 then
      raise exception 'El nuevo total (%) es menor a lo ya pagado o aplicado (%) en cuenta corriente.', v_total, v_paid;
    end if;

    update public.supplier_purchases
    set
      invoice_number = case
        when document_type = 'Remito' then coalesce(v_clean_slip, 'REC-' || upper(left(p_id::text, 8)))
        else invoice_number
      end,
      purchase_date = p_date::timestamp at time zone 'America/Argentina/Buenos_Aires',
      total_amount = v_total,
      currency = p_currency,
      purchase_order_id = v_header_po,
      notes = coalesce(p_notes, ''),
      status = case
        when v_paid >= v_total - 0.01 and v_total > 0 then 'Pagado'
        when v_paid > 0 then 'Parcial'
        else 'Pendiente'
      end
    where id = v_purchase.id;
  end if;

  -- Snapshot after state & log audit event
  select jsonb_build_object(
    'reception', (select to_jsonb(r) from public.purchase_receptions r where r.id = p_id),
    'orders', to_jsonb(v_new_pos),
    'affected_orders', to_jsonb(v_all_pos),
    'items', coalesce((select jsonb_agg(to_jsonb(ri) order by ri.id) from public.purchase_reception_items ri where ri.purchase_reception_id = p_id), '[]'::jsonb),
    'payable', case when v_has_purchase then (select to_jsonb(sp) from public.supplier_purchases sp where sp.id = v_purchase.id) else null end
  ) into v_after;

  insert into public.purchase_reception_edit_events(reception_id, actor_id, reason, before_data, after_data)
  values (p_id, p_user, trim(coalesce(p_reason, '')), v_before, v_after);

  -- Re-enqueue Google Sheets sync so mirror reflects edits
  perform public.enqueue_supplier_sheet_job(p_id, true);

  return jsonb_build_object(
    'id', p_id,
    'total', v_total,
    'affectedOrderIds', to_jsonb(v_all_pos)
  );
end;
$$;

revoke all on function public.update_supplier_receipt(uuid, text, date, text, boolean, boolean, text, jsonb, uuid, text) from public, anon, authenticated;
grant execute on function public.update_supplier_receipt(uuid, text, date, text, boolean, boolean, text, jsonb, uuid, text) to service_role;

notify pgrst, 'reload schema';
commit;
