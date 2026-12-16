const test = require('node:test');
const assert = require('node:assert/strict');
const { getMPPaymentDayBounds, isMPPaymentOnDay } = require('../src/lib/mpPaymentDate.ts');

test('Argentina day uses inclusive midnight and exclusive next midnight', () => {
  assert.deepEqual(getMPPaymentDayBounds('2026-09-29'), {
    startIso: '2026-09-29T03:00:00.000Z',
    endExclusiveIso: '2026-09-30T03:00:00.000Z',
  });
  assert.equal(isMPPaymentOnDay('2026-09-29T02:59:59.999Z', '2026-09-29'), false);
  assert.equal(isMPPaymentOnDay('2026-09-29T03:00:00.000Z', '2026-09-29'), true);
  assert.equal(isMPPaymentOnDay('2026-09-30T02:59:59.999999Z', '2026-09-29'), true);
  assert.equal(isMPPaymentOnDay('2026-09-30T03:00:00.000Z', '2026-09-29'), false);
});

test('bounds cross month, year and leap day correctly', () => {
  assert.equal(getMPPaymentDayBounds('2026-12-31').endExclusiveIso, '2027-01-01T03:00:00.000Z');
  assert.equal(getMPPaymentDayBounds('2028-02-29').endExclusiveIso, '2028-03-01T03:00:00.000Z');
});

test('rejects missing, malformed and impossible calendar dates', () => {
  for (const day of ['', '29/09/2026', '2026-02-29', '2026-04-31', '2026-13-01']) {
    assert.equal(getMPPaymentDayBounds(day), null);
  }
  assert.equal(isMPPaymentOnDay('invalid', '2026-09-29'), false);
});

async function callList(role, date, options = {}) {
  const fs = require('node:fs');
  const vm = require('node:vm');
  const ts = require('typescript');
  const queries = [];
  const incomeDates = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: 'user-1', email: options.email } } }) },
    from(table) {
      const calls = [];
      queries.push({ table, calls });
      const query = new Proxy({}, {
        get(_, method) {
          if (method === 'then') return resolve => {
            const select = calls.findLast(c => c[0] === 'select')?.[1];
            const range = calls.find(c => c[0] === 'range');
            const limit = calls.find(c => c[0] === 'limit')?.[1];
            const rows = options.rows || [];
            if (table === 'mp_daily_aliases') return resolve({ data: options.published || [], error: options.publishError || null });
            const data = table === 'mp_accounts' ? [] : range ? rows.slice(range[1], range[2] + 1) : rows.slice(0, limit);
            resolve({ data, error: select.startsWith('amount, id') && options.statsError ? { message: 'Stats unavailable' } : null });
          };
          if (method === 'maybeSingle' || method === 'single') return async () => ({
            data: table === 'sellers' ? { role, roles: [], is_active: options.active ?? true }
              : table === 'mp_daily_aliases' ? options.published?.[0] || null : options.payment || null,
          });
          return (...args) => { calls.push([method, ...args]); return query; };
        },
      });
      return query;
    },
  };
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(require.resolve('../src/app/api/admin/cobros-mp-data/route.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  vm.runInNewContext(code, {
    exports, process, console: { ...console, error() {} }, URL,
    require(name) {
      if (name === 'next/server') return { NextResponse: { json: (body, options) => ({ body, status: options?.status || 200 }) } };
      if (name === '@supabase/supabase-js') return { createClient: () => client };
      if (name === '@/lib/mpPaymentDate') return { getMPPaymentDayBounds };
      if (name === '@/lib/mpOrderLinkWarnings') return require('../src/lib/mpOrderLinkWarnings.ts');
      if (name === '@/lib/treasuryTransactionTime') return require('../src/lib/treasuryTransactionTime.ts');
      if (name === '@/lib/mpDailyAliases') return {
        nextAliasDay: day => getMPPaymentDayBounds(day).endExclusiveIso.slice(0, 10),
        suggestDailyAliases: () => ({ aliases: (options.suggested || []).map(alias => ({ alias })) }),
      };
      if (name === '@/lib/mpAccountIncomeServer') return {loadMonthlyAccountIncome:async(_db,asOf)=>{incomeDates.push(asOf);return [];}};
      throw new Error(`Unexpected import ${name}`);
    },
  });
  const params = new URLSearchParams({ dateRange: 'SPECIFIC_DATE', date, ...options.filters });
  const response = await exports[options.method || 'GET'](new Request(`https://example.com/api/admin/cobros-mp-data?${params}`, {
    method: options.method || 'GET',
    ...(options.method === 'POST' ? { body: JSON.stringify(options.body || { paymentId: 'payment-1', orderCode: 'JS1' }) } : {}),
    headers: { authorization: 'Bearer test' },
  }));
  return { response, queries, incomeDates, calls: queries.find(q => q.table === 'mp_payments')?.calls };
}

test('API queries the requested day for administration', async () => {
  const { response, calls } = await callList('administracion', '2026-09-29');
  assert.equal(response.status, 200);
  assert.equal(response.body.effectiveRange, 'SPECIFIC_DATE');
  assert.ok(calls.some(c => c[0] === 'gte' && c[1] === 'received_at' && c[2] === '2026-09-29T03:00:00.000Z'));
  assert.ok(calls.some(c => c[0] === 'lt' && c[1] === 'received_at' && c[2] === '2026-09-30T03:00:00.000Z'));
});

test('Laura can publish a fresh pair once and other roles cannot publish it', async () => {
  const today = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const tomorrow = getMPPaymentDayBounds(today).endExclusiveIso.slice(0, 10);
  const aliases = ['cobroszono', 'diegozono.mp'];
  const email = 'lauraguerra@zono.com.ar';
  const published = [{ collection_date: tomorrow, aliases }];
  const options = { method: 'POST', filters: { action: 'publish-daily-aliases' }, body: { date: tomorrow, aliases }, suggested: aliases };
  const allowed = await callList('administracion', today, { ...options, email });
  assert.equal(allowed.response.status, 200);
  const insert = allowed.queries.filter(q => q.table === 'mp_daily_aliases').flatMap(q => q.calls).find(c => c[0] === 'insert');
  assert.equal(insert[1].published_by, 'user-1');
  for (const [role, profile] of [['administracion', {}], ['administracion', { email, active: false }], ['logistica', { email }], ['seller', { email }]]) {
    assert.equal((await callList(role, today, { ...options, ...profile })).response.status, 403);
  }
  assert.equal((await callList('administracion', today, { ...options, email, suggested: aliases.toReversed() })).response.status, 409);
  assert.equal((await callList('administracion', today, { ...options, email, publishError: { code: '23505' } })).response.status, 409);
  assert.equal((await callList('administracion', today, { ...options, email, published })).response.status, 200);
  assert.equal((await callList('seller', today, { published })).response.body.dailyAliases, undefined);

  const single = ['cobroszono'];
  const singleOpts = { method: 'POST', filters: { action: 'publish-daily-aliases' }, body: { date: tomorrow, aliases: single }, suggested: single };
  const singleAllowed = await callList('administracion', today, { ...singleOpts, email });
  assert.equal(singleAllowed.response.status, 200);
  assert.equal((await callList('administracion', today, { ...singleOpts, email, suggested: aliases })).response.status, 409);
  assert.equal((await callList('administracion', today, { ...options, email, suggested: single })).response.status, 409);
  assert.equal((await callList('administracion', today, { ...singleOpts, email, published: [{ collection_date: tomorrow, aliases: single }] })).response.status, 200);
  assert.equal((await callList('administracion', today, { ...singleOpts, email, published })).response.status, 409);
  assert.equal((await callList('administracion', today, { ...singleOpts, email, body: { date: tomorrow, aliases: [] } })).response.status, 409);
});

test('Logística only receives today’s aliases, automatically calculated from yesterday', async () => {
  const today = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const yesterday = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  const tomorrow = getMPPaymentDayBounds(today).endExclusiveIso.slice(0, 10);
  const suggested = ['cobroszono', 'diegozono.mp'];
  const otherPair = ['diegozono.mp', 'pagoszono.26'];
  const automatic = await callList('logistica', today, { suggested, published: [{ collection_date: tomorrow, aliases: otherPair }] });
  assert.equal(automatic.response.status, 200);
  const daily = automatic.response.body.dailyAliases;
  assert.deepEqual(Object.keys(daily).sort(), ['aliases', 'today', 'view']);
  assert.equal(daily.view, 'today');
  assert.equal(daily.today, today);
  assert.deepEqual(Array.from(daily.aliases), suggested);
  assert.deepEqual(automatic.incomeDates, [yesterday]);
  assert.equal(automatic.response.body.accountIncome, undefined);
  const singleAuto = await callList('logistica', today, { suggested: ['cobroszono'] });
  assert.deepEqual(Array.from(singleAuto.response.body.dailyAliases.aliases), ['cobroszono']);
  const published = await callList('logistica', today, { suggested, published: [{ collection_date: today, aliases: otherPair }] });
  assert.deepEqual(published.response.body.dailyAliases.aliases, otherPair);
  assert.deepEqual(published.incomeDates, []);
  const unavailable = await callList('logistica', today);
  assert.equal(unavailable.response.body.dailyAliases.aliases.length, 0);
});

test('sellers can only query today, even with historical or forged role filters', async () => {
  for (const dateRange of ['ALL', 'SPECIFIC_DATE', 'YESTERDAY', 'LAST_3_DAYS', 'LAST_15_MIN', 'TODAY']) {
    const { response, queries } = await callList('seller', '2020-01-01', {
      filters: { dateRange, role: 'admin', showHidden: 'true' },
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.effectiveRole, 'seller');
    assert.equal(response.body.effectiveRange, 'TODAY');
    const day = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
    for (const { calls } of queries.filter(q => q.table === 'mp_payments')) {
      assert.ok(calls.some(c => c[0] === 'gte' && c[1] === 'received_at' && c[2] === `${day}T03:00:00.000Z`));
      assert.ok(calls.some(c => ['lt', 'lte'].includes(c[0]) && c[1] === 'received_at'));
      assert.ok(calls.some(c => c[0] === 'or' && c[1] === 'is_internal.is.null,is_internal.eq.false'));
      assert.ok(calls.some(c => c[0] === 'or' && c[1] === 'is_hidden.is.null,is_hidden.eq.false'));
    }
  }
});

test('sellers cannot manage accounts or internal payers, or change historical payments', async () => {
  for (const action of ['internal-payers', 'fleteros']) {
    assert.equal((await callList('seller', '', { filters: { action } })).response.status, 403);
  }
  for (const action of ['delete-payment', 'toggle-hide', 'save-account', 'simulate', 'clear-all', 'toggle-internal-payer', 'fletero-confirm', 'link-order', 'unlink-order']) {
    const { response } = await callList('seller', '', { method: 'POST', filters: { action }, body: { paymentId: 'historical', orderCode: 'JS1', userRole: 'admin' } });
    assert.equal(response.status, 403, action);
  }
});

test('sellers can link and unlink visible payments today with server date guards', async () => {
  for (const action of ['link-order', 'unlink-order']) {
    const { response, queries } = await callList('seller', '', {
      method: 'POST', filters: { action }, payment: { id: 'payment-1' },
    });
    assert.equal(response.status, 200, action);
    const scope = queries.find(q => q.table === 'mp_payments').calls;
    assert.ok(scope.some(c => c[0] === 'gte' && c[1] === 'received_at'));
    assert.ok(scope.some(c => c[0] === 'lt' && c[1] === 'received_at'));
    assert.ok(scope.some(c => c[0] === 'or' && c[1] === 'is_hidden.is.null,is_hidden.eq.false'));
  }
});

test('seller account list returns only display fields', async () => {
  const { response, queries } = await callList('seller', '', { filters: { action: 'accounts' } });
  assert.equal(response.status, 200);
  const selection = queries.find(q => q.table === 'mp_accounts').calls.find(c => c[0] === 'select')[1];
  assert.equal(selection, 'id, name, alias, color, is_active');
});

test('totals and list apply identical filters, including hidden and internal payments', async () => {
  for (const dateRange of ['TODAY', 'YESTERDAY', 'LAST_3_DAYS', 'LAST_7_DAYS', 'ALL', 'SPECIFIC_DATE']) {
    const { response, queries } = await callList('admin', '2026-09-26', {
      filters: { dateRange, accountId: 'cobroszono', type: 'TRANSFERENCIA', linkedStatus: 'LINKED', fleteroFilter: 'WITH_FLETERO', search: 'JS25645', showHidden: 'true', hideInternal: 'true' },
      rows: [{ amount: 37000 }, { amount: '179100' }],
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.filteredStats.totalCount, 2);
    assert.equal(response.body.filteredStats.totalAmount, 216100);
    const paymentQueries = queries.filter(q => q.table === 'mp_payments');
    const filters = calls => calls.filter(c => !['select', 'order', 'limit', 'range'].includes(c[0]));
    assert.deepEqual(filters(paymentQueries[0].calls), filters(paymentQueries[1].calls));
  }
});

test('historical totals include every page beyond the visible 300 payments', async () => {
  const rows = Array.from({ length: 1205 }, (_, id) => ({ id: String(id), amount: 10 }));
  const { response, queries } = await callList('admin', '', { filters: { dateRange: 'ALL' }, rows });
  assert.equal(response.body.data.length, 300);
  assert.equal(response.body.filteredStats.totalCount, 1205);
  assert.equal(response.body.filteredStats.totalAmount, 12050);
  assert.equal(queries.filter(q => q.calls.some(c => c[0] === 'range')).length, 2);
});

test('empty filters return zero and statistics errors do not return a misleading amount', async () => {
  const empty = await callList('admin', '2026-09-26');
  assert.equal(empty.response.body.filteredStats.totalCount, 0);
  assert.equal(empty.response.body.filteredStats.totalAmount, 0);
  const failed = await callList('admin', '2026-09-26', { statsError: true });
  assert.equal(failed.response.status, 500);
});

test('API rejects impossible dates before reading payments', async () => {
  const { response, calls } = await callList('admin', '2026-02-29');
  assert.equal(response.status, 400);
  assert.equal(calls, undefined);
});

test('specific date preserves logistics and carrier date restrictions', async () => {
  for (const [role, range] of [['logistica', 'LAST_3_DAYS'], ['fletero', 'LAST_15_MIN']]) {
    const { response } = await callList(role, '2020-01-01');
    assert.equal(response.status, 200);
    assert.equal(response.body.effectiveRange, range);
  }
});

test('custom range is inclusive in Argentina and restricted by role',async()=>{
 const options={filters:{dateRange:'CUSTOM_RANGE',from:'2026-09-01',to:'2026-09-30'}};
 const {response,calls}=await callList('admin','',options);assert.equal(response.status,200);assert.ok(calls.some(c=>c[0]==='gte'&&c[2]==='2026-09-01T03:00:00.000Z'));assert.ok(calls.some(c=>c[0]==='lt'&&c[2]==='2026-10-01T03:00:00.000Z'));
 assert.equal((await callList('admin','',{filters:{...options.filters,from:'2026-10-01'}})).response.status,400);
 const seller=await callList('seller','',options);assert.equal(seller.response.body.effectiveRange,'TODAY');assert.equal(seller.response.body.accountIncome,undefined);
 const staff=await callList('administracion','',options);assert.equal(staff.response.body.accountIncome,undefined);
});


test('monthly projection stays in the current Argentina month for historical payment ranges', async () => {
  const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  for (const filters of [
    { dateRange: 'CUSTOM_RANGE', from: '2020-01-01', to: '2020-01-15' },
    { dateRange: 'SPECIFIC_DATE', date: '2020-01-15' },
    { dateRange: 'YESTERDAY' },
  ]) {
    const { response, incomeDates } = await callList('admin', '2020-01-15', { filters });
    assert.equal(response.status, 200);
    assert.deepEqual(incomeDates, [today]);
  }
});
