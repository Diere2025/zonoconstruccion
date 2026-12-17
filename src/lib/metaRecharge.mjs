const step = 10000;
const grossStep = 10500;
export const formatPesos = amount => '$' + Math.round(amount).toLocaleString('es-AR');
export const formatExactPesos = amount => {
  if (Math.abs(amount - Math.round(amount)) < 0.005) return formatPesos(amount);
  return '$' + amount.toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};
const timeZone = 'America/Argentina/Buenos_Aires';

async function readPages(account, edge, params, token, fetcher) {
  const rows = [];
  const visited = new Set();
  let url = new URL('https://graph.facebook.com/v24.0/' + account + '/' + edge);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set('limit', '200');
  while (url) {
    if (url.origin !== 'https://graph.facebook.com' || visited.has(url.href)) throw Error('Paginación inválida');
    visited.add(url.href);
    const response = await fetcher(url, { cache: 'no-store', headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
    const page = await response.json();
    if (!response.ok || page.error || !Array.isArray(page.data)) throw Error('Datos de Meta sin confirmar');
    rows.push(...page.data);
    url = page.paging?.next ? new URL(page.paging.next) : null;
  }
  return rows;
}

export async function readFundingActivities(id, period, token, fetcher) {
  const start = Date.parse(period.since + 'T00:00:00-03:00');
  const end = Date.parse(period.until + 'T00:00:00-03:00') + 86400000;
  const rows = await readPages(id, 'activities', {
    fields: 'event_time,event_type,extra_data', since: String(start / 1000), until: String(end / 1000),
  }, token, fetcher);
  return rows.filter(row => {
    if (row.event_type !== 'funding_event_successful') return false;
    const timestamp = Date.parse(row.event_time);
    if (!Number.isFinite(timestamp)) throw Error('Fecha de acreditación inválida');
    return timestamp >= start && timestamp < end;
  });
}

export function rechargePeriod(now) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = type => parts.find(p => p.type === type).value;
  const today = Date.UTC(+get('year'), +get('month') - 1, +get('day'));
  const weekday = new Date(today).getUTCDay();
  if (!weekday) return null;
  const ago = n => new Date(today - n * 86400000).toISOString().slice(0, 10);
  return { since: ago(weekday === 1 ? 2 : 1), until: ago(1) };
}

export async function readSpendCents(id, period, token, fetcher) {
  const rows = await readPages(id, 'insights', {
    fields: 'date_start,spend', level: 'account', time_increment: '1', time_range: JSON.stringify(period),
  }, token, fetcher);
  const seen = new Set();
  let total = 0;
  for (const { date_start: day, spend } of rows) {
    if ((day !== period.since && day !== period.until) || seen.has(day) ||
        !/^\d+(?:\.\d{1,2})?$/.test(String(spend))) throw Error('Gasto diario inválido');
    seen.add(day);
    total += Math.round(Number(spend) * 100);
  }
  if (!Number.isSafeInteger(total)) throw Error('Gasto diario inválido');
  return total;
}

export function roundedRecharge(spendCents) {
  const units = Math.round(spendCents / (step * 100));
  return { net: units * step, gross: units * grossStep };
}

export async function readRechargeDemand(id, token, fetcher, now, dailyOnly = false) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const midnight = Date.parse(day + 'T00:00:00-03:00');
  const dayMs = 86400000;
  const [sets, spend] = await Promise.all([
    readPages(id, 'adsets', { fields: 'id,status,start_time,end_time,daily_budget,campaign{id,effective_status,daily_budget}' }, token, fetcher),
    dailyOnly ? [] : readPages(id, 'insights', { fields: 'campaign_id,adset_id,spend', level: 'adset', time_range: JSON.stringify({ since: day, until: day }) }, token, fetcher),
  ]);
  const weekday = new Date(midnight).getUTCDay();
  // On Sunday the next transfer is Monday. Otherwise reserve today's remainder and tomorrow.
  const budgets = [];
  const offsets = dailyOnly ? [0] : (weekday === 0 ? [1] : [0, 1]);
  for (const offset of offsets) {
    const from = offset ? midnight + dayMs : now.getTime();
    const until = midnight + (offset + 1) * dayMs;
    const pools = new Map();
    for (const set of sets) {
      if (!set.campaign || !set.id) throw Error('Campaña sin confirmar');
      if (set.status !== 'ACTIVE' || set.campaign.effective_status !== 'ACTIVE') continue;
      const start = Date.parse(set.start_time);
      if (dailyOnly ? start > from : start >= until) continue;
      if (Date.parse(set.end_time) <= from) continue;
      const shared = Number(set.campaign.daily_budget) > 0;
      const daily = Number(shared ? set.campaign.daily_budget : set.daily_budget) / 100;
      if (!(daily > 0) || !Number.isFinite(daily)) throw Error('Presupuesto diario sin confirmar');
      const key = shared ? set.campaign.id : set.id;
      pools.set(key, { daily, shared });
    }
    let demand = 0;
    for (const [poolId, pool] of pools) {
      const used = offset ? 0 : spend.filter(row => (pool.shared ? row.campaign_id : row.adset_id) === poolId)
        .reduce((sum, row) => sum + Number(row.spend), 0);
      if (!Number.isFinite(used)) throw Error('Gasto sin confirmar');
      demand += Math.max(0, pool.daily - used);
    }
    budgets.push(demand);
  }
  return budgets.reduce((a, b) => a + b, 0);
}

// Equalize days of coverage, excluding accounts already above the target.
export function splitRecharge(accounts, gross) {
  if (!Number.isSafeInteger(gross) || gross <= 0 || !Number.isSafeInteger(gross * 10000)) return null;
  const cents = Math.round(gross * 10000 / 105);
  if (accounts.some(a => !Number.isFinite(a.available) || !Number.isFinite(a.demand))) return null;
  const active = accounts.filter(a => a.demand > 0)
    .sort((a, b) => a.available / a.demand - b.available / b.demand);
  if (!active.length) return null;
  let funds = cents / 100;
  let budget = 0;
  for (const account of active) {
    if (budget && account.available / account.demand >= funds / budget) break;
    funds += account.available;
    budget += account.demand;
  }
  const items = accounts.map(({ name, available, demand }) => {
    const ideal = Math.max(0, demand * funds / budget - available);
    const load = Math.floor(ideal / step) * step;
    return { name, load, remainder: ideal - load };
  });
  let remaining = cents - items.reduce((sum, item) => sum + item.load * 100, 0);
  for (const item of [...items].sort((a, b) => b.remainder - a.remainder)) {
    const extra = Math.min(remaining, step * 100);
    item.load += extra / 100;
    remaining -= extra;
  }
  return items;
}

export function calculateRechargePlan(accounts, now = new Date()) {
  if (!Array.isArray(accounts) || accounts.length === 0 || accounts.some(a => !a || !Number.isFinite(a.available) || !Number.isFinite(a.demand))) {
    return { ready: false, urgent: false };
  }
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(now);
  const isSunday = weekday === 'Sun';
  const cap = weekday === 'Sat' ? 1000000 : 1350000;
  const units = accounts.map(() => 0);
  for (let n = 0; n < Math.floor(cap / grossStep); n++) {
    let chosen = -1;
    let lowest = 1;
    accounts.forEach(({ available, demand }, i) => {
      const coverage = demand > 0 ? (available + units[i] * step) / demand : Infinity;
      if (coverage < lowest) { lowest = coverage; chosen = i; }
    });
    if (chosen < 0) break;
    units[chosen]++;
  }
  const items = accounts.map((account, i) => ({
    name: account.name,
    available: account.available,
    demand: account.demand,
    load: units[i] * step,
  }));
  const net = units.reduce((sum, u) => sum + u, 0) * step;
  const fee = net / 20;
  const total = net + fee;
  const short = items.reduce((sum, item) => sum + Math.max(0, item.demand - item.available - item.load), 0);
  const urgent = short > 0 || items.some(item => item.demand > 0 && (item.available <= 0 || item.available < item.demand * 0.35));
  return { ready: true, isSunday, cap, items, net, fee, total, short, urgent };
}

export function rechargeNotice(accounts, now = new Date()) {
  const plan = calculateRechargePlan(accounts, now);
  if (!plan.ready) {
    return '⚠️ Carga recomendada pendiente de cálculo (falta confirmar saldo o presupuesto).';
  }
  const target = plan.isSunday ? 'el lunes' : 'hoy';
  const coverage = plan.isSunday ? 'cubre el lunes' : 'cubre hoy y mañana';
  if (plan.net === 0) {
    return `✅ Sin recarga necesaria para ${target} (${coverage}).`;
  }
  const lines = [
    `<b>Transferencia ${plan.isSunday ? 'lunes' : 'hoy'}</b> <i>(${coverage})</i>`,
    `• Neto Meta: ${formatPesos(plan.net)} + fee 5%: ${formatPesos(plan.fee)}`,
    `• Total a transferir: <b>${formatPesos(plan.total)}</b>`,
  ];
  if (plan.short > 0) {
    lines.push(`• ⚠️ Faltante por tope diario: <b>${formatPesos(plan.short)}</b>`);
  }
  return lines.join('\n');
}
