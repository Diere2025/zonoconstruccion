-- Migration v309: Agregar campaign_id a meta_ads_daily_campaigns para evitar duplicados al renombrar campañas en Meta Ads
begin;

alter table public.meta_ads_daily_campaigns
  add column if not exists campaign_id text;

create index if not exists idx_meta_ads_daily_campaigns_account_campaign_id_date
  on public.meta_ads_daily_campaigns (account_name, campaign_id, date_ar desc)
  where campaign_id is not null;

commit;
