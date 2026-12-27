-- =============================================================================
-- Migration v307: Estados de cierre Segunda/Outlet, Descarte y Reclasificado
-- en warranty_claims (tickets PROV-xxxx) para productos de fabricación propia
-- o reclasificados desde el reclamo.
-- =============================================================================

alter table public.warranty_claims
  drop constraint if exists warranty_claims_supplier_claim_status_check;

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
      'cerrado_rechazado',
      'cerrado_segunda',
      'cerrado_descarte',
      'cerrado_reclasificado'
    )
  );
