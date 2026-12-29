-- ZTicket automated first-contact lead responder, follow-ups (Insistencia 1 & 2) and silent auto-close.
-- Starts disabled and in dry_run mode (pilot line: Linea 8386, whatsappId = 4).
begin;

create table if not exists public.zticket_lead_config (
  id boolean primary key default true check (id = true),
  enabled boolean not null default false,
  dry_run boolean not null default true,
  enabled_whatsapp_ids integer[] not null default array[4]::integer[],
  debounce_seconds integer not null default 30 check (debounce_seconds between 5 and 300),
  insist1_delay_hours numeric(5,2) not null default 4.0 check (insist1_delay_hours >= 1),
  insist2_delay_hours numeric(5,2) not null default 8.0 check (insist2_delay_hours >= 4),
  auto_close_delay_hours numeric(5,2) not null default 24.0 check (auto_close_delay_hours >= 4),
  jazmin_user_id integer not null default 3,
  ludmila_user_id integer not null default 4,
  bot_user_id integer null default 6,
  bot_queue_id integer null default 9,
  sales_queue_id integer null default 6,
  shift_cutoff_minute integer not null default 1050 check (shift_cutoff_minute between 0 and 1439), -- 17:30 AR
  night_start_minute integer not null default 1320 check (night_start_minute between 0 and 1439),   -- 22:00 AR
  day_start_minute integer not null default 540 check (day_start_minute between 0 and 1439),        -- 09:00 AR
  insist_start_minute integer not null default 540 check (insist_start_minute between 0 and 1439),  -- 09:00 AR
  insist_end_minute integer not null default 1230 check (insist_end_minute between 0 and 1439),     -- 20:30 AR
  insist_min_spacing_seconds integer not null default 60 check (insist_min_spacing_seconds between 15 and 600),
  insist_max_per_cycle integer not null default 1 check (insist_max_per_cycle between 1 and 10),
  auto_close_tag text not null default 'Sin respuesta auto',
  ai_enabled boolean not null default true,
  ai_model text not null default 'gemini-3.5-flash-lite',
  ai_min_confidence numeric(3,2) not null default 0.85 check (ai_min_confidence between 0.50 and 1.00),
  detect_from timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.zticket_lead_config
  add column if not exists ai_enabled boolean not null default true,
  add column if not exists ai_model text not null default 'gemini-3.5-flash-lite',
  add column if not exists ai_min_confidence numeric(3,2) not null default 0.85,
  add column if not exists bot_user_id integer null default 6,
  add column if not exists bot_queue_id integer null default 9,
  add column if not exists sales_queue_id integer null default 6,
  add column if not exists insist_min_spacing_seconds integer not null default 60,
  add column if not exists insist_max_per_cycle integer not null default 1;

update public.zticket_lead_config
   set bot_user_id = coalesce(bot_user_id, 6),
       bot_queue_id = coalesce(bot_queue_id, 9),
       sales_queue_id = coalesce(sales_queue_id, 6),
       enabled_whatsapp_ids = case when enabled_whatsapp_ids = array[4]::integer[] then array[4, 1]::integer[] else enabled_whatsapp_ids end,
       insist_start_minute = case when insist_start_minute = 510 then 540 else insist_start_minute end,
       day_start_minute = case when day_start_minute = 480 then 540 else day_start_minute end,
       insist2_delay_hours = case when insist2_delay_hours = 28.0 then 8.0 else insist2_delay_hours end,
       updated_at = now()
 where id = true;

update public.zticket_lead_config
   set ai_model = 'gemini-3.5-flash-lite',
       updated_at = now()
 where id = true and ai_model = 'gpt-4.1-mini';

insert into public.zticket_lead_config (id)
values (true)
on conflict (id) do nothing;

create table if not exists public.zticket_lead_rules (
  id text primary key,
  enabled boolean not null default true,
  priority integer not null default 100,
  whatsapp_ids integer[] null,
  product_key text not null,
  quick_message_shortcut text null,
  ad_source_ids text[] not null default array[]::text[],
  trigger_patterns text[] not null default array[]::text[],
  tag_name text not null,
  fallback_media_path text null,
  fallback_file_name text null,
  fallback_body text null,
  insist2_quick_message_shortcut text null,
  insist2_media_path text null,
  insist2_file_name text null,
  insist2_body text null,
  updated_at timestamptz not null default now()
);

insert into public.zticket_lead_rules (
  id, enabled, priority, whatsapp_ids, product_key, quick_message_shortcut,
  trigger_patterns, tag_name,
  fallback_media_path, fallback_file_name, fallback_body,
  insist2_quick_message_shortcut, insist2_media_path, insist2_file_name, insist2_body
) values
(
  'will_electrico_8386',
  true,
  10,
  array[4]::integer[],
  'will_cooper',
  'termotanquewill',
  array[
    'termotanques?\s+el[eé]ctricos?\s+will',
    'termotanque\s+cooper',
    'termotanques?\s+cooper'
  ],
  'Linea Termotanque',
  'quickMessage/01_zticket_lista_precios_will_1x1.jpg',
  '01_zticket_lista_precios_will_1x1.jpg',
  E'💧 *Termotanques Eléctricos WILL* (220V · Enchufás y listo)\n\n• *25 L* _(1–2 pers.)_: *$229.000*\n• *50 L* _(2–3 pers.)_: *$249.900* ⭐\n• *80 L* _(3–4 pers.)_: *$284.900* ⭐\n• *100 L* _(4–5 pers.)_: *$309.900*\n\n✅ Doble conexión (sup. o inf.) · Colgar o apoyar\n🛡️ *12 meses de garantía oficial* · 1500 W\n🚚 *Envío gratis* (CABA/GBA) · *Pagás al recibir*',
  'medidaswill',
  'quickMessage/07_zticket_medidas_will_1x1.jpg',
  '07_zticket_medidas_will_1x1.jpg',
  E'📏 *Medidas Termotanques Eléctricos WILL*\n_(alto × diámetro)_\n\n• *25 L:* 45 × 37 cm _(1–2 pers.)_\n• *50 L:* 73 × 37 cm _(2–3 pers.)_\n• *80 L:* 105 × 37 cm _(3–4 pers.)_\n• *100 L:* 120 × 37 cm _(4–5 pers.)_\n\n🔌 220V · 1500 W · Doble conexión (sup. o inf.) · Colgar o apoyar.'
),
(
  'universal_bigas_8386',
  true,
  5,
  array[4]::integer[],
  'universal_bigas',
  'termotanquegas',
  array[
    '\ba\s*gas\b',
    '\bgas\s+natural\b',
    '\bbigas\b'
  ],
  'Linea Termotanque',
  'quickMessage/termotanquegas.jpg',
  'termotanquegas.jpg',
  E'🔥 *AGUA CALIENTE SIEMPRE Y CON SEGURIDAD TOTAL* 🔥\nInstalá un *Termotanque a Gas Universal BIGAS (Classic Line)* y olvidate de las preocupaciones.\n\n✅ *Sistema Bigas:* Adaptable para gas natural o envasado.\n✅ *Triple Seguridad:* Válvula de corte de gas, sensor de tiraje y válvula de presión.\n✅ *Mayor Duración:* Tanque de acero enlozado extravitrificado con barra anticorrosiva (ánodo de magnesio).\n✅ *Instalación Flexible:* Apto para colgar o apoyar (Salida Superior), funciona con baja presión de agua.\n✅ *Garantía Total:* 🛡️ 12 meses de garantía oficial Universal.\n\n🏷️ *PROMO INGRESO — 5% OFF YA APLICADO* (De contado contra entrega):\n\n🔥 *Universal - Termotanque BIGAS (S. Superior)* 🔥\n* 🛒 *55 Litros (TU55):* ✨ *$319.000* _(5% OFF incluido)_\n* 🛒 *80 Litros (TU80):* ✨ *$345.000* _(5% OFF incluido)_\n\n💳 Podés abonar en *3 o 6 cuotas* con tarjeta de crédito, consultanos los valores.\n🚛 *¡Aboná al recibir en tu domicilio!*',
  'medidatermogas',
  'quickMessage/medidatermogas_v2_dic2026.jpg',
  'medidatermogas_v2_dic2026.jpg',
  E'📏 *MEDIDAS — TERMOTANQUES A GAS UNIVERSAL (SISTEMA BIGAS)*\n_(Gas Natural o Envasado · Aptos para apoyar y colgar)_\n\n▪️ *55 Litros (TU-55):* Alto *82 cm* × Diámetro *43 cm* · 4.650 / 4.350 kcal/h\n▪️ *80 Litros (TU-80):* Alto *110 cm* × Diámetro *43 cm* · 6.000 kcal/h'
)
on conflict (id) do nothing;

-- Sync WILL rule fallback copy, enabled lines (8386 + 0399), and Meta ad_source_ids
update public.zticket_lead_rules
   set whatsapp_ids = array[4, 1]::integer[],
       quick_message_shortcut = 'termotanquewill',
       fallback_media_path = 'quickMessage/01_zticket_lista_precios_will_1x1.jpg',
       fallback_file_name = '01_zticket_lista_precios_will_1x1.jpg',
       fallback_body = E'💧 *Termotanques Eléctricos WILL* (220V · Enchufás y listo)\n\n• *25 L* _(1–2 pers.)_: *$229.000*\n• *50 L* _(2–3 pers.)_: *$249.900* ⭐\n• *80 L* _(3–4 pers.)_: *$284.900* ⭐\n• *100 L* _(4–5 pers.)_: *$309.900*\n\n✅ Doble conexión (sup. o inf.) · Colgar o apoyar\n🛡️ *12 meses de garantía oficial* · 1500 W\n🚚 *Envío gratis* (CABA/GBA) · *Pagás al recibir*',
       insist2_quick_message_shortcut = 'medidaswill',
       insist2_media_path = 'quickMessage/07_zticket_medidas_will_1x1.jpg',
       insist2_file_name = '07_zticket_medidas_will_1x1.jpg',
       insist2_body = E'📏 *Medidas Termotanques Eléctricos WILL*\n_(alto × diámetro)_\n\n• *25 L:* 45 × 37 cm _(1–2 pers.)_\n• *50 L:* 73 × 37 cm _(2–3 pers.)_\n• *80 L:* 105 × 37 cm _(3–4 pers.)_\n• *100 L:* 120 × 37 cm _(4–5 pers.)_\n\n🔌 220V · 1500 W · Doble conexión (sup. o inf.) · Colgar o apoyar.',
       ad_source_ids = array[
         '120248247169800258',
         '120248247162470258',
         '120248247181160258',
         '120248247181170258',
         '120248247181150258'
       ],
       updated_at = now()
 where id = 'will_electrico_8386';

update public.zticket_lead_rules
   set whatsapp_ids = array[4, 1]::integer[],
       quick_message_shortcut = 'termotanquegas',
       fallback_media_path = 'quickMessage/termotanquegas.jpg',
       fallback_file_name = 'termotanquegas.jpg',
       insist2_quick_message_shortcut = 'medidatermogas',
       insist2_media_path = 'quickMessage/medidatermogas_v2_dic2026.jpg',
       insist2_file_name = 'medidatermogas_v2_dic2026.jpg',
       updated_at = now()
 where id = 'universal_bigas_8386';

create table if not exists public.zticket_lead_automation (
  ticket_id text primary key,
  numeric_id integer not null,
  whatsapp_id integer not null,
  line_name text null,
  contact_name text null,
  contact_number text null,
  state text not null check (state in (
    'pending_debounce',
    'dry_run_preview',
    'welcomed',
    'insist1_sent',
    'insist2_sent',
    'handed_off',
    'auto_closed',
    'skipped_manual',
    'error'
  )),
  rule_id text null references public.zticket_lead_rules(id) on delete set null,
  product_key text null,
  matched_size text null,
  ad_source_id text null,
  signed_seller_name text null,
  assigned_user_id integer null,
  handoff_reason text null,
  first_client_msg_at timestamptz null,
  last_client_msg_at timestamptz null,
  welcome_sent_at timestamptz null,
  insist1_sent_at timestamptz null,
  insist2_sent_at timestamptz null,
  closed_at timestamptz null,
  next_action_at timestamptz null,
  bot_message_ids text[] not null default array[]::text[],
  tag_applied text null,
  dry_run_plan jsonb null,
  last_error text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_zticket_lead_automation_state_next
  on public.zticket_lead_automation (state, next_action_at);

create index if not exists idx_zticket_lead_automation_whatsapp_created
  on public.zticket_lead_automation (whatsapp_id, created_at desc);

create table if not exists public.zticket_lead_runs (
  id uuid primary key default gen_random_uuid(),
  run_key text not null unique,
  mode text not null check (mode in ('dry_run', 'live')),
  status text not null default 'running' check (status in ('running', 'completed', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz null,
  summary jsonb null,
  last_error text null
);

create or replace function public.claim_zticket_lead_run(p_key text, p_mode text default 'dry_run')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  -- Expire stale locks older than 8 minutes
  update public.zticket_lead_runs
     set status = 'failed',
         finished_at = now(),
         last_error = coalesce(last_error, 'Lock expirado automáticamente')
   where status = 'running'
     and started_at < now() - interval '8 minutes';

  if exists (select 1 from public.zticket_lead_runs where status = 'running') then
    return null;
  end if;

  insert into public.zticket_lead_runs (run_key, mode, status)
  values (p_key, p_mode, 'running')
  on conflict (run_key) do nothing
  returning id into v_id;

  return v_id;
end;
$$;

alter table public.zticket_lead_config enable row level security;
alter table public.zticket_lead_rules enable row level security;
alter table public.zticket_lead_automation enable row level security;
alter table public.zticket_lead_runs enable row level security;

revoke all on public.zticket_lead_config from anon, authenticated;
revoke all on public.zticket_lead_rules from anon, authenticated;
revoke all on public.zticket_lead_automation from anon, authenticated;
revoke all on public.zticket_lead_runs from anon, authenticated;
revoke all on function public.claim_zticket_lead_run(text, text) from public, anon, authenticated;

commit;
