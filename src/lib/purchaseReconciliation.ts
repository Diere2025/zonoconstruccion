import { isAccountDate, isUuid } from './supplierAccount';

export interface PurchaseQuotation {
  rate: number;
  date: string;
  source: string;
}
export interface BillLineInput {
  receiptItemId: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  vat: number;
  referenceUsd?: number | null;
}
export interface SupplierBillInput {
  id: string;
  requestId: string;
  version: number;
  supplierId: string;
  number: string;
  date: string;
  dueDate: string | null;
  type: 'Factura' | 'Boleta';
  currency: 'ARS' | 'USD';
  quotation?: PurchaseQuotation | null;
  perceptionsBa: number;
  perceptionsCaba: number;
  perceptionsOther: number;
  declaredTotal: number;
  notes: string;
  resolution: string;
  confirm: boolean;
  lines: BillLineInput[];
}
export const moneyRound = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
export const quotedUnitPrice = (usd: number, rate: number) => moneyRound(usd * rate);
export function billLineTotals(line: Pick<BillLineInput, 'quantity' | 'unitPrice' | 'discount' | 'vat'>) {
  const net = moneyRound(line.quantity * line.unitPrice * (1 - line.discount / 100));
  const tax = moneyRound(net * line.vat / 100);
  return { net, tax, gross: moneyRound(net + tax), cost: line.quantity > 0 ? net / line.quantity : 0 };
}
export function billTotals(lines: BillLineInput[], perceptions: number, declared: number) {
  const net = moneyRound(lines.reduce((sum, line) => sum + billLineTotals(line).net, 0));
  const tax = moneyRound(lines.reduce((sum, line) => sum + billLineTotals(line).tax, 0));
  const total = moneyRound(net + tax + perceptions);
  return { net, tax, total, difference: moneyRound(declared - total) };
}
export function validateSupplierBill(value: unknown): SupplierBillInput {
  const bill = value as SupplierBillInput;
  const amount = (n: unknown, max = 1e12): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max;
  if (!bill || !isUuid(bill.id) || !isUuid(bill.requestId) || !isUuid(bill.supplierId)
    || !Number.isSafeInteger(bill.version) || bill.version < 0
    || !['Factura', 'Boleta'].includes(bill.type) || !['ARS', 'USD'].includes(bill.currency)
    || !isAccountDate(bill.date) || (bill.dueDate !== null && !isAccountDate(bill.dueDate))
    || typeof bill.number !== 'string' || !bill.number.trim() || bill.number.trim().length > 100
    || typeof bill.confirm !== 'boolean' || typeof bill.notes !== 'string' || typeof bill.resolution !== 'string'
    || bill.notes.length > 4000 || bill.resolution.length > 4000
    || ![bill.perceptionsBa, bill.perceptionsCaba, bill.perceptionsOther, bill.declaredTotal].every(n => amount(n))
    || !Array.isArray(bill.lines) || !bill.lines.length || bill.lines.length > 500) throw new Error('Completá los datos del comprobante y sus artículos.');
  let quotation: PurchaseQuotation | null = null;
  if (bill.quotation !== undefined && bill.quotation !== null) {
    const q = bill.quotation;
    if (bill.currency !== 'ARS' || !q || typeof q !== 'object'
      || !amount(q.rate, 1e9) || q.rate <= 0
      || !isAccountDate(q.date)
      || typeof q.source !== 'string' || !q.source.trim() || q.source.trim().length > 300) {
      throw new Error('Cotización inválida: indicá fecha, referencia y tasa; la deuda es en pesos.');
    }
    quotation = { rate: q.rate, date: q.date, source: q.source.trim() };
  }
  const ids = new Set<string>();
  let referenceCount = 0;
  const normalizedLines: BillLineInput[] = [];
  for (const line of bill.lines) {
    if (!line || !isUuid(line.receiptItemId) || ids.has(line.receiptItemId)
      || !amount(line.quantity, 1e9) || line.quantity <= 0 || Math.abs(line.quantity * 1000 - Math.round(line.quantity * 1000)) > 1e-5
      || !amount(line.unitPrice) || !amount(line.discount, 100) || !amount(line.vat, 100)) throw new Error('Revisá cantidades, precios, descuentos e IVA. No repitas líneas de recepción.');
    const referenceUsd = line.referenceUsd === undefined ? null : line.referenceUsd;
    if (referenceUsd !== null) {
      referenceCount++;
      if (!quotation || !amount(referenceUsd) || line.unitPrice !== quotedUnitPrice(referenceUsd, quotation.rate)) {
        throw new Error('El precio en pesos no coincide con la referencia USD y la cotización.');
      }
    }
    ids.add(line.receiptItemId);
    normalizedLines.push({ ...line, referenceUsd });
  }
  if (quotation && referenceCount === 0) throw new Error('Falta precio de referencia USD en al menos un artículo.');
  return { ...bill, quotation, lines: normalizedLines, number: bill.number.trim(), notes: bill.notes.trim(), resolution: bill.resolution.trim() };
}
