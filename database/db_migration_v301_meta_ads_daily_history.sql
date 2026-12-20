-- Migration v301: Histórico nativo diario de campañas Meta Ads en Postgres
-- Reemplaza la lectura histórica de la planilla AdsAutomático Pro2.0 (CálculoParaEERR)
begin;

create table if not exists public.meta_ads_daily_campaigns (
  id uuid primary key default gen_random_uuid(),
  record_key text not null unique,
  date_ar date not null,
  account_name text not null,
  currency text not null default 'USD' check (currency in ('USD', 'ARS')),
  campaign_name text not null,
  messages integer not null default 0,
  comments integer not null default 0,
  reactions integer not null default 0,
  ctr text not null default '',
  cpr_usd numeric(14, 4) not null default 0,
  spend_usd numeric(14, 4) not null default 0,
  reach integer not null default 0,
  impressions integer not null default 0,
  frequency numeric(10, 4) not null default 0,
  cpm text not null default '',
  fee_percent text not null default '',
  exchange_rate numeric(14, 4) not null default 0,
  spend_ars numeric(14, 2) not null default 0,
  fee_ars numeric(14, 2) not null default 0,
  source text not null default 'sheet_backfill' check (source in ('sheet_backfill', 'meta_api', 'manual')),
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_meta_ads_daily_campaigns_date_ar
  on public.meta_ads_daily_campaigns (date_ar desc);

create index if not exists idx_meta_ads_daily_campaigns_account_date
  on public.meta_ads_daily_campaigns (account_name, date_ar desc);

alter table public.meta_ads_daily_campaigns enable row level security;

revoke all on public.meta_ads_daily_campaigns from public, anon, authenticated;
grant all on public.meta_ads_daily_campaigns to service_role;

commit;
