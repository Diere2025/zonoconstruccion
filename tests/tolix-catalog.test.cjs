const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function loadTs(relPath) {
  const source = fs.readFileSync(require.resolve(relPath), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('require', 'module', 'exports', compiled);
  fn(require, mod, mod.exports);
  return mod.exports;
}

test('sheetProducts normalizes Tolix chair and all color-agnostic pack discounts', () => {
  const { normalizeProductNameForSheet, VALID_SHEET_PRODUCTS } = loadTs('../src/lib/sheetProducts.ts');
  assert.ok(VALID_SHEET_PRODUCTS.includes('GardenLife - Silla Tolix Plástica Blanca'));
  assert.ok(VALID_SHEET_PRODUCTS.includes('GardenLife - Silla Tolix Plástica Negra'));
  assert.ok(VALID_SHEET_PRODUCTS.includes('GardenLife - Silla Tolix Plástica Roja'));
  assert.ok(VALID_SHEET_PRODUCTS.includes('Descuento - Pack Sillas Tolix x2'));
  assert.ok(VALID_SHEET_PRODUCTS.includes('Descuento - Pack Sillas Tolix x4'));
  assert.ok(VALID_SHEET_PRODUCTS.includes('Descuento - Pack Sillas Tolix x6'));
  assert.ok(VALID_SHEET_PRODUCTS.includes('Descuento - Pack Sillas Tolix x8'));

  assert.equal(normalizeProductNameForSheet('GardenLife - Silla Tolix Plástica Blanca'), 'GardenLife - Silla Tolix Plástica Blanca');
  assert.equal(normalizeProductNameForSheet('GardenLife - Silla Tolix Plástica Negra'), 'GardenLife - Silla Tolix Plástica Negra');
  assert.equal(normalizeProductNameForSheet('GardenLife - Silla Tolix Plástica Roja'), 'GardenLife - Silla Tolix Plástica Roja');
  assert.equal(normalizeProductNameForSheet('Descuento - Pack Sillas Tolix x2'), 'Descuento - Pack Sillas Tolix x2');
  assert.equal(normalizeProductNameForSheet('Descuento Pack Tolix x4'), 'Descuento - Pack Sillas Tolix x4');
  assert.equal(normalizeProductNameForSheet('Descuento - Pack Sillas Tolix x6'), 'Descuento - Pack Sillas Tolix x6');
  assert.equal(normalizeProductNameForSheet('descuento tolix x8'), 'Descuento - Pack Sillas Tolix x8');
});

test('personalOrderTelegram classifies legacy OTRO orders containing Tolix chairs as TOLIX GL', async () => {
  const prevBot = process.env.LOGISTICS_TELEGRAM_BOT_TOKEN;
  const prevFetch = global.fetch;
  process.env.LOGISTICS_TELEGRAM_BOT_TOKEN = 'test-token';
  const messages = [];
  global.fetch = async (url, init) => {
    const method = String(url).split('/').pop();
    const body = JSON.parse(init.body);
    messages.push({ method, text: body.text });
    return { ok: true, json: async () => ({ ok: true, result: { message_id: 99 } }) };
  };

  try {
    const { sendPersonalOrderAlert } = loadTs('../src/lib/personalOrderTelegram.ts');
    const orders = [
      {
        category: 'OTRO',
        total_amount: 194900,
        order_items: [
          { product_name: 'GardenLife - Silla Tolix Plástica Roja', quantity: 4 },
          { product_name: 'Descuento - Pack Sillas Tolix x4', quantity: 1 }
        ]
      }
    ];
    const db = {
      from(table) {
        if (table === 'daily_order_telegram_messages') {
          return {
            select: () => ({ match: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
            insert: async () => ({ error: null }),
            update: () => ({ match: async () => ({ error: null }) }),
            upsert: async () => ({ error: null })
          };
        }
        const query = {
          select: () => query, eq: () => query, gte: () => query, lt: () => query, order: () => query, not: () => query,
          single: async () => ({ data: { order_date: '2026-12-28', status: 'Pendiente' }, error: null }),
          range: async () => ({ data: orders, error: null })
        };
        return query;
      }
    };

    const res = await sendPersonalOrderAlert(db, 'tolix-1');
    assert.equal(res.sent, true);
    assert.match(messages[0].text, /TOLIX GL: 1 pedido · \$\s194\.900,00/);
    assert.ok(!messages[0].text.includes('• OTRO:'));
  } finally {
    process.env.LOGISTICS_TELEGRAM_BOT_TOKEN = prevBot;
    global.fetch = prevFetch;
  }
});

test('discountRules suggests color-agnostic Tolix pack discounts for x2, x4, x6 and x8', () => {
  const { evaluateDiscountSuggestions } = loadTs('../src/lib/discountRules.ts');
  const catalog = [
    { id: 'roja', name: 'GardenLife - Silla Tolix Plástica Roja', sku: 'GardenLife - Silla Tolix Plástica Roja', price: 60000, category: 'Jardín', is_active: true },
    { id: 'negra', name: 'GardenLife - Silla Tolix Plástica Negra', sku: 'GardenLife - Silla Tolix Plástica Negra', price: 60000, category: 'Jardín', is_active: true },
    { id: 'd2', name: 'Descuento - Pack Sillas Tolix x2', sku: 'Descuento - Pack Sillas Tolix x2', price: -5100, category: 'Otros', is_active: true },
    { id: 'd4', name: 'Descuento - Pack Sillas Tolix x4', sku: 'Descuento - Pack Sillas Tolix x4', price: -45100, category: 'Otros', is_active: true },
    { id: 'd6', name: 'Descuento - Pack Sillas Tolix x6', sku: 'Descuento - Pack Sillas Tolix x6', price: -90100, category: 'Otros', is_active: true },
    { id: 'd8', name: 'Descuento - Pack Sillas Tolix x8', sku: 'Descuento - Pack Sillas Tolix x8', price: -135100, category: 'Otros', is_active: true }
  ];

  // 4 red chairs without discount -> suggests Pack x4 (-$45.100 -> $194.900)
  const s4 = evaluateDiscountSuggestions([{ ...catalog[0], quantity: 4, customPrice: 60000 }], catalog);
  assert.equal(s4.length, 1);
  assert.equal(s4[0].ruleId, 'tolix-pack-x4');
  assert.equal(s4[0].suggestedQty, 1);
  assert.equal(s4[0].totalDiscount, 45100);
  assert.equal(s4[0].action, 'apply');

  // Mixed future colors (2 red + 4 black = 6) -> suggests Pack x6 (-$90.100 -> $269.900)
  const s6 = evaluateDiscountSuggestions([
    { ...catalog[0], quantity: 2, customPrice: 60000 },
    { ...catalog[1], quantity: 4, customPrice: 60000 }
  ], catalog);
  assert.equal(s6.length, 1);
  assert.equal(s6[0].ruleId, 'tolix-pack-x6');
  assert.equal(s6[0].totalDiscount, 90100);

  // Already has matching Pack x4 discount -> no duplicate suggestion
  const already = evaluateDiscountSuggestions([
    { ...catalog[0], quantity: 4, customPrice: 60000 },
    { ...catalog[3], quantity: 1, customPrice: -45100 }
  ], catalog);
  assert.equal(already.length, 0);
});
