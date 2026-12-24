import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildDailyHistoricalCatalogs,
  deliveryDates,
  isCancelledOrderStatus,
  isEncomiendaCode,
  isExchangeCode,
  isReferenceOrderCode,
  orderMargin,
  type Delivered,
  type MarginOrder,
} from '@/lib/costs/dailyMargin';
import { catalogIdentity, type Purchase, type Result, type Setting } from '@/lib/costs/model';
import { readCosts, readHistoricalCostInputs } from '@/lib/costs/server';
import {
  isAccountDate,
  supplierLedger,
  type AccountEntry,
  type AccountStart,
  type HistoryChoice,
} from '@/lib/supplierAccount';

export const SUPPLIER_CMV_ALERTS_SETTING_KEY = 'supplier_cmv_daily_alerts_config';
export const DEFAULT_GERENCIA_CHAT_ID = '-5169896257';
export const DEFAULT_GERENCIA_CHAT_TITLE = 'Avisos Gerencia';
export const BUENOS_AIRES_TIMEZONE = 'America/Argentina/Buenos_Aires';

export interface SupplierCmvAlertRule {
  supplierId: string;
  enabled: boolean;
  startDate: string; // YYYY-MM-DD
  notes?: string;
}

export interface SupplierCmvAlertsConfig {
  chatId: string;
  chatTitle: string;
  rules: SupplierCmvAlertRule[];
}

export interface SupplierCmvItemBreakdown {
  productId: string | null;
  name: string;
  quantity: number;
  cmv: number;
  missingCost: boolean;
}

export interface SupplierCmvSummary {
  supplierId: string;
  supplierName: string;
  startDate: string;
  asOfDate: string; // YYYY-MM-DD (today in Buenos Aires)
  cutoffDate: string; // YYYY-MM-DD (yesterday in Buenos Aires)
  ccPendingArs: number;
  ccConfigured: boolean;
  cmvAccumulatedArs: number;
  unitsAccumulated: number;
  cmvYesterdayArs: number;
  unitsYesterday: number;
  paidSinceStartArs: number;
  enabledToPayArs: number;
  rawEnabledArs: number;
  missingCostItems: string[];
  yesterdayItems: SupplierCmvItemBreakdown[];
  shouldSend: boolean;
  html: string;
}

export function buenosAiresToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUENOS_AIRES_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function shiftIsoDate(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function formatDisplayDate(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

export function formatArs(value: number): string {
  const rounded = Math.round(Number(value) || 0);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  return `${sign}$${abs.toLocaleString('es-AR')}`;
}

function escapeHtml(text: string): string {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function parseSupplierCmvAlertsConfig(raw: unknown): SupplierCmvAlertsConfig {
  const fallbackChatId =
    (process.env.META_BALANCE_TELEGRAM_CHAT_ID || DEFAULT_GERENCIA_CHAT_ID).trim() ||
    DEFAULT_GERENCIA_CHAT_ID;
  const defaults: SupplierCmvAlertsConfig = {
    chatId: fallbackChatId,
    chatTitle: DEFAULT_GERENCIA_CHAT_TITLE,
    rules: [],
  };
  if (!raw) return defaults;
  let parsed: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return defaults;
    }
  } else if (typeof raw === 'object') {
    parsed = raw as Record<string, unknown>;
  }
  if (!parsed) return defaults;

  const chatId =
    typeof parsed.chatId === 'string' && parsed.chatId.trim()
      ? parsed.chatId.trim()
      : defaults.chatId;
  const chatTitle =
    typeof parsed.chatTitle === 'string' && parsed.chatTitle.trim()
      ? parsed.chatTitle.trim()
      : defaults.chatTitle;

  const rawRules = Array.isArray(parsed.rules) ? parsed.rules : [];
  const seen = new Set<string>();
  const rules: SupplierCmvAlertRule[] = [];
  for (const item of rawRules) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const supplierId = typeof r.supplierId === 'string' ? r.supplierId.trim() : '';
    const startDate = typeof r.startDate === 'string' ? r.startDate.trim() : '';
    if (!supplierId || !isAccountDate(startDate) || seen.has(supplierId)) continue;
    seen.add(supplierId);
    rules.push({
      supplierId,
      enabled: r.enabled === true,
      startDate,
      notes: typeof r.notes === 'string' ? r.notes.trim() : '',
    });
  }

  return { chatId, chatTitle, rules };
}

export async function readSupplierCmvAlertsConfig(
  db: SupabaseClient
): Promise<SupplierCmvAlertsConfig> {
  const { data, error } = await db
    .from('site_settings')
    .select('value')
    .eq('id', SUPPLIER_CMV_ALERTS_SETTING_KEY)
    .maybeSingle();
  if (error) {
    throw new Error(`No se pudo leer la configuración de avisos CMV: ${error.message}`);
  }
  return parseSupplierCmvAlertsConfig(data?.value);
}

export async function saveSupplierCmvAlertsConfig(
  db: SupabaseClient,
  config: SupplierCmvAlertsConfig
): Promise<SupplierCmvAlertsConfig> {
  const normalized = parseSupplierCmvAlertsConfig(config);
  const { error } = await db.from('site_settings').upsert(
    {
      id: SUPPLIER_CMV_ALERTS_SETTING_KEY,
      value: JSON.stringify(normalized),
    },
    { onConflict: 'id' }
  );
  if (error) {
    throw new Error(`No se pudo guardar la configuración de avisos CMV: ${error.message}`);
  }
  return normalized;
}

async function fetchAllRows<T>(
  queryFactory: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message?: string } | null }>
): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await queryFactory(offset, offset + 499);
    if (error) throw new Error(error.message || 'Error consultando base de datos.');
    if (data && data.length) out.push(...data);
    if (!data || data.length < 500) break;
  }
  return out;
}

export function buildSupplierCmvTelegramHtml(summary: Omit<SupplierCmvSummary, 'html'>): string {
  const lines: string[] = [
    `<b>📦 Pago habilitado por CMV · ${escapeHtml(summary.supplierName)}</b>`,
    `Corte de entregas: hasta el <b>${formatDisplayDate(summary.cutoffDate)}</b> (desde el ${formatDisplayDate(summary.startDate)})`,
    '',
  ];

  if (summary.yesterdayItems.length > 0) {
    lines.push(`<b>Entregado ayer (${formatDisplayDate(summary.cutoffDate)}):</b>`);
    for (const item of summary.yesterdayItems) {
      const costTag = item.missingCost ? 'sin costo' : formatArs(item.cmv);
      lines.push(`• ${item.quantity}x ${escapeHtml(item.name)} — ${costTag}`);
    }
    lines.push(
      `Subtotal ayer: <b>${formatArs(summary.cmvYesterdayArs)}</b> (${summary.unitsYesterday} u.)`
    );
  } else {
    lines.push(
      `<b>Entregado ayer (${formatDisplayDate(summary.cutoffDate)}):</b> Sin entregas`
    );
  }

  lines.push('');
  lines.push('<b>Resumen habilitado:</b>');
  lines.push(
    `• CC pendiente: <b>${formatArs(summary.ccPendingArs)}</b>${summary.ccConfigured ? '' : ' (sin apertura)'}`
  );
  lines.push(
    `• CMV entregado hasta ahora: <b>${formatArs(summary.cmvAccumulatedArs)}</b> (${summary.unitsAccumulated} u.)`
  );
  lines.push(
    `• Abonado (desde ${formatDisplayDate(summary.startDate)}): <b>${formatArs(summary.paidSinceStartArs)}</b>`
  );
  lines.push(`• <b>Habilitado a abonar: ${formatArs(summary.enabledToPayArs)}</b>`);

  if (summary.missingCostItems.length > 0) {
    lines.push('');
    lines.push(
      `⚠️ <i>Sin costo identificable en ${summary.missingCostItems.length} ítem(s): ${escapeHtml(
        summary.missingCostItems.slice(0, 3).join(', ')
      )}</i>`
    );
  }

  return lines.join('\n');
}

export async function calculateSupplierCmvSummary(
  db: SupabaseClient,
  rule: Pick<SupplierCmvAlertRule, 'supplierId' | 'startDate'>,
  options: { now?: Date; asOfDate?: string } = {}
): Promise<SupplierCmvSummary> {
  const asOfDate = options.asOfDate && isAccountDate(options.asOfDate)
    ? options.asOfDate
    : buenosAiresToday(options.now || new Date());
  const cutoffDate = shiftIsoDate(asOfDate, -1);

  // 1. Load supplier info, CC ledger inputs, and linked product IDs in parallel
  const [supplierRes, startRes, entries, history, relsRes] = await Promise.all([
    db.from('suppliers').select('id, name').eq('id', rule.supplierId).maybeSingle(),
    db.from('supplier_account_starts').select('*').eq('supplier_id', rule.supplierId).maybeSingle(),
    fetchAllRows<AccountEntry>((from, to) =>
      db
        .from('supplier_account_entries')
        .select('*')
        .eq('supplier_id', rule.supplierId)
        .order('entry_date')
        .order('source')
        .order('source_id')
        .range(from, to)
    ),
    fetchAllRows<HistoryChoice>((from, to) =>
      db
        .from('supplier_account_history')
        .select('*')
        .eq('supplier_id', rule.supplierId)
        .order('source')
        .order('source_id')
        .range(from, to)
    ),
    db
      .from('product_supplier_relations')
      .select('product_id')
      .eq('supplier_id', rule.supplierId),
  ]);

  if (supplierRes.error) throw new Error(supplierRes.error.message);
  if (!supplierRes.data) throw new Error('Proveedor no encontrado.');
  if (startRes.error) throw new Error(startRes.error.message);
  if (relsRes.error) throw new Error(relsRes.error.message);

  const supplierName = String(supplierRes.data.name || 'Proveedor');
  const start = (startRes.data as AccountStart | null) || null;
  const ledger = supplierLedger(start, entries, history, { to: asOfDate });
  const ccPendingArs = Math.round(ledger.balance_ars * 100) / 100;
  const ccConfigured = ledger.coverage === 'configured';

  // Payments made since rule.startDate (inclusive) up to asOfDate (inclusive)
  let paidCents = 0;
  for (const row of ledger.rows) {
    if (
      row.included &&
      row.currency === 'ARS' &&
      row.source === 'payment' &&
      row.entry_date >= rule.startDate &&
      row.entry_date <= asOfDate
    ) {
      // Payments are negative in supplier_account_entries
      paidCents += Math.round(-Number(row.amount) * 100);
    }
  }
  const paidSinceStartArs = paidCents / 100;

  // Build full set of product IDs and normalized names for this supplier (direct + outlet/child variants)
  const directProductIds = (relsRes.data || [])
    .map((r) => r.product_id as string | null)
    .filter((id): id is string => Boolean(id));
  const supplierProductIds = new Set<string>(directProductIds);
  const supplierProductByName = new Map<string, string>();

  if (directProductIds.length > 0) {
    const [outletsRes, variantsRes] = await Promise.all([
      db
        .from('outlet_units')
        .select('product_id')
        .in('base_product_id', directProductIds),
      db
        .from('products')
        .select('id')
        .or(
          `parent_id.in.(${directProductIds.join(',')}),mapped_real_product_id.in.(${directProductIds.join(',')})`
        ),
    ]);
    if (!outletsRes.error && outletsRes.data) {
      for (const row of outletsRes.data) {
        if (row.product_id) supplierProductIds.add(row.product_id as string);
      }
    }
    if (!variantsRes.error && variantsRes.data) {
      for (const row of variantsRes.data) {
        if (row.id) supplierProductIds.add(row.id as string);
      }
    }
  }

  // Load product names and fallback costs for all supplier products so order_items with null product_id still match
  const prodCostMap = new Map<string, number>();
  const prodIdsArr = [...supplierProductIds];
  for (let i = 0; i < prodIdsArr.length; i += 150) {
    const batch = prodIdsArr.slice(i, i + 150);
    const pRes = await db
      .from('products')
      .select('id, name, cost_price, unified_cost')
      .in('id', batch);
    if (!pRes.error && pRes.data) {
      for (const p of pRes.data) {
        const pid = p.id as string;
        const c =
          Number(p.unified_cost) > 0 ? Number(p.unified_cost) : Number(p.cost_price) || 0;
        if (c > 0) prodCostMap.set(pid, c);
        const normName = catalogIdentity(String(p.name || ''));
        if (normName && !supplierProductByName.has(normName)) {
          supplierProductByName.set(normName, pid);
        }
      }
    }
  }

  const resolveSupplierProductId = (item: {
    product_id: string | null;
    product_name: string;
  }): string | null => {
    if (item.product_id && supplierProductIds.has(item.product_id)) {
      return item.product_id;
    }
    if (!item.product_id) {
      const normName = catalogIdentity(item.product_name || '');
      if (normName && supplierProductByName.has(normName)) {
        return supplierProductByName.get(normName)!;
      }
    }
    return null;
  };

  let cmvAccumulatedArs = 0;
  let unitsAccumulated = 0;
  let cmvYesterdayArs = 0;
  let unitsYesterday = 0;
  const missingCostSet = new Set<string>();
  const yesterdayMap = new Map<string, SupplierCmvItemBreakdown>();

  // 2. Calculate delivered CMV in [rule.startDate, cutoffDate]
  if (supplierProductIds.size > 0 && rule.startDate <= cutoffDate) {
    const [costState, periodDeliveries] = await Promise.all([
      readCosts(db),
      fetchAllRows<Delivered>((from, to) =>
        db
          .from('deliveries')
          .select('order_id, real_delivery_date, status')
          .eq('status', 'entregado')
          .gte('real_delivery_date', rule.startDate)
          .lte('real_delivery_date', cutoffDate)
          .order('id')
          .range(from, to)
      ),
    ]);

    const candidateOrderIds = [...new Set(periodDeliveries.map((d) => d.order_id))];
    const orders: MarginOrder[] = [];
    const allDeliveriesForOrders: Delivered[] = [];

    for (let i = 0; i < candidateOrderIds.length; i += 150) {
      const batch = candidateOrderIds.slice(i, i + 150);
      const [oRes, dRes] = await Promise.all([
        db
          .from('orders')
          .select(
            'id, legacy_code, total_amount, totals, status, order_items(product_id, product_name, quantity, unit_price, subtotal, historical_unit_cost)'
          )
          .in('id', batch),
        db
          .from('deliveries')
          .select('order_id, real_delivery_date, status')
          .eq('status', 'entregado')
          .in('order_id', batch),
      ]);
      if (oRes.error) throw new Error(oRes.error.message);
      if (dRes.error) throw new Error(dRes.error.message);
      orders.push(...((oRes.data || []) as MarginOrder[]));
      allDeliveriesForOrders.push(...((dRes.data || []) as Delivered[]));
    }

    const datesByOrder = deliveryDates(allDeliveriesForOrders);

    // Filter valid delivered orders that contain at least one item from this supplier
    const supplierOrders = orders.filter((o) => {
      if (
        isCancelledOrderStatus(o.status) ||
        isEncomiendaCode(o.legacy_code) ||
        isReferenceOrderCode(o.legacy_code) ||
        isExchangeCode(o.legacy_code)
      ) {
        return false;
      }
      const dSet = datesByOrder.get(o.id);
      if (!dSet || dSet.size !== 1) return false;
      const day = [...dSet][0];
      if (day < rule.startDate || day > cutoffDate) return false;
      return (o.order_items || []).some((item) => Boolean(resolveSupplierProductId(item)));
    });

    if (supplierOrders.length > 0) {
      // Build historical daily catalogs (exact same engine as /api/admin/rentabilidad-diaria)
      const dayProductCodes = new Map<string, Set<string>>();
      const allProductCodes = new Set<string>();
      const prelim = supplierOrders.map((o) => {
        const day = [...datesByOrder.get(o.id)!][0];
        const m = orderMargin(o, day, costState.current, 'historical');
        for (const l of m.lines) {
          if (l.productCode) {
            allProductCodes.add(l.productCode);
            const set = dayProductCodes.get(day) || new Set<string>();
            set.add(l.productCode);
            dayProductCodes.set(day, set);
          }
        }
        return { o, day };
      });

      let byDay: Map<string, Result[]> | null = null;
      if (allProductCodes.size > 0) {
        const maxDay = prelim.reduce((max, { day }) => (day > max ? day : max), '');
        const hist = await readHistoricalCostInputs(db, allProductCodes, maxDay);
        if (hist) {
          const evidence = [
            ...hist.purchases,
            ...((costState.supplierQuotes || []) as Purchase[]),
          ];
          byDay = buildDailyHistoricalCatalogs(
            hist.definition,
            evidence,
            (costState.settings || []) as Setting[],
            costState.current,
            costState.outletLinks || [],
            dayProductCodes
          );
        }
      }

      for (const { o, day } of prelim) {
        const catalog = byDay?.get(day) || costState.current;
        const margin = orderMargin(o, day, catalog, 'historical', [], byDay ? day : null);
        // Pair each order_item with its computed margin line by index
        o.order_items.forEach((rawItem, idx) => {
          const resolvedProductId = resolveSupplierProductId(rawItem);
          if (!resolvedProductId) return;
          const line = margin.lines[idx];
          const qty = Number(rawItem.quantity) || 0;
          if (!Number.isFinite(qty) || qty <= 0) return;

          let unitCost = line?.unitCost ?? null;
          if (unitCost == null || !Number.isFinite(unitCost) || unitCost <= 0) {
            const fallback = prodCostMap.get(resolvedProductId);
            if (fallback && fallback > 0) {
              unitCost = fallback;
            }
          }

          const hasCost = unitCost != null && Number.isFinite(unitCost) && unitCost > 0;
          const itemCmv = hasCost ? unitCost! * qty : 0;
          if (!hasCost) {
            missingCostSet.add(rawItem.product_name);
          }

          unitsAccumulated += qty;
          cmvAccumulatedArs += itemCmv;

          if (day === cutoffDate) {
            unitsYesterday += qty;
            cmvYesterdayArs += itemCmv;
            const key = resolvedProductId || rawItem.product_name;
            const existing = yesterdayMap.get(key) || {
              productId: resolvedProductId,
              name: rawItem.product_name,
              quantity: 0,
              cmv: 0,
              missingCost: false,
            };
            existing.quantity += qty;
            existing.cmv += itemCmv;
            if (!hasCost) existing.missingCost = true;
            yesterdayMap.set(key, existing);
          }
        });
      }
    }
  }

  cmvAccumulatedArs = Math.round(cmvAccumulatedArs * 100) / 100;
  cmvYesterdayArs = Math.round(cmvYesterdayArs * 100) / 100;
  const rawEnabledArs = Math.round((cmvAccumulatedArs - paidSinceStartArs) * 100) / 100;
  const enabledToPayArs = Math.max(
    0,
    Math.min(Math.max(0, ccPendingArs), rawEnabledArs)
  );
  const shouldSend = cmvYesterdayArs > 0 || unitsYesterday > 0 || enabledToPayArs > 0;

  const yesterdayItems = [...yesterdayMap.values()].sort(
    (a, b) => b.cmv - a.cmv || a.name.localeCompare(b.name, 'es-AR')
  );

  const base: Omit<SupplierCmvSummary, 'html'> = {
    supplierId: rule.supplierId,
    supplierName,
    startDate: rule.startDate,
    asOfDate,
    cutoffDate,
    ccPendingArs,
    ccConfigured,
    cmvAccumulatedArs,
    unitsAccumulated,
    cmvYesterdayArs,
    unitsYesterday,
    paidSinceStartArs,
    enabledToPayArs,
    rawEnabledArs,
    missingCostItems: [...missingCostSet],
    yesterdayItems,
    shouldSend,
  };

  return {
    ...base,
    html: buildSupplierCmvTelegramHtml(base),
  };
}
