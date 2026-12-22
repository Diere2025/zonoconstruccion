export type DeliveryMode = 'envio' | 'retiro_deposito';

export type RecoveryDisposition =
  | 'pendiente'
  | 'reingreso_stock'
  | 'segunda_outlet'
  | 'cambio_proveedor'
  | 'fabrica_reparar'
  | 'fabrica_perdida'
  | 'fletero'
  | 'perdida_empresa'
  | 'sin_retiro';

export const RECOVERY_DISPOSITION_OPTIONS: Array<{
  value: RecoveryDisposition;
  label: string;
  shortLabel: string;
  hint: string;
}> = [
  {
    value: 'reingreso_stock',
    label: 'Reingresa a stock vendible',
    shortLabel: 'Reingresa a stock',
    hint: 'Vuelve en buen estado y restituye su costo en el EERR.',
  },
  {
    value: 'cambio_proveedor',
    label: 'Cambio / reclamo con proveedor (genera ticket PROV)',
    shortLabel: 'Cambio con proveedor',
    hint: 'Crea ticket PROV-xxxx para reclamar reposición o nota de crédito al proveedor.',
  },
  {
    value: 'segunda_outlet',
    label: 'Pasa a Segunda / Outlet (crea borrador en /admin/outlet)',
    shortLabel: 'Pasa a Segunda / Outlet',
    hint: 'Genera ficha borrador en Segunda y Outlet vinculada a este reclamo.',
  },
  {
    value: 'fabrica_reparar',
    label: 'Fábrica propia · Para reparar (AquaFort / BioFort)',
    shortLabel: 'Fábrica · Para reparar',
    hint: 'Unidad de fabricación propia recuperable tras reparación.',
  },
  {
    value: 'fabrica_perdida',
    label: 'Fábrica propia · Descarte / pérdida (AquaFort / BioFort)',
    shortLabel: 'Fábrica · Pérdida',
    hint: 'Unidad propia inutilizable; queda como pérdida en el CMV.',
  },
  {
    value: 'fletero',
    label: 'Daño en transporte · Imputado al fletero',
    shortLabel: 'Imputado al fletero',
    hint: 'Daño en envío a descontar al fletero responsable.',
  },
  {
    value: 'perdida_empresa',
    label: 'Pérdida asumida por la empresa (Zono)',
    shortLabel: 'Pérdida empresa',
    hint: 'Sin recupero; el costo de reposición queda absorbido en el CMV.',
  },
  {
    value: 'sin_retiro',
    label: 'Sin retiro de mercadería (faltante / cortesía)',
    shortLabel: 'Sin retiro',
    hint: 'No se retira producto del domicilio del cliente.',
  },
];

export function recoveryDispositionLabel(value?: string | null): string {
  if (!value || value === 'pendiente') return 'Pendiente de definir';
  return RECOVERY_DISPOSITION_OPTIONS.find(o => o.value === value)?.shortLabel || value;
}

function formatArs(amount: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function buildApprovalClientMessage(params: {
  claimCode: string;
  customerName?: string | null;
  decisionType: string;
  exchangeOrderCode?: string | null;
  exchangeItems?: Array<{ product_name?: string; quantity: number }>;
  returnedItems?: Array<{ product_name?: string; quantity: number }>;
  differenceAmount?: number;
  deliveryMode?: DeliveryMode;
  resolutionNotes?: string | null;
}): string {
  const firstName = String(params.customerName || '').trim().split(/\s+/)[0] || '';
  const greeting = firstName ? `Hola ${firstName} 👋` : 'Hola 👋';
  const refTag = params.exchangeOrderCode
    ? `${params.claimCode} (gestión ${params.exchangeOrderCode})`
    : params.claimCode;

  const lines: string[] = [greeting];

  if (params.decisionType === 'bonificacion') {
    lines.push(`Te confirmamos que fue aprobado tu reclamo ${refTag} con una bonificación.`);
    if (params.differenceAmount && params.differenceAmount < 0) {
      lines.push(`• Monto a tu favor: ${formatArs(Math.abs(params.differenceAmount))}.`);
    }
  } else if (params.decisionType === 'devolucion') {
    lines.push(`Te confirmamos que fue aprobada la devolución correspondiente al reclamo ${refTag}.`);
  } else if (params.decisionType === 'despacho') {
    lines.push(`Te confirmamos que fue aprobada la entrega correspondiente al reclamo ${refTag}.`);
  } else {
    lines.push(`Te confirmamos que fue aprobado el cambio correspondiente a tu reclamo ${refTag}.`);
  }

  const deliverList = (params.exchangeItems || []).filter(i => i.quantity > 0);
  if (deliverList.length > 0) {
    lines.push(
      `• Te vamos a entregar: ${deliverList.map(i => `${i.quantity}x ${i.product_name || 'Producto'}`).join(', ')}.`
    );
  }

  const returnList = (params.returnedItems || []).filter(i => i.quantity > 0);
  if (returnList.length > 0) {
    lines.push(
      `• Por favor tené listo para retirar: ${returnList.map(i => `${i.quantity}x ${i.product_name || 'Producto'}`).join(', ')}.`
    );
  }

  if (params.decisionType !== 'bonificacion') {
    if (params.deliveryMode === 'retiro_deposito') {
      lines.push('• Modalidad: Retiro por depósito (te avisamos apenas esté listo para pasar).');
    } else {
      lines.push('• Modalidad: Envío a domicilio (en breve coordinamos día y franja horaria).');
    }
  }

  const diff = Number(params.differenceAmount || 0);
  if (diff === 0 && params.decisionType !== 'bonificacion') {
    lines.push('• Diferencia económica: $0 (sin cargo).');
  } else if (diff > 0) {
    lines.push(`• Diferencia a abonar: ${formatArs(diff)}.`);
  } else if (diff < 0 && params.decisionType !== 'bonificacion') {
    lines.push(`• Saldo a favor / reintegro: ${formatArs(Math.abs(diff))}.`);
  }

  if (params.resolutionNotes && params.resolutionNotes.trim()) {
    lines.push(`• Aclaración: ${params.resolutionNotes.trim()}`);
  }

  if (params.decisionType !== 'bonificacion') {
    lines.push('Si necesitás cambiar la dirección, el horario o preferís retirar por depósito, avisanos por acá.');
  }

  return lines.join('\n');
}

export function buildRejectionClientMessage(params: {
  claimCode: string;
  customerName?: string | null;
  orderCode?: string | null;
  reason: string;
}): string {
  const firstName = String(params.customerName || '').trim().split(/\s+/)[0] || '';
  const greeting = firstName ? `Hola ${firstName}` : 'Hola';
  const orderRef = params.orderCode ? ` del pedido ${params.orderCode}` : '';
  return [
    `${greeting}, te escribimos por el reclamo ${params.claimCode}${orderRef}.`,
    `Nuestro equipo técnico/logístico revisó el caso y lamentablemente no podemos aprobar el cambio en esta oportunidad.`,
    `• Motivo: ${params.reason.trim()}`,
    `Si tenés alguna consulta adicional o necesitás asesoramiento con el producto, quedamos a disposición.`,
  ].join('\n');
}
