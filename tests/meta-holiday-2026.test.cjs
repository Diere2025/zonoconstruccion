const test = require('node:test');
const assert = require('node:assert/strict');

test('Christmas 2026 alarms pause only enabled campaigns and resume once, retrying failures', async t => {
  const { armHoliday, runHoliday } = await import('../workers/zono-meta-balance/holiday.mjs');
  const { zonoAccounts } = await import('../src/lib/metaZonoBalance.mjs');
  let now = Date.parse('2026-12-23T21:00:00Z');
  t.mock.method(Date, 'now', () => now);
  const calls = [];
  let fail = true;
  let account;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const edge = url.pathname.split('/').pop();
    if (edge === 'permissions') return Response.json({ data: [{ permission: 'ads_management', status: 'granted' }] });
    if (edge === 'adrules_library') return Response.json({ data: [{
      id: '55', status: 'ENABLED', execution_spec: { execution_type: 'UNPAUSE' },
      schedule_spec: { schedule: [{ start_minute: 330, days: [5] }] },
    }] });
    if (options.method === 'POST') {
      const status = options.body.get('status');
      calls.push([edge, status]);
      if (edge === '1' && status === 'ACTIVE' && fail) return Response.json({ error: { code: 4 } }, { status: 429 });
      return Response.json({ success: true });
    }
    if (edge === 'campaigns') return url.searchParams.has('after')
      ? Response.json({ data: [{ id: '3', status: 'ACTIVE' }] })
      : Response.json({ data: [{ id: '1', status: 'ACTIVE' }, { id: '2', status: 'PAUSED' }],
        paging: { next: 'more', cursors: { after: 'next' } } });
    if (edge === '1' || edge === '3') return Response.json({
      account_id: account.slice(4), status: 'PAUSED', stop_time: edge === '3' ? '2026-12-25T12:00:00Z' : null,
    });
    return Response.json({ data: [] });
  });
  assert.equal(zonoAccounts.length, 3);
  for (const { id } of zonoAccounts) {
    account = id;
    const map = new Map();
    let alarm = Date.parse('2026-12-24T17:00:00-03:00');
    const db = {
      get: key => map.get(key), put: (key, value) => map.set(key, value), delete: key => map.delete(key),
      list: ({ prefix }) => new Map([...map].filter(([key]) => key.startsWith(prefix))),
      getAlarm: () => alarm, setAlarm: time => { alarm = time; }, deleteAlarm: () => { alarm = null; },
    };
    fail = true;
    now = Date.parse('2026-12-23T21:00:00Z');
    calls.length = 0;
    await armHoliday(db, 'fake', id);
    await armHoliday(db, 'fake', id);
    assert.equal(alarm, Date.parse('2026-12-24T19:00:00Z'));
    now = alarm - 1;
    await runHoliday(db, 'fake');
    assert.equal(alarm, Date.parse('2026-12-24T19:00:00Z'));
    assert.deepEqual(calls, []);
    now = alarm;
    await runHoliday(db, 'fake');
    assert.deepEqual(calls, [['55', 'DISABLED'], ['1', 'PAUSED'], ['3', 'PAUSED']]);
    now = Date.parse('2026-12-26T08:59:59Z');
    await runHoliday(db, 'fake');
    assert.equal(alarm, Date.parse('2026-12-26T09:00:00Z'));
    now = alarm;
    await runHoliday(db, 'fake');
    assert.equal(alarm, now + 60000);
    fail = false;
    now = alarm;
    await runHoliday(db, 'fake');
    assert.equal(alarm, null);
    await runHoliday(db, 'fake');
    now = Date.parse('2027-12-24T20:00:00Z');
    await runHoliday(db, 'fake');
    assert.deepEqual(calls.slice(3), [['55', 'ENABLED'], ['1', 'ACTIVE'], ['1', 'ACTIVE']]);
  }
});
