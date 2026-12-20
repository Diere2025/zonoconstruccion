export const ANNULMENT_REASON_MIN_LENGTH = 10;

export const ANNULMENT_REASON_SUGGESTIONS: string[] = [
  'Reclamo cargado de prueba',
  'Reclamo cargado por error o duplicado',
  'Se cargó sobre el pedido equivocado',
  'El cliente desistió del reclamo',
];

export interface AnnulmentClaimSubject {
  workflow_stage?: string | null;
  source?: string | null;
  created_by?: string | null;
  exchange_order_id?: string | null;
  return_exchange_id?: string | null;
}

export interface AnnulmentActor {
  userId?: string | null;
  isAdmin?: boolean;
}

export function isClaimCreator(
  claim: Pick<AnnulmentClaimSubject, 'created_by'>,
  actor: Pick<AnnulmentActor, 'userId'>
): boolean {
  const creatorId = String(claim.created_by || '').trim();
  const actorId = String(actor.userId || '').trim();
  return Boolean(creatorId && actorId && creatorId === actorId);
}

export function evaluateClaimAnnulmentPermission(
  claim: AnnulmentClaimSubject | null | undefined,
  actor: AnnulmentActor | null | undefined
): { allowed: true } | { allowed: false; status: 400 | 403; error: string } {
  if (!claim || !actor) {
    return { allowed: false, status: 400, error: 'Reclamo no disponible para anular.' };
  }

  if (claim.source === 'sheet_backfill') {
    return {
      allowed: false,
      status: 400,
      error: 'Los reclamos del histórico importado de planilla no se pueden anular desde el ERP.',
    };
  }

  if (claim.workflow_stage === 'anulado') {
    return { allowed: false, status: 400, error: 'Este reclamo ya fue anulado.' };
  }

  if (claim.workflow_stage === 'resuelto' || claim.exchange_order_id || claim.return_exchange_id) {
    return {
      allowed: false,
      status: 400,
      error: 'No se puede anular un reclamo que ya fue resuelto o tiene una operación/pedido CAMB generado.',
    };
  }

  if (claim.workflow_stage === 'rechazado') {
    return {
      allowed: false,
      status: 400,
      error: 'No se puede anular un reclamo que ya fue rechazado en evaluación.',
    };
  }

  if (claim.workflow_stage !== 'en_evaluacion' && claim.workflow_stage !== 'aceptado') {
    return {
      allowed: false,
      status: 400,
      error: 'Este reclamo no se encuentra en una etapa anulable.',
    };
  }

  if (!isClaimCreator(claim, actor) && !actor.isAdmin) {
    return {
      allowed: false,
      status: 403,
      error: 'Solo quien creó el reclamo (o un administrador) puede anularlo.',
    };
  }

  return { allowed: true };
}

export function canAnnulClaim(
  claim: AnnulmentClaimSubject | null | undefined,
  actor: AnnulmentActor | null | undefined
): boolean {
  return evaluateClaimAnnulmentPermission(claim, actor).allowed;
}

export function validateAnnulmentReason(
  rawReason: unknown
): { valid: true; reason: string } | { valid: false; error: string } {
  const normalized = String(rawReason ?? '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) {
    return {
      valid: false,
      error: 'Indicá un motivo lógico para anular el reclamo.',
    };
  }

  if (normalized.length < ANNULMENT_REASON_MIN_LENGTH) {
    return {
      valid: false,
      error: `El motivo debe tener al menos ${ANNULMENT_REASON_MIN_LENGTH} caracteres y explicar claramente por qué se anula el reclamo.`,
    };
  }

  if (/(.)\1{4,}/i.test(normalized)) {
    return {
      valid: false,
      error: 'Escribí un motivo lógico y claro (evitá caracteres repetidos o sin sentido).',
    };
  }

  const meaningfulWords = normalized
    .split(/[^a-zA-ZáéíóúÁÉÍÓÚñÑüÜ]+/)
    .filter(w => w.length >= 2);

  if (meaningfulWords.length < 2) {
    return {
      valid: false,
      error: 'Escribí un motivo lógico de al menos dos palabras (ej: "Reclamo cargado de prueba", "Pedido equivocado").',
    };
  }

  return { valid: true, reason: normalized };
}
