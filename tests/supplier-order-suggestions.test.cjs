const fs = require('fs');
const ts = require('typescript');
const assert = require('assert/strict');

function compile(file) {
  const exports = {};
  const source = fs.readFileSync(file, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const fn = new Function('exports', 'require', compiled);
  fn(exports, () => ({}));
  return exports;
}

const plastic = compile('src/lib/plasticPurchasePrices.ts');
const suggestions = compile('src/lib/supplierOrderSuggestions.ts');

// 1. readPlasticPurchasePrices returns both normalized prices map and original article labels
const mundilenoSheet = [
  ['Costo Mundileno'],
  [],
  ['Material', 46000, 46010],
  ['', 'USD', 'USD'],
  ['Virgen - Natural Sin UV', 3.01, 3.094],
  ['Virgen - Natural', 3.4, 3.4255],
  ['Recuperado - Gris', 2.55, 2.6],
  ['Recuperado - Blanco', 2.48, ''],
  ['Recuperado - Azul', '', 2.39],
  ['Recuperado- Negro económico', 2.05, 2.11],
  ['Sin precio', '', ''],
];
const parsedMundileno = plastic.readPlasticPurchasePrices(mundilenoSheet, 'mundileno');
assert.equal(parsedMundileno.prices['virgen natural sin uv'], 3.094);
assert.equal(parsedMundileno.prices['recuperado azul'], 2.39);
assert.deepEqual(parsedMundileno.articles, [
  { name: 'Virgen - Natural Sin UV', price: 3.094 },
  { name: 'Virgen - Natural', price: 3.4255 },
  { name: 'Recuperado - Gris', price: 2.6 },
  { name: 'Recuperado - Blanco', price: 2.48 },
  { name: 'Recuperado - Azul', price: 2.39 },
  { name: 'Recuperado- Negro económico', price: 2.11 },
]);

// Centuma/Victech synthetic economic black alias includes label
const centumaSheet = [
  ['Costo Centuma'],
  [],
  ['Material', 46010],
  ['', 'USD'],
  ['Recuperado - Negro', 1.84],
  ['Recuperado - Beige', 2.49],
];
const parsedCentuma = plastic.readPlasticPurchasePrices(centumaSheet, 'centuma');
assert.equal(parsedCentuma.prices['recuperado negro economico'], 1.84);
assert.ok(parsedCentuma.articles.some((a) => a.name === 'Recuperado - Negro económico' && a.price === 1.84));

// 2. supplierOrderSuggestions keeps inactive insumos, deduplicates price list items, and exposes all supplier colors
const supplierId = 'sup-mundileno';
const products = [
  { id: 'p-natural', name: 'Virgen - Natural Sin UV', sku: 'Virgen - Natural Sin UV', is_active: false, is_insumo: true },
  { id: 'p-gris', name: 'Recuperado - Gris', sku: 'Recuperado - Gris', is_active: false, is_insumo: true },
  { id: 'p-negro', name: 'Recuperado- Negro económico', sku: 'Recuperado- Negro económico', is_active: false, is_insumo: true },
  { id: 'p-beige', name: 'Recuperado - Beige', sku: 'Recuperado - Beige', is_active: false, is_insumo: true },
  { id: 'p-old', name: 'Producto_OLD', is_active: true },
  { id: 'p-disc', name: 'Producto Discontinuado', is_active: true, is_discontinued: true },
];
const history = [
  {
    product_id: 'p-natural',
    raw_product_name: 'Virgen - Natural Sin UV',
    purchase_order_id: 'po-1',
    status: 'Cumplido',
    purchase_orders: { supplier_id: supplierId, order_date: '2026-12-17', status: 'Cumplido' },
  },
  {
    product_id: 'p-natural',
    raw_product_name: 'Virgen - Natural Sin UV',
    purchase_order_id: 'po-2',
    status: 'Cumplido',
    purchase_orders: { supplier_id: supplierId, order_date: '2026-12-09', status: 'Cumplido' },
  },
  {
    product_id: null,
    raw_product_name: 'Recuperado - Blanco',
    purchase_order_id: 'po-3',
    status: 'Cumplido',
    purchase_orders: { supplier_id: supplierId, order_date: '2026-11-15', status: 'Cumplido' },
  },
  {
    product_id: 'p-old',
    raw_product_name: 'Producto_OLD',
    purchase_order_id: 'po-4',
    status: 'Cumplido',
    purchase_orders: { supplier_id: supplierId, order_date: '2026-10-01', status: 'Cumplido' },
  },
  {
    product_id: 'p-unloaded-valid',
    raw_product_name: 'Material Histórico Sin Cargar',
    purchase_order_id: 'po-5',
    status: 'Cumplido',
    purchase_orders: { supplier_id: supplierId, order_date: '2026-09-01', status: 'Cumplido' },
  },
];
const priceListItems = [
  ...parsedMundileno.articles.map((a) => ({ name: a.name, priceUsd: a.price })),
  { name: 'Recuperado - Negro económico', priceUsd: 2.11 }, // spacing variant must merge into p-negro without duplicating
  { name: 'Recuperado - Beige', priceUsd: 2.98 },
];

const list = suggestions.supplierOrderSuggestions(supplierId, products, [], history, priceListItems);
const visibleByDefault = list.filter((s) => s.frequency > 0 || s.linked || s.priceList);

// Virgen - Natural Sin UV appears first with frequency 2, linked to catalog product and priceUsd
assert.equal(visibleByDefault[0].name, 'Virgen - Natural Sin UV');
assert.equal(visibleByDefault[0].productId, 'p-natural');
assert.equal(visibleByDefault[0].frequency, 2);
assert.equal(visibleByDefault[0].priceList, true);
assert.equal(visibleByDefault[0].priceUsd, 3.094);

// Recuperado - Blanco merged between history and price list (no duplicate)
const blancos = visibleByDefault.filter((s) => /blanco/i.test(s.name));
assert.equal(blancos.length, 1);
assert.equal(blancos[0].frequency, 1);
assert.equal(blancos[0].priceList, true);
assert.equal(blancos[0].priceUsd, 2.48);

// Recuperado- Negro económico merged despite spacing difference (no duplicate)
const negros = visibleByDefault.filter((s) => /negro/i.test(s.name));
assert.equal(negros.length, 1);
assert.equal(negros[0].productId, 'p-negro');
assert.equal(negros[0].priceList, true);
assert.equal(negros[0].priceUsd, 2.11);

// Additional colors from sheet appear by default even with 0 previous POs
const azul = visibleByDefault.find((s) => s.name === 'Recuperado - Azul');
assert.ok(azul);
assert.equal(azul.productId, null);
assert.equal(azul.priceList, true);
assert.equal(azul.priceUsd, 2.39);

const virgenNatural = visibleByDefault.find((s) => s.name === 'Virgen - Natural');
assert.ok(virgenNatural);
assert.equal(virgenNatural.priceList, true);
assert.equal(virgenNatural.priceUsd, 3.4255);

const beige = visibleByDefault.find((s) => s.name === 'Recuperado - Beige');
assert.ok(beige);
assert.equal(beige.productId, 'p-beige');
assert.equal(beige.priceList, true);
assert.equal(beige.priceUsd, 2.98);

// _OLD / discontinued stay excluded; unloaded historical item is kept as fallback
assert.equal(list.some((s) => s.name === 'Producto_OLD'), false);
assert.equal(list.some((s) => s.name === 'Producto Discontinuado'), false);
assert.equal(visibleByDefault.some((s) => s.name === 'Material Histórico Sin Cargar'), true);

console.log('PASS supplier-order-suggestions.test.cjs');
