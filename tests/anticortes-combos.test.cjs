const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function compile(path) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(path, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText,
    { exports, require }
  );
  return exports;
}

const { normalizeProductNameForSheet, VALID_SHEET_PRODUCTS } = compile('src/lib/sheetProducts.ts');
const { evaluateDiscountSuggestions } = compile('src/lib/discountRules.ts');

test('sheetProducts normalizes Combo Anti-Cortes 500L discount and KLD pump', () => {
  assert.ok(VALID_SHEET_PRODUCTS.includes('Descuento - Combo Anti-Cortes 500L'));
  assert.ok(VALID_SHEET_PRODUCTS.includes('KLD - Bomba Periférica 1/2 HP (KLDBO120)'));

  assert.equal(
    normalizeProductNameForSheet('Descuento - Combo Anti-Cortes 500L'),
    'Descuento - Combo Anti-Cortes 500L'
  );
  assert.equal(
    normalizeProductNameForSheet('Descuento combo anticortes 500l'),
    'Descuento - Combo Anti-Cortes 500L'
  );
  assert.equal(
    normalizeProductNameForSheet('KLD - Bomba Periférica 1/2 HP (KLDBO120)'),
    'KLD - Bomba Periférica 1/2 HP (KLDBO120)'
  );
});

test('Combo Anti-Cortes 500L with KLD pump and combo discount does not trigger duplicate Descuento - Bombas', () => {
  const catalog = [
    { id: 'cisterna-500', name: 'AQUAFORT - CISTERNA 500L', sku: 'AQUAFORT - CISTERNA 500L', price: 131400, category: 'Tanques Cisterna', is_active: true },
    { id: 'kld-pump', name: 'KLD - Bomba Periférica 1/2 HP (KLDBO120)', sku: 'KLD - Bomba Periférica 1/2 HP (KLDBO120)', price: 58000, category: 'Herramientas', is_active: true },
    { id: 'auto-mp', name: 'AUTOMATICO TANQUE/CISTERNA - MP (1,5m)', sku: 'AUTOMATICO TANQUE/CISTERNA - MP (1,5m)', price: 11000, category: 'Complementos para tanques', is_active: true },
    { id: 'desc-500', name: 'Descuento - Combo Anti-Cortes 500L', sku: 'Descuento - Combo Anti-Cortes 500L', price: -9500, category: 'Otros', is_active: true },
    { id: 'desc-bombas', name: 'Descuento - Bombas', sku: 'Descuento - Bombas', price: -6000, category: 'Herramientas', is_active: true }
  ];

  const comboOrderItems = [
    { ...catalog[0], quantity: 1, customPrice: 131400 },
    { ...catalog[1], quantity: 1, customPrice: 58000 },
    { ...catalog[2], quantity: 1, customPrice: 11000 },
    { ...catalog[3], quantity: 1, customPrice: -9500 }
  ];

  const total = comboOrderItems.reduce((acc, item) => acc + item.customPrice * item.quantity, 0);
  assert.equal(total, 190900);

  const suggestions = evaluateDiscountSuggestions(comboOrderItems, catalog);
  assert.equal(suggestions.some(s => s.ruleId === 'descuento-bombas'), false);
});
