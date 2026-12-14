const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const engineExports = {};
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync('src/lib/erp/replenishmentEngine.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  {
    exports: engineExports,
    require: (name) => {
      if (name === '@/lib/utils') {
        return { formatDateDDMMYYYY: (d) => String(d) };
      }
      return require(name);
    },
    Map,
    Set,
    Date,
    Math,
    Number,
    Object,
    Array,
    String,
  }
);

const { buildReplenishmentAnalysis } = engineExports;

function runSingleProduct(product, relationOverrides = {}) {
  const { items } = buildReplenishmentAnalysis({
    products: [
      {
        id: 'p1',
        name: 'GardenLife - Escalera Multifunción Alum 16 escalones (TE1700)',
        sku: 'TE1700',
        category: 'Herramientas',
        stock_physical: 5,
        stock_reserved: 20,
        stock_current: -15,
        price: 159000,
        is_active: true,
        is_discontinued: false,
        ...product,
      },
    ],
    suppliers: [
      {
        id: 's1',
        name: 'Garden Life',
        delivery_time_days: 5,
        safety_stock_days: 7,
      },
    ],
    relations: [
      {
        product_id: 'p1',
        supplier_id: 's1',
        is_primary: true,
        purchase_cost: 0,
        ...relationOverrides,
      },
    ],
    saleRecords: [
      {
        orderKey: 'ord-1',
        productId: 'p1',
        quantity: 10,
        orderDate: new Date().toISOString().slice(0, 10),
        source: 'db',
      },
    ],
    unimportedReservesMap: {},
    unimportedReservesNormMap: {},
    transitMap: {},
    transitNormMap: {},
    supplierFilterId: 's1',
    historyMode: 'days',
    customDays: 15,
    seasonalityMult: 1,
    targetDays: 30,
    graceDays: 0,
  });
  return items[0];
}

test('replenishment prioritizes unified_cost over stale cost_price', () => {
  const item = runSingleProduct({ cost_price: 118770, unified_cost: 107000 });
  assert.equal(item.unitCost, 107000);
  assert.equal(item.costSource, 'unified_cost');
  assert.equal(item.isEstimatedCost, false);
});

test('replenishment falls back to cost_price when unified_cost is null or zero', () => {
  const item = runSingleProduct({ cost_price: 95000, unified_cost: null });
  assert.equal(item.unitCost, 95000);
  assert.equal(item.costSource, 'cost_price');
  assert.equal(item.isEstimatedCost, false);
});

test('replenishment falls back to supplier cost and then 70% estimated price', () => {
  const fromSup = runSingleProduct({ cost_price: 0, unified_cost: 0 }, { purchase_cost: 88000 });
  assert.equal(fromSup.unitCost, 88000);
  assert.equal(fromSup.costSource, 'supplier');
  assert.equal(fromSup.isEstimatedCost, false);

  const estimated = runSingleProduct({ cost_price: 0, unified_cost: null, price: 100000 }, { purchase_cost: 0 });
  assert.equal(estimated.unitCost, 70000);
  assert.equal(estimated.costSource, 'estimated_70_price');
  assert.equal(estimated.isEstimatedCost, true);
});
