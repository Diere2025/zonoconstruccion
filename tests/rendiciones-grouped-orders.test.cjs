const fs = require('fs');
const ts = require('typescript');
const assert = require('assert/strict');

function compile(file) {
  const exports = {};
  const source = fs.readFileSync(file, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function('exports', 'require', compiled)(exports, () => ({}));
  return exports;
}

const mod = compile('src/lib/rendiciones/groupedOrderMatch.ts');

// 1. Token splitting
assert.deepEqual(mod.splitOrderCodeTokens('JS27634 / JS27635 / JS27636'), ['JS27634', 'JS27635', 'JS27636']);
assert.deepEqual(mod.splitOrderCodeTokens('js27634, js27635'), ['JS27634', 'JS27635']);

// 2. Grouped order resolution (exact INC-5484 scenario)
const erpOrders = [
  { id: 'ord-14', legacy_code: 'JS27687' },
  { id: 'ord-grp', legacy_code: 'JS27634 / JS27635 / JS27636' },
  { id: 'ord-18', legacy_code: 'JS27699' },
];
const idx = mod.indexOrdersByCodeAndTokens(erpOrders);
assert.equal(mod.resolveOrderFromIndex('JS27687', idx)?.id, 'ord-14');
assert.equal(mod.resolveOrderFromIndex('JS27634', idx)?.id, 'ord-grp');
assert.equal(mod.resolveOrderFromIndex('JS27635', idx)?.id, 'ord-grp');
assert.equal(mod.resolveOrderFromIndex('JS27636', idx)?.id, 'ord-grp');
assert.equal(mod.resolveOrderFromIndex('JS27634 / JS27635', idx)?.id, 'ord-grp');
assert.equal(mod.resolveOrderFromIndex('JS276', idx), undefined); // no false substring match

// 3. Aggregating #15, #16, #17 belonging to the same grouped ERP order
const sheetOrders = [
  { orderCode: 'JS27687', stopOrder: 14, toCollectAmount: 197600, noCollection: false, deliveryStatus: 'Entregado' },
  { orderCode: 'JS27634', stopOrder: 15, toCollectAmount: 250000, noCollection: false, deliveryStatus: 'Entregado' },
  { orderCode: 'JS27635', stopOrder: 16, toCollectAmount: 250000, noCollection: false, deliveryStatus: 'Entregado' },
  { orderCode: 'JS27636', stopOrder: 17, toCollectAmount: 193900, noCollection: false, deliveryStatus: 'Entregado' },
  { orderCode: 'JS27699', stopOrder: 18, toCollectAmount: 342600, noCollection: false, deliveryStatus: 'Entregado' },
];

const agg = mod.aggregateDeliveriesByOrder(
  sheetOrders,
  o => mod.resolveOrderFromIndex(o.orderCode, idx)?.id || null,
  raw => ({ deliveryStatus: String(raw || 'entregado').toLowerCase(), excluded: false })
);

assert.equal(agg.length, 3);
assert.equal(agg[1].orderId, 'ord-grp');
assert.equal(agg[1].stopOrder, 15);
assert.equal(agg[1].toCollectAmount, 693900);
assert.deepEqual(agg[1].orderCodes, ['JS27634', 'JS27635', 'JS27636']);

console.log('PASS rendiciones-grouped-orders: all assertions succeeded.');
