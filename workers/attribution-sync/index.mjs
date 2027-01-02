const TIME_ZONE = 'America/Argentina/Buenos_Aires';

function argentinaTodayISO(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = type => parts.find(p => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function shiftIsoDays(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function constantTimeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function runAttributionSync(env, { daysBack = 7, maxLoops = 3 } = {}) {
  const base = String(env.ERP_BASE_URL || 'https://erp.zono.com.ar').replace(/\/+$/, '');
  const secret = String(env.ATTRIBUTION_CRON_SECRET || '').trim();
  if (!secret) {
    throw new Error('Falta configurar ATTRIBUTION_CRON_SECRET en el Worker.');
  }

  const todayAr = argentinaTodayISO();
  const dateFrom = shiftIsoDays(todayAr, -Math.max(1, Number(daysBack) || 7));
  const yesterdayAr = shiftIsoDays(todayAr, -1);

  const batches = [];
  let remaining = 1;
  let loop = 0;

  while (remaining > 0 && loop < maxLoops) {
    const res = await fetch(`${base}/api/admin/meta-ads-conversion`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-cron-secret': secret,
      },
      body: JSON.stringify({
        dateFrom,
        dateTo: todayAr,
        maxOrders: 60,
        force: false,
        syncCatalog: loop === 0,
      }),
      signal: AbortSignal.timeout(45000),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body?.success) {
      throw new Error(`Sync atribución HTTP ${res.status}: ${body?.error || 'sin detalle'}`);
    }
    batches.push({
      syncedZticketOrders: body.syncedZticketOrders || 0,
      syncedNonZticketOrders: body.syncedNonZticketOrders || 0,
      catalogSynced: body.catalogSynced || 0,
      resolvedFromMeta: body.resolvedFromMeta || 0,
      remainingPending: body.remainingPending || 0,
      errors: body.errors || 0,
    });
    remaining = Number(body.remainingPending || 0);
    loop += 1;
  }

  // Also refresh Meta daily campaign insights in Postgres for yesterday + today
  let historyRefreshed = false;
  let historyError = null;
  try {
    const histRes = await fetch(
      `${base}/api/admin/meta-ads-sheet?tab=history&dateFrom=${yesterdayAr}&dateTo=${todayAr}`,
      { signal: AbortSignal.timeout(30000) }
    );
    historyRefreshed = histRes.ok;
    if (!histRes.ok) historyError = `HTTP ${histRes.status}`;
  } catch (err) {
    historyError = err instanceof Error ? err.message : 'Error refrescando histórico Meta';
  }

  return {
    ok: true,
    ranAt: new Date().toISOString(),
    dateFrom,
    dateTo: todayAr,
    batches,
    historyRefreshed,
    historyError,
  };
}

export default {
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      runAttributionSync(env)
        .then(summary => console.log('[zono-attribution-sync] OK:', JSON.stringify(summary)))
        .catch(err => console.error('[zono-attribution-sync] ERROR:', err?.message || err))
    );
  },

  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      return Response.json({
        ok: true,
        worker: 'zono-attribution-sync',
        schedule: '15 * * * *',
        todayAr: argentinaTodayISO(),
      });
    }

    if (request.method === 'POST' && url.pathname === '/run') {
      const expected = String(env.ATTRIBUTION_CRON_SECRET || '').trim();
      const provided = String(request.headers.get('x-cron-secret') || '').trim();
      if (!expected || !constantTimeEqual(provided, expected)) {
        return Response.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
      }
      const daysBack = Number(url.searchParams.get('daysBack') || 7);
      try {
        const result = await runAttributionSync(env, { daysBack });
        return Response.json(result);
      } catch (err) {
        return Response.json(
          { ok: false, error: err instanceof Error ? err.message : 'Sync failed' },
          { status: 500 }
        );
      }
    }

    return Response.json({ ok: false, error: 'Not Found' }, { status: 404 });
  },
};
