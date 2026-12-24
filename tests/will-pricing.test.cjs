const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const lib = {};
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync('src/lib/willPricing.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  { exports: lib, Number, String, Math }
);

const item25 = {
  id: 'e5ebbc8b-5c39-43d6-89ca-4de684ffb9a9',
  name: 'Cooper - Termotanque ELÉCTRICO 25L (TCE25) Sup/Inf',
  quantity: 1,
  price: 229000,
  customPrice: 229000,
};

const item50 = {
  id: '739943f1-68f6-4ac1-b486-2710a97a3579',
  name: 'Cooper - Termotanque ELÉCTRICO 50L (TCE50) Sup/Inf',
  quantity: 2,
  price: 249900,
  customPrice: 249900,
};

const item80 = {
  id: '2f3b50fa-ac17-4c58-9754-c98f831a3e18',
  name: 'Cooper - Termotanque ELÉCTRICO 80L (TCE80) Sup/Inf',
  quantity: 1,
  price: 284900,
  customPrice: 284900,
};

const item100 = {
  id: '40738a61-fdf7-4660-8a20-c1bb6d990705',
  name: 'Cooper - Termotanque ELÉCTRICO 100L (TCE100) Sup/Inf',
  quantity: 1,
  price: 309900,
  customPrice: 309900,
};

const otherItem = {
  id: 'other-tank-1',
  name: 'AquaFort - TRIC 500L Gris',
  quantity: 2,
  price: 120000,
  customPrice: 120000,
};

test('detects all 4 Will/Cooper water heaters by ID or name and ignores non-Will or outlet items', () => {
  assert.equal(lib.detectWillCapacity(item25), 25);
  assert.equal(lib.detectWillCapacity(item50), 50);
  assert.equal(lib.detectWillCapacity(item80), 80);
  assert.equal(lib.detectWillCapacity(item100), 100);
  assert.equal(lib.detectWillCapacity({ id: 'custom-id', name: 'Will Termotanque Eléctrico 80 L', quantity: 1, customPrice: 284900 }), 80);
  assert.equal(lib.detectWillCapacity(otherItem), null);
  assert.equal(lib.detectWillCapacity({ ...item50, is_outlet_unit: true }), null);
  assert.equal(lib.detectWillCapacity({ ...item50, isIncludedInKit: true }), null);
});

test('minorista mode applies delivery prices and -$15.000 pickup discount per unit', () => {
  const delivery = lib.applyWillPricingToOrderItems([item25, item50, otherItem], { mode: 'minorista', isPickup: false });
  assert.equal(delivery.summary.tierId, 'minorista');
  assert.equal(delivery.items[0].customPrice, 229000);
  assert.equal(delivery.items[1].customPrice, 249900);
  assert.equal(delivery.items[2].customPrice, 120000);

  const pickup = lib.applyWillPricingToOrderItems([item25, item50, otherItem], { mode: 'minorista', isPickup: true });
  assert.equal(pickup.summary.tierId, 'minorista');
  assert.equal(pickup.summary.pickupDiscountPerUnit, 15000);
  assert.equal(pickup.items[0].customPrice, 214000);
  assert.equal(pickup.items[1].customPrice, 234900);
  assert.equal(pickup.items[2].customPrice, 120000);
});

test('mayorista mode combines capacities across models and auto-selects Escala 1, 2, and 3', () => {
  // 2 units total -> stays minorista and tells how many units needed for Escala 1
  const belowMin = lib.applyWillPricingToOrderItems([{ ...item50, quantity: 2 }], { mode: 'mayorista', isPickup: false });
  assert.equal(belowMin.summary.tierId, 'minorista');
  assert.equal(belowMin.summary.isWholesaleTierActive, false);
  assert.equal(belowMin.summary.unitsToNextTier, 1);
  assert.equal(belowMin.items[0].customPrice, 249900);

  // 2x50L + 1x80L = 3 combined -> Escala 1 (3 to 5 u.)
  const esc1 = lib.applyWillPricingToOrderItems([item50, item80], { mode: 'mayorista', isPickup: false });
  assert.equal(esc1.summary.tierId, 'escala_1');
  assert.equal(esc1.summary.totalWillUnits, 3);
  assert.equal(esc1.summary.unitsToNextTier, 3);
  assert.equal(esc1.items[0].customPrice, 224900);
  assert.equal(esc1.items[1].customPrice, 256900);

  // Escala 1 + Retiro (-$10.000/u.)
  const esc1Pickup = lib.applyWillPricingToOrderItems([item50, item80], { mode: 'mayorista', isPickup: true });
  assert.equal(esc1Pickup.items[0].customPrice, 214900);
  assert.equal(esc1Pickup.items[1].customPrice, 246900);

  // 3x50L + 2x80L + 1x100L = 6 combined -> Escala 2 (6 to 11 u.)
  const esc2 = lib.applyWillPricingToOrderItems(
    [{ ...item50, quantity: 3 }, { ...item80, quantity: 2 }, item100],
    { mode: 'mayorista', isPickup: false }
  );
  assert.equal(esc2.summary.tierId, 'escala_2');
  assert.equal(esc2.items[0].customPrice, 211900);
  assert.equal(esc2.items[1].customPrice, 241900);
  assert.equal(esc2.items[2].customPrice, 263900);

  // Escala 2 + Retiro (-$10.000/u.)
  const esc2Pickup = lib.applyWillPricingToOrderItems(
    [{ ...item50, quantity: 3 }, { ...item80, quantity: 2 }, item100],
    { mode: 'mayorista', isPickup: true }
  );
  assert.equal(esc2Pickup.items[0].customPrice, 201900);
  assert.equal(esc2Pickup.items[1].customPrice, 231900);
  assert.equal(esc2Pickup.items[2].customPrice, 253900);

  // 4x25L + 4x50L + 4x80L = 12 combined -> Escala 3 (12+ u.)
  const esc3 = lib.applyWillPricingToOrderItems(
    [{ ...item25, quantity: 4 }, { ...item50, quantity: 4 }, { ...item80, quantity: 4 }],
    { mode: 'mayorista', isPickup: false }
  );
  assert.equal(esc3.summary.tierId, 'escala_3');
  assert.equal(esc3.items[0].customPrice, 182900);
  assert.equal(esc3.items[1].customPrice, 200900);
  assert.equal(esc3.items[2].customPrice, 229900);

  // Escala 3 + Retiro (-$8.000/u.)
  const esc3Pickup = lib.applyWillPricingToOrderItems(
    [{ ...item25, quantity: 4 }, { ...item50, quantity: 4 }, { ...item80, quantity: 4 }],
    { mode: 'mayorista', isPickup: true }
  );
  assert.equal(esc3Pickup.items[0].customPrice, 174900);
  assert.equal(esc3Pickup.items[1].customPrice, 192900);
  assert.equal(esc3Pickup.items[2].customPrice, 221900);
});

test('calculates Will scale and pickup discount breakdown accurately for quotes and receipts', () => {
  // 2x50L + 1x80L = 3 u. -> Escala 1 delivery
  const esc1Applied = lib.applyWillPricingToOrderItems([item50, item80], { mode: 'mayorista', isPickup: false });
  const bd1 = lib.calculateWillPricingBreakdown(esc1Applied.items, { mode: 'mayorista', isPickup: false });
  // List: 2*249900 + 284900 = 784700; Applied: 2*224900 + 256900 = 706700; Discount: 78000
  assert.equal(bd1.tierId, 'escala_1');
  assert.equal(bd1.listSubtotal, 784700);
  assert.equal(bd1.appliedSubtotal, 706700);
  assert.equal(bd1.scaleDiscountAmount, 78000);
  assert.equal(bd1.pickupDiscountAmount, 0);
  assert.equal(bd1.totalDiscountAmount, 78000);
  assert.equal(bd1.hasDiscount, true);
  assert.equal(lib.shouldDisplayWillPricingInDocument(bd1), true);
  assert.equal(bd1.itemsByKey[item50.id].listUnitPrice, 249900);
  assert.equal(bd1.itemsByKey[item50.id].appliedUnitPrice, 224900);
  assert.equal(bd1.itemsByKey[item50.id].totalDiscountPerUnit, 25000);

  // Escala 1 + Retiro Depósito (-$10.000/u. extra)
  const esc1Pickup = lib.applyWillPricingToOrderItems([item50, item80], { mode: 'mayorista', isPickup: true });
  const bd1Pickup = lib.calculateWillPricingBreakdown(esc1Pickup.items, { mode: 'mayorista', isPickup: true });
  assert.equal(bd1Pickup.scaleDiscountAmount, 78000);
  assert.equal(bd1Pickup.pickupDiscountAmount, 30000);
  assert.equal(bd1Pickup.totalDiscountAmount, 108000);

  // Saved order inference from order_items (unit_price + product_id) + savedTierLabel
  const inferred = lib.resolveWillPricingBreakdownFromOrder({
    items: [
      { product_id: item50.id, product_name: item50.name, quantity: 3, unit_price: 214900 },
    ],
    channel: 'mayorista',
    pricingMode: 'mayorista',
    savedTierLabel: 'Escala 1 · 3 a 5 u. · Retiro Depósito',
  });
  assert.equal(inferred.tierId, 'escala_1');
  assert.equal(inferred.isPickup, true);
  assert.equal(inferred.scaleDiscountAmount, 75000);
  assert.equal(inferred.pickupDiscountAmount, 30000);
  assert.equal(inferred.totalDiscountAmount, 105000);

  // Minorista delivery (no discount) should NOT clutter document
  const minoristaDelivery = lib.resolveWillPricingBreakdownFromOrder({
    items: [{ product_id: item50.id, product_name: item50.name, quantity: 1, unit_price: 249900 }],
    channel: 'vendedor_externo',
    pricingMode: 'minorista',
  });
  assert.equal(minoristaDelivery.hasDiscount, false);
  assert.equal(lib.shouldDisplayWillPricingInDocument(minoristaDelivery), false);

  // Mayorista mode below threshold (2 u.) should still display in document so scale status is visible
  const mayoristaBelow = lib.resolveWillPricingBreakdownFromOrder({
    items: [{ product_id: item50.id, product_name: item50.name, quantity: 2, unit_price: 249900 }],
    channel: 'mayorista',
    pricingMode: 'mayorista',
  });
  assert.equal(mayoristaBelow.isWholesaleTierActive, false);
  assert.equal(mayoristaBelow.hasDiscount, false);
  assert.equal(lib.shouldDisplayWillPricingInDocument(mayoristaBelow), true);
  assert.equal(lib.formatWillDiscountPercent(10), '10%');
  assert.equal(lib.formatWillDiscountPercent(13.8), '13,8%');
});
