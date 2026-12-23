export type WillOrderPricingMode = 'minorista' | 'mayorista';
export type WillCapacityLiters = 25 | 50 | 80 | 100;
export type WillPricingTierId = 'minorista' | 'escala_1' | 'escala_2' | 'escala_3';

export const DERIVACION_WILL_SOURCE_NAME = 'Derivación Will';

export const WILL_PRODUCT_ID_BY_CAPACITY: Record<WillCapacityLiters, string> = {
  25: 'e5ebbc8b-5c39-43d6-89ca-4de684ffb9a9',
  50: '739943f1-68f6-4ac1-b486-2710a97a3579',
  80: '2f3b50fa-ac17-4c58-9754-c98f831a3e18',
  100: '40738a61-fdf7-4660-8a20-c1bb6d990705',
};

const WILL_CAPACITY_BY_PRODUCT_ID: Record<string, WillCapacityLiters> = {
  [WILL_PRODUCT_ID_BY_CAPACITY[25]]: 25,
  [WILL_PRODUCT_ID_BY_CAPACITY[50]]: 50,
  [WILL_PRODUCT_ID_BY_CAPACITY[80]]: 80,
  [WILL_PRODUCT_ID_BY_CAPACITY[100]]: 100,
};

export interface WillTierPrices {
  delivery: Record<WillCapacityLiters, number>;
  pickup: Record<WillCapacityLiters, number>;
  pickupDiscountPerUnit: number;
  label: string;
  shortLabel: string;
}

export const WILL_PRICE_TIERS: Record<WillPricingTierId, WillTierPrices> = {
  minorista: {
    delivery: { 25: 229000, 50: 249900, 80: 284900, 100: 309900 },
    pickup: { 25: 214000, 50: 234900, 80: 269900, 100: 294900 },
    pickupDiscountPerUnit: 15000,
    label: 'Lista Minorista (1 a 2 u.)',
    shortLabel: 'Minorista',
  },
  escala_1: {
    delivery: { 25: 204900, 50: 224900, 80: 256900, 100: 279900 },
    pickup: { 25: 194900, 50: 214900, 80: 246900, 100: 269900 },
    pickupDiscountPerUnit: 10000,
    label: 'Escala 1 · 3 a 5 u.',
    shortLabel: 'Escala 1 (3–5 u.)',
  },
  escala_2: {
    delivery: { 25: 192900, 50: 211900, 80: 241900, 100: 263900 },
    pickup: { 25: 182900, 50: 201900, 80: 231900, 100: 253900 },
    pickupDiscountPerUnit: 10000,
    label: 'Escala 2 · 6 a 11 u.',
    shortLabel: 'Escala 2 (6–11 u.)',
  },
  escala_3: {
    delivery: { 25: 182900, 50: 200900, 80: 229900, 100: 250900 },
    pickup: { 25: 174900, 50: 192900, 80: 221900, 100: 242900 },
    pickupDiscountPerUnit: 8000,
    label: 'Escala 3 · 12+ u.',
    shortLabel: 'Escala 3 (12+ u.)',
  },
};

export interface WillPriceableItem {
  id: string;
  name?: string;
  sku?: string;
  brand?: string | null;
  quantity: number;
  price?: number;
  customPrice: number;
  basePrice?: number;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
  is_outlet_unit?: boolean;
  isIncludedInKit?: boolean;
}

export interface WillPricingSummary {
  mode: WillOrderPricingMode;
  isPickup: boolean;
  totalWillUnits: number;
  tierId: WillPricingTierId;
  tierLabel: string;
  shortLabel: string;
  pickupDiscountPerUnit: number;
  isWholesaleTierActive: boolean;
  unitsToNextTier: number;
  nextTierLabel: string | null;
}

export function detectWillCapacity(item: Pick<WillPriceableItem, 'id' | 'name' | 'sku' | 'brand' | 'is_outlet_unit' | 'isIncludedInKit'>): WillCapacityLiters | null {
  if (!item || item.is_outlet_unit || item.isIncludedInKit) return null;

  if (item.id && WILL_CAPACITY_BY_PRODUCT_ID[item.id]) {
    return WILL_CAPACITY_BY_PRODUCT_ID[item.id];
  }

  const text = `${item.name || ''} ${item.sku || ''} ${item.brand || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (text.includes('descuento') || text.includes('bonificaci') || text.includes('garantia')) {
    return null;
  }

  const isWillOrCooper = /\b(will|cooper)\b/.test(text);
  const isWaterHeater = text.includes('termotanque') || /\btce(25|50|80|100)\b/.test(text) || /\bc-(25|50|80|100)l\b/.test(text);
  if (!isWillOrCooper || !isWaterHeater) return null;

  const capMatch = text.match(/(?:^|\b|tce|c-)(25|50|80|100)\s*(?:l|lts|litros?)?(?:\b|$)/);
  if (!capMatch) return null;

  const liters = Number(capMatch[1]);
  if (liters === 25 || liters === 50 || liters === 80 || liters === 100) {
    return liters;
  }
  return null;
}

export function resolveWillPricingSummary(params: {
  mode: WillOrderPricingMode;
  totalWillUnits: number;
  isPickup: boolean;
}): WillPricingSummary {
  const { mode, totalWillUnits, isPickup } = params;
  const qty = Math.max(0, Math.floor(Number(totalWillUnits) || 0));

  let tierId: WillPricingTierId = 'minorista';
  let unitsToNextTier = 0;
  let nextTierLabel: string | null = null;

  if (mode === 'mayorista') {
    if (qty >= 12) {
      tierId = 'escala_3';
    } else if (qty >= 6) {
      tierId = 'escala_2';
      unitsToNextTier = 12 - qty;
      nextTierLabel = 'Escala 3 (12+ u.)';
    } else if (qty >= 3) {
      tierId = 'escala_1';
      unitsToNextTier = 6 - qty;
      nextTierLabel = 'Escala 2 (6 a 11 u.)';
    } else {
      tierId = 'minorista';
      unitsToNextTier = 3 - qty;
      nextTierLabel = 'Escala 1 (3 a 5 u.)';
    }
  } else if (qty >= 3) {
    unitsToNextTier = 0;
    nextTierLabel = qty >= 12 ? 'Escala 3 (12+ u.)' : qty >= 6 ? 'Escala 2 (6 a 11 u.)' : 'Escala 1 (3 a 5 u.)';
  }

  const tier = WILL_PRICE_TIERS[tierId];
  return {
    mode,
    isPickup,
    totalWillUnits: qty,
    tierId,
    tierLabel: `${tier.label} · ${isPickup ? 'Retiro Depósito' : 'Envío Gratis'}`,
    shortLabel: tier.shortLabel,
    pickupDiscountPerUnit: tier.pickupDiscountPerUnit,
    isWholesaleTierActive: mode === 'mayorista' && tierId !== 'minorista',
    unitsToNextTier,
    nextTierLabel,
  };
}

export function getWillUnitPrice(
  capacity: WillCapacityLiters,
  tierId: WillPricingTierId,
  isPickup: boolean
): number {
  const tier = WILL_PRICE_TIERS[tierId];
  return isPickup ? tier.pickup[capacity] : tier.delivery[capacity];
}

export function applyWillPricingToOrderItems<T extends WillPriceableItem>(
  items: T[],
  options: { mode: WillOrderPricingMode; isPickup: boolean }
): { items: T[]; changed: boolean; summary: WillPricingSummary } {
  let totalWillUnits = 0;
  for (const item of items) {
    if (detectWillCapacity(item) !== null) {
      totalWillUnits += Math.max(0, Number(item.quantity) || 0);
    }
  }

  const summary = resolveWillPricingSummary({
    mode: options.mode,
    totalWillUnits,
    isPickup: options.isPickup,
  });

  if (totalWillUnits === 0) {
    return { items, changed: false, summary };
  }

  let changed = false;
  const nextItems = items.map((item) => {
    const capacity = detectWillCapacity(item);
    if (capacity === null) return item;

    const targetPrice = getWillUnitPrice(capacity, summary.tierId, options.isPickup);
    const samePrice =
      item.customPrice === targetPrice &&
      item.basePrice === targetPrice &&
      item.discountType === undefined &&
      item.discountValue === undefined;

    if (samePrice) return item;
    changed = true;
    return {
      ...item,
      customPrice: targetPrice,
      basePrice: targetPrice,
      discountType: undefined,
      discountValue: undefined,
    };
  });

  return { items: changed ? nextItems : items, changed, summary };
}

export function buildWillQtySignature(items: WillPriceableItem[]): string {
  const entries: string[] = [];
  for (const item of items) {
    const cap = detectWillCapacity(item);
    if (cap !== null) {
      entries.push(`${item.id}:${cap}:${item.quantity}`);
    }
  }
  return entries.join('|');
}
