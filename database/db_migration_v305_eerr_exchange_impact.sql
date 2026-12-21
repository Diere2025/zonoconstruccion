-- Migración v305: Vinculación Postventa -> EERR nativo (costo restituido, responsabilidad de fallas y recupero)
begin;

-- 1. Ampliar public.eerr_exchange_reviews con restored_cost y nuevos estados (restocked, carrier_charged)
alter table public.eerr_exchange_reviews
  add column if not exists restored_cost numeric;

alter table public.eerr_exchange_reviews
  drop constraint if exists eerr_exchange_reviews_status_check,
  drop constraint if exists eerr_exchange_reviews_check,
  drop constraint if exists eerr_exchange_reviews_check2,
  drop constraint if exists eerr_exchange_reviews_restored_cost_check;

alter table public.eerr_exchange_reviews
  add constraint eerr_exchange_reviews_status_check check (
    status in (
      'pending',
      'restocked',
      'supplier_requested',
      'supplier_partial',
      'supplier_recognized',
      'supplier_rejected',
      'own_unusable',
      'own_repairable',
      'own_reusable',
      'carrier_charged',
      'other_reviewed'
    )
  ),
  add constraint eerr_exchange_reviews_check check (
    recognized_amount is null or (
      status in ('supplier_partial', 'supplier_recognized', 'carrier_charged')
      and recognized_amount > 0
      and recognized_amount <= 1000000000000
      and recognized_amount = round(recognized_amount, 2)
    )
  ),
  add constraint eerr_exchange_reviews_restored_cost_check check (
    restored_cost is null or (
      status in ('restocked', 'own_reusable', 'own_repairable', 'other_reviewed')
      and restored_cost >= 0
      and restored_cost <= 1000000000000
      and restored_cost = round(restored_cost, 2)
    )
  ),
  add constraint eerr_exchange_reviews_check2 check (
    case
      when left(status, 9) = 'supplier_' then length(trim(supplier)) > 0
      when status = 'carrier_charged' then length(supplier) <= 160
      else supplier = ''
    end
  );

-- 2. Actualizar RPC save_eerr_exchange_review para persistir restored_cost
create or replace function public.save_eerr_exchange_review(
  p_actor uuid,
  p_order uuid,
  p_version integer,
  p_review jsonb
)
returns public.eerr_exchange_reviews
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  previous eerr_exchange_reviews;
  saved eerr_exchange_reviews;
begin
  if not coalesce(can_manage_financial_operations(p_actor), false) then
    raise exception 'Sin permiso para revisar cambios.' using errcode = '42501';
  end if;
  if p_order is null or p_version is null or p_version < 0 or jsonb_typeof(p_review) is distinct from 'object' then
    raise exception 'Revisión inválida.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('eerr-exchange:' || p_order::text, 0));
  perform 1 from orders o
    where o.id = p_order
      and trim(o.legacy_code) ~* '^CAMB([0-9]|[^[:alnum:]_]|$)'
      and lower(trim(coalesce(o.status, ''))) not in ('cancelado', 'cancelada', 'anulado', 'anulada')
    for share;
  if not found or not exists (
    select 1 from deliveries d
    where d.order_id = p_order
      and d.status = 'entregado'
      and d.real_delivery_date < (now() at time zone 'America/Argentina/Buenos_Aires')::date
  ) then
    raise exception 'El pedido debe ser un cambio con entrega confirmada.';
  end if;

  select * into previous from eerr_exchange_reviews where order_id = p_order for update;
  if coalesce(previous.version, 0) <> p_version then
    raise exception 'La revisión cambió. Actualizá el informe antes de guardar.' using errcode = '40001';
  end if;

  insert into eerr_exchange_reviews(
    order_id, status, supplier, recognized_amount, restored_cost, note, version, updated_by
  )
  values (
    p_order,
    p_review->>'status',
    trim(coalesce(p_review->>'supplier', '')),
    nullif(p_review->>'recognized_amount', '')::numeric,
    nullif(p_review->>'restored_cost', '')::numeric,
    trim(coalesce(p_review->>'note', '')),
    p_version + 1,
    p_actor
  )
  on conflict (order_id) do update set
    status = excluded.status,
    supplier = excluded.supplier,
    recognized_amount = excluded.recognized_amount,
    restored_cost = excluded.restored_cost,
    note = excluded.note,
    version = excluded.version,
    updated_by = excluded.updated_by,
    updated_at = now()
  returning * into saved;

  insert into eerr_exchange_review_events(order_id, actor_id, before_value, after_value)
    values (
      p_order,
      p_actor,
      case when previous.order_id is not null then to_jsonb(previous) end,
      to_jsonb(saved)
    );
  return saved;
end $$;

revoke all on function public.save_eerr_exchange_review(uuid, uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.save_eerr_exchange_review(uuid, uuid, integer, jsonb) to service_role;

-- 3. Ampliar public.return_items con responsabilidad de falla y destino de fábrica
alter table public.return_items
  add column if not exists fault_responsibility text not null default 'cliente',
  add column if not exists factory_disposition text,
  add column if not exists responsible_name text not null default '';

alter table public.return_items
  drop constraint if exists return_items_fault_responsibility_check,
  drop constraint if exists return_items_factory_disposition_check;

alter table public.return_items
  add constraint return_items_fault_responsibility_check check (
    fault_responsibility in ('cliente', 'proveedor', 'fabrica', 'fletero', 'zono')
  ),
  add constraint return_items_factory_disposition_check check (
    factory_disposition is null or factory_disposition in ('inutilizable', 'para_reparar', 'recuperable')
  );

-- 4. Índices de apoyo para vinculación rápida desde EERR nativo
create index if not exists idx_customer_claims_exchange_order_id
  on public.customer_claims(exchange_order_id)
  where exchange_order_id is not null;

create index if not exists idx_returns_exchanges_claim_id
  on public.returns_exchanges(claim_id)
  where claim_id is not null;

notify pgrst, 'reload schema';
commit;
