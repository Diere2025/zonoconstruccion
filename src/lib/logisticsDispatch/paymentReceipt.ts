import {treasuryToday} from '@/lib/treasuryTransactionTime';
import type {Liquidation} from './liquidation';

export type ReceiptCategory = 'service' | 'km_extra' | 'toll' | 'extra' | 'discount';

export const RECEIPT_CATEGORY_LABELS: Record<ReceiptCategory, string> = {
  service: 'Servicios realizados',
  km_extra: 'Kilómetros extras',
  toll: 'Telepeajes',
  extra: 'Extras (adicionales)',
  discount: 'Descuentos',
};

export const RECEIPT_CATEGORY_SHORT: Record<ReceiptCategory, string> = {
  service: 'Servicio',
  km_extra: 'Km extras',
  toll: 'Telepeaje',
  extra: 'Extra',
  discount: 'Descuento',
};

export const RECEIPT_CATEGORY_ORDER: ReceiptCategory[] = [
  'service',
  'km_extra',
  'toll',
  'extra',
  'discount',
];

export type ReceiptLineItem = {
  id: string;
  category: ReceiptCategory;
  label: string;
  amount: number;
  included: boolean;
  dispatchCode: string;
  serviceDate: string;
  km?: number | null;
  unitPrice?: number | null;
  observation?: string;
  custom?: boolean;
};

export type ReceiptPlanHeader = {
  code?: string | null;
  carrier_name?: string | null;
  delivery_date?: string | null;
};

export type ReceiptPlanLike = {
  dispatch_id?: string;
  code?: string;
  carrierName?: string;
  logistics_dispatches?: ReceiptPlanHeader | ReceiptPlanHeader[] | null;
  planned?: {
    deliveryDate?: string;
    driverName?: string;
    vehicle?: string;
    companion?: string;
    agreedAmount?: number | null;
    loads?: Array<{runNumber?: number; zone?: string; plannedKm?: number | null}>;
  };
  actual?: {
    km?: number | null;
    extras?: Array<{
      id?: string;
      kind?: string;
      label?: string;
      amount?: number;
      reference?: string;
      orderCode?: string;
      km?: number | null;
      unitPrice?: number | null;
    }>;
  };
  tariff_snapshot?: {
    extraKm?: number | null;
    includedKm?: number | null;
  } | null;
  settlementTerms?: {
    gross_amount?: number | null;
    deductions?: Array<{
      kind?: string;
      label?: string;
      reference?: string;
      amount?: number;
      noveltyId?: string;
    }>;
  } | null;
  paymentState?: {
    basis?: string;
    payments?: ReceiptPaymentLike[];
  } | null;
};

export type ReceiptPaymentLike = {
  id?: string;
  code?: string;
  movement_code?: string;
  date?: string;
  created_at?: string;
  account?: string;
  paymentMethod?: string;
  method?: string;
  amount?: number;
};

export type ReceiptServiceInput = {
  plan: ReceiptPlanLike;
  fee?: Liquidation;
  allocatedAmount: number;
};

export type ReceiptServiceRef = {
  dispatchId: string;
  code: string;
  serviceDate: string;
  carrierName: string;
  driverName: string;
  vehicle: string;
  companion: string;
  allocatedAmount: number;
  loadsSummary: string;
  totalKm: number | null;
  includedKm: number | null;
  extraKmRate: number | null;
};

export type FreightReceiptSeed = {
  movementCode: string;
  paymentId?: string;
  paymentDate: string;
  accountName: string;
  paymentMethod: string;
  totalPaid: number;
  local?: boolean;
  services: ReceiptServiceInput[];
  otherMovementServices?: ReceiptServiceInput[];
};

export type FreightReceiptDraft = {
  movementCode: string;
  paymentId?: string;
  paymentDate: string;
  serviceDates: string[];
  carrierName: string;
  driverNames: string[];
  vehicles: string[];
  accountName: string;
  paymentMethod: string;
  totalPaid: number;
  local: boolean;
  services: ReceiptServiceRef[];
  items: ReceiptLineItem[];
  generalNotes: string;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;
const cents = (n: number) => Math.round(Number(n || 0) * 100);
const one = <T,>(value: T | T[] | null | undefined): T | undefined => (Array.isArray(value) ? value[0] : value) ?? undefined;
const isTollText = (text: string) => /\b(tele)?peajes?\b/i.test(text);

export function normalizeReceiptDate(value: string | null | undefined): string {
  const raw = String(value || '').trim();
  if (!raw) return treasuryToday();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return treasuryToday();
  return treasuryToday(parsed);
}

/** Always returns DD/MM/YYYY without depending on browser/OS locale or timezone shifts. */
export function formatReceiptDate(value: string | null | undefined): string {
  const raw = String(value || '').trim();
  if (!raw) return '—';
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : normalizeReceiptDate(raw);
  const [y, m, d] = iso.split('-');
  if (!y || !m || !d) return '—';
  return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
}

/** Deterministic ARS currency formatting independent of browser locale. */
export function formatReceiptMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? round2(amount) : 0;
  const abs = Math.abs(safe);
  const [intPart, decPart] = abs.toFixed(2).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${safe < 0 ? '−' : ''}$ ${grouped},${decPart}`;
}

export function formatReceiptKm(km: number): string {
  const safe = Number.isFinite(km) ? round1(km) : 0;
  const fixed = Number.isInteger(safe) ? String(safe) : safe.toFixed(1).replace('.', ',');
  return fixed;
}

export function formatServiceDatesSummary(dates: string[]): string {
  const unique = [...new Set(dates.filter(Boolean).map(normalizeReceiptDate))].sort();
  if (!unique.length) return '—';
  if (unique.length === 1) return formatReceiptDate(unique[0]);
  if (unique.length === 2) return `${formatReceiptDate(unique[0])} y ${formatReceiptDate(unique[1])}`;
  if (unique.length === 3) {
    return `${formatReceiptDate(unique[0])}, ${formatReceiptDate(unique[1])} y ${formatReceiptDate(unique[2])}`;
  }
  return `${formatReceiptDate(unique[0])} al ${formatReceiptDate(unique[unique.length - 1])} (${unique.length} fechas)`;
}

export function hasDistinctServiceDate(paymentDate: string, serviceDates: string[]): boolean {
  const pay = normalizeReceiptDate(paymentDate);
  const unique = [...new Set(serviceDates.filter(Boolean).map(normalizeReceiptDate))];
  return unique.some(d => d !== pay);
}

function extraKindLabel(kind: string): string {
  switch (kind) {
    case 'pickup':
      return 'Retiro';
    case 'errand':
      return 'Diligencia';
    case 'parcel':
      return 'Encomienda';
    case 'waiting':
      return 'Espera';
    case 'km_adjustment':
      return 'Ajuste de km';
    default:
      return 'Adicional';
  }
}

function resolveEffectiveKm(plan: ReceiptPlanLike): number | null {
  const actual = plan.actual?.km;
  if (actual !== null && actual !== undefined && Number.isFinite(Number(actual)) && Number(actual) > 0) {
    return round1(Number(actual));
  }
  const loads = Array.isArray(plan.planned?.loads) ? plan.planned.loads : [];
  const planned = loads.reduce((sum, l) => sum + (Number.isFinite(Number(l.plannedKm)) ? Number(l.plannedKm) : 0), 0);
  return planned > 0 ? round1(planned) : null;
}

function buildServiceRef(input: ReceiptServiceInput): ReceiptServiceRef {
  const {plan, allocatedAmount} = input;
  const header = one(plan.logistics_dispatches);
  const code = String(header?.code || plan.code || 'LOG').trim();
  const carrierName = String(header?.carrier_name || plan.carrierName || 'Fletero').trim();
  const driverRaw = String(plan.planned?.driverName || '').trim();
  const driverName = driverRaw && driverRaw.toLowerCase() !== carrierName.toLowerCase() ? driverRaw : '';
  const vehicle = String(plan.planned?.vehicle || '').trim();
  const companion = String(plan.planned?.companion || '').trim();
  const serviceDate = normalizeReceiptDate(plan.planned?.deliveryDate || header?.delivery_date);
  const loads = Array.isArray(plan.planned?.loads) ? plan.planned.loads : [];
  const loadsSummary = loads
    .map(l => `R${l.runNumber}${l.zone ? ` · ${l.zone}` : ''}`)
    .join(' / ');
  const totalKm = resolveEffectiveKm(plan);
  const includedKm =
    plan.tariff_snapshot?.includedKm !== null && plan.tariff_snapshot?.includedKm !== undefined && Number.isFinite(Number(plan.tariff_snapshot.includedKm))
      ? round1(Number(plan.tariff_snapshot.includedKm))
      : null;
  const extraKmRate =
    plan.tariff_snapshot?.extraKm !== null && plan.tariff_snapshot?.extraKm !== undefined && Number(plan.tariff_snapshot.extraKm) > 0
      ? round2(Number(plan.tariff_snapshot.extraKm))
      : null;
  return {
    dispatchId: String(plan.dispatch_id || code),
    code,
    serviceDate,
    carrierName,
    driverName,
    vehicle,
    companion,
    allocatedAmount: round2(Number(allocatedAmount || 0)),
    loadsSummary,
    totalKm,
    includedKm,
    extraKmRate,
  };
}

function buildItemsForService(input: ReceiptServiceInput, ref: ReceiptServiceRef): ReceiptLineItem[] {
  const {plan, fee} = input;
  const allocated = ref.allocatedAmount;
  const prefix = `${ref.dispatchId}`;
  const items: ReceiptLineItem[] = [];

  const extras = Array.isArray(plan.actual?.extras) ? plan.actual.extras : [];
  const extraIds = new Set(extras.map(e => String(e.id || '')).filter(Boolean));
  const feeAdditions = (fee?.additions || []).filter(a => !a.extraId || !extraIds.has(String(a.extraId)));

  const extraItems: ReceiptLineItem[] = [];

  extras.forEach((e, idx) => {
    const amount = round2(Number(e.amount || 0));
    if (amount <= 0) return;
    const label = String(e.label || '').trim() || extraKindLabel(String(e.kind || 'other'));
    const obsParts = [String(e.reference || '').trim(), e.orderCode ? `Pedido ${e.orderCode}` : ''].filter(Boolean);
    const id = `${prefix}:extra:${e.id || idx}`;

    if (e.kind === 'km_adjustment') {
      extraItems.push({
        id,
        category: 'km_extra',
        label: label || 'Kilómetros extras',
        amount,
        included: true,
        dispatchCode: ref.code,
        serviceDate: ref.serviceDate,
        km: e.km !== null && e.km !== undefined ? Number(e.km) : null,
        unitPrice: e.unitPrice !== null && e.unitPrice !== undefined ? Number(e.unitPrice) : null,
        observation: obsParts.join(' · '),
      });
    } else if (isTollText(`${label} ${e.reference || ''}`)) {
      extraItems.push({
        id,
        category: 'toll',
        label,
        amount,
        included: true,
        dispatchCode: ref.code,
        serviceDate: ref.serviceDate,
        observation: obsParts.join(' · '),
      });
    } else {
      const kindTag = extraKindLabel(String(e.kind || 'other'));
      const obs = [e.kind && e.kind !== 'other' && !label.toLowerCase().includes(kindTag.toLowerCase()) ? kindTag : '', ...obsParts]
        .filter(Boolean)
        .join(' · ');
      extraItems.push({
        id,
        category: 'extra',
        label,
        amount,
        included: true,
        dispatchCode: ref.code,
        serviceDate: ref.serviceDate,
        observation: obs,
      });
    }
  });

  feeAdditions.forEach((a, idx) => {
    const amount = round2(Number(a.amount || 0));
    if (amount <= 0) return;
    const label = String(a.label || '').trim() || 'Adicional';
    const obsParts = [String(a.reference || '').trim(), a.orderCode ? `Pedido ${a.orderCode}` : ''].filter(Boolean);
    extraItems.push({
      id: `${prefix}:add:${idx}`,
      category: isTollText(`${label} ${a.reference || ''}`) ? 'toll' : 'extra',
      label,
      amount,
      included: true,
      dispatchCode: ref.code,
      serviceDate: ref.serviceDate,
      observation: obsParts.join(' · '),
    });
  });

  const rawDeductions =
    plan.settlementTerms?.deductions || fee?.deductions || [];
  const discountItems: ReceiptLineItem[] = rawDeductions
    .map((d, idx) => {
      const amount = round2(Number(d.amount || 0));
      if (amount <= 0) return null;
      const kindNote = d.kind === 'discount' ? 'Descuento comercial' : 'Recupero / compensación';
      const obsParts = [kindNote, String(d.reference || '').trim()].filter(Boolean);
      return {
        id: `${prefix}:ded:${('noveltyId' in d && d.noveltyId) || idx}`,
        category: 'discount' as const,
        label: String(d.label || '').trim() || 'Descuento',
        amount,
        included: true,
        dispatchCode: ref.code,
        serviceDate: ref.serviceDate,
        observation: obsParts.join(' · '),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const extrasSum = round2(extraItems.reduce((s, i) => s + i.amount, 0));
  const discountsSum = round2(discountItems.reduce((s, i) => s + i.amount, 0));

  const hasConfirmedGross =
    plan.settlementTerms?.gross_amount !== undefined &&
    plan.settlementTerms?.gross_amount !== null &&
    Number(plan.settlementTerms.gross_amount) > 0;
  const hasFeeTotal = fee?.total !== undefined && Number(fee.total) > 0;
  const hasAgreed = plan.planned?.agreedAmount !== null && plan.planned?.agreedAmount !== undefined && Number(plan.planned.agreedAmount) > 0;

  let gross: number;
  if (hasConfirmedGross) {
    gross = round2(Number(plan.settlementTerms?.gross_amount));
  } else if (hasFeeTotal) {
    gross = round2(Number(fee!.total));
  } else if (hasAgreed) {
    gross = round2(Number(plan.planned?.agreedAmount) + extrasSum);
  } else {
    gross = round2(allocated + discountsSum);
  }

  let remainingForBase = round2(gross - extrasSum);
  let tariffKmItem: ReceiptLineItem | null = null;
  const tariff = plan.tariff_snapshot;
  const effectiveKm = ref.totalKm;
  if (
    !hasAgreed &&
    tariff &&
    Number(tariff.extraKm) > 0 &&
    tariff.includedKm !== null &&
    tariff.includedKm !== undefined &&
    effectiveKm !== null
  ) {
    const baseKm = round1(Number(tariff.includedKm));
    const excessKm = round1(Math.max(0, effectiveKm - baseKm));
    const excessAmount = round2(excessKm * Number(tariff.extraKm));
    if (excessKm > 0 && excessAmount > 0 && remainingForBase >= excessAmount - 0.01) {
      tariffKmItem = {
        id: `${prefix}:tariff_km`,
        category: 'km_extra',
        label: 'Kilómetros extras',
        amount: excessAmount,
        included: true,
        dispatchCode: ref.code,
        serviceDate: ref.serviceDate,
        km: excessKm,
        unitPrice: Number(tariff.extraKm),
        observation: `Recorrido: ${formatReceiptKm(effectiveKm)} km · Base incluida: ${formatReceiptKm(baseKm)} km · Excedente: ${formatReceiptKm(excessKm)} km`,
      };
      remainingForBase = round2(Math.max(0, remainingForBase - excessAmount));
    }
  }

  const serviceBaseAmount = round2(Math.max(0, remainingForBase));
  if (serviceBaseAmount > 0) {
    const hasCompanion = Boolean(ref.companion && !/sin acompa/i.test(ref.companion));
    const kmBaseNote =
      tariffKmItem && ref.includedKm !== null
        ? `Incluye hasta ${formatReceiptKm(ref.includedKm)} km base`
        : effectiveKm !== null && ref.includedKm !== null && !hasAgreed
        ? `Recorrido: ${formatReceiptKm(effectiveKm)} km (dentro de ${formatReceiptKm(ref.includedKm)} km base)`
        : effectiveKm !== null
        ? `Recorrido: ${formatReceiptKm(effectiveKm)} km`
        : '';
    const baseObsParts = [
      ref.loadsSummary,
      kmBaseNote,
      hasCompanion ? `Incluye acompañante (${ref.companion})` : '',
    ].filter(Boolean);
    items.push({
      id: `${prefix}:base`,
      category: 'service',
      label: `Tarifa base del recorrido`,
      amount: serviceBaseAmount,
      included: true,
      dispatchCode: ref.code,
      serviceDate: ref.serviceDate,
      observation: baseObsParts.join(' · '),
    });
  }

  if (tariffKmItem) items.push(tariffKmItem);
  items.push(...extraItems);
  items.push(...discountItems);

  // Smart matching for partial or single-concept payments (e.g. paying only km extras the next day).
  const fullNetCents = cents(receiptNetTotal(items));
  const allocatedCents = cents(allocated);
  const diffCents = allocatedCents - fullNetCents;

  if (allocatedCents > 0 && Math.abs(diffCents) > 5 && items.length > 0) {
    const positives = items.filter(i => i.category !== 'discount');
    const selectOnly = (ids: Set<string>) => {
      items.forEach(i => {
        i.included = ids.has(i.id);
      });
    };

    // 1. Exact single item match (prefer specific concepts like km_extra/toll/extra first).
    const priorityOrder: ReceiptCategory[] = ['km_extra', 'toll', 'extra', 'service'];
    let matched = false;
    for (const cat of priorityOrder) {
      const hit = positives.find(i => i.category === cat && Math.abs(cents(i.amount) - allocatedCents) <= 5);
      if (hit) {
        selectOnly(new Set([hit.id]));
        matched = true;
        break;
      }
    }

    // 2. Exact single category sum match.
    if (!matched) {
      for (const cat of priorityOrder) {
        const group = positives.filter(i => i.category === cat);
        if (group.length > 1 && Math.abs(cents(group.reduce((s, i) => s + i.amount, 0)) - allocatedCents) <= 5) {
          selectOnly(new Set(group.map(i => i.id)));
          matched = true;
          break;
        }
      }
    }

    // 3. Exact sum of all extras (km_extra + toll + extra).
    if (!matched) {
      const allExtras = positives.filter(i => i.category !== 'service');
      if (allExtras.length > 1 && Math.abs(cents(allExtras.reduce((s, i) => s + i.amount, 0)) - allocatedCents) <= 5) {
        selectOnly(new Set(allExtras.map(i => i.id)));
        matched = true;
      }
    }

    // 4. Service minus discounts (when extras were paid separately).
    if (!matched && discountItems.length > 0) {
      const serviceAndDiscounts = items.filter(i => i.category === 'service' || i.category === 'discount');
      const net = serviceAndDiscounts.reduce((s, i) => s + (i.category === 'discount' ? -i.amount : i.amount), 0);
      if (Math.abs(cents(net) - allocatedCents) <= 5) {
        selectOnly(new Set(serviceAndDiscounts.map(i => i.id)));
        matched = true;
      }
    }

    // 5. Partial payment with no exact concept match (and not a minor < $100 rounding on the full trip).
    const isMinorRounding = Math.abs(diffCents) < 10000;
    if (!matched && allocatedCents < fullNetCents && !isMinorRounding) {
      items.forEach(i => {
        i.included = false;
      });
      items.unshift({
        id: `${prefix}:partial`,
        category: 'service',
        label: 'Pago parcial del servicio',
        amount: allocated,
        included: true,
        dispatchCode: ref.code,
        serviceDate: ref.serviceDate,
        observation: 'Abono parcial imputado a este LOG (podés desmarcarlo y elegir los conceptos puntuales)',
      });
    }
  }

  return items;
}

export function buildFreightReceiptDraft(seed: FreightReceiptSeed, includeOtherMovementServices = false): FreightReceiptDraft {
  const inputs = includeOtherMovementServices && seed.otherMovementServices?.length
    ? [...seed.services, ...seed.otherMovementServices]
    : seed.services;
  const services = inputs.map(buildServiceRef);
  const items = inputs.flatMap((input, idx) => buildItemsForService(input, services[idx]));

  const carrierNames = [...new Set(services.map(s => s.carrierName).filter(Boolean))];
  const driverNames = [...new Set(services.map(s => s.driverName).filter(Boolean))];
  const vehicles = [...new Set(services.map(s => s.vehicle).filter(Boolean))];
  const serviceDates = [...new Set(services.map(s => s.serviceDate).filter(Boolean))].sort();
  const totalPaid = includeOtherMovementServices && seed.otherMovementServices?.length
    ? round2(services.reduce((s, r) => s + r.allocatedAmount, 0))
    : round2(Number(seed.totalPaid || 0));

  return {
    movementCode: String(seed.movementCode || 'RECIBO').trim(),
    paymentId: seed.paymentId,
    paymentDate: normalizeReceiptDate(seed.paymentDate),
    serviceDates,
    carrierName: carrierNames.join(' / ') || 'Fletero',
    driverNames,
    vehicles,
    accountName: String(seed.accountName || '').trim(),
    paymentMethod: String(seed.paymentMethod || '').trim(),
    totalPaid,
    local: seed.local === true,
    services,
    items,
    generalNotes: '',
  };
}

export function applyKmExtraSplit(
  items: ReceiptLineItem[],
  service: ReceiptServiceRef,
  params: {totalKm: number; includedKm: number; unitPrice: number}
): ReceiptLineItem[] {
  const totalKm = round1(Math.max(0, Number(params.totalKm) || 0));
  const includedKm = round1(Math.max(0, Number(params.includedKm) || 0));
  const unitPrice = round2(Math.max(0, Number(params.unitPrice) || 0));
  const excessKm = round1(Math.max(0, totalKm - includedKm));
  const excessAmount = round2(excessKm * unitPrice);
  if (excessKm <= 0 || excessAmount <= 0) return items;

  const baseId = `${service.dispatchId}:base`;
  const kmId = `${service.dispatchId}:tariff_km`;
  const existingBase = items.find(i => i.id === baseId);
  const existingKm = items.find(i => i.id === kmId);
  const combinedBasePool = round2((existingBase?.amount || 0) + (existingKm?.amount || 0));
  const nextBaseAmount = existingBase ? round2(Math.max(0, combinedBasePool - excessAmount)) : 0;

  const kmObs = `Recorrido: ${formatReceiptKm(totalKm)} km · Base incluida: ${formatReceiptKm(includedKm)} km · Excedente: ${formatReceiptKm(excessKm)} km`;
  const kmItem: ReceiptLineItem = {
    id: kmId,
    category: 'km_extra',
    label: 'Kilómetros extras',
    amount: excessAmount,
    included: true,
    dispatchCode: service.code,
    serviceDate: service.serviceDate,
    km: excessKm,
    unitPrice,
    observation: kmObs,
  };

  const baseNote = `Incluye hasta ${formatReceiptKm(includedKm)} km base`;
  const updated: ReceiptLineItem[] = [];
  let insertedKm = false;
  for (const item of items) {
    if (item.id === kmId) continue;
    if (item.id === baseId) {
      const cleanedObs = (item.observation || '')
        .split(' · ')
        .filter(part => part && !/^Recorrido:|^Incluye hasta .* km base$/i.test(part.trim()));
      cleanedObs.push(baseNote);
      updated.push({
        ...item,
        amount: nextBaseAmount,
        included: nextBaseAmount > 0,
        observation: cleanedObs.join(' · '),
      });
      updated.push(kmItem);
      insertedKm = true;
    } else {
      updated.push(item);
    }
  }
  if (!insertedKm) updated.push(kmItem);
  return updated;
}

export function visibleReceiptItems(items: ReceiptLineItem[]): ReceiptLineItem[] {
  return items.filter(i => i.included && Number.isFinite(i.amount) && Math.round(i.amount * 100) > 0);
}

export function receiptTotals(items: ReceiptLineItem[]) {
  const visible = visibleReceiptItems(items);
  const gross = round2(visible.filter(i => i.category !== 'discount').reduce((s, i) => s + i.amount, 0));
  const discounts = round2(visible.filter(i => i.category === 'discount').reduce((s, i) => s + i.amount, 0));
  const net = round2(gross - discounts);
  return {gross, discounts, net, count: visible.length};
}

export function receiptNetTotal(items: ReceiptLineItem[]): number {
  return receiptTotals(items).net;
}

export function receiptReconciliation(draft: FreightReceiptDraft) {
  const visibleTotal = receiptNetTotal(draft.items);
  const movementTotal = round2(draft.totalPaid);
  const difference = round2(visibleTotal - movementTotal);
  return {
    visibleTotal,
    movementTotal,
    difference,
    matches: Math.abs(cents(difference)) <= 0,
  };
}

export function receiptFileName(draft: FreightReceiptDraft, ext: 'pdf' | 'png'): string {
  const clean = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
  const code = clean(draft.movementCode || 'FLETE');
  const carrier = clean(draft.carrierName || 'Fletero').slice(0, 32);
  const date = formatReceiptDate(draft.paymentDate).replace(/\//g, '-');
  return `Recibo_Flete_${code}_${carrier}_${date}.${ext}`;
}

export function formatReceiptText(draft: FreightReceiptDraft): string {
  const visible = visibleReceiptItems(draft.items);
  const totals = receiptTotals(draft.items);
  const payDateLabel = formatReceiptDate(draft.paymentDate);
  const serviceDateLabel = formatServiceDatesSummary(draft.serviceDates);
  const multipleLogs = draft.services.length > 1;

  const lines: string[] = [
    `RECIBO DE PAGO DE FLETE · ${draft.movementCode}${draft.local ? ' [PRUEBA LOCAL]' : ''}`,
    `Zono Construcción`,
    `────────────────────────`,
    `Fecha de pago: ${payDateLabel}`,
    `${draft.serviceDates.length > 1 ? 'Corresponde a los servicios del' : 'Corresponde al servicio del'}: ${serviceDateLabel}`,
    `Fletero / Transportista: ${draft.carrierName}`,
  ];

  if (draft.driverNames.length) lines.push(`Chofer: ${draft.driverNames.join(', ')}`);
  if (draft.vehicles.length) lines.push(`Vehículo: ${draft.vehicles.join(', ')}`);
  lines.push(
    `LOG: ${draft.services.map(s => `${s.code} (${formatReceiptDate(s.serviceDate)}${s.totalKm ? ` · ${formatReceiptKm(s.totalKm)} km` : ''})`).join(', ')}`
  );

  lines.push(`────────────────────────`);
  lines.push(`Detalle de conceptos:`);

  for (const item of visible) {
    const tag = RECEIPT_CATEGORY_SHORT[item.category];
    const kmDetail =
      item.category === 'km_extra' && item.km && item.unitPrice
        ? ` (${formatReceiptKm(item.km)} km × ${formatReceiptMoney(item.unitPrice)})`
        : item.category === 'km_extra' && item.km
        ? ` (${formatReceiptKm(item.km)} km)`
        : '';
    const logRef = multipleLogs ? ` [${item.dispatchCode} · ${formatReceiptDate(item.serviceDate)}]` : '';
    const obs = item.observation?.trim() ? ` — ${item.observation.trim()}` : '';
    const signed = item.category === 'discount' ? formatReceiptMoney(-item.amount) : formatReceiptMoney(item.amount);
    lines.push(`• ${tag}: ${item.label}${kmDetail}${logRef}: ${signed}${obs}`);
  }

  lines.push(`────────────────────────`);
  if (totals.discounts > 0) {
    lines.push(`Subtotal conceptos: ${formatReceiptMoney(totals.gross)}`);
    lines.push(`Descuentos: ${formatReceiptMoney(-totals.discounts)}`);
  }
  lines.push(`TOTAL NETO ABONADO: ${formatReceiptMoney(totals.net)}`);

  const channel = [draft.paymentMethod, draft.accountName].filter(Boolean).join(' · ');
  if (channel) lines.push(`Medio / cuenta de pago: ${channel}`);
  lines.push(`Comprobante Tesorería: ${draft.movementCode}`);
  if (draft.generalNotes.trim()) lines.push(`Observaciones: ${draft.generalNotes.trim()}`);

  return lines.join('\n');
}

export function buildReceiptSeedForPayment(
  payment: ReceiptPaymentLike,
  plan: ReceiptPlanLike,
  allPlans: ReceiptPlanLike[] = [],
  liquidations: Liquidation[] = []
): FreightReceiptSeed {
  const findFee = (p: ReceiptPlanLike) =>
    liquidations.find(f => f.dispatchId === p.dispatch_id);
  const paymentId = String(payment.id || '').trim();
  const movementCode = String(payment.code || payment.movement_code || paymentId || 'PAG').trim();
  const isLocal = Boolean(plan.paymentState?.basis === 'local_review' || /^LOCAL[_-]PAG/i.test(movementCode));

  const otherMovementServices: ReceiptServiceInput[] = [];
  if (paymentId && allPlans.length > 0) {
    for (const candidate of allPlans) {
      if (candidate.dispatch_id === plan.dispatch_id) continue;
      const match = (candidate.paymentState?.payments || []).find(
        p => String(p.id || '') === paymentId && Number(p.amount) > 0
      );
      if (match) {
        otherMovementServices.push({
          plan: candidate,
          fee: findFee(candidate),
          allocatedAmount: Number(match.amount),
        });
      }
    }
  }

  return {
    movementCode,
    paymentId: paymentId || undefined,
    paymentDate: normalizeReceiptDate(payment.date || payment.created_at),
    accountName: String(payment.account || '').trim(),
    paymentMethod: String(payment.paymentMethod || payment.method || '').trim(),
    totalPaid: round2(Number(payment.amount || 0)),
    local: isLocal,
    services: [{plan, fee: findFee(plan), allocatedAmount: round2(Number(payment.amount || 0))}],
    otherMovementServices: otherMovementServices.length ? otherMovementServices : undefined,
  };
}
