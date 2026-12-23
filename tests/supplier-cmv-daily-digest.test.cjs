const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

test('worker zono-meta-balance triggers supplier-cmv-digest at 10:00 Buenos Aires Mon-Sat and skips Sunday', async () => {
  const workerPath = path.resolve(__dirname, '../workers/zono-meta-balance/index.mjs');
  const mod = await import(pathToFileURL(workerPath).href);
  const worker = mod.default;

  const calls = [];
  const fakeEnv = {
    CLAIMS_DIGEST_SECRET: 'test-secret',
    DAILY_DELIVERY: {
      idFromName(name) {
        return name;
      },
      get(id) {
        return {
          async fetch(url) {
            calls.push({ id, url });
            return Response.json({ sent: true, sentCount: 1 });
          },
        };
      },
    },
  };

  // Wednesday 2026-12-23 10:00 Buenos Aires = 13:00 UTC
  const wed10am = Date.UTC(2026, 11, 23, 13, 0, 0);
  await worker.scheduled({ scheduledTime: wed10am }, fakeEnv);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].id, 'supplier-cmv-digest:2026-12-23');
  assert.ok(calls[0].url.includes('/supplier-cmv-digest?at='));

  // Sunday 2026-12-27 10:00 Buenos Aires = 13:00 UTC -> must skip
  calls.length = 0;
  const sun10am = Date.UTC(2026, 11, 27, 13, 0, 0);
  await worker.scheduled({ scheduledTime: sun10am }, fakeEnv);
  assert.equal(calls.length, 0);

  // Invalid hour (11:00 Buenos Aires = 14:00 UTC) -> throws
  const wed11am = Date.UTC(2026, 11, 23, 14, 0, 0);
  await assert.rejects(() => worker.scheduled({ scheduledTime: wed11am }, fakeEnv));
});

test('DailyDelivery handleSupplierCmvDigest enforces idempotency once sent', async () => {
  const workerPath = path.resolve(__dirname, '../workers/zono-meta-balance/index.mjs');
  const { DailyDelivery } = await import(pathToFileURL(workerPath).href);

  const store = new Map();
  const storage = {
    async get(k) {
      return store.get(k);
    },
    async put(k, v) {
      store.set(k, v);
    },
    async transaction(fn) {
      return fn(storage);
    },
  };

  let fetchCalls = 0;
  const origFetch = global.fetch;
  global.fetch = async (url, init) => {
    fetchCalls += 1;
    assert.equal(url, 'https://erp.zono.com.ar/api/admin/supplier-accounts/cmv-daily-digest');
    assert.equal(init.headers['x-claims-digest-secret'], 'sec-123');
    return Response.json({ ok: true, sent: true, sentCount: 1 });
  };

  try {
    const dd = new DailyDelivery({ storage }, { CLAIMS_DIGEST_SECRET: 'sec-123' });
    const now = Date.UTC(2026, 11, 23, 13, 0, 0);
    const res1 = await dd.fetch(new Request(`https://daily-delivery.internal/supplier-cmv-digest?at=${now}`));
    const body1 = await res1.json();
    assert.equal(body1.sent, true);
    assert.equal(fetchCalls, 1);

    // Second invocation on same day must be skipped without calling fetch again
    const res2 = await dd.fetch(new Request(`https://daily-delivery.internal/supplier-cmv-digest?at=${now + 300000}`));
    const body2 = await res2.json();
    assert.equal(body2.skipped, true);
    assert.equal(body2.state, 'sent');
    assert.equal(fetchCalls, 1);
  } finally {
    global.fetch = origFetch;
  }
});
