/* eslint-disable @typescript-eslint/no-require-imports */
const test = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const zono = require('../src/lib/metaZonoBalance.mjs');
const api = {};
const js = ts.transpileModule(fs.readFileSync('src/lib/metaDailyFunding.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function('require', 'exports', js)(name => ({
  './metaZonoBalance.mjs': zono,
  './eerrNative/advertising': { zonoArsFeeRate: 0.05 },
  './metaAdAccountLoads': { toArgentinaDateISO: t => new Date(t - 10800000).toISOString().slice(0, 10) },
})[name], api);

const credits = [47000000, 41000000, 12000000].map((amount_cents, i) => ({
  account_id: zono.zonoAccounts[i].id, currency: 'ARS', event_type: 'funding_event_successful',
  event_date_ar: '2026-12-15', amount_cents,
}));
test('daily settlement excludes limits, USD and other accounts and rounds fee once', () => {
  const rows = api.dailyFunding([...credits, { ...credits[0], currency: 'USD' },
    { ...credits[0], account_id: 'other' }, { ...credits[0], event_type: 'ad_account_update_spend_limit' },
    { ...credits[0], event_date_ar: '2026-12-14', amount_cents: 95238095 }]);
  assert.deepEqual(rows, [
    { date: '2026-12-15', net: 1000000, fee: 50000, gross: 1050000 },
    { date: '2026-12-14', net: 952380.95, fee: 47619.05, gross: 1000000 },
  ]);
});
test('treasury only, exact local day and gross, excludes reversed payments', async () => {
  const days = api.dailyFunding(credits);
  const denied = { rpc: async () => ({ data: false }) };
  assert.equal(await api.compareFunding(denied, 'user', days), days);
  const payment = { id: 1, amount: 1050000, created_at: '2026-12-16T02:30:00Z', movement_code: 'PAG', category: 'Sin clasificar' };
  const db = {
    rpc: async () => ({ data: true }), from() { return this; }, select() { return this; },
    eq() { return this; }, is() { return this; }, gte() { return this; }, lte() { return this; },
    in(k) { return k === 'amount' ? this : { data: [{ reversal_of_transaction_id: 2 }] }; },
    limit() { return { data: [payment, { ...payment, id: 2 }, { ...payment, amount: 1000000 },
      { ...payment, created_at: '2026-12-16T03:00:00Z' }] }; },
  };
  assert.deepEqual((await api.compareFunding(db, 'user', days))[0].candidates, [{ code: 'PAG', category: 'Sin clasificar' }]);
});
