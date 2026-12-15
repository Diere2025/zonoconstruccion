const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  vm = require('node:vm'),
  ts = require('typescript');
function load(file, require) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
    { exports, require, Request, Response, URL, Intl, Date, Set, Map, Number, Object, Array, Error },
  );
  return exports;
}
const model = load('src/lib/payroll.ts');
const { newLine, calculate, accruals, validateMonth, validateLines, carryForward } = model;
const { buildReport } = load('src/lib/eerrNative/model.ts');
const person = { id: 'demo', full_name: 'Persona de prueba', base_salary: 240000, is_active: true };
const salary = (values = {}) => ({ ...newLine(person, 'Mensual'), ...values });
test('Perfect attendance, holidays, overtime, vacation differential, commissions and SAC', () => {
  const r = calculate(
    salary({
      attendance: 24000,
      holidays: 1,
      overtime50: 2,
      overtime100: 3,
      vacation: 5,
      productivity: 1000,
      bonus: 3000,
      sales: 300000,
      percent: 1.5,
      sac: 10000,
    }),
  );
  assert.equal(r.hourly, 110000);
  assert.equal(r.parts['Extras 50 %'], 330000);
  assert.equal(r.parts['Extras 100 %'], 660000);
  assert.equal(r.parts.Feriados, 880000);
  assert.equal(r.parts['Plus vacacional'], 880000);
  assert.equal(r.parts.Productividad, 200000);
  assert.equal(r.parts.Comisiones, 450000);
  assert.equal(r.net, 30100000);
  assert.equal(r.due, r.net + 1000000);
  assert.equal(r.cost, r.net + Math.round(r.net / 12));
});
test('Absence removes attendance and uses base for daily and hourly rates', () => {
  const r = calculate(salary({ attendance: 10000, absent: 1.5, productivity: 2000, overtime50: 0.5 }));
  assert.equal(r.parts.Presentismo, 0);
  assert.equal(r.parts.Ausencias, -1200000);
  assert.equal(r.parts.Productividad, 200000);
  assert.equal(r.parts['Extras 50 %'], 75000);
  assert.equal(r.net, 23075000);
});
test('Net and employer cost separate withheld amounts, paid SAC and actual charges', () => {
  const line = salary({ reserve: false, withholding: 10000, sac: 15000, sacExpense: 4000 });
  const charge = { ...newLine(undefined, 'SUSS'), charge: 30000, included: 10000 };
  assert.equal(calculate(line).due, 24500000);
  assert.equal(calculate(charge).due, 3000000);
  assert.equal(accruals([line, charge]).Sueldos, 26400000);
  assert.throws(() => validateLines([charge], [person], [], true), /retenciones/);
});
test('Temporary work is accrued separately and fractional jornales round to cents', () => {
  const l = { ...newLine(person, 'Eventual'), rate: 104.01, units: 1.5 };
  assert.equal(calculate(l).net, 15602);
  assert.equal(accruals([l]).Eventuales, 15602);
  assert.equal(accruals([l]).Sueldos, undefined);
});
test('Carry forward only recurring items, never payments or monthly changes', () => {
  const next = carryForward(
    salary({
      fixed: 509,
      absent: 2,
      overtime100: 10,
      bonus: 1,
      sac: 1000,
      area: 'Depósito',
      notes: 'Mes anterior',
    }),
    person,
  );
  assert.equal(next.fixed, 509);
  assert.equal(next.area, 'Depósito');
  assert.equal(next.absent + next.overtime100 + next.bonus + next.sac, 0);
  assert.equal(next.notes, '');
});
test('Server rejects invalid months, unknown identities, duplicate rows, negatives and excessive precision', () => {
  for (const m of ['2026-13', '2026-1', '2026-12-01', null]) assert.throws(() => validateMonth(m));
  const input = salary();
  for (const lines of [
    [],
    [input, input],
    [salary({ hours: 0 })],
    [salary({ key: 'fake' })],
    [salary({ absent: 31 })],
    [salary({ percent: 101 })],
    [salary({ bonus: -1 })],
    [salary({ base: 0.125 })],
    [salary({ discount: 250000 })],
    [salary({ sacExpense: 3 })],
  ]) {
    assert.throws(() => validateLines(lines, [person], [], true));
  }
  assert.equal(validateLines([salary({ name: 'Otro' })], [person], [], true)[0].name, person.full_name);
});
const payment = {
  id: 'p',
  code: 'P1',
  day: '2026-11-04',
  type: 'egreso',
  concept: 'Adelanto',
  amount: 500,
  category: 'Sueldos',
  businessUnit: 'ZONO',
  personal: 0,
  currency: 'ARS',
  reversed: false,
};
const report = (moves, costs = {}, provisions = {}, cutoff) =>
  buildReport('2026-11', [], moves, provisions, '2026-11-30', cutoff, new Map(), undefined, [], costs);
test('Confirmed payroll supersedes manual estimate, excludes linked payments even across months, prorates through cutoff', () => {
  const linked = { ...payment, payrollMonth: '2026-11' };
  const active = report([linked], { Sueldos: 250001, Eventuales: 25000 }, { Sueldos: { amount: 9000 } });
  assert.equal(active.totals.expenses, 2750.01);
  assert.equal(active.excludedMovements.length, 1);
  assert.equal(active.groups.find((g) => g.category === 'Sueldos').mode, 'Liquidación de sueldos');
  assert.equal(report([linked], { Sueldos: 250001 }, {}, '2026-11-02').totals.expenses, 100.01);
  assert.equal(report([{ ...linked, payrollMonth: '2026-10' }]).totals.expenses, 0);
  assert.equal(report([payment]).totals.expenses, 500);
  assert.equal(
    report(
      [
        { ...linked, category: 'Impuestos' },
        { ...payment, category: 'Impuestos', id: 'other' },
      ],
      { Sueldos: 10000 },
    ).totals.expenses,
    600,
  );
});
test('Unlinked payroll payment requires reconciliation without charging twice', () => {
  const r = report([{ ...payment, payrollMonth: '2026-11', unmatchedPayroll: true }], { Sueldos: 10000 });
  assert.equal(r.totals.result, null);
  assert.equal(r.totals.expenses, 100);
  assert.match(r.issues[0].reason, /sin vincular/);
});
function api(denied) {
  const writes = [];
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: 'admin' } } }) },
    from: (name) => {
      const result = { data: name === 'employees' ? [person] : name === 'payroll_months' ? null : [] };
      const chain = { then: (resolve) => resolve(result) };
      for (const method of ['select', 'eq', 'contains', 'order', 'maybeSingle']) chain[method] = () => chain;
      return chain;
    },
    rpc: async (name, input) => {
      writes.push(input);
      return { data: 1 };
    },
  };
  const routes = load('src/app/api/admin/finanzas/sueldos/route.ts', (name) => {
    if (name === 'next/server') return { NextResponse: Response };
    if (name.endsWith('/payroll')) return model;
    if (name.endsWith('financeAdminAccess')) return { requireFinanceAdmin: async () => denied };
    if (name.endsWith('costs/server'))
      return {
        costDatabase: () => {
          assert.ok(!denied);
          return db;
        },
      };
    throw Error(name);
  });
  return { ...routes, writes };
}
const req = (lines) =>
  new Request('https://example.invalid/api/admin/finanzas/sueldos', {
    method: 'PUT',
    headers: { authorization: 'Bearer test' },
    body: JSON.stringify({ month: '2026-11', version: 0, lines, action: 'close', costs: { Sueldos: 1 } }),
  });
test('Payroll API checks access for both reads and writes and recalculates on the server', async () => {
  const locked = api({ status: 403 });
  assert.equal((await locked.GET(req([]))).status, 403);
  assert.equal((await locked.PUT(req([]))).status, 403);
  const admin = api();
  assert.equal((await admin.PUT(req([salary({ base: -5 })]))).status, 400);
  assert.equal(admin.writes.length, 0);
  const response = await admin.PUT(req([salary()]));
  assert.equal(response.status, 200);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(admin.writes[0].p_payload.costs.Sueldos, 26000000);
});
test('Eventual itemized entries sum accurately, validate dates/rates, and accrue to Eventuales', () => {
  const { validateLines: val, calculate: calc, accruals: acc, newLine: mk } = model;
  const ev = {
    ...mk(person, 'Eventual'),
    entries: [
      { id: 'e1', date: '2026-11-05', detail: 'Descarga camión', units: 1, rate: 45000 },
      { id: 'e2', date: '2026-11-12', detail: 'Medio jornal depósito', units: 0.5, rate: 42000 },
    ],
    travel: 5000,
    status: 'ok',
  };
  const validated = val([ev], [person], [], true);
  assert.equal(validated[0].entries.length, 2);
  assert.equal(validated[0].status, 'ok');
  assert.equal(calc(validated[0]).parts['Trabajo eventual'], 6600000);
  assert.equal(calc(validated[0]).due, 7100000);
  assert.equal(acc(validated).Eventuales, 7100000);
  assert.throws(
    () =>
      val(
        [{ ...ev, entries: [{ id: 'bad', date: '11/05/2026', detail: 'x', units: 1, rate: 100 }] }],
        [person],
        [],
        false,
      ),
    /Fecha inválida/,
  );
  assert.throws(() => val([{ ...salary(), status: 'invalid' }], [person], [], false), /Estado/);
});
test('Liquidation message and CSV export format DD/MM/YYYY and itemized concepts cleanly', () => {
  const { buildLiquidationMessage, buildPayrollCsv, formatDateDDMMYYYY, formatPeriodName } = model;
  assert.equal(formatDateDDMMYYYY('2026-11-05'), '05/11/2026');
  assert.equal(formatPeriodName('2026-11'), 'Noviembre 2026');
  const row = salary({ attendance: 100000, overtime50: 2, notes: 'Aumento nov' });
  const msg = buildLiquidationMessage(row, 'Noviembre 2026', 10000000);
  assert.match(msg, /Liquidación Noviembre 2026/);
  assert.match(msg, /Básico:/);
  assert.match(msg, /Presentismo:/);
  assert.match(msg, /Extras 50 % \(2 hs\):/);
  assert.match(msg, /Saldo pendiente:/);
  assert.match(msg, /Aumento nov/);
  const csv = buildPayrollCsv('2026-11', [row], []);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.match(csv, /11\/2026;Mensual;Persona de prueba/);
});
test('Direct commission field and balance rounding/carryover helpers work accurately', () => {
  const { calculate: calc, settleLineBalance, applyCarryoverBalance } = model;
  const seller = salary({ commission: 219214 });
  assert.equal(calc(seller).parts.Comisiones, 21921400);
  const rounded = settleLineBalance(seller, 4100, 'Redondeo de saldo');
  assert.equal(rounded.discount, 41);
  assert.equal(rounded.status, 'ok');
  assert.match(rounded.notes, /Redondeo de saldo/);
  const nextRow = applyCarryoverBalance(salary(), 4100, '2026-11');
  assert.equal(nextRow.extra, 41);
  assert.match(nextRow.notes, /Arrastre saldo 11\/2026/);
});
