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

export type ExchangeDetailHintKind =
  | 'return_only_restock'
  | 'restock'
  | 'missing_item_delivery'
  | 'no_return'
  | 'defective_own'
  | 'defective_supplier'
  | 'transport_damage'
  | 'opened_damaged'
  | 'other';

export type ExchangeDetailHint = {
  kind: ExchangeDetailHintKind;
  conditionLabel: string;
  summary: string;
  suggestedStatus: ExchangeStatus;
  suggestedSupplier: string;
  suggestFullRestoredCost: boolean;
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
  warrantyRecoveredAmount?: number | null;
  warrantyTicketCode?: string | null;
  suggestedSupplier: string;
  suggestedResponsibility: FaultResponsibility | null;
  detail: string;
  orderDetail?: string;
  detailHint?: ExchangeDetailHint | null;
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

const KNOWN_SUPPLIER_BRANDS: Array<[RegExp, string]> = [
  [/\bcooper\b/i, 'Cooper'],
  [/\bgarden\s*life\b/i, 'GardenLife'],
  [/\bkonan\b/i, 'Konan'],
  [/\bdaewoo\b/i, 'Daewoo'],
  [/\bequilibrio\b/i, 'Equilibrio'],
  [/\brotoplas\b/i, 'Rotoplas'],
  [/\beternit\b/i, 'Eternit'],
  [/\bwaterplast\b/i, 'Waterplast'],
  [/\bmotorarg\b/i, 'Motorarg'],
  [/\browa\b/i, 'Rowa'],
  [/\bshimura\b/i, 'Shimura'],
  [/\blusqtoff\b/i, 'Lusqtoff'],
  [/\bseñorial|senorial\b/i, 'Señorial'],
  [/\bsherman\b/i, 'Sherman'],
  [/\bsaiar\b/i, 'Saiar'],
  [/\bescorial\b/i, 'Escorial'],
];

export function analyzeExchangeDetail(params: {
  orderDetail?: string | null;
  claimDetail?: string | null;
  productNames?: string[];
  linkedSupplier?: string;
}): ExchangeDetailHint | null {
  const orderText = String(params.orderDetail || '').trim();
  const claimText = String(params.claimDetail || '').trim();
  const combined = [orderText, claimText].filter(Boolean).join(' · ');
  if (!combined) return null;

  const fullText = [combined, ...(params.productNames || [])].join(' ');
  const isOwnBrand = /\b(aquafort|biofort)\b/i.test(fullText);
  let detectedSupplier = (params.linkedSupplier || '').trim();
  if (!detectedSupplier) {
    for (const [rx, label] of KNOWN_SUPPLIER_BRANDS) {
      if (rx.test(fullText)) {
        detectedSupplier = label;
        break;
      }
    }
  }

  const cleanSummary = orderText || claimText;

  // 1. Devolución sin entrega ("NO LLEVEN NADA" / "solo retirar" / "hacer la devolucion")
  const isReturnOnly =
    /\b(no\s+lleven\s+nada|no\s+llevar\s+nada|solo\s+retirar|s[oó]lo\s+retiro|hacer\s+el\s+reintegro|hacer\s+la\s+devoluci[oó]n)\b/i.test(
      combined
    );
  const isGoodCondition =
    /\b(perfecto\s+estado|buen\s+estado|sin\s+uso|sin\s+abrir|cerrad[oa]|sellad[oa]|impecable|nuevo)\b/i.test(
      combined
    );
  if (isReturnOnly && isGoodCondition) {
    return {
      kind: 'return_only_restock',
      conditionLabel: 'Devolución en perfecto estado (solo retiro)',
      summary: cleanSummary,
      suggestedStatus: 'restocked',
      suggestedSupplier: '',
      suggestFullRestoredCost: true,
    };
  }

  // 2. Entrega de faltante del pedido anterior ("03 -" / "no dejada en el pedido anterior")
  if (
    /^\s*03\s*-/.test(orderText) ||
    /\b(no\s+dejad[oa]|faltante|no\s+se\s+entreg[oó]|falt[oó]\s+entregar|no\s+llev[oó]\s+en\s+el\s+pedido)\b/i.test(
      combined
    )
  ) {
    return {
      kind: 'missing_item_delivery',
      conditionLabel: 'Entrega de faltante (pedido anterior)',
      summary: cleanSummary,
      suggestedStatus: 'other_reviewed',
      suggestedSupplier: '',
      suggestFullRestoredCost: true,
    };
  }

  // 3. Sin retiro explícito ("NO RETIRAR NADA")
  if (/\b(no\s+retirar\s+nada|sin\s+retiro|no\s+se\s+retira)\b/i.test(combined)) {
    return {
      kind: 'no_return',
      conditionLabel: 'Sin retiro de mercadería',
      summary: cleanSummary,
      suggestedStatus: 'other_reviewed',
      suggestedSupplier: '',
      suggestFullRestoredCost: false,
    };
  }

  // 4. Daño en transporte / fletero
  if (/\b(da[nñ][oó]\s+en\s+(?:el\s+)?(?:transporte|env[ií]o|flete)|golpe[oó]\s+(?:el\s+)?fletero|rompi[oó]\s+(?:el\s+)?fletero)\b/i.test(combined)) {
    return {
      kind: 'transport_damage',
      conditionLabel: 'Daño en transporte / fletero',
      summary: cleanSummary,
      suggestedStatus: 'carrier_charged',
      suggestedSupplier: '',
      suggestFullRestoredCost: false,
    };
  }

  // 5. En buen / perfecto estado (cambio por otro producto o devolución vendible)
  if (isGoodCondition) {
    return {
      kind: 'restock',
      conditionLabel: 'En perfecto estado · reingresa a stock',
      summary: cleanSummary,
      suggestedStatus: 'restocked',
      suggestedSupplier: '',
      suggestFullRestoredCost: true,
    };
  }

  // 6. Producto abierto / usado (no vendible como nuevo)
  if (/\b(abiert[oa]|usad[oa]|sin\s+caja|sin\s+embalaje)\b/i.test(combined)) {
    return {
      kind: 'opened_damaged',
      conditionLabel: 'Producto abierto / usado',
      summary: cleanSummary,
      suggestedStatus: 'other_reviewed',
      suggestedSupplier: '',
      suggestFullRestoredCost: false,
    };
  }

  // 7. Falla / defectuoso (diferencia fábrica propia AquaFort/BioFort vs proveedor externo)
  const isDefective =
    /\b(con\s+falla|falla|fallad[oa]|defectuos[oa]|rot[oa]|fisur|pinchad[oa]|pierde|p[eé]rdida|no\s+funciona|no\s+calienta|no\s+prende|sin\s+orificios|abollad[oa]|rajad[oa]|mal\s+estado)\b/i.test(
      combined
    );
  if (isDefective) {
    if (isOwnBrand) {
      const seemsRepairable = /\b(sin\s+orificios|reparar|reparable|outlet|tapa|brida)\b/i.test(combined);
      return {
        kind: 'defective_own',
        conditionLabel: seemsRepairable
          ? 'Con falla · Fábrica propia (revisar si es reparable)'
          : 'Con falla · Fábrica propia',
        summary: cleanSummary,
        suggestedStatus: seemsRepairable ? 'own_repairable' : 'own_unusable',
        suggestedSupplier: '',
        suggestFullRestoredCost: false,
      };
    }
    return {
      kind: 'defective_supplier',
      conditionLabel: detectedSupplier
        ? `Con falla · Proveedor (${detectedSupplier})`
        : 'Con falla · Proveedor externo',
      summary: cleanSummary,
      suggestedStatus: 'supplier_requested',
      suggestedSupplier: detectedSupplier,
      suggestFullRestoredCost: false,
    };
  }

  return {
    kind: 'other',
    conditionLabel: 'Ver detalle de entrega / reclamo',
    summary: cleanSummary,
    suggestedStatus: 'pending',
    suggestedSupplier: detectedSupplier,
    suggestFullRestoredCost: false,
  };
}

