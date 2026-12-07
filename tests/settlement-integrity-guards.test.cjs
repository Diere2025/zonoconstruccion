const fs = require('fs');
const vm = require('vm');
const ts = require('typescript');
const assert = require('assert/strict');

const mod = {};
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync('src/lib/settlementOrders.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText,
  { exports: mod, Map, Set, Number, String, Math }
);

// 1. Employee withdrawal terms recognized as noCollection
assert.equal(mod.isNoCollectionTerm('Descuento Sueldo'), true);
assert.equal(mod.isNoCollectionTerm('Descuento por nómina'), true);
assert.equal(mod.isNoCollectionTerm('Retiro de empleado'), true);
assert.equal(mod.isNoCollectionTerm('Contado'), false);

// 2. Confirmed delivery overwrite guard
const overwriteErr = mod.confirmedDeliveryOverwriteError(
  'LK01896',
  { status: 'entregado', real_delivery_date: '2026-11-16', route_sheet_id: 'rs-nov16' },
  '2026-12-01',
  'rs-dec01',
  { code: 'REND100162', settlement_date: '2026-11-16' }
);
assert.match(overwriteErr, /LK01896/);
assert.match(overwriteErr, /16\/11\/2026/);
assert.match(overwriteErr, /REND100162/);

// Same date or same route sheet must be allowed
assert.equal(
  mod.confirmedDeliveryOverwriteError(
    'LK01896',
    { status: 'entregado', real_delivery_date: '2026-11-16', route_sheet_id: 'rs-nov16' },
    '2026-11-16',
    'rs-nov16',
    { code: 'REND100162', settlement_date: '2026-11-16' }
  ),
  null
);

// 3. Duplicate confirmed digital payment guard
const dupErr = mod.duplicateConfirmedPaymentError(
  [{ amount: 159000, order_code: 'LK01896', mp_payment_id: 'mp-1' }],
  [{ mp_payment_id: 'mp-1', settlement_code: 'REND100162', settlement_date: '2026-11-16' }]
);
assert.match(dupErr, /LK01896/);
assert.match(dupErr, /REND100162/);
assert.match(dupErr, /16\/11\/2026/);

assert.equal(
  mod.duplicateConfirmedPaymentError(
    [{ amount: 159000, order_code: 'LK02017', mp_payment_id: 'mp-2' }],
    [{ mp_payment_id: 'mp-1', settlement_code: 'REND100162', settlement_date: '2026-11-16' }]
  ),
  null
);

// 4. Cancelled order settlement guard
const cancelErr = mod.cancelledOrderSettlementError([
  { legacy_code: 'JS27171', status: 'Cancelado' },
  { legacy_code: 'JS27172', status: 'Entregado' },
]);
assert.match(cancelErr, /JS27171/);
assert.match(cancelErr, /Cancelado\/Anulado/);

assert.equal(
  mod.cancelledOrderSettlementError([{ legacy_code: 'JS27172', status: 'Entregado' }]),
  null
);

console.log('PASS all settlement integrity guards.');
