import {isImportWarning,reportImportAlerts,type ImportAlertContext} from '@/lib/importAlerts';
import {authenticateOrderSyncOperator} from '@/lib/systemAdminAccess';
import { detectVolumeOrderCategory } from '@/lib/orderCategory';
export const runtime = 'edge';
export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { fetchSpreadsheetCsv, setOrderStatusInSellerSheetByCode, createLogisticsCancellationReasonLookup, normalizePaymentMethodForSheet } from '@/lib/googleSheets';
import { isHistoricalImportDate, splitOrderCodes, hasCompleteOrderCodes } from '@/lib/orderSync';
import { findImportOrders } from '@/lib/importOrderLookup';
import { changedImportFields, describeImportChanges } from '@/lib/importChanges';
import { centralDeliveryOutcome } from '@/lib/deliveryAttemptSync';
import { isDiscountProductLine, resolveImportedOrderChannel, sheetDiscountAmount } from '@/lib/wholesaleOrders';
import {
  isJazminCentralCancellation,
  JAZMIN_SHEET_NAME,
  JAZMIN_SPREADSHEET_ID,
  PROCESSED_SELLER_STATUS
} from '@/lib/importStatus';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.e30.dummy';

const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

// In-memory cache for master reference data (products, sellers, localities, etc.)
// Prevents re-fetching the entire catalog hundreds of times across batch chunks
let masterCache: {
  products: any[];
  sellers: any[];
  localities: any[];
  advSources: any[];
  orderMediums: any[];
  paymentMethods: any[];
  phoneLines: any[];
  cachedAt: number;
} | null = null;

let cachedClaimsMap: { map: Map<string, string[]>; cachedAt: number } | null = null;

// Helper normalizers/parsers for import
const normalizeText = (text: any): string => {
  if (!text) return "";
  return text
    .toString()
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
};

const normalizeLocalityFuzzy = (text: any): string => {
  if (!text) return "";
  return text
    .toString()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
};

const cleanPhone = (phone: any): string => {
  if (!phone) return "";
  return phone.toString().replace(/\D/g, "");
};

const cleanProductName = (name: any): string => {
  if (!name) return "";
  let clean = name.toString().toLowerCase().trim();
  clean = clean.replace(/^\[interno\]\s*(-\s*)?/, "");
  clean = clean.replace(/^realizar\s+cobro\s*(de)?\s*/gi, "");
  clean = clean.replace(/^cobro\s*(de)?\s*/gi, "");
  clean = clean.replace(/\s*-\s*aquafort/g, "");
  clean = clean.replace(/\s*-\s*biofort/g, "");
  clean = clean.replace(/\s*-\s*rotoplas/g, "");
  clean = clean.replace(/\s*\(?\s*outlet\s*\)?/gi, "");
  clean = clean.replace(/\bfrente\b/g, "frentes");
  clean = clean.replace(/\bmep\b/g, "membrana");
  clean = clean.replace(/\bbic\b/g, "bicapa");
  clean = clean.replace(/\btric\b/g, "tricapa");
  clean = clean.replace(/\bcuatr\b/g, "cuatricapa");
  clean = clean.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  clean = clean.replace(/[^a-z0-9]/g, "");
  return clean;
};

const parseDate = (dateStr: string): Date => {
  if (!dateStr) return new Date();
  const parts = dateStr.trim().split('/');
  if (parts.length === 3) {
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const year = parseInt(parts[2].length === 2 ? '20' + parts[2] : parts[2], 10);
    return new Date(year, month, day);
  }
  const parsed = new Date(dateStr);
  return isNaN(parsed.getTime()) ? new Date() : parsed;
};

const parseSpanishNumber = (val: any): number => {
  if (!val) return 0;
  let clean = val.toString().trim().replace(/[^0-9.,-]/g, '');
  if (!clean) return 0;
  
  const hasComma = clean.includes(',');
  const hasDot = clean.includes('.');
  
  if (hasComma && hasDot) {
    clean = clean.replace(/\./g, '').replace(/,/g, '.');
  } else if (hasComma) {
    clean = clean.replace(/,/g, '.');
  } else if (hasDot) {
    clean = clean.replace(/\./g, '');
  }
  
  const parsed = parseFloat(clean);
  return isNaN(parsed) ? 0 : parsed;
};

export async function POST(request: Request) {
  const startedAt = Date.now();
  const getCancellationReason = createLogisticsCancellationReasonLookup();
  let alertActor:string|null=null;let alertContext:ImportAlertContext={source:'Importación de pedidos'};
  const alertEntries:Array<{message:string;context:ImportAlertContext}>=[];
  const flushAlerts=async()=>{const tickets:any[]=[];let failed=0;for(const entry of alertEntries){const r=await reportImportAlerts(supabaseAdmin,alertActor,entry.context,[entry.message]);tickets.push(...r.tickets);failed+=r.failed;}return {tickets,failed};};
  try {
    if (request.headers?.has("x-scheduled-sheet-sync-token")) {
      const { authenticateScheduledSheetImport } = await import("@/lib/scheduledSheetImportAccess");
      if (!await authenticateScheduledSheetImport(request, supabaseAdmin)) return NextResponse.json({ error: "Sincronización automática no autorizada." }, { status: 401 });
    } else {
      const auth=await authenticateOrderSyncOperator(request,supabaseAdmin);if(!auth.user)return NextResponse.json({error:auth.error},{status:auth.status});alertActor=auth.user.id;
    }
    const body = await request.json();
    if(!Array.isArray(body.rows)||body.rows.some((r:unknown)=>!Array.isArray(r)))return NextResponse.json({error:'El lote debe contener filas de pedidos.'},{status:400});
    alertContext={source:body.sourceName||body.sheetName||'Importación de pedidos',sourceUrl:body.sourceUrl,batch:body.sheetName,runId:body.importRunId,codes:(body.rows||[]).map((r:any[])=>String(r[1]||'')),rows:(body.rows||[]).map((r:any[])=>({code:String(r[1]||''),status:String(r[0]||'')})),options:{skipENC:!!body.skipENC,skipCAMB:!!body.skipCAMB,syncPaymentMethods:!!body.syncPaymentMethods,defaultChannel:body.defaultChannel,isCentralSheet:!!body.isCentralSheet}};
    const {
      sheetName,
      rows: incomingRows,
      skipENC,
      skipCAMB,
      syncPaymentMethods,
      defaultSellerId,
      defaultChannel,
      isCentralSheet
    } = body;
    if (!Array.isArray(incomingRows) || incomingRows.some(row => !Array.isArray(row))) {
      return NextResponse.json({ error: 'El lote debe contener filas de pedidos.' }, { status: 400 });
    }
    let rows = incomingRows.filter(row => {
      const code = String(row[1] || '').trim().toUpperCase();
      return code && !isHistoricalImportDate(row[3]) && !(skipENC && code.startsWith('ENC')) && !(skipCAMB && code.startsWith('CAMB'));
    });

    const logs: string[] = [];
    const warnings: string[] = [];
    const addLog = (msg: string) => {
      logs.push(`[${new Date().toLocaleTimeString('es-AR',{hour12:false,timeZone:'America/Argentina/Buenos_Aires'})}] ${msg}`);
      if (isImportWarning(msg)) {warnings.push(msg);alertEntries.push({message:msg,context:{...alertContext}});}
    };

    addLog(`Iniciando procesamiento de ${rows.length} pedidos en el servidor para ${sheetName}...`);

    // 1. Fetch Master Data (use cache if available to prevent burning Cloudflare subrequests)
    let dbProducts: any[] = [];
    let dbSellers: any[] = [];
    let dbLocalities: any[] = [];
    let dbAdvSources: any[] = [];
    let dbOrderMediums: any[] = [];
    let dbPaymentMethods: any[] = [];
    let dbPhoneLines: any[] = [];

    const isCacheValid = masterCache && (Date.now() - masterCache.cachedAt < 10 * 60 * 1000);
    if (isCacheValid && masterCache) {
      dbProducts = masterCache.products;
      dbSellers = masterCache.sellers;
      dbLocalities = masterCache.localities;
      dbAdvSources = masterCache.advSources;
      dbOrderMediums = masterCache.orderMediums;
      dbPaymentMethods = masterCache.paymentMethods;
      dbPhoneLines = masterCache.phoneLines;
    } else {
      const fetchAllProducts = async () => {
        const all: Array<{ id: string; name: string; sku: string | null; price: number | null; is_outlet_unit?: boolean | null }> = [];
        for (let offset = 0; ; offset += 1000) {
          const { data, error } = await supabaseAdmin
            .from('products')
            .select('id, name, sku, price, is_outlet_unit')
            .order('id', { ascending: true })
            .range(offset, offset + 999);
          if (error) throw error;
          if (data && data.length > 0) all.push(...data);
          if (!data || data.length < 1000) break;
        }
        return all;
      };

      const [
        allProducts,
        sellersRes,
        localitiesRes,
        advSourcesRes,
        orderMediumsRes,
        paymentMethodsRes,
        phoneLinesRes
      ] = await Promise.all([
        fetchAllProducts(),
        supabaseAdmin.from('sellers').select('id, full_name, is_organic'),
        supabaseAdmin.from('localities').select('id, name, zone_id'),
        supabaseAdmin.from('advertising_sources').select('id, name'),
        supabaseAdmin.from('order_mediums').select('id, name'),
        supabaseAdmin.from('payment_methods').select('id, name, surcharge_percentage, installments'),
        supabaseAdmin.from('phone_lines').select('id, phone_number')
      ]);

      if (sellersRes.error) throw sellersRes.error;
      if (localitiesRes.error) throw localitiesRes.error;
      if (advSourcesRes.error) throw advSourcesRes.error;
      if (orderMediumsRes.error) throw orderMediumsRes.error;
      if (paymentMethodsRes.error) throw paymentMethodsRes.error;
      if (phoneLinesRes.error) throw phoneLinesRes.error;

      dbProducts = [...allProducts].sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
      dbSellers = sellersRes.data || [];
      dbLocalities = localitiesRes.data || [];
      dbAdvSources = advSourcesRes.data || [];
      dbOrderMediums = orderMediumsRes.data || [];
      dbPaymentMethods = paymentMethodsRes.data || [];
      dbPhoneLines = phoneLinesRes.data || [];

      masterCache = {
        products: dbProducts,
        sellers: dbSellers,
        localities: dbLocalities,
        advSources: dbAdvSources,
        orderMediums: dbOrderMediums,
        paymentMethods: dbPaymentMethods,
        phoneLines: dbPhoneLines,
        cachedAt: Date.now()
      };
    }

    // 2. Fetch existing orders for this specific chunk
    const targetCodes: string[] = [];
    for (const row of rows) {
      const rawCode = (row[1] || "").trim().toUpperCase();
      if (rawCode) {
        const parts = rawCode.split(/[\/,]/).map((c: string) => c.trim().toUpperCase()).filter(Boolean);
        parts.forEach((p: string) => targetCodes.push(p));
      }
    }

    let dbOrders: any[] = [];
    if (targetCodes.length > 0) {
      dbOrders = await findImportOrders(supabaseAdmin, targetCodes,
        'id, legacy_code, order_date, status, category, delivery_detail, whaticket_link, order_medium_id, client_id, channel, advertising_source_id, payment_method_id, total_amount, order_discount_type, order_discount_value, order_discount_amount, totals, employee_withdrawal');
    }

    // An old code must not become a new order when a stale sheet row has a recent date.
    const historicalCodes = new Set(dbOrders.filter(order => isHistoricalImportDate(order.order_date)).flatMap(order => splitOrderCodes(order.legacy_code)));
    rows = rows.filter(row => !splitOrderCodes(row[1]).some(code => historicalCodes.has(code)));
    dbOrders = dbOrders.filter(order => !isHistoricalImportDate(order.order_date));

    // 2.5 Batch-preload Clients and Addresses for all phones in this chunk (saves ~30+ subrequests)
    const protectedWithdrawalCodes = new Set(dbOrders.filter(order => order.employee_withdrawal).flatMap(order => splitOrderCodes(order.legacy_code)));
    const knownCodes = new Set(dbOrders.flatMap(order => splitOrderCodes(order.legacy_code)));
    const codesNeedingClient = new Set(
      dbOrders
        .filter(order => !order.client_id)
        .flatMap(order => splitOrderCodes(order.legacy_code))
    );
    const newRows = rows.filter(row => {
      const rowCodes = splitOrderCodes(row[1]);
      return (
        !rowCodes.some(code => knownCodes.has(code)) ||
        rowCodes.some(code => codesNeedingClient.has(code))
      );
    });
    const allPhones = Array.from(
      new Set(
        newRows.flatMap((r: any) => [cleanPhone(r[6]), cleanPhone(r[7])]).filter(Boolean)
      )
    );

    let preloadedClients: any[] = [];
    if (allPhones.length > 0) {
      const { data: clientsData, error: errClients } = await supabaseAdmin
        .from('clients')
        .select('id, business_name, phone_primary, phone_secondary, is_wholesale')
        .or(`phone_primary.in.(${allPhones.join(',')}),phone_secondary.in.(${allPhones.join(',')})`);
      if (errClients) {
        throw errClients;
      } else {
        preloadedClients = clientsData || [];
      }
    }

    const preloadedClientIds = preloadedClients.map(c => c.id);
    let preloadedAddresses: any[] = [];
    if (preloadedClientIds.length > 0) {
      const { data: addressesData, error: errAddresses } = await supabaseAdmin
        .from('addresses')
        .select('id, client_id, full_address, locality_id, map_link')
        .is('via_cargo', null)
        .in('client_id', preloadedClientIds);
      if (errAddresses) {
        throw errAddresses;
      } else {
        preloadedAddresses = addressesData || [];
      }
    }

    // Preload dummy orders (ORIG-*) in a single batch query for this chunk
    const dummyCodesToCheck = rows
      .map((r: any) => (r[1] || '').trim().toUpperCase())
      .filter((c: string) => c && !c.startsWith('CAMB') && !c.startsWith('REC'))
      .map((c: string) => `ORIG-${c}`);

    let preloadedDummyOrders: any[] = [];
    if (dummyCodesToCheck.length > 0) {
      const { data: dummyData } = await supabaseAdmin
        .from('orders')
        .select('id, legacy_code')
        .in('legacy_code', dummyCodesToCheck);
      preloadedDummyOrders = dummyData || [];
    }

    // Preload order_items for existing orders in this chunk to prevent row-by-row queries
    const existingOrderDbIds = dbOrders.map(o => o.id);
    let preloadedOrderItems: any[] = [];
    if (existingOrderDbIds.length > 0) {
      const { data: itemsData, error: errItems } = await supabaseAdmin
        .from('order_items')
        .select('id, order_id, product_name, quantity, unit_price, product_id, products(is_outlet_unit)')
        .in('order_id', existingOrderDbIds);
      // Una lectura fallida no significa que el pedido no tenga artículos.
      if (errItems) throw errItems;
      preloadedOrderItems = itemsData || [];
    }

    const loadMs = Date.now() - startedAt;
    const processStartedAt = Date.now();
    // 3. Build Maps
    const sellersMap = new Map();
    dbSellers.forEach(r => sellersMap.set(normalizeText(r.full_name), { id: r.id, is_organic: r.is_organic, full_name: r.full_name }));

    const localitiesMap = new Map();
    dbLocalities.forEach(r => localitiesMap.set(normalizeLocalityFuzzy(r.name), r.id));

    const advSourcesMap = new Map();
    dbAdvSources.forEach(r => advSourcesMap.set(normalizeText(r.name), r.id));
    if (!advSourcesMap.has(normalizeText('Meta - Termotanques Cooper')) && advSourcesMap.has(normalizeText('Meta - Termotanques Will'))) {
      advSourcesMap.set(normalizeText('Meta - Termotanques Cooper'), advSourcesMap.get(normalizeText('Meta - Termotanques Will')));
    }
    if (!advSourcesMap.has(normalizeText('Meta - Sillones Miami')) && advSourcesMap.has(normalizeText('Meta - Sillones Miami / Skarpo'))) {
      advSourcesMap.set(normalizeText('Meta - Sillones Miami'), advSourcesMap.get(normalizeText('Meta - Sillones Miami / Skarpo')));
    }

    const orderMediumsMap = new Map();
    dbOrderMediums.forEach(r => orderMediumsMap.set(normalizeText(r.name), r.id));

    const payMethodsMap = new Map();
    dbPaymentMethods.forEach(r => payMethodsMap.set(normalizeText(normalizePaymentMethodForSheet(r.name)), r));

    const phoneLinesMap = new Map();
    dbPhoneLines.forEach(r => phoneLinesMap.set(r.phone_number, r.id));

    const existingOrdersMap = new Map<string, any>();
    dbOrders.forEach((o: any) => {
      const rawCode = (o.legacy_code || "").trim();
      if (rawCode) {
        const parts = rawCode.split(/[\/,]/).map((c: string) => c.trim().toUpperCase());
        parts.forEach((code: string) => {
          if (code) {
            existingOrdersMap.set(code, { 
              id: o.id, 
              legacy_code: o.legacy_code,
              status: o.status || "", 
              delivery_detail: o.delivery_detail || "",
              whaticket_link: o.whaticket_link || "",
              order_medium_id: o.order_medium_id || "",
              client_id: o.client_id || null,
              channel: o.channel || "",
              advertising_source_id: o.advertising_source_id || null,
              payment_method_id: o.payment_method_id || null,
              total_amount: o.total_amount,
              order_discount_type: o.order_discount_type,
              order_discount_value: o.order_discount_value,
              order_discount_amount: o.order_discount_amount,
              totals: o.totals || null
            });
          }
        });
      }
    });

    const findExistingOrder = (orderCode: string) => {
      const code = orderCode.trim().toUpperCase();
      const incomingParts = code.split(/[\/,]/).map(p => p.trim()).filter(Boolean);
      for (const p of incomingParts) {
        const found = existingOrdersMap.get(p);
        if (found) return found;
      }
      return null;
    };

    // Download and parse claims sheet for linking returns/exchanges ONLY if this chunk has CAMB/REC orders
    const hasCambOrRecInChunk = rows.some((r: any) => {
      const code = (r[1] || "").trim().toUpperCase();
      return code.startsWith("CAMB") || code.startsWith("REC");
    });

    let claimsMap = new Map<string, string[]>();
    if (!skipCAMB && hasCambOrRecInChunk) {
      if (cachedClaimsMap && (Date.now() - cachedClaimsMap.cachedAt < 15 * 60 * 1000)) {
        claimsMap = cachedClaimsMap.map;
      } else {
        addLog("Consultando reclamos en base de datos del ERP para vinculación de cambios...");
        try {
          const { data: dbClaims, error: claimsErr } = await supabaseAdmin
            .from('customer_claims')
            .select('claim_code, group_message, claim_date, order_code, customer_name, status')
            .neq('workflow_stage', 'anulado')
            .order('claim_date', { ascending: false })
            .limit(5000);

          if (claimsErr) throw claimsErr;

          for (const c of dbClaims || []) {
            const claimCode = String(c.claim_code || '').trim().toUpperCase();
            const orderCodeRef = String(c.order_code || '').trim().toUpperCase();
            const syntheticRow = [
              claimCode,
              String(c.group_message || ''),
              String(c.claim_date || ''),
              orderCodeRef,
              '', '', '',
              String(c.customer_name || '')
            ];
            if (claimCode) claimsMap.set(claimCode, syntheticRow);
            if (orderCodeRef) claimsMap.set(orderCodeRef, syntheticRow);
          }
          cachedClaimsMap = { map: claimsMap, cachedAt: Date.now() };
        } catch (errClaims: any) {
          addLog(`⚠ Advertencia al consultar reclamos en ERP: ${errClaims.message}`);
        }
      }
    }

    let totalImported = 0;
    let totalItemsImported = 0;
    let totalUpdated = 0;
    const updatedOrders = new Map<string, { code: string; changes: Set<string> }>();
    const recordUpdated = (order: any, code: string, patch: Record<string, unknown>, extra: string[] = []) => {
      const previous = updatedOrders.get(order.id);
      const entry = previous || { code, changes: new Set<string>() };
      for (const change of [...describeImportChanges(order, patch), ...extra]) entry.changes.add(change);
      updatedOrders.set(order.id, entry);
      if (!previous) totalUpdated++;
      Object.assign(order, patch);
    };

    // 3. Process rows
    for (const row of rows) {
      const orderCode = (row[1] || "").trim();
      if (!orderCode) continue;
      if (splitOrderCodes(orderCode).some(code => protectedWithdrawalCodes.has(code))) {
        addLog(`Pedido ${orderCode}: retiro de empleado conservado en su módulo.`);
        continue;
      }

      if (skipENC && orderCode.toUpperCase().startsWith("ENC")) {
        continue;
      }
      if (skipCAMB && orderCode.toUpperCase().startsWith("CAMB")) continue;
      const dbOrder = findExistingOrder(orderCode);
      alertContext={...alertContext,order:dbOrder?{id:dbOrder.id,codes:dbOrder.legacy_code,status:dbOrder.status,total:dbOrder.total_amount}:undefined};

      const rawStatus = (row[0] || "Pendiente").trim();

      if (isJazminCentralCancellation(defaultSellerId, rawStatus)) {
        const statusResult = await setOrderStatusInSellerSheetByCode(
          JAZMIN_SPREADSHEET_ID,
          JAZMIN_SHEET_NAME,
          orderCode,
          PROCESSED_SELLER_STATUS
        );
        if (statusResult.success) {
          addLog(`ℹ️ Pedido ${orderCode}: cancelado en Central y marcado como Pasado en Jazmín.`);
        } else {
          addLog(`ℹ️ Pedido ${orderCode}: cancelado en Central; no se pudo marcar como Pasado en Jazmín.`);
        }
      }
      const rawSolDate = (row[3] || "").trim();
      const rawEntDate = (row[2] || "").trim();
      const rawLimDate = (row[4] || "").trim();
      const rawClientName = (row[5] || "").trim() || "Cliente Sin Nombre";
      const rawPhone1 = cleanPhone(row[6]);
      const rawPhone2 = cleanPhone(row[7]);
      const rawEmail = null;
      const rawAdvSource = (row[9] || "").trim();
      const rawDeliveryDetail = (row[10] || "").trim();
      const rawMedium = (row[11] || "").trim();
      const rawSellerName = (row[12] || "").trim();
      const rawLocality = (row[17] || "").trim();
      const rawAddress = (row[18] || "").trim() || "Dirección Sin Especificar";
      const rawMapsLink = (row[19] || "").trim();
      const rawPayMethod = (row[21] || "").trim();
      const rawTaxId = (row[22] || "").trim();
      
      const rawSubtotal = parseSpanishNumber(row[28]);
      const rawFreight = parseSpanishNumber(row[27]);
      const rawSurcharge = parseSpanishNumber(row[25]);
      const rawAbonado = parseSpanishNumber(row[24]);
      const rawPending = parseSpanishNumber(row[29]);

      let sellerId = defaultSellerId;
      const normSeller = normalizeText(rawSellerName);
      if (sellersMap.has(normSeller)) {
        sellerId = sellersMap.get(normSeller).id;
      }

      const advSourceId = advSourcesMap.get(normalizeText(rawAdvSource)) || null;
      const paymentMethodObj = payMethodsMap.get(normalizeText(normalizePaymentMethodForSheet(rawPayMethod))) || null;
      const paymentMethodId = paymentMethodObj ? paymentMethodObj.id : null;
      const sellerObj = dbSellers.find(s => s.id === sellerId);
      const channel = resolveImportedOrderChannel({
        orderCode,
        advertisingSource: rawAdvSource,
        sellerName: sellerObj?.full_name || rawSellerName || sheetName,
        defaultChannel,
        deliveryDetail: rawDeliveryDetail,
        existingChannel: dbOrder?.channel
      });
      
      let localityId: string | null = null;
      if (rawLocality && !dbOrder) {
        const normLoc = normalizeLocalityFuzzy(rawLocality);
        if (localitiesMap.has(normLoc)) {
          localityId = localitiesMap.get(normLoc);
        } else {
          addLog(`Creando localidad inexistente: "${rawLocality}"`);
          const { data: newLoc, error: errNl } = await supabaseAdmin
            .from('localities')
            .insert({ name: rawLocality, zone_id: null })
            .select('id')
            .single();
          
          if (errNl) {
            addLog(`Advertencia al crear localidad ${rawLocality}: ${errNl.message}`);
          } else if (newLoc) {
            localityId = newLoc.id;
            localitiesMap.set(normLoc, localityId);
            dbLocalities.push({ id: newLoc.id, name: rawLocality, zone_id: null });
          }
        }
      }

      const matchedLocObj = dbLocalities.find(l => l.id === localityId);
      const logisticsZoneId = matchedLocObj ? matchedLocObj.zone_id : null;

      let phoneLineId: string | null = null;
      const digitsMatch = rawMedium.match(/\d+/);
      if (digitsMatch) {
        const digits = digitsMatch[0];
        const matchedLine = dbPhoneLines.find(line => line.phone_number.endsWith(digits));
        if (matchedLine) phoneLineId = matchedLine.id;
      }

      let clientId: string | null = null;
      let shippingAddressId: string | null = null;

      const phonesToQuery: string[] = [];
      if (rawPhone1) phonesToQuery.push(rawPhone1);
      if (rawPhone2) phonesToQuery.push(rawPhone2);

      let existingClient: any = null;
      if (phonesToQuery.length > 0) {
        existingClient = preloadedClients.find(c => 
          (rawPhone1 && (c.phone_primary === rawPhone1 || c.phone_secondary === rawPhone1)) ||
          (rawPhone2 && (c.phone_primary === rawPhone2 || c.phone_secondary === rawPhone2))
        ) || null;
      }

      // Un pedido existente sin cliente puede enlazarse a una cuenta ya conocida,
      // pero no se crean clientes ni direcciones durante esa reimportación.
      if (dbOrder && existingClient) {
        clientId = existingClient.id;
        if (channel === 'mayorista' && !existingClient.is_wholesale) {
          await supabaseAdmin
            .from('clients')
            .update({ is_wholesale: true, client_type: 'Mayorista' })
            .eq('id', clientId);
          existingClient.is_wholesale = true;
        }
      } else if (!dbOrder && existingClient) {
        clientId = existingClient.id;
        if (channel === 'mayorista' && !existingClient.is_wholesale) {
          await supabaseAdmin
            .from('clients')
            .update({ is_wholesale: true, client_type: 'Mayorista' })
            .eq('id', clientId);
          existingClient.is_wholesale = true;
        }

        const normRawAddress = normalizeText(rawAddress);
        const matchedAddr = preloadedAddresses.find(addr => 
          addr.client_id === clientId && addr.locality_id === localityId && normalizeText(addr.full_address) === normRawAddress
        );

        if (matchedAddr) {
          shippingAddressId = matchedAddr.id;
        } else {
          const clientAddressesCount = preloadedAddresses.filter(a => a.client_id === clientId).length;
          const addrIndex = clientAddressesCount + 1;
          const { data: newAddr, error: errNa } = await supabaseAdmin
            .from('addresses')
            .insert({
              client_id: clientId,
              alias: `Dirección ${addrIndex}`,
              full_address: rawAddress,
              locality_id: localityId,
              map_link: rawMapsLink,
              is_default: false
            })
            .select('id')
            .single();
          if (errNa) throw errNa;
          shippingAddressId = newAddr.id;
          preloadedAddresses.push({
            id: newAddr.id,
            client_id: clientId,
            full_address: rawAddress,
            locality_id: localityId,
            map_link: rawMapsLink
          });
        }
      } else if (!dbOrder) {
        const { data: newClient, error: errNc } = await supabaseAdmin
          .from('clients')
          .insert({
            business_name: rawClientName,
            phone_primary: rawPhone1 || rawPhone2 || "Sin teléfono",
            phone_secondary: rawPhone2 || null,
            email: rawEmail || null,
            tax_id: rawTaxId || null,
            credit_limit: 0,
            is_wholesale: channel === 'mayorista',
            client_type: channel === 'mayorista' ? 'Mayorista' : 'Particular'
          })
          .select('id')
          .single();
        if (errNc) throw errNc;
        clientId = newClient.id;
        preloadedClients.push({
          id: clientId,
          business_name: rawClientName,
          phone_primary: rawPhone1 || rawPhone2 || "Sin teléfono",
          phone_secondary: rawPhone2 || null,
          is_wholesale: channel === 'mayorista'
        });

        const { data: newAddr, error: errNa } = await supabaseAdmin
          .from('addresses')
          .insert({
            client_id: clientId,
            alias: 'Principal',
            full_address: rawAddress,
            locality_id: localityId,
            map_link: rawMapsLink,
            is_default: true
          })
          .select('id')
          .single();
        if (errNa) throw errNa;
        shippingAddressId = newAddr.id;
        preloadedAddresses.push({
          id: newAddr.id,
          client_id: clientId,
          full_address: rawAddress,
          locality_id: localityId,
          map_link: rawMapsLink
        });
      }

      const orderDate = parseDate(rawSolDate);
      const initDelDate = parseDate(rawEntDate);
      const maxDelDate = rawLimDate ? parseDate(rawLimDate) : initDelDate;

      let paymentStatus = 'Pendiente';
      if (rawPending <= 0) paymentStatus = 'Abonado';
      else if (rawAbonado > 0) paymentStatus = 'Seniado';

      const importedDiscountAmount = sheetDiscountAmount(row);
      const calculatedTotal = rawSubtotal + rawFreight + rawSurcharge;
      const totalsJson = {
        subtotal: rawSubtotal + importedDiscountAmount,
        freight: rawFreight,
        payment_surcharges: rawSurcharge,
        deposit_amount: rawAbonado,
        pending_balance: rawPending,
        order_discount_type: importedDiscountAmount > 0 ? 'fixed' : null,
        order_discount_value: importedDiscountAmount,
        order_discount_amount: importedDiscountAmount
      };

      // Deduce category from products
      let termotanqueCount = 0;
      let tanquesCount = 0;
      let biofortCount = 0;
      let mepsCount = 0;
      let escalerasCount = 0;
      let pinturasCount = 0;
      const categoryItems: { name: string; quantity: number; unit_price: number }[] = [];

      for (let pIdx = 30; pIdx < row.length; pIdx += 4) {
        const prodName = (row[pIdx] || "").trim();
        const prodQtyRaw = (row[pIdx + 1] || "").trim();
        if (!prodName || prodName === "0" || prodName.toLowerCase() === "descuento") continue;
        const qty = parseInt(prodQtyRaw.replace(/[^0-9.-]/g, ''), 10) || 0;
        if (qty <= 0) continue;

        categoryItems.push({ name: prodName, quantity: qty, unit_price: parseSpanishNumber((row[pIdx + 2] || "").trim()) });
        const nameLower = prodName.toLowerCase();
        if (nameLower.includes("termotanque") || nameLower.includes("termo")) termotanqueCount += qty;
        else if (nameLower.includes("aquafort") || nameLower.includes("tanque") || nameLower.includes("base") || nameLower.includes("flotante") || nameLower.includes("flotador")) tanquesCount += qty;
        else if (nameLower.includes("biofort") || nameLower.includes("biodigestor") || nameLower.includes("septic") || nameLower.includes("séptic") || nameLower.includes("desengrasadora") || nameLower.includes("inspeccion") || nameLower.includes("inspección") || nameLower.includes("lodos") || nameLower.includes("wp") || nameLower.includes("aerosol") || nameLower.includes("lubricante")) biofortCount += qty;
        else if (nameLower.includes("meps") || nameLower.includes("equilibrio") || nameLower.includes("membrana")) mepsCount += qty;
        else if (nameLower.includes("escalera")) mepsCount += qty; // wait, escaleras!
        else if (nameLower.includes("látex") || nameLower.includes("latex") || nameLower.includes("pintura")) pinturasCount += qty;
      }

      let deducedCategory = "Otros";
      const counts = [
        { cat: "Termotanques", count: termotanqueCount },
        { cat: "Tanques de Agua", count: tanquesCount },
        { cat: "Biodigestores", count: biofortCount },
        { cat: "MEPS", count: mepsCount },
        { cat: "Escaleras", count: escalerasCount },
        { cat: "Pinturas", count: pinturasCount }
      ];
      counts.sort((a, b) => b.count - a.count);
      if (counts[0].count > 0) deducedCategory = counts[0].cat;
      const volumeCategory = detectVolumeOrderCategory(categoryItems);
      if (volumeCategory) deducedCategory = volumeCategory;

      let dbOrderStatus = 'Pendiente';
      const normStatus = normalizeText(rawStatus);
      if (normStatus === 'entregado' || normStatus === 'pasado') dbOrderStatus = 'Entregado';
      else if (normStatus === 'cancelado' || normStatus === 'anulado') dbOrderStatus = 'Cancelado';
      else if (normStatus === 'entregando') dbOrderStatus = 'Entregando';
      else if (normStatus === 'pendiente') dbOrderStatus = 'Pendiente';

      const rawWhaticketLink = (row[8] || "").trim();
      const normRawMedium = normalizeText(rawMedium);
      
      let resolvedMediumName = "Otro";
      if (rawWhaticketLink && (rawWhaticketLink.toLowerCase().includes("whaticket") || rawWhaticketLink.toLowerCase().includes("zticket") || rawWhaticketLink.startsWith("http"))) {
        resolvedMediumName = "Whaticket";
      } else if (normRawMedium.includes("whatsapp business api")) {
        resolvedMediumName = "Whaticket";
      } else if (normRawMedium.includes("whaticket linea 3690") || normRawMedium.includes("whaticket linea 3881")) {
        resolvedMediumName = "WhatsApp";
      } else if (normRawMedium.includes("whatsapp") || normRawMedium.includes("wp")) {
        resolvedMediumName = "WhatsApp";
      } else if (normRawMedium.includes("llamado") || normRawMedium.includes("llamada")) {
        resolvedMediumName = "Llamado";
      } else if (normRawMedium.includes("messenger")) {
        resolvedMediumName = "Messenger FB";
      } else if (normRawMedium.includes("whaticket")) {
        resolvedMediumName = "Whaticket";
      } else if (normRawMedium.includes("cliente agendado") && normRawMedium.includes("sin publicidad")) {
        resolvedMediumName = "WhatsApp";
      } else if (normRawMedium.includes("cliente agendado") && normRawMedium.includes("recupero")) {
        resolvedMediumName = "WhatsApp";
      } else if (normRawMedium.includes("redireccionado")) {
        resolvedMediumName = "Transferido";
      } else if (normRawMedium.includes("facebook pagina")) {
        resolvedMediumName = "Messenger FB";
      } else if (normRawMedium.includes("zc api")) {
        resolvedMediumName = "Whaticket";
      }
      
      const orderMediumId = orderMediumsMap.get(normalizeText(resolvedMediumName)) || null;

      if (dbOrder) {
        const activeStatuses = ['Pendiente', 'Confirmado', 'Entregando'];
        const completeOrderRow = hasCompleteOrderCodes(orderCode, dbOrder.legacy_code);
        if (!completeOrderRow) {
          if (activeStatuses.includes(dbOrder.status)) {
            addLog(`⚠️ Pedido ${orderCode}: fila parcial de ${dbOrder.legacy_code}; se conservan artículos e importes del ERP.`);
          } else {
            addLog(`ℹ️ Pedido ${orderCode}: fila parcial de ${dbOrder.legacy_code} (ya ${dbOrder.status} en el ERP); se conservan artículos e importes.`);
          }
        }
        let classificationUpdate: Record<string, unknown> = {};
        if (dbOrder.channel !== channel) classificationUpdate.channel = channel;
        if (advSourceId && dbOrder.advertising_source_id !== advSourceId) classificationUpdate.advertising_source_id = advSourceId;
        if (!dbOrder.client_id && clientId) classificationUpdate.client_id = clientId;
        if (completeOrderRow && importedDiscountAmount > 0) {
          classificationUpdate.order_discount_type = 'fixed';
          classificationUpdate.order_discount_value = importedDiscountAmount;
          classificationUpdate.order_discount_amount = importedDiscountAmount;
          classificationUpdate.totals = { ...(dbOrder.totals || {}), ...totalsJson };
        }
        classificationUpdate = changedImportFields(dbOrder, classificationUpdate);
        if (Object.keys(classificationUpdate).length > 0) {
          const { error: classificationError } = await supabaseAdmin.from('orders').update(classificationUpdate).eq('id', dbOrder.id);
          if (classificationError) throw classificationError;
          recordUpdated(dbOrder, orderCode, classificationUpdate);
        }

        if (activeStatuses.includes(dbOrder.status)) {
          const rawStatusVal = (row[0] || "").trim();
          const normStatus = normalizeText(rawStatusVal);
          
          let newStatus = dbOrder.status;
          if (normStatus === 'entregado' || normStatus === 'pasado') newStatus = 'Entregado';
          else if (normStatus === 'cancelado' || normStatus === 'anulado') newStatus = 'Cancelado';
          else if (normStatus === 'entregando') newStatus = 'Entregando';
          else if (normStatus === 'pendiente') newStatus = 'Pendiente';
          
          const dbWhaticket = dbOrder.whaticket_link || "";
          const dbMediumId = dbOrder.order_medium_id || "";
          
          let needsMetadataUpdate = false;
          const updatePayload: any = {};
          
          if (rawWhaticketLink && rawWhaticketLink !== dbWhaticket) {
            updatePayload.whaticket_link = rawWhaticketLink;
            needsMetadataUpdate = true;
          }
          if (orderMediumId && orderMediumId !== dbMediumId) {
            updatePayload.order_medium_id = orderMediumId;
            needsMetadataUpdate = true;
          }
          
          if (newStatus !== dbOrder.status || needsMetadataUpdate) {
            const fieldsToUpdate: any = { ...updatePayload };
            if (newStatus !== dbOrder.status) {
              fieldsToUpdate.status = newStatus;
              if (newStatus === 'Cancelado') fieldsToUpdate.cancel_reason = await getCancellationReason(orderCode);
              addLog(`🔄 Sincronizando pedido ${orderCode}: cambiando estado de '${dbOrder.status}' a '${newStatus}'...`);
            }
            if (needsMetadataUpdate) {
              addLog(`🔄 Sincronizando Whaticket/Medio para pedido ${orderCode}...`);
            }
            
            let { error: errUpdate } = await supabaseAdmin
              .from('orders')
              .update(fieldsToUpdate)
              .eq('id', dbOrder.id);

            if (errUpdate && /statement timeout|57014/i.test(errUpdate.message || '')) {
              await new Promise(resolve => setTimeout(resolve, 600));
              const retryRes = await supabaseAdmin
                .from('orders')
                .update(fieldsToUpdate)
                .eq('id', dbOrder.id);
              errUpdate = retryRes.error;
            }
              
            if (errUpdate) {
              addLog(`❌ Error al actualizar estado del pedido ${orderCode}: ${errUpdate.message}`);
            } else {
              if (newStatus === 'Entregado' && orderCode.toUpperCase().startsWith("CAMB")) {
                const { data: matchedClaims } = await supabaseAdmin
                  .from('returns_exchanges')
                  .select('id')
                  .or(`notes.ilike.%${orderCode}%,problem_explanation.ilike.%${orderCode}%,reason.ilike.%${orderCode}%`);
                  
                if (matchedClaims && matchedClaims.length > 0) {
                  for (const c of matchedClaims) {
                    await supabaseAdmin
                      .from('returns_exchanges')
                      .update({ status: 'Completado' })
                      .eq('id', c.id);
                    addLog(`  ✅ Reclamo asociado ${c.id.substring(0,8)} actualizado a 'Completado' debido a entrega de ${orderCode}.`);
                  }
                }
              }
              // Commercial/routing statuses and metadata do not describe the
              // outcome of an existing route attempt. Never overwrite a
              // postponed attempt with pendiente_ruteo on a generic sync.
              const deliveryOutcome = centralDeliveryOutcome(dbOrder.status, newStatus);
              if (deliveryOutcome) {
                // A later delivery/cancellation of the same order must not
                // overwrite the failed attempt of an earlier rendition.
                let deliveryUpdate = supabaseAdmin.from('deliveries')
                  .update(deliveryOutcome).eq('order_id', dbOrder.id)
                  .is('failure_reason', null).neq('status', 'fallido');
                if (rawEntDate) {
                  deliveryUpdate = deliveryUpdate.eq('delivery_date', parseDate(rawEntDate).toISOString().slice(0, 10));
                } else {
                  deliveryUpdate = deliveryUpdate.is('route_sheet_id', null);
                }
                const { error: errDelUpdate } = await deliveryUpdate;
                if (errDelUpdate) {
                  addLog(`❌ Error al actualizar entrega del pedido ${orderCode}: ${errDelUpdate.message}`);
                }
              }
              addLog(`✅ Pedido ${orderCode} actualizado a '${newStatus}'; se conserva el resultado de los recorridos salvo entrega/cancelación explícita.`);
              recordUpdated(dbOrder, orderCode, fieldsToUpdate);
            }
          }
        }

        if (completeOrderRow && syncPaymentMethods && paymentMethodObj && paymentMethodObj.surcharge_percentage > 0) {
          const paymentUpdate = changedImportFields(dbOrder, {
            payment_method_id: paymentMethodId,
            total_amount: calculatedTotal,
            totals: { ...(dbOrder.totals || {}), ...totalsJson }
          });
          if (Object.keys(paymentUpdate).length > 0) {
            const { error: errUpdatePay } = await supabaseAdmin.from('orders').update(paymentUpdate).eq('id', dbOrder.id);
            if (errUpdatePay) {
              addLog(`❌ Error al actualizar recargo/medio de pago del pedido ${orderCode}: ${errUpdatePay.message}`);
            } else {
              recordUpdated(dbOrder, orderCode, paymentUpdate);
              addLog(`✅ Medio de pago/importes modificados del pedido ${orderCode} actualizados.`);
            }
          }
        }

        if (rawDeliveryDetail && rawDeliveryDetail !== (dbOrder.delivery_detail || "")) {
          addLog(`  📝 El detalle de entrega del pedido ${orderCode} cambió. Actualizando en base de datos...`);
          const { error: errDetail } = await supabaseAdmin
            .from('orders')
            .update({ delivery_detail: rawDeliveryDetail })
            .eq('id', dbOrder.id);
            
          if (errDetail) {
            addLog(`  ❌ Error al actualizar detalle de entrega: ${errDetail.message}`);
          } else {
            recordUpdated(dbOrder, orderCode, { delivery_detail: rawDeliveryDetail });
            addLog(`  ✅ Detalle de entrega actualizado.`);
          }
        }

        const isActiveOrder = ['Pendiente', 'Confirmado', 'Entregando'].includes(dbOrder.status);
        if (isActiveOrder && (orderCode.toUpperCase().startsWith("CAMB") || orderCode.toUpperCase().startsWith("REC"))) {
          const detailMatch = rawDeliveryDetail.match(/^\d+\s*-\s*([A-Z0-9]+)\s*-\s*/i);
          let referencedCode = detailMatch ? detailMatch[1].toUpperCase() : null;
          if (!referencedCode) {
            const recMatch = rawDeliveryDetail.match(/REC\d+/i);
            if (recMatch) referencedCode = recMatch[0].toUpperCase();
          }
          if (!referencedCode) {
            const codeMatch = rawDeliveryDetail.match(/[A-Z]{2,4}\d+/i);
            if (codeMatch) {
              const matchedStr = codeMatch[0].toUpperCase();
              if (!matchedStr.startsWith("CAMB") && !matchedStr.startsWith("REC")) referencedCode = matchedStr;
            }
          }

          let claimsSheetRow = null;
          if (referencedCode) claimsSheetRow = claimsMap.get(referencedCode);
          if (!claimsSheetRow) claimsSheetRow = claimsMap.get(orderCode.toUpperCase());

          const searchCode = referencedCode || orderCode;
          const { data: matchedClaims } = await supabaseAdmin
            .from('returns_exchanges')
            .select('id, order_id')
            .or(`notes.ilike.%${searchCode}%,problem_explanation.ilike.%${searchCode}%,reason.ilike.%${searchCode}%`);

          if (matchedClaims && matchedClaims.length > 0) {
            for (const claim of matchedClaims) {
              const { data: currentOrderData } = await supabaseAdmin
                .from('orders')
                .select('id, legacy_code')
                .eq('id', claim.order_id)
                .single();

              const currentLegacyCode = currentOrderData?.legacy_code || "";
              if (currentLegacyCode.startsWith("ORIG-CAMB") || currentLegacyCode.startsWith("ORIG-REC") || currentLegacyCode === orderCode || currentLegacyCode.startsWith("ORIG-")) {
                let originalOrderCodeToSearch = null;
                if (claimsSheetRow) {
                  originalOrderCodeToSearch = (claimsSheetRow[3] || "").trim().toUpperCase();
                  if (originalOrderCodeToSearch.startsWith("CAMB") || originalOrderCodeToSearch.startsWith("ENC")) originalOrderCodeToSearch = null;
                }
                if (!originalOrderCodeToSearch && referencedCode && !referencedCode.startsWith("REC") && !referencedCode.startsWith("CAMB")) {
                  originalOrderCodeToSearch = referencedCode;
                }

                if (originalOrderCodeToSearch) {
                  const { data: origOrder } = await supabaseAdmin
                    .from('orders')
                    .select('id')
                    .eq('legacy_code', originalOrderCodeToSearch)
                    .limit(1);

                  let targetOrderId = null;
                  if (origOrder && origOrder.length > 0) {
                    targetOrderId = origOrder[0].id;
                    addLog(`  🔄 Re-vinculando reclamo ${claim.id.substring(0,8)} a pedido REAL: ${originalOrderCodeToSearch}`);
                  } else {
                    const dummyCode = originalOrderCodeToSearch.startsWith("ORIG-") ? originalOrderCodeToSearch : `ORIG-${originalOrderCodeToSearch}`;
                    const { data: existingDummy } = await supabaseAdmin
                      .from('orders')
                      .select('id')
                      .eq('legacy_code', dummyCode)
                      .limit(1);

                    if (existingDummy && existingDummy.length > 0) {
                      targetOrderId = existingDummy[0].id;
                    } else {
                      const { data: dummyOrder } = await supabaseAdmin
                        .from('orders')
                        .insert({
                          customer_name: rawClientName,
                          locality: rawLocality,
                          address: rawAddress,
                          google_maps_link: rawMapsLink,
                          freight_type: 'Regular',
                          status: 'Entregado',
                          total_amount: 0,
                          order_date: new Date().toISOString(),
                          initial_delivery_date: new Date().toISOString(),
                          max_delivery_date: new Date().toISOString(),
                          payment_status: 'Abonado',
                          channel: defaultChannel || 'web_organica',
                          legacy_code: dummyCode
                        })
                        .select('id')
                        .single();

                      if (dummyOrder) {
                        targetOrderId = dummyOrder.id;
                        await supabaseAdmin
                          .from('deliveries')
                          .update({ status: 'entregado' })
                          .eq('order_id', dummyOrder.id);
                      }
                    }
                  }

                  if (targetOrderId && targetOrderId !== claim.order_id) {
                    const oldOrderId = claim.order_id;
                    await supabaseAdmin
                      .from('returns_exchanges')
                      .update({ order_id: targetOrderId })
                      .eq('id', claim.id);
                    addLog(`  ✅ Reclamo re-vinculado con éxito.`);
                    if (currentLegacyCode.startsWith("ORIG-")) {
                      await supabaseAdmin.from('orders').delete().eq('id', oldOrderId);
                      addLog(`  🗑 Eliminado pedido temporal obsoleto: ${currentLegacyCode}`);
                    }
                  }
                }
              }
            }
          }
        }

        if (completeOrderRow && ['Pendiente', 'Confirmado', 'Entregando'].includes(dbOrder.status)) {
          const dbItems = preloadedOrderItems.filter(item => item.order_id === dbOrder.id);
          const hasOutletUnit = dbItems.some((item: any) => {
            const prod = Array.isArray(item.products) ? item.products[0] : item.products;
            return Boolean(prod?.is_outlet_unit);
          });

          if (hasOutletUnit) {
            addLog(`  ℹ️ Pedido ${orderCode}: contiene unidad de Segunda y Outlet; se conservan artículos e importes del ERP.`);
          } else {
          const sheetItems = [];
          for (let pIdx = 30; pIdx < row.length; pIdx += 4) {
            const prodName = (row[pIdx] || "").trim();
            const prodQtyRaw = (row[pIdx + 1] || "").trim();
            const prodPriceRaw = (row[pIdx + 2] || "").trim();

            if (!prodName || prodName === "0") continue;
            const qty = parseInt(prodQtyRaw.replace(/[^0-9.-]/g, ''), 10) || 0;
            const unitPrice = parseSpanishNumber(prodPriceRaw);
            if (qty <= 0) continue;
            if (isDiscountProductLine(prodName, unitPrice)) continue;

            const csvCleanName = cleanProductName(prodName);
            const matchedProd = dbProducts.find(p => 
              !p.is_outlet_unit && (
                cleanProductName(p.name) === csvCleanName || 
                (p.sku && cleanProductName(p.sku) === csvCleanName)
              )
            );
            const preservedDbProductId = !matchedProd
              ? dbItems.find(dbi => cleanProductName(dbi.product_name) === csvCleanName && dbi.product_id)?.product_id || null
              : null;

            sheetItems.push({
              order_id: dbOrder.id,
              product_id: matchedProd ? matchedProd.id : preservedDbProductId,
              product_name: prodName,
              quantity: qty,
              unit_price: unitPrice,
              discount_percentage: 0,
              historical_unit_cost: 0
            });
          }

          let itemsChanged = false;
          if (!dbItems || dbItems.length !== sheetItems.length) {
            itemsChanged = true;
          } else {
            for (const sItem of sheetItems) {
              const sClean = cleanProductName(sItem.product_name);
              const hasMatch = dbItems.some(dbi => 
                cleanProductName(dbi.product_name) === sClean && 
                dbi.quantity === sItem.quantity && 
                (dbi.product_id === sItem.product_id || (Boolean(dbi.product_id) && Boolean(sItem.product_id))) && 
                Math.abs(dbi.unit_price - sItem.unit_price) <= 5.0
              );
              if (!hasMatch) {
                itemsChanged = true;
                break;
              }
            }
          }

          if (itemsChanged) {
            if (sheetItems.length === 0) {
              addLog(`⚠️ Pedido ${orderCode}: la planilla no tiene artículos válidos; se conservó el detalle del ERP.`);
              continue;
            }
            addLog(`  🔄 Sincronizando artículos modificados para pedido ${orderCode}...`);
            const mergedTotals = { ...(dbOrder.totals || {}), ...totalsJson };
            const resolvedCategory =
              deducedCategory === 'Otros' && dbOrder.category && dbOrder.category !== 'Otros'
                ? dbOrder.category
                : deducedCategory;
            const orderPatch = changedImportFields(dbOrder, {
              totals: mergedTotals,
              total_amount: calculatedTotal,
              category: resolvedCategory
            });
            if (Object.keys(orderPatch).length > 0) {
              const { error: totalsError } = await supabaseAdmin
                .from('orders')
                .update(orderPatch)
                .eq('id', dbOrder.id);
              if (totalsError) throw totalsError;
            }

            const { error: deleteItemsError } = await supabaseAdmin.from('order_items').delete().eq('order_id', dbOrder.id);
            if (deleteItemsError) throw deleteItemsError;

            if (sheetItems.length > 0) {
              const { error: errInsItems } = await supabaseAdmin
                .from('order_items')
                .insert(sheetItems);
              if (errInsItems) {
                addLog(`  ❌ Error al re-insertar artículos: ${errInsItems.message}`);
              } else {
                addLog(`  ✅ Artículos re-sincronizados con éxito (${sheetItems.length} items).`);
                totalItemsImported += sheetItems.length;
                recordUpdated(dbOrder, orderCode, orderPatch, ['artículos']);
                preloadedOrderItems = [
                  ...preloadedOrderItems.filter(item => item.order_id !== dbOrder.id),
                  ...sheetItems
                ];
              }
            }
          }
          }
        }

      } else {
        // Validación anti-duplicados usando existingOrdersMap (cargado al inicio del lote)
        if (orderCode && existingOrdersMap.has(orderCode.trim().toUpperCase())) {
          addLog(`  ⚠️ Pedido ${orderCode} ya existe en el sistema. Omitiendo inserción duplicada.`);
          continue;
        }

        addLog(`  ✍ Creando pedido en la base de datos (${orderCode})...`);
        const { data: newOrder, error: errOrder } = await supabaseAdmin
          .from('orders')
          .insert({
            seller_id: sellerId,
            client_id: clientId,
            shipping_address_id: shippingAddressId,
            logistics_zone_id: logisticsZoneId,
            customer_name: rawClientName,
            locality: rawLocality,
            address: rawAddress,
            google_maps_link: rawMapsLink,
            payment_method_id: paymentMethodId,
            freight_type: 'Regular',
            status: dbOrderStatus,
            cancel_reason: dbOrderStatus === 'Cancelado' ? await getCancellationReason(orderCode) : null,
            total_amount: calculatedTotal,
            order_discount_type: importedDiscountAmount > 0 ? 'fixed' : null,
            order_discount_value: importedDiscountAmount,
            order_discount_amount: importedDiscountAmount,
            order_date: orderDate.toISOString(),
            initial_delivery_date: initDelDate.toISOString(),
            max_delivery_date: maxDelDate.toISOString(),
            payment_status: paymentStatus,
            channel: channel,
            advertising_source_id: advSourceId,
            order_medium_id: orderMediumId,
            received_phone_line_id: phoneLineId,
            delivery_detail: rawDeliveryDetail,
            legacy_code: orderCode,
            whaticket_link: rawWhaticketLink || null,
            totals: totalsJson,
            category: deducedCategory
          })
          .select('id')
          .single();

        if (errOrder) throw errOrder;
        const orderId = newOrder.id;
        totalImported++;

        // Cache in existingOrdersMap immediately to prevent duplicates in subsequent rows
        const parts = orderCode.split(/[\/,]/).map((c: string) => c.trim().toUpperCase());
        parts.forEach((code: string) => {
          if (code) {
            existingOrdersMap.set(code, { 
              id: orderId, 
              status: dbOrderStatus, 
              delivery_detail: rawDeliveryDetail,
              whaticket_link: rawWhaticketLink,
              order_medium_id: orderMediumId
            });
          }
        });

        if (!orderCode.toUpperCase().startsWith("CAMB") && !orderCode.toUpperCase().startsWith("REC")) {
          const potentialDummyCode = `ORIG-${orderCode}`;
          const matchedDummy = preloadedDummyOrders.find(d => d.legacy_code === potentialDummyCode);
          if (matchedDummy) {
            addLog(`  🔄 Encontrado pedido base temporal (${potentialDummyCode}). Relacionando reclamos al pedido real y eliminando temporal...`);
            const { error: errRelink } = await supabaseAdmin
              .from('returns_exchanges')
              .update({ order_id: orderId })
              .eq('order_id', matchedDummy.id);
              
            if (errRelink) {
              addLog(`  ❌ Error al re-vincular reclamos: ${errRelink.message}`);
            } else {
              await supabaseAdmin.from('orders').delete().eq('id', matchedDummy.id);
              addLog(`  ✅ Pedido temporal eliminado con éxito y reclamos re-vinculados.`);
            }
          }
        }

        const sheetItems = [];
        for (let pIdx = 30; pIdx < row.length; pIdx += 4) {
          const prodName = (row[pIdx] || "").trim();
          const prodQtyRaw = (row[pIdx + 1] || "").trim();
          const prodPriceRaw = (row[pIdx + 2] || "").trim();

          if (!prodName || prodName === "0") continue;
          const qty = parseInt(prodQtyRaw.replace(/[^0-9.-]/g, ''), 10) || 0;
          const unitPrice = parseSpanishNumber(prodPriceRaw);
          if (qty <= 0) continue;
          if (isDiscountProductLine(prodName, unitPrice)) continue;

          const csvCleanName = cleanProductName(prodName);
          const matchedProd = dbProducts.find(p => 
            !p.is_outlet_unit && (
              cleanProductName(p.name) === csvCleanName || 
              (p.sku && cleanProductName(p.sku) === csvCleanName)
            )
          );

          sheetItems.push({
            order_id: orderId,
            product_id: matchedProd ? matchedProd.id : null,
            product_name: prodName,
            quantity: qty,
            unit_price: unitPrice,
            discount_percentage: 0,
            historical_unit_cost: 0
          });
        }

        if (sheetItems.length > 0) {
          const { error: errInsItems } = await supabaseAdmin
            .from('order_items')
            .insert(sheetItems);
          if (errInsItems) {
            addLog(`  ❌ Error al insertar artículos: ${errInsItems.message}`);
          } else {
            addLog(`  📦 Insertados ${sheetItems.length} artículos al pedido.`);
            totalItemsImported += sheetItems.length;
          }
        }

        if (dbOrderStatus === 'Entregado' || dbOrderStatus === 'Cancelado') {
          const deliveryStatus = dbOrderStatus === 'Entregado' ? 'entregado' : 'fallido';
          await supabaseAdmin
            .from('deliveries')
            .update({ status: deliveryStatus, delivery_date: initDelDate.toISOString() })
            .eq('order_id', orderId);
        }

        if (dbOrderStatus === 'Entregado' && orderCode.toUpperCase().startsWith("CAMB")) {
          const { data: matchedClaims } = await supabaseAdmin
            .from('returns_exchanges')
            .select('id')
            .or(`notes.ilike.%${orderCode}%,problem_explanation.ilike.%${orderCode}%,reason.ilike.%${orderCode}%`);
            
          if (matchedClaims && matchedClaims.length > 0) {
            for (const c of matchedClaims) {
              await supabaseAdmin
                .from('returns_exchanges')
                .update({ status: 'Completado' })
                .eq('id', c.id);
              addLog(`  ✅ Reclamo asociado ${c.id.substring(0,8)} actualizado a 'Completado' debido a entrega de ${orderCode}.`);
            }
          }
        }

        if (dbOrderStatus === 'Entregado' && (orderCode.toUpperCase().startsWith("CAMB") || orderCode.toUpperCase().startsWith("REC"))) {
          const detailMatch = rawDeliveryDetail.match(/^\d+\s*-\s*([A-Z0-9]+)\s*-\s*/i);
          let referencedCode = detailMatch ? detailMatch[1].toUpperCase() : null;
          if (!referencedCode) {
            const recMatch = rawDeliveryDetail.match(/REC\d+/i);
            if (recMatch) referencedCode = recMatch[0].toUpperCase();
          }
          if (!referencedCode) {
            const codeMatch = rawDeliveryDetail.match(/[A-Z]{2,4}\d+/i);
            if (codeMatch) {
              const matchedStr = codeMatch[0].toUpperCase();
              if (!matchedStr.startsWith("CAMB") && !matchedStr.startsWith("REC")) referencedCode = matchedStr;
            }
          }

          let claimsSheetRow = null;
          if (referencedCode) claimsSheetRow = claimsMap.get(referencedCode);
          if (!claimsSheetRow) claimsSheetRow = claimsMap.get(orderCode.toUpperCase());

          const searchCode = referencedCode || orderCode;
          const { data: matchedClaims } = await supabaseAdmin
            .from('returns_exchanges')
            .select('id, order_id')
            .or(`notes.ilike.%${searchCode}%,problem_explanation.ilike.%${searchCode}%,reason.ilike.%${searchCode}%`);

          if (matchedClaims && matchedClaims.length > 0) {
            for (const claim of matchedClaims) {
              const { data: currentOrderData } = await supabaseAdmin
                .from('orders')
                .select('id, legacy_code')
                .eq('id', claim.order_id)
                .single();

              const currentLegacyCode = currentOrderData?.legacy_code || "";
              if (currentLegacyCode.startsWith("ORIG-CAMB") || currentLegacyCode.startsWith("ORIG-REC") || currentLegacyCode === orderCode || currentLegacyCode.startsWith("ORIG-")) {
                let originalOrderCodeToSearch = null;
                if (claimsSheetRow) {
                  originalOrderCodeToSearch = (claimsSheetRow[3] || "").trim().toUpperCase();
                  if (originalOrderCodeToSearch.startsWith("CAMB") || originalOrderCodeToSearch.startsWith("ENC")) originalOrderCodeToSearch = null;
                }
                if (!originalOrderCodeToSearch && referencedCode && !referencedCode.startsWith("REC") && !referencedCode.startsWith("CAMB")) {
                  originalOrderCodeToSearch = referencedCode;
                }

                if (originalOrderCodeToSearch) {
                  const { data: origOrder } = await supabaseAdmin
                    .from('orders')
                    .select('id')
                    .eq('legacy_code', originalOrderCodeToSearch)
                    .limit(1);

                  let targetOrderId = null;
                  if (origOrder && origOrder.length > 0) {
                    targetOrderId = origOrder[0].id;
                    addLog(`  🔄 Vinculando reclamo ${claim.id.substring(0,8)} a pedido REAL: ${originalOrderCodeToSearch}`);
                  } else {
                    const dummyCode = originalOrderCodeToSearch.startsWith("ORIG-") ? originalOrderCodeToSearch : `ORIG-${originalOrderCodeToSearch}`;
                    const { data: existingDummy } = await supabaseAdmin
                      .from('orders')
                      .select('id')
                      .eq('legacy_code', dummyCode)
                      .limit(1);

                    if (existingDummy && existingDummy.length > 0) {
                      targetOrderId = existingDummy[0].id;
                    } else {
                      const { data: dummyOrder } = await supabaseAdmin
                        .from('orders')
                        .insert({
                          customer_name: rawClientName,
                          locality: rawLocality,
                          address: rawAddress,
                          google_maps_link: rawMapsLink,
                          freight_type: 'Regular',
                          status: 'Entregado',
                          total_amount: 0,
                          order_date: new Date().toISOString(),
                          initial_delivery_date: new Date().toISOString(),
                          max_delivery_date: new Date().toISOString(),
                          payment_status: 'Abonado',
                          channel: defaultChannel || 'web_organica',
                          legacy_code: dummyCode
                        })
                        .select('id')
                        .single();

                      if (dummyOrder) {
                        targetOrderId = dummyOrder.id;
                        await supabaseAdmin
                          .from('deliveries')
                          .update({ status: 'entregado' })
                          .eq('order_id', dummyOrder.id);
                      }
                    }
                  }

                  if (targetOrderId && targetOrderId !== claim.order_id) {
                    const oldOrderId = claim.order_id;
                    await supabaseAdmin
                      .from('returns_exchanges')
                      .update({ order_id: targetOrderId })
                      .eq('id', claim.id);
                    addLog(`  ✅ Reclamo re-vinculado con éxito.`);
                    if (currentLegacyCode.startsWith("ORIG-")) {
                      await supabaseAdmin.from('orders').delete().eq('id', oldOrderId);
                      addLog(`  🗑 Eliminado pedido temporal obsoleto: ${currentLegacyCode}`);
                    }
                  }
                }
              }
            }
          }
        }

      }

      addLog(`Pedido ${orderCode} procesado con éxito.`);
    }

    const supportAlerts=await flushAlerts();
    return NextResponse.json({
      success: true,
      supportAlerts,
      logs,
      warnings,
      totalImported,
      totalUpdated,
      updatedOrders: [...updatedOrders.values()].map(entry => ({ code: entry.code, changes: [...entry.changes] })),
      totalItemsImported,
      metrics: { loadMs, processMs: Date.now() - processStartedAt, totalMs: Date.now() - startedAt }
    });

  } catch (error: any) {
    console.error('[API Import Sheet] Error:', error);
    let errMsg = error?.message || String(error);
    if (errMsg.includes('<!DOCTYPE') || errMsg.includes('<html') || (errMsg.includes('Cloudflare') && errMsg.includes('Timeout'))) {
      errMsg = 'Error de conexión con la base de datos Supabase al procesar los pedidos (Cloudflare/Timeout). Intenta nuevamente.';
    }
    alertEntries.push({message:'❌ Error de importación: '+errMsg,context:{...alertContext}});
    const supportAlerts=await flushAlerts();
    return NextResponse.json({ error: errMsg, details: error?.message || null,supportAlerts }, { status: 500 });
  }
}
