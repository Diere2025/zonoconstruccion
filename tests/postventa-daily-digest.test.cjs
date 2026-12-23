/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loadTsModule(filePath, mocks = {}) {
  const source = fs.readFileSync(filePath, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(compiled, {
    exports: mod.exports,
    module: mod,
    Date,
    Intl,
    Number,
    String,
    Array,
    Map,
    Set,
    Promise,
    Error,
    encodeURIComponent,
    console,
    process: { env: {} },
    require: id => {
      if (id in mocks) return mocks[id];
      throw new Error(`Unexpected require: ${id}`);
    },
  });
  return mod.exports;
}

const lifecycle = loadTsModule('src/lib/postventa/claimLifecycle.ts');
const dailyDigest = loadTsModule('src/lib/postventa/dailyDigest.ts', {
  './claimLifecycle': lifecycle,
});

test('daily digest skips sending when there are no unvalidated claims or open provider tickets (even with CAMB in logistics)', () => {
  const res = dailyDigest.buildPostventaDailyDigest(
    {
      pendingEvaluation: [],
      acceptedPendingLoad: [],
      openProviderTickets: [],
      inLogisticsCount: 5,
    },
    { now: new Date('2026-12-23T12:00:00Z') }
  );
  assert.equal(res.shouldSend, false);
  assert.equal(res.html, '');
  assert.equal(res.counts.inLogistics, 5);
});

test('on-demand /pendientes (forceIncludeEmpty) formats a short all-clear message with logistics count', () => {
  const res = dailyDigest.buildPostventaDailyDigest(
    {
      pendingEvaluation: [],
      acceptedPendingLoad: [],
      openProviderTickets: [],
      inLogisticsCount: 4,
    },
    { now: new Date('2026-12-23T12:00:00Z'), forceIncludeEmpty: true }
  );
  assert.equal(res.shouldSend, true);
  assert.match(res.html, /23\/12\/2026/);
  assert.match(res.html, /Sin reclamos pendientes de validación/);
  assert.match(res.html, /En logística \(sin entregar\): 4/);
});

test('daily digest prioritizes unvalidated claims oldest-first with DD/MM dates, direct links, and concise supplier summary', () => {
  const res = dailyDigest.buildPostventaDailyDigest(
    {
      pendingEvaluation: [
        {
          claim_code: 'REC0881',
          customer_name: 'Ana <Prueba>',
          claim_date: '2026-12-23',
          claim_category: 'faltante',
          product_type: '',
          workflow_stage: 'en_evaluacion',
        },
        {
          claim_code: 'REC0880',
          customer_name: 'Luis Borio',
          claim_date: '2026-12-20',
          claim_category: 'falla_producto',
          product_type: '',
          workflow_stage: 'en_evaluacion',
        },
      ],
      acceptedPendingLoad: [],
      openProviderTickets: [
        {
          ticket_code: 'PROV-0001',
          supplier_name: 'Cooper',
          supplier_claim_status: 'pendiente_reclamo',
        },
        {
          ticket_code: 'PROV-0002',
          supplier_name: 'Daewoo',
          supplier_claim_status: 'reclamado',
        },
      ],
      inLogisticsCount: 6,
    },
    { now: new Date('2026-12-23T12:00:00Z') } // 09:00 AR
  );

  assert.equal(res.shouldSend, true);
  assert.match(res.html, /Postventa · Estado pendiente \(23\/12\/2026\)/);
  assert.match(res.html, /Sin validar \(2\):/);
  // Oldest claim (REC0880, 20/12) appears before newest (REC0881, 23/12)
  assert.ok(res.html.indexOf('REC0880') < res.html.indexOf('REC0881'));
  assert.match(res.html, /claim=REC0880"><b>REC0880<\/b><\/a> · Luis Borio · 20\/12 \(3 días\) · Falla de producto/);
  assert.match(res.html, /Ana &lt;Prueba&gt; · 23\/12 \(hoy\) · Faltante/);
  assert.match(res.html, /Proveedores \(2\):<\/b> 1 sin reclamar · 1 reclamado/);
  assert.match(res.html, /PROV-0001<\/b> · Cooper \(pendiente de reclamar\)/);
  assert.match(res.html, /En logística \(sin entregar\): 6/);
  // Undelivered CAMBs are NOT listed individually
  assert.doesNotMatch(res.html, /CAMB/);
});

test('worker 09:00 cron invokes /claims-digest once per day, skips Sundays, and retries after HTTP failure', async t => {
  const { default: worker, DailyDelivery } = await import('../workers/zono-meta-balance/index.mjs');
  const calls = [];
  let failFirstDigest = true;

  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const u = String(url);
    if (u.includes('/api/admin/claims/daily-digest')) {
      calls.push({ url: u, secret: options.headers['x-claims-digest-secret'] });
      if (failFirstDigest) {
        failFirstDigest = false;
        return Response.json({ error: 'temporary' }, { status: 503 });
      }
      return Response.json({ ok: true, sent: true, messageId: 777, counts: { pendingEvaluation: 1 } });
    }
    if (u.includes('api.telegram.org')) {
      return Response.json({ ok: true, result: { message_id: 1 } });
    }
    // Meta API mock for /sugerir
    if (u.includes('/activities')) return Response.json({ data: [] });
    if (u.includes('/insights')) return Response.json({ data: [{ date_start: '2026-12-22', spend: '500000' }] });
    if (u.includes('/adsets')) {
      return Response.json({ data: [{ id: 's', status: 'ACTIVE', campaign: { id: 'c', effective_status: 'ACTIVE', daily_budget: '50000000' } }] });
    }
    return Response.json({ id: 'act_x', currency: 'ARS', timezone_name: 'America/Argentina/Buenos_Aires', is_prepay_account: true, amount_spent: '0', spend_cap: '50000000' });
  });

  const objects = new Map();
  const env = {
    META_ZONO_ACCESS_TOKEN: 'fake-meta',
    LOGISTICS_TELEGRAM_BOT_TOKEN: 'fake-tg',
    CLAIMS_DIGEST_SECRET: 'digest-secret-123',
    DAILY_DELIVERY: {
      idFromName: key => key,
      get(key) {
        if (!objects.has(key)) {
          const storage = new Map();
          storage.transaction = fn => fn(storage);
          storage.put = storage.set.bind(storage);
          const obj = new DailyDelivery({ storage }, env);
          objects.set(key, { fetch: reqUrl => obj.fetch(new Request(reqUrl)) });
        }
        return objects.get(key);
      },
    },
  };

  // Sunday 20/12/2026 09:00 AR -> skipped completely
  await worker.scheduled({ scheduledTime: Date.parse('2026-12-20T12:00:00Z') }, env);
  assert.equal(calls.length, 0);

  // Wednesday 23/12/2026 09:00 AR -> first attempt returns 503 (rejects), but Meta still runs
  await assert.rejects(
    worker.scheduled({ scheduledTime: Date.parse('2026-12-23T12:00:00Z') }, env),
    /Falló el resumen diario de reclamos/
  );
  assert.equal(calls.length, 1);
  assert.equal(calls[0].secret, 'digest-secret-123');

  // 09:05 AR retry -> succeeds and stores state='sent'
  await worker.scheduled({ scheduledTime: Date.parse('2026-12-23T12:05:00Z') }, env);
  assert.equal(calls.length, 2);

  // 09:10 AR -> already sent, skips without calling API again
  await worker.scheduled({ scheduledTime: Date.parse('2026-12-23T12:10:00Z') }, env);
  assert.equal(calls.length, 2);
});
