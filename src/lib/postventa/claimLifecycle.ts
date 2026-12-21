export type StoredWorkflowStage = 'en_evaluacion' | 'aceptado' | 'rechazado' | 'resuelto' | 'anulado';

export type EffectiveClaimStage =
  | 'en_evaluacion'
  | 'aceptado'
  | 'en_logistica'
  | 'resuelto'
  | 'rechazado'
  | 'anulado';

export interface ExchangeDeliverySnapshot {
  orderStatus?: string | null;
  deliveryStatuses?: string[];
  deliveredDate?: string | null;
}

export function isExchangeOrderDelivered(snapshot?: ExchangeDeliverySnapshot | null): boolean {
  if (!snapshot) return false;
  const orderStatus = String(snapshot.orderStatus || '').trim().toLowerCase();
  if (orderStatus === 'entregado') return true;
  if (Array.isArray(snapshot.deliveryStatuses)) {
    return snapshot.deliveryStatuses.some(s => String(s || '').trim().toLowerCase() === 'entregado');
  }
  return false;
}

export function resolveEffectiveClaimStage(
  claim: {
    workflow_stage?: string | null;
    exchange_order_id?: string | null;
  },
  exchangeSnapshot?: ExchangeDeliverySnapshot | null
): EffectiveClaimStage {
  const stage = String(claim.workflow_stage || '').trim().toLowerCase();
  if (stage === 'en_evaluacion') return 'en_evaluacion';
  if (stage === 'aceptado') return 'aceptado';
  if (stage === 'rechazado') return 'rechazado';
  if (stage === 'anulado') return 'anulado';

  // Resolución administrativa ya cargada ('resuelto'):
  // - Sin pedido logístico CAMB (ej: bonificación o devolución sin retiro) -> Resuelto directo.
  // - Con pedido logístico CAMB -> En logística hasta que el CAMB esté Entregado.
  if (claim.exchange_order_id) {
    return isExchangeOrderDelivered(exchangeSnapshot) ? 'resuelto' : 'en_logistica';
  }
  return 'resuelto';
}
