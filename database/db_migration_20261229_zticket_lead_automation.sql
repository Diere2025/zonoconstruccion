-- ZTicket automated first-contact lead responder, follow-ups (Insistencia 1 & 2) and silent auto-close.
-- Starts disabled and in dry_run mode (pilot line: Linea 8386, whatsappId = 4).
begin;

create table if not exists public.zticket_lead_config (
  id boolean primary key default true check (id = true),
  enabled boolean not null default false,
  dry_run boolean not null default true,
  enabled_whatsapp_ids integer[] not null default array[4]::integer[],
  debounce_seconds integer not null default 30 check (debounce_seconds between 5 and 300),
  insist1_delay_hours numeric(5,2) not null default 3.0 check (insist1_delay_hours >= 1),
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
  close_on_insist1 boolean not null default true,
  manual_insist2_enabled boolean not null default true,
  manual_insist_from timestamptz not null default now(),
  manual_followup_tag text not null default 'En seguimiento',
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
  add column if not exists insist_max_per_cycle integer not null default 1,
  add column if not exists close_on_insist1 boolean not null default true,
  add column if not exists manual_insist2_enabled boolean not null default true,
  add column if not exists manual_insist_from timestamptz not null default now(),
  add column if not exists manual_followup_tag text not null default 'En seguimiento';

update public.zticket_lead_config
   set bot_user_id = coalesce(bot_user_id, 6),
       bot_queue_id = coalesce(bot_queue_id, 9),
       sales_queue_id = coalesce(sales_queue_id, 6),
       enabled_whatsapp_ids = case when enabled_whatsapp_ids in (array[4]::integer[], array[4, 1]::integer[]) then array[4, 1, 5]::integer[] else enabled_whatsapp_ids end,
       insist_start_minute = case when insist_start_minute = 510 then 540 else insist_start_minute end,
       day_start_minute = case when day_start_minute = 480 then 540 else day_start_minute end,
       insist1_delay_hours = case when insist1_delay_hours = 4.0 then 3.0 else insist1_delay_hours end,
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
  'Termotanque',
  'quickMessage/01_zticket_lista_precios_will_1x1.jpg',
  '01_zticket_lista_precios_will_1x1.jpg',
  E'💧 *Termotanques Eléctricos WILL* (220V · Enchufás y listo)\n\n• *25 L* _(1–2 pers.)_: *$229.000*\n• *50 L* _(2–3 pers.)_: *$249.900* ⭐\n• *80 L* _(3–4 pers.)_: *$284.900* ⭐\n• *100 L* _(4–5 pers.)_: *$309.900*\n\n✅ Doble conexión (sup. o inf.) · Colgar o apoyar\n🛡️ *12 meses de garantía oficial* · 1500 W\n🚚 *Envío gratis* (CABA/GBA) · *Pagás al recibir*',
  'medidaswill',
  'quickMessage/07_zticket_medidas_will_1x1.jpg',
  '07_zticket_medidas_will_1x1.jpg',
  E'📏 Acá tenés las medidas y capacidades de los *Termotanques Eléctricos WILL* 👆\n🔌 220V · 1500 W · Doble conexión (sup. o inf.) · Colgar o apoyar.'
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
  'Termotanque',
  'quickMessage/termotanquegas.jpg',
  'termotanquegas.jpg',
  E'🔥 *AGUA CALIENTE SIEMPRE Y CON SEGURIDAD TOTAL* 🔥\nInstalá un *Termotanque a Gas Universal BIGAS (Classic Line)* y olvidate de las preocupaciones.\n\n✅ *Sistema Bigas:* Adaptable para gas natural o envasado.\n✅ *Triple Seguridad:* Válvula de corte de gas, sensor de tiraje y válvula de presión.\n✅ *Mayor Duración:* Tanque de acero enlozado extravitrificado con barra anticorrosiva (ánodo de magnesio).\n✅ *Instalación Flexible:* Apto para colgar o apoyar (Salida Superior), funciona con baja presión de agua.\n✅ *Garantía Total:* 🛡️ 12 meses de garantía oficial Universal.\n\n🏷️ *PROMO INGRESO — 5% OFF YA APLICADO* (De contado contra entrega):\n\n🔥 *Universal - Termotanque BIGAS (S. Superior)* 🔥\n* 🛒 *55 Litros (TU55):* ✨ *$319.000* _(5% OFF incluido)_\n* 🛒 *80 Litros (TU80):* ✨ *$345.000* _(5% OFF incluido)_\n\n💳 Podés abonar en *3 o 6 cuotas* con tarjeta de crédito, consultanos los valores.\n🚛 *¡Aboná al recibir en tu domicilio!*',
  'medidatermogas',
  'quickMessage/medidatermogas_v2_dic2026.jpg',
  'medidatermogas_v2_dic2026.jpg',
  E'📏 *MEDIDAS — TERMOTANQUES A GAS UNIVERSAL (SISTEMA BIGAS)*\n_(Gas Natural o Envasado · Aptos para apoyar y colgar)_\n\n▪️ *55 Litros (TU-55):* Alto *82 cm* × Diámetro *43 cm* · 4.650 / 4.350 kcal/h\n▪️ *80 Litros (TU-80):* Alto *110 cm* × Diámetro *43 cm* · 6.000 kcal/h'
)
on conflict (id) do nothing;

-- Sync WILL rule fallback copy, enabled lines (8386 + 0399), tag name ("Termotanque"), and Meta ad_source_ids
update public.zticket_lead_rules
   set whatsapp_ids = array[4, 1]::integer[],
       tag_name = 'Termotanque',
       quick_message_shortcut = 'termotanquewill',
       fallback_media_path = 'quickMessage/01_zticket_lista_precios_will_1x1.jpg',
       fallback_file_name = '01_zticket_lista_precios_will_1x1.jpg',
       fallback_body = E'💧 *Termotanques Eléctricos WILL* (220V · Enchufás y listo)\n\n• *25 L* _(1–2 pers.)_: *$229.000*\n• *50 L* _(2–3 pers.)_: *$249.900* ⭐\n• *80 L* _(3–4 pers.)_: *$284.900* ⭐\n• *100 L* _(4–5 pers.)_: *$309.900*\n\n✅ Doble conexión (sup. o inf.) · Colgar o apoyar\n🛡️ *12 meses de garantía oficial* · 1500 W\n🚚 *Envío gratis* (CABA/GBA) · *Pagás al recibir*',
       insist2_quick_message_shortcut = 'medidaswill',
       insist2_media_path = 'quickMessage/07_zticket_medidas_will_1x1.jpg',
       insist2_file_name = '07_zticket_medidas_will_1x1.jpg',
       insist2_body = E'📏 Acá tenés las medidas y capacidades de los *Termotanques Eléctricos WILL* 👆\n🔌 220V · 1500 W · Doble conexión (sup. o inf.) · Colgar o apoyar.',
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
       tag_name = 'Termotanque',
       quick_message_shortcut = 'termotanquegas',
       fallback_media_path = 'quickMessage/termotanquegas.jpg',
       fallback_file_name = 'termotanquegas.jpg',
       insist2_quick_message_shortcut = 'medidatermogas',
       insist2_media_path = 'quickMessage/medidatermogas_v2_dic2026.jpg',
       insist2_file_name = 'medidatermogas_v2_dic2026.jpg',
       updated_at = now()
 where id = 'universal_bigas_8386';

-- Ready-to-enable rules for Linea 6073 (whatsappId = 5): Cisterna Anti-Cortes + Tanques AquaFort Beige/Gris.
-- Note: whatsappId 5 is NOT added to zticket_lead_config.enabled_whatsapp_ids until explicitly activated.
insert into public.zticket_lead_rules (
  id, enabled, priority, whatsapp_ids, product_key, quick_message_shortcut,
  ad_source_ids, trigger_patterns, tag_name,
  fallback_media_path, fallback_file_name, fallback_body,
  insist2_quick_message_shortcut, insist2_media_path, insist2_file_name, insist2_body
) values
(
  'cisterna_anticortes_6073',
  true,
  10,
  array[5]::integer[],
  'cisterna_anticortes',
  'promocisterna500',
  array['52613811449944'],
  array[
    'kit\s+anti-?cortes',
    'cisterna\s+500',
    '\bcisterna\b'
  ],
  'cisterna',
  'quickMessage/promocisterna500.jpg',
  'promocisterna500.jpg',
  E'Te paso el detalle de las *Promociones del Combo Anti-Cortes Cisterna Aquafort 500L* (con *5 años de garantía oficial*):\n\n💧 *Opción 1: Cisterna 500L sola* ➔ *$131.400 final*\n\n💧 *Opción 2: Cisterna 500L + automático eléctrico* ➔ *$142.400 final*\n\n⭐️ *Opción 3 (Recomendado): Kit Anti-Cortes completo*\n*Cisterna 500L + bomba periférica 1/2 HP + automático eléctrico* ➔ *$190.900 final*\n\n✅ *Agua todo el verano:* Reserva reforzada y presión constante incluso cuando baja la presión de red.\n\n🚚 *ENVÍO GRATIS* a todo CABA y Gran Buenos Aires.\n\n🤝 *PAGO CONTRA ENTREGA:* Pagás de contado recién al recibir en tu domicilio, sin señas previas.',
  'medidascisterna',
  null,
  null,
  E'📋 *FICHA DE DIMENSIONES - CISTERNAS REFORZADAS*\n500L: 84cm diámetro × 100cm alto.'
),
(
  'promo_1000_beige_6073',
  true,
  15,
  array[5]::integer[],
  'promo_1000_beige',
  'promo1000beige',
  array['52613809954344'],
  array[
    'promo\s+tanque\s+1000\s*l?\s+beige',
    'tanque\s+1000\s*l?\s+beige\s+base\s+mallada'
  ],
  'Tanque Beige',
  'quickMessage/promo1000beige.jpg',
  'promo1000beige.jpg',
  E'Te paso el detalle de las *Promociones para el Tanque Aquafort 1000L Tricapa Beige* (con *15 años de garantía escrita*):\n\n💧 *Opción 1: Tanque solo* ➔ *$219.900 final*\n\n💧 *Opción 2: Tanque + flotante* ➔ *$229.900 final*\n\n⭐️ *Opción 3 (Recomendado): Combo completo*\n*Tanque + base mallada reforzada + flotante* ➔ *$280.900 final*\n\n✅ *Tecnología Tricapa Beige:* Ultra resistente al sol y a los cambios de clima. No se raja ni se deforma.\n\n🚚 *ENVÍO GRATIS* a todo CABA y Gran Buenos Aires.\n\n🤝 *PAGO CONTRA ENTREGA:* Pagás de contado recién al recibir en tu domicilio, sin señas previas.',
  'medidastanques',
  'quickMessage/medidastanques_lote3_dic2026.jpg',
  'medidastanques_lote3_dic2026.jpg',
  E'📋 *DIMENSIONES DE TANQUES - LÍNEA AQUAFORT REFORZADA*\n1000L: 105cm diámetro × 147cm alto.'
),
(
  'promo_750_beige_6073',
  true,
  18,
  array[5]::integer[],
  'promo_750_beige',
  'promo750beige',
  array['120250883246630032'],
  array[
    'aquafort\s+750\s*l?\s+beige',
    'tanque\s+750\s*l?\s+beige'
  ],
  'Tanque Beige',
  'quickMessage/zticket_750l_beige_sin_precios.jpg',
  'zticket_750l_beige_sin_precios.jpg',
  E'Te paso el detalle de las *Promociones para el Tanque Aquafort 750L Tricapa Beige* (con *15 años de garantía escrita*):\n\n💧 *Opción 1: Tanque solo* ➔ *$164.900 final*\n\n💧 *Opción 2: Tanque + flotante* ➔ *$174.900 final*\n\n⭐️ *Opción 3 (Recomendado): Combo completo*\n*Tanque + base mallada reforzada + flotante* ➔ *$224.900 final* _(con $1.000 de descuento en combo)_\n\n✅ *Tecnología Tricapa Beige:* Ultra resistente al sol y a los cambios de clima. No se raja ni se deforma.\n\n🚚 *ENVÍO GRATIS* a todo CABA y Gran Buenos Aires.\n\n🤝 *PAGO CONTRA ENTREGA:* Pagás de contado recién al recibir en tu domicilio, sin señas previas.',
  'medidastanques',
  'quickMessage/medidastanques_lote3_dic2026.jpg',
  'medidastanques_lote3_dic2026.jpg',
  E'📋 *DIMENSIONES DE TANQUES - LÍNEA AQUAFORT REFORZADA*\n750L: 105cm diámetro × 100cm alto.'
),
(
  'tanque_aquafort_gris_6073',
  true,
  20,
  array[5]::integer[],
  'tanque_aquafort_gris',
  'aquafortgris',
  array['120250523101350032'],
  array[
    'aquafort\s+de\s+500\s*l?\s+con\s+flotante',
    'tanques?\s+aquafort\s+.*gris',
    '\btricapa\s+gris\b',
    '\btanque\s+gris\b'
  ],
  'Tanques Gris',
  'quickMessage/aquafortgris.png',
  'aquafortgris.png',
  E'💧 *TANQUES AQUAFORT TRICAPA GRIS*\n*Todos con flotante incluido*\n\n▪️ *300 litros:* $121.900\n▪️ *500 litros:* $133.900\n▪️ *600 litros:* $147.900\n▪️ *750 litros:* $174.900\n▪️ *1.000 litros:* $214.900\n\n➕ *Base de hierro mallada reforzada:* $51.000\n\n✅ Flotante, tapa, brida y aireador\n✅ *15 años de garantía*\n✅ Protección UV\n🚚 *Envío gratis*\n\n💳 Podés abonar en *3 o 6 cuotas* con tarjeta de crédito, consultanos los valores.',
  'medidastanques',
  'quickMessage/medidastanques_lote3_dic2026.jpg',
  'medidastanques_lote3_dic2026.jpg',
  E'📋 *DIMENSIONES DE TANQUES - LÍNEA AQUAFORT REFORZADA*\n300L a 1000L.'
),
(
  'tanque_aquafort_beige_6073',
  true,
  25,
  array[5]::integer[],
  'tanque_aquafort_beige',
  'aquafort',
  array[]::text[],
  array[
    '\baquafort\b',
    'tanques?\s+(?:de\s+agua|tricapa|beige)',
    'tanque\s+de\s+(?:300|500|600|750|1\.?000)\s*l'
  ],
  'Tanque Beige',
  'quickMessage/aquafort.png',
  'aquafort.png',
  E'💧 Te comparto los precios de los tanques *Aquafort Tricapa Beige con flotante incluido:*\n\n▪️ *300 litros:* $121.900\n▪️ *500 litros:* $133.900\n▪️ *600 litros:* $147.900\n▪️ *750 litros:* $174.900\n▪️ *1.000 litros:* $229.900\n\n➕ Para armar el *combo completo*, podés agregar la *base de hierro mallada reforzada*. VALOR $51.000.\n\n*Todos incluyen:*\n✅ Flotante, tapa, brida y aireador\n✅ *15 años de garantía*\n✅ *Protección UV* para una mayor vida útil\n🚚 *Envío gratis*\n\n💳 Podés abonar en *3 o 6 cuotas* con tarjeta de crédito, consultanos los valores.',
  'medidastanques',
  'quickMessage/medidastanques_lote3_dic2026.jpg',
  'medidastanques_lote3_dic2026.jpg',
  E'📋 *DIMENSIONES DE TANQUES - LÍNEA AQUAFORT REFORZADA*\n300L a 1000L.'
)
on conflict (id) do update
   set enabled = excluded.enabled,
       priority = excluded.priority,
       whatsapp_ids = excluded.whatsapp_ids,
       product_key = excluded.product_key,
       quick_message_shortcut = excluded.quick_message_shortcut,
       ad_source_ids = excluded.ad_source_ids,
       trigger_patterns = excluded.trigger_patterns,
       tag_name = excluded.tag_name,
       fallback_media_path = excluded.fallback_media_path,
       fallback_file_name = excluded.fallback_file_name,
       fallback_body = excluded.fallback_body,
       insist2_quick_message_shortcut = excluded.insist2_quick_message_shortcut,
       insist2_media_path = excluded.insist2_media_path,
       insist2_file_name = excluded.insist2_file_name,
       insist2_body = excluded.insist2_body,
       updated_at = now();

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
