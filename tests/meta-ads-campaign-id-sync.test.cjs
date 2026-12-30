const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const zonoBalance = {
  zonoAccounts: [
    { id: 'act_2361501517627802', name: '1-ZONO' },
    { id: 'act_942497128185607', name: '2-ZONO' },
    { id: 'act_1394734138968323', name: '3-ZONO' },
  ],
};

function loadRoute({ dbRows, fetchHandler, onUpsert, onDelete }) {
  const sheetSrc = fs.readFileSync('src/app/api/admin/meta-ads-sheet/route.ts', 'utf8');
  const sheetCompiled = ts.transpileModule(sheetSrc, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;

  const routeExports = {};
  vm.runInNewContext(sheetCompiled, {
    exports: routeExports,
    Date,
    Intl,
    Number,
    String,
    Array,
    Map,
    Set,
    URL,
    AbortSignal,
    console: { log() {}, warn() {}, error() {} },
    process: {
      env: {
        META_ZONO_ACCESS_TOKEN: 'zono-token',
        META_ZONO_API_VERSION: 'v24.0',
      },
    },
    fetch: fetchHandler,
    require: mod => {
      if (mod === 'next/server') return { NextResponse: { json: (body, options) => ({ body, options }) } };
      if (mod === '@supabase/supabase-js') {
        return {
          createClient: () => ({
            rpc: async () => ({ data: [], error: null }),
            from: () => ({
              select: () => ({
                gte: () => ({
                  lte: () => ({
                    order: () => ({
                      order: () => ({
                        range: async () => ({ data: dbRows, error: null }),
                      }),
                    }),
                  }),
                }),
              }),
              upsert: async (rows, opts) => {
                if (onUpsert) onUpsert(rows, opts);
                return { error: null };
              },
              delete: () => ({
                eq: (col, val) => ({
                  in: async (inCol, keys) => {
                    if (onDelete) onDelete({ col, val, inCol, keys });
                    return { error: null };
                  },
                }),
              }),
            }),
          }),
        };
      }
      if (mod === '@/lib/metaZonoBalance.mjs') return zonoBalance;
      throw new Error(`Unexpected require: ${mod}`);
    },
  });

  return routeExports;
}

test('meta-ads-sheet requests campaign_id, keys by ID:<campaign_id>, purges legacy name-keyed meta_api rows, and preserves sheet_backfill', async () => {
  const seenFields = [];
  let upsertedRows = [];
  const deletedBatches = [];

  const dbRows = [
    // Legacy name-keyed meta_api row for a renamed campaign (Universal)
    {
      record_key: '2026-12-29|3-ZONO|ZONO | WA 3454 | TERMOTANQUES UNIVERSAL | DIC-2026 ESTADO:ON',
      date_ar: '2026-12-29',
      account_name: '3-ZONO',
      currency: 'ARS',
      campaign_id: null,
      campaign_name: 'ZONO | WA 3454 | Termotanques Universal | Dic-2026 Estado:on',
      messages: 34,
      comments: 0,
      reactions: 0,
      ctr: '2.00%',
      cpr_usd: 0,
      spend_usd: 0,
      reach: 5000,
      impressions: 7000,
      frequency: 1.4,
      cpm: '$ 8.000',
      fee_percent: '5%',
      exchange_rate: 0,
      spend_ars: 55670,
      fee_ars: 2783.5,
      source: 'meta_api',
    },
    // Historical sheet_backfill row that must NEVER be deleted
    {
      record_key: '2026-12-29|S731.04|HISTORICO SHEET',
      date_ar: '2026-12-29',
      account_name: 'S731.04',
      currency: 'USD',
      campaign_id: null,
      campaign_name: 'Historico Sheet',
      messages: 10,
      comments: 0,
      reactions: 0,
      ctr: '1.50%',
      cpr_usd: 2,
      spend_usd: 20,
      reach: 1000,
      impressions: 1200,
      frequency: 1.2,
      cpm: '$ 10',
      fee_percent: '11%',
      exchange_rate: 1500,
      spend_ars: 30000,
      fee_ars: 3300,
      source: 'sheet_backfill',
    },
  ];

  const route = loadRoute({
    dbRows,
    onUpsert: rows => {
      upsertedRows = rows;
    },
    onDelete: batch => {
      deletedBatches.push(batch);
    },
    fetchHandler: async input => {
      const u = new URL(input);
      seenFields.push(u.searchParams.get('fields'));
      if (u.pathname.includes('/act_1394734138968323/insights')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: [
              {
                date_start: '2026-12-29',
                campaign_id: '120219999999999999',
                campaign_name: '📦Termotanques Universal | ZONO | WA 3454 | Estado:on',
                spend: '55670',
                actions: [{ action_type: 'onsite_conversion.messaging_conversation_started_7d', value: '34' }],
                impressions: '7000',
                reach: '5000',
                frequency: '1.4',
                ctr: '2.0',
                cpm: '8000',
              },
            ],
          }),
        };
      }
      return { ok: true, status: 200, json: async () => ({ data: [] }) };
    },
  });

  const res = await route.GET({
    url: 'https://local/api/admin/meta-ads-sheet?tab=history&dateFrom=2026-12-29&dateTo=2026-12-29',
  });

  assert.ok(seenFields.every(f => f && f.includes('campaign_id')), 'Meta insights query must request campaign_id');
  assert.equal(upsertedRows.length, 1);
  assert.equal(upsertedRows[0].campaign_id, '120219999999999999');
  assert.equal(upsertedRows[0].record_key, '2026-12-29|3-ZONO|ID:120219999999999999');
  assert.equal(upsertedRows[0].campaign_name, '📦Termotanques Universal | ZONO | WA 3454 | Estado:on');

  assert.equal(deletedBatches.length, 1);
  assert.equal(deletedBatches[0].col, 'source');
  assert.equal(deletedBatches[0].val, 'meta_api');
  assert.deepEqual(deletedBatches[0].keys, [
    '2026-12-29|3-ZONO|ZONO | WA 3454 | TERMOTANQUES UNIVERSAL | DIC-2026 ESTADO:ON',
  ]);

  // Response must contain only 2 records (the fresh Universal ID row + preserved sheet_backfill), NO duplicate
  assert.equal(res.body.records.length, 2);
  assert.equal(res.body.summary.totalMessages, 44); // 34 + 10 (not 34 + 34 + 10)
  assert.equal(res.body.summary.totalSpendArs, 85670); // 55670 + 30000
});
