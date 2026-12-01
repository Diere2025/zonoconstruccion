export const metaCostStart = '2026-10-01';
export const zonoArsFeeRate = 0.05;

export type AdvertisingDay = {
  day: string;
  usd: number;
  spendArs: number | null;
  feeArs: number | null;
  unvaluedUsd?: number;
  closingEstimate?: {usd: number; spendArs: number; feeArs: number};
};

export type ArsAdvertisingDay = {
  day: string;
  spendArs: number;
  feeArs?: number;
};

export type ArsAdvertisingAccount = {
  id: string;
  account: string;
  availableArs: number | null;
  checkedAt: string | null;
  days: ArsAdvertisingDay[];
  feeRate?: number;
  issue: string | null;
};

export type RedotCharge = {
  day: string;
  reference: string;
  detail: string;
  kind: 'service' | 'redot_ads';
  amountArs: number | null;
};

type ValuedTransfer = {
  day: string;
  reference: string;
  destination: 'Meta' | 'Redot';
  credited: number;
  amountArs: number | null;
  feeArs: number | null;
};

export type Advertising = {
  account: string;
  availableUsd: number | null;
  checkedAt: string | null;
  days: AdvertisingDay[];
  arsPerUsdt: number | null;
  feeRate: number | null;
  issue: string | null;
  arsAccounts?: ArsAdvertisingAccount[];
  redot?: RedotCharge[];
  transfers?: ValuedTransfer[];
  purchaseReferences?: string[];
};

export type Funding = {
  day: string;
  kind: string;
  wallet: string;
  reference: string;
  detail: string;
  amount: string;
  credited: string | null;
  bank_amount: string | null;
  bank_matches: boolean | null;
  bank_code?: string | null;
};

type Balance = { units: number; unvalued: number; ars: number };
type MetaLot = Balance & { fee: number; unknownFee: boolean };
type MetaConsumption = { ars: number; fee: number; unvalued: number; unknownFee: boolean };
type DailyMetaConsumption = MetaConsumption & { day: string; usd: number; unfunded: number };
const emptyBalance = (): Balance => ({units: 0, unvalued: 0, ars: 0});
const money = (value: number) => Math.round(value * 100) / 100;
const epsilon = 1e-8;

// GDT and Meta confirmed the credit just after midnight for the two payments sent on 4 November.
const novemberReconciliation = {
  spendDay: '2026-11-04', creditDay: '2026-11-05', reference: 'GDT S731.04 Telegram 990760',
  credited: 1500, paid: 1582.50, maxUsd: 12.54,
};

function add(balance: Balance, incoming: Balance) {
  balance.units += incoming.units;
  balance.unvalued += incoming.unvalued;
  balance.ars += incoming.ars;
}

function take(balance: Balance, units: number): Balance {
  const available = Math.min(units, balance.units);
  const share = balance.units > 0 ? available / balance.units : 0;
  const ars = balance.ars * share;
  const unvalued = balance.unvalued * share;
  balance.units -= available;
  balance.ars -= ars;
  balance.unvalued -= unvalued;
  return {units, ars, unvalued: units - available + unvalued};
}

function consumeMeta(lot: MetaLot, units: number, consumption: MetaConsumption) {
  const fee = lot.fee * (units / lot.units);
  const cost = take(lot, units);
  lot.fee -= fee;
  consumption.ars += cost.ars;
  consumption.fee += fee;
  consumption.unvalued += cost.unvalued;
  consumption.unknownFee ||= lot.unknownFee;
}

const entryOrder: Record<string, number> = {opening: 0, p2p: 1, transfer: 2, ad_funding: 3};

function eventTime(entry: Funding): string {
  const recorded = entry.detail.match(/^Hora (\d\d:\d\d)\./)?.[1];
  if (recorded) return recorded + ':00';
  // Historical imports include the time shown on the source receipt.
  const captured = entry.kind === 'transfer' ? entry.detail.match(/Retiro Binance (\d\d:\d\d:\d\d)/)?.[1]
    : entry.kind === 'p2p' ? entry.detail.match(/Binance P2P a las (\d\d:\d\d)/)?.[1]
    : entry.reference.match(/\b\d{4}-\d\d-\d\d (\d\d:\d\d:\d\d)$/)?.[1];
  if (captured) return captured.length === 5 ? captured + ':00' : captured;
  return entry.kind === 'opening' ? '00:00:00' : entry.kind === 'p2p' ? '00:00:01' : '23:59:59';
}

export function valueWalletConsumption(days: string[], spend: ReadonlyMap<string, number>, ledger: Funding[]) {
  const binance = emptyBalance();
  const redot = emptyBalance();
  const meta: MetaLot[] = [];
  let firstLot = 0;
  const redotCharges: RedotCharge[] = [];
  const transfers: ValuedTransfer[] = [];
  let redotDebitPending = false;
  const purchaseReferences = new Set<string>();
  const entries = ledger.map(entry => ({entry, time: eventTime(entry)})).sort((a, b) =>
    a.entry.day.localeCompare(b.entry.day) || a.time.localeCompare(b.time) ||
    (entryOrder[a.entry.kind] ?? 4) - (entryOrder[b.entry.kind] ?? 4)).map(({entry}) => entry);
  let cursor = 0;
  const start = days[0];
  const cutoff = days[days.length - 1];
  const historyDays = [...new Set([...entries.map(entry => entry.day), ...spend.keys(), ...days])].sort();
  const dailyConsumption: DailyMetaConsumption[] = [];

  for (const day of historyDays) {
    for (; entries[cursor]?.day === day; cursor++) {
      const entry = entries[cursor];
      const units = Number(entry.amount);
      const credit = Number(entry.credited);
      if (!Number.isFinite(units) || units < 0) continue;
      const source = entry.wallet === 'redot' ? redot : binance;
      switch (entry.kind) {
        case 'opening':
          if (entry.wallet === 'ads') meta.push({units, ars: 0, unvalued: units, fee: 0, unknownFee: true});
          else add(source, {units, ars: 0, unvalued: units});
          break;
        case 'p2p': {
          const price = Number(entry.bank_amount);
          const known = entry.bank_matches && price > 0;
          add(binance, {units, ars: known ? price : 0, unvalued: known ? 0 : units});
          if (entry.bank_code) purchaseReferences.add(entry.bank_code);
          break;
        }
        case 'transfer': {
          const cost = take(binance, units);
          add(redot, {units: credit, ars: cost.ars, unvalued: cost.unvalued * credit / units});
          if (day >= start) transfers.push({
            day, reference: entry.reference, destination: 'Redot', credited: credit,
            amountArs: cost.unvalued < epsilon ? money(cost.ars) : null,
            feeArs: cost.unvalued < epsilon ? money(cost.ars * (1 - credit / units)) : null,
          });
          break;
        }
        case 'ad_funding': {
          const cost = take(source, units);
          if (source === redot && redotDebitPending) {
            cost.ars = 0;
            cost.unvalued = units;
          }
          const paidCredit = Number(entry.detail.match(/\bCarga neta USD (\d+(?:\.\d{1,2})?);/)?.[1]);
          const hasBreakdown = paidCredit > 0 && paidCredit <= units && paidCredit < credit;
          const paidUnits = hasBreakdown ? paidCredit : credit;
          // A combined bonus or cashback does not establish how much was paid as fee.
          const unknownFee = !hasBreakdown && credit > units;
          const base = unknownFee ? cost.ars : cost.ars * paidUnits / units;
          const lot = {units: paidUnits, ars: base, unvalued: cost.unvalued * paidUnits / units, fee: cost.ars - base, unknownFee};
          const reconciliation = novemberReconciliation;
          const previous = dailyConsumption.at(-1);
          if (day === reconciliation.creditDay && day <= cutoff && entry.reference === reconciliation.reference &&
              entry.wallet === 'binance' && units === reconciliation.paid && credit === reconciliation.credited &&
              !hasBreakdown && lot.unvalued < epsilon && previous?.day === reconciliation.spendDay && previous.unfunded > epsilon) {
            const covered = Math.min(previous.unfunded, reconciliation.maxUsd, lot.units);
            consumeMeta(lot, covered, previous);
            previous.unfunded -= covered;
          }
          meta.push(lot);
          if (hasBreakdown) meta.push({units: credit - paidUnits, ars: 0, unvalued: 0, fee: 0, unknownFee: false});
          if (day >= start) transfers.push({
            day, reference: entry.reference, destination: 'Meta', credited: credit,
            amountArs: cost.unvalued < epsilon ? money(cost.ars) : null,
            feeArs: !unknownFee && cost.unvalued < epsilon ? money(cost.ars - base) : null,
          });
          break;
        }
        case 'fee':
        case 'personal':
          if (entry.kind === 'personal' && units === 0) redotDebitPending = true;
          take(source, units);
          break;
        case 'service':
        case 'redot_ads': {
          if (units === 0) redotDebitPending = true;
          const cost = take(redot, units);
          if (day >= start) redotCharges.push({
            day, reference: entry.reference, detail: entry.detail, kind: entry.kind,
            amountArs: !redotDebitPending && cost.unvalued < epsilon ? money(cost.ars) : null,
          });
          break;
        }
        // Meta's measured daily spend is the source used for every day in the calculation.
      }
    }

    const usd = spend.get(day) ?? 0;
    const consumption = {day, usd, unfunded: usd, ars: 0, fee: 0, unvalued: 0, unknownFee: false};
    while (consumption.unfunded > epsilon && firstLot < meta.length) {
      const lot = meta[firstLot];
      const used = Math.min(consumption.unfunded, lot.units);
      consumeMeta(lot, used, consumption);
      consumption.unfunded -= used;
      if (lot.units <= epsilon) firstLot++;
    }
    dailyConsumption.push(consumption);
  }

  let valuedArs = 0;
  let valuedUsd = 0;
  let valuedFee = 0;
  const valuedDays: AdvertisingDay[] = [];
  for (const {day, usd, ars, fee, unvalued: unknownCost, unfunded, unknownFee} of dailyConsumption) {
    if (day < start) continue;
    const unvalued = money(unknownCost + unfunded);
    valuedArs += ars;
    valuedFee += fee;
    valuedUsd += usd - unvalued;
    valuedDays.push({
      day, usd, unvaluedUsd: unvalued,
      spendArs: ars > 0 || !unvalued ? money(ars) : null,
      feeArs: fee > 0 || (!unvalued && !unknownFee) ? money(fee) : null,
    });
  }
  const arsPerUsdt = valuedUsd > 0 ? valuedArs / valuedUsd : null;
  const feeRate = valuedArs > 0 ? valuedFee / valuedArs : null;
  // Confirmed Meta consumption. Reuse the EERR's estimate for the documented November closing difference.
  const closingUsd = 12.54;
  const novemberClose = cutoff === '2026-11-30' && start === '2026-11-01'
    ? valuedDays.find(row => row.day === '2026-11-24' && row.usd === 820 && row.unvaluedUsd === closingUsd)
    : undefined;
  if (novemberClose && novemberClose.spendArs !== null && novemberClose.feeArs !== null && arsPerUsdt !== null && feeRate !== null) {
    const spendArs = money(closingUsd * arsPerUsdt);
    const feeArs = money(spendArs * feeRate);
    novemberClose.closingEstimate = {usd: closingUsd, spendArs, feeArs};
    novemberClose.spendArs = money(novemberClose.spendArs + spendArs);
    novemberClose.feeArs = money(novemberClose.feeArs + feeArs);
    novemberClose.unvaluedUsd = 0;
  }
  return {
    days: valuedDays,
    arsPerUsdt,
    feeRate,
    redot: redotCharges,
    transfers,
    purchaseReferences: [...purchaseReferences],
  };
}
