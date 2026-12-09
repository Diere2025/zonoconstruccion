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
  let url = new URL('https://graph.facebook.com/v24.0/' + account + '/' + edge);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set('limit', '200');
  while (url) {
    if (url.origin !== 'https://graph.facebook.com') throw Error('Paginación inválida');
    const response = await fetcher(url, { cache: 'no-store', headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
    const page = await response.json();
    if (!response.ok || !Array.isArray(page.data)) throw Error('Presupuestos sin confirmar');
    rows.push(...page.data);
    url = page.paging?.next ? new URL(page.paging.next) : null;
  }
  return rows;
}

export async function readRechargeDemand(id, token, fetcher, now) {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const midnight = Date.parse(day + 'T00:00:00-03:00');
  const dayMs = 86400000;
  const [sets, spend] = await Promise.all([
    readPages(id, 'adsets', { fields: 'id,status,start_time,end_time,daily_budget,campaign{id,effective_status,daily_budget}' }, token, fetcher),
    readPages(id, 'insights', { fields: 'campaign_id,adset_id,spend', level: 'adset', time_range: JSON.stringify({ since: day, until: day }) }, token, fetcher),
  ]);
  const weekday = new Date(midnight).getUTCDay();
  // On Sunday the next transfer is Monday. Otherwise reserve today's remainder and tomorrow.
  const budgets = [];
  for (const offset of (weekday === 0 ? [1] : [0, 1])) {
    const from = offset ? midnight + dayMs : now.getTime();
    const until = midnight + (offset + 1) * dayMs;
    const pools = new Map();
    for (const set of sets) {
      if (!set.campaign || !set.id) throw Error('Campaña sin confirmar');
      if (set.status !== 'ACTIVE' || set.campaign.effective_status !== 'ACTIVE') continue;
      if (Date.parse(set.start_time) >= until || Date.parse(set.end_time) <= from) continue;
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
