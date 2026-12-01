export const IMPORT_ORDER_START = '2026-01-01';

export function isHistoricalImportDate(value: unknown): boolean {
  const date = String(value || '').trim();
  const iso = /^(\d{4})-\d{2}-\d{2}(?:$|T)/.exec(date);
  const local = /^\d{1,2}\/\d{1,2}\/(\d{4}|\d{2})$/.exec(date);
  const year = iso?.[1] || local?.[1];
  return !!year && (year.length === 2 ? '20' + year : year) < IMPORT_ORDER_START.slice(0, 4);
}

/** Codes are identities, never substring matches (DB1 must not match DB10). */
export function isLogisticsOrderCode(value: string): boolean {
  return /^(?:[A-Z]+\d+|AQ-(?:[A-Z]+)?\d+)$/.test(value.trim().toUpperCase());
}

export function splitOrderCodes(value: string | null | undefined): string[] {
  return (value || '').split(/[/,]/).map(code => code.trim().toUpperCase()).filter(Boolean);
}

/** Compare complete identities, including wholesale prefixes such as AQ-FP. */
export function consecutiveOrderCodes(previous: string, incoming: string): boolean {
  const left=splitOrderCodes(previous),right=splitOrderCodes(incoming);
  if(!left.length || !right.length)return false;
  const codes=[...left,...right];
  if(new Set(codes).size!==codes.length)return false;
  const parsed=codes.map(code=>code.match(/^([A-Z]+(?:-[A-Z]*)?)(\d+)$/));
  if(parsed.some(code=>!code))return false;
  const prefix=parsed[0]![1],numbers=parsed.map(code=>Number(code![2]));
  if(parsed.some(code=>code![1]!==prefix)||numbers.some(n=>!Number.isSafeInteger(n)))return false;
  const step=numbers[1]-numbers[0];
  return Math.abs(step)===1 && numbers.slice(1).every((n,i)=>n-numbers[i]===step);
}

/** Return Spanish numeric text so the next import parser retains centavos. */
export function addSheetAmounts(left:number,right:number):string {
  return (Math.round((left+right)*100)/100).toFixed(2).replace('.',',');
}

/** Una fila de continuación no representa el detalle ni los importes del pedido completo. */
export function hasCompleteOrderCodes(incoming: string, stored: string | null | undefined): boolean {
  const received = new Set(splitOrderCodes(incoming));
  return splitOrderCodes(stored).every(code => received.has(code));
}

export function activeOrderCodes(orders: Array<{ legacy_code?: string | null; status?: string }>): Set<string> {
  const result = new Set<string>();
  for (const order of orders) {
    if (!['Pendiente', 'Confirmado', 'Entregando'].includes(order.status || '')) continue;
    for (const code of splitOrderCodes(order.legacy_code)) result.add(code);
  }
  return result;
}

export function hasActiveOrder(code: string, activeCodes: Set<string>): boolean {
  return splitOrderCodes(code).some(part => activeCodes.has(part));
}

export function syncOutcome(cancelled: boolean, problems: number): 'cancelled' | 'partial' | 'success' {
  return cancelled ? 'cancelled' : problems > 0 ? 'partial' : 'success';
}

/** Share downloads for sources that reference the same sheet during one run. */
export function oncePerKey<T>(loader: (key: string) => Promise<T>): (key: string) => Promise<T> {
  const cache = new Map<string, Promise<T>>();
  return (key: string) => {
    let pending = cache.get(key);
    if (!pending) {
      pending = loader(key).catch(error => { cache.delete(key); throw error; });
      cache.set(key, pending);
    }
    return pending;
  };
}

/**
 * Run network mutations concurrently without exceeding Cloudflare's six
 * simultaneous outgoing-connection limit.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];

  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(items.length, Math.max(1, Math.floor(concurrency)));

  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      results[index] = await mapper(items[index], index);
    }
  }));

  return results;
}
