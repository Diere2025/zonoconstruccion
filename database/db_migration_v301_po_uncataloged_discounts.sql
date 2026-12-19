begin;

alter table public.purchase_order_items
  drop constraint if exists purchase_order_items_unit_cost_check;

alter table public.purchase_order_items
  add constraint purchase_order_items_unit_cost_check
  check (product_id is null or unit_cost >= (0)::numeric);

create or replace function public.recalculate_purchase_order_status(v_po_id uuid)
returns void
language plpgsql
as $function$
declare
  v_po_current_status varchar(50);
  v_all_completed boolean;
  v_any_received boolean;
  v_any_active boolean;
  v_any_physical boolean;
  v_rec record;
begin
  if v_po_id is null then
    return;
  end if;

  select status into v_po_current_status
  from public.purchase_orders
  where id = v_po_id;

  if v_po_current_status = 'Cancelado' or v_po_current_status = 'Anulado' then
    return;
  end if;

  v_all_completed := true;
  v_any_received := false;
  v_any_active := false;
  v_any_physical := false;

  for v_rec in
    select product_id, quantity_ordered, quantity_received, unit_cost, status
    from public.purchase_order_items
    where purchase_order_id = v_po_id
  loop
    if v_rec.status <> 'Cancelado' then
      v_any_active := true;
    end if;

    -- Non-cataloged negative lines represent global discounts/bonuses, not physical warehouse receipts.
    if v_rec.status <> 'Cancelado' and v_rec.product_id is null and coalesce(v_rec.unit_cost, 0) < 0 then
      continue;
    end if;

    if v_rec.status <> 'Cancelado' then
      v_any_physical := true;
    end if;

    if v_rec.status <> 'Cumplido' and v_rec.status <> 'Cancelado' then
      v_all_completed := false;
    end if;

    if v_rec.quantity_received > 0 or v_rec.status = 'Parcial' then
      v_any_received := true;
    end if;
  end loop;

  if not v_any_active then
    update public.purchase_orders set status = 'Cancelado' where id = v_po_id;
  elsif v_any_physical and v_all_completed then
    update public.purchase_orders set status = 'Cumplido' where id = v_po_id;
  elsif v_any_received then
    update public.purchase_orders set status = 'Parcial' where id = v_po_id;
  else
    update public.purchase_orders set status = 'Pendiente' where id = v_po_id;
  end if;
end;
$function$;

notify pgrst, 'reload schema';

commit;
