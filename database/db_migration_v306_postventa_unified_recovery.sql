-- Migración v306: Circuito unificado de Postventa, Tickets de Cambio con Proveedor (PROV-xxxx),
-- integración con Segunda/Outlet, coordinación de entrega y mensajes automáticos para vendedoras/clientes.
begin;

-- 1. Ampliar customer_claims con destino de recupero, mensaje al cliente y coordinación de entrega
alter table public.customer_claims
  add column if not exists client_message text not null default '',
  add column if not exists recovery_disposition text not null default 'pendiente',
  add column if not exists recovery_notes text not null default '',
  add column if not exists recovery_updated_by uuid,
  add column if not exists recovery_updated_by_name text not null default '',
  add column if not exists recovery_updated_at timestamptz,
  add column if not exists outlet_unit_id uuid references public.outlet_units(id) on delete set null,
  add column if not exists delivery_mode text not null default 'envio',
  add column if not exists coordination_notes text not null default '',
  add column if not exists coordination_updated_by uuid,
  add column if not exists coordination_updated_by_name text not null default '',
  add column if not exists coordination_updated_at timestamptz;

alter table public.customer_claims
  drop constraint if exists customer_claims_recovery_disposition_check,
  drop constraint if exists customer_claims_delivery_mode_check;

alter table public.customer_claims
  add constraint customer_claims_recovery_disposition_check check (
    recovery_disposition in (
      'pendiente',
      'reingreso_stock',
      'segunda_outlet',
      'cambio_proveedor',
      'fabrica_reparar',
      'fabrica_perdida',
      'fletero',
      'perdida_empresa',
      'sin_retiro'
    )
  ),
  add constraint customer_claims_delivery_mode_check check (
    delivery_mode in ('envio', 'retiro_deposito')
  );

-- 2. Ampliar return_items con vínculo opcional a unidad Segunda/Outlet
alter table public.return_items
  add column if not exists outlet_unit_id uuid references public.outlet_units(id) on delete set null;

-- 3. Evolucionar warranty_claims en Tickets de Orden de Cambio con Proveedor (PROV-xxxx)
alter table public.warranty_claims
  alter column return_id drop not null,
  alter column supplier_id drop not null,
  add column if not exists ticket_code text,
  add column if not exists claim_id uuid references public.customer_claims(id) on delete set null,
  add column if not exists claim_code text not null default '',
  add column if not exists exchange_order_id uuid references public.orders(id) on delete set null,
  add column if not exists exchange_order_code text not null default '',
  add column if not exists supplier_name text not null default '',
  add column if not exists quantity numeric not null default 1,
  add column if not exists estimated_cost numeric,
  add column if not exists physical_stage text not null default 'en_cliente',
  add column if not exists supplier_reference text not null default '',
  add column if not exists recovery_type text,
  add column if not exists recovered_amount numeric,
  add column if not exists claimed_at timestamptz,
  add column if not exists resolved_at timestamptz,
  add column if not exists outlet_unit_id uuid references public.outlet_units(id) on delete set null,
  add column if not exists photos jsonb not null default '[]'::jsonb;

alter table public.warranty_claims
  drop constraint if exists warranty_claims_supplier_claim_status_check,
  drop constraint if exists warranty_claims_physical_stage_check,
  drop constraint if exists warranty_claims_recovery_type_check,
  drop constraint if exists warranty_claims_recovered_amount_check;

alter table public.warranty_claims
  add constraint warranty_claims_supplier_claim_status_check check (
    supplier_claim_status in (
      'no_reclamado',
      'enviado_a_fabrica',
      'aprobado_por_proveedor',
      'rechazado_por_proveedor',
      'pendiente_reclamo',
      'reclamado',
      'aprobado_esperando',
      'cerrado_recuperado',
      'cerrado_rechazado'
    )
  ),
  add constraint warranty_claims_physical_stage_check check (
    physical_stage in ('en_cliente', 'en_deposito', 'enviado_proveedor', 'resuelto')
  ),
  add constraint warranty_claims_recovery_type_check check (
    recovery_type is null or recovery_type in ('reposicion_fisica', 'nota_credito', 'descuento_cta_cte', 'sin_recupero')
  ),
  add constraint warranty_claims_recovered_amount_check check (
    recovered_amount is null or (recovered_amount >= 0 and recovered_amount <= 1000000000000)
  );

create unique index if not exists idx_warranty_claims_ticket_code
  on public.warranty_claims(ticket_code)
  where ticket_code is not null;

create index if not exists idx_warranty_claims_claim_id
  on public.warranty_claims(claim_id)
  where claim_id is not null;

create index if not exists idx_warranty_claims_exchange_order_id
  on public.warranty_claims(exchange_order_id)
  where exchange_order_id is not null;

notify pgrst, 'reload schema';
commit;
