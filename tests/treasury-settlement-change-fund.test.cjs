const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const lib = {};
const compiled = ts.transpileModule(fs.readFileSync('src/lib/treasurySettlements.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
vm.runInThisContext(`(function(exports) {\n${compiled}\n})`)(lib);

test('splits countedCash into Recaudación and Fondos a rendir when changeFund > 0 (REND100214 case)', () => {
  const rows = lib.buildTreasuryMovementRows({
    movementDate: '03/12/2026',
    countedCash: 1677800,
    changeFund: 40000,
    expenses: [],
    shortageRecovered: 0,
  });

  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    date: '03/12/2026',
    detail: 'Rendición Flete Externo',
    type: 'Ingreso',
    amount: 1637800,
    category: 'Recaudación',
    subCategory: 'Venta - Recorridos',
  });
  assert.deepEqual(rows[1], {
    date: '03/12/2026',
    detail: 'Cambio (Rendir / Rendido)',
    type: 'Ingreso',
    amount: 40000,
    category: 'Fondos a rendir',
    subCategory: 'Cambio Entregas',
  });
});

test('keeps a single Recaudación movement when changeFund is 0 or omitted', () => {
  const rows = lib.buildTreasuryMovementRows({
    movementDate: '03/12/2026',
    countedCash: 500000,
    changeFund: 0,
    expenses: [],
    shortageRecovered: 0,
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0].detail, 'Rendición Flete Externo');
  assert.equal(rows[0].amount, 500000);
  assert.equal(rows[0].category, 'Recaudación');
});

test('prioritizes Fondos a rendir when countedCash is lower than changeFund', () => {
  const rows = lib.buildTreasuryMovementRows({
    movementDate: '03/12/2026',
    countedCash: 25000,
    changeFund: 40000,
    expenses: [],
    shortageRecovered: 0,
  });

  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], {
    date: '03/12/2026',
    detail: 'Cambio (Rendir / Rendido)',
    type: 'Ingreso',
    amount: 25000,
    category: 'Fondos a rendir',
    subCategory: 'Cambio Entregas',
  });
});

test('emits only Fondos a rendir when countedCash equals changeFund, and none when countedCash is 0', () => {
  const equalRows = lib.buildTreasuryMovementRows({
    movementDate: '03/12/2026',
    countedCash: 40000,
    changeFund: 40000,
    expenses: [],
    shortageRecovered: 0,
  });
  assert.equal(equalRows.length, 1);
  assert.equal(equalRows[0].detail, 'Cambio (Rendir / Rendido)');
  assert.equal(equalRows[0].amount, 40000);

  const zeroRows = lib.buildTreasuryMovementRows({
    movementDate: '03/12/2026',
    countedCash: 0,
    changeFund: 40000,
    expenses: [],
    shortageRecovered: 0,
  });
  assert.equal(zeroRows.length, 0);
});

test('preserves net cash impact alongside tolls, extraordinary expenses and shortage recovery', () => {
  const rows = lib.buildTreasuryMovementRows({
    movementDate: '03/12/2026',
    countedCash: 1000000,
    changeFund: 40000,
    expenses: [
      { type: 'toll', amount: 15000 },
      { type: 'extraordinary', amount: 5000, reference: 'Estacionamiento' },
    ],
    shortageRecovered: 10000,
  });

  const netCash = rows.reduce((sum, row) => sum + (row.type === 'Ingreso' ? row.amount : -row.amount), 0);
  assert.equal(netCash, 1010000);

  const changeRow = rows.find(r => r.category === 'Fondos a rendir');
  assert.ok(changeRow);
  assert.equal(changeRow.amount, 40000);

  const collectionRows = rows.filter(r => r.detail === 'Rendición Flete Externo');
  assert.equal(collectionRows.reduce((s, r) => s + r.amount, 0), 980000); // 960k cash + 20k expenses
});

test('resolveTreasuryMovementClassification maps defaults for change fund, tolls, expenses and allows overrides', () => {
  assert.deepEqual(
    lib.resolveTreasuryMovementClassification({
      type: 'Ingreso',
      detail: 'Cambio (Rendir / Rendido)',
      concept: 'Cambio (Rendir / Rendido) - Esteban Fernandez (REND100214)',
    }),
    { category: 'Fondos a rendir', subCategory: 'Cambio Entregas' }
  );

  assert.deepEqual(
    lib.resolveTreasuryMovementClassification({
      type: 'Gasto',
      detail: 'Gastos peajes',
    }),
    { category: 'Gasto Peajes', subCategory: 'Peajes' }
  );

  assert.deepEqual(
    lib.resolveTreasuryMovementClassification({
      type: 'Ingreso',
      detail: 'Rendición Flete Externo',
    }),
    { category: 'Recaudación', subCategory: 'Venta - Recorridos' }
  );

  assert.deepEqual(
    lib.resolveTreasuryMovementClassification({
      type: 'Ingreso',
      detail: 'Cambio (Rendir / Rendido)',
      category: 'Categoría Custom',
      subCategory: 'Sub Custom',
    }),
    { category: 'Categoría Custom', subCategory: 'Sub Custom' }
  );
});
