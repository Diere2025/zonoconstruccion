export type OrderProduct = {
  id: string;
  name: string;
  sku?: string | null;
  is_active?: boolean;
  is_discontinued?: boolean;
  is_insumo?: boolean;
};
export type OrderHistoryItem = {
  product_id: string | null;
  raw_product_name: string | null;
  purchase_order_id: string;
  status?: string;
  purchase_orders: { supplier_id: string; order_date: string; status: string };
};
export type OrderPriceListItem = { name: string; priceUsd?: number };
export type OrderSuggestion = {
  key: string;
  productId: string | null;
  name: string;
  sku: string;
  frequency: number;
  latest: string;
  linked: boolean;
  priceList: boolean;
  priceUsd?: number;
};

export const orderItemNameKey = (name: string) =>
  name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

const relaxedItemNameKey = (name: string) =>
  name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const isEligibleOrderProduct = (p: OrderProduct) =>
  (p.is_active !== false || p.is_insumo === true) &&
  !p.is_discontinued &&
  !p.name.includes('_OLD') &&
  !p.sku?.includes('_OLD') &&
  !p.name.startsWith('[Interno]');

export function supplierOrderSuggestions(
  supplierId: string,
  products: OrderProduct[],
  relations: { supplier_id: string; product_id: string }[],
  history: OrderHistoryItem[],
  priceListItems: OrderPriceListItem[] = [],
): OrderSuggestion[] {
  const active: OrderProduct[] = [];
  const excludedIds = new Set<string>();
  for (const p of products) {
    if (isEligibleOrderProduct(p)) active.push(p);
    else excludedIds.add(p.id);
  }
  const byId = new Map(active.map((p) => [p.id, p]));
  const byName = new Map<string, OrderProduct[]>();
  const byRelaxedName = new Map<string, OrderProduct[]>();
  for (const p of active) {
    const k = orderItemNameKey(p.name);
    byName.set(k, [...(byName.get(k) || []), p]);
    const rk = relaxedItemNameKey(p.name);
    if (rk) byRelaxedName.set(rk, [...(byRelaxedName.get(rk) || []), p]);
  }
  const matchProductByName = (name: string): OrderProduct | null => {
    const exact = byName.get(orderItemNameKey(name));
    if (exact?.length === 1) return exact[0];
    const relaxed = byRelaxedName.get(relaxedItemNameKey(name));
    if (relaxed?.length === 1) return relaxed[0];
    return null;
  };

  const result = new Map<string, OrderSuggestion>();
  const seen = new Map<string, Set<string>>();
  const ensure = (p: OrderProduct | null, name: string) => {
    const key = p ? 'product:' + p.id : 'name:' + orderItemNameKey(name);
    let s = result.get(key);
    if (!s && !p) {
      const rk = relaxedItemNameKey(name);
      if (rk) {
        for (const existing of result.values()) {
          if (!existing.productId && relaxedItemNameKey(existing.name) === rk) {
            s = existing;
            break;
          }
        }
      }
    }
    if (!s) {
      s = {
        key,
        productId: p?.id || null,
        name: p?.name || name.trim(),
        sku: p?.sku || '',
        frequency: 0,
        latest: '',
        linked: false,
        priceList: false,
      };
      result.set(key, s);
    }
    return s;
  };

  for (const p of active) ensure(p, p.name);
  for (const r of relations.filter((r) => r.supplier_id === supplierId)) {
    const p = byId.get(r.product_id);
    if (p) ensure(p, p.name).linked = true;
  }
  for (const h of history) {
    if (h.purchase_orders.supplier_id !== supplierId || h.status === 'Cancelado' || h.purchase_orders.status === 'Cancelado') continue;
    if (h.product_id && excludedIds.has(h.product_id)) continue;
    const name = h.raw_product_name?.trim() || '';
    const p = h.product_id ? (byId.get(h.product_id) || matchProductByName(name)) : matchProductByName(name);
    if (!p && !name) continue;
    const s = ensure(p, name);
    const orders = seen.get(s.key) || new Set<string>();
    orders.add(h.purchase_order_id);
    seen.set(s.key, orders);
    s.frequency = orders.size;
    s.latest = [s.latest, h.purchase_orders.order_date].sort().at(-1)!;
  }
  for (const item of priceListItems) {
    const name = item.name?.trim() || '';
    if (!name) continue;
    const p = matchProductByName(name);
    const s = ensure(p, name);
    s.priceList = true;
    if (typeof item.priceUsd === 'number' && Number.isFinite(item.priceUsd) && item.priceUsd > 0) {
      s.priceUsd = item.priceUsd;
    }
  }

  return [...result.values()].sort(
    (a, b) =>
      b.frequency - a.frequency ||
      b.latest.localeCompare(a.latest) ||
      Number(b.linked) - Number(a.linked) ||
      Number(b.priceList) - Number(a.priceList) ||
      a.name.localeCompare(b.name, 'es'),
  );
}
