-- Migration v304: Flujo formal de 3 etapas para Reclamos y Postventa
-- Etapa 1: Apertura de reclamo (En evaluación) con fotos, pedido y descripción
-- Etapa 2: Evaluación y decisión (Aceptado / Rechazado) por Admin / Administración / Logística
-- Etapa 3: Ejecución de resolución (Cambio / Devolución / Garantía / CAMB) sólo sobre reclamos Aceptados
begin;

alter table public.customer_claims
  add column if not exists order_id uuid references public.orders(id) on delete set null,
  add column if not exists client_id uuid,
  add column if not exists workflow_stage text not null default 'en_evaluacion',
  add column if not exists claim_category text not null default '',
  add column if not exists affected_items jsonb not null default '[]'::jsonb,
  add column if not exists attachments jsonb not null default '[]'::jsonb,
  add column if not exists whaticket_link text not null default '',
  add column if not exists decision text,
  add column if not exists decision_type text,
  add column if not exists decision_notes text not null default '',
  add column if not exists decided_by uuid,
  add column if not exists decided_by_name text not null default '',
  add column if not exists decided_at timestamptz,
  add column if not exists return_exchange_id uuid references public.returns_exchanges(id) on delete set null,
  add column if not exists exchange_order_id uuid references public.orders(id) on delete set null,
  add column if not exists exchange_order_code text not null default '',
  add column if not exists resolved_by uuid,
  add column if not exists resolved_by_name text not null default '',
  add column if not exists resolved_at timestamptz,
  add column if not exists telegram_sent_at timestamptz,
  add column if not exists telegram_message_ids jsonb,
  add column if not exists telegram_error text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'customer_claims_workflow_stage_check'
  ) then
    alter table public.customer_claims
      add constraint customer_claims_workflow_stage_check
      check (workflow_stage in ('en_evaluacion', 'aceptado', 'rechazado', 'resuelto'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'customer_claims_decision_check'
  ) then
    alter table public.customer_claims
      add constraint customer_claims_decision_check
      check (decision is null or decision in ('aceptado', 'rechazado'));
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'customer_claims_decision_type_check'
  ) then
    alter table public.customer_claims
      add constraint customer_claims_decision_type_check
      check (decision_type is null or decision_type in ('cambio', 'devolucion', 'garantia', 'despacho', 'bonificacion'));
  end if;
end $$;

-- Normalizar workflow_stage en el histórico importado de planillas
update public.customer_claims
set
  workflow_stage = case
    when status ilike '%resuelto%' or status ilike '%completad%' then 'resuelto'
    when status ilike '%rechaz%' then 'rechazado'
    when status ilike '%pasado%' or status ilike '%aceptad%' or status ilike '%aprobad%' then 'aceptado'
    else 'en_evaluacion'
  end,
  decision = case
    when status ilike '%resuelto%' or status ilike '%completad%' or status ilike '%pasado%' or status ilike '%aceptad%' or status ilike '%aprobad%' then 'aceptado'
    when status ilike '%rechaz%' then 'rechazado'
    else decision
  end
where source = 'sheet_backfill';

create index if not exists idx_customer_claims_workflow_stage
  on public.customer_claims (workflow_stage, created_at desc);

create index if not exists idx_customer_claims_order_id
  on public.customer_claims (order_id);

-- Vínculo bidireccional en returns_exchanges para enlazar operaciones ejecutadas (Etapa 3)
alter table public.returns_exchanges
  add column if not exists claim_id uuid references public.customer_claims(id) on delete set null,
  add column if not exists claim_code text;

create index if not exists idx_returns_exchanges_claim_id
  on public.returns_exchanges (claim_id);

commit;
