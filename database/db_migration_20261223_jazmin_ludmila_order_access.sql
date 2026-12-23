-- Permitir acceso cruzado entre Jazmín Sánchez y Ludmila Krenz sobre pedidos
-- para consultar, revisar y modificar ventas de la otra vendedora.
-- Jazmín Sánchez: 13430e05-b61a-4a3f-9fc3-152d377c4b0c
-- Ludmila Krenz: 54b2d319-8f6f-47ff-b794-b7731978410a (y legacy 8207801b-b6cb-48cc-af0f-d2f9f2c98032)

begin;

create or replace function public.can_access_seller_order(p_seller_id uuid)
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select
    p_seller_id is not null
    and (
      p_seller_id = (select auth.uid())
      or (
        (select auth.uid()) in (
          '13430e05-b61a-4a3f-9fc3-152d377c4b0c'::uuid,
          '54b2d319-8f6f-47ff-b794-b7731978410a'::uuid,
          '8207801b-b6cb-48cc-af0f-d2f9f2c98032'::uuid
        )
        and p_seller_id in (
          '13430e05-b61a-4a3f-9fc3-152d377c4b0c'::uuid,
          '54b2d319-8f6f-47ff-b794-b7731978410a'::uuid,
          '8207801b-b6cb-48cc-af0f-d2f9f2c98032'::uuid
        )
      )
    );
$$;

revoke all on function public.can_access_seller_order(uuid) from public, anon;
grant execute on function public.can_access_seller_order(uuid) to authenticated;

-- ORDERS
alter policy "Sellers and admins can view orders" on public.orders
  using ((select public.can_access_seller_order(seller_id)) or (select public.is_admin()));

alter policy "Sellers can update their own orders" on public.orders
  using ((select public.can_access_seller_order(seller_id)) or (select public.is_admin()));

-- ORDER_ITEMS
alter policy "Sellers and admins can view order items" on public.order_items
  using (
    (select public.is_admin())
    or exists (
      select 1 from public.orders
      where orders.id = order_items.order_id
        and (select public.can_access_seller_order(orders.seller_id))
    )
  );

alter policy "Sellers can insert order items" on public.order_items
  with check (
    exists (
      select 1 from public.orders
      where orders.id = order_items.order_id
        and (select public.can_access_seller_order(orders.seller_id))
    )
  );

alter policy "Sellers can insert their own order items" on public.order_items
  with check (
    exists (
      select 1 from public.orders
      where orders.id = order_items.order_id
        and (select public.can_access_seller_order(orders.seller_id))
    )
  );

alter policy "Sellers can update their own order items" on public.order_items
  using (
    (select public.is_admin())
    or exists (
      select 1 from public.orders
      where orders.id = order_items.order_id
        and (select public.can_access_seller_order(orders.seller_id))
    )
  );

alter policy "Sellers can delete their own order items" on public.order_items
  using (
    (select public.is_admin())
    or exists (
      select 1 from public.orders
      where orders.id = order_items.order_id
        and (select public.can_access_seller_order(orders.seller_id))
    )
  );

-- ORDER_SYNC_JOBS
alter policy order_sync_jobs_read on public.order_sync_jobs
  using (
    (select public.can_access_seller_order(seller_id))
    or submitted_by = (select auth.uid())
    or exists (
      select 1 from public.sellers
      where sellers.id = (select auth.uid()) and sellers.role = 'admin'
    )
  );

create or replace function public.mark_order_sync_read(job_id uuid)
returns void
language sql
security definer
set search_path = public, pg_temp
as $$
  update public.order_sync_jobs set read_at = now()
  where id = job_id
    and (
      public.can_access_seller_order(seller_id)
      or submitted_by = auth.uid()
      or exists (select 1 from public.sellers where id = auth.uid() and role = 'admin')
    );
$$;

-- OUTLET ASSIGNMENTS & UNITS (para poder abrir/editar pedidos con unidades de outlet)
alter policy outlet_assignment_read on public.outlet_assignments
  using (
    public.outlet_is_admin()
    or exists (
      select 1 from public.orders o
      where o.id = outlet_assignments.order_id
        and (select public.can_access_seller_order(o.seller_id))
    )
  );

alter policy outlet_seller_read on public.outlet_units
  using (
    public.outlet_can_sell()
    and (
      state = 'available'
      or exists (
        select 1 from public.outlet_assignments a
        join public.orders o on o.id = a.order_id
        where a.unit_id = outlet_units.id
          and (select public.can_access_seller_order(o.seller_id))
      )
    )
  );

-- REACTIVATE_ORDER: permitir que Jazmín/Ludmila reactiven pedidos de la otra vendedora
create or replace function public.reactivate_order(p_order_id uuid)
returns public.orders
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_item record;
  v_reserved numeric;
  v_original_status text;
  v_caller uuid := auth.uid();
begin
  if v_caller is null then raise exception 'Sesión requerida'; end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Pedido no encontrado'; end if;
  if not public.can_access_seller_order(v_order.seller_id) and not exists (
    select 1 from public.sellers where id = v_caller and role = 'admin'
  ) then raise exception 'Sin permiso para reactivar este pedido'; end if;
  if v_order.status not in ('Cancelado', 'Anulado') then
    raise exception 'El pedido ya no está anulado';
  end if;
  if v_order.channel is distinct from 'mayorista' and nullif(trim(v_order.legacy_code), '') is null then
    raise exception 'El pedido no tiene código de planilla. Revisá su sincronización antes de reactivarlo';
  end if;
  v_original_status := v_order.status;

  perform 1 from public.deliveries where order_id = p_order_id for update;
  if exists (select 1 from public.deliveries where order_id = p_order_id
    and (lower(trim(coalesce(status, ''))) = 'entregado' or real_delivery_date is not null
      or ((carrier_id is not null or route_sheet_id is not null)
        and (lower(trim(coalesce(status, ''))) not in
          ('fallido', 'postergado', 'anulado', 'cancelado', 'no entregado')
          or lower(trim(coalesce(failure_reason, ''))) in ('pendiente_ruteo', 'pendiente ruteo'))))) then
    raise exception 'El pedido tiene una entrega ejecutada o asignada. Revisá stock y ruteo antes de reactivarlo';
  end if;

  delete from public.inventory_transactions where reference_id = p_order_id and type = 'Entrega';

  for v_item in
    with desired as (
      select product_id, sum(quantity)::numeric as quantity
        from public.order_items where order_id = p_order_id and product_id is not null
        group by product_id
    ), ledger as (
      select product_id, sum(case when type = 'Reserva Pedido' then quantity
        when type = 'Cancelacion Pedido' then -quantity else 0 end)::numeric as reserved
        from public.inventory_transactions where reference_id = p_order_id
          and type in ('Reserva Pedido', 'Cancelacion Pedido') group by product_id
    )
    select coalesce(d.product_id, l.product_id) as product_id,
      coalesce(d.quantity, 0) as quantity, coalesce(l.reserved, 0) as reserved
      from desired d full join ledger l using(product_id)
  loop
    v_reserved := v_item.reserved;
    if v_reserved < v_item.quantity then
      insert into public.inventory_transactions(product_id, quantity, type, reference_id, user_id)
      values(v_item.product_id, v_item.quantity - v_reserved, 'Reserva Pedido', p_order_id, v_caller);
    elsif v_reserved > v_item.quantity then
      insert into public.inventory_transactions(product_id, quantity, type, reference_id, user_id)
      values(v_item.product_id, v_reserved - v_item.quantity, 'Cancelacion Pedido', p_order_id, v_caller);
    end if;
  end loop;

  update public.orders set status = 'Pendiente', cancel_reason = null
    where id = p_order_id returning * into v_order;
  insert into public.order_history(order_id, changed_by_id, changed_by_name,
    change_reason, original_data, modified_data, changed_at)
  values(p_order_id, v_caller, coalesce((select full_name from public.sellers where id = v_caller), 'Vendedor'),
    'Reactivación de pedido', jsonb_build_object('status', v_original_status),
    jsonb_build_object('status', 'Pendiente'), now());
  return v_order;
end $$;

-- CAPTURE_ORDER_MODIFICATION_NOTICE: conservar el dato de si modificó otro/a vendedor/a en el respaldo del trigger
create or replace function public.capture_order_modification_notice()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order_seller_id uuid;
  v_order_seller_name text;
  v_modified_other boolean := false;
begin
  if new.modified_data->>'sync_monitor' is distinct from 'true'
     or not (new.modified_data ? 'items')
     or exists(select 1 from orders o where o.id = new.order_id
       and o.channel = 'mayorista' and o.seller_id <> '3820a0fe-bb0a-4a84-ad85-79e49868cad7')
  then
    return new;
  end if;

  select o.seller_id, s.full_name
    into v_order_seller_id, v_order_seller_name
  from public.orders o
  left join public.sellers s on s.id = o.seller_id
  where o.id = new.order_id;

  v_modified_other := (
    new.changed_by_id is not null
    and v_order_seller_id is not null
    and new.changed_by_id is distinct from v_order_seller_id
    and not exists (select 1 from public.sellers where id = new.changed_by_id and role = 'admin')
  );

  insert into order_modification_notices(id, order_id, original_code, code, details)
  values(
    new.id,
    new.order_id,
    coalesce(new.original_data->>'legacy_code', ''),
    coalesce(new.modified_data->>'legacy_code', ''),
    jsonb_build_object(
      'clientName', new.modified_data->>'customer_name',
      'sellerName', coalesce(v_order_seller_name, new.changed_by_name),
      'modifiedByName', case when v_modified_other then new.changed_by_name else null end,
      'modifiedOtherSeller', v_modified_other
    )
  ) on conflict do nothing;
  return new;
end $$;

notify pgrst, 'reload schema';

commit;
