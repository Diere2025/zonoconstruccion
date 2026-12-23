/* eslint-disable @typescript-eslint/no-require-imports */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const zonoBalance = require('../src/lib/metaZonoBalance.mjs');
const { calculateRechargePlan, rechargeNotice, readRechargeDemand, splitRecharge } = require('../src/lib/metaRecharge.mjs');

test('fixed transfers distribute the full net by days of coverage, including a fractional remainder', () => {
  const accounts = [
    { name: '1-ZONO', available: 438420.54, demand: 419240 },
    { name: '2-ZONO', available: 639773.30, demand: 481000 },
    { name: '3-ZONO', available: 80069.06, demand: 90000 },
  ];
  const loads = gross => splitRecharge(accounts, gross).map(item => item.load);
  assert.deepEqual(loads(1050000), [470000, 410000, 120000]);
  assert.equal(loads(1000000).reduce((sum, load) => sum + Math.round(load * 100), 0), 95238095);
  accounts[0].demand = 0;
  assert.equal(loads(1050000)[0], 0);
  accounts[1].available = null;
  assert.equal(splitRecharge(accounts, 1050000), null);
});

test('fee is paid on top and net loads respect each local day limit', () => {
  const plans = [{ name: '1-ZONO', available: 0, demand: 620000 }, { name: '2-ZONO', available: 2000, demand: 632000 }];
  const friday = new Date('2026-11-28T01:30:00Z');
  assert.match(rechargeNotice(plans, friday), /\$1\.250\.000 \+ fee 5%: \$62\.500/);
  assert.match(rechargeNotice(plans, friday), /Total a transferir: <b>\$1\.312\.500<\/b>/);

  const large = plans.map(p => ({ ...p, demand: 900000 }));
  assert.match(rechargeNotice(large, friday), /Total a transferir: <b>\$1\.344\.000<\/b>/);
  assert.match(rechargeNotice(large, friday), /Faltante por tope diario/);
  assert.match(rechargeNotice(large, new Date('2026-11-28T12:00:00Z')), /Total a transferir: <b>\$997\.500<\/b>/);
  assert.match(rechargeNotice(plans.map(p => ({ ...p, available: p.demand })), friday), /Sin recarga necesaria/);
  assert.match(rechargeNotice([plans[0], undefined], friday), /pendiente de cálculo/);

  const covered = calculateRechargePlan(plans.map(p => ({ ...p, available: p.demand })), friday);
  assert.equal(covered.ready, true);
  assert.equal(covered.net, 0);
  assert.equal(covered.urgent, false);
});

test('budget forecast counts shared campaigns once and includes scheduled starts and ends', async () => {
  const campaign = { id: 'c', effective_status: 'ACTIVE', daily_budget: '24000000' };
  const start_time = '2026-11-28T05:30:00-03:00';
  const sets = [
    { id: 'a', status: 'ACTIVE', campaign, start_time },
    { id: 'b', status: 'ACTIVE', campaign, start_time },
    { id: 'old', status: 'ACTIVE', campaign: { id: 'oldc', effective_status: 'ACTIVE' }, daily_budget: '12000000', end_time: '2026-11-27T23:30:00-03:00' },
    { id: 'paused', status: 'PAUSED', campaign },
  ];
  const fetcher = async url => Response.json({
    data: url.pathname.endsWith('/adsets') ? sets : [{ adset_id: 'old', campaign_id: 'oldc', spend: '80000' }],
  });
  assert.equal(await readRechargeDemand('act_1', 'token', fetcher, new Date('2026-11-27T15:00:00Z')), 280000);
});

const source = fs.readFileSync('src/app/api/telegram/meta-balance-webhook/route.ts', 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function loadWebhook(context = {}) {
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, Date, Intl, Number, URL, AbortSignal,
    console: { log() {}, error() {}, warn() {} },
    require: module => module === '@/lib/metaZonoBalance.mjs' ? zonoBalance : ({
      NextResponse: { json: (body, options) => Response.json(body, options) },
      captureSupportTelegramGroup: async () => false,
      handleSupportTelegramCommand: async () => false,
      createMetaServiceClient: () => ({
        from() { return this; }, eq() { return this; }, select() { return this; },
        in() { return this; }, order() { return this; },
        limit: () => ({ data: [
          ...[24, 23, 22, 21].map(day => ({
            account_id: zonoBalance.zonoAccounts[0].id,
            event_time: '2026-11-' + day + 'T12:00:00Z', amount_cents: 10001,
          })),
          { account_id: zonoBalance.zonoAccounts[0].id, event_time: '2026-11-25T00:08:45Z', amount_cents: 20000000 },
        ] }),
      }),
    }),
    ...context,
  });
  return exports;
}

test('Telegram /cargas and /saldo only query ARS ZONO accounts and format clean HTML', async () => {
  const chatId = '-123';
  const messages = [];
  let owner = 1596599692;
  let metaQueries = 0;
  let zonoAccount = {
    id: 'act_2361501517627802', currency: 'ARS', is_prepay_account: true,
    balance: '0', amount_spent: '20519027', spend_cap: '99077739',
    activities: {
      data: [
        { event_type: 'funding_event_failed', event_time: '2026-11-25T01:00:00Z', extra_data: '{"amount":5000000,"currency":"ARS"}' },
        { event_type: 'funding_event_successful', event_time: '2026-11-25T00:08:45+0000', extra_data: '{"amount":20000000,"currency":"ARS"}' },
      ],
    },
  };
  const secondZonoAccount = {
    id: 'act_942497128185607', currency: 'ARS', is_prepay_account: true,
    balance: '0', spend_cap: '710608901', amount_spent: '655608987',
    activities: {
      data: [
        { event_type: 'funding_event_successful', event_time: '2026-11-25T02:00:00Z', extra_data: '{"amount":54949400,"currency":"ARS"}' },
      ],
    },
  };
  const thirdZonoAccount = {
    id: 'act_1394734138968323', currency: 'ARS', is_prepay_account: true,
    balance: '0', spend_cap: '40000000', amount_spent: '10000000',
    activities: {
      data: [
        { event_type: 'funding_event_successful', event_time: '2026-11-25T03:00:00Z', extra_data: '{"amount":30000000,"currency":"ARS"}' },
      ],
    },
  };
  const adsetsByAccount = {
    act_2361501517627802: [{ id: 's1', status: 'ACTIVE', campaign: { id: 'c1', effective_status: 'ACTIVE', daily_budget: '15000000' } }],
    act_942497128185607: [{ id: 's2', status: 'ACTIVE', campaign: { id: 'c2', effective_status: 'ACTIVE', daily_budget: '20000000' } }],
    act_1394734138968323: [{ id: 's3', status: 'ACTIVE', campaign: { id: 'c3', effective_status: 'ACTIVE', daily_budget: '10000000' } }],
  };

  const { POST } = loadWebhook({
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : ['2026-12-16T12:00:00Z'])); }
    },
    process: {
      env: {
        META_ZONO_ACCESS_TOKEN: 'zono-token',
        LOGISTICS_TELEGRAM_BOT_TOKEN: 'bot-token',
        META_BALANCE_TELEGRAM_CHAT_ID: chatId,
        META_BALANCE_WEBHOOK_SECRET: 'secret',
        TELEGRAM_EXISTING_WEBHOOK_URL: 'https://example.invalid/forward',
      },
    },
    fetch: async (url, options) => {
      const parsed = new URL(url);
      if (parsed.hostname === 'graph.facebook.com') {
        metaQueries++;
        assert.doesNotMatch(parsed.pathname, /act_1077861488005193/);
        assert.equal(options.headers.Authorization, 'Bearer zono-token');
        if (parsed.pathname.endsWith('/adsets')) {
          const accId = parsed.pathname.split('/')[2];
          return Response.json({ data: adsetsByAccount[accId] || [] });
        }
        if (parsed.pathname.endsWith('/insights')) {
          return Response.json({ data: [] });
        }
        if (parsed.pathname.endsWith('/act_2361501517627802')) {
          return zonoAccount ? Response.json(zonoAccount) : Response.json({ error: { code: 190 } }, { status: 401 });
        }
        if (parsed.pathname.endsWith('/act_942497128185607')) {
          return Response.json(secondZonoAccount);
        }
        if (parsed.pathname.endsWith('/act_1394734138968323')) {
          return Response.json(thirdZonoAccount);
        }
        throw new Error(`Unexpected Meta URL: ${url}`);
      }
      if (parsed.pathname.endsWith('/getChatAdministrators')) {
        return Response.json({ ok: true, result: [{ status: 'creator', user: { id: owner } }] });
      }
      if (parsed.hostname === 'api.telegram.org') messages.push(JSON.parse(options.body));
      return Response.json({ ok: true });
    },
  });

  const send = (text, id = chatId, secret = 'secret') => POST(new Request('https://example.invalid/webhook', {
    method: 'POST', headers: { 'x-telegram-bot-api-secret-token': secret },
    body: JSON.stringify({ message: { text, chat: { id, type: 'group', title: id === '-789' ? 'Cargas Publi' : 'Otro' }, message_id: 45 } }),
  }));

  assert.equal((await send('/cargas', chatId, 'invalid')).status, 401);
  assert.equal((await send('/cargas', '-456')).status, 200);
  assert.equal(metaQueries, 0);
  assert.equal(messages.length, 0);

  // /cargas
  assert.equal((await send('/cargas@ModificacionesZono_Bot')).status, 200);
  assert.equal(messages[0].reply_to_message_id, 45);
  assert.equal(messages[0].parse_mode, 'HTML');
  assert.equal(metaQueries, 3);
  assert.doesNotMatch(messages[0].text, /S731\.04/);
  assert.match(messages[0].text, /Últimas cargas Meta \(ARS\)/);
  assert.match(messages[0].text, /<b>1-ZONO<\/b>\n• 24\/11\/2026 21:08 — <b>\+\$200\.000<\/b>/);
  assert.match(messages[0].text, /<b>2-ZONO<\/b>\n• 24\/11\/2026 23:00 — <b>\+\$549\.494<\/b>/);
  assert.match(messages[0].text, /<b>3-ZONO<\/b>\n• 25\/11\/2026 00:00 — <b>\+\$300\.000<\/b>/);
  assert.doesNotMatch(messages[0].text, /50\.000/);

  await send('/cargas', '-789');
  assert.equal(messages.pop().text, messages[0].text);
  assert.equal(messages[0].text.match(/• /g).length, 5);
  assert.doesNotMatch(messages[0].text, /22\/11\/2026/);
  await send('/historial@ModificacionesZono_Bot', '-789');
  const history = messages.pop().text;
  assert.doesNotMatch(history, /ZONO/);
  assert.match(history, /24\/11\/2026 — \$749\.594,01/);
  assert.match(history, /21\/11\/2026 — \$100,01/);
  assert.match(history, /Total acreditado: \$1\.049\.894,04/);
  await send('/historial');
  assert.equal(messages.pop().text, history);
  await send('/cargar@ModificacionesZono_Bot $1.050.000 (fee incluido)', '-789');
  const distribution = messages.pop();
  assert.equal(distribution.chat_id, '-789');
  assert.equal(distribution.reply_to_message_id, 45);
  assert.equal(distribution.text, '<b>1-ZONO:</b> $90.000\n<b>2-ZONO:</b> $620.000\n<b>3-ZONO:</b> $290.000');
  for (const account of [zonoAccount, secondZonoAccount, thirdZonoAccount]) account.timezone_name = 'America/Buenos_Aires';
  await send('/sugerir@ModificacionesZono_Bot', '-789');
  assert.match(messages.pop().text, /Gasto día anterior \(15\/12\).*\$0/);
  await send('/sugerir@OtroBot', '-789');
  await send('/sugerir', '-456');
  await send('/cargar -200', '-789');
  assert.match(messages.pop().text, /Usá \/cargar/);
  owner = 42;
  await send('/sugerir', '-789');
  await send('/historial', '-789');
  await send('/cargas', '-789');
  await send('/cargar $1050000', '-789');
  assert.equal(messages.length, 1);

  // /saldo covered (no recharge needed)
  assert.equal((await send('/saldo')).status, 200);
  assert.equal(messages[1].parse_mode, 'HTML');
  assert.doesNotMatch(messages[1].text, /S731\.04/);
  assert.doesNotMatch(messages[1].text, /SALDO PUBLICITARIO BAJO/);
  assert.match(messages[1].text, /✅ <b>Saldo Meta · Sin recarga/);
  assert.match(messages[1].text, /<b>1-ZONO<\/b>\n• Disponible: <b>\$785\.587<\/b> · Previsto:/);
  assert.match(messages[1].text, /Último pago: 24\/11 21:08 \(\+\$200\.000\)/);
  assert.match(messages[1].text, /<b>2-ZONO<\/b>\n• Disponible: <b>\$549\.999<\/b> · Previsto:/);
  assert.match(messages[1].text, /<b>3-ZONO<\/b>\n• Disponible: <b>\$300\.000<\/b> · Previsto:/);
  assert.match(messages[1].text, /Últimas cargas: \/cargas · Total por día: \/historial/);

  // /saldo with spend_cap = 0
  zonoAccount = { ...zonoAccount, is_prepay_account: true, spend_cap: '0' };
  assert.equal((await send('/saldo')).status, 200);
  assert.match(messages[2].text, /<b>1-ZONO<\/b>\n• Saldo sin confirmar\./);
  assert.match(messages[2].text, /Carga recomendada pendiente de cálculo/);
  assert.doesNotMatch(messages[2].text, /Pendiente de pago/);

  // /saldo with 1-ZONO API failure
  zonoAccount = null;
  await send('/historial');
  assert.match(messages.pop().text, /No pude confirmar/);
  assert.equal((await send('/saldo')).status, 200);
  assert.match(messages[3].text, /<b>1-ZONO<\/b>\n• Saldo sin confirmar\./);
  assert.match(messages[3].text, /<b>2-ZONO<\/b>\n• Disponible: <b>\$549\.999<\/b>/);
});

test('buildZonoTelegramReport formats recharge-needed and urgent alerts with timestamp', async () => {
  const fetcher = async url => {
    const parsed = new URL(url);
    if (parsed.pathname.endsWith('/adsets')) {
      if (parsed.pathname.includes('/act_1394734138968323/')) {
        return Response.json({ data: [] });
      }
      return Response.json({
        data: [{ id: 's1', status: 'ACTIVE', campaign: { id: 'c1', effective_status: 'ACTIVE', daily_budget: '40000000' } }],
      });
    }
    if (parsed.pathname.endsWith('/insights')) return Response.json({ data: [] });
    if (parsed.pathname.endsWith('/act_2361501517627802')) {
      return Response.json({
        id: 'act_2361501517627802', currency: 'ARS', is_prepay_account: true,
        balance: '0', spend_cap: '10000000', amount_spent: '0', activities: { data: [] },
      });
    }
    if (parsed.pathname.endsWith('/act_942497128185607')) {
      return Response.json({
        id: 'act_942497128185607', currency: 'ARS', is_prepay_account: true,
        balance: '0', spend_cap: '50000000', amount_spent: '0', activities: { data: [] },
      });
    }
    return Response.json({
      id: 'act_1394734138968323', currency: 'ARS', is_prepay_account: true,
      balance: '0', spend_cap: '20000000', amount_spent: '0', activities: { data: [] },
    });
  };
  const report = await zonoBalance.buildZonoTelegramReport({
    token: 't',
    fetcher,
    now: new Date('2026-12-05T13:00:00Z'), // Saturday 10:00 AR
    includeTimestamp: true,
  });
  assert.equal(report.parseMode, 'HTML');
  assert.equal(report.urgent, true);
  assert.match(report.text, /^🚨 <b>Saldo Meta bajo · Transferir \$997\.500<\/b>/);
  assert.match(report.text, /• Cargar: <b>\$680\.000<\/b>/);
  assert.match(report.text, /• Cargar: <b>\$270\.000<\/b>/);
  assert.match(report.text, /Neto Meta: \$950\.000 \+ fee 5%: \$47\.500/);
  assert.match(report.text, /Total a transferir: <b>\$997\.500<\/b>/);
  assert.match(report.text, /Faltante por tope diario: <b>\$50\.000<\/b>/);
  assert.match(report.text, /Actualizado: 05\/12\/2026 10:00 · \/cargas$/);
});

function suggestionMeta(rows, ranges = [], activities = [[], [], []]) {
  return async url => {
    const [, , id, edge] = url.pathname.split('/');
    const index = zonoBalance.zonoAccounts.findIndex(a => a.id === id);
    assert.ok(index >= 0);
    if (edge === 'activities') return Response.json({ data: activities[index] });
    if (edge === 'insights') {
      assert.equal(url.searchParams.get('level'), 'account');
      assert.equal(url.searchParams.get('time_increment'), '1');
      ranges.push(JSON.parse(url.searchParams.get('time_range')));
      return Response.json({ data: rows[index] });
    }
    if (edge === 'adsets') {
      return Response.json({ data: [{ id: 's', status: 'ACTIVE', campaign: {
        id: 'c', effective_status: 'ACTIVE', daily_budget: [50000000, 40000000, 10000000][index],
      } }] });
    }
    return Response.json({ id, currency: 'ARS', timezone_name: 'America/Argentina/Buenos_Aires',
      is_prepay_account: true, amount_spent: '0', spend_cap: [50000000, 40000000, 10000000][index] });
  };
}

test('/sugerir rounds once, then adds 5%, with the same split as /cargar and a copyable alias request', async () => {
  const now = new Date('2026-12-17T02:59:59Z');
  const ranges = [];
  const credit = (amount, event_time = '2026-12-15T14:00:00Z') => ({
    event_type: 'funding_event_successful', event_time, extra_data: { currency: 'ARS', amount: amount * 100 },
  });
  const activities = [
    [credit(540000), credit(50000, '2026-12-15T02:59:59Z')],
    [credit(300000), credit(260000), credit(260000), { ...credit(10000), event_type: 'funding_event_failed' }],
    [credit(100000, '2026-12-16T02:59:59Z'), credit(50000, '2026-12-16T03:00:00Z')],
  ];
  const fetcher = suggestionMeta(['498800.33', '401700.67', '104498.99'].map(spend =>
    [{ date_start: '2026-12-15', spend }]), ranges, activities);
  const result = await zonoBalance.buildRechargeSuggestion('fake', fetcher, now);
  assert.deepEqual(ranges, Array(3).fill({ since: '2026-12-15', until: '2026-12-15' }));
  assert.match(result, /Gasto día anterior \(15\/12\): <b>\$1\.004\.999,99/);
  assert.match(result, /Carga sugerida hoy: <b>\$1\.050\.000/);
  assert.equal(result.split('\n')[0], 'Carga día anterior (15/12): <b>$1.200.000</b> netos · <b>$1.260.000</b> con fee del 5% (Corroborar)');
  assert.match(result, /Saldo puro: \$1\.000\.000\nFee 5%: \$50\.000/);
  assert.match(result, /<pre>.*alias para transferir \$1\.050\.000/);
  const manual = await zonoBalance.buildRechargeReply('/cargar 1050000', 'fake', fetcher, now);
  assert.ok(result.includes(manual.replaceAll(/<\/?b>/g, '')));
  activities.splice(0, 3, [credit(452380.95)], [credit(400000)], [credit(100000)]);
  const exact = await zonoBalance.buildRechargeSuggestion('fake', fetcher, now);
  assert.equal(exact.split('\n')[0], 'Carga día anterior (15/12): <b>$952.380,95</b> netos · <b>$1.000.000</b> con fee del 5% (Corroborar)');
  activities[1] = null;
  const partial = await zonoBalance.buildRechargeSuggestion('fake', fetcher, now);
  assert.equal(partial.split('\n')[0], 'Carga día anterior (15/12): <b>Sin confirmar · Revisar /cargas</b>');
});

test('Monday includes Saturday and Sunday, even across month boundaries, Sunday makes no queries', async () => {
  const ranges = [];
  const now = new Date('2027-02-01T03:00:00Z');
  const rows = [[{ date_start: '2027-01-30', spend: '1000000' }], [], [{ date_start: '2027-01-31', spend: '5000' }]];
  const fetcher = suggestionMeta(rows, ranges);
  const sun = await zonoBalance.buildRechargeSuggestion('fake', fetcher, new Date(now.getTime() - 1));
  assert.match(sun, /domingos/);
  assert.equal(ranges.length, 0);
  const monday = await zonoBalance.buildRechargeSuggestion('fake', fetcher, now);
  assert.deepEqual(ranges, Array(3).fill({ since: '2027-01-30', until: '2027-01-31' }));
  assert.match(monday, /sábado y domingo \(30\/01 y 31\/01\): <b>\$1\.005\.000/);
  assert.match(monday, /Carga sugerida hoy: <b>\$1\.060\.500/);
  rows[2] = [];
  assert.match(await zonoBalance.buildRechargeSuggestion('fake', fetcher, now), /Carga sugerida hoy: <b>\$1\.050\.000/);
  for (const invalid of [undefined, rows[0].concat(rows[0]), [{ date_start: '2027-01-31', spend: '-1' }]]) {
    rows[2] = invalid;
    const failed = await zonoBalance.buildRechargeSuggestion('fake', fetcher, now);
    assert.match(failed, /No pude confirmar/);
    assert.doesNotMatch(failed, /alias|\$/);
  }
});

test('09:00 runs once per day for Cargas Publi and 10:00 report is disabled', async t => {
  const { default: worker, DailyDelivery } = await import('../workers/zono-meta-balance/index.mjs');
  const wranglerConfig = fs.readFileSync('workers/zono-meta-balance/wrangler.toml', 'utf8');
  assert.match(wranglerConfig, /crons = \["\*\/5 12 \* \* \*", "\*\/5 13 \* \* \*"/);
  assert.doesNotMatch(wranglerConfig, /0 13 \* \* \*/);
  const sent = [];
  const objects = new Map();
  const fake = suggestionMeta([[{ date_start: '2026-12-18', spend: '500000' }], [], []]);
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).includes('api.telegram.org')) {
      assert.equal(options.redirect, 'manual');
      sent.push(JSON.parse(options.body));
      return Response.json({ ok: true, result: { message_id: sent.length } });
    }
    return fake(url);
  });
  const env = { META_ZONO_ACCESS_TOKEN: 'fake', LOGISTICS_TELEGRAM_BOT_TOKEN: 'fake', DAILY_DELIVERY: {
    idFromName: key => key,
    get(key) {
      if (!objects.has(key)) {
        const storage = new Map();
        storage.transaction = fn => fn(storage);
        storage.put = storage.set.bind(storage);
        const obj = new DailyDelivery({ storage }, env);
        objects.set(key, { fetch: url => obj.fetch(new Request(url)) });
      }
      return objects.get(key);
    },
  } };
  const run = time => worker.scheduled({ scheduledTime: Date.parse(time) }, env);
  await run('2026-12-20T12:00:00Z');
  assert.equal(sent.length, 0);
  await run('2026-12-19T12:00:00Z');
  await run('2026-12-19T12:00:00Z');
  await run('2026-12-19T12:05:00Z');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].chat_id, '-5047377786');
  assert.match(sent[0].text, /alias para transferir \$525\.000/);
  await run('2026-12-19T13:00:00Z'); // Supplier digest slot, no balance report.
  assert.equal(sent.length, 1);
});

test('recovers incomplete Meta data, Telegram rejections and one unconfirmed delivery using the same amounts', async t => {
  const { DailyDelivery } = await import('../workers/zono-meta-balance/index.mjs');
  const fake = suggestionMeta([[{ date_start: '2026-12-16', spend: '500000' }], [], []]);
  let outcome = 'incomplete', posts = 0;
  const notices = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (outcome === 'incomplete') return Response.json({ error: {} }, { status: 503 });
    if (!String(url).includes('api.telegram.org')) return fake(url);
    posts++;
    notices.push(JSON.parse(options.body).text);
    assert.equal(JSON.parse(options.body).chat_id, '-5047377786');
    if (outcome === 'timeout') throw Error('timeout');
    if (outcome === 'rejected') return Response.json({ ok: false, error_code: 429 }, { status: 429 });
    return Response.json({ ok: true, result: { message_id: 99 } });
  });
  const storage = new Map();
  storage.transaction = fn => fn(storage);
  storage.put = storage.set.bind(storage);
  const obj = new DailyDelivery({ storage }, { META_ZONO_ACCESS_TOKEN: 'fake', LOGISTICS_TELEGRAM_BOT_TOKEN: 'fake' });
  const run = minute => obj.fetch(new Request('https://daily-delivery.internal/sugerir?at=' + (Date.parse('2026-12-17T12:00:00Z') + minute * 60000)));
  assert.equal((await (await run(0)).json()).pending, true);
  assert.equal(posts, 0);
  outcome = 'rejected';
  await assert.rejects(run(5), /429/);
  outcome = 'ok';
  await run(10);
  await run(15);
  assert.equal(posts, 2);
  assert.equal(storage.get('delivery').messageId, 99);
  storage.clear();
  outcome = 'timeout';
  await assert.rejects(run(20), /no confirmó/);
  await run(20);
  assert.equal(posts, 3);
  outcome = 'ok';
  await run(25);
  await run(30);
  assert.equal(posts, 4);
  assert.match(notices[3], /Reenvío.*no la repitan/);
  assert.ok(notices[3].endsWith(notices[2]));
  assert.equal(storage.get('delivery').state, 'sent');
  storage.clear();
  outcome = 'timeout';
  await assert.rejects(run(35), /no confirmó/);
  await assert.rejects(run(40), /no confirmó/);
  await run(45);
  assert.equal(posts, 6);
});
