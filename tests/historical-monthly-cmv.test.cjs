const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function compile(file, imports = require) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    { exports, require: imports, Date, Intl, Set, Map, Math, Number, String, Object, Array },
  );
  return exports;
}

const model = compile('src/lib/costs/model.ts');
const engine = compile('src/lib/costs/engine.ts', (name) => (name === './model' ? model : require(name)));
const discounts = compile('src/lib/erp/discounts.ts');
const outlet = compile('src/lib/outletProductIdentity.ts');
const commission = compile('src/lib/sellerCommissionBase.ts', (name) =>
  name === '@/lib/erp/discounts' ? discounts : require(name),
);
const dailyMargin = compile('src/lib/costs/dailyMargin.ts', (name) => {
  if (name === './model') return model;
  if (name === './engine') return engine;
  if (name === '@/lib/erp/discounts') return discounts;
  if (name === '@/lib/outletProductIdentity') return outlet;
  if (name === '@/lib/sellerCommissionBase') return commission;
  return require(name);
});

test('daily historical CMV applies intra-month cost changes by delivery date', () => {
  const def = {
    captured: '2026-12-05',
    articles: [
      { code: 'BEIGE', name: 'Recuperado - Beige', aliases: ['Recuperado - Beige'], unit: 'kg', factor: 1, fallback: null },
      { code: 'PROD1', name: 'AquaFort - TRIC 750L Beige', aliases: ['AquaFort - TRIC 750L Beige'], unit: 'unidad', factor: 1, fallback: null },
    ],
    recipes: [
      { code: 'PROD1', name: 'AquaFort - TRIC 750L Beige', components: [{ code: 'BEIGE', name: 'Recuperado - Beige', quantity: 10, unit: 'kg' }] },
    ],
    products: [
      {
        code: 'PROD1', id: 'p-1', name: 'AquaFort - TRIC 750L Beige', family: 'AquaFort', capacity: 750,
        origin: 'Fabricación', purchaseName: 'AquaFort - TRIC 750L Beige', termination: '', price: 180000, reference: null,
        recipe: { code: 'PROD1', name: 'AquaFort - TRIC 750L Beige', components: [{ code: 'BEIGE', name: 'Recuperado - Beige', quantity: 10, unit: 'kg' }] },
      },
    ],
  };

  const purchases = [
    { key: 'C1', code: 'BEIGE', name: 'Recuperado - Beige', source: 'Centuma', row: 1, receipt: '1', vendor: 'Centuma', unit: 'kg', date: '2026-11-23', quantity: 200, cost: 4438 },
    { key: 'C2', code: 'BEIGE', name: 'Recuperado - Beige', source: 'Centuma', row: 2, receipt: '2', vendor: 'Centuma', unit: 'kg', date: '2026-12-02', quantity: 100, cost: 4046.25 },
  ];

  const current = [engine.calculate(def, purchases, def.products[0], '2026-12-05', [])];
  const dayProductCodes = new Map([
    ['2026-12-01', new Set(['PROD1'])],
    ['2026-12-02', new Set(['PROD1'])],
    ['2026-12-04', new Set(['PROD1'])],
  ]);

  const byDay = dailyMargin.buildDailyHistoricalCatalogs(def, purchases, [], current, [], dayProductCodes);
  const order = {
    id: 'o-1', legacy_code: 'JS1000', total_amount: 180000, totals: { items_subtotal: 180000 },
    order_items: [{ product_id: 'p-1', product_name: 'AquaFort - TRIC 750L Beige', quantity: 1, unit_price: 180000, subtotal: 180000, historical_unit_cost: 0 }],
  };

  // 01/12 must use the 23/11 price ($4438 * 10 * 1.05 = 46599)
  const dec01 = dailyMargin.orderMargin(order, '2026-12-01', byDay.get('2026-12-01'), 'historical', [], '2026-12-01');
  assert.equal(Math.round(dec01.cost * 100) / 100, 46599);
  assert.equal(dec01.lines[0].source, 'Materiales / compra vigentes al 01/12/2026');

  // 02/12 and 04/12 must use the 02/12 price ($4046.25 * 10 * 1.05 = 42485.625)
  const dec02 = dailyMargin.orderMargin(order, '2026-12-02', byDay.get('2026-12-02'), 'historical', [], '2026-12-02');
  assert.equal(Math.round(dec02.cost * 1000) / 1000, 42485.625);
  assert.equal(dec02.lines[0].source, 'Materiales / compra vigentes al 02/12/2026');

  const dec04 = dailyMargin.orderMargin(order, '2026-12-04', byDay.get('2026-12-04'), 'historical', [], '2026-12-04');
  assert.equal(Math.round(dec04.cost * 1000) / 1000, 42485.625);
});
