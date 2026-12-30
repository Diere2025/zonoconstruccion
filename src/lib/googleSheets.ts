import { detectVolumeOrderCategory } from './orderCategory';
import {
  cancelledRowCells,
  cancellationMonthSerial,
  findCancelledTemplateRow,
  logisticsCancellationReason,
  logisticsCancellationReasons,
  missingCancelledFormulaColumns,
  scanCancelledArchiveRows
} from './cancelledOrderSheet';
import type { SheetCellValue } from './cancelledOrderSheet';
import { restoreSellerRowFormats } from './sellerSheetMaintenance';

interface ServiceAccountCredentials {
  type: string;
  project_id: string;
  private_key_id: string;
  private_key: string;
  client_email: string;
  client_id: string;
  auth_uri: string;
  token_uri: string;
}

let cachedToken: string | null = null;
let tokenExpiresAt = 0;
let tokenRequestInFlight: Promise<string> | null = null;

function base64UrlEncode(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function getCredentials(): ServiceAccountCredentials | null {
  // 1. Try raw JSON from environment variable
  const rawEnvJson = process.env.GOOGLE_SERVICE_ACCOUNT_KEY || process.env.GOOGLE_CREDENTIALS_JSON;
  if (rawEnvJson) {
    try {
      return JSON.parse(rawEnvJson);
    } catch (e) {
      console.error('[GoogleSheets] Failed to parse GOOGLE_SERVICE_ACCOUNT_KEY:', e);
    }
  }

  // 2. Try individual env vars
  if (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) {
    return {
      type: 'service_account',
      project_id: process.env.GOOGLE_PROJECT_ID || 'cargapedidoszono',
      private_key_id: '',
      private_key: process.env.GOOGLE_PRIVATE_KEY.replace(/\\n/g, '\n'),
      client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      client_id: '',
      auth_uri: 'https://accounts.google.com/o/oauth2/auth',
      token_uri: 'https://oauth2.googleapis.com/token'
    };
  }

  return null;
}

export async function getGoogleAccessToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && tokenExpiresAt > now + 60) {
    return cachedToken;
  }

  // Several sheet reads usually start together. Reuse the same OAuth request
  // instead of signing and exchanging one JWT per concurrent read.
  if (tokenRequestInFlight) {
    return tokenRequestInFlight;
  }

  tokenRequestInFlight = requestGoogleAccessToken(now);
  try {
    return await tokenRequestInFlight;
  } finally {
    tokenRequestInFlight = null;
  }
}

async function requestGoogleAccessToken(now: number): Promise<string> {

  const creds = getCredentials();
  if (!creds) {
    throw new Error('Google Service Account credentials not found (missing GOOGLE_SERVICE_ACCOUNT_KEY env var)');
  }

  const header = { alg: 'RS256', typ: 'JWT' };
  const claimSet = {
    iss: creds.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now
  };

  const encoder = new TextEncoder();
  const encHeader = base64UrlEncode(encoder.encode(JSON.stringify(header)));
  const encClaimSet = base64UrlEncode(encoder.encode(JSON.stringify(claimSet)));
  const signatureInput = `${encHeader}.${encClaimSet}`;

  const keyBuffer = pemToArrayBuffer(creds.private_key);
  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    keyBuffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const sigBuffer = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    cryptoKey,
    encoder.encode(signatureInput)
  );

  const signature = base64UrlEncode(sigBuffer);
  const jwt = `${signatureInput}.${signature}`;

  const bodyParams = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: jwt
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: bodyParams.toString()
  });

  const data = await res.json();
  if (data.access_token) {
    cachedToken = data.access_token;
    tokenExpiresAt = now + (data.expires_in || 3600);
    return data.access_token;
  }

  throw new Error(`OAuth2 token error: ${JSON.stringify(data)}`);
}

/**
 * Reads several ranges from the same spreadsheet in one Google Sheets request.
 * Results preserve the order of the requested ranges.
 */
export async function fetchSpreadsheetValueRanges(
  spreadsheetId: string,
  ranges: string[]
): Promise<string[][][]> {
  if (ranges.length === 0) return [];

  const token = await getGoogleAccessToken();
  const query = ranges
    .map((range) => `ranges=${encodeURIComponent(range)}`)
    .join('&');
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${query}&valueRenderOption=FORMATTED_VALUE`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`
    },
    cache: 'no-store'
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Google Sheets batch API error: ${res.status} ${errorText}`);
  }

  const json = await res.json();
  const valueRanges = Array.isArray(json.valueRanges) ? json.valueRanges : [];
  return ranges.map((_, index) => valueRanges[index]?.values || []);
}

export async function fetchSpreadsheetValues(
  spreadsheetId: string,
  range: string
): Promise<string[][]> {
  const token = await getGoogleAccessToken();
  const encodedRange = encodeURIComponent(range);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodedRange}?valueRenderOption=FORMATTED_VALUE`;

  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`
    },
    cache: 'no-store'
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Google Sheets API error: ${res.status} ${errorText}`);
  }

  const json = await res.json();
  return json.values || [];
}

export async function fetchSpreadsheetCsv(
  urlOrId: string,
  options?: { gid?: string | number; sheet?: string }
): Promise<string> {
  const token = await getGoogleAccessToken();
  let spreadsheetId = urlOrId.trim();
  let gid = options?.gid;
  let sheet = options?.sheet;

  if (urlOrId.includes('docs.google.com/spreadsheets/d/')) {
    const match = urlOrId.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
    if (match) {
      spreadsheetId = match[1];
    }
    try {
      const parsedUrl = new URL(urlOrId);
      if (gid === undefined && parsedUrl.searchParams.has('gid')) {
        gid = parsedUrl.searchParams.get('gid')!;
      }
      if (sheet === undefined && parsedUrl.searchParams.has('sheet')) {
        sheet = parsedUrl.searchParams.get('sheet')!;
      }
    } catch {
      // Not a full URL with scheme, continue
    }
  }

  let fetchUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv`;
  if (gid !== undefined && gid !== null && gid !== '') {
    fetchUrl += `&gid=${gid}`;
  }
  if (sheet) {
    fetchUrl += `&sheet=${encodeURIComponent(sheet)}`;
  }

  const res = await fetch(fetchUrl, {
    headers: {
      Authorization: `Bearer ${token}`
    },
    cache: 'no-store'
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Google Sheets fetch error (${res.status}): ${errorText}`);
  }

  return await res.text();
}

export interface SheetOrderItem {
  name: string;
  sku?: string;
  quantity: number;
  unitPrice: number;
}

export interface SheetOrderPayload {
  deliveryDate?: string;
  orderDate?: string;
  maxDeliveryDate?: string;
  clientName: string;
  phonePrimary?: string;
  phoneSecondary?: string;
  whaticketLink?: string;
  source?: string;
  deliveryNotes?: string;
  medium?: string;
  sellerName?: string;
  status?: string;
  locality?: string;
  address?: string;
  mapsLink?: string;
  category?: string;
  paymentMethod?: string;
  identification?: string;
  paymentStatus?: string;
  depositOrPaidAmount?: number;
  freightType?: string;
  freightCost?: number;
  items?: SheetOrderItem[];
  withoutCollection?: boolean;
}

/** Keep old browser payloads compatible with the renamed payment method. */
export function normalizePaymentMethodForSheet(name?: string | null, hasIva = false): string {
  const value = (name || '').trim();
  if (hasIva && /^(contado|efectivo\s*\/\s*transferencia|transferencia(?:\s*\(0%\))?)$/i.test(value)) {
    return 'Transferencia (IVA 21%)';
  }
  return /^efectivo\s*\/\s*transferencia$/i.test(value) ? 'Contado' : value;
}

const VALID_SHEET_CATEGORIES = [
  'MEP',
  'LATEX',
  'ROLLO MEMBRANA',
  'TANQUES',
  'BIODIGESTOR',
  'BASE',
  'OTRO',
  'ESCALERAS',
  'COLOMBRARO',
  'HERRAMIENTAS ELÉCTRICAS',
  'TERMOTANQUES',
  'INSTALACIÓN BIOFORT'
];

function normalizeCategoryForSheet(cat?: string | null, items: SheetOrderItem[] = []): string {
  const priority = detectVolumeOrderCategory(items);
  if (priority) return priority;
  if (!cat) return 'OTRO';
  const c = cat.toUpperCase().trim();
  if (VALID_SHEET_CATEGORIES.includes(c)) return c;
  if (c.includes('TERMO')) return 'TERMOTANQUES';
  if (c.includes('INSTALACI')) return 'INSTALACIÓN BIOFORT';
  if (/\bBIO/.test(c)) return 'BIODIGESTOR';
  if (c.includes('BASE')) return 'BASE';
  if (c.includes('TANQUE')) return 'TANQUES';
  if (c.includes('ROLLO') || c.includes('ASFALT') || c.includes('MEMBRANA')) return 'ROLLO MEMBRANA';
  if (c.includes('LATEX') || c.includes('LÁTEX') || c.includes('PINTUR')) return 'LATEX';
  if (c.includes('MEP')) return 'MEP';
  if (c.includes('ESCALERA')) return 'ESCALERAS';
  if (c.includes('COLOMBRARO')) return 'COLOMBRARO';
  if (c.includes('HERRAMIENT') || c.includes('ELECTR') || c.includes('ELÉCTR')) return 'HERRAMIENTAS ELÉCTRICAS';
  return 'OTRO';
}

function normalizeFreightForSheet(freight?: string | null): string {
  if (!freight) return '⚪ Flete Regular';
  const f = freight.toLowerCase();
  if (f.includes('express') || f.includes('🟢')) return '🟢 Flete Express';
  if (f.includes('particular') || f.includes('🟡')) return '🟡 Flete Día Particular';
  if (f.includes('zonal') || f.includes('🔵') || f.includes('plata') || f.includes('caba') || f.includes('zárate') || f.includes('zarate') || f.includes('escobar') || f.includes('cañuelas') || f.includes('varela') || f.includes('pilar') || f.includes('microcentro')) {
    return '🔵 Flete Zonal';
  }
  return '⚪ Flete Regular';
}

export { normalizeProductNameForSheet, VALID_SHEET_PRODUCTS } from './sheetProducts';
import { normalizeProductNameForSheet } from './sheetProducts';

export function buildSheetOrderItems(
  orderItems: Array<{
    id?: string;
    name?: string;
    product_name?: string;
    sku?: string;
    quantity?: number;
    customPrice?: number;
    unit_price?: number;
    price?: number;
    basePrice?: number;
    discountType?: 'percentage' | 'fixed';
    discountValue?: number;
    isIncludedInKit?: boolean;
    bundleParentId?: string;
    is_outlet_unit?: boolean; outlet_snapshot?: unknown;
  }>,
  orderDiscountAmount: number = 0,
  productsCatalog?: Array<{ id: string; price: number; name?: string; sku?: string }>
): SheetOrderItem[] {
  if (!orderItems || orderItems.length === 0) {
    return [];
  }

  const resultItems: SheetOrderItem[] = [];
  let totalDiscount = Math.max(0, orderDiscountAmount || 0);

  // Los renglones históricos de descuento se normalizan como un único ajuste
  // al final. El resto de los productos conserva su precio de lista.
  for (const item of orderItems) {
    if(item.is_outlet_unit||item.outlet_snapshot) continue;
    const rawName = item.product_name || item.name || '';
    const rawSku = item.sku || '';
    const currentPrice = item.customPrice !== undefined ? item.customPrice : (item.unit_price !== undefined ? item.unit_price : 0);
    const isExplicitDiscount = rawName.toLowerCase().includes('descuento') ||
      rawSku.toLowerCase().includes('descuento') ||
      rawName.toLowerCase().includes('bonificaci') ||
      rawSku.toLowerCase().includes('bonificaci') ||
      currentPrice < 0;
    if (isExplicitDiscount) {
      totalDiscount += Math.abs(currentPrice) * Math.max(1, item.quantity || 1);
    }
  }

  // Detectar si el pedido contiene un Kit de Instalación
  const hasInstallationKit = orderItems.some(item => {
    const rawName = item.product_name || item.name || '';
    const rawSku = item.sku || '';
    const nameLower = rawName.toLowerCase();
    const skuLower = rawSku.toLowerCase();
    const isExplicitDiscount = nameLower.includes('descuento') ||
                               skuLower.includes('descuento') ||
                               nameLower.includes('bonificaci') ||
                               skuLower.includes('bonificaci');
    if (isExplicitDiscount) return false;
    return nameLower.includes('kit instalaci') ||
           nameLower.includes('kit de instalaci') ||
           skuLower.includes('kit instalaci') ||
           skuLower.includes('kit de instalaci') ||
           (nameLower.startsWith('kit ') && !nameLower.includes('herramienta'));
  });

  for (const item of orderItems) {
    const rawName = item.product_name || item.name || '';
    let rawSku = item.sku || '';

    // Resolver producto del catálogo usando product_id, id, sku o nombre
    const prodId = (item as any).product_id || item.id;
    const catalogProduct = (productsCatalog && productsCatalog.length > 0)
      ? productsCatalog.find(p => (prodId && p.id === prodId) || (rawSku && p.sku === rawSku) || (rawName && p.name === rawName))
      : undefined;

    // Si falta SKU o es automático AUTO-*, adoptar el SKU del catálogo
    if ((!rawSku || rawSku.startsWith('AUTO-')) && catalogProduct?.sku && !catalogProduct.sku.startsWith('AUTO-')) {
      rawSku = catalogProduct.sku;
    }

    const nameLower = rawName.toLowerCase();
    const skuLower = rawSku.toLowerCase();
    const qty = item.quantity || 1;
    const currentPrice = item.customPrice !== undefined ? item.customPrice : (item.unit_price !== undefined ? item.unit_price : 0);

    if(item.is_outlet_unit||item.outlet_snapshot){resultItems.push({name:rawName,sku:rawSku||undefined,quantity:qty,unitPrice:currentPrice});continue;}
    const isExplicitDiscount = nameLower.includes('descuento') || 
                               skuLower.includes('descuento') || 
                               nameLower.includes('bonificaci') || 
                               skuLower.includes('bonificaci') ||
                               currentPrice < 0;

    if (isExplicitDiscount) {
      // Se agrega una sola línea consolidada después de todos los productos.
      continue;
    }

    // Verificar si es un ítem incluido en un Kit de Instalación o producto bonificado a $0
    const isKitProduct = (nameLower.includes('kit instalaci') || nameLower.includes('kit de instalaci') || (nameLower.includes('kit') && nameLower.includes('instalaci'))) && !isExplicitDiscount;
    const isIncludedInKitOrZero = !isKitProduct && (
      Boolean(item.isIncludedInKit) ||
      Boolean(item.bundleParentId) ||
      currentPrice === 0 ||
      (hasInstallationKit && (item.basePrice === 0 || currentPrice === 0))
    );

    if (isIncludedInKitOrZero) {
      // En pedidos de instalaciones, los productos incluidos en el kit básico salen en $0
      // sin generar diferencias de precio de lista ni descuentos mayoristas.
      resultItems.push({
        name: normalizeProductNameForSheet(rawName, rawSku),
        sku: rawSku || undefined,
        quantity: qty,
        unitPrice: 0
      });
      continue;
    }

    // Con descuento general/mayorista, la planilla debe mostrar el precio de
    // lista y el ajuste por separado. Los descuentos propios de un producto o
    // combo siguen usando su precio neto cuando no hay descuento de pedido.
    let effectivePrice = currentPrice;
    if (totalDiscount > 0) {
      effectivePrice = item.basePrice ?? catalogProduct?.price ?? item.price ?? currentPrice;
      // If the sheet shows list price, include the item's own reduction in the
      // single fixed adjustment so its final total still matches the ERP order.
      totalDiscount += Math.max(0, effectivePrice - currentPrice) * qty;
    }
    if (effectivePrice === 0 && item.customPrice === undefined && item.unit_price === undefined) {
      effectivePrice = item.price ?? item.basePrice ?? catalogProduct?.price ?? 0;
    }
    resultItems.push({
      name: normalizeProductNameForSheet(rawName, rawSku),
      sku: rawSku || undefined,
      quantity: qty,
      unitPrice: Math.max(0, effectivePrice)
    });
  }

  if (totalDiscount > 0) {
    resultItems.push({
      name: 'Descuento Compra Mayorista',
      sku: 'DESCUENTO',
      quantity: 1,
      unitPrice: -Math.round(totalDiscount * 100) / 100
    });
  }

  return resultItems;
}

export function normalizeSellerNameForSheet(sellerName?: string | null): string {
  if (!sellerName) return '';
  const trimmed = sellerName.trim();
  if (/^jazm[ií]n(\s+s[aá]nchez)?$/i.test(trimmed)) {
    return 'Jazmin Sanchez';
  }
  if (/^ludmila(\s+krenz)?$/i.test(trimmed)) {
    return 'Ludmila Krenz';
  }
  if (/^facundo(\s+paz)?$/i.test(trimmed)) {
    return 'Facundo Paz';
  }
  if (/^diego(\s+b[oó]veda)?$/i.test(trimmed)) {
    return 'Diego Bóveda';
  }
  return trimmed;
}

export function normalizeLocalityForSheet(locality?: string | null): string {
  if (!locality) return '';
  const trimmed = locality.trim();
  const lower = trimmed.toLowerCase();

  // Mapeos canónicos para coincidir exactamente con el desplegable DATABASE!P:P de la planilla
  if (lower === 'caballito') return 'Caballito (CABA)';
  if (lower === 'palermo') return 'Palermo (CABA)';
  if (lower === 'belgrano') return 'Belgrano (CABA)';
  if (lower === 'flores') return 'Flores (CABA)';
  if (lower === 'villa urquiza') return 'Villa Urquiza (CABA)';
  if (lower === 'recoleta') return 'Recoleta (CABA)';
  if (lower === 'devoto' || lower === 'villa devoto') return 'Villa Devoto (CABA)';
  if (lower === 'san telmo') return 'San Telmo (CABA)';
  if (lower === 'la plata centro') return 'La Plata';

  return trimmed;
}

const SPREADSHEET_DEFAULT_PREFIX: Record<string, string> = {
  '1ccs1yPtwSSUf6dcA5XpxhpvPaWmHfJ0zsCfyJvEBvtg': 'DB',
  '16DPcJEdrTMYvNSaUKQo9ODKClqe1VHLlKOX6O_sELRw': 'JS',
  '1tp10RNH7z5VpWL9eVmofpOVrB2HzEpfbSEc1ngKO9_8': 'LK',
  '1c0iswWt2GAv8NhXfNgIlaOul9wanpZHaeMFeN2Pr0ns': 'AQ-FP'
};

const PRODUCT_SLOT_RANGES: [string, string][] = [
  ['AE', 'AG'],
  ['AI', 'AK'],
  ['AM', 'AO'],
  ['AQ', 'AS'],
  ['AU', 'AW'],
  ['AY', 'BA'],
  ['BC', 'BE'],
  ['BG', 'BI'],
  ['BK', 'BM'],
  ['BO', 'BQ'],
  ['BS', 'BU'],
  ['BW', 'BY']
];

export const CENTRAL_ORDERS_SHEET = {
  spreadsheetId: '1nz545_xNUgdI2LMAGIDCjh6Qs8-vUDHdynzj7jU2wm0',
  sheetName: 'Central pedidos',
  codeColumn: 'B',
  columnOffset: 0
};

export const DELIVERIES_CURRENT_SHEET = {
  spreadsheetId: '1mESHu4klY3N1XBXVgFT_Q7ZwlLtiA8GTi5NCCFFboZs',
  // Los pedidos recién creados ingresan en "Vendedores". El resto se conserva
  // para que las modificaciones posteriores encuentren el pedido luego del ruteo.
  sheetNames: ['Vendedores', 'Nuevos', 'Pend', 'Entregando', 'EntProd', 'SinStock/o pasar dia', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6'],
  codeColumn: 'A',
  // Entregas Actual omite la primera columna de las planillas de pedidos.
  columnOffset: -1
};

const LOGISTICS_CANCELLED_SHEET = {
  spreadsheetId: '1TYeIyGbDleed1bTJyhuaxcM97KMbNbL--1OswOppROg',
  sheetName: 'Cancelados',
  codeColumn: 'D'
};

/** Cache the lookup for one import run, without sharing stale data across runs. */
export function createLogisticsCancellationReasonLookup() {
  let reasons: Promise<Map<string, string>> | undefined;
  return async (code: string): Promise<string> => {
    reasons ??= fetchSpreadsheetValues(LOGISTICS_CANCELLED_SHEET.spreadsheetId, "'Cancelados'!B2:D")
      .then(logisticsCancellationReasons);
    return logisticsCancellationReason(await reasons, code);
  };
}

export interface OperationalSheetSyncResult {
  archived?: boolean;
  success: boolean;
  sheetName?: string;
  rowNumber?: number;
  message?: string;
}

export interface OperationalSheetsSyncResult {
  central: OperationalSheetSyncResult;
  deliveriesCurrent: OperationalSheetSyncResult;
}

export interface RemovedOrderSheetResult {
  success: boolean;
  sheetName: string;
  clearedRows: number[];
  message?: string;
}

export interface RemovedOrderSheetsResult {
  success: boolean;
  seller: RemovedOrderSheetResult;
  central: RemovedOrderSheetResult;
  deliveriesCurrent: RemovedOrderSheetResult[];
}

function shiftColumn(column: string, offset: number): string {
  let value = columnToNumber(column);
  value += offset;
  if (value < 1) throw new Error(`Desplazamiento inválido para la columna ${column}`);

  let result = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    value = Math.floor((value - 1) / 26);
  }
  return result;
}

function columnToNumber(column: string): number {
  let value = 0;
  for (const char of column) {
    value = value * 26 + char.charCodeAt(0) - 64;
  }
  return value;
}

function makeRange(sheetName: string, startColumn: string, endColumn: string, rowNumber: number, columnOffset: number): string {
  return `'${sheetName}'!${shiftColumn(startColumn, columnOffset)}${rowNumber}:${shiftColumn(endColumn, columnOffset)}${rowNumber}`;
}

const CALCULATED_COLUMNS = ['Z', 'AC', 'AD', 'AH', 'AL', 'AP', 'AT', 'AX', 'BB', 'BF', 'BJ', 'BN', 'BR', 'BV', 'BZ'];

/** Amplía sólo cuando el alta necesita filas fuera de la grilla existente. */
export async function ensureOrderSheetRowCapacity(
  spreadsheetId: string,
  sheetName: string,
  rowNumbers: number[],
  columnOffset: number,
  token: string
): Promise<void> {
  if (!rowNumbers.length) return;
  if (rowNumbers.some(row => !Number.isSafeInteger(row) || row < 2)) {
    throw new Error('Las filas de pedidos deben ser enteros mayores o iguales a 2');
  }
  const headers = { Authorization: `Bearer ${token}` };
  const metadata = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`,
    { headers, cache: 'no-store' }
  );
  if (!metadata.ok) throw new Error(`No se pudo verificar la capacidad de ${sheetName} (${metadata.status})`);
  const properties = (await metadata.json()).sheets?.find(
    (sheet: { properties: { title: string } }) => sheet.properties.title === sheetName
  )?.properties;
  if (!properties) throw new Error(`No se encontró la hoja ${sheetName}`);
  const { sheetId, gridProperties } = properties;
  const { rowCount, columnCount } = gridProperties;
  const requiredRow = Math.max(...rowNumbers);
  if (requiredRow <= rowCount) return;
  if (!Number.isSafeInteger(rowCount) || rowCount < 2 || !Number.isSafeInteger(columnCount) || columnCount < 1) {
    throw new Error(`La grilla de ${sheetName} no tiene una fila plantilla válida`);
  }

  // Leer una pequeña cola de filas permite conservar las fórmulas propias de
  // cada planilla incluso si la última fila plantilla está vacía.
  const firstTemplateRow = Math.max(2, rowCount - 19);
  const escapedName = sheetName.replace(/'/g, "''");
  const firstColumn = shiftColumn('Z', columnOffset);
  const lastColumn = shiftColumn('BZ', columnOffset);
  const templateRange = `'${escapedName}'!${firstColumn}${firstTemplateRow}:${lastColumn}${rowCount}`;
  const template = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(templateRange)}?valueRenderOption=FORMULA`,
    { headers, cache: 'no-store' }
  );
  if (!template.ok) throw new Error(`No se pudo leer la plantilla de ${sheetName} (${template.status})`);
  const templateRows: string[][] = (await template.json()).values || [];
  const addedRows = Math.max(100, requiredRow - rowCount);
  const destination = {
    sheetId, startRowIndex: rowCount, endRowIndex: rowCount + addedRows,
    startColumnIndex: 0, endColumnIndex: columnCount
  };
  const source = { ...destination, startRowIndex: rowCount - 1, endRowIndex: rowCount };
  const requests: unknown[] = [
    { appendDimension: { sheetId, dimension: 'ROWS', length: addedRows } },
    { copyPaste: { source, destination, pasteType: 'PASTE_FORMAT' } },
    { copyPaste: { source, destination, pasteType: 'PASTE_DATA_VALIDATION' } }
  ];
  for (const baseColumn of CALCULATED_COLUMNS) {
    const column = columnToNumber(shiftColumn(baseColumn, columnOffset)) - 1;
    if (column >= columnCount) continue;
    const templateColumn = column + 1 - columnToNumber(firstColumn);
    let hasFormula = false;
    for (let index = templateRows.length - 1; index >= 0; index--) {
      const value = templateRows[index]?.[templateColumn];
      if (typeof value !== 'string' || !value.startsWith('=')) continue;
      hasFormula = true;
      // Una fórmula matricial pertenece a su celda de origen, no a cada fila.
      if (/\bARRAYFORMULA\s*\(/i.test(value)) break;
      requests.push({ copyPaste: {
        source: { ...source, startRowIndex: firstTemplateRow + index - 1,
          endRowIndex: firstTemplateRow + index, startColumnIndex: column, endColumnIndex: column + 1 },
        destination: { ...destination, startColumnIndex: column, endColumnIndex: column + 1 },
        pasteType: 'PASTE_FORMULA'
      } });
      break;
    }
    if (!hasFormula) {
      // Si la cola plantilla no tiene fórmulas, usar los mismos cálculos que
      // la reparación de filas de vendedores. repeatCell ajusta referencias.
      requests.push({ repeatCell: {
        range: { ...destination, startColumnIndex: column, endColumnIndex: column + 1 },
        cell: { userEnteredValue: { formulaValue: buildCalculatedFormula(baseColumn, rowCount + 1, columnOffset) } },
        fields: 'userEnteredValue'
      } });
    }
  }
  // Nunca se copian valores: los códigos, clientes y pagos anteriores quedan
  // intactos. Sheets ajusta las referencias relativas de las fórmulas copiadas.
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests })
  });
  if (!response.ok) {
    throw new Error(`No se pudieron agregar filas a ${sheetName} (${response.status}): ${await response.text()}`);
  }
}

function buildCalculatedFormula(baseColumn: string, rowNumber: number, columnOffset: number): string {
  const column = shiftColumn(baseColumn, columnOffset);
  if (baseColumn === 'Z') {
    return `=IF(${shiftColumn('V', columnOffset)}${rowNumber}="";0;${shiftColumn('AC', columnOffset)}${rowNumber}*VLOOKUP(${shiftColumn('V', columnOffset)}${rowNumber};'BD Recargos'!$A:$B;2;FALSE))`;
  }
  if (baseColumn === 'AC') {
    return `=${['AH', 'AL', 'AP', 'AT', 'AX', 'BB', 'BF', 'BJ', 'BN', 'BR', 'BV', 'BZ'].map(item => `${shiftColumn(item, columnOffset)}${rowNumber}`).join('+')}`;
  }
  if (baseColumn === 'AD') {
    return `=${shiftColumn('AC', columnOffset)}${rowNumber}+${shiftColumn('Z', columnOffset)}${rowNumber}-${shiftColumn('Y', columnOffset)}${rowNumber}+${shiftColumn('AB', columnOffset)}${rowNumber}`;
  }
  return `=${shiftColumn(column, -2)}${rowNumber}*${shiftColumn(column, -1)}${rowNumber}`;
}

async function restoreMissingCalculatedFormulas(
  spreadsheetId: string,
  sheetName: string,
  rowNumber: number,
  columnOffset: number,
  token: string
): Promise<void> {
  const firstColumn = shiftColumn('Z', columnOffset);
  const lastColumn = shiftColumn('BZ', columnOffset);
  const encodedRange = encodeURIComponent(`'${sheetName}'!${firstColumn}${rowNumber}:${lastColumn}${rowNumber}`);
  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodedRange}?valueRenderOption=FORMULA`,
    { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }
  );
  if (!response.ok) {
    throw new Error(`No se pudieron verificar fórmulas (${response.status})`);
  }

  const data = await response.json();
  const currentValues: string[] = data.values?.[0] || [];
  const firstColumnNumber = columnToNumber(firstColumn);
  const missingFormulas = CALCULATED_COLUMNS.flatMap(baseColumn => {
    const targetColumn = shiftColumn(baseColumn, columnOffset);
    const currentValue = currentValues[columnToNumber(targetColumn) - firstColumnNumber];
    if (typeof currentValue === 'string' && currentValue.startsWith('=')) return [];
    return [{
      range: `'${sheetName}'!${targetColumn}${rowNumber}`,
      values: [[buildCalculatedFormula(baseColumn, rowNumber, columnOffset)]]
    }];
  });

  if (missingFormulas.length === 0) return;
  const restoreResponse = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: missingFormulas })
  });
  if (!restoreResponse.ok) {
    throw new Error(`No se pudieron restaurar fórmulas (${restoreResponse.status})`);
  }
}

function assertOnlyDataCellsAreWritten(
  batchData: Array<{ range: string }>,
  columnOffset: number
): void {
  for (const update of batchData) {
    const columns = update.range.match(/!([A-Z]+)\d+(?::([A-Z]+)\d+)?$/);
    if (!columns) continue;
    const start = columnToNumber(columns[1]);
    const end = columnToNumber(columns[2] || columns[1]);
    const formulaColumn = CALCULATED_COLUMNS
      .map(column => columnToNumber(shiftColumn(column, columnOffset)))
      .find(column => column >= start && column <= end);
    if (formulaColumn !== undefined) {
      throw new Error(`La actualización intentó escribir una columna calculada (${update.range})`);
    }
  }
}

function buildOrderUpdateBatchData(
  sheetName: string,
  rowNumber: number,
  order: SheetOrderPayload,
  _logisticsObservation: string | undefined,
  columnOffset: number,
  statusOverride?: string | null
): Array<{ range: string; values: unknown[][] }> {
  const formattedDeliveryDate = formatDateForSheet(order.deliveryDate);
  const formattedOrderDate = formatDateForSheet(order.orderDate);
  const formattedMaxDeliveryDate = formatDateForSheet(order.maxDeliveryDate);
  let cleanNotes = (order.deliveryNotes || '').trim();
  cleanNotes = cleanNotes.replace(/(?:Cobrar al entregar|Saldo al entregar|Seña:)[^/]+/gi, '').trim();
  cleanNotes = cleanNotes.replace(/^[\/\-\s]+|[\/\-\s]+$/g, '').trim();

  // Las observaciones para logística son únicamente para Telegram; no se agregan a las notas de la planilla.

  const batchData: Array<{ range: string; values: unknown[][] }> = [
    { range: makeRange(sheetName, 'C', 'E', rowNumber, columnOffset), values: [[formattedDeliveryDate, formattedOrderDate, formattedMaxDeliveryDate]] },
    { range: makeRange(sheetName, 'F', 'H', rowNumber, columnOffset), values: [[order.clientName || '', order.phonePrimary || '', order.phoneSecondary || '']] },
    { range: makeRange(sheetName, 'I', 'K', rowNumber, columnOffset), values: [[order.whaticketLink || '', order.source || 'Publicidad Meta', cleanNotes]] },
    { range: makeRange(sheetName, 'L', 'M', rowNumber, columnOffset), values: [[order.medium || '', normalizeSellerNameForSheet(order.sellerName)]] }
  ];

  if (columnOffset === -1 || statusOverride === null) {
    // Entregas Actual: no sobreescribe la columna P (estado logístico de entrega propio de la hoja)
    batchData.push({
      range: makeRange(sheetName, 'R', 'T', rowNumber, columnOffset),
      values: [[normalizeLocalityForSheet(order.locality), order.address || '', order.mapsLink || '']]
    });
  } else {
    // Central pedidos / Vendedora: columna Q es el estado de ruteo/entrega
    batchData.push({
      range: makeRange(sheetName, 'Q', 'T', rowNumber, columnOffset),
      values: [[statusOverride || 'Modificado', normalizeLocalityForSheet(order.locality), order.address || '', order.mapsLink || '']]
    });
  }

  batchData.push(
    { range: makeRange(sheetName, 'U', 'W', rowNumber, columnOffset), values: [[normalizeCategoryForSheet(order.category, order.items), normalizePaymentMethodForSheet(order.paymentMethod), order.identification || '']] },
    { range: makeRange(sheetName, 'X', 'Y', rowNumber, columnOffset), values: [order.withoutCollection ? ['', ''] : [order.paymentStatus || 'No Abonado', order.depositOrPaidAmount ?? 0]] },
    { range: makeRange(sheetName, 'AA', 'AB', rowNumber, columnOffset), values: [[normalizeFreightForSheet(order.freightType), order.freightCost ?? 0]] }
  );

  const items = order.items || [];
  for (let i = 0; i < PRODUCT_SLOT_RANGES.length; i++) {
    const [startColumn, endColumn] = PRODUCT_SLOT_RANGES[i];
    const item = items[i];
    batchData.push({
      range: makeRange(sheetName, startColumn, endColumn, rowNumber, columnOffset),
      values: [item
        ? [normalizeProductNameForSheet(item.name, item.sku), item.quantity || 1, order.withoutCollection ? '' : item.unitPrice || 0]
        : ['', '', '']]
    });
  }
  return batchData;
}

async function findOrderRowsInSheet(
  spreadsheetId: string,
  sheetName: string,
  codeColumn: string,
  legacyCode: string
): Promise<Array<{ rowNumber: number; code: string }>> {
  const rows = await fetchSpreadsheetValues(spreadsheetId, `'${sheetName}'!${codeColumn}2:${codeColumn}`);
  const codesToSearch = legacyCode.split(/[\/,]/).map(code => code.trim().toUpperCase()).filter(Boolean);
  const matches = new Map<string, { rowNumber: number; code: string }>();
  for (let index = 0; index < rows.length; index++) {
    const currentCode = (rows[index]?.[0] || '').trim().toUpperCase();
    if (codesToSearch.includes(currentCode) && !matches.has(currentCode)) {
      matches.set(currentCode, { rowNumber: index + 2, code: currentCode });
    }
  }
  return codesToSearch.flatMap(code => {
    const match = matches.get(code);
    return match ? [match] : [];
  });
}

function orderInputRangesToClear(
  sheetName: string,
  rowNumber: number,
  columnOffset: number,
  options: { preserveCode: boolean; clearSellerStatus?: boolean }
): string[] {
  const ranges: string[] = [];
  if (!options.preserveCode) {
    ranges.push(makeRange(sheetName, 'B', 'B', rowNumber, columnOffset));
  }
  if (options.clearSellerStatus) {
    ranges.push(`'${sheetName}'!A${rowNumber}`);
  }
  ranges.push(
    makeRange(sheetName, 'C', 'Y', rowNumber, columnOffset),
    makeRange(sheetName, 'AA', 'AB', rowNumber, columnOffset),
    ...PRODUCT_SLOT_RANGES.map(([startColumn, endColumn]) =>
      makeRange(sheetName, startColumn, endColumn, rowNumber, columnOffset)
    )
  );
  return ranges;
}

async function clearOrderFromSheet(
  spreadsheetId: string,
  sheetName: string,
  codeColumn: string,
  columnOffset: number,
  legacyCode: string,
  options: { preserveCode: boolean; clearSellerStatus?: boolean }
): Promise<RemovedOrderSheetResult> {
  try {
    const targets = await findOrderRowsInSheet(spreadsheetId, sheetName, codeColumn, legacyCode);
    if (targets.length === 0) {
      return { success: true, sheetName, clearedRows: [] };
    }

    const token = await getGoogleAccessToken();
    const ranges = targets.flatMap(target =>
      orderInputRangesToClear(sheetName, target.rowNumber, columnOffset, options)
    );
    const response = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchClear`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ranges })
      }
    );
    if (!response.ok) {
      throw new Error(`Google Sheets respondió ${response.status}: ${await response.text()}`);
    }
    return {
      success: true,
      sheetName,
      clearedRows: targets.map(target => target.rowNumber)
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Error desconocido';
    console.error(`[GoogleSheets] No se pudo limpiar ${legacyCode} de ${sheetName}:`, error);
    return { success: false, sheetName, clearedRows: [], message: detail };
  }
}

/**
 * Revierte las filas generadas por un pedido de prueba sin borrar fórmulas ni
 * el código preasignado de la planilla del vendedor. En las planillas
 * operativas sí limpia el código para que la fila vuelva a quedar disponible.
 */
export async function removeTestOrderFromSheets(
  sellerId: string,
  legacyCode: string
): Promise<RemovedOrderSheetsResult> {
  const sellerConfig = SELLER_SHEET_CONFIG[sellerId];
  const seller = sellerConfig?.enabled
    ? await clearOrderFromSheet(
        sellerConfig.spreadsheetId,
        sellerConfig.sheetName,
        'B',
        0,
        legacyCode,
        { preserveCode: true, clearSellerStatus: true }
      )
    : {
        success: false,
        sheetName: 'Planilla del vendedor',
        clearedRows: [],
        message: 'El vendedor no tiene una planilla habilitada'
      };

  const central = await clearOrderFromSheet(
    CENTRAL_ORDERS_SHEET.spreadsheetId,
    CENTRAL_ORDERS_SHEET.sheetName,
    CENTRAL_ORDERS_SHEET.codeColumn,
    CENTRAL_ORDERS_SHEET.columnOffset,
    legacyCode,
    { preserveCode: false }
  );

  const deliveriesCurrent = await Promise.all(
    DELIVERIES_CURRENT_SHEET.sheetNames.map(sheetName =>
      clearOrderFromSheet(
        DELIVERIES_CURRENT_SHEET.spreadsheetId,
        sheetName,
        DELIVERIES_CURRENT_SHEET.codeColumn,
        DELIVERIES_CURRENT_SHEET.columnOffset,
        legacyCode,
        { preserveCode: false }
      )
    )
  );

  return {
    success: seller.success && central.success && deliveriesCurrent.every(result => result.success),
    seller,
    central,
    deliveriesCurrent
  };
}

function splitOrderItemsForRows(order: SheetOrderPayload, rowCount: number): SheetOrderItem[][] {
  const items = order.items || [];
  const maxItems = rowCount * PRODUCT_SLOT_RANGES.length;
  if (items.length > maxItems) {
    throw new Error(`El pedido tiene ${items.length} productos y las ${rowCount} filas disponibles admiten ${maxItems}`);
  }
  return Array.from(
    { length: rowCount },
    (_, index) => items.slice(index * PRODUCT_SLOT_RANGES.length, (index + 1) * PRODUCT_SLOT_RANGES.length)
  );
}

async function updateOrderInOperationalSheet(
  spreadsheetId: string,
  sheetName: string,
  codeColumn: string,
  columnOffset: number,
  legacyCode: string,
  order: SheetOrderPayload,
  logisticsObservation?: string,
  statusOverride?: string | null,
  deliveryStatusOverride?: string
): Promise<OperationalSheetSyncResult> {
  try {
    const targets = await findOrderRowsInSheet(spreadsheetId, sheetName, codeColumn, legacyCode);
    if (targets.length === 0) {
      return { success: false, sheetName, message: `No se encontró el pedido ${legacyCode} en la hoja ${sheetName}` };
    }

    const token = await getGoogleAccessToken();
    const itemChunks = splitOrderItemsForRows(order, targets.length);
    const batchData = targets.flatMap((target, index) => {
      const orderForRow = { ...order, category: normalizeCategoryForSheet(order.category, order.items), items: itemChunks[index] };
      const data = buildOrderUpdateBatchData(sheetName, target.rowNumber, orderForRow, logisticsObservation, columnOffset, statusOverride);
      if (deliveryStatusOverride && columnOffset === -1) {
        data.push({ range: makeRange(sheetName, 'Q', 'Q', target.rowNumber, columnOffset), values: [[deliveryStatusOverride]] });
      }
      return data;
    });
    await Promise.all(targets.map(target =>
      restoreMissingCalculatedFormulas(spreadsheetId, sheetName, target.rowNumber, columnOffset, token)
    ));
    assertOnlyDataCellsAreWritten(batchData, columnOffset);
    const updateRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: batchData
      })
    });
    if (!updateRes.ok) {
      throw new Error(`Google Sheets respondió ${updateRes.status}`);
    }
    return { success: true, sheetName, rowNumber: targets[0].rowNumber };
  } catch (error) {
    console.error(`[GoogleSheets] No se pudo sincronizar ${sheetName}:`, error);
    return { success: false, sheetName, message: `No se pudo actualizar ${sheetName} (sin acceso o error de Google Sheets)` };
  }
}

export async function syncOrderModificationToOperationalSheets(
  legacyCode: string,
  order: SheetOrderPayload,
  logisticsObservation?: string,
  delivered = false
): Promise<OperationalSheetsSyncResult> {
  const codes = [...new Set(legacyCode.split(/[/,]/).map(code => code.trim().toUpperCase()).filter(Boolean))];
  const chunks = splitOrderItemsForRows(order, codes.length);
  const results: OperationalSheetsSyncResult[] = [];
  for (let index = 0; index < codes.length; index++) {
    const code = codes[index];
    const rowOrder = makeContinuationOrder(order, chunks[index], codes, index);
    results.push(await syncOrderModificationRow(code, rowOrder, logisticsObservation, index > 0 && !delivered, delivered));
  }
  const combine = (key: keyof OperationalSheetsSyncResult): OperationalSheetSyncResult => {
    const entries = results.map(result => result[key]);
    const failures = entries.filter(result => !result.success);
    return { ...entries[0], success: entries.length > 0 && failures.length === 0,
      archived: entries.length > 0 && entries.every(entry => entry.archived === true),
      message: failures.length ? failures.map(result => result.message).join(' / ') : undefined };
  };
  return { central: combine('central'), deliveriesCurrent: combine('deliveriesCurrent') };
}

async function syncOrderModificationRow(
  legacyCode: string,
  order: SheetOrderPayload,
  logisticsObservation: string | undefined,
  allowContinuationCreation: boolean,
  delivered: boolean
): Promise<OperationalSheetsSyncResult> {
  // 1. Buscar y actualizar primero en Entregas Actual
  let deliveriesCurrent: OperationalSheetSyncResult = {
    success: false,
    message: `No se encontró el pedido ${legacyCode} en Entregas Actual`
  };
  for (const sheetName of DELIVERIES_CURRENT_SHEET.sheetNames) {
    const result = await updateOrderInOperationalSheet(
      DELIVERIES_CURRENT_SHEET.spreadsheetId,
      sheetName,
      DELIVERIES_CURRENT_SHEET.codeColumn,
      DELIVERIES_CURRENT_SHEET.columnOffset,
      legacyCode,
      order,
      logisticsObservation
    );
    if (result.success) {
      deliveriesCurrent = result;
      break;
    }
    if (!result.message?.startsWith(`No se encontró el pedido ${legacyCode}`)) {
      deliveriesCurrent = result;
      break;
    }
  }

  if (delivered && deliveriesCurrent.message === 'No se encontró el pedido '+legacyCode+' en Entregas Actual') {
    const sheetName = '🔴 Entregados';
    try {
      const [archived] = await findOrderRowsInSheet(LOGISTICS_CANCELLED_SHEET.spreadsheetId, sheetName, 'A', legacyCode);
      if (archived) deliveriesCurrent = { success: true, archived: true, sheetName, rowNumber: archived.rowNumber };
    } catch {
      deliveriesCurrent = { success: false, sheetName, message: 'No se pudo verificar el pedido en el archivo de entregados' };
    }
  }

  // Una continuación nueva ingresa por Vendedores; las filas ya ruteadas
  // se actualizan en su ubicación sin alterar su estado logístico.
  if (allowContinuationCreation && deliveriesCurrent.message?.startsWith(`No se encontró el pedido ${legacyCode}`)) {
    const created = await appendOrderToOperationalSheet(DELIVERIES_CURRENT_SHEET.spreadsheetId,
      'Vendedores', DELIVERIES_CURRENT_SHEET.columnOffset, [legacyCode], order);
    deliveriesCurrent = { ...created, rowNumber: created.rowNumbers?.[0] };
  }

  // 2. Si aplicó en Entregas Actual -> '🔹 Pasado' en Central, caso contrario 'Modificado'
  const centralStatus = delivered ? null : deliveriesCurrent.success ? '🔹 Pasado' : 'Modificado';

  // 3. Actualizar Central pedidos
  let central = await updateOrderInOperationalSheet(
    CENTRAL_ORDERS_SHEET.spreadsheetId,
    CENTRAL_ORDERS_SHEET.sheetName,
    CENTRAL_ORDERS_SHEET.codeColumn,
    CENTRAL_ORDERS_SHEET.columnOffset,
    legacyCode,
    order,
    logisticsObservation,
    centralStatus
  );

  if (allowContinuationCreation && central.message?.startsWith(`No se encontró el pedido ${legacyCode}`)) {
    const created = await appendOrderToOperationalSheet(CENTRAL_ORDERS_SHEET.spreadsheetId,
      CENTRAL_ORDERS_SHEET.sheetName, CENTRAL_ORDERS_SHEET.columnOffset, [legacyCode], order);
    central = { ...created, rowNumber: created.rowNumbers?.[0] };
    if (central.success) {
      central = await updateOrderInOperationalSheet(CENTRAL_ORDERS_SHEET.spreadsheetId,
        CENTRAL_ORDERS_SHEET.sheetName, CENTRAL_ORDERS_SHEET.codeColumn,
        CENTRAL_ORDERS_SHEET.columnOffset, legacyCode, order, logisticsObservation, centralStatus);
    }
  }

  return { central, deliveriesCurrent };
}

function formatDateForSheet(val?: string | null): string {
  if (!val) return '';
  const clean = val.split('T')[0].trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
    const [yyyy, mm, dd] = clean.split('-');
    return `${parseInt(dd, 10)}/${parseInt(mm, 10)}/${yyyy}`;
  }
  return clean;
}

export async function getNextAvailableSheetSlots(
  spreadsheetId: string,
  sheetName: string = 'Pendientes',
  count: number = 1
): Promise<Array<{ code: string; rowNumber: number }>> {
  // Fetch columns B to F (all rows dynamically)
  const rows = await fetchSpreadsheetValues(spreadsheetId, `'${sheetName}'!B2:F`);
  const results: Array<{ code: string; rowNumber: number }> = [];
  let lastAssignedNum = -1;
  let lastPrefix = '';
  let lastPadding = 4;

  const defaultPrefix = SPREADSHEET_DEFAULT_PREFIX[spreadsheetId] || 'DB';

  // 1. Scan rows to find existing codes and any free rows (Col F / client name empty)
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i] || [];
    const currentCode = (row[0] || '').trim();
    const clientName = (row[4] || '').trim();

    if (currentCode) {
      const match = currentCode.match(/^([A-Za-z-]+)(\d+)$/);
      if (match) {
        lastPrefix = match[1];
        lastAssignedNum = parseInt(match[2], 10);
        lastPadding = match[2].length;
      }
    }

    // A row is considered available if client name (Col F, index 4) is empty
    if (!clientName && results.length < count) {
      const rowNumber = i + 2;
      let slotCode = currentCode;
      if (!slotCode) {
        if (lastAssignedNum !== -1) {
          lastAssignedNum += 1;
          slotCode = `${lastPrefix || defaultPrefix}${String(lastAssignedNum).padStart(lastPadding, '0')}`;
        } else {
          slotCode = `${defaultPrefix}${String(rowNumber).padStart(4, '0')}`;
        }
      }
      results.push({ code: slotCode, rowNumber });
    }
  }

  // 2. If we still need more slots beyond existing rows
  let extraIndex = rows.length;
  while (results.length < count) {
    const rowNumber = extraIndex + 2;
    extraIndex++;
    let slotCode = '';
    if (lastAssignedNum !== -1) {
      lastAssignedNum += 1;
      slotCode = `${lastPrefix || defaultPrefix}${String(lastAssignedNum).padStart(lastPadding, '0')}`;
    } else {
      slotCode = `${defaultPrefix}${String(rowNumber).padStart(4, '0')}`;
    }
    results.push({ code: slotCode, rowNumber });
  }

  return results;
}

export async function getNextAvailableSheetCode(
  spreadsheetId: string,
  sheetName: string = 'Pendientes'
): Promise<{ code: string; rowNumber: number }> {
  const slots = await getNextAvailableSheetSlots(spreadsheetId, sheetName, 1);
  return slots[0] || { code: 'DB0001', rowNumber: 2 };
}

export async function appendOrderToSellerSheet(
  spreadsheetId: string,
  sheetName: string = 'Pendientes',
  order: SheetOrderPayload
): Promise<{ success: boolean; code: string; codes: string[]; rowNumber: number; rowNumbers: number[] }> {
  const token = await getGoogleAccessToken();

  const allItems = order.items && order.items.length > 0 ? order.items : [];
  const chunkSize = PRODUCT_SLOT_RANGES.length; // 12
  const itemChunks: SheetOrderItem[][] = [];

  if (allItems.length === 0) {
    itemChunks.push([]);
  } else {
    for (let i = 0; i < allItems.length; i += chunkSize) {
      itemChunks.push(allItems.slice(i, i + chunkSize));
    }
  }

  // Obtener todos los slots y códigos de antemano para poder cruzarlos entre líneas hermanas
  const slots = await getNextAvailableSheetSlots(spreadsheetId, sheetName, itemChunks.length);
  const assignedCodes: string[] = slots.map(s => s.code);
  const firstRowNumber = slots[0]?.rowNumber || 2;
  const isMultiChunk = itemChunks.length > 1;

  await ensureOrderSheetRowCapacity(spreadsheetId, sheetName, slots.map(slot => slot.rowNumber), 0, token);
  await restoreSellerRowFormats(
    spreadsheetId, sheetName, slots.map(slot => slot.rowNumber), token,
    normalizeCategoryForSheet(order.category, order.items)
  );

  for (let chunkIdx = 0; chunkIdx < itemChunks.length; chunkIdx++) {
    const chunk = itemChunks[chunkIdx];
    const isFirstChunk = chunkIdx === 0;
    const { code, rowNumber } = slots[chunkIdx];

    const formattedDeliveryDate = formatDateForSheet(order.deliveryDate);
    const formattedOrderDate = formatDateForSheet(order.orderDate);
    const formattedMaxDeliveryDate = formatDateForSheet(order.maxDeliveryDate);

    // Cuando se carga un pedido en 2 líneas (o más), expresar antes de las indicaciones:
    // "VA CON EL PEDIDO [Código pedido hermano]"
    const brotherCodes = assignedCodes.filter((_, idx) => idx !== chunkIdx);
    const brotherPrefix = (isMultiChunk && brotherCodes.length > 0)
      ? `VA CON EL PEDIDO ${brotherCodes.join(' / ')}`
      : '';

    // Limpiar notas de cualquier prefijo anterior o residuos de cobrar al entregar
    let cleanNotes = (order.deliveryNotes || '').trim();
    cleanNotes = cleanNotes.replace(/\(Continuación pedido [^)]+\)/gi, '').trim();
    cleanNotes = cleanNotes.replace(/^VA CON EL PEDIDO\s+[A-Za-z0-9\-\/,\s]+?(\/|-|$)/i, '').trim();
    cleanNotes = cleanNotes.replace(/(?:Cobrar al entregar|Saldo al entregar|Seña:)[^/]+/gi, '').trim();
    cleanNotes = cleanNotes.replace(/^[\/\-\s]+|[\/\-\s]+$/g, '').trim();

    let notes = cleanNotes;
    if (brotherPrefix) {
      notes = cleanNotes ? `${brotherPrefix} / ${cleanNotes}` : brotherPrefix;
    }

    const depositAmount = isFirstChunk ? (order.depositOrPaidAmount ?? 0) : 0;
    const freightCost = isFirstChunk ? (order.freightCost ?? 0) : 0;
    const paymentStatus = isFirstChunk ? (order.paymentStatus || 'No Abonado') : 'Abonado';

    const batchData: Array<{ range: string; values: any[][] }> = [
      {
        range: `'${sheetName}'!C${rowNumber}:E${rowNumber}`,
        values: [[formattedDeliveryDate, formattedOrderDate, formattedMaxDeliveryDate]]
      },
      {
        range: `'${sheetName}'!F${rowNumber}:H${rowNumber}`,
        values: [[order.clientName || '', order.phonePrimary || '', order.phoneSecondary || '']]
      },
      {
        range: `'${sheetName}'!I${rowNumber}:K${rowNumber}`,
        values: [[order.whaticketLink || '', order.source || 'Publicidad Meta', notes]]
      },
      {
        range: `'${sheetName}'!L${rowNumber}:M${rowNumber}`,
        values: [[order.medium || '', normalizeSellerNameForSheet(order.sellerName)]]
      },
      {
        range: `'${sheetName}'!Q${rowNumber}:T${rowNumber}`,
        values: [[(order.status === 'En Espera') ? 'En Espera' : '🔸 Validado', normalizeLocalityForSheet(order.locality), order.address || '', order.mapsLink || '']]
      },
      {
        range: `'${sheetName}'!U${rowNumber}:W${rowNumber}`,
        values: [[normalizeCategoryForSheet(order.category, order.items), normalizePaymentMethodForSheet(order.paymentMethod), order.identification || '']]
      },
      {
        range: `'${sheetName}'!X${rowNumber}:Y${rowNumber}`,
        values: [[paymentStatus, depositAmount]]
      },
      {
        range: `'${sheetName}'!AA${rowNumber}:AB${rowNumber}`,
        values: [[normalizeFreightForSheet(order.freightType), freightCost]]
      }
    ];

    for (let i = 0; i < chunk.length; i++) {
      const item = chunk[i];
      const [startCol, endCol] = PRODUCT_SLOT_RANGES[i];
      const finalProdName = normalizeProductNameForSheet(item.name, item.sku);
      batchData.push({
        range: `'${sheetName}'!${startCol}${rowNumber}:${endCol}${rowNumber}`,
        values: [[finalProdName, item.quantity || 1, item.unitPrice || 0]]
      });
    }

    await restoreMissingCalculatedFormulas(spreadsheetId, sheetName, rowNumber, 0, token);
    assertOnlyDataCellsAreWritten(batchData, 0);
    const updateRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: batchData
        })
      }
    );

    if (!updateRes.ok) {
      const errText = await updateRes.text();
      throw new Error(`Google Sheets batchUpdate error (${updateRes.status}): ${errText}`);
    }

    // Formatear celda de notas (Columna K) con fondo amarillo y texto negro en negrita si hay notas
    if (notes && notes.trim().length > 0) {
      try {
        await formatSheetNoteCell(spreadsheetId, sheetName, rowNumber, token);
      } catch (fErr) {
        console.warn('Could not format note cell in sheet:', fErr);
      }
    }
  }

  const finalCode = assignedCodes.join(' / ');

  return {
    success: true,
    code: finalCode,
    codes: assignedCodes,
    rowNumber: firstRowNumber,
    rowNumbers: slots.map(slot => slot.rowNumber)
  };
}

export interface NewOperationalSheetSyncResult {
  success: boolean;
  sheetName: string;
  rowNumbers?: number[];
  message?: string;
}

export interface NewOperationalSheetsSyncResult {
  central: NewOperationalSheetSyncResult;
  deliveriesCurrent: NewOperationalSheetSyncResult;
}

export interface SheetStatusSyncResult {
  success: boolean;
  message?: string;
}

/** Actualiza únicamente el estado, sin tocar datos ni fórmulas de la fila. */
export async function setOrderStatusInSheetRows(
  spreadsheetId: string,
  sheetName: string,
  rowNumbers: number[],
  columnOffset: number,
  status: string
): Promise<SheetStatusSyncResult> {
  try {
    if (rowNumbers.length === 0) throw new Error('No hay filas para actualizar');
    const token = await getGoogleAccessToken();
    const response = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: rowNumbers.map(rowNumber => ({
            range: makeRange(sheetName, 'Q', 'Q', rowNumber, columnOffset),
            values: [[status]]
          }))
        })
      }
    );
    if (!response.ok) throw new Error(`Google Sheets respondió ${response.status}`);
    return { success: true };
  } catch (error) {
    console.error(`[GoogleSheets] No se pudo actualizar el estado en ${sheetName}:`, error);
    return { success: false, message: `No se pudo marcar ${status} en ${sheetName}` };
  }
}

/** Busca el pedido por código y actualiza sólo su estado en la planilla del vendedor. */
export async function setOrderStatusInSellerSheetByCode(
  spreadsheetId: string,
  sheetName: string,
  legacyCode: string,
  status: string
): Promise<SheetStatusSyncResult> {
  try {
    const rows = await fetchSpreadsheetValues(spreadsheetId, `'${sheetName}'!B2:B`);
    const codesToSearch = legacyCode
      .split(/[\/,]/)
      .map(code => code.trim().toUpperCase())
      .filter(Boolean);
    const rowNumbers: number[] = [];

    rows.forEach((row, index) => {
      const currentCode = (row[0] || '').trim().toUpperCase();
      if (currentCode && codesToSearch.includes(currentCode)) rowNumbers.push(index + 2);
    });

    if (rowNumbers.length === 0) {
      return { success: false, message: `No se encontró ${legacyCode} en ${sheetName}` };
    }
    return setOrderStatusInSheetRows(spreadsheetId, sheetName, rowNumbers, 0, status);
  } catch (error) {
    console.error(`[GoogleSheets] No se pudo buscar ${legacyCode} en ${sheetName}:`, error);
    return { success: false, message: `No se pudo marcar ${legacyCode} como ${status}` };
  }
}

/** Devuelve el ordinal del pedido dentro de su fecha de carga en Central. */
export async function getCentralOrderDailySequence(orderDate?: string): Promise<number> {
  const normalizeDate = (value?: string): string => {
    const clean = (value || '').split('T')[0].trim();
    const isoMatch = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
    const sheetMatch = clean.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (sheetMatch) return `${sheetMatch[3]}-${sheetMatch[2].padStart(2, '0')}-${sheetMatch[1].padStart(2, '0')}`;
    return clean;
  };
  const targetDate = normalizeDate(orderDate);
  if (!targetDate) throw new Error('Falta la fecha del pedido para calcular su número diario');
  const rows = await fetchSpreadsheetValues(
    CENTRAL_ORDERS_SHEET.spreadsheetId,
    `'${CENTRAL_ORDERS_SHEET.sheetName}'!D2:D`
  );
  const matchingRows = rows.filter(row => normalizeDate(row[0]) === targetDate);
  if (matchingRows.length === 0) throw new Error('No se encontró el pedido nuevo en Central para calcular su número diario');
  return matchingRows.length;
}

/**
 * Busca filas realmente vacías en una hoja operativa. Central tiene el código
 * en B y Entregas Actual en A; el offset mantiene ambos formatos alineados.
 */
async function getNextEmptyOperationalRows(
  spreadsheetId: string,
  sheetName: string,
  columnOffset: number,
  count: number
): Promise<number[]> {
  const codeColumn = shiftColumn('B', columnOffset);
  const clientColumn = shiftColumn('F', columnOffset);
  const rows = await fetchSpreadsheetValues(
    spreadsheetId,
    `'${sheetName}'!${codeColumn}2:${clientColumn}`
  );
  // Las planillas operativas se cargan siempre al final. Una fila vacía entre
  // cabeceras y pedidos históricos es parte del diseño de la planilla, no un
  // slot disponible para altas nuevas.
  const lastUsedIndex = rows.reduce((lastIndex, row, index) => (
    row.some(value => String(value || '').trim() !== '') ? index : lastIndex
  ), -1);
  const firstNewRow = Math.max(2, lastUsedIndex + 3);
  return Array.from({ length: count }, (_, index) => firstNewRow + index);
}

function makeContinuationOrder(
  order: SheetOrderPayload,
  items: SheetOrderItem[],
  codes: string[],
  index: number
): SheetOrderPayload {
  const siblingCodes = codes.filter((_, codeIndex) => codeIndex !== index);
  const continuationPrefix = siblingCodes.length > 0
    ? `VA CON EL PEDIDO ${siblingCodes.join(' / ')}`
    : '';
  const originalNotes = siblingCodes.length > 0
    ? (order.deliveryNotes || '').trim()
      .replace(/^VA CON EL PEDIDO\s+[A-Za-z-]+\d+(?:\s*\/\s*[A-Za-z-]+\d+)*(?:\s*\/\s*|$)/i, '').trim()
    : (order.deliveryNotes || '').trim();
  const deliveryNotes = continuationPrefix
    ? (originalNotes ? `${continuationPrefix} / ${originalNotes}` : continuationPrefix)
    : originalNotes;

  return {
    ...order,
    category: normalizeCategoryForSheet(order.category, order.items),
    items,
    deliveryNotes,
    // Los importes pertenecen sólo a la primera línea cuando el pedido se
    // divide en varias filas por tener más de 12 productos.
    depositOrPaidAmount: index === 0 ? order.depositOrPaidAmount : 0,
    freightCost: index === 0 ? order.freightCost : 0,
    paymentStatus: index === 0 ? order.paymentStatus : 'Abonado'
  };
}

async function appendOrderToOperationalSheet(
  spreadsheetId: string,
  sheetName: string,
  columnOffset: number,
  codes: string[],
  order: SheetOrderPayload,
  statusOverride?: string
): Promise<NewOperationalSheetSyncResult> {
  try {
    const rowNumbers = await getNextEmptyOperationalRows(
      spreadsheetId,
      sheetName,
      columnOffset,
      codes.length
    );
    const itemChunks = splitOrderItemsForRows(order, codes.length);
    const token = await getGoogleAccessToken();
    await ensureOrderSheetRowCapacity(spreadsheetId, sheetName, rowNumbers, columnOffset, token);
    if (statusOverride) {
      await Promise.all(rowNumbers.map(row => restoreMissingCalculatedFormulas(spreadsheetId, sheetName, row, columnOffset, token)));
    }
    const batchData = rowNumbers.flatMap((rowNumber, index) => {
      const rowOrder = makeContinuationOrder(order, itemChunks[index], codes, index);
      return [
        {
          // B en Central pedidos y A en Entregas Actual.
          range: makeRange(sheetName, 'B', 'B', rowNumber, columnOffset),
          values: [[codes[index]]]
        },
        ...buildOrderUpdateBatchData(
          sheetName,
          rowNumber,
          rowOrder,
          undefined,
          columnOffset,
          statusOverride ?? (rowOrder.status === 'En Espera' ? 'En Espera' : '🔸 Validado')
        )
      ];
    });

    // buildOrderUpdateBatchData deliberately preserves the delivery-status
    // column while editing Entregas Actual. A new row has no status yet, so it
    // must be initialized here (Q in Central, P in Entregas Actual).
    if (columnOffset === -1) {
      rowNumbers.forEach(rowNumber => {
        batchData.push({
          range: makeRange(sheetName, 'Q', 'Q', rowNumber, columnOffset),
          values: [[statusOverride ?? (order.status === 'En Espera' ? 'En Espera' : '🔸 Validado')]]
        });
      });
    }

    // Central y Entregas Actual ya tienen las fórmulas preconfiguradas en sus
    // filas plantilla. No intentamos recrearlas al dar de alta un pedido: esas
    // columnas pueden estar protegidas y no intervienen en la carga de datos.
    assertOnlyDataCellsAreWritten(batchData, columnOffset);
    const response = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: batchData })
      }
    );
    if (!response.ok) {
      throw new Error(`Google Sheets respondió ${response.status}: ${await response.text()}`);
    }

    return { success: true, sheetName, rowNumbers };
  } catch (error) {
    console.error(`[GoogleSheets] No se pudo crear el pedido en ${sheetName}:`, error);
    const detail = error instanceof Error ? error.message : 'Error desconocido';
    return {
      success: false,
      sheetName,
      message: `No se pudo registrar el pedido nuevo en ${sheetName}: ${detail}`
    };
  }
}

/** Registra un alta nueva en las dos planillas operativas con el mismo código. */
export async function appendNewOrderToOperationalSheets(
  codes: string[],
  order: SheetOrderPayload
): Promise<NewOperationalSheetsSyncResult> {
  const central = await appendOrderToOperationalSheet(
    CENTRAL_ORDERS_SHEET.spreadsheetId,
    CENTRAL_ORDERS_SHEET.sheetName,
    CENTRAL_ORDERS_SHEET.columnOffset,
    codes,
    order
  );
  if (!central.success) {
    return {
      central,
      deliveriesCurrent: {
        success: false,
        sheetName: 'Vendedores',
        message: 'No se cargó Entregas Actual porque Central no pudo registrar el pedido'
      }
    };
  }

  const deliveriesCurrent = await appendOrderToOperationalSheet(
    DELIVERIES_CURRENT_SHEET.spreadsheetId,
    'Vendedores',
    DELIVERIES_CURRENT_SHEET.columnOffset,
    codes,
    order
  );

  return { central, deliveriesCurrent };
}

/**
 * Registra un reclamo ya validado / aprobado (pedido CAMBxxxx) en:
 * 1) Central pedidos (estado Q = "🔹 Pasado")
 * 2) Entregas Actual -> Vendedores (estado P = "🔸 Validado")
 */
export async function appendValidatedClaimToOperationalSheets(
  code: string,
  order: SheetOrderPayload
): Promise<NewOperationalSheetsSyncResult> {
  const normalizedCode = code.trim().toUpperCase();
  const payload: SheetOrderPayload = { ...order, status: 'Listo para Entregar' };

  const central = await appendOrderToOperationalSheet(
    CENTRAL_ORDERS_SHEET.spreadsheetId,
    CENTRAL_ORDERS_SHEET.sheetName,
    CENTRAL_ORDERS_SHEET.columnOffset,
    [normalizedCode],
    payload,
    '🔹 Pasado'
  );

  const deliveriesCurrent = await appendOrderToOperationalSheet(
    DELIVERIES_CURRENT_SHEET.spreadsheetId,
    'Vendedores',
    DELIVERIES_CURRENT_SHEET.columnOffset,
    [normalizedCode],
    payload,
    '🔸 Validado'
  );

  return { central, deliveriesCurrent };
}

export async function upsertEmployeeWithdrawalInOperationalSheets(code: string, order: SheetOrderPayload, deliveryStatus: string) {
  const central = CENTRAL_ORDERS_SHEET;
  const deliveries = DELIVERIES_CURRENT_SHEET;
  const deliveryCodes = await fetchSpreadsheetValueRanges(deliveries.spreadsheetId,
    deliveries.sheetNames.map(name => `'${name}'!A2:A`));
  const locations = deliveryCodes.flatMap((rows, index) => rows.flatMap(([value], row) =>
    value?.trim().toUpperCase() === code ? [{ name: deliveries.sheetNames[index], row: row + 2 }] : []));
  if (locations.length > 1) throw new Error(`El pedido ${code} está duplicado en Entregas Actual.`);
  const [location] = locations;
  let deliveryStatusOverride: string | undefined;
  if (location?.name === 'Vendedores') {
    const [[currentStatus] = []] = await fetchSpreadsheetValues(deliveries.spreadsheetId, `'Vendedores'!P${location.row}`);
    if (deliveryStatus !== '🔸 Validado' || !currentStatus || currentStatus === 'En Espera') {
      deliveryStatusOverride = deliveryStatus;
    }
  }
  const deliveryResult = location
    ? await updateOrderInOperationalSheet(deliveries.spreadsheetId, location.name, deliveries.codeColumn,
      deliveries.columnOffset, code, order, undefined, undefined, deliveryStatusOverride)
    : await appendOrderToOperationalSheet(deliveries.spreadsheetId, 'Vendedores', deliveries.columnOffset, [code], order, deliveryStatus);
  if (!deliveryResult.success) throw new Error(deliveryResult.message ?? 'No se pudo sincronizar el retiro en Entregas Actual.');

  const centralStatus = deliveryStatus === '❌ Anulado' ? deliveryStatus : '🔹 Pasado';
  const centralRows = await findOrderRowsInSheet(central.spreadsheetId, central.sheetName, central.codeColumn, code);
  const centralResult = centralRows.length
    ? await updateOrderInOperationalSheet(central.spreadsheetId, central.sheetName, central.codeColumn,
      central.columnOffset, code, order, undefined, centralStatus)
    : await appendOrderToOperationalSheet(central.spreadsheetId, central.sheetName, central.columnOffset, [code], order, centralStatus);
  if (!centralResult.success) throw new Error(centralResult.message ?? 'No se pudo sincronizar el retiro en Central.');

  // DATABASE is imported from the commercial catalog. Only this order's
  // payment cell needs the payroll option, or the standard list for a third party.
  const row = centralRows[0]?.rowNumber ?? ('rowNumbers' in centralResult ? centralResult.rowNumbers?.[0] : undefined);
  if (!row) throw new Error('No se pudo verificar la fila del retiro en Central.');
  const token = await getGoogleAccessToken();
  const sheetId = await getSheetIdByTitle(central.spreadsheetId, central.sheetName, token, false);
  const column = columnToNumber('V') - 1;
  const condition = order.paymentMethod
    ? { type: 'ONE_OF_LIST', values: [{ userEnteredValue: order.paymentMethod }] }
    : { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: '=DATABASE!$C:$C' }] };
  await sheetBatchUpdate(token, central.spreadsheetId, [{ setDataValidation: {
    range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: column, endColumnIndex: column + 1 },
    rule: { condition, showCustomUi: true },
  } }]);
}

export async function removeEmployeeWithdrawalFromOperationalSheets(code: string) {
  const central = CENTRAL_ORDERS_SHEET;
  const deliveries = DELIVERIES_CURRENT_SHEET;
  const deliveryCodes = await fetchSpreadsheetValueRanges(deliveries.spreadsheetId,
    deliveries.sheetNames.map(name => `'${name}'!A2:A`));
  const matchingTabs = deliveries.sheetNames.filter((_, index) =>
    deliveryCodes[index].some(([value]) => value?.trim().toUpperCase() === code));
  const results = await Promise.all([
    clearOrderFromSheet(central.spreadsheetId, central.sheetName, central.codeColumn, central.columnOffset, code, { preserveCode: false }),
    ...matchingTabs.map(name => clearOrderFromSheet(deliveries.spreadsheetId, name,
      deliveries.codeColumn, deliveries.columnOffset, code, { preserveCode: false })),
  ]);
  const failure = results.find(result => !result.success);
  if (failure) throw new Error(failure.message ?? 'No se pudo retirar la copia operativa.');
}

export const SELLER_SHEET_CONFIG: Record<string, { spreadsheetId: string; sheetName: string; enabled: boolean }> = {
  // Diego Bóveda
  '381df0d1-183f-4ccb-aaf2-8147c76159a9': {
    spreadsheetId: '1ccs1yPtwSSUf6dcA5XpxhpvPaWmHfJ0zsCfyJvEBvtg',
    sheetName: 'Pendientes',
    enabled: true
  },
  // Jazmín Sánchez
  '13430e05-b61a-4a3f-9fc3-152d377c4b0c': {
    spreadsheetId: '16DPcJEdrTMYvNSaUKQo9ODKClqe1VHLlKOX6O_sELRw',
    sheetName: 'Pendientes',
    enabled: true
  },
  // Ludmila Krenz
  '54b2d319-8f6f-47ff-b794-b7731978410a': {
    spreadsheetId: '1tp10RNH7z5VpWL9eVmofpOVrB2HzEpfbSEc1ngKO9_8',
    sheetName: 'Pendientes',
    enabled: true
  },
  '8207801b-b6cb-48cc-af0f-d2f9f2c98032': {
    spreadsheetId: '1tp10RNH7z5VpWL9eVmofpOVrB2HzEpfbSEc1ngKO9_8',
    sheetName: 'Pendientes',
    enabled: true
  },
  // Facundo Paz
  '3820a0fe-bb0a-4a84-ad85-79e49868cad7': {
    spreadsheetId: '1c0iswWt2GAv8NhXfNgIlaOul9wanpZHaeMFeN2Pr0ns',
    sheetName: 'Pendientes',
    enabled: true
  }
};

export async function getOrderStatusInSellerSheet(
  spreadsheetId: string,
  sheetName: string = 'Pendientes',
  legacyCode: string
): Promise<string | null> {
  const rows = await fetchSpreadsheetValues(spreadsheetId, `'${sheetName}'!A2:B`);
  const codesToSearch = legacyCode
    .split(/[\/,]/)
    .map(code => code.trim().toUpperCase())
    .filter(Boolean);

  const matchingRow = rows.find(row => {
    const currentCode = (row[1] || '').trim().toUpperCase();
    return currentCode && codesToSearch.some(code => code === currentCode);
  });

  return matchingRow ? (matchingRow[0] || '').trim() : null;
}

export function isSellerOrderNotYetProcessed(status: string | null): boolean {
  return (status || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase() === 'no esta';
}

/** Reserva continuaciones antes de sincronizar una modificación de más de 12 artículos.
 * El ERP guarda los códigos antes de escribir: un reintento reutiliza esa identidad
 * aunque haya fallado la escritura de la nueva fila o una planilla operativa.
 */
export async function prepareOrderModificationCodes(
  spreadsheetId: string,
  sheetName: string,
  legacyCode: string,
  order: SheetOrderPayload,
  persistCodes: (code: string) => Promise<void>
): Promise<string> {
  const codes = [...new Set(legacyCode.split(/[/,]/).map(code => code.trim().toUpperCase()).filter(Boolean))];
  if (!codes.length) throw new Error('El pedido no tiene código de origen');
  const rows = await fetchSpreadsheetValues(spreadsheetId, `'${sheetName}'!B2:F`);
  const locations = new Map<string, {rowNumber: number; occupied: boolean}>();
  rows.forEach((row, index) => {
    const code = String(row[0] || '').trim().toUpperCase();
    if (codes.includes(code)) locations.set(code, {rowNumber: index + 2, occupied: !!String(row[4] || '').trim()});
  });
  if (!locations.has(codes[0])) throw new Error(`No se encontró el pedido ${codes[0]} en ${sheetName}`);
  const additionalCount = Math.max(0, Math.ceil((order.items || []).length / PRODUCT_SLOT_RANGES.length) - codes.length);
  const missingCodes = codes.filter(code => !locations.has(code));
  const needed = additionalCount + missingCodes.length;
  if (needed) {
    const occupiedRows = new Set([...locations.values()].map(location => location.rowNumber));
    const slots = (await getNextAvailableSheetSlots(spreadsheetId, sheetName, needed + codes.length))
      .filter(slot => !occupiedRows.has(slot.rowNumber)).slice(0, needed);
    if (slots.length !== needed) throw new Error('No hay filas disponibles para las continuaciones');
    for (let index = 0; index < slots.length; index++) {
      const code = missingCodes[index] || slots[index].code;
      if (index >= missingCodes.length) {
        if (codes.includes(code)) throw new Error(`El código de continuación ${code} ya pertenece al pedido`);
        codes.push(code);
      }
      locations.set(code, {rowNumber: slots[index].rowNumber, occupied: false});
    }
  }
  const code = codes.join(' / ');
  // Incluso si la respuesta anterior se perdió, el próximo intento puede
  // recuperar desde el ERP el código ya asignado sin emitir otro.
  if (additionalCount) await persistCodes(code);
  const reservations = codes.filter(value => !locations.get(value)!.occupied);
  if (reservations.length) {
    const token = await getGoogleAccessToken();
    await ensureOrderSheetRowCapacity(spreadsheetId, sheetName,
      reservations.map(value => locations.get(value)!.rowNumber), 0, token);
    const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
      method: 'POST', headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
      body: JSON.stringify({valueInputOption: 'RAW', data: reservations.flatMap(value => {
        const row = locations.get(value)!.rowNumber;
        return [{range: makeRange(sheetName, 'B', 'B', row, 0), values: [[value]]},
          {range: makeRange(sheetName, 'F', 'F', row, 0), values: [[order.clientName || 'Pedido en sincronización']]}];
      })})
    });
    if (!response.ok) throw new Error(`No se pudo reservar la continuación: ${await response.text()}`);
  }
  return code;
}

export async function updateOrderInSellerSheet(
  spreadsheetId: string,
  sheetName: string = 'Pendientes',
  legacyCode: string,
  order: SheetOrderPayload,
  logisticsObservation?: string,
  statusOverride?: string | null
): Promise<{ success: boolean; rowNumber: number; code: string; message?: string }> {
  if (!legacyCode || !legacyCode.trim()) {
    throw new Error('legacyCode es requerido para modificar un pedido en la planilla');
  }

  const token = await getGoogleAccessToken();

  // 1. Obtener todos los códigos de la Columna B
  const rows = await fetchSpreadsheetValues(spreadsheetId, `'${sheetName}'!B2:B`);
  
  // Buscar coincidencia por código (puede venir como 'DB0064' o 'DB0064 / DB0065')
  const codesToSearch = legacyCode
    .split(/[\/,]/)
    .map(c => c.trim().toUpperCase())
    .filter(Boolean);

  const targetRows: Array<{ rowNumber: number; code: string }> = [];

  for (let i = 0; i < rows.length; i++) {
    const currentCode = (rows[i]?.[0] || '').trim().toUpperCase();
    if (!currentCode) continue;

    if (codesToSearch.some(c => c === currentCode)) {
      targetRows.push({ rowNumber: i + 2, code: currentCode });
    }
  }

  if (targetRows.length === 0) {
    return {
      success: false,
      rowNumber: -1,
      code: legacyCode,
      message: `No se encontró la fila en la planilla con el código ${legacyCode}`
    };
  }

  // El orden de los códigos, no la ubicación física de las filas, determina
  // qué productos y qué importes corresponden a cada continuación.
  targetRows.sort((a, b) => codesToSearch.indexOf(a.code) - codesToSearch.indexOf(b.code));
  if (targetRows.length !== codesToSearch.length) {
    throw new Error(`Faltan filas del pedido ${legacyCode} en ${sheetName}`);
  }
  const rowNumber = targetRows[0].rowNumber;

  // En la planilla, Columna Q: 'Modificado' o valor sobrescrito (ej. '❌ Anulado')
  const sheetStatus = statusOverride || 'Modificado';

  const itemChunks = splitOrderItemsForRows(order, targetRows.length);
  const allBatchData = targetRows.flatMap((target, index) =>
    buildOrderUpdateBatchData(
      sheetName,
      target.rowNumber,
      makeContinuationOrder(order, itemChunks[index], codesToSearch, index),
      logisticsObservation,
      0,
      sheetStatus
    )
  );
  await restoreSellerRowFormats(
    spreadsheetId, sheetName, targetRows.map(target => target.rowNumber), token,
    normalizeCategoryForSheet(order.category, order.items)
  );
  await Promise.all(targetRows.map(target =>
    restoreMissingCalculatedFormulas(spreadsheetId, sheetName, target.rowNumber, 0, token)
  ));
  assertOnlyDataCellsAreWritten(allBatchData, 0);
  const updateRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: allBatchData
      })
    }
  );

  if (!updateRes.ok) {
    const errText = await updateRes.text();
    throw new Error(`Google Sheets batchUpdate error (${updateRes.status}): ${errText}`);
  }

  // Formatear celda de notas (Columna K) con fondo amarillo y texto negro en negrita si hay notas
  if (order.deliveryNotes?.trim()) {
    try {
      await Promise.all(targetRows.map(target =>
        formatSheetNoteCell(spreadsheetId, sheetName, target.rowNumber, token)
      ));
    } catch (fErr) {
      console.warn('Could not format note cell in sheet:', fErr);
    }
  }

  return {
    success: true,
    rowNumber,
    code: codesToSearch.join(' / ')
  };
}

/**
 * Actualiza el pedido en una planilla al tramitar su anulación.
 * Central se anula y la vendedora conserva Pasado.
 */
export interface CancellationSheetResult {
  success: boolean;
  rowNumber: number;
  rowNumbers: number[];
  code: string;
  matchedCodes: string[];
  message?: string;
}

async function cancelOrderInSheet(
  spreadsheetId: string, sheetName: string, legacyCode: string,
  cancelReason: string | undefined, columnOffset: number, status = '❌ Anulado'
): Promise<CancellationSheetResult> {
  const expected = [...new Set(legacyCode.split(/[\\/,]/).map(code => code.trim().toUpperCase()).filter(Boolean))];
  const matchedCodes: string[] = [];
  const rowNumbers: number[] = [];
  try {
    if (!expected.length) throw new Error('El código del pedido es obligatorio');
    const codeColumn = shiftColumn('B', columnOffset);
    const noteColumn = shiftColumn('K', columnOffset);
    const safeName = sheetName.replace(/'/g, "''");
    const rows = await fetchSpreadsheetValues(spreadsheetId, `'${safeName}'!${codeColumn}2:${noteColumn}`);
    const data: Array<{range: string; values: string[][]}> = [];
    const note = cancelReason?.trim() ? `❌ ANULADO: ${cancelReason.trim()}` : '';
    rows.forEach((row, index) => {
      const code = String(row?.[0] || '').trim().toUpperCase();
      if (!expected.includes(code)) return;
      const rowNumber = index + 2;
      matchedCodes.push(code);
      rowNumbers.push(rowNumber);
      data.push({range: makeRange(safeName, 'Q', 'Q', rowNumber, columnOffset), values: [[status]]});
      if (note) {
        const previous = String(row?.[9] || '').trim();
        data.push({range: makeRange(safeName, 'K', 'K', rowNumber, columnOffset),
          values: [[previous.includes(note) ? previous : [previous, note].filter(Boolean).join(' / ')]]});
      }
    });
    if (data.length) {
      const token = await getGoogleAccessToken();
      const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`, {
        method: 'POST', headers: {Authorization: `Bearer ${token}`, 'Content-Type':'application/json'},
        body: JSON.stringify({valueInputOption:'RAW', data})
      });
      if (!response.ok) throw new Error(`Google Sheets respondió ${response.status}: ${await response.text()}`);
    }
    const missing = expected.filter(code => !matchedCodes.includes(code));
    return {success: !missing.length, rowNumber: rowNumbers[0] ?? -1, rowNumbers,
      code: legacyCode, matchedCodes,
      message: missing.length ? `No se encontraron estos códigos en ${sheetName}: ${missing.join(', ')}` : undefined};
  } catch (error) {
    return {success:false, rowNumber:-1, rowNumbers:[], code:legacyCode, matchedCodes:[],
      message: `${sheetName}: ${error instanceof Error ? error.message : 'Error de sincronización'}`};
  }
}

export async function cancelOrderInSellerSheet(
  spreadsheetId: string, sheetName: string = 'Pendientes',
  legacyCode: string, cancelReason?: string
): Promise<CancellationSheetResult> {
  return cancelOrderInSheet(spreadsheetId, sheetName, legacyCode, cancelReason, 0, '🔹 Pasado');
}

type CancelledArchiveResult = { success: boolean; rowNumbers?: number[]; message?: string };
type DeliveryRemovalResult = { success: boolean; sheets?: string[]; message?: string };
type DeliveryLocation = { code: string; sheetName: string; sheetId: number; rowNumber: number };
type SheetProperties = { title: string; sheetId: number; gridProperties?: { rowCount: number } };

async function getSheetValues(
  token: string, spreadsheetId: string, range: string,
  renderOption: 'FORMULA' | 'UNFORMATTED_VALUE' | 'FORMATTED_VALUE'
): Promise<SheetCellValue[][]> {
  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}?valueRenderOption=${renderOption}`,
    { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }
  );
  const body = await response.json() as { values?: SheetCellValue[][]; error?: { message?: string } };
  if (!response.ok) throw new Error(body.error?.message || `Google Sheets respondió ${response.status}`);
  return body.values || [];
}

async function sheetBatchUpdate(token: string, spreadsheetId: string,
  requests: Array<Record<string, unknown>>): Promise<void> {
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ requests })
  });
  if (!response.ok) throw new Error(`Google Sheets respondió ${response.status}: ${await response.text()}`);
}

async function archiveCancelledOrder(
  token: string, code: string, reason: string,
  source: DeliveryLocation | undefined, targetRow: number | undefined,
  targetSheetId: number, targetRowCount: number, previousRow: number
): Promise<number> {
  const targetId = LOGISTICS_CANCELLED_SHEET.spreadsheetId;
  const targetName = LOGISTICS_CANCELLED_SHEET.sheetName;
  const rowNumber = targetRow ?? previousRow + 1;
  if (!source) {
    if (!targetRow) throw new Error(`No se encontró ${code} en Entregas Actual ni en Cancelados`);
    const existing = (await getSheetValues(token, targetId, `'${targetName}'!A${rowNumber}:S${rowNumber}`, 'FORMATTED_VALUE'))[0] || [];
    if (String(existing[3] || '').trim().toUpperCase() !== code || existing[18] !== '❌ Anulado') {
      throw new Error(`${code} figura incompleto en Cancelados y no está en Entregas Actual para repararlo`);
    }
    return rowNumber;
  }

  const sourceName = source.sheetName.replace(/'/g, "''");
  const [sourceValues, sourceFormulas] = await Promise.all([
    getSheetValues(token, DELIVERIES_CURRENT_SHEET.spreadsheetId,
      `'${sourceName}'!A${source.rowNumber}:ID${source.rowNumber}`, 'UNFORMATTED_VALUE'),
    getSheetValues(token, DELIVERIES_CURRENT_SHEET.spreadsheetId,
      `'${sourceName}'!A${source.rowNumber}:ID${source.rowNumber}`, 'FORMULA')
  ]);
  const orderValues = (sourceValues[0] || []) as SheetCellValue[];
  const orderFormulas = (sourceFormulas[0] || []) as SheetCellValue[];
  if (String(orderValues[0] || '').trim().toUpperCase() !== code) {
    throw new Error(`${code} cambió de fila en Entregas Actual durante la sincronización`);
  }

  if (!targetRow) {
    const templateScanStart = Math.max(3, previousRow - 39);
    const candidateRows = previousRow >= 3
      ? await getSheetValues(token, targetId, `'${targetName}'!A${templateScanStart}:IG${previousRow}`, 'FORMULA')
      : [];
    const templateRow = findCancelledTemplateRow(candidateRows, templateScanStart, orderFormulas);
    if (!templateRow) {
      const latestCandidate = candidateRows[candidateRows.length - 1] || [];
      const missingFormulas = missingCancelledFormulaColumns(orderFormulas, latestCandidate)
        .map(columnIndex => shiftColumn('A', columnIndex));
      throw new Error(`Faltan fórmulas en Cancelados para ${code}: ${missingFormulas.join(', ')}`);
    }
    if (rowNumber > targetRowCount) {
      await sheetBatchUpdate(token, targetId, [{ appendDimension: {
        sheetId: targetSheetId, dimension: 'ROWS', length: Math.max(20, rowNumber - targetRowCount)
      } }]);
    }
    const sourceRange = { sheetId: targetSheetId, startRowIndex: templateRow - 1, endRowIndex: templateRow,
      startColumnIndex: 0, endColumnIndex: 241 };
    const destinationRange = { sheetId: targetSheetId, startRowIndex: rowNumber - 1, endRowIndex: rowNumber,
      startColumnIndex: 0, endColumnIndex: 241 };
    await sheetBatchUpdate(token, targetId, [
      { copyPaste: { source: sourceRange, destination: destinationRange, pasteType: 'PASTE_FORMAT', pasteOrientation: 'NORMAL' } },
      { copyPaste: { source: sourceRange, destination: destinationRange, pasteType: 'PASTE_FORMULA', pasteOrientation: 'NORMAL' } }
    ]);
  }

  const destinationFormulas = await getSheetValues(token, targetId, `'${targetName}'!A${rowNumber}:IG${rowNumber}`, 'FORMULA');
  const missingFormulas = missingCancelledFormulaColumns(orderFormulas, destinationFormulas[0] || [])
    .map(columnIndex => shiftColumn('A', columnIndex));
  if (missingFormulas.length) {
    throw new Error(`Faltan fórmulas en Cancelados para ${code}: ${missingFormulas.join(', ')}`);
  }
  const cells = cancelledRowCells(orderValues, orderFormulas, destinationFormulas[0] || [],
    code, reason, cancellationMonthSerial(new Date()));
  const data = cells.map(cell => ({
    range: `'${targetName}'!${shiftColumn('A', cell.columnIndex)}${rowNumber}`,
    values: [[cell.value]]
  }));
  const write = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${targetId}/values:batchUpdate`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ valueInputOption: 'RAW', data })
  });
  if (!write.ok) throw new Error(`No se pudo registrar ${code} en Cancelados: ${await write.text()}`);
  const saved = (await getSheetValues(token, targetId,
    `'${targetName}'!A${rowNumber}:S${rowNumber}`, 'FORMATTED_VALUE'))[0] || [];
  if (saved[0] !== 'Ventas' || String(saved[3] || '').trim().toUpperCase() !== code ||
      saved[18] !== '❌ Anulado' || String(saved[7] || '').trim() !== String(orderValues[4] || '').trim()) {
    throw new Error(`No se pudo verificar el registro de ${code} en Cancelados`);
  }
  return rowNumber;
}

async function archiveAndRemoveCancelledOrders(
  legacyCode: string, reason: string
): Promise<{ cancelledSheet: CancelledArchiveResult; deliveriesCurrent: DeliveryRemovalResult }> {
  const expected = [...new Set(legacyCode.split(/[\\/,]/).map(code => code.trim().toUpperCase()).filter(Boolean))];
  const targetId = LOGISTICS_CANCELLED_SHEET.spreadsheetId;
  const targetName = LOGISTICS_CANCELLED_SHEET.sheetName;
  const archivedRows: number[] = [];
  const locations: DeliveryLocation[] = [];
  try {
    if (!expected.length) throw new Error('El código del pedido es obligatorio');
    const token = await getGoogleAccessToken();
    const [targetMetadataResponse, deliveryMetadataResponse] = await Promise.all([
      fetch(`https://sheets.googleapis.com/v4/spreadsheets/${targetId}?fields=sheets.properties`,
        { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`https://sheets.googleapis.com/v4/spreadsheets/${DELIVERIES_CURRENT_SHEET.spreadsheetId}?fields=sheets.properties`,
        { headers: { Authorization: `Bearer ${token}` } })
    ]);
    if (!targetMetadataResponse.ok || !deliveryMetadataResponse.ok) throw new Error('No se pudieron consultar las hojas de Logística');
    const targetMetadata = await targetMetadataResponse.json() as { sheets?: Array<{ properties: SheetProperties }> };
    const deliveryMetadata = await deliveryMetadataResponse.json() as { sheets?: Array<{ properties: SheetProperties }> };
    const targetProps = targetMetadata.sheets?.map(sheet => sheet.properties)
      .find(properties => properties.title === targetName);
    if (!targetProps) throw new Error('No se encontró la hoja Cancelados');
    const targetRows = await getSheetValues(token, targetId, `'${targetName}'!A3:D`, 'FORMATTED_VALUE');
    const { existing, lastOccupiedRow } = scanCancelledArchiveRows(targetRows, 3);
    const sourceSheets = (deliveryMetadata.sheets || []).map(sheet => sheet.properties)
      .filter(properties => DELIVERIES_CURRENT_SHEET.sheetNames.includes(properties.title));
    const sourceMatches = await Promise.all(sourceSheets.map(async properties => {
      const safeName = properties.title.replace(/'/g, "''");
      const rows = await getSheetValues(token, DELIVERIES_CURRENT_SHEET.spreadsheetId,
        `'${safeName}'!A2:A`, 'FORMATTED_VALUE');
      const matches: DeliveryLocation[] = [];
      rows.forEach((row, index) => {
        const code = String(row[0] || '').trim().toUpperCase();
        if (expected.includes(code)) matches.push({ code, sheetName: properties.title,
          sheetId: properties.sheetId, rowNumber: index + 2 });
      });
      return matches;
    }));
    locations.push(...sourceMatches.flat());
    let lastRow = lastOccupiedRow;
    for (const code of expected) {
      const source = locations.find(location => location.code === code);
      const row = await archiveCancelledOrder(token, code, reason, source, existing.get(code),
        targetProps.sheetId, targetProps.gridProperties?.rowCount || 0, lastRow);
      archivedRows.push(row);
      existing.set(code, row);
      lastRow = Math.max(lastRow, row);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'No se pudo registrar la anulación';
    return { cancelledSheet: { success: false, rowNumbers: archivedRows, message },
      deliveriesCurrent: { success: false, message: 'No se retiró de Entregas Actual porque Cancelados no quedó verificado' } };
  }

  const cancelledSheet: CancelledArchiveResult = { success: true, rowNumbers: archivedRows };
  try {
    const token = await getGoogleAccessToken();
    const unique = Array.from(new Map(locations.map(location =>
      [`${location.sheetId}:${location.rowNumber}`, location])).values());
    for (const location of unique) {
      const safeName = location.sheetName.replace(/'/g, "''");
      const current = (await getSheetValues(token, DELIVERIES_CURRENT_SHEET.spreadsheetId,
        `'${safeName}'!A${location.rowNumber}`, 'FORMATTED_VALUE'))[0]?.[0];
      if (String(current || '').trim().toUpperCase() !== location.code) {
        throw new Error(`${location.code} cambió de fila en ${location.sheetName}; no se borró ningún pedido`);
      }
    }
    const sorted = unique.sort((a, b) => a.sheetId === b.sheetId
      ? b.rowNumber - a.rowNumber : a.sheetId - b.sheetId);
    if (sorted.length) await sheetBatchUpdate(token, DELIVERIES_CURRENT_SHEET.spreadsheetId,
      sorted.map(location => ({ deleteDimension: { range: { sheetId: location.sheetId,
        dimension: 'ROWS', startIndex: location.rowNumber - 1, endIndex: location.rowNumber } } })));
    const remaining: string[] = [];
    for (const sheetName of new Set(locations.map(location => location.sheetName))) {
      const safeName = sheetName.replace(/'/g, "''");
      const rows = await getSheetValues(token, DELIVERIES_CURRENT_SHEET.spreadsheetId,
        `'${safeName}'!A2:A`, 'FORMATTED_VALUE');
      if (rows.some(row => expected.includes(String(row[0] || '').trim().toUpperCase()))) remaining.push(sheetName);
    }
    if (remaining.length) throw new Error(`El pedido sigue en ${remaining.join(', ')}`);
    return { cancelledSheet, deliveriesCurrent: { success: true,
      sheets: [...new Set(locations.map(location => location.sheetName))] } };
  } catch (error) {
    return { cancelledSheet, deliveriesCurrent: { success: false,
      message: error instanceof Error ? error.message : 'No se pudo retirar el pedido de Entregas Actual' } };
  }
}

export async function cancelOrderInAllSheets(sellerId: string, legacyCode: string, reason?: string) {
  const config = SELLER_SHEET_CONFIG[sellerId];
  const central = await cancelOrderInSheet(CENTRAL_ORDERS_SHEET.spreadsheetId,
    CENTRAL_ORDERS_SHEET.sheetName, legacyCode, reason, 0);
  const { cancelledSheet, deliveriesCurrent } = await archiveAndRemoveCancelledOrders(legacyCode, reason || 'Sin motivo');
  const seller = cancelledSheet.success && deliveriesCurrent.success && config?.enabled
    ? await cancelOrderInSellerSheet(config.spreadsheetId, config.sheetName, legacyCode, reason)
    : {success:false, message: !config?.enabled ? 'La planilla de la vendedora no está habilitada' :
      'Se conservó el estado de la vendedora porque falta completar la anulación en Logística'};
  return { seller, central, cancelledSheet, deliveriesCurrent };
}

/** Reconciles a reactivated order by code; safe to run again after a partial failure. */
export async function reactivateOrderInAllSheets(
  sellerId: string, legacyCode: string, order: SheetOrderPayload
) {
  const codes = [...new Set(legacyCode.split(/[\\/,]/).map(code => code.trim().toUpperCase()).filter(Boolean))];
  if (!codes.length) throw new Error('El pedido no tiene código de planilla');
  const itemChunks = splitOrderItemsForRows(order, codes.length);
  const deliveryResults: OperationalSheetSyncResult[] = [];

  for (const [index, code] of codes.entries()) {
    const rowOrder = makeContinuationOrder(order, itemChunks[index], codes, index);
    let location: string | undefined;
    for (const sheetName of DELIVERIES_CURRENT_SHEET.sheetNames) {
      if ((await findOrderRowsInSheet(DELIVERIES_CURRENT_SHEET.spreadsheetId,
        sheetName, DELIVERIES_CURRENT_SHEET.codeColumn, code)).length) {
        location = sheetName;
        break;
      }
    }
    const result = location
      ? await updateOrderInOperationalSheet(DELIVERIES_CURRENT_SHEET.spreadsheetId,
          location, DELIVERIES_CURRENT_SHEET.codeColumn,
          DELIVERIES_CURRENT_SHEET.columnOffset, code, rowOrder)
      : await appendOrderToOperationalSheet(DELIVERIES_CURRENT_SHEET.spreadsheetId,
          'Vendedores', DELIVERIES_CURRENT_SHEET.columnOffset, [code], rowOrder);
    deliveryResults.push(result);
    if (!result.success) throw new Error(`Entregas Actual (${code}): ${result.message || 'No se pudo actualizar'}`);
    if (location) {
      const locationRows = await findOrderRowsInSheet(DELIVERIES_CURRENT_SHEET.spreadsheetId,
        location, DELIVERIES_CURRENT_SHEET.codeColumn, code);
      const rowNumber = locationRows[0]?.rowNumber;
      if (!rowNumber) throw new Error(`No se pudo verificar ${code} en Entregas Actual`);
      const token = await getGoogleAccessToken();
      const statusRange = `'${location.replace(/'/g, "''")}'!P${rowNumber}`;
      const status = String((await getSheetValues(token, DELIVERIES_CURRENT_SHEET.spreadsheetId,
        statusRange, 'FORMATTED_VALUE'))[0]?.[0] || '');
      if (/anulad|cancelad/i.test(status)) {
        const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${DELIVERIES_CURRENT_SHEET.spreadsheetId}/values:batchUpdate`, {
          method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ valueInputOption: 'RAW',
            data: [{ range: statusRange, values: [['🔸 Validado']] }] })
        });
        if (!response.ok) throw new Error(`No se pudo reactivar el estado de ${code} en Entregas Actual`);
      }
    }
  }

  // Remove all matching archive rows, including duplicates from an earlier attempt.
  const token = await getGoogleAccessToken();
  const archiveId = LOGISTICS_CANCELLED_SHEET.spreadsheetId;
  const archiveName = LOGISTICS_CANCELLED_SHEET.sheetName;
  const metadataRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${archiveId}?fields=sheets.properties`,
    { headers: { Authorization: `Bearer ${token}` } });
  if (!metadataRes.ok) throw new Error('No se pudo consultar Cancelados');
  const metadata = await metadataRes.json() as { sheets?: Array<{properties: SheetProperties}> };
  const archiveSheet = metadata.sheets?.map(sheet => sheet.properties)
    .find(sheet => sheet.title === archiveName);
  if (!archiveSheet) throw new Error('No se encontró la hoja Cancelados');
  const archivedCodes = await getSheetValues(token, archiveId, `'${archiveName}'!D3:D`, 'FORMATTED_VALUE');
  const archiveRows = archivedCodes.flatMap((row, index) =>
    codes.includes(String(row[0] || '').trim().toUpperCase()) ? [index + 3] : []);
  if (archiveRows.length) {
    await sheetBatchUpdate(token, archiveId, archiveRows.sort((a, b) => b - a).map(row => ({
      deleteDimension: { range: { sheetId: archiveSheet.sheetId,
        dimension: 'ROWS', startIndex: row - 1, endIndex: row } }
    })));
  }
  const remaining = await getSheetValues(token, archiveId, `'${archiveName}'!D3:D`, 'FORMATTED_VALUE');
  if (remaining.some(row => codes.includes(String(row[0] || '').trim().toUpperCase()))) {
    throw new Error('El pedido todavía figura en Cancelados');
  }

  const centralResults: OperationalSheetSyncResult[] = [];
  for (const [index, code] of codes.entries()) {
    const rowOrder = makeContinuationOrder(order, itemChunks[index], codes, index);
    const exists = (await findOrderRowsInSheet(CENTRAL_ORDERS_SHEET.spreadsheetId,
      CENTRAL_ORDERS_SHEET.sheetName, CENTRAL_ORDERS_SHEET.codeColumn, code)).length > 0;
    const result = exists
      ? await updateOrderInOperationalSheet(CENTRAL_ORDERS_SHEET.spreadsheetId,
          CENTRAL_ORDERS_SHEET.sheetName, CENTRAL_ORDERS_SHEET.codeColumn,
          CENTRAL_ORDERS_SHEET.columnOffset, code, rowOrder, undefined, '🔹 Pasado')
      : await appendOrderToOperationalSheet(CENTRAL_ORDERS_SHEET.spreadsheetId,
          CENTRAL_ORDERS_SHEET.sheetName, CENTRAL_ORDERS_SHEET.columnOffset, [code], rowOrder);
    centralResults.push(result);
    if (!result.success) throw new Error(`Central (${code}): ${result.message || 'No se pudo actualizar'}`);
  }

  const config = SELLER_SHEET_CONFIG[sellerId];
  const seller = config?.enabled
    ? await updateOrderInSellerSheet(config.spreadsheetId, config.sheetName,
        legacyCode, order, undefined, '🔹 Pasado')
    : { success: true, message: 'Sin planilla de vendedora habilitada' };
  return { deliveriesCurrent: deliveryResults, cancelledRowsRemoved: archiveRows,
    central: centralResults, seller };
}

const sheetIdCache: Record<string, number> = {
  'Pendientes': 1414092286
};

async function getSheetIdByTitle(spreadsheetId: string, sheetTitle: string, token: string, allowFallback = true): Promise<number> {
  const cacheKey = `${spreadsheetId}_${sheetTitle}`;
  if (sheetIdCache[cacheKey] !== undefined) {
    return sheetIdCache[cacheKey];
  }

  try {
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.ok) {
      const data = await res.json();
      const match = data.sheets?.find((s: any) => s.properties?.title?.toLowerCase() === sheetTitle.toLowerCase());
      if (match && match.properties?.sheetId !== undefined) {
        sheetIdCache[cacheKey] = match.properties.sheetId;
        return match.properties.sheetId;
      }
    }
  } catch (err) {
    console.warn(`Could not lookup sheetId for ${sheetTitle} in ${spreadsheetId}:`, err);
  }

  if (!allowFallback) throw new Error(`No se pudo verificar la pestaña ${sheetTitle}.`);
  return sheetIdCache[sheetTitle] || 1414092286;
}

/**
 * Aplica formato en Columna K (Aclaraciones / Detalle Entrega):
 * - Fondo amarillo (#FFFF00)
 * - Letras negras en negrita (#000000)
 */
export async function formatSheetNoteCell(
  spreadsheetId: string,
  sheetName: string = 'Pendientes',
  rowNumber: number,
  token?: string
): Promise<void> {
  const authToken = token || await getGoogleAccessToken();
  const sheetId = await getSheetIdByTitle(spreadsheetId, sheetName, authToken);

  await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${authToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      requests: [
        {
          repeatCell: {
            range: {
              sheetId: sheetId,
              startRowIndex: rowNumber - 1,
              endRowIndex: rowNumber,
              startColumnIndex: 10, // Columna K (0-indexed)
              endColumnIndex: 11
            },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 1, green: 1, blue: 0 },
                textFormat: {
                  foregroundColor: { red: 0, green: 0, blue: 0 },
                  bold: true,
                  fontSize: 10
                }
              }
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)'
          }
        }
      ]
    })
  });
}

export const LOCALITIES_SPREADSHEET_ID = '1iNciz2d6Do7m7weYP5o9gYLIu_F-15vYL933FrAX2cs';
export const LOCALITIES_SHEET_TITLE = 'Localidades';
export const LOCALITIES_PROTECTION_DESCRIPTION = 'Solo lectura: administrado desde el ERP (Zonas y Localidades)';

export interface LocalitySheetRow {
  name: string;
  zoneName: string;
  schedule?: string;
  headquarters?: string;
}

export interface LocalitiesSheetMetadata {
  sheetId: number;
  rowCount: number;
  isProtected: boolean;
  protectedRangeIds: number[];
  serviceAccountEmail: string | null;
}

function normalizeLocalitySheetKey(value: string): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export async function getLocalitiesSheetMetadata(): Promise<LocalitiesSheetMetadata> {
  const token = await getGoogleAccessToken();
  const creds = getCredentials();
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${LOCALITIES_SPREADSHEET_ID}?fields=sheets(properties(sheetId,title,gridProperties(rowCount)),protectedRanges(protectedRangeId,description,warningOnly,range))`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store'
  });
  if (!res.ok) {
    throw new Error(`No se pudo consultar la planilla de Localidades (${res.status}): ${await res.text()}`);
  }
  const meta = await res.json();
  const sheet = (meta.sheets || []).find((s: any) => s.properties?.title === LOCALITIES_SHEET_TITLE) || meta.sheets?.[0];
  if (!sheet?.properties) {
    throw new Error(`No se encontró la hoja "${LOCALITIES_SHEET_TITLE}" en la planilla de Localidades.`);
  }
  const sheetId: number = sheet.properties.sheetId;
  const rowCount: number = sheet.properties.gridProperties?.rowCount || 1000;
  const ranges = Array.isArray(sheet.protectedRanges) ? sheet.protectedRanges : [];
  const fullSheetLocks = ranges.filter((pr: any) => {
    if (pr.warningOnly) return false;
    const r = pr.range || {};
    const coversWholeSheet = r.startRowIndex === undefined && r.endRowIndex === undefined && r.startColumnIndex === undefined && r.endColumnIndex === undefined;
    return coversWholeSheet || pr.description === LOCALITIES_PROTECTION_DESCRIPTION;
  });

  return {
    sheetId,
    rowCount,
    isProtected: fullSheetLocks.length > 0,
    protectedRangeIds: fullSheetLocks.map((pr: any) => pr.protectedRangeId).filter((id: any) => typeof id === 'number'),
    serviceAccountEmail: creds?.client_email || null
  };
}

export async function protectLocalitiesSheetReadOnly(): Promise<{
  success: boolean;
  alreadyProtected?: boolean;
  protectedRangeId?: number;
  message?: string;
}> {
  try {
    const token = await getGoogleAccessToken();
    const meta = await getLocalitiesSheetMetadata();
    if (meta.isProtected) {
      return {
        success: true,
        alreadyProtected: true,
        protectedRangeId: meta.protectedRangeIds[0],
        message: 'La hoja "Localidades" ya estaba protegida como solo lectura.'
      };
    }

    const editorsUsers = meta.serviceAccountEmail ? [meta.serviceAccountEmail] : [];
    const res = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${LOCALITIES_SPREADSHEET_ID}:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        requests: [
          {
            addProtectedRange: {
              protectedRange: {
                range: { sheetId: meta.sheetId },
                description: LOCALITIES_PROTECTION_DESCRIPTION,
                warningOnly: false,
                editors: {
                  users: editorsUsers,
                  domainUsersCanEdit: false
                }
              }
            }
          }
        ]
      })
    });

    if (!res.ok) {
      const errorText = await res.text();
      return {
        success: false,
        message: `No se pudo proteger la hoja (${res.status}): ${errorText}`
      };
    }

    const body = await res.json();
    const protectedRangeId = body?.replies?.[0]?.addProtectedRange?.protectedRange?.protectedRangeId;
    return {
      success: true,
      alreadyProtected: false,
      protectedRangeId,
      message: 'Hoja "Localidades" protegida como solo lectura (solo el ERP puede escribir).'
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Error al proteger la planilla de Localidades.'
    };
  }
}

export async function syncLocalitiesSnapshotToGoogleSheet(
  rows: LocalitySheetRow[]
): Promise<{ success: boolean; writtenRows: number; message?: string }> {
  try {
    const token = await getGoogleAccessToken();
    const [meta, existingValues] = await Promise.all([
      getLocalitiesSheetMetadata(),
      fetchSpreadsheetValues(LOCALITIES_SPREADSHEET_ID, `'${LOCALITIES_SHEET_TITLE}'!A1:D`)
    ]);

    // Conservar la sede (col D) que ya tuviera cada localidad en la planilla, por defecto 'BA'
    const existingHqByKey = new Map<string, string>();
    for (let i = 1; i < existingValues.length; i++) {
      const row = existingValues[i];
      const key = normalizeLocalitySheetKey(row?.[0] || '');
      const hq = (row?.[3] || '').trim();
      if (key && hq) existingHqByKey.set(key, hq);
    }

    const sorted = [...rows].sort((a, b) =>
      a.zoneName.localeCompare(b.zoneName, 'es') || a.name.localeCompare(b.name, 'es')
    );

    const headerRow: string[] = [
      existingValues[0]?.[0]?.trim() || 'Localidad',
      existingValues[0]?.[1]?.trim() || 'Zona',
      existingValues[0]?.[2]?.trim() || '',
      existingValues[0]?.[3]?.trim() || 'Sede'
    ];

    const values: string[][] = [
      headerRow,
      ...sorted.map((item) => {
        const key = normalizeLocalitySheetKey(item.name);
        const hq = item.headquarters?.trim() || existingHqByKey.get(key) || 'BA';
        return [item.name.trim(), item.zoneName.trim(), (item.schedule || '').trim(), hq];
      })
    ];

    const requiredRows = values.length;
    if (meta.rowCount < requiredRows) {
      const growRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${LOCALITIES_SPREADSHEET_ID}:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          requests: [
            {
              appendDimension: {
                sheetId: meta.sheetId,
                dimension: 'ROWS',
                length: requiredRows - meta.rowCount + 20
              }
            }
          ]
        })
      });
      if (!growRes.ok) {
        throw new Error(`No se pudo ampliar la planilla de Localidades (${growRes.status}): ${await growRes.text()}`);
      }
    }

    const updateRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${LOCALITIES_SPREADSHEET_ID}/values:batchUpdate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: [
          {
            range: `'${LOCALITIES_SHEET_TITLE}'!A1:D${requiredRows}`,
            values
          }
        ]
      })
    });

    if (!updateRes.ok) {
      const errorText = await updateRes.text();
      return {
        success: false,
        writtenRows: 0,
        message: `Google Sheets error (${updateRes.status}): ${errorText}`
      };
    }

    const totalClearTo = Math.max(meta.rowCount, existingValues.length);
    if (totalClearTo > requiredRows) {
      const clearRange = encodeURIComponent(`'${LOCALITIES_SHEET_TITLE}'!A${requiredRows + 1}:D${totalClearTo}`);
      const clearRes = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${LOCALITIES_SPREADSHEET_ID}/values/${clearRange}:clear`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json'
        }
      });
      if (!clearRes.ok) {
        console.warn(`[GoogleSheets] Advertencia al limpiar filas sobrantes de Localidades: ${clearRes.status} ${await clearRes.text()}`);
      }
    }

    return {
      success: true,
      writtenRows: sorted.length,
      message: `Respaldo actualizado en la planilla (${sorted.length} localidades activas).`
    };
  } catch (err: any) {
    console.error('[GoogleSheets] Excepción en syncLocalitiesSnapshotToGoogleSheet:', err);
    return {
      success: false,
      writtenRows: 0,
      message: err?.message || 'Error al actualizar respaldo en Google Sheets.'
    };
  }
}

export async function appendLocalityToGoogleSheet(
  localityName: string,
  zoneName: string,
  schedule?: string
): Promise<{ success: boolean; message?: string }> {
  try {
    const token = await getGoogleAccessToken();
    const range = encodeURIComponent('Localidades!A:D');
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${LOCALITIES_SPREADSHEET_ID}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        range: 'Localidades!A:D',
        majorDimension: 'ROWS',
        values: [
          [localityName, zoneName, schedule || '', 'BA']
        ]
      })
    });

    if (!res.ok) {
      const errorText = await res.text();
      console.warn(`[GoogleSheets] Error al agregar fila en Localidades: ${res.status} ${errorText}`);
      if (errorText.includes('protected cell') || errorText.includes('protected range') || errorText.includes('edit a protected')) {
        return {
          success: false,
          message: 'La hoja "Localidades" tiene un rango protegido (candado) en Google Sheets. Se requiere permitir a la cuenta de servicio la edición para sincronizar.'
        };
      }
      return {
        success: false,
        message: `Google Sheets error (${res.status}): ${errorText}`
      };
    }

    return {
      success: true,
      message: 'Localidad agregada exitosamente a la planilla de Google Sheets'
    };
  } catch (err: any) {
    console.error('[GoogleSheets] Excepción en appendLocalityToGoogleSheet:', err);
    return {
      success: false,
      message: err.message || 'Error al conectar con Google Sheets'
    };
  }
}

export const GAS_SPREADSHEET_ID = '1k112jRkUR6SqMtjHg0rWzFF3iyHNa-VBiVSs3GoEnko';

export interface GasSheetEventPayload {
  eventDate: string; // YYYY-MM-DD
  eventTime?: string; // HH:MM (24h)
  eventType: 'Recarga' | 'Lectura';
  percentageBefore?: number;
  chargeLiters?: number;
  percentageAfter?: number;
  pricePerLiter?: number;
  receiptNumber?: string;
  observations?: string;
}

export async function appendGasEventToGoogleSheet(
  payload: GasSheetEventPayload
): Promise<{ success: boolean; rowNumber?: number; message?: string }> {
  try {
    const token = await getGoogleAccessToken();
    const parts = payload.eventDate.split('-');
    const arDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : payload.eventDate;
    const range = encodeURIComponent("'Carga'!A:I");
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${GAS_SPREADSHEET_ID}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

    const row: Array<string | number> = [
      arDate,
      (payload.eventTime || '').trim(),
      payload.eventType,
      payload.percentageBefore && payload.percentageBefore > 0 ? payload.percentageBefore : '',
      payload.chargeLiters && payload.chargeLiters > 0 ? payload.chargeLiters : '',
      payload.percentageAfter && payload.percentageAfter > 0 ? payload.percentageAfter : '',
      payload.pricePerLiter && payload.pricePerLiter > 0 ? payload.pricePerLiter : '',
      (payload.receiptNumber || '').trim(),
      (payload.observations || '').trim(),
    ];

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        range: "'Carga'!A:I",
        majorDimension: 'ROWS',
        values: [row]
      })
    });

    if (!res.ok) {
      const errorText = await res.text();
      return {
        success: false,
        message: `Google Sheets error (${res.status}): ${errorText}`
      };
    }

    const body = await res.json();
    const updatedRange: string = body?.updates?.updatedRange || '';
    const rowMatch = updatedRange.match(/![A-Z]+(\d+):/i) || updatedRange.match(/(\d+)$/);
    const rowNumber = rowMatch ? parseInt(rowMatch[1], 10) : undefined;

    return {
      success: true,
      rowNumber,
      message: 'Evento de gas respaldado automáticamente en Google Sheets (Carga).'
    };
  } catch (err: unknown) {
    return {
      success: false,
      message: err instanceof Error ? err.message : 'Error al respaldar evento de gas en Google Sheets.'
    };
  }
}

export const CARRIER_TARIFF_SPREADSHEET_ID = '1_En98ou78s8DL8KWO2qt641PyQ5Y-XtElHOp-Q8iL-g';

export interface CarrierTariffSheetPayload {
  label: string;
  baseDay?: number | null;
  hour?: number | null;
  extraHour?: number | null;
  extraKm?: number | null;
  companion?: number | null;
  includedKm?: number | null;
  bonus?: number | null;
  active?: boolean;
  includesTolls?: boolean | null;
}

/**
 * #6 Respaldo de tarifas de fleteros (ERP -> 🔴Costo por Entregas - Zono -> TarifaVehicular!A:J).
 * Conserva vivas las fórmulas IMPORTRANGE de Entregas Actual durante la transición.
 */
export async function appendCarrierTariffToGoogleSheet(
  payload: CarrierTariffSheetPayload
): Promise<{ success: boolean; rowNumber?: number; message?: string }> {
  try {
    const token = await getGoogleAccessToken();
    const range = encodeURIComponent("'TarifaVehicular'!A:J");
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${CARRIER_TARIFF_SPREADSHEET_ID}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;
    const numOrEmpty = (v?: number | null) => (typeof v === 'number' && Number.isFinite(v) ? v : '');
    const row: Array<string | number> = [
      payload.label.trim(),
      numOrEmpty(payload.baseDay),
      numOrEmpty(payload.hour),
      numOrEmpty(payload.extraHour),
      numOrEmpty(payload.extraKm),
      numOrEmpty(payload.companion),
      numOrEmpty(payload.includedKm),
      numOrEmpty(payload.bonus),
      payload.active === false ? 'NO' : 'SI',
      payload.includesTolls === true ? 'SI' : payload.includesTolls === false ? 'NO' : '',
    ];

    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ range: "'TarifaVehicular'!A:J", majorDimension: 'ROWS', values: [row] })
    });
    if (!res.ok) {
      return { success: false, message: `Google Sheets error (${res.status}): ${await res.text()}` };
    }
    const body = await res.json();
    const m = String(body?.updates?.updatedRange || '').match(/(\d+)$/);
    return { success: true, rowNumber: m ? parseInt(m[1], 10) : undefined, message: 'Tarifa respaldada en TarifaVehicular.' };
  } catch (err: unknown) {
    return { success: false, message: err instanceof Error ? err.message : 'Error al respaldar tarifa en Sheets.' };
  }
}

export const WHOLESALE_LISTS_SPREADSHEET_ID = '1lTPAMSEhGv7k0QD-N-N3FNdW59V1k31v0GknH0hEskw';
const WHOLESALE_BACKUP_TAB = 'Respaldo_ERP';

export interface WholesaleListBackupItem {
  name: string;
  category?: string;
  costBaseReal?: number;
  priceList?: number;
  priceCorralon?: number;
  priceDistributor?: number;
  isCommercialized?: boolean;
}

/**
 * #4 Respaldo de lista mayorista publicada desde el ERP hacia 🔵BD Precios - Fábrica -> Respaldo_ERP.
 * Crea la pestaña Respaldo_ERP si todavía no existe para no alterar la matriz histórica LISTAS.
 */
export async function backupWholesaleListToGoogleSheet(
  listNumber: string,
  listDate: string,
  items: WholesaleListBackupItem[]
): Promise<{ success: boolean; writtenRows: number; message?: string }> {
  try {
    const token = await getGoogleAccessToken();
    const metaRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${WHOLESALE_LISTS_SPREADSHEET_ID}?fields=sheets(properties(sheetId,title))`,
      { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }
    );
    if (!metaRes.ok) {
      return { success: false, writtenRows: 0, message: `Sheets meta error (${metaRes.status})` };
    }
    const meta = await metaRes.json();
    const hasTab = (meta.sheets || []).some((s: any) => s.properties?.title === WHOLESALE_BACKUP_TAB);
    if (!hasTab) {
      const addRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${WHOLESALE_LISTS_SPREADSHEET_ID}:batchUpdate`,
        {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ requests: [{ addSheet: { properties: { title: WHOLESALE_BACKUP_TAB } } }] })
        }
      );
      if (!addRes.ok) {
        return { success: false, writtenRows: 0, message: `No se pudo crear pestaña ${WHOLESALE_BACKUP_TAB}: ${await addRes.text()}` };
      }
      await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${WHOLESALE_LISTS_SPREADSHEET_ID}/values/${encodeURIComponent(`'${WHOLESALE_BACKUP_TAB}'!A1:I1`)}?valueInputOption=USER_ENTERED`,
        {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            values: [['Fecha Respaldo', 'Lista N°', 'Vigencia', 'Producto', 'Categoría', 'Costo Base', 'Precio Lista', 'Precio Corralón', 'Precio Distribuidor']]
          })
        }
      );
    }

    const nowAr = new Intl.DateTimeFormat('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires',
      day: '2-digit', month: '2-digit', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: false
    }).format(new Date());

    const activeItems = items.filter((i) => i.isCommercialized !== false && i.name);
    const rows = activeItems.map((i) => [
      nowAr,
      String(listNumber),
      String(listDate || ''),
      i.name,
      i.category || '',
      Math.round(Number(i.costBaseReal) || 0),
      Math.round(Number(i.priceList) || 0),
      Math.round(Number(i.priceCorralon) || 0),
      Math.round(Number(i.priceDistributor) || 0),
    ]);
    if (rows.length === 0) return { success: true, writtenRows: 0 };

    const range = encodeURIComponent(`'${WHOLESALE_BACKUP_TAB}'!A:I`);
    const appendRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${WHOLESALE_LISTS_SPREADSHEET_ID}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ range: `'${WHOLESALE_BACKUP_TAB}'!A:I`, majorDimension: 'ROWS', values: rows })
      }
    );
    if (!appendRes.ok) {
      return { success: false, writtenRows: 0, message: `Sheets append error (${appendRes.status}): ${await appendRes.text()}` };
    }
    return { success: true, writtenRows: rows.length, message: `Lista ${listNumber} respaldada en ${WHOLESALE_BACKUP_TAB} (${rows.length} productos).` };
  } catch (err: unknown) {
    return { success: false, writtenRows: 0, message: err instanceof Error ? err.message : 'Error al respaldar lista mayorista.' };
  }
}

export const BD_PRODUCTS_SPREADSHEET_ID = '1FRVREzG1O_m8SENpTv-bOgu7AmnS-Em-cxCy-5_fmGI';
export const BD_PRICES_SPREADSHEET_ID = '1K3c_6SMScaTkSI3FMDnQPVyj-c7MSqQEoWW4q3mL3Jg';

export interface ProductSheetBackupPayload {
  name: string;
  sku?: string | null;
  category?: string | null;
  brand?: string | null;
  supplierName?: string | null;
}

/**
 * #3 Respaldo de alta/actualización de producto desde el ERP hacia 🔴Zono - Data Base -> BDProductos!A:L.
 */
export async function upsertProductInBdProductosSheet(
  payload: ProductSheetBackupPayload
): Promise<{ success: boolean; updated?: boolean; rowNumber?: number; message?: string }> {
  try {
    const token = await getGoogleAccessToken();
    const existing = await fetchSpreadsheetValues(BD_PRODUCTS_SPREADSHEET_ID, "'BDProductos'!A1:L");
    const targetKey = normalizeLocalitySheetKey(payload.name);
    let existingRowIndex = -1;
    for (let i = 1; i < existing.length; i++) {
      if (normalizeLocalitySheetKey(existing[i]?.[0] || '') === targetKey) {
        existingRowIndex = i + 1;
        break;
      }
    }

    if (existingRowIndex > 0) {
      const prev = existing[existingRowIndex - 1] || [];
      const row = [
        payload.name.trim(),
        prev[1] || '',
        payload.supplierName?.trim() || prev[2] || '',
        payload.category?.trim() || prev[3] || '',
        prev[4] || '',
        prev[5] || '',
        prev[6] || '',
        prev[7] || '',
        prev[8] || '',
        prev[9] || '',
        payload.brand?.trim() || prev[10] || '',
        payload.sku?.trim() || prev[11] || '',
      ];
      const updRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${BD_PRODUCTS_SPREADSHEET_ID}/values/${encodeURIComponent(`'BDProductos'!A${existingRowIndex}:L${existingRowIndex}`)}?valueInputOption=USER_ENTERED`,
        {
          method: 'PUT',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ values: [row] })
        }
      );
      if (!updRes.ok) return { success: false, message: `Sheets update error (${updRes.status}): ${await updRes.text()}` };
      return { success: true, updated: true, rowNumber: existingRowIndex, message: 'Producto actualizado en BDProductos.' };
    }

    const row = [
      payload.name.trim(),
      '',
      payload.supplierName?.trim() || '',
      payload.category?.trim() || '',
      '', '', '', '', '', '',
      payload.brand?.trim() || '',
      payload.sku?.trim() || '',
    ];
    const appendRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${BD_PRODUCTS_SPREADSHEET_ID}/values/${encodeURIComponent("'BDProductos'!A:L")}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ range: "'BDProductos'!A:L", majorDimension: 'ROWS', values: [row] })
      }
    );
    if (!appendRes.ok) return { success: false, message: `Sheets append error (${appendRes.status}): ${await appendRes.text()}` };
    const body = await appendRes.json();
    const m = String(body?.updates?.updatedRange || '').match(/(\d+)$/);
    return { success: true, updated: false, rowNumber: m ? parseInt(m[1], 10) : undefined, message: 'Producto agregado a BDProductos.' };
  } catch (err: unknown) {
    return { success: false, message: err instanceof Error ? err.message : 'Error al respaldar producto en BDProductos.' };
  }
}

/**
 * #3 Respaldo de precio programado futuro (ERP -> BD PRECIOS -> PVP por Fecha!A:C).
 * Los precios con vigencia inmediata ya se espejan vía trigger -> zono-price-sync.
 */
export async function appendScheduledPriceToGoogleSheet(
  effectiveDateIso: string,
  productName: string,
  price: number
): Promise<{ success: boolean; message?: string }> {
  try {
    const token = await getGoogleAccessToken();
    const parts = effectiveDateIso.split('-');
    const arDate = parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : effectiveDateIso;
    const range = encodeURIComponent("'PVP por Fecha'!A:C");
    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${BD_PRICES_SPREADSHEET_ID}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          range: "'PVP por Fecha'!A:C",
          majorDimension: 'ROWS',
          values: [[arDate, productName.trim(), Number(price)]]
        })
      }
    );
    if (!res.ok) return { success: false, message: `Sheets error (${res.status}): ${await res.text()}` };
    return { success: true, message: 'Precio programado respaldado en BD PRECIOS.' };
  } catch (err: unknown) {
    return { success: false, message: err instanceof Error ? err.message : 'Error al respaldar precio programado.' };
  }
}

export const CLAIMS_SPREADSHEET_ID = '1PzbotWVO-iLqV0rPvH2ZlXKkMGYPTIkmBd1owU45OCo';

export interface ClaimSheetBackupPayload {
  claimCode: string;
  rowNumber?: number | null;
  groupMessage?: string;
  claimDate?: string | null; // YYYY-MM-DD
  orderCode?: string | null;
  deliveryDate?: string | null;
  orderDate?: string | null;
  deadlineDate?: string | null;
  customerName?: string | null;
  phone?: string | null;
  phone2?: string | null;
  email?: string | null;
  whaticketLink?: string | null;
  adSource?: string | null;
  detail?: string | null;
  saleOrigin?: string | null;
  sellerName?: string | null;
  status?: string | null;
  locality?: string | null;
  address?: string | null;
  mapsLink?: string | null;
  orderCategory?: string | null;
  productType?: string | null;
  paymentMethod?: string | null;
  dniCuit?: string | null;
  paymentStatus?: string | null;
  depositOrPaidAmount?: number | null;
  freightType?: string | null;
  freightCost?: number | null;
  items?: SheetOrderItem[];
}

const CLAIM_PRODUCT_SLOTS: Array<[string, string, string, string]> = [
  ['AG', 'AH', 'AI', 'AJ'],
  ['AK', 'AL', 'AM', 'AN'],
  ['AO', 'AP', 'AQ', 'AR'],
  ['AS', 'AT', 'AU', 'AV'],
  ['AW', 'AX', 'AY', 'AZ'],
  ['BA', 'BB', 'BC', 'BD'],
  ['BE', 'BF', 'BG', 'BH'],
  ['BI', 'BJ', 'BK', 'BL'],
  ['BM', 'BN', 'BO', 'BP'],
  ['BQ', 'BR', 'BS', 'BT'],
  ['BU', 'BV', 'BW', 'BX'],
  ['BY', 'BZ', 'CA', 'CB'],
];

/**
 * #10 Respaldo completo de reclamo + pedido original desde el ERP hacia Reclamos general -> Pendientes!A:CB.
 * Preserva la fórmula del mensaje en columna B y replica categoría (W), pago (X..Z), abono/flete (AA..AD),
 * fórmulas de recargo/totales (AB, AE, AF) y hasta 12 productos del pedido (AG..CB).
 */
export async function appendClaimToGoogleSheet(
  payload: ClaimSheetBackupPayload
): Promise<{ success: boolean; rowNumber?: number; message?: string }> {
  try {
    const token = await getGoogleAccessToken();
    const toAr = (iso?: string | null) => {
      if (!iso) return '';
      const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso);
    };
    const targetCode = payload.claimCode.trim().toUpperCase();

    const sheetItems: SheetOrderItem[] =
      Array.isArray(payload.items) && payload.items.length > 0
        ? payload.items.slice(0, CLAIM_PRODUCT_SLOTS.length)
        : payload.productType
          ? [{ name: payload.productType, quantity: 1, unitPrice: 0 }]
          : [];

    const normalizedCategory = normalizeCategoryForSheet(payload.orderCategory, sheetItems);
    const normalizedPayment = payload.paymentMethod ? normalizePaymentMethodForSheet(payload.paymentMethod) : '';
    const normalizedFreight = payload.freightType ? normalizeFreightForSheet(payload.freightType) : '⚪ Flete Regular';
    const normalizedLocality = payload.locality ? normalizeLocalityForSheet(payload.locality) : '';
    const normalizedSeller = payload.sellerName ? normalizeSellerNameForSheet(payload.sellerName) : '';

    // Buscar fila específica (si ya existe por claimCode) o primera fila libre en Pendientes!A3:N2000
    let targetRow: number | null = payload.rowNumber && payload.rowNumber >= 3 ? payload.rowNumber : null;
    if (!targetRow) {
      const scanRange = encodeURIComponent("'Pendientes'!A3:N2000");
      const scanRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${CLAIMS_SPREADSHEET_ID}/values/${scanRange}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (scanRes.ok) {
        const scanJson = await scanRes.json();
        const rows: string[][] = scanJson?.values || [];
        let firstFreeRow: number | null = null;
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i] || [];
          const codeA = String(r[0] || '').trim().toUpperCase();
          const isRowEmpty =
            !String(r[2] || '').trim() &&
            !String(r[3] || '').trim() &&
            !String(r[7] || '').trim() &&
            !String(r[12] || '').trim();
          if (codeA === targetCode) {
            targetRow = i + 3;
            break;
          }
          if (isRowEmpty && firstFreeRow === null) {
            firstFreeRow = i + 3;
          }
        }
        if (!targetRow && firstFreeRow !== null) {
          targetRow = firstFreeRow;
        }
      }
    }

    if (targetRow === null) {
      return { success: false, message: 'No se encontró una fila disponible en Reclamos general -> Pendientes.' };
    }

    const r = targetRow;
    const colsCtoO = [
      toAr(payload.claimDate),
      (payload.orderCode || '').trim().toUpperCase(),
      toAr(payload.deliveryDate),
      toAr(payload.orderDate),
      toAr(payload.deadlineDate),
      payload.customerName || '',
      payload.phone || '',
      payload.phone2 || '',
      payload.whaticketLink || payload.email || '',
      payload.adSource || '',
      payload.detail || '',
      payload.saleOrigin || '',
      normalizedSeller,
    ];

    const colsStoAF = [
      payload.status || 'En revisión',
      normalizedLocality,
      payload.address || '',
      payload.mapsLink || '',
      normalizedCategory,
      normalizedPayment,
      payload.dniCuit || '',
      payload.paymentStatus || 'No Abonado',
      payload.depositOrPaidAmount ?? 0,
      `=IF(X${r}="";0;AE${r}*VLOOKUP(X${r};'BD Recargos'!$A:$B;2;FALSE))`,
      normalizedFreight,
      payload.freightCost ?? 0,
      `=AJ${r}+AN${r}+AR${r}+AV${r}+AZ${r}+BD${r}+BH${r}+BL${r}+BP${r}+BT${r}+BX${r}+CB${r}`,
      `=AE${r}+AB${r}-AA${r}+AD${r}`,
    ];

    const colsAGtoCB: Array<string | number> = [];
    for (let i = 0; i < CLAIM_PRODUCT_SLOTS.length; i++) {
      const [, qtyCol, priceCol] = CLAIM_PRODUCT_SLOTS[i];
      const item = sheetItems[i];
      if (item) {
        colsAGtoCB.push(
          normalizeProductNameForSheet(item.name, item.sku),
          Number(item.quantity || 1),
          Number(item.unitPrice || 0),
          `=${qtyCol}${r}*${priceCol}${r}`
        );
      } else {
        colsAGtoCB.push('', '', '', `=${qtyCol}${r}*${priceCol}${r}`);
      }
    }

    // Heredar formato y validaciones de desplegables desde la fila anterior (r - 1) si es fila >= 4
    if (r >= 4) {
      try {
        const sheetId = await getSheetIdByTitle(CLAIMS_SPREADSHEET_ID, 'Pendientes', token, false);
        if (sheetId !== null) {
          await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${CLAIMS_SPREADSHEET_ID}:batchUpdate`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              requests: [
                {
                  copyPaste: {
                    source: { sheetId, startRowIndex: r - 2, endRowIndex: r - 1, startColumnIndex: 0, endColumnIndex: 82 },
                    destination: { sheetId, startRowIndex: r - 1, endRowIndex: r, startColumnIndex: 0, endColumnIndex: 82 },
                    pasteType: 'PASTE_FORMAT',
                  },
                },
                {
                  copyPaste: {
                    source: { sheetId, startRowIndex: r - 2, endRowIndex: r - 1, startColumnIndex: 0, endColumnIndex: 82 },
                    destination: { sheetId, startRowIndex: r - 1, endRowIndex: r, startColumnIndex: 0, endColumnIndex: 82 },
                    pasteType: 'PASTE_DATA_VALIDATION',
                  },
                },
              ],
            }),
          });
        }
      } catch {
        // No bloquear el guardado de datos si falla la copia de estilos
      }
    }

    const batchRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${CLAIMS_SPREADSHEET_ID}/values:batchUpdate`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: [
            { range: `'Pendientes'!A${r}`, values: [[targetCode]] },
            { range: `'Pendientes'!C${r}:O${r}`, values: [colsCtoO] },
            { range: `'Pendientes'!S${r}:AF${r}`, values: [colsStoAF] },
            { range: `'Pendientes'!AG${r}:CB${r}`, values: [colsAGtoCB] },
          ],
        }),
      }
    );
    if (!batchRes.ok) return { success: false, message: `Sheets error (${batchRes.status}): ${await batchRes.text()}` };
    return { success: true, rowNumber: r, message: `Pedido completo y reclamo respaldados en fila ${r} de Reclamos general.` };
  } catch (err: unknown) {
    return { success: false, message: err instanceof Error ? err.message : 'Error al respaldar reclamo en Sheets.' };
  }
}

/**
 * #10b Actualiza estado y detalle de un reclamo existente en Reclamos general -> Pendientes.
 * Si no se pasa rowNumber (o no coincide con claimCode), busca el código en la columna A.
 */
export async function updateClaimInGoogleSheet(payload: {
  claimCode: string;
  rowNumber?: number | null;
  status?: string;
  detail?: string;
}): Promise<{ success: boolean; rowNumber?: number; message?: string }> {
  try {
    const token = await getGoogleAccessToken();
    const targetCode = payload.claimCode.trim().toUpperCase();
    if (!targetCode) return { success: false, message: 'Código de reclamo vacío.' };

    let resolvedRow: number | null = null;
    if (payload.rowNumber && payload.rowNumber >= 2) {
      const checkRange = encodeURIComponent(`'Pendientes'!A${payload.rowNumber}`);
      const checkRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${CLAIMS_SPREADSHEET_ID}/values/${checkRange}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (checkRes.ok) {
        const checkJson = await checkRes.json();
        const cellCode = String(checkJson?.values?.[0]?.[0] || '').trim().toUpperCase();
        if (cellCode === targetCode) resolvedRow = payload.rowNumber;
      }
    }

    if (!resolvedRow) {
      const scanRange = encodeURIComponent("'Pendientes'!A2:A5000");
      const scanRes = await fetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${CLAIMS_SPREADSHEET_ID}/values/${scanRange}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (scanRes.ok) {
        const scanJson = await scanRes.json();
        const values: string[][] = scanJson?.values || [];
        for (let i = values.length - 1; i >= 0; i--) {
          if (String(values[i]?.[0] || '').trim().toUpperCase() === targetCode) {
            resolvedRow = i + 2;
            break;
          }
        }
      }
    }

    if (!resolvedRow) {
      return { success: false, message: `No se encontró ${targetCode} en Reclamos general.` };
    }

    const dataUpdates: Array<{ range: string; values: string[][] }> = [];
    if (typeof payload.status === 'string' && payload.status.trim()) {
      dataUpdates.push({
        range: `'Pendientes'!S${resolvedRow}`,
        values: [[payload.status.trim()]],
      });
    }
    if (typeof payload.detail === 'string' && payload.detail.trim()) {
      dataUpdates.push({
        range: `'Pendientes'!M${resolvedRow}`,
        values: [[payload.detail.trim()]],
      });
    }

    if (dataUpdates.length === 0) {
      return { success: true, rowNumber: resolvedRow, message: 'Sin cambios para actualizar en Sheets.' };
    }

    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${CLAIMS_SPREADSHEET_ID}/values:batchUpdate`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data: dataUpdates }),
      }
    );
    if (!res.ok) return { success: false, rowNumber: resolvedRow, message: `Sheets error (${res.status}): ${await res.text()}` };
    return { success: true, rowNumber: resolvedRow, message: `Fila ${resolvedRow} actualizada en Reclamos general.` };
  } catch (err: unknown) {
    return { success: false, message: err instanceof Error ? err.message : 'Error al actualizar reclamo en Sheets.' };
  }
}
