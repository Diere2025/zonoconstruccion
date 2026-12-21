export const exchangeStatuses = {
  pending: 'Pendiente de revisión',
  restocked: 'Reingresado a stock · costo restituido',
  supplier_requested: 'Reclamado al proveedor',
  supplier_partial: 'Reconocimiento parcial del proveedor',
  supplier_recognized: 'Reconocido por el proveedor',
  supplier_rejected: 'Rechazado por el proveedor',
  own_unusable: 'Fabricación propia · inutilizable',
  own_repairable: 'Fabricación propia · para reparar',
  own_reusable: 'Fabricación propia · recuperable',
  carrier_charged: 'Daño en transporte · imputado al fletero',
  other_reviewed: 'Otro caso revisado',
} as const;

export type ExchangeStatus = keyof typeof exchangeStatuses;
export type FaultResponsibility = 'cliente' | 'proveedor' | 'fabrica' | 'fletero' | 'zono';
export type FactoryDisposition = 'inutilizable' | 'para_reparar' | 'recuperable';

export type ExchangeReview = {
  status: ExchangeStatus;
  supplier: string;
  recognized_amount: number | null;
  restored_cost?: number | null;
  note: string;
  version: number;
};

export type LinkedReturnedItem = {
  productId: string | null;
  productName: string;
  quantity: number;
  unitPrice: number;
  unitCost: number | null;
  totalCost: number | null;
  costSource: string;
  restockAction: 'reingreso_stock' | 'descarte_defectuoso';
  faultResponsibility: FaultResponsibility;
  factoryDisposition: FactoryDisposition | null;
  responsibleName: string;
};

export type LinkedExchangeContext = {
  claimId: string | null;
  claimCode: string;
  claimCategory: string;
  decisionType: string;
  originalOrderCode: string;
  returnExchangeId: string | null;
  returnType: string;
  refundAmount: number;
  exchangeAmount: number;
  differenceAmount: number;
  returnedItems: LinkedReturnedItem[];
  returnedCost: number;
  restockableReturnedCost: number;
  returnedCostComplete: boolean;
  warrantyStatus: string | null;
  suggestedSupplier: string;
  suggestedResponsibility: FaultResponsibility | null;
  detail: string;
};

export type PureReturnImpact = {
  id: string;
  day: string;
  claimCode: string;
  originalOrderCode: string;
  customerName: string;
  type: string;
  refundAmount: number;
  differenceAmount: number;
  returnedItems: LinkedReturnedItem[];
  restoredCost: number;
  returnedCostComplete: boolean;
  note: string;
};

export const initialExchangeReview: ExchangeReview = {
  status: 'pending',
  supplier: '',
  recognized_amount: null,
  restored_cost: null,
  note: '',
  version: 0,
};

export const recognizedAmountStatuses = new Set<ExchangeStatus>([
  'supplier_partial',
  'supplier_recognized',
  'carrier_charged',
]);

export const restoredCostStatuses = new Set<ExchangeStatus>([
  'restocked',
  'own_reusable',
  'own_repairable',
  'other_reviewed',
]);

export function validateExchangeReview(value: unknown): ExchangeReview {
  if (!value || typeof value !== 'object') throw new Error('Revisión inválida.');
  const review = value as ExchangeReview;
  const { status, version, recognized_amount } = review;
  const restored_cost = review.restored_cost === undefined ? null : review.restored_cost;
  if (!Object.hasOwn(exchangeStatuses, status) || !Number.isSafeInteger(version) || version < 0) {
    throw new Error('Estado o versión de revisión inválidos.');
  }
  const supplier = typeof review.supplier === 'string' ? review.supplier.trim() : '';
  const note = typeof review.note === 'string' ? review.note.trim() : '';
  if (supplier.length > 160 || note.length > 1500) {
    throw new Error('Revisá la longitud del responsable y del detalle.');
  }
  if (status.startsWith('supplier_') && !supplier) {
    throw new Error('Indicá el proveedor.');
  }
  if (status !== 'pending' && !note) {
    throw new Error('Registrá el motivo o comprobante de la revisión.');
  }
  const allowsRecognized = recognizedAmountStatuses.has(status);
  if (
    recognized_amount !== null &&
    (!allowsRecognized ||
      !Number.isFinite(recognized_amount) ||
      recognized_amount <= 0 ||
      recognized_amount > 1e12 ||
      Math.abs(recognized_amount * 100 - Math.round(recognized_amount * 100)) > 0.01)
  ) {
    throw new Error('Ingresá un importe reconocido válido en pesos.');
  }
  const allowsRestored = restoredCostStatuses.has(status);
  if (
    restored_cost !== null &&
    (!allowsRestored ||
      !Number.isFinite(restored_cost) ||
      restored_cost < 0 ||
      restored_cost > 1e12 ||
      Math.abs(restored_cost * 100 - Math.round(restored_cost * 100)) > 0.01)
  ) {
    throw new Error('Ingresá un costo restituido válido en pesos.');
  }
  const storedParty = status.startsWith('supplier_') || status === 'carrier_charged' ? supplier : '';
  return {
    status,
    supplier: storedParty,
    recognized_amount: allowsRecognized ? recognized_amount : null,
    restored_cost: allowsRestored ? restored_cost : null,
    note,
    version,
  };
}
