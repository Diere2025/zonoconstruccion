-- Migration v305: Anulación de reclamos de postventa por quien los creó (o admin) con motivo lógico obligatorio
begin;

alter table public.customer_claims
  add column if not exists annulment_reason text not null default '',
  add column if not exists annulled_by uuid,
  add column if not exists annulled_by_name text not null default '',
  add column if not exists annulled_at timestamptz;

alter table public.customer_claims
  drop constraint if exists customer_claims_workflow_stage_check;

alter table public.customer_claims
  add constraint customer_claims_workflow_stage_check
  check (workflow_stage in ('en_evaluacion', 'aceptado', 'rechazado', 'resuelto', 'anulado'));

alter table public.customer_claims
  drop constraint if exists customer_claims_annulment_reason_check;

alter table public.customer_claims
  add constraint customer_claims_annulment_reason_check
  check (
    workflow_stage <> 'anulado'
    or source <> 'erp'
    or length(btrim(annulment_reason)) >= 10
  );

commit;
