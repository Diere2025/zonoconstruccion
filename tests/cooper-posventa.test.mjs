import assert from 'node:assert/strict';
import test from 'node:test';
import worker, {
  deliveryWindow,
  formatReport,
  messageFor,
  mobile,
  pauseMilliseconds,
  run,
} from '../workers/cooper-posventa/index.mjs';

test('the three variants keep WhatsApp formatting, installation and warranty instructions', () => {
  const variants = ['00000000', '00000001', '00000002'].map(messageFor);
  assert.equal(new Set(variants).size, 3);
  for (const body of variants) {
    assert.equal((body.match(/\*[^*\n]+\*/g) ?? []).length, 3);
    assert.ok(!body.includes('**'));
    assert.match(body, /profesional matriculado/);
    assert.match(body, /la garantía cubre desperfectos de fábrica, pero no daños derivados de una instalación incorrecta/);
  }
  assert.equal(pauseMilliseconds(0), 15000);
  assert.equal(pauseMilliseconds(0.999999), 60000);
});

test('mobile extracts valid Argentine mobile from single or comma-separated phones', () => {
  assert.equal(mobile('1151484201, 1121581427'), '5491151484201');
  assert.equal(mobile('Sin teléfono / 5491133279725'), '5491133279725');
  assert.equal(mobile('Sin teléfono'), null);
});

test('deliveryWindow covers Mon-Sat with 6-day lookback and respects 29/12/2026 floor', () => {
  // Sunday -> null
  assert.equal(deliveryWindow(Date.parse('2027-01-03T11:30:00Z')), null);
  // Wednesday 30/12 -> floor prevents going before 29/12
  assert.deepEqual(deliveryWindow(Date.parse('2026-12-30T11:30:00Z')), {
    from: '2026-12-29',
    to: '2026-12-29',
  });
  // Saturday 02/01 -> includes 29/12 through 01/01
  assert.deepEqual(deliveryWindow(Date.parse('2027-01-02T11:30:00Z')), {
    from: '2026-12-29',
    to: '2027-01-01',
  });
  // Tuesday 05/01 -> full 6-day lookback (30/12 to 04/01)
  assert.deepEqual(deliveryWindow(Date.parse('2027-01-05T11:30:00Z')), {
    from: '2026-12-30',
    to: '2027-01-04',
  });
});

test('the workflow spaces sends, prioritizes Whaticket link over ERP phone, and reports to Informe de Ventas', async t => {
  const day = '2026-12-15';
  const dateRange = { from: '2026-12-14', to: day };
  const orders = [0, 1, 2].map(number => {
    const id = 'aaaaaaaa-aaaa-aaaa-aaaa-00000000000' + number;
    return {
      id,
      code: 'JS2800' + number,
      customer: 'Seba Carrizo',
      phone: '1133279725, 1199998888', // intentionally different & multi-phone
      seller: 'Jazmín',
      link: 'https://app.whaticket.com/tickets/' + id,
      day,
    };
  });
  const sent = new Map([[orders[1].id, messageFor(orders[1].id)]]);
  const events = [];
  const telegramReports = [];
  t.mock.method(globalThis, 'setTimeout', callback => { queueMicrotask(callback); });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const parsed = new URL(url);
    const pathname = parsed.pathname;
    const body = options.body ? JSON.parse(options.body) : null;
    if (pathname.endsWith('/rpc/cooper_posventa')) {
      if (body.p_action === 'list') return Response.json(orders);
      events.push(body.p_action);
      return Response.json(true);
    }
    if (parsed.hostname === 'api.telegram.org') {
      telegramReports.push(body);
      return Response.json({ ok: true, result: { message_id: 999 } });
    }
    const id = pathname.split('/')[4];
    if (!pathname.endsWith('/messages')) {
      return Response.json({
        id,
        channel: 'WHATSAPP',
        contact: { id: 'c-' + id, name: 'Sebastian Carrizo. Gral Rodriguez', number: '5492612124122' },
      });
    }
    if (body) {
      events.push(id);
      sent.set(id, body.body);
      return Response.json({});
    }
    const text = sent.get(id);
    return Response.json({ messages: text ? [{ id, body: text, ack: 2, fromMe: true, createdAt: day + 'T11:30:00.000Z' }] : [] });
  });
  const env = { SUPABASE_URL: 'https://example.invalid', CONTROL_TOKEN: 'test', TELEGRAM_TOKEN: 'tg-test' };
  const preview = await run(env, dateRange);
  assert.deepEqual(preview.map(result => result.state), ['whaticket', 'already_present', 'whaticket']);
  assert.deepEqual(events, []);
  assert.equal(telegramReports.length, 0);

  const step = {
    do: (_, options, callback) => (callback ?? options)(),
    sleep: async (_, ms) => {
      assert.ok(ms >= 15000 && ms <= 60000);
      events.push('pause');
    },
  };
  const actual = await run(env, dateRange, step);
  assert.deepEqual(actual.map(result => result.state), ['sent', 'already_sent', 'sent']);
  assert.deepEqual(events.filter(event => !['claim', 'finish'].includes(event)),
    [orders[0].id, 'pause', orders[2].id]);
  assert.equal(sent.get(orders[2].id), messageFor(orders[2].id));
  assert.equal(telegramReports.length, 1);
  assert.equal(telegramReports[0].chat_id, '-5320088914');
  assert.match(telegramReports[0].text, /Entregas consultadas: 14\/12 al 15\/12/);
  assert.match(telegramReports[0].text, /Enviados: 2 \(Whaticket: 2 · Telegram: 0\)/);
  assert.match(telegramReports[0].text, /JS28000 \(15\/12\)/);
});

test('deliver falls back to a more recent WHATSAPP ticket when linked ticket reply window is closed', async t => {
  const day = '2026-12-15';
  const oldId = '3ec5c9d8-2106-431a-b363-cf48be55c9a6';
  const newId = '873a6ce6-bd14-412a-9c06-c52d508d4c0e';
  const orders = [{
    id: 'bbbbbbbb-bbbb-bbbb-bbbb-000000000001',
    code: 'JS27993',
    customer: 'Pablo Szczudlick',
    seller: 'Jazmín',
    link: 'https://app.whaticket.com/tickets/' + oldId,
    day,
  }];
  const sentTo = new Map();
  t.mock.method(globalThis, 'setTimeout', callback => { queueMicrotask(callback); });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const parsed = new URL(url);
    const pathname = parsed.pathname;
    const body = options.body ? JSON.parse(options.body) : null;
    if (pathname.endsWith('/rpc/cooper_posventa')) {
      if (body.p_action === 'list') return Response.json(orders);
      return Response.json(true);
    }
    if (parsed.hostname === 'api.telegram.org') {
      return Response.json({ ok: true, result: { message_id: 1001 } });
    }
    if (pathname === '/api/v1/tickets/' + oldId) {
      return Response.json({
        id: oldId,
        channel: 'WHATSAPP',
        updatedAt: '2026-10-06T12:31:00.000Z',
        contact: { id: 'contact-1', name: 'Pablo', number: '5491141690179' },
      });
    }
    if (pathname === '/api/v1/tickets' && parsed.searchParams.get('searchParam') === '5491141690179') {
      return Response.json({
        hasMore: false,
        tickets: [
          { id: newId, channel: 'WHATSAPP', updatedAt: '2026-12-12T19:43:00.000Z', contact: { id: 'contact-1' } },
          { id: oldId, channel: 'WHATSAPP', updatedAt: '2026-10-06T12:31:00.000Z', contact: { id: 'contact-1' } },
        ],
      });
    }
    if (pathname === `/api/v1/tickets/${oldId}/messages`) {
      if (body) return Response.json({ error: 'ERR_REPLY_WINDOW_CLOSED' }, { status: 400 });
      return Response.json({ messages: [] });
    }
    if (pathname === `/api/v1/tickets/${newId}/messages`) {
      if (body) {
        sentTo.set(newId, body.body);
        return Response.json({});
      }
      const msg = sentTo.get(newId);
      return Response.json({
        messages: msg ? [{ id: 'msg-new-1', body: msg, ack: 2, fromMe: true, createdAt: day + 'T11:35:00.000Z' }] : [],
      });
    }
    throw Error('Unexpected fetch: ' + url);
  });
  const env = { SUPABASE_URL: 'https://example.invalid', CONTROL_TOKEN: 'test', TELEGRAM_TOKEN: 'tg-test' };
  const step = { do: (_, options, callback) => (callback ?? options)(), sleep: async () => {} };
  const res = await run(env, { from: day, to: day }, step);
  assert.equal(res.length, 1);
  assert.equal(res[0].state, 'sent');
  assert.equal(res[0].detail, 'msg-new-1');
  assert.equal(sentTo.get(newId), messageFor(orders[0].id));
});

test('the scheduler uses one workflow instance per delivery window', async () => {
  const requested = [];
  const env = {
    COOPER_WORKFLOW: {
      createBatch: async value => {
        requested.push(value.instances[0]);
        return { errors: [{ code: 10405 }] };
      },
    },
  };
  await worker.scheduled({ scheduledTime: Date.parse('2027-01-03T11:30:00Z') }, env);
  await worker.scheduled({ scheduledTime: Date.parse('2026-12-30T11:30:00Z') }, env);
  assert.deepEqual(requested, [{ id: 'cooper-2026-12-29', params: { from: '2026-12-29', to: '2026-12-29' } }]);
});

test('formatReport formats dates in DD/MM and lists review reasons', () => {
  const text = formatReport(
    { from: '2026-12-14', to: '2026-12-15' },
    [
      { code: 'JS27953', day: '2026-12-14', customer: 'Daniel Martinez', channel: 'whaticket', state: 'sent' },
      { code: 'LK02078', day: '2026-12-15', customer: 'Seba Carrizo', channel: 'whaticket', state: 'review', detail: 'Error test' },
    ],
    Date.parse('2026-12-16T11:35:00Z'),
  );
  assert.match(text, /16\/12\/2026 08:35/);
  assert.match(text, /14\/12 al 15\/12/);
  assert.match(text, /JS27953 \(14\/12\) · Daniel Martinez — ✅ Whaticket/);
  assert.match(text, /LK02078 \(15\/12\) · Seba Carrizo — ⚠️ Revisión: Error test/);
});

test('routes Cooper posventa via ZTicket for ZTicket links and legacy Whaticket links on active ZTicket lines, while keeping shadowMode on Whaticket', async t => {
  const day = '2026-12-21';
  const zDirectId = 'cccccccc-cccc-cccc-cccc-000000000001';
  const legacyActiveId = 'cccccccc-cccc-cccc-cccc-000000000002';
  const legacyShadowId = 'cccccccc-cccc-cccc-cccc-000000000003';
  const orders = [
    { id: zDirectId, code: 'JS29001', customer: 'Cliente ZTicket', seller: 'Jazmín', link: 'https://zticket.zono.com.ar/tickets/' + zDirectId, day },
    { id: legacyActiveId, code: 'JS29002', customer: 'Cliente Migrado', seller: 'Jazmín', link: 'https://app.whaticket.com/tickets/' + legacyActiveId, day },
    { id: legacyShadowId, code: 'JS29003', customer: 'Cliente Espejo', seller: 'Ludmila', link: 'https://app.whaticket.com/tickets/' + legacyShadowId, day },
  ];
  const zSent = new Map();
  const wSent = new Map();
  const finishedChannels = new Map();
  let reportText = '';
  t.mock.method(globalThis, 'setTimeout', callback => { queueMicrotask(callback); });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const parsed = new URL(url);
    const body = options.body ? JSON.parse(options.body) : null;
    if (parsed.pathname.endsWith('/rpc/cooper_posventa')) {
      if (body.p_action === 'list') return Response.json(orders);
      if (body.p_action === 'finish') finishedChannels.set(body.p_order, body.p_channel);
      return Response.json(true);
    }
    if (parsed.hostname === 'api.telegram.org') {
      reportText = body.text;
      return Response.json({ ok: true, result: { message_id: 777 } });
    }
    if (parsed.hostname === 'zticket.zono.com.ar') {
      if (parsed.pathname === `/integration/v1/tickets/${zDirectId}` || parsed.pathname === `/integration/v1/tickets/${legacyActiveId}`) {
        const id = parsed.pathname.split('/').at(-1);
        return Response.json({ id, isGroup: false, contact: { id: 'c1', number: '5491112345678' }, whatsapp: { id: 1, name: 'Linea 0399', status: 'CONNECTED', shadowMode: false, mirrorOnly: false, active: true } });
      }
      if (parsed.pathname === `/integration/v1/tickets/${legacyShadowId}`) {
        return Response.json({ id: legacyShadowId, isGroup: false, contact: { id: 'c3', number: '5491188887777' }, whatsapp: { id: 4, name: 'Linea 8386', status: 'CONNECTED', shadowMode: true, mirrorOnly: false, active: false } });
      }
      if (parsed.pathname.endsWith('/messages')) {
        const id = parsed.pathname.split('/')[4];
        if (body) {
          zSent.set(id, body.body);
          return Response.json({ ok: true, id: 'zmsg-' + id, ticketId: id });
        }
        return Response.json({ messages: [], hasMoreBefore: false });
      }
      if (parsed.pathname.startsWith('/integration/v1/messages/zmsg-')) {
        const msgId = parsed.pathname.split('/').at(-1);
        return Response.json({ id: msgId, ack: 2, fromMe: true });
      }
    }
    if (parsed.hostname === 'api.whaticket.com') {
      if (parsed.pathname === `/api/v1/tickets/${legacyShadowId}`) {
        return Response.json({ id: legacyShadowId, channel: 'WHATSAPP', contact: { id: 'c3', number: '5491188887777' } });
      }
      if (parsed.pathname === `/api/v1/tickets/${legacyShadowId}/messages`) {
        if (body) {
          wSent.set(legacyShadowId, body.body);
          return Response.json({});
        }
        const text = wSent.get(legacyShadowId);
        return Response.json({ messages: text ? [{ id: 'wmsg-3', body: text, ack: 2, fromMe: true, createdAt: day + 'T12:00:00.000Z' }] : [] });
      }
    }
    throw Error('Unexpected fetch: ' + url);
  });
  const env = {
    SUPABASE_URL: 'https://example.invalid',
    CONTROL_TOKEN: 'test',
    TELEGRAM_TOKEN: 'tg-test',
    WHATICKET_TOKEN: 'w-tok',
    ZTICKET_BASE_URL: 'https://zticket.zono.com.ar',
    ZTICKET_INTEGRATION_TOKEN: 'z-tok',
  };
  const step = { do: (_, options, callback) => (callback ?? options)(), sleep: async () => {} };
  const results = await run(env, { from: day, to: day }, step);
  assert.deepEqual(results.map(r => [r.code, r.channel, r.state]), [
    ['JS29001', 'zticket', 'sent'],
    ['JS29002', 'zticket', 'sent'],
    ['JS29003', 'whaticket', 'sent'],
  ]);
  assert.equal(zSent.size, 2);
  assert.equal(wSent.size, 1);
  assert.equal(finishedChannels.get(zDirectId), 'zticket');
  assert.equal(finishedChannels.get(legacyActiveId), 'zticket');
  assert.equal(finishedChannels.get(legacyShadowId), 'whaticket');
  assert.match(reportText, /Enviados: 3 \(Whaticket: 1 · ZTicket: 2 · Telegram: 0\)/);
  assert.match(reportText, /JS29001 \(21\/12\) · Cliente ZTicket — ✅ ZTicket/);
  assert.match(reportText, /JS29002 \(21\/12\) · Cliente Migrado — ✅ ZTicket/);
  assert.match(reportText, /JS29003 \(21\/12\) · Cliente Espejo — ✅ Whaticket/);
});
