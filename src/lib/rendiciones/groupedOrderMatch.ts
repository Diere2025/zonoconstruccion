export function splitOrderCodeTokens(code: string | null | undefined): string[] {
  return String(code || '')
    .split(/\s*[/,+]\s*/)
    .map(part => part.trim().toUpperCase())
    .filter(Boolean);
}

export function indexOrdersByCodeAndTokens<T extends { id: string; legacy_code?: string | null }>(
  orders: T[]
): Map<string, T> {
  const map = new Map<string, T>();
  // 1. Exact full legacy_code matches take highest priority.
  for (const order of orders) {
    const exact = String(order.legacy_code || '').trim().toUpperCase();
    if (exact) map.set(exact, order);
  }
  // 2. Individual tokens of grouped codes (e.g. "JS27634 / JS27635 / JS27636") map if unambiguous.
  const tokenHits = new Map<string, T[]>();
  for (const order of orders) {
    const tokens = splitOrderCodeTokens(order.legacy_code);
    if (tokens.length <= 1) continue;
    for (const token of tokens) {
      const list = tokenHits.get(token) || [];
      list.push(order);
      tokenHits.set(token, list);
    }
  }
  for (const [token, list] of tokenHits.entries()) {
    if (!map.has(token) && list.length === 1) {
      map.set(token, list[0]);
    }
  }
  return map;
}

export function resolveOrderFromIndex<T extends { id: string; legacy_code?: string | null }>(
  rawCode: string | null | undefined,
  index: Map<string, T>
): T | undefined {
  const exact = String(rawCode || '').trim().toUpperCase();
  if (!exact) return undefined;
  const direct = index.get(exact);
  if (direct) return direct;
  const tokens = splitOrderCodeTokens(exact);
  if (!tokens.length) return undefined;
  const matched = new Set<T>();
  for (const token of tokens) {
    const hit = index.get(token);
    if (hit) matched.add(hit);
  }
  return matched.size === 1 ? Array.from(matched)[0] : undefined;
}

export type SheetOrderLike = {
  orderCode: string;
  stopOrder: number;
  toCollectAmount?: number;
  noCollection?: boolean;
  deliveryStatus?: string;
};

export type AggregatedDeliveryRow<T extends SheetOrderLike> = {
  orderId: string | null;
  firstOrder: T;
  orderCodes: string[];
  stopOrder: number;
  toCollectAmount: number;
  noCollection: boolean;
  deliveryStatus: string;
  excluded: boolean;
};

export function aggregateDeliveriesByOrder<T extends SheetOrderLike>(
  orders: T[],
  resolveOrderId: (order: T) => string | null,
  normalizeStatus: (raw: string | undefined) => { deliveryStatus: string; excluded: boolean }
): AggregatedDeliveryRow<T>[] {
  const result: AggregatedDeliveryRow<T>[] = [];
  const byOrderId = new Map<string, AggregatedDeliveryRow<T>>();

  for (const order of orders) {
    const orderId = resolveOrderId(order);
    const { deliveryStatus, excluded } = normalizeStatus(order.deliveryStatus);
    const amount = Math.max(0, Number(order.toCollectAmount ?? 0) || 0);
    const noCollection = Boolean(order.noCollection);

    if (orderId && byOrderId.has(orderId)) {
      const group = byOrderId.get(orderId)!;
      group.orderCodes.push(order.orderCode);
      if (order.stopOrder && (!group.stopOrder || order.stopOrder < group.stopOrder)) {
        group.stopOrder = order.stopOrder;
      }
      if (!excluded) {
        group.toCollectAmount = Math.round((group.toCollectAmount + amount) * 100) / 100;
        group.excluded = false;
        group.deliveryStatus = deliveryStatus;
      }
      group.noCollection = group.noCollection && noCollection;
      continue;
    }

    const row: AggregatedDeliveryRow<T> = {
      orderId,
      firstOrder: order,
      orderCodes: [order.orderCode],
      stopOrder: order.stopOrder,
      toCollectAmount: excluded ? 0 : amount,
      noCollection,
      deliveryStatus,
      excluded,
    };
    result.push(row);
    if (orderId) byOrderId.set(orderId, row);
  }

  return result;
}
