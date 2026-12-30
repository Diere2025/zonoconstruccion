export const runtime = 'edge';
export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { fetchSpreadsheetCsv, fetchSpreadsheetValues } from '@/lib/googleSheets';
import { logisticsCancellationReasons, logisticsCancellationReason } from '@/lib/cancelledOrderSheet';
import { IMPORT_ORDER_START, isLogisticsOrderCode, mapWithConcurrency, splitOrderCodes } from '@/lib/orderSync';
import { loadLogisticsBatchItems } from '@/lib/logisticsBatchItems';
import { createRunReadCache } from '@/lib/runReadCache';
import { LOGISTICS_REVIEW_SETTING, logisticsReviewPolicy, shouldReviewLogisticsOrder, type LogisticsReview } from '@/lib/logisticsReview';

const logisticsSourceCache = createRunReadCache<[string, string[][], any[], any[], LogisticsReview]>();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.dummy';

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);
const LOGISTICS_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1TYeIyGbDleed1bTJyhuaxcM97KMbNbL--1OswOppROg/gviz/tq?tqx=out:csv&gid=1438488516';
const LOGISTICS_SPREADSHEET_ID = '1TYeIyGbDleed1bTJyhuaxcM97KMbNbL--1OswOppROg';
const LOGISTICS_CANCELLED_CODES_RANGE = "'Cancelados'!B2:D";

async function readFullReviewState() {
  const { data, error } = await supabaseAdmin.from('site_settings').select('value').eq('id', LOGISTICS_REVIEW_SETTING).maybeSingle();
  if (error) throw error;
  if (!data?.value) return { completedAt: null as string | null, runId: '', nextCursor: 0 };
  const state = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
  return { completedAt: state.completedAt || null, runId: state.runId || '', nextCursor: state.nextCursor || 0 };
}


function parseCSV(text: string): string[][] {
  const results: string[][] = [];
  let currentField = '';
  let currentRow: string[] = [];
  let inQuotes = false;
  
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    const nextChar = text[i + 1];
    
    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentField += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if ((char === '\r' || char === '\n') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++;
      }
      currentRow.push(currentField.trim());
      results.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += char;
    }
  }
  
  if (currentField || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    results.push(currentRow);
  }
  
  return results;
}

function parseSpanishNumber(val: string): number {
  if (!val) return 0;
  let clean = val.replace(/\./g, '').replace(',', '.');
  return parseFloat(clean) || 0;
}

function parseDate(dateStr: string): Date | null {
  if (!dateStr) return null;
  const parts = dateStr.split('/');
  if (parts.length === 3) {
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const year = parseInt(parts[2], 10);
    return new Date(year, month, day);
  }
  const parsed = new Date(dateStr);
  return isNaN(parsed.getTime()) ? null : parsed;
}

function sheetDeliveryDate(dateStr: string): string | null {
  const match = dateStr.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return null;
  return parsed.toISOString().slice(0, 10);
}

function isDeliveredSheetStatus(status: string): boolean {
  const normalized = status.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();
  return /\bentregado\b/.test(normalized) &&
    !/\b(?:no entregado|postergado|anulado|cancelado)\b/.test(normalized);
}

const cleanProductName = (name: string): string => {
  if (!name) return "";
  let clean = name.toString().toLowerCase().trim();
  clean = clean.replace(/^\[interno\]\s*(-\s*)?/, "");
  clean = clean.replace(/\s*-\s*aquafort/g, "");
  clean = clean.replace(/\s*-\s*biofort/g, "");
  clean = clean.replace(/\s*-\s*rotoplas/g, "");
  clean = clean.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  clean = clean.replace(/[^a-z0-9]/g, "");
  return clean;
};

const normalizeText = (text: string): string => {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
};

const summarizeItems = (items: any[]) => {
  const summarized: any[] = [];
  for (const item of items) {
    const cleanName = cleanProductName(item.product_name);
    const match = summarized.find(s => 
      cleanProductName(s.product_name) === cleanName && 
      Math.abs(s.unit_price - item.unit_price) < 1.0
    );
    if (match) {
      match.quantity += item.quantity;
    } else {
      summarized.push({ ...item });
    }
  }
  return summarized;
};

export async function GET(request: Request) {
  if (new URL(request.url).searchParams.get('review-policy') === '1') {
    try {
      const state = await readFullReviewState();
      return NextResponse.json({ ...logisticsReviewPolicy({}, state.completedAt), completedAt: state.completedAt });
    } catch (error: any) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
  }
  if (new URL(request.url).searchParams.get('capabilities') === '1') {
    return NextResponse.json({ dryRun: true, perRunSourceReuse: true });
  }
  try {
    // 1 & 2. Fetch Logistics CSV from Google Sheets AND operational DB orders in parallel
    const fetchDbOrders = async () => {
      const list: any[] = [];
      let page = 0;
      const pageSize = 1000;
      let hasMore = true;

      while (hasMore) {
        const { data, error } = await supabaseAdmin
          .from('orders')
          .select('id, legacy_code, status, total_amount, payment_method_id, payment_methods(name), customer_name')
          .gte('order_date', IMPORT_ORDER_START)
          .not('legacy_code', 'is', null)
          .is('totals->importacion_historica', null)
          .order('id', { ascending: true })
          .range(page * pageSize, (page + 1) * pageSize - 1);

        if (error) throw error;
        if (data && data.length > 0) {
          list.push(...data);
        }
        if (!data || data.length < pageSize) {
          hasMore = false;
        } else {
          page++;
        }
      }
      return list;
    };

    const [csvText, dbOrdersList, postponementsRes] = await Promise.all([
      fetchSpreadsheetCsv(LOGISTICS_SHEET_URL),
      fetchDbOrders(),
      supabaseAdmin
        .from('delivery_postponements')
        .select('id, delivery_id, original_date, new_date, reason_type, motive, created_at, created_by_name, deliveries(order_id, orders(legacy_code, customer_name))'),
    ]);
    const dbPostponements = postponementsRes.data;
    const rows = parseCSV(csvText);

    const dbOrdersMap = new Map<string, any>();
    const dbOrderById = new Map<string, any>();
    dbOrdersList.forEach(o => {
      const codes = o.legacy_code.split(/[\/,]/).map((c: string) => c.trim().toUpperCase());
      const orderObj = {
        id: o.id,
        legacy_code: o.legacy_code,
        status: o.status,
        total_amount: o.total_amount,
        payment_method_name: o.payment_methods ? (o.payment_methods as any).name : 'Sin especificar',
        customer_name: o.customer_name,
        hasRealDeliveryDate: Array.isArray(o.deliveries) && o.deliveries.length > 0 && o.deliveries.every((delivery: any) => !!delivery.real_delivery_date),
        items: [] as any[]
      };
      dbOrderById.set(o.id, orderObj);
      codes.forEach((c: string) => {
        dbOrdersMap.set(c, orderObj);
      });
    });

    // Fetch order_items ONLY for the orders referenced in the sheet
    const sheetOrderIds = new Set<string>();
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (row.length < 30) continue;
      const code = (row[0] || "").trim().toUpperCase();
      if (!code) continue;
      const matched = dbOrdersMap.get(code);
      if (matched) sheetOrderIds.add(matched.id);
    }

    const neededOrderIds = Array.from(sheetOrderIds);
    const itemBatchSize = 200;
    const itemBatches: string[][] = [];
    for (let i = 0; i < neededOrderIds.length; i += itemBatchSize) {
      itemBatches.push(neededOrderIds.slice(i, i + itemBatchSize));
    }
    const itemResults = await mapWithConcurrency(itemBatches, 6, async (batch) => {
      const { data, error } = await supabaseAdmin
        .from('order_items')
        .select('order_id, product_name, quantity, unit_price')
        .in('order_id', batch);
      if (error) throw error;
      return data || [];
    });
    for (const batchItems of itemResults) {
      for (const item of batchItems) {
        const mapped = dbOrderById.get(item.order_id);
        if (mapped) {
          mapped.items.push(item);
        }
      }
    }

    // 3. Process CSV Rows
    const orderAttempts = new Map<string, any>();
    let checkedCount = 0;
    let statusMismatchesCount = 0;
    let totalMismatchesCount = 0;
    let itemMismatchesCount = 0;
    let paymentMismatchesCount = 0;

    const discrepancies: any[] = [];

    // Header index mappings
    // 0: Pedido, 1: Fecha (Attempt Date), 2: Pedido Fecha (Initial Date)
    // 4: Cliente Nombre, 15: Estado Pedido, 20: Pago Tipo de, 28: Total a Abonar (or 27: Recargo Total sin)
    // 29+: Products slots
    // 91: Motivo Postergación / Cancelación
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (row.length < 30) continue;

      const code = (row[0] || "").trim().toUpperCase();
      const attemptDateStr = (row[1] || "").trim();
      const initialDateStr = (row[2] || "").trim();
      const limitDateStr = (row[3] || "").trim();
      const client = (row[4] || "").trim();
      const status = (row[15] || "").trim();
      const motive = (row[91] || "").trim();

      if (!isLogisticsOrderCode(code)) {
        continue;
      }

      // Group attempts per order code for postponements analysis
      if (!orderAttempts.has(code)) {
        orderAttempts.set(code, {
          code,
          client,
          initialDateStr,
          limitDateStr,
          attempts: []
        });
      }
      orderAttempts.get(code).attempts.push({
        dateStr: attemptDateStr,
        status,
        motive
      });

      // Audit discrepancies only for rows with "Entregado" status
      const isDelivered = isDeliveredSheetStatus(status);
      if (isDelivered) {
        checkedCount++;
      }
    }

    // Merge database postponements into orderAttempts map
    if (dbPostponements && dbPostponements.length > 0) {
      dbPostponements.forEach((dp: any) => {
        const order = dp.deliveries?.orders;
        if (!order) return;
        const codes = (order.legacy_code || "").split(/[\/,]/).map((c: string) => c.trim().toUpperCase());
        const code = codes[0];
        if (!code) return;

        if (!orderAttempts.has(code)) {
          orderAttempts.set(code, {
            code,
            client: order.customer_name || dp.created_by_name || "Cliente",
            initialDateStr: dp.original_date ? new Date(dp.original_date + 'T12:00:00').toLocaleDateString('es-AR') : "",
            limitDateStr: dp.new_date ? new Date(dp.new_date + 'T12:00:00').toLocaleDateString('es-AR') : "",
            attempts: []
          });
        }

        const formattedDate = dp.created_at ? new Date(dp.created_at).toLocaleDateString('es-AR') : "";
        const isDuplicate = orderAttempts.get(code).attempts.some((a: any) => 
          a.dateStr === formattedDate && 
          (a.status || "").toLowerCase().includes("postergado")
        );

        if (!isDuplicate) {
          orderAttempts.get(code).attempts.push({
            dateStr: formattedDate,
            status: `Postergado (${dp.reason_type === 'cliente' ? 'Cliente' : 'Logística'})`,
            motive: dp.motive || "Reprogramación en sistema"
          });
        }
      });
    }

    const aggregatedSheetOrders = new Map<string, {
      code: string;
      customer_name: string;
      sheetTotal: number;
      sheetPayment: string;
      sheetPayments: Set<string>;
      sheetItems: any[];
    }>();

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (row.length < 30) continue;

      const code = (row[0] || "").trim().toUpperCase();
      const status = (row[15] || "").trim();

      if (!isLogisticsOrderCode(code)) {
        continue;
      }

      const isDelivered = isDeliveredSheetStatus(status);
      if (!isDelivered) continue;

      const rowTotal = parseSpanishNumber(row[27]) + parseSpanishNumber(row[24]);
      const rowPayment = (row[20] || "").trim();

      const rowItems: any[] = [];
      for (let pIdx = 29; pIdx <= 73; pIdx += 4) {
        const prodName = (row[pIdx] || "").trim();
        const qtyRaw = (row[pIdx + 1] || "").trim();
        const priceRaw = (row[pIdx + 2] || "").trim();
        
        if (prodName && prodName !== "0" && prodName.toLowerCase() !== "descuento") {
          const qty = parseInt(qtyRaw, 10) || 0;
          const price = parseSpanishNumber(priceRaw);
          if (qty > 0) {
            rowItems.push({
              product_name: prodName,
              quantity: qty,
              unit_price: price
            });
          }
        }
      }

      const dbOrder = dbOrdersMap.get(code);
      const key = dbOrder ? dbOrder.legacy_code.trim().toUpperCase() : code;

      if (aggregatedSheetOrders.has(key)) {
        const existing = aggregatedSheetOrders.get(key)!;
        existing.sheetTotal += rowTotal;
        if (rowPayment) {
          existing.sheetPayments.add(rowPayment);
          if (!existing.sheetPayment) {
            existing.sheetPayment = rowPayment;
          }
        }
        rowItems.forEach(ri => existing.sheetItems.push(ri));
      } else {
        const pSet = new Set<string>();
        if (rowPayment) pSet.add(rowPayment);
        aggregatedSheetOrders.set(key, {
          code: dbOrder ? dbOrder.legacy_code : code,
          customer_name: (row[4] || "").trim(),
          sheetTotal: rowTotal,
          sheetPayment: rowPayment,
          sheetPayments: pSet,
          sheetItems: rowItems
        });
      }
    }

    for (const sheetOrder of aggregatedSheetOrders.values()) {
      sheetOrder.sheetItems = summarizeItems(sheetOrder.sheetItems);
    }

    for (const sheetOrder of aggregatedSheetOrders.values()) {
      const code = sheetOrder.code;
      const firstCode = code.split(/[\/,]/)[0].trim().toUpperCase();

      if (dbOrdersMap.has(firstCode)) {
        const dbOrder = dbOrdersMap.get(firstCode);
        const errors: string[] = [];

        // Audit A: Status mismatch
        if (dbOrder.status !== 'Entregado') {
          errors.push(`Estado desincronizado: Planilla figura "Entregado" pero base de datos figura "${dbOrder.status}".`);
          statusMismatchesCount++;
        }

        // Audit B: Total amount mismatch
        const sheetTotal = sheetOrder.sheetTotal;
        const dbTotal = parseFloat(dbOrder.total_amount || 0);
        if (Math.abs(sheetTotal - dbTotal) > 1.0) {
          errors.push(`Diferencia de monto: Planilla indica $${sheetTotal.toLocaleString()} (Total/Recargo sin flete) pero base de datos indica $${dbTotal.toLocaleString()}.`);
          totalMismatchesCount++;
        }

        // Audit C: Payment method mismatch
        const sheetPayments = sheetOrder.sheetPayments;
        const dbPayment = dbOrder.payment_method_name;
        
        let payMatches = false;
        sheetPayments.forEach((sp: string) => {
          if (sp.toLowerCase() === dbPayment.toLowerCase()) {
            payMatches = true;
          }
        });

        if (!payMatches && sheetPayments.size > 0 && dbPayment !== "Sin especificar") {
          const sheetPaymentsStr = Array.from(sheetPayments).join(" o ");
          errors.push(`Método de pago modificado: Planilla indica "${sheetPaymentsStr}" pero base de datos indica "${dbPayment}".`);
          paymentMismatchesCount++;
        }

        // Audit D: Products/Quantities comparison
        let itemDiscrepancy = false;
        
        const sheetGroup = new Map<string, any[]>();
        sheetOrder.sheetItems.forEach((sItem: any) => {
          const cleanName = cleanProductName(sItem.product_name);
          if (!sheetGroup.has(cleanName)) sheetGroup.set(cleanName, []);
          sheetGroup.get(cleanName)!.push(sItem);
        });

        const dbGroup = new Map<string, any[]>();
        dbOrder.items.forEach((dbItem: any) => {
          const cleanName = cleanProductName(dbItem.product_name);
          if (!dbGroup.has(cleanName)) dbGroup.set(cleanName, []);
          dbGroup.get(cleanName)!.push(dbItem);
        });

        const allCleanNames = new Set<string>([...sheetGroup.keys(), ...dbGroup.keys()]);

        allCleanNames.forEach((cleanName: string) => {
          const sheetSubList = sheetGroup.get(cleanName) || [];
          const dbSubList = dbGroup.get(cleanName) || [];

          sheetSubList.sort((a, b) => a.unit_price - b.unit_price);
          dbSubList.sort((a, b) => a.unit_price - b.unit_price);

          const maxLen = Math.max(sheetSubList.length, dbSubList.length);
          for (let k = 0; k < maxLen; k++) {
            const sItem = sheetSubList[k];
            const dbItem = dbSubList[k];

            if (sItem && dbItem) {
              if (dbItem.quantity !== sItem.quantity) {
                itemDiscrepancy = true;
                errors.push(`Diferencia de cantidad: "${sItem.product_name}" (Planilla: x${sItem.quantity} | DB: x${dbItem.quantity}).`);
              }
              if (Math.abs(dbItem.unit_price - sItem.unit_price) > 5.0) {
                itemDiscrepancy = true;
                errors.push(`Diferencia de precio unitario: "${sItem.product_name}" (Planilla: $${sItem.unit_price.toLocaleString()} | DB: $${dbItem.unit_price.toLocaleString()}).`);
              }
            } else if (sItem) {
              itemDiscrepancy = true;
              errors.push(`Producto entregado ausente en DB: "${sItem.product_name}" (x${sItem.quantity}).`);
            } else if (dbItem) {
              if (dbItem.product_name.toLowerCase() !== 'descuento') {
                itemDiscrepancy = true;
                errors.push(`Producto de DB ausente en planilla: "${dbItem.product_name}" (x${dbItem.quantity}) no figura como entregado.`);
              }
            }
          }
        });

        if (itemDiscrepancy) {
          itemMismatchesCount++;
        }

        if (errors.length > 0) {
          discrepancies.push({
            code,
            client: dbOrder.customer_name,
            errors
          });
        }
      }
    }

    // 4. Group multiple postponements and delays stats
    const postponed: any[] = [];
    const delayStats: any[] = [];

    for (const [code, info] of orderAttempts.entries()) {
      info.attempts.sort((a: any, b: any) => {
        const dA = parseDate(a.dateStr) || new Date(0);
        const dB = parseDate(b.dateStr) || new Date(0);
        return dA.getTime() - dB.getTime();
      });

      const postponements = info.attempts.filter((a: any) => a.status.toLowerCase().includes("postergado"));
      
      if (postponements.length >= 2) {
        const dbOrder = dbOrdersMap.get(code);
        postponed.push({
          code,
          client: info.client,
          count: postponements.length,
          attempts: info.attempts,
          dbStatus: dbOrder ? dbOrder.status : 'No en DB'
        });
      }

      const deliveredAttempt = info.attempts.find((a: any) => isDeliveredSheetStatus(a.status));
      if (deliveredAttempt) {
        const initDate = parseDate(info.initialDateStr);
        const delDate = parseDate(deliveredAttempt.dateStr);
        const limitDate = parseDate(info.limitDateStr);
        if (initDate && delDate) {
          const comparisonDate = limitDate || initDate;
          const diffTime = delDate.getTime() - comparisonDate.getTime();
          const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
          const isOnTime = limitDate ? (delDate.getTime() <= limitDate.getTime()) : (diffDays <= 0);
          
          delayStats.push({
            delayDays: Math.max(0, diffDays),
            isOnTime
          });
        }
      }
    }

    postponed.sort((a, b) => b.count - a.count);

    let avgDelay = 0;
    let maxDelay = 0;
    let pctOnTime = 0;

    if (delayStats.length > 0) {
      avgDelay = delayStats.reduce((sum, d) => sum + d.delayDays, 0) / delayStats.length;
      maxDelay = Math.max(...delayStats.map(d => d.delayDays));
      const onTimeCount = delayStats.filter(d => d.isOnTime).length;
      pctOnTime = (onTimeCount / delayStats.length) * 100;
    }

    return NextResponse.json({
      stats: {
        checkedCount,
        itemMismatches: itemMismatchesCount,
        paymentMismatches: paymentMismatchesCount,
        totalMismatches: totalMismatchesCount,
        statusMismatches: statusMismatchesCount,
        avgDelay: parseFloat(avgDelay.toFixed(1)),
        maxDelay,
        pctOnTime: parseFloat(pctOnTime.toFixed(1))
      },
      postponed,
      discrepancies
    });

  } catch (err: any) {
    console.error("Error in audit-deliveries API:", err);
    return NextResponse.json({ error: err.message || 'Error interno del servidor.' }, { status: 500 });
  }
}

function monthlyDateWindows(startIsoDate: string, now = new Date()): Array<{ start: string; end: string | null }> {
  const match = startIsoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return [{ start: startIsoDate, end: null }];
  let year = Number(match[1]);
  let month = Number(match[2]);
  const endYear = now.getUTCFullYear();
  const endMonth = now.getUTCMonth() + 1;
  const windows: Array<{ start: string; end: string | null }> = [];
  let currentStart = startIsoDate;

  while (year < endYear || (year === endYear && month < endMonth)) {
    const nextYear = month === 12 ? year + 1 : year;
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextStart = `${nextYear}-${String(nextMonth).padStart(2, '0')}-01`;
    windows.push({ start: currentStart, end: nextStart });
    currentStart = nextStart;
    year = nextYear;
    month = nextMonth;
  }
  windows.push({ start: currentStart, end: null });
  return windows;
}

function formatArDate(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate;
}

function formatArMoney(amount: unknown): string {
  if (amount == null || Number.isNaN(Number(amount))) return 'sin valor';
  return '$' + Number(amount).toLocaleString('es-AR', { maximumFractionDigits: 2 });
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  try {
    const options = await request.json().catch(() => ({}));
    const cursor = Math.max(0, Number.parseInt(String(options.cursor ?? 0), 10) || 0);
    // Workers Paid allows a larger batch. The cap remains bounded so a very
    // large sheet is resumable and does not turn into one unobservable job.
    const requestedBatchSize = Number.parseInt(String(options.batchSize ?? 250), 10) || 250;
    const batchSize = Math.min(500, Math.max(1, requestedBatchSize));
    const stockResult: { status: 'skipped' | 'completed' | 'failed'; error?: string } = { status: 'skipped' };
    console.log("POST: Starting logistics delivered sync...");
    const fetchOrdersAll = async () => {
      // Partition reads into monthly windows ordered by the indexed date column
      // so Postgres never scans historical rows with deep OFFSET + ORDER BY id.
      const fetchOrders = async () => {
        const windows = monthlyDateWindows(IMPORT_ORDER_START);
        const chunks = await mapWithConcurrency(windows, 4, async ({ start, end }) => {
          const rows: any[] = [];
          const pageSize = 1000;
          for (let page = 0; ; page++) {
            let query = supabaseAdmin
              .from('orders')
              .select('id, legacy_code, status, total_amount, payment_method_id, customer_name, employee_withdrawal')
              .gte('order_date', start)
              .not('legacy_code', 'is', null)
              .order('order_date', { ascending: true })
              .order('id', { ascending: true })
              .range(page * pageSize, (page + 1) * pageSize - 1);
            if (end) query = query.lt('order_date', end);
            const { data, error } = await query;
            if (error) throw error;
            rows.push(...(data || []));
            if (!data || data.length < pageSize) return rows;
          }
        });
        return chunks.flat();
      };

      const fetchDeliveries = async () => {
        const windows = monthlyDateWindows('2025-12-01');
        const chunks = await mapWithConcurrency(windows, 4, async ({ start, end }) => {
          const rows: any[] = [];
          const pageSize = 1000;
          for (let page = 0; ; page++) {
            let query = supabaseAdmin
              .from('deliveries')
              .select('order_id, real_delivery_date')
              .gte('created_at', start)
              .order('created_at', { ascending: true })
              .order('id', { ascending: true })
              .range(page * pageSize, (page + 1) * pageSize - 1);
            if (end) query = query.lt('created_at', end);
            const { data, error } = await query;
            if (error) throw error;
            rows.push(...(data || []));
            if (!data || data.length < pageSize) return rows;
          }
        });
        return chunks.flat();
      };

      const [orders, deliveries] = await Promise.all([fetchOrders(), fetchDeliveries()]);
      const deliveriesByOrderId = new Map<string, { real_delivery_date: string | null }[]>();
      for (const delivery of deliveries) {
        if (!delivery?.order_id) continue;
        const list = deliveriesByOrderId.get(delivery.order_id);
        const entry = { real_delivery_date: delivery.real_delivery_date ?? null };
        if (list) list.push(entry);
        else deliveriesByOrderId.set(delivery.order_id, [entry]);
      }

      return orders.map(order => ({
        ...order,
        deliveries: deliveriesByOrderId.get(order.id) ?? order.deliveries ?? []
      }));
    };

    const fetchProductsAll = async () => {
      const result: any[] = [];
      const pageSize = 1000;
      for (let page = 0; ; page++) {
        const { data, error } = await supabaseAdmin
          .from('products')
          .select('id, name, sku, is_outlet_unit')
          .range(page * pageSize, (page + 1) * pageSize - 1);
        if (error) throw error;
        result.push(...(data || []));
        if (!data || data.length < pageSize) return result;
      }
    };

    // These sources are independent. Loading them concurrently removes several
    // full network round trips from every synchronization.
    const loadStartedAt = Date.now();
    const sourceRead = await logisticsSourceCache.read(options.syncRunId, () => Promise.all([
      fetchSpreadsheetCsv(LOGISTICS_SHEET_URL),
      fetchSpreadsheetValues(LOGISTICS_SPREADSHEET_ID, LOGISTICS_CANCELLED_CODES_RANGE),
      fetchOrdersAll(),
      fetchProductsAll(),
      readFullReviewState().then(state => logisticsReviewPolicy(options, state.completedAt))
    ]));
    const [csvText, cancelledCodeRows, dbOrdersList, products, review] = sourceRead.value;
    // New methods can be created by earlier batches; refresh this small lookup.
    const payMethodsRes = await supabaseAdmin.from('payment_methods').select('id, name');
    let loadMs = Date.now() - loadStartedAt;
    const rows = parseCSV(csvText);
    const cancellationReasons = logisticsCancellationReasons(cancelledCodeRows);
    const cancelledCodes = new Set(
      cancelledCodeRows
        .flatMap(row => splitOrderCodes(row[2]))
        .filter(isLogisticsOrderCode)
    );
    console.log(`POST: Loaded sheet (${rows.length} rows), ${cancelledCodes.size} cancelled codes and ${dbOrdersList.length} orders in ${loadMs}ms.`);

    
    if (payMethodsRes.error) throw payMethodsRes.error;

    const dbProducts = products || [];
    const payMethods: any[] = payMethodsRes.data || [];
    console.log(`POST: Loaded ${dbProducts.length} products and ${payMethods.length} payment methods.`);

    // Pre-calculate cleaned product names and SKUs for O(1) Map lookups (prevents CPU bottleneck)
    const cleanedProductsMap = new Map<string, string>();
    const outletProductIds = new Set<string>();
    dbProducts.forEach(p => {
      if (p.is_outlet_unit) {
        outletProductIds.add(p.id);
        return;
      }
      const cleanedName = cleanProductName(p.name);
      if (cleanedName) cleanedProductsMap.set(cleanedName, p.id);
      if (p.sku) {
        const cleanedSku = cleanProductName(p.sku);
        if (cleanedSku) cleanedProductsMap.set(cleanedSku, p.id);
      }
    });

    const dbOrdersMap = new Map<string, any>();
    const protectedWithdrawalCodes = new Set(dbOrdersList.filter(o => o.employee_withdrawal).flatMap(o => splitOrderCodes(o.legacy_code)));
    const dbOrdersById = new Map<string, any>();
    dbOrdersList.forEach(o => {
      const deliveries = Array.isArray(o.deliveries) ? o.deliveries : o.deliveries ? [o.deliveries] : [];
      const codes = o.legacy_code.split(/[\/,]/).map((c: string) => c.trim().toUpperCase());
      const orderObj = {
        id: o.id,
        legacy_code: o.legacy_code,
        status: o.status,
        total_amount: o.total_amount,
        payment_method_id: o.payment_method_id,
        customer_name: o.customer_name,
        hasRealDeliveryDate: deliveries.length > 0 && deliveries.every((delivery: any) => !!delivery.real_delivery_date),
        items: []
      };
      codes.forEach((c: string) => {
        dbOrdersMap.set(c, orderObj);
      });
      dbOrdersById.set(o.id, orderObj);
    });

    // Synchronous read-only payment method lookup (prevents API calls inside loop)
    const getPaymentMethodId = (sheetPaymentName: string) => {
      if (!sheetPaymentName) return null;
      const clean = sheetPaymentName.trim().toLowerCase();
      const match = payMethods.find(pm => pm.name.toLowerCase() === clean);
      return match ? match.id : null;
    };

    // Lazy async payment method creation (only called when order actually needs update)
    const getOrCreatePaymentMethodId = async (sheetPaymentName: string) => {
      if (!sheetPaymentName) return null;
      const clean = sheetPaymentName.trim();
      let match = payMethods.find(pm => pm.name.toLowerCase() === clean.toLowerCase());
      if (match) return match.id;

      console.log(`POST: Creating new payment method "${clean}" in database...`);
      const { data: newPM, error: insertErr } = await supabaseAdmin
        .from('payment_methods')
        .insert({ name: clean })
        .select('id, name')
        .single();

      if (insertErr) {
        console.error("Error creating payment method:", insertErr);
        return null;
      }

      if (newPM) {
        payMethods.push(newPM);
        return newPM.id;
      }
      return null;
    };

    const getProductId = (sheetProductName: string) => {
      const clean = cleanProductName(sheetProductName);
      return cleanedProductsMap.get(clean) || null;
    };

    // Pre-aggregate spreadsheet rows by order code to handle duplicates (e.g. JS22737)
    const aggregatedSheetOrders = new Map<string, {
      code: string;
      status: string;
      realDeliveryDate: string | null;
      ambiguousDeliveryDate: boolean;
      preserveCommercialData: boolean;
      sheetTotal: number;
      sheetPayment: string;
      sheetPayments: Set<string>;
      sheetItems: any[];
    }>();

    let checkedLogiRows = 0;
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (row.length < 30) continue;

      const code = (row[0] || "").trim().toUpperCase();
      const status = (row[15] || "").trim();

      if (!isLogisticsOrderCode(code)) {
        continue;
      }

      const normSt = status.toLowerCase();
      const isDelivering = normSt.includes("entregando");
      const isDelivered = isDeliveredSheetStatus(status);
      if (!isDelivered && !isDelivering) continue;

      const realDeliveryDate = isDelivered ? sheetDeliveryDate(row[1] || '') : null;

      const dbOrder = dbOrdersMap.get(code);
      if (!dbOrder) continue;
      checkedLogiRows++;

      const rowTotal = parseSpanishNumber(row[27]) + parseSpanishNumber(row[24]);
      const rowPayment = (row[20] || "").trim();

      // Parse items for this row
      const rowItems: any[] = [];
      for (let pIdx = 29; pIdx <= 73; pIdx += 4) {
        const prodName = (row[pIdx] || "").trim();
        const qtyRaw = (row[pIdx + 1] || "").trim();
        const priceRaw = (row[pIdx + 2] || "").trim();
        
        if (prodName && prodName !== "0" && prodName.toLowerCase() !== "descuento") {
          const qty = parseInt(qtyRaw, 10) || 0;
          const price = parseSpanishNumber(priceRaw);
          const productId = getProductId(prodName);
          if (qty > 0) {
            rowItems.push({
              product_id: productId,
              product_name: prodName,
              quantity: qty,
              unit_price: price,
              discount_percentage: 0,
              historical_unit_cost: 0
            });
          }
        }
      }

      const key = dbOrder.legacy_code.trim().toUpperCase();

      if (aggregatedSheetOrders.has(key)) {
        const existing = aggregatedSheetOrders.get(key)!;
        if (isDelivered) {
          existing.status = status;
          if (realDeliveryDate && !existing.ambiguousDeliveryDate) {
            if (existing.realDeliveryDate && existing.realDeliveryDate !== realDeliveryDate) {
              // Un código repetido con fechas distintas no identifica una entrega única.
              existing.realDeliveryDate = null;
              existing.ambiguousDeliveryDate = true;
            } else {
              existing.realDeliveryDate = realDeliveryDate;
            }
          }
        }
        existing.sheetTotal += rowTotal;
        if (rowPayment) {
          existing.sheetPayments.add(rowPayment);
          if (!existing.sheetPayment) {
            existing.sheetPayment = rowPayment;
          }
        }
        rowItems.forEach(ri => existing.sheetItems.push(ri));
      } else {
        const pSet = new Set<string>();
        if (rowPayment) pSet.add(rowPayment);
        aggregatedSheetOrders.set(key, {
          code: dbOrder ? dbOrder.legacy_code : code,
          status,
          realDeliveryDate,
          ambiguousDeliveryDate: false,
          preserveCommercialData: false,
          sheetTotal: rowTotal,
          sheetPayment: rowPayment,
          sheetPayments: pSet,
          sheetItems: rowItems
        });
      }
    }

    // Los anulados dejan las hojas activas y pasan a "Cancelados". La columna
    // D aporta únicamente el estado: importes, pago y artículos se preservan.
    for (const cancelledCode of cancelledCodes) {
      const dbOrder = dbOrdersMap.get(cancelledCode);
      if (!dbOrder) continue;
      const key = dbOrder.legacy_code.trim().toUpperCase();
      if (dbOrder.status === 'Cancelado') {
        // Evita que una copia rezagada en una hoja activa revierta el estado.
        aggregatedSheetOrders.delete(key);
        continue;
      }
      aggregatedSheetOrders.set(key, {
        code: dbOrder.legacy_code,
        status: 'Cancelado',
        realDeliveryDate: null,
        ambiguousDeliveryDate: false,
        preserveCommercialData: true,
        sheetTotal: parseFloat(dbOrder.total_amount || 0),
        sheetPayment: '',
        sheetPayments: new Set<string>(),
        sheetItems: []
      });
    }

    for (const sheetOrder of aggregatedSheetOrders.values()) {
      sheetOrder.sheetItems = summarizeItems(sheetOrder.sheetItems);
    }

    let syncedOrdersCount = 0;
    let skippedOrdersCount = 0;

    const aggregatedOrders = Array.from(aggregatedSheetOrders.values());
    const allSheetOrders = aggregatedOrders.filter(order => {
      const firstCode = splitOrderCodes(order.code)[0];
      return shouldReviewLogisticsOrder(order, dbOrdersMap.get(firstCode), review);
    });
    const selectedCodes: string[] = Array.isArray(options.reviewOrderCodes)
      ? options.reviewOrderCodes.filter((code: unknown): code is string => typeof code === 'string')
      : allSheetOrders.map(order => order.code);
    const selectedOrders = new Map(aggregatedOrders.map(order => [order.code, order]));
    const excludedHistoricalOrdersCount = Math.max(0, aggregatedOrders.length - selectedCodes.length);
    // Keep the original identities across workers: repairing an old delivery must not shift later cursors.
    const batchOrders = selectedCodes.slice(cursor, cursor + batchSize).flatMap(code => {
      const order = selectedOrders.get(code);
      return order && !splitOrderCodes(order.code).some(code => protectedWithdrawalCodes.has(code)) ? [order] : [];
    });
    const nextCursor = Math.min(cursor + batchSize, selectedCodes.length);
    const done = nextCursor >= selectedCodes.length;
    const reviewOrderCodes = cursor === 0 ? selectedCodes : undefined;

    // Grouping and cursor selection need order identities, but item comparisons
    // need only this batch. Cancelled orders preserve their commercial data.
    const itemLoadStartedAt = Date.now();
    const batchOrderIds = batchOrders.flatMap(sheetOrder => {
      if (sheetOrder.preserveCommercialData) return [];
      const firstCode = sheetOrder.code.split(/[\/,]/)[0].trim().toUpperCase();
      const dbOrder = dbOrdersMap.get(firstCode);
      return dbOrder ? [dbOrder.id as string] : [];
    });
    // Identity/source reads are reusable; compare this batch against current ERP data.
    const currentOrderIds = batchOrders.flatMap(sheetOrder => {
      const order = dbOrdersMap.get(sheetOrder.code.split(/[\/,]/)[0].trim().toUpperCase());
      return order ? [order.id as string] : [];
    });
    if (currentOrderIds.length) {
      const { data: currentOrders, error: currentOrdersError } = await supabaseAdmin.from('orders')
        .select('id, legacy_code, status, total_amount, payment_method_id, customer_name').in('id', currentOrderIds);
      if (currentOrdersError) throw currentOrdersError;
      for (const order of currentOrders || []) Object.assign(dbOrdersById.get(order.id) || {}, order);
    }
    const dbItemsList = await loadLogisticsBatchItems(supabaseAdmin, batchOrderIds);
    dbItemsList.forEach(item => dbOrdersById.get(item.order_id)?.items.push(item));
    loadMs += Date.now() - itemLoadStartedAt;

    const planStartedAt = Date.now();
    const plannedUpdates: Array<{
      code: string;
      dbOrder: any;
      targetStatus: string;
      sheetTotal: number;
      sheetPayment: string;
      sheetPaymentId: string | null;
      itemsDiffer: boolean;
      sheetItems: any[];
      preserveCommercialData: boolean;
      finalPaymentId?: string | null;
    }> = [];

    console.log(`POST: Planning logistics batch ${cursor}-${nextCursor} of ${allSheetOrders.length}...`);
    for (const sheetOrder of batchOrders) {
      const code = sheetOrder.code;
      const firstCode = code.split(/[\/,]/)[0].trim().toUpperCase();

      if (dbOrdersMap.has(firstCode)) {
        const dbOrder = dbOrdersMap.get(firstCode);

        const sheetTotal = sheetOrder.sheetTotal;
        const sheetPayment = sheetOrder.sheetPayment;
        const sheetPaymentId = getPaymentMethodId(sheetPayment);

        const sheetItems = sheetOrder.sheetItems;
        sheetItems.forEach(si => si.order_id = dbOrder.id);

        const targetStatus = sheetOrder.status === 'Cancelado'
          ? 'Cancelado'
          : sheetOrder.status.toLowerCase().includes('entregando') ? 'Entregando' : 'Entregado';

        // --- OPTIMIZATION: Check if there is ANY difference ---
        let needsUpdate = false;

        // A. Check status
        if (dbOrder.status !== targetStatus) {
          needsUpdate = true;
        }

        // B. Check total amount
        const dbTotal = parseFloat(dbOrder.total_amount || 0);
        if (!sheetOrder.preserveCommercialData && Math.abs(sheetTotal - dbTotal) > 1.0) {
          needsUpdate = true;
        }

        // C. Check payment method (only if spreadsheet has one specified)
        const sheetPaymentIds = new Set<string>();
        sheetOrder.sheetPayments.forEach((sp: string) => {
          const id = getPaymentMethodId(sp);
          if (id) sheetPaymentIds.add(id);
        });

        if (!sheetOrder.preserveCommercialData && sheetPaymentIds.size > 0) {
          if (!dbOrder.payment_method_id || !sheetPaymentIds.has(dbOrder.payment_method_id)) {
            needsUpdate = true;
          }
        }

        // D. Check items (using copy-and-delete index matching to handle duplicates)
        const hasOutletItems = (dbOrder.items || []).some((dbi: any) => {
          const prod = Array.isArray(dbi.products) ? dbi.products[0] : dbi.products;
          return Boolean(prod?.is_outlet_unit || (dbi.product_id && outletProductIds.has(dbi.product_id)));
        });
        let itemsDiffer = false;
        if (sheetOrder.preserveCommercialData || hasOutletItems) {
          itemsDiffer = false;
        } else if (sheetItems.length !== dbOrder.items.length) {
          itemsDiffer = true;
        } else {
          const dbItemsCopy = [...dbOrder.items];
          for (const sItem of sheetItems) {
            const sClean = cleanProductName(sItem.product_name);
            const dbMatchIdx = dbItemsCopy.findIndex((dbi: any) => 
              cleanProductName(dbi.product_name) === sClean && 
              dbi.quantity === sItem.quantity && 
              Math.abs(dbi.unit_price - sItem.unit_price) <= 5.0
            );
            if (dbMatchIdx === -1) {
              itemsDiffer = true;
              break;
            }
            dbItemsCopy.splice(dbMatchIdx, 1);
          }
        }
        if (itemsDiffer) {
          needsUpdate = true;
        }

        if (!needsUpdate) {
          skippedOrdersCount++;
          continue;
        }

        plannedUpdates.push({
          code,
          dbOrder,
          targetStatus,
          sheetTotal,
          sheetPayment,
          sheetPaymentId,
          itemsDiffer,
          sheetItems,
          preserveCommercialData: sheetOrder.preserveCommercialData
        });
      }
    }

    // Measure reads/comparison against production without writing any records.
    if (options.dryRun === true) {
      if (done) logisticsSourceCache.release(options.syncRunId);
      return NextResponse.json({ success: true, dryRun: true, done, cursor, nextCursor,
        review, reviewOrderCodes, excludedHistoricalOrdersCount, totalOrders: selectedCodes.length, plannedUpdatesCount: plannedUpdates.length, skippedOrdersCount,
        metrics: { loadMs, planMs: Date.now() - planStartedAt, applyMs: 0, totalMs: Date.now() - startedAt, reusedSources: sourceRead.reused }
      });
    }

    // Resolve the small number of genuinely new payment methods once, before
    // parallel order writes, to avoid duplicate inserts and race conditions.
    const missingPaymentMethods = new Set(
      plannedUpdates
        .filter(update => !update.preserveCommercialData && update.sheetPayment && !update.sheetPaymentId)
        .map(update => update.sheetPayment)
    );
    for (const paymentMethod of missingPaymentMethods) {
      await getOrCreatePaymentMethodId(paymentMethod);
    }
    for (const update of plannedUpdates) {
      update.finalPaymentId = getPaymentMethodId(update.sheetPayment) || update.dbOrder.payment_method_id;
    }

    const planMs = Date.now() - planStartedAt;
    const applyStartedAt = Date.now();

    const isDeadlockError = (err: any) =>
      err?.code === '40P01' || /deadlock detected|40P01/i.test(err?.message || String(err || ''));

    const retryOnDeadlock = async <T,>(fn: () => Promise<T>, maxAttempts = 4): Promise<T> => {
      let lastErr: any;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          return await fn();
        } catch (err: any) {
          lastErr = err;
          if (!isDeadlockError(err) || attempt === maxAttempts) throw err;
          const waitMs = 120 * attempt + Math.floor(Math.random() * 150);
          await new Promise(resolve => setTimeout(resolve, waitMs));
        }
      }
      throw lastErr;
    };

    // Five workers stay below Cloudflare's six simultaneous outgoing
    // connections while removing the serial network wait per order.
    await mapWithConcurrency(plannedUpdates, 5, async update => {
      const orderUpdate: Record<string, any> = {};
      if (update.dbOrder.status !== update.targetStatus) {
        orderUpdate.status = update.targetStatus;
      }
      if (!update.preserveCommercialData) {
        const dbTotal = parseFloat(update.dbOrder.total_amount || 0);
        if (Math.abs(update.sheetTotal - dbTotal) > 1.0) {
          orderUpdate.total_amount = update.sheetTotal;
        }
        if (update.finalPaymentId && update.finalPaymentId !== update.dbOrder.payment_method_id) {
          orderUpdate.payment_method_id = update.finalPaymentId;
        }
      }
      if (update.targetStatus === 'Cancelado') {
        orderUpdate.cancel_reason = logisticsCancellationReason(cancellationReasons, update.code);
      }

      if (Object.keys(orderUpdate).length > 0) {
        await retryOnDeadlock(async () => {
          const { error } = await supabaseAdmin
            .from('orders')
            .update(orderUpdate)
            .eq('id', update.dbOrder.id);
          if (error) throw error;
        });
      }

      if (update.targetStatus === 'Cancelado') {
        await retryOnDeadlock(async () => {
          const { error: deliveryError } = await supabaseAdmin
            .from('deliveries')
            .update({ status: 'fallido' })
            .eq('order_id', update.dbOrder.id);
          if (deliveryError) throw deliveryError;
        });
      }
    });

    const updatedOrdersMap = new Map<string, { code: string; changes: Set<string> }>();
    const addLogisticsChange = (code: string, change: string) => {
      const entry = updatedOrdersMap.get(code) || { code, changes: new Set<string>() };
      entry.changes.add(change);
      updatedOrdersMap.set(code, entry);
    };
    const payMethodNameById = new Map<string, string>(payMethods.map(pm => [pm.id, pm.name]));

    for (const update of plannedUpdates) {
      if (update.dbOrder.status !== update.targetStatus) {
        addLogisticsChange(update.code, `estado: ${update.dbOrder.status || 'sin valor'} → ${update.targetStatus}`);
      }
      if (!update.preserveCommercialData) {
        const dbTotal = parseFloat(update.dbOrder.total_amount || 0);
        if (Math.abs(update.sheetTotal - dbTotal) > 1.0) {
          addLogisticsChange(update.code, `importe total: ${formatArMoney(dbTotal)} → ${formatArMoney(update.sheetTotal)}`);
        }
        if (update.finalPaymentId && update.finalPaymentId !== update.dbOrder.payment_method_id) {
          const prevName = update.dbOrder.payment_method_id ? (payMethodNameById.get(update.dbOrder.payment_method_id) || 'otro') : 'sin valor';
          const nextName = payMethodNameById.get(update.finalPaymentId) || update.sheetPayment || 'actualizado';
          addLogisticsChange(update.code, `medio de pago: ${prevName} → ${nextName}`);
        }
      }
      if (update.itemsDiffer && update.sheetItems.length > 0) {
        addLogisticsChange(update.code, `artículos actualizados (${update.sheetItems.length})`);
      }
    }

    // La fecha real proviene de la columna B de "🔴 Entregados". Se sincroniza
    // también cuando estado, monto y artículos del pedido no cambiaron.
    const deliveredOrdersWithDates = batchOrders.flatMap(sheetOrder => {
      if (!sheetOrder.realDeliveryDate || sheetOrder.status === 'Cancelado') return [];
      const firstCode = sheetOrder.code.split(/[\/,]/)[0].trim().toUpperCase();
      const dbOrder = dbOrdersMap.get(firstCode);
      return dbOrder ? [{ orderId: dbOrder.id as string, code: sheetOrder.code, realDeliveryDate: sheetOrder.realDeliveryDate }] : [];
    });
    let syncedDeliveryDatesCount = 0;
    let conflictingDeliveryDatesCount = 0;
    if (deliveredOrdersWithDates.length > 0) {
      const { data: storedDeliveries, error: storedDeliveriesError } = await supabaseAdmin
        .from('deliveries')
        .select('order_id, real_delivery_date')
        .in('order_id', deliveredOrdersWithDates.map(delivery => delivery.orderId));
      if (storedDeliveriesError) throw storedDeliveriesError;
      const storedDateByOrderId = new Map((storedDeliveries || []).map(delivery => [delivery.order_id, delivery.real_delivery_date]));
      const datesToSync = deliveredOrdersWithDates.filter(delivery =>
        storedDateByOrderId.has(delivery.orderId) && !storedDateByOrderId.get(delivery.orderId)
      );
      conflictingDeliveryDatesCount = deliveredOrdersWithDates.filter(delivery => {
        const storedDate = storedDateByOrderId.get(delivery.orderId);
        return storedDate && storedDate !== delivery.realDeliveryDate;
      }).length;
      await mapWithConcurrency(datesToSync, 5, async delivery => {
        await retryOnDeadlock(async () => {
          const { error } = await supabaseAdmin.from('deliveries')
            .update({ status: 'entregado', real_delivery_date: delivery.realDeliveryDate })
            .eq('order_id', delivery.orderId)
            .is('real_delivery_date', null);
          if (error) throw error;
        });
        addLogisticsChange(delivery.code, `fecha de entrega real: ${formatArDate(delivery.realDeliveryDate)}`);
      });
      syncedDeliveryDatesCount = datesToSync.length;
    }

    // Keep each order's delete/insert pair isolated while processing several
    // orders concurrently. This preserves the former failure scope (one order)
    // instead of risking every replacement in one large destructive batch.
    const itemReplacements = plannedUpdates.filter(update => update.itemsDiffer && update.sheetItems.length > 0);
    await mapWithConcurrency(itemReplacements, 5, async update => {
      await retryOnDeadlock(async () => {
        const { error: deleteError } = await supabaseAdmin
          .from('order_items')
          .delete()
          .eq('order_id', update.dbOrder.id);
        if (deleteError) throw deleteError;
      });

      await retryOnDeadlock(async () => {
        const { error: insertError } = await supabaseAdmin
          .from('order_items')
          .insert(update.sheetItems);
        if (insertError) throw insertError;
      });
    });

    syncedOrdersCount = plannedUpdates.length;
    const applyMs = Date.now() - applyStartedAt;
    const totalMs = Date.now() - startedAt;
    console.log(`POST: Checked ${checkedLogiRows} logistics rows; synced ${syncedOrdersCount} orders and ${syncedDeliveryDatesCount} actual delivery dates; ${conflictingDeliveryDatesCount} date conflicts in ${totalMs}ms.`);

    console.log(`POST: Batch completed successfully. Synced ${syncedOrdersCount} orders.`);
    let fullReviewRecorded = false;
    if (review.mode === 'full' && typeof options.syncRunId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(options.syncRunId)) {
      const state = await readFullReviewState();
      // Advance only a contiguous successful run; a failed or cancelled run cannot mark the week complete.
      if (cursor === 0 || (state.runId === options.syncRunId && state.nextCursor === cursor)) {
        const { error } = await supabaseAdmin.from('site_settings').upsert({ id: LOGISTICS_REVIEW_SETTING, value: JSON.stringify({
          completedAt: done ? new Date().toISOString() : state.completedAt,
          runId: options.syncRunId, nextCursor
        }) });
        if (error) throw error;
        fullReviewRecorded = done;
      }
    }
    if (done) logisticsSourceCache.release(options.syncRunId);
    return NextResponse.json({
      success: true,
      review, reviewOrderCodes, excludedHistoricalOrdersCount, fullReviewRecorded,
      done,
      cursor,
      nextCursor,
      batchSize: batchOrders.length,
      totalOrders: selectedCodes.length,
      cancelledCodesCount: cancelledCodes.size,
      syncedOrdersCount,
      syncedDeliveryDatesCount,
      conflictingDeliveryDatesCount,
      skippedOrdersCount,
      updatedOrders: [...updatedOrdersMap.values()].map(entry => ({ code: entry.code, changes: [...entry.changes] })),
      stock: stockResult,
      metrics: { loadMs, planMs, applyMs, totalMs, reusedSources: sourceRead.reused },
      message: done
        ? `Conciliación con Logística completada: ${syncedOrdersCount} pedidos actualizados y ${skippedOrdersCount} sin cambios en el último lote (incluye Cancelados).`
        : `Lote de Logística procesado (${nextCursor}/${allSheetOrders.length}).`
    });

  } catch (err: any) {
    console.error("POST: Error in audit-deliveries API:", err);
    return NextResponse.json({ error: err.message || 'Error interno al sincronizar pedidos.' }, { status: 500 });
  }
}
