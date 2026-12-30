const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const lib = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync('src/lib/cancelledOrderSheet.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText, { exports: lib, Intl, Date, Math, Number, String });

test('stores month number plus name using the Argentina calendar month', () => {
  const serial = lib.cancellationMonthSerial(new Date('2026-09-24T02:00:00Z'));
  assert.equal(serial, (Date.UTC(2026, 8, 9) - Date.UTC(1899, 11, 30)) / 86400000);
  const october = lib.cancellationMonthSerial(new Date('2026-10-01T03:01:00Z'));
  assert.equal(october, (Date.UTC(2026, 9, 10) - Date.UTC(1899, 11, 30)) / 86400000);
});

test('moves the delivery row three columns right while preserving target formulas', () => {
  const source = ['JS25588', 46289, '', '', 'Cliente', ...Array(11).fill(''), 'Pendiente', 'valor'];
  const sourceFormulas = [...Array(source.length).fill('')];
  sourceFormulas[17] = '=A1';
  const targetFormulas = [...Array(source.length + 3).fill('')];
  targetFormulas[9] = '=formulaExistente';
  const cells = lib.cancelledRowCells(source, sourceFormulas, targetFormulas,
    'JS25588', 'Problemas personales', 46289);
  const byColumn = new Map(cells.map(cell => [cell.columnIndex, cell.value]));

  assert.equal(byColumn.get(0), 'Ventas');
  assert.equal(byColumn.get(1), 'Problemas personales');
  assert.equal(byColumn.get(2), 46289);
  assert.equal(byColumn.get(3), 'JS25588');
  assert.equal(byColumn.get(7), 'Cliente');
  assert.equal(byColumn.get(18), '❌ Anulado');
  assert.equal(byColumn.has(9), false);
  assert.equal(byColumn.has(20), false);
});

test('reads the logistics reason from B and matches the code in D', () => {
  const reasons = lib.logisticsCancellationReasons([
    [' el marido ya compró ', 'septiembre', ' js25270 '],
    ['Otro motivo', 'septiembre', 'LK01514'],
    ['', 'septiembre', 'JS25270']
  ]);
  assert.equal(lib.logisticsCancellationReason(reasons, 'JS25270'),
    'Anulado por Logística. el marido ya compró');
  assert.equal(lib.logisticsCancellationReason(reasons, 'lk01514'),
    'Anulado por Logística. Otro motivo');
  assert.equal(lib.logisticsCancellationReason(reasons, 'UNKNOWN'),
    'Anulado por Logística. Pedido no encontrado en hoja de Cancelados de Logística');
});

test('distinguishes a blank reason from a missing order and handles multiple codes', () => {
  const reasons = lib.logisticsCancellationReasons([['', '', 'JS1'], ['Sin stock', '', 'JS2 / JS3']]);
  assert.equal(lib.logisticsCancellationReason(reasons, 'JS1'),
    'Anulado por Logística. Sin motivo informado en la hoja de Cancelados de Logística');
  assert.equal(lib.logisticsCancellationReason(reasons, 'JS2 / JS4'),
    'Anulado por Logística. JS2: Sin stock / JS4: Pedido no encontrado en hoja de Cancelados de Logística');
  assert.equal(lib.logisticsCancellationReason(reasons, 'JS3'), 'Anulado por Logística. Sin stock');
});

test('scans A:D to compute the true last occupied row even when col D repeats or is shifted', () => {
  const { existing, lastOccupiedRow } = lib.scanCancelledArchiveRows([
    ['Ventas', 'motivo 1', '12diciembre', 'JS100'],
    ['Ventas', 'motivo 2', 'JS101', '23/12/2026'],
    ['Ventas', 'motivo 3', 'JS102', '1/2/2027'],
    ['Ventas', 'motivo 4', 'JS103', '23/12/2026'],
    ['Ventas', 'sin col D', 'JS104', '']
  ], 629);
  assert.equal(lastOccupiedRow, 633);
  assert.equal(existing.get('JS100'), 629);
  assert.equal(existing.get('23/12/2026'), 630);
});

test('finds the most recent valid template row when newer manual rows are shifted or missing formulas', () => {
  const sourceFormulas = [];
  sourceFormulas[24] = '=Y1';
  sourceFormulas[28] = '=AC1';
  sourceFormulas[85] = '=CH1';

  const validRow = [];
  validRow[27] = '=AB629';
  validRow[31] = '=AF629';
  validRow[88] = '=CK629';

  const partialRow = [];
  partialRow[27] = '=AB630';
  partialRow[31] = '=AF630';

  const shiftedRow = [];
  shiftedRow[26] = '=AA631';
  shiftedRow[30] = '=AE631';
  shiftedRow[87] = '=CJ631';

  assert.equal(lib.findCancelledTemplateRow([validRow, partialRow, shiftedRow], 629, sourceFormulas), 629);
  assert.equal(lib.findCancelledTemplateRow([partialRow, shiftedRow], 630, sourceFormulas), undefined);
  assert.deepEqual(Array.from(lib.missingCancelledFormulaColumns(sourceFormulas, shiftedRow)), [27, 31, 88]);
});

test('clears stale literal values copied from the template row when the new order has empty cells', () => {
  const source = ['JS28401', 46380, '', '', 'Cliente Nuevo'];
  const sourceFormulas = ['', '', '', '', ''];
  const targetFormulas = [
    'Ventas', 'Motivo Viejo', 46368,
    'JS_VIEJO', 46300, 'Obs Vieja', '', 'Cliente Viejo',
    '=SUMA(A1:A2)', 'Producto Extra Viejo'
  ];
  const cells = lib.cancelledRowCells(source, sourceFormulas, targetFormulas, 'JS28401', 'Motivo Nuevo', 46368);
  const byColumn = new Map(cells.map(cell => [cell.columnIndex, cell.value]));

  assert.equal(byColumn.get(3), 'JS28401');
  assert.equal(byColumn.get(5), '');
  assert.equal(byColumn.get(7), 'Cliente Nuevo');
  assert.equal(byColumn.has(8), false);
  assert.equal(byColumn.get(9), '');
});
