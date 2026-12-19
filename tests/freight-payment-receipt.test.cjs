const fs = require('fs');
const vm = require('vm');
const ts = require('typescript');
const assert = require('assert/strict');

function compile(file, imports = {}) {
  const exports = {};
  const source = fs.readFileSync(file, 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  const fn = new Function('exports', 'require', compiled);
  fn(exports, name => imports[name] || {});
  return exports;
}

const treasuryTime = compile('src/lib/treasuryTransactionTime.ts');
const receipt = compile('src/lib/logisticsDispatch/paymentReceipt.ts', {
  '@/lib/treasuryTransactionTime': treasuryTime,
});

// 1. Date & currency formatting independent of timezone / locale
assert.equal(receipt.formatReceiptDate('2026-12-16'), '16/12/2026');
// 2026-12-18T01:30:00Z is still 17/12/2026 22:30 in America/Argentina/Buenos_Aires
assert.equal(receipt.normalizeReceiptDate('2026-12-18T01:30:00Z'), '2026-12-17');
assert.equal(receipt.formatReceiptDate('2026-12-18T01:30:00Z'), '17/12/2026');
assert.equal(receipt.formatReceiptMoney(200000), '$ 200.000,00');
assert.equal(receipt.formatReceiptMoney(-15250.5), '−$ 15.250,50');
assert.equal(receipt.formatReceiptKm(12.5), '12,5');
assert.equal(receipt.formatReceiptKm(10), '10');
assert.equal(receipt.formatServiceDatesSummary(['2026-12-17', '2026-12-15']), '15/12/2026 y 17/12/2026');
assert.equal(
  receipt.formatServiceDatesSummary(['2026-12-10', '2026-12-12', '2026-12-15', '2026-12-17']),
  '10/12/2026 al 17/12/2026 (4 fechas)'
);
assert.equal(receipt.hasDistinctServiceDate('2026-12-17', ['2026-12-16']), true);
assert.equal(receipt.hasDistinctServiceDate('2026-12-17', ['2026-12-17']), false);

// 2. Full liquidation with all 5 categories + outsourced carrier driver name
const fullPlan = {
  dispatch_id: 'd-1',
  logistics_dispatches: {code: 'LOG_REC_05675', carrier_name: 'Logística Tercerizada', delivery_date: '2026-12-16'},
  planned: {
    deliveryDate: '2026-12-16',
    driverName: 'German Tornesse',
    vehicle: 'Volkswagen',
    companion: 'Sin acompañante',
    agreedAmount: null,
    loads: [{runNumber: 1, zone: 'Zona Norte'}],
  },
  tariff_snapshot: {baseDay: 300000, includedKm: 100, extraKm: 2000},
  actual: {
    km: 120,
    extras: [
      {id: 'e-1', kind: 'other', label: 'Telepeaje Autopista', amount: 8500, reference: 'Ticket 44', orderCode: ''},
      {id: 'e-2', kind: 'waiting', label: 'Espera en descarga', amount: 15000, reference: 'Autorizado por Matías', orderCode: 'PED-900'},
    ],
  },
  settlementTerms: {
    gross_amount: 363500, // 300000 base + 40000 (20 km) + 8500 toll + 15000 waiting
    net_amount: 353500,
    deductions: [{kind: 'offset', label: 'Faltante rendición', reference: 'LOG_REC_05675', amount: 10000, noveltyId: 'n-1'}],
  },
};

const fullDraft = receipt.buildFreightReceiptDraft({
  movementCode: 'PAG-0000999',
  paymentDate: '2026-12-17',
  accountName: 'Banco Galicia',
  paymentMethod: 'Transferencia',
  totalPaid: 353500,
  services: [{plan: fullPlan, allocatedAmount: 353500}],
});

assert.equal(fullDraft.carrierName, 'Logística Tercerizada');
assert.deepEqual(fullDraft.driverNames, ['German Tornesse']);
assert.deepEqual(fullDraft.vehicles, ['Volkswagen']);
assert.deepEqual(fullDraft.serviceDates, ['2026-12-16']);
assert.equal(receipt.receiptNetTotal(fullDraft.items), 353500);
assert.equal(receipt.receiptReconciliation(fullDraft).matches, true);

const categories = fullDraft.items.map(i => i.category).sort();
assert.deepEqual(categories, ['discount', 'extra', 'km_extra', 'service', 'toll']);

const kmItem = fullDraft.items.find(i => i.category === 'km_extra');
assert.equal(kmItem.km, 20);
assert.equal(kmItem.unitPrice, 2000);
assert.equal(kmItem.amount, 40000);

const extraItem = fullDraft.items.find(i => i.category === 'extra');
assert(extraItem.observation.includes('Autorizado por Matías'));
assert(extraItem.observation.includes('Pedido PED-900'));

const text = receipt.formatReceiptText(fullDraft);
assert(text.includes('Fecha de pago: 17/12/2026'));
assert(text.includes('Corresponde al servicio del: 16/12/2026'));
assert(text.includes('Chofer: German Tornesse'));
assert(text.includes('20 km × $ 2.000,00'));
assert(text.includes('TOTAL NETO ABONADO: $ 353.500,00'));
assert(text.includes('Transferencia · Banco Galicia'));

// 3. Single-concept payment: paying ONLY km extras on the next day
const kmOnlyDraft = receipt.buildFreightReceiptDraft({
  movementCode: 'PAG-0001001',
  paymentDate: '2026-12-17',
  accountName: 'Caja Chica',
  paymentMethod: 'Efectivo',
  totalPaid: 40000,
  services: [{plan: fullPlan, allocatedAmount: 40000}],
});
const kmOnlyVisible = receipt.visibleReceiptItems(kmOnlyDraft.items);
assert.equal(kmOnlyVisible.length, 1);
assert.equal(kmOnlyVisible[0].category, 'km_extra');
assert.equal(kmOnlyVisible[0].amount, 40000);
assert.equal(receipt.receiptReconciliation(kmOnlyDraft).matches, true);

// 4. Single-concept payment: paying ONLY the extra (15.000)
const extraOnlyDraft = receipt.buildFreightReceiptDraft({
  movementCode: 'PAG-0001002',
  paymentDate: '2026-12-17',
  accountName: 'Banco Galicia',
  paymentMethod: 'Transferencia',
  totalPaid: 15000,
  services: [{plan: fullPlan, allocatedAmount: 15000}],
});
const extraOnlyVisible = receipt.visibleReceiptItems(extraOnlyDraft.items);
assert.equal(extraOnlyVisible.length, 1);
assert.equal(extraOnlyVisible[0].category, 'extra');

// 5. Arbitrary partial payment: adds "Pago parcial" included, leaves full items unchecked
const partialDraft = receipt.buildFreightReceiptDraft({
  movementCode: 'PAG-0001003',
  paymentDate: '2026-12-17',
  accountName: 'Banco Galicia',
  paymentMethod: 'Transferencia',
  totalPaid: 100000,
  services: [{plan: fullPlan, allocatedAmount: 100000}],
});
const partialVisible = receipt.visibleReceiptItems(partialDraft.items);
assert.equal(partialVisible.length, 1);
assert.equal(partialVisible[0].amount, 100000);
assert(partialVisible[0].label.toLowerCase().includes('parcial'));
assert.equal(receipt.receiptReconciliation(partialDraft).matches, true);

// 6. Individual carrier with same driverName does not duplicate driverNames
const soloPlan = {
  dispatch_id: 'd-2',
  logistics_dispatches: {code: 'LOG_REC_05674', carrier_name: 'Jorge Salcedo', delivery_date: '2026-12-17'},
  planned: {
    deliveryDate: '2026-12-17',
    driverName: 'jorge salcedo',
    vehicle: '608',
    agreedAmount: 200000,
    loads: [{runNumber: 1, zone: 'Oeste'}],
  },
  actual: {km: 90, extras: []},
  paymentState: {
    payments: [{id: 'tx-joint', code: 'PAG-500', date: '2026-12-18T14:00:00Z', account: 'Galicia', paymentMethod: 'Transferencia', amount: 200000}],
  },
};
const secondPlan = {
  dispatch_id: 'd-3',
  logistics_dispatches: {code: 'LOG_REC_05670', carrier_name: 'Jorge Salcedo', delivery_date: '2026-12-15'},
  planned: {
    deliveryDate: '2026-12-15',
    driverName: '',
    vehicle: '608',
    agreedAmount: 180000,
    loads: [{runNumber: 1, zone: 'Sur'}],
  },
  actual: {km: 80, extras: []},
  paymentState: {
    payments: [{id: 'tx-joint', code: 'PAG-500', date: '2026-12-18T14:00:00Z', account: 'Galicia', paymentMethod: 'Transferencia', amount: 180000}],
  },
};

const seedSingle = receipt.buildReceiptSeedForPayment(soloPlan.paymentState.payments[0], soloPlan, [soloPlan, secondPlan], []);
assert.equal(seedSingle.otherMovementServices.length, 1);
const draftSingle = receipt.buildFreightReceiptDraft(seedSingle, false);
assert.deepEqual(draftSingle.driverNames, []);
assert.equal(draftSingle.totalPaid, 200000);

const draftJoint = receipt.buildFreightReceiptDraft(seedSingle, true);
assert.equal(draftJoint.services.length, 2);
assert.equal(draftJoint.totalPaid, 380000);
assert.deepEqual(draftJoint.serviceDates, ['2026-12-15', '2026-12-17']);
assert.equal(receipt.receiptNetTotal(draftJoint.items), 380000);

// 7. Zero-amount items are always hidden + local flag + filename
const withZero = [...draftSingle.items, {id: 'z', category: 'extra', label: 'Nada', amount: 0, included: true, dispatchCode: 'LOG_REC_05674', serviceDate: '2026-12-17'}];
assert.equal(receipt.visibleReceiptItems(withZero).length, 1);

const localText = receipt.formatReceiptText({...draftSingle, local: true});
assert(localText.includes('[PRUEBA LOCAL]'));

assert.equal(
  receipt.receiptFileName(fullDraft, 'pdf'),
  'Recibo_Flete_PAG-0000999_Logistica_Tercerizada_17-12-2026.pdf'
);

// 8. INC-5536: Provisional dispatch (actual.km = null) falls back to plannedKm for km_extra breakdown
const provisionalPlan = {
  dispatch_id: 'd-prov',
  logistics_dispatches: {code: 'LOG_REC_05690', carrier_name: 'Jorge Salcedo', delivery_date: '2026-12-19'},
  planned: {
    deliveryDate: '2026-12-19',
    driverName: 'Jorge Salcedo',
    vehicle: '608',
    agreedAmount: null,
    loads: [{runNumber: 1, zone: 'Sur', plannedKm: 234.7}],
  },
  tariff_snapshot: {baseDay: 260000, includedKm: 180, extraKm: 1800},
  actual: {km: null, extras: []},
  settlementTerms: {gross_amount: 358460, net_amount: 358460, deductions: []},
};
const provDraft = receipt.buildFreightReceiptDraft({
  movementCode: 'PAG-0009001',
  paymentDate: '2026-12-19',
  accountName: 'Caja Efectivo',
  paymentMethod: 'Efectivo',
  totalPaid: 358460,
  services: [{plan: provisionalPlan, allocatedAmount: 358460}],
});
const provKm = provDraft.items.find(i => i.category === 'km_extra');
assert(provKm, 'Expected km_extra item from plannedKm fallback');
assert.equal(provKm.km, 54.7);
assert.equal(provKm.unitPrice, 1800);
assert.equal(provKm.amount, 98460);
assert(provKm.observation.includes('234,7 km') && provKm.observation.includes('180 km'));
assert.equal(receipt.receiptNetTotal(provDraft.items), 358460);

// 9. INC-5536: Agreed-amount dispatch (like LOG_REC_05680) shows totalKm & supports applyKmExtraSplit keeping total reconciled
const agreedPlan = {
  dispatch_id: 'd-agreed',
  logistics_dispatches: {code: 'LOG_REC_05680', carrier_name: 'Logística Tercerizada', delivery_date: '2026-12-19'},
  planned: {
    deliveryDate: '2026-12-19',
    driverName: 'Jose Patricio Herrera',
    vehicle: 'Volkswagen',
    agreedAmount: 615596,
    loads: [{runNumber: 1, zone: '', plannedKm: 287.1}],
  },
  tariff_snapshot: null,
  actual: {km: 287.1, extras: []},
  settlementTerms: {gross_amount: 615596, net_amount: 615596, deductions: []},
};
const agreedDraft = receipt.buildFreightReceiptDraft({
  movementCode: 'PAG-0000088571',
  paymentDate: '2026-12-19',
  accountName: 'Caja Efectivo Pesos',
  paymentMethod: 'Efectivo',
  totalPaid: 615596,
  services: [{plan: agreedPlan, allocatedAmount: 615596}],
});
assert.equal(agreedDraft.services[0].totalKm, 287.1);
assert(agreedDraft.items[0].observation.includes('287,1 km'));
const splitItems = receipt.applyKmExtraSplit(agreedDraft.items, agreedDraft.services[0], {
  totalKm: 287.1,
  includedKm: 160,
  unitPrice: 2050,
});
assert.equal(receipt.receiptNetTotal(splitItems), 615596);
const splitKm = splitItems.find(i => i.category === 'km_extra');
const splitBase = splitItems.find(i => i.category === 'service');
assert.equal(splitKm.km, 127.1);
assert.equal(splitKm.amount, 260555);
assert.equal(splitBase.amount, 355041);
assert(splitKm.observation.includes('287,1 km') && splitKm.observation.includes('160 km'));

console.log('PASS freight-payment-receipt: all assertions succeeded.');
