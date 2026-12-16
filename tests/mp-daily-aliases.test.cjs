const assert = require('node:assert/strict');
const fs = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const dates = require('../src/lib/mpPaymentDate.ts');
function load(file) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: () => dates });
  return exports;
}
const { MP_ALIAS_LIMITS, suggestDailyAliases } = load('src/lib/mpDailyAliases.ts');
const { summarizeAccountIncome } = load('src/lib/mpAccountIncome.ts');
const asOf = '2026-11-10';
const accounts = MP_ALIAS_LIMITS.map(({ id, alias }) => ({ id, name: alias, is_active: true }));
const amounts = (totals, expected, day = asOf) => accounts.map((account, i) => ({
  ...account, asOf: day, isActive: true, monthAmount: totals[i], todayCustomerAmount: i === 0 ? expected : 0,
}));
const aliasesOf = plan => Array.from(plan.aliases, item => item.alias);

test('suggests a single alias when the leading account trails well behind and covers the day with cushion', () => {
  const realCase = suggestDailyAliases(amounts([27_753_069, 26_472_609, 13_480_285], 4_001_305), asOf);
  assert.deepEqual(aliasesOf(realCase), ['cobroszono']);
  assert.equal(realCase.usesException, false);
  const plan = suggestDailyAliases(amounts([14_128_959, 15_435_314, 4_654_550], 2_000_000), asOf);
  assert.deepEqual(aliasesOf(plan), ['cobroszono']);
  assert.equal(plan.date, '2026-11-11');
  assert.equal(plan.expected, 2_000_000);
  assert.equal(plan.usesException, false);
});

test('suggests two aliases when accounts are balanced, cushion is tight, or solo would overshoot', () => {
  const balanced = suggestDailyAliases(amounts([25e6, 26e6, 18e6], 4e6), asOf);
  assert.deepEqual(aliasesOf(balanced), ['cobroszono', 'diegozono.mp']);
  assert.equal(balanced.usesException, false);
  const tightCushion = suggestDailyAliases(amounts([38e6, 38e6, 25.5e6], 4e6), asOf);
  assert.deepEqual(aliasesOf(tightCushion), ['cobroszono', 'diegozono.mp']);
  assert.equal(tightCushion.usesException, false);
  const overshoot = suggestDailyAliases(amounts([24.4e6, 28e6, 15e6], 9e6), asOf);
  assert.deepEqual(aliasesOf(overshoot), ['cobroszono', 'diegozono.mp']);
  assert.equal(overshoot.usesException, false);
});

test('allows a single remaining account, uses the 40M exception only if needed, and blocks when none cover the day', () => {
  const withinRegular = suggestDailyAliases(amounts([38e6, 37e6, 20e6], 5e6), asOf);
  assert.deepEqual(aliasesOf(withinRegular), ['cobroszono']);
  assert.equal(withinRegular.usesException, false);
  assert.equal(withinRegular.aliases[0].limit, 30e6);
  const lastRegular = suggestDailyAliases(amounts([40e6, 40e6, 25e6], 4.5e6), asOf);
  assert.deepEqual(aliasesOf(lastRegular), ['cobroszono']);
  assert.equal(lastRegular.usesException, false);
  const normalPair = suggestDailyAliases(amounts([38e6, 37e6, 30e6], 5e6), asOf);
  assert.deepEqual(aliasesOf(normalPair), ['pagoszono.26', 'diegozono.mp']);
  assert.equal(normalPair.usesException, false);
  const exceptionSolo = suggestDailyAliases(amounts([38e6, 37e6, 30e6], 5e6 + 0.01), asOf);
  assert.deepEqual(aliasesOf(exceptionSolo), ['cobroszono']);
  assert.equal(exceptionSolo.usesException, true);
  assert.equal(exceptionSolo.aliases[0].limit, 40e6);
  const exceptionPair = suggestDailyAliases(amounts([38e6, 37e6, 30e6], 9e6), asOf);
  assert.deepEqual(aliasesOf(exceptionPair), ['cobroszono', 'pagoszono.26']);
  assert.equal(exceptionPair.usesException, true);
  assert.equal(exceptionPair.aliases.find(item => item.alias === 'cobroszono').limit, 40e6);
  const exceptionOnly = suggestDailyAliases(amounts([40e6, 40e6, 30e6], 9e6), asOf);
  assert.deepEqual(aliasesOf(exceptionOnly), ['cobroszono']);
  assert.equal(exceptionOnly.usesException, true);
  assert.equal(suggestDailyAliases(amounts([40e6, 39e6, 40e6], 1e6 + 0.01), asOf).aliases.length, 0);
  assert.equal(suggestDailyAliases(amounts([38e6, 39e6, 40e6], 3e6 + 0.01), asOf).aliases.length, 0);
  const inactive = amounts([40e6, 39e6, 10e6], 1);
  inactive[2].isActive = false;
  assert.deepEqual(aliasesOf(suggestDailyAliases(inactive, asOf)), ['pagoszono.26']);
  const inactiveTooTight = amounts([40e6, 39e6, 10e6], 1e6 + 0.01);
  inactiveTooTight[2].isActive = false;
  assert.equal(suggestDailyAliases(inactiveTooTight, asOf).aliases.length, 0);
});

test('resets the ceilings for tomorrow at month and year rollover', () => {
  const lastDay = '2026-12-31';
  const plan = suggestDailyAliases(amounts([40e6, 40e6, 40e6], 2e6, lastDay), lastDay);
  assert.equal(plan.date, '2027-01-01');
  assert.equal(plan.expected, 2e6);
  assert.deepEqual(aliasesOf(plan), ['diegozono.mp', 'pagoszono.26']);
  assert.equal(plan.aliases[0].remaining, 40e6);
});

test('own transfers count toward the ceiling but not the customer estimate; the cut is in Buenos Aires', () => {
  const [account] = accounts;
  const rows = [
    ['2026-11-10T02:59:59.999Z', 100, false],
    ['2026-11-10T03:00:00.000Z', 250.50, false],
    ['2026-11-10T15:00:00.000Z', 300, true],
  ].map(([received_at, amount, is_internal]) => ({ account_id: account.id, received_at, amount, is_internal }));
  const [summary] = summarizeAccountIncome([], rows, accounts, asOf);
  assert.equal(summary.monthAmount, 650.50);
  assert.equal(summary.todayCustomerAmount, 250.50);
});
