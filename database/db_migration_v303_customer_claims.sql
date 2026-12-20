-- Migration v303: Registro nativo de reclamos y cambios de clientes en Postgres
-- Reemplaza la lectura de Reclamos general (Pendientes) con respaldo automático ERP -> Sheets
begin;

create table if not exists public.customer_claims (
  id uuid primary key default gen_random_uuid(),
  claim_code text not null unique,
  order_code text not null default '',
  claim_date date,
  delivery_date date,
  order_date date,
  deadline_date date,
  customer_name text not null default '',
  phone text not null default '',
  phone2 text not null default '',
  email text not null default '',
  detail text not null default '',
  group_message text not null default '',
  sale_origin text not null default '',
  seller_name text not null default '',
  status text not null default 'Pendiente',
  locality text not null default '',
  address text not null default '',
  maps_link text not null default '',
  product_type text not null default '',
  payment_method text not null default '',
  dni_cuit text not null default '',
  payment_status text not null default '',
  sheet_row_number integer,
  sheet_synced_at timestamptz,
  sheet_sync_error text,
  source text not null default 'erp' check (source in ('sheet_backfill', 'erp')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_customer_claims_order_code
  on public.customer_claims (order_code);

create index if not exists idx_customer_claims_claim_date
  on public.customer_claims (claim_date desc);

alter table public.customer_claims enable row level security;

revoke all on public.customer_claims from public, anon, authenticated;
grant all on public.customer_claims to service_role;

commit;
