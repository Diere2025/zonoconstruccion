-- Migration v314: Atribución de pedidos a anuncios/campañas Meta Ads + Índice de Conversión
-- Almacena el catálogo de anuncios Meta (ad_id -> campaign_id) y la caché incremental de atribución
-- por pedido leída desde ZTicket (Last-Touch, respetando compras previas del cliente).
begin;

-- 1. Catálogo persistente de anuncios Meta Ads (ad_id -> adset -> campaign -> account)
create table if not exists public.meta_ads_catalog (
  ad_id text primary key,
  account_id text not null,
  account_name text not null,
  currency text not null default 'ARS' check (currency in ('USD', 'ARS')),
  campaign_id text not null,
  campaign_name text not null,
  adset_id text null,
  adset_name text null,
  ad_name text not null,
  ad_status text null,
  effective_status text null,
  title text null,
  body text null,
  thumbnail_url text null,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_meta_ads_catalog_campaign_id
  on public.meta_ads_catalog (campaign_id);

create index if not exists idx_meta_ads_catalog_account_campaign
  on public.meta_ads_catalog (account_id, campaign_id);

alter table public.meta_ads_catalog enable row level security;
revoke all on public.meta_ads_catalog from public, anon, authenticated;
grant all on public.meta_ads_catalog to service_role;

-- 2. Caché de atribución por pedido (ZTicket adReferral + resolución de campaña)
create table if not exists public.order_ad_attributions (
  order_id uuid primary key references public.orders(id) on delete cascade,
  zticket_id text null,
  zticket_numeric_id integer null,
  zticket_whatsapp_id integer null,
  zticket_line_name text null,
  zticket_contact_id text null,
  zticket_contact_number text null,
  link_provider text not null check (link_provider in ('zticket', 'whaticket', 'none', 'other')),
  attribution_status text not null check (attribution_status in ('ad_attributed', 'no_ad_referral', 'untraceable_link', 'zticket_error')),
  ad_id text null,
  ad_title text null,
  ad_body text null,
  ad_source_url text null,
  ad_clicked_at timestamptz null,
  first_ad_id text null,
  first_ad_clicked_at timestamptz null,
  touchpoints_count integer not null default 0,
  campaign_id text null,
  campaign_name text null,
  adset_id text null,
  adset_name text null,
  ad_name text null,
  account_id text null,
  account_name text null,
  ticket_tags text[] not null default array[]::text[],
  scanned_messages_count integer not null default 0,
  last_error text null,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_order_ad_attributions_campaign_id
  on public.order_ad_attributions (campaign_id)
  where campaign_id is not null;

create index if not exists idx_order_ad_attributions_ad_id
  on public.order_ad_attributions (ad_id)
  where ad_id is not null;

create index if not exists idx_order_ad_attributions_status
  on public.order_ad_attributions (attribution_status);

create index if not exists idx_order_ad_attributions_synced_at
  on public.order_ad_attributions (synced_at desc);

alter table public.order_ad_attributions enable row level security;
revoke all on public.order_ad_attributions from public, anon, authenticated;
grant all on public.order_ad_attributions to service_role;

-- 3. Índice parcial para detectar compras previas válidas por cliente al instante
create index if not exists idx_orders_client_valid_order_date
  on public.orders (client_id, order_date desc, created_at desc)
  where client_id is not null
    and status <> 'Cancelado'
    and coalesce(employee_withdrawal, false) = false;

-- 4. RPC de lectura rápida de pedidos válidos con historial de cliente y atribución
create or replace function public.get_orders_for_attribution(
  p_from date,
  p_to date,
  p_delivered_only boolean default false
)
returns table (
  order_id uuid,
  legacy_code text,
  order_date date,
  created_at timestamptz,
  status text,
  channel text,
  total_amount numeric,
  client_id uuid,
  customer_name text,
  whaticket_link text,
  advertising_source_name text,
  order_medium_name text,
  seller_name text,
  prior_orders_count integer,
  last_prior_order_date date,
  last_prior_order_at timestamptz,
  link_provider text,
  attribution_status text,
  zticket_id text,
  zticket_numeric_id integer,
  zticket_line_name text,
  ad_id text,
  ad_title text,
  ad_source_url text,
  ad_clicked_at timestamptz,
  first_ad_id text,
  first_ad_clicked_at timestamptz,
  touchpoints_count integer,
  campaign_id text,
  campaign_name text,
  adset_id text,
  adset_name text,
  ad_name text,
  account_id text,
  account_name text,
  ticket_tags text[],
  last_error text,
  synced_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    o.id as order_id,
    o.legacy_code,
    o.order_date,
    o.created_at,
    o.status,
    o.channel,
    coalesce(o.total_amount, 0)::numeric as total_amount,
    o.client_id,
    o.customer_name,
    o.whaticket_link,
    src.name as advertising_source_name,
    med.name as order_medium_name,
    sel.full_name as seller_name,
    coalesce(prior.cnt, 0)::integer as prior_orders_count,
    prior.last_date as last_prior_order_date,
    prior.last_created_at as last_prior_order_at,
    attr.link_provider,
    attr.attribution_status,
    attr.zticket_id,
    attr.zticket_numeric_id,
    attr.zticket_line_name,
    attr.ad_id,
    coalesce(attr.ad_title, cat.title) as ad_title,
    attr.ad_source_url,
    attr.ad_clicked_at,
    attr.first_ad_id,
    attr.first_ad_clicked_at,
    coalesce(attr.touchpoints_count, 0)::integer as touchpoints_count,
    coalesce(cat.campaign_id, attr.campaign_id) as campaign_id,
    coalesce(cat.campaign_name, attr.campaign_name) as campaign_name,
    coalesce(cat.adset_id, attr.adset_id) as adset_id,
    coalesce(cat.adset_name, attr.adset_name) as adset_name,
    coalesce(cat.ad_name, attr.ad_name) as ad_name,
    coalesce(cat.account_id, attr.account_id) as account_id,
    coalesce(cat.account_name, attr.account_name) as account_name,
    coalesce(attr.ticket_tags, array[]::text[]) as ticket_tags,
    attr.last_error,
    attr.synced_at
  from public.orders o
  left join public.advertising_sources src on src.id = o.advertising_source_id
  left join public.order_mediums med on med.id = o.order_medium_id
  left join public.sellers sel on sel.id = o.seller_id
  left join public.order_ad_attributions attr on attr.order_id = o.id
  left join public.meta_ads_catalog cat on cat.ad_id = attr.ad_id
  left join lateral (
    select
      count(*)::integer as cnt,
      max(o2.order_date) as last_date,
      max(o2.created_at) as last_created_at
    from public.orders o2
    where o.client_id is not null
      and o2.client_id = o.client_id
      and o2.status <> 'Cancelado'
      and coalesce(o2.employee_withdrawal, false) = false
      and o2.order_date < o.order_date
  ) prior on true
  where o.order_date >= p_from
    and o.order_date <= p_to
    and o.status <> 'Cancelado'
    and coalesce(o.employee_withdrawal, false) = false
    and (not p_delivered_only or o.status = 'Entregado')
  order by o.order_date desc, o.created_at desc;
$$;

revoke all on function public.get_orders_for_attribution(date, date, boolean) from public, anon, authenticated;
grant execute on function public.get_orders_for_attribution(date, date, boolean) to service_role;

commit;
