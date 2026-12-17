import { calculateRechargePlan, formatExactPesos, formatPesos, readFundingActivities, readRechargeDemand, readSpendCents, rechargePeriod, roundedRecharge, splitRecharge } from './metaRecharge.mjs';
export { calculateRechargePlan, rechargeNotice } from './metaRecharge.mjs';

export const zonoAccounts = [
  { id: 'act_2361501517627802', name: '1-ZONO' },
  { id: 'act_942497128185607', name: '2-ZONO' },
  { id: 'act_1394734138968323', name: '3-ZONO' },
];

export const activityFields = 'activities.limit(100){event_time,event_type,extra_data}';
export const metaHistoryLimit = 3;
const timeZone = 'America/Argentina/Buenos_Aires';

export const metaActivityDateFormat = new Intl.DateTimeFormat('es-AR', {
  timeZone, day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function dateParts(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const get = type => parts.find(p => p.type === type)?.value || '';
  return { day: get('day'), month: get('month'), year: get('year'), hour: get('hour'), minute: get('minute') };
}

export function formatShortDateTime(date) {
  const { day, month, hour, minute } = dateParts(date);
  return `${day}/${month} ${hour}:${minute}`;
}

export function formatFullDateTime(date) {
  const { day, month, year, hour, minute } = dateParts(date);
  return `${day}/${month}/${year} ${hour}:${minute}`;
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** @param {Array<{event_time?: string, event_type?: string, extra_data?: string | Record<string, unknown>}>} activities */
function creditedPayments(activities) {
  const payments = [];
  for (const activity of activities) {
    if (activity.event_type !== 'funding_event_successful') continue;
    try {
      const details = typeof activity.extra_data === 'string' ? JSON.parse(activity.extra_data) : activity.extra_data;
      const timestamp = Date.parse(activity.event_time || '');
      const amount = Number(details?.amount);
      if (details?.currency === 'ARS' && Number.isSafeInteger(amount) && amount > 0 && Number.isFinite(timestamp)) {
        payments.push({ timestamp, amount: amount / 100 });
      }
    } catch {
      continue;
    }
  }
  return payments.sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * @param {{id: string, name: string}} accountConfig
 * @param {{token: string, showHistory?: boolean, dailyOnly?: boolean, fetcher?: typeof fetch, now?: Date, onActivities?: (activities: Array<{event_time?: string, event_type?: string, extra_data?: string | Record<string, unknown>}>) => Promise<void> | void}} options
 */
export async function fetchZonoAccountSnapshot({ id, name }, { token, showHistory = false, dailyOnly = false, fetcher = fetch, now = new Date(), onActivities }) {
  const url = new URL(`https://graph.facebook.com/v24.0/${id}`);
  url.searchParams.set('fields', `id,currency,balance,amount_spent,spend_cap,is_prepay_account,${dailyOnly ? 'timezone_name' : activityFields}`);
  const response = await fetcher(url, {
    cache: 'no-store', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000),
  });
  const account = await response.json();
  if (!response.ok || account.error || account.id !== id || account.currency !== 'ARS' || typeof account.is_prepay_account !== 'boolean') {
    throw new Error(`No se pudo verificar la cuenta publicitaria ${name} en Meta.`);
  }

  const rawActivities = account.activities?.data || [];
  if (typeof onActivities === 'function') {
    try { await onActivities(rawActivities); } catch { /* best-effort persistence */ }
  }

  const payments = creditedPayments(rawActivities);
  const pendingBalance = !account.is_prepay_account && /^\d+$/.test(String(account.balance))
    ? Number(account.balance) / 100
    : null;
  const available = /^\d+$/.test(String(account.spend_cap)) && Number(account.spend_cap) > 0 && /^\d+$/.test(String(account.amount_spent))
    ? Math.max(0, Number(account.spend_cap) - Number(account.amount_spent)) / 100
    : null;

  let demand = null;
  if (!showHistory && available !== null) {
    try {
      demand = await readRechargeDemand(id, token, fetcher, now, dailyOnly);
    } catch {
      demand = null;
    }
  }

  return { id, name, available, pendingBalance, demand, payments, timezone: account.timezone_name };
}

export const suggestionUnavailable = 'No pude confirmar los datos de las tres cuentas en Meta. Volvé a intentar /sugerir en unos minutos.';

async function previousCredits(id, period, token, fetcher) {
  try {
    const activities = await readFundingActivities(id, period, token, fetcher);
    const payments = creditedPayments(activities);
    if (payments.length !== activities.length) return null;
    const unique = new Map(payments.map(p => [p.timestamp + ':' + p.amount, Math.round(p.amount * 100)]));
    return [...unique.values()].reduce((sum, cents) => sum + cents, 0);
  } catch {
    return null;
  }
}

export async function buildRechargeSuggestion(token, fetcher = fetch, now = new Date()) {
  const period = rechargePeriod(now);
  if (!period) return 'Los domingos no se sugiere una carga. El lunes se suma el gasto del sábado y del domingo.';
  try {
    const accounts = await Promise.all(zonoAccounts.map(async account => {
      const [snapshot, cents, credited] = await Promise.all([
        fetchZonoAccountSnapshot(account, { token, fetcher, now, dailyOnly: true }),
        readSpendCents(account.id, period, token, fetcher),
        previousCredits(account.id, period, token, fetcher),
      ]);
      if (![timeZone, 'America/Buenos_Aires'].includes(snapshot.timezone)) throw Error('Zona horaria sin confirmar');
      return { ...snapshot, cents, credited };
    }));
    const spend = accounts.reduce((sum, a) => sum + a.cents, 0);
    const { net, gross } = roundedRecharge(spend);
    const date = day => day.slice(5).split('-').reverse().join('/');
    const label = period.since === period.until ? 'día anterior (' + date(period.since) + ')'
      : 'sábado y domingo (' + date(period.since) + ' y ' + date(period.until) + ')';
    let credited = '<b>Sin confirmar · Revisar /cargas</b>';
    if (accounts.every(a => a.credited !== null)) {
      const netCents = accounts.reduce((sum, a) => sum + a.credited, 0);
      const feeCents = Math.round(netCents * 5 / 100);
      credited = '<b>' + formatExactPesos(netCents / 100) + '</b> netos · <b>' +
        formatExactPesos((netCents + feeCents) / 100) + '</b> con fee del 5% (Corroborar)';
    }
    const summary = 'Carga ' + label + ': ' + credited + '\n' +
      'Gasto ' + label + ': <b>' + formatExactPesos(spend / 100) + '</b>';
    if (!net) return summary + '\nCarga sugerida hoy: <b>$0</b>. No hace falta pedir alias.';
    const items = splitRecharge(accounts, gross);
    if (!items) return accounts.every(a => a.demand === 0)
      ? summary + '\nNo hay presupuestos activos para repartir la carga. Consultá /sugerir cuando se activen las campañas.'
      : suggestionUnavailable;
    const distribution = items.map(item => item.name + ': ' + formatPesos(item.load)).join('\n');
    return [
      summary,
      'Carga sugerida hoy: <b>' + formatPesos(gross) + '</b> con fee incluido',
      'Saldo puro: ' + formatPesos(net),
      'Fee 5%: ' + formatPesos(gross - net),
      '',
      '<b>Para copiar en DOUBLE+ZONO</b>',
      '<pre>¡Hola! ¿Me pasan el alias para transferir ' + formatPesos(gross) + ' con el fee incluido?',
      '',
      'Distribución del saldo puro:',
      distribution + '</pre>',
    ].join('\n');
  } catch {
    return suggestionUnavailable;
  }
}

export async function buildRechargeReply(text, token, fetcher = fetch, now = new Date()) {
  const match = text.trim().match(/^\/cargar(?:@ModificacionesZono_Bot)?\s+\$?\s*(\d+|\d{1,3}(?:\.\d{3})+)(?:,00)?(?:\s+\(fee inclu[ií]do\))?$/i);
  const gross = Number(match?.[1].replaceAll('.', ''));
  if (!Number.isSafeInteger(gross * 10000) || gross <= 0) {
    return 'Usá /cargar $1050000 con el total en pesos, incluido el fee del 5%.';
  }
  try {
    const accounts = await Promise.all(zonoAccounts.map(account =>
      fetchZonoAccountSnapshot(account, { token, fetcher, now, dailyOnly: true })
    ));
    const items = splitRecharge(accounts, gross);
    if (items) return items.map(item => '<b>' + item.name + ':</b> ' + formatExactPesos(item.load)).join('\n');
    if (accounts.every(account => account.demand === 0)) return 'No hay presupuestos activos para repartir la carga.';
  } catch {
    // A partial result could allocate the whole transfer to the wrong accounts.
  }
  return 'No pude confirmar todos los saldos y presupuestos en Meta. Volvé a intentar /cargar en unos minutos.';
}

function groupedHistory(snapshots) {
  const dates = new Map();
  let total = 0;
  for (const { data } of snapshots) {
    for (const { timestamp, amount } of data.payments) {
      const { day, month, year } = dateParts(new Date(timestamp));
      const key = year + '-' + month + '-' + day;
      const cents = Math.round(amount * 100);
      dates.set(key, (dates.get(key) || 0) + cents);
      total += cents;
    }
  }
  const lines = ['📋 <b>Historial de cargas Meta (ARS)</b>', 'Saldo puro por día · Sin fee', ''];
  for (const key of [...dates.keys()].sort().reverse()) {
    lines.push(key.split('-').reverse().join('/') + ' — ' + formatExactPesos(dates.get(key) / 100));
  }
  lines.push(dates.size ? '\n<b>Total acreditado: ' + formatExactPesos(total / 100) + '</b>' : 'Sin acreditaciones registradas.');
  return lines.join('\n');
}

/**
 * @param {{token: string, showHistory?: boolean, grouped?: boolean, readHistory?: () => Promise<Array<{account_id: string, event_time: string, amount_cents: number}>>, fetcher?: typeof fetch, now?: Date, includeTimestamp?: boolean, onActivities?: (account: {id: string, name: string}, activities: Array<{event_time?: string, event_type?: string, extra_data?: string | Record<string, unknown>}>) => Promise<void> | void}} options
 */
export async function buildZonoTelegramReport({ token, showHistory = false, grouped = false, readHistory, fetcher = fetch, now = new Date(), includeTimestamp = false, onActivities }) {
  const settled = await Promise.allSettled(
    zonoAccounts.map(account => fetchZonoAccountSnapshot(account, {
      token,
      showHistory,
      fetcher,
      now,
      onActivities: onActivities ? raw => onActivities(account, raw) : undefined,
    }))
  );

  if (!showHistory && settled.every(result => result.status === 'rejected')) {
    throw settled[0].reason;
  }

  const snapshots = settled.map((result, index) => (
    result.status === 'fulfilled'
      ? { ok: true, data: result.value }
      : { ok: false, name: zonoAccounts[index].name }
  ));

  if (showHistory) {
    const unavailable = { text: 'No pude confirmar el historial completo. Volvé a intentar /historial en unos minutos.', urgent: false, parseMode: 'HTML' };
    if (grouped && snapshots.some(item => !item.ok)) return unavailable;
    if (readHistory) {
      try {
        const stored = await readHistory();
        for (const item of snapshots) {
          if (!item.ok) continue;
          const unique = new Map();
          for (const row of stored) {
            if (row.account_id !== item.data.id) continue;
            const timestamp = Date.parse(row.event_time);
            unique.set(timestamp + ':' + row.amount_cents, { timestamp, amount: row.amount_cents / 100 });
          }
          for (const p of item.data.payments) unique.set(p.timestamp + ':' + Math.round(p.amount * 100), p);
          item.data.payments = [...unique.values()].sort((a, b) => b.timestamp - a.timestamp);
        }
      } catch {
        if (grouped) return unavailable;
      }
    }
    if (grouped) return { text: groupedHistory(snapshots), urgent: false, parseMode: 'HTML' };
    const sections = ['📋 <b>Últimas cargas Meta (ARS)</b>'];
    for (const item of snapshots) {
      if (!item.ok) {
        sections.push(`<b>${escapeHtml(item.name)}</b>\n• Historial sin confirmar.`);
        continue;
      }
      const rows = item.data.payments
        .slice(0, metaHistoryLimit)
        .map(p => `• ${formatFullDateTime(new Date(p.timestamp))} — <b>+${formatExactPesos(p.amount)}</b>`);
      sections.push(`<b>${escapeHtml(item.data.name)}</b>\n${rows.length ? rows.join('\n') : '• Sin acreditaciones recientes.'}`);
    }
    sections.push('Total por día: /historial');
    return { text: sections.join('\n\n'), urgent: false, parseMode: 'HTML' };
  }

  const planInputs = snapshots.map(item => (
    item.ok && item.data.available !== null && item.data.demand !== null
      ? { name: item.data.name, available: item.data.available, demand: item.data.demand }
      : undefined
  ));
  const plan = calculateRechargePlan(planInputs, now);
  const loadByName = new Map(plan.ready ? plan.items.map(item => [item.name, item.load]) : []);

  let header = '📊 <b>Saldo Meta (ARS)</b>';
  if (plan.ready) {
    if (plan.net === 0) {
      header = plan.isSunday
        ? '✅ <b>Saldo Meta · Sin recarga para el lunes</b>'
        : '✅ <b>Saldo Meta · Sin recarga hoy</b>';
    } else if (plan.urgent) {
      header = `🚨 <b>Saldo Meta bajo · Transferir ${formatPesos(plan.total)}</b>`;
    } else {
      header = `💳 <b>Saldo Meta · Transferir ${formatPesos(plan.total)}</b>`;
    }
  }

  const blocks = [header];
  for (const item of snapshots) {
    if (!item.ok) {
      blocks.push(`<b>${escapeHtml(item.name)}</b>\n• Saldo sin confirmar.`);
      continue;
    }
    const { name, available, pendingBalance, demand, payments } = item.data;
    const lines = [`<b>${escapeHtml(name)}</b>`];
    if (pendingBalance !== null) {
      lines.push(`• Pendiente de pago: ${formatPesos(pendingBalance)}`);
    }
    if (available !== null) {
      const demandPart = demand !== null ? ` · Previsto: ${formatPesos(demand)}` : '';
      lines.push(`• Disponible: <b>${formatPesos(available)}</b>${demandPart}`);
    } else if (pendingBalance === null) {
      lines.push('• Saldo sin confirmar.');
    }
    if (plan.ready && plan.net > 0) {
      const load = loadByName.get(name) || 0;
      lines.push(`• Cargar: ${load > 0 ? `<b>${formatPesos(load)}</b>` : '$0'}`);
    }
    if (payments[0]) {
      lines.push(`• Último pago: ${formatShortDateTime(new Date(payments[0].timestamp))} (+${formatExactPesos(payments[0].amount)})`);
    }
    blocks.push(lines.join('\n'));
  }

  if (!plan.ready) {
    blocks.push('⚠️ Carga recomendada pendiente de cálculo.');
  } else if (plan.net === 0) {
    blocks.push(plan.isSunday
      ? '<i>Cubre el lunes con presupuestos vigentes.</i>'
      : '<i>Cubre hoy y mañana con presupuestos vigentes.</i>');
  } else {
    const coverage = plan.isSunday ? 'cubre el lunes' : 'cubre hoy y mañana';
    const summary = [
      `<b>Transferencia ${plan.isSunday ? 'lunes' : 'hoy'}</b> <i>(${coverage})</i>`,
      `• Neto Meta: ${formatPesos(plan.net)} + fee 5%: ${formatPesos(plan.fee)}`,
      `• Total a transferir: <b>${formatPesos(plan.total)}</b>`,
    ];
    if (plan.short > 0) {
      summary.push(`• ⚠️ Faltante por tope diario: <b>${formatPesos(plan.short)}</b>`);
    }
    blocks.push(summary.join('\n'));
  }

  const footer = includeTimestamp
    ? `Actualizado: ${formatFullDateTime(now)} · /cargas`
    : 'Últimas cargas: /cargas · Total por día: /historial';
  blocks.push(footer);

  return { text: blocks.join('\n\n'), urgent: Boolean(plan.urgent), parseMode: 'HTML' };
}
