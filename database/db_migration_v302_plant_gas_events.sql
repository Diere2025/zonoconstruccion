-- Migration v302: Registro nativo de cargas y lecturas de gas de planta (Zeppelin)
-- Con respaldo automático hacia la planilla Costos Operativos Fabricación -> Carga
begin;

create table if not exists public.plant_gas_events (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  event_date date not null,
  event_time text not null default '',
  event_type text not null check (event_type in ('Recarga', 'Lectura')),
  percentage_before numeric(6, 2) not null default 0,
  charge_liters numeric(12, 2) not null default 0,
  percentage_after numeric(6, 2) not null default 0,
  price_per_liter numeric(14, 6) not null default 0,
  total_cost numeric(14, 2) not null default 0,
  receipt_number text not null default '',
  observations text not null default '',
  sheet_row_number integer,
  sheet_synced_at timestamptz,
  sheet_sync_error text,
  source text not null default 'erp' check (source in ('sheet_backfill', 'erp')),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_plant_gas_events_date_time
  on public.plant_gas_events (event_date desc, event_time desc);

alter table public.plant_gas_events enable row level security;

revoke all on public.plant_gas_events from public, anon, authenticated;
grant all on public.plant_gas_events to service_role;

commit;
