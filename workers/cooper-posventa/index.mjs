const greetings = [
  '¡Hola! 👋 *Gracias por tu compra y por confiar en nosotros.* Nos informaron que ya recibiste tu termotanque Cooper.',
  '¡Hola! 👋 Ya nos confirmaron la entrega de tu termotanque Cooper. *Gracias por elegirnos y confiar en nosotros.*',
  '¡Hola! 👋 *Muchas gracias por comprar en Zono Construcción.* Nos avisaron que ya tenés tu termotanque Cooper.',
];

const installation = [
  'Te recordamos *revisar el manual y las indicaciones que acompañan al producto antes de instalarlo y ponerlo en funcionamiento.* Allí encontrarás las especificaciones de instalación, uso y garantía.',
  'Antes de la instalación y el primer uso, *consultá el manual y las indicaciones incluidas con el producto.* Ahí figuran las especificaciones de instalación, uso y garantía.',
  'Por favor, *leé el manual y las indicaciones del producto antes de instalar el termotanque y ponerlo en marcha.* Allí vas a encontrar las especificaciones de instalación, uso y garantía.',
];

const coverage = 'la garantía cubre desperfectos de fábrica, pero no daños derivados de una instalación incorrecta.';

export function messageFor(orderId) {
  const variant = parseInt(orderId.slice(-8), 16) % greetings.length;
  return [
    greetings[variant],
    installation[variant] + ' La instalación debe estar a cargo de un profesional matriculado.',
    'Como aclaración sobre la cobertura, *' + coverage + '*',
    'Muchas gracias. Zono Construcción.',
  ].join('\n\n');
}

export function pauseMilliseconds(random = Math.random()) {
  return (15 + Math.floor(random * 46)) * 1000;
}

const salesGroup = '-5137403838';
const reportGroup = '-5320088914';
const minDeliveryDay = '2026-12-14';
const zone = 'America/Argentina/Buenos_Aires';
const localDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
});
const localStamp = new Intl.DateTimeFormat('en-GB', {
  timeZone: zone, day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function deliveryWindow(time) {
  const day = new Date(localDay.format(time) + 'T00:00:00Z');
  const weekday = day.getUTCDay();
  if (weekday === 0) return null;
  const shift = n => new Date(day.getTime() - n * 86400000).toISOString().slice(0, 10);
  const to = shift(1);
  const rawFrom = shift(6);
  const from = rawFrom < minDeliveryDay && to >= minDeliveryDay ? minDeliveryDay : rawFrom;
  return { from, to };
}

function formatDay(iso, withYear = false) {
  const [y, m, d] = String(iso).split('-');
  return withYear ? `${d}/${m}/${y}` : `${d}/${m}`;
}

export function formatReport(window, results, now = Date.now()) {
  const sentWhaticket = results.filter(r => r.state === 'sent' && r.channel === 'whaticket').length;
  const sentZticket = results.filter(r => r.state === 'sent' && r.channel === 'zticket').length;
  const sentTelegram = results.filter(r => r.state === 'sent' && r.channel === 'telegram').length;
  const alreadySent = results.filter(r => r.state === 'already_sent').length;
  const review = results.filter(r => r.state === 'review' || r.state === 'sending').length;
  const totalSent = sentWhaticket + sentZticket + sentTelegram;
  const stamp = localStamp.format(new Date(now)).replace(',', '');
  const rangeLabel = window.from === window.to
    ? formatDay(window.from, true)
    : `${formatDay(window.from)} al ${formatDay(window.to)}`;

  const breakdown = sentZticket > 0
    ? `Whaticket: ${sentWhaticket} · ZTicket: ${sentZticket} · Telegram: ${sentTelegram}`
    : `Whaticket: ${sentWhaticket} · Telegram: ${sentTelegram}`;

  const lines = [
    `📦 Posventa termotanques Cooper · ${stamp}`,
    `Entregas consultadas: ${rangeLabel}`,
    `✅ Enviados: ${totalSent} (${breakdown})`,
  ];
  if (alreadySent > 0) lines.push(`ℹ️ Ya enviados en chat: ${alreadySent}`);
  lines.push(`⚠️ En revisión: ${review}`);
  lines.push('');

  for (const r of results) {
    const dayLabel = r.day ? ` (${formatDay(r.day)})` : '';
    const customer = r.customer ? ` · ${r.customer.trim()}` : '';
    if (r.state === 'sent') {
      const via = r.channel === 'telegram' ? 'Telegram (wa.me)' : r.channel === 'zticket' ? 'ZTicket' : 'Whaticket';
      lines.push(`• ${r.code}${dayLabel}${customer} — ✅ ${via}`);
    } else if (r.state === 'already_sent') {
      lines.push(`• ${r.code}${dayLabel}${customer} — ℹ️ Ya enviado en chat`);
    } else {
      lines.push(`• ${r.code}${dayLabel}${customer} — ⚠️ Revisión: ${r.detail || 'sin detalle'}`);
    }
  }
  return lines.join('\n');
}

async function request(url, token, data, extra = {}) {
  const response = await fetch(url, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { ...(token && { Authorization: 'Bearer ' + token }), 'Content-Type': 'application/json', ...extra },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(35000),
  });
  const result = await response.json();
  return { ok: response.ok, status: response.status, result };
}

async function rpc(env, action, args = {}) {
  const response = await request(env.SUPABASE_URL + '/rest/v1/rpc/cooper_posventa', null,
    { p_token: env.CONTROL_TOKEN, p_action: action, ...args }, { apikey: env.SUPABASE_ANON_KEY });
  if (!response.ok) throw Error('ERP HTTP ' + response.status);
  return response.result;
}

function zticketBase(env) {
  return String(env.ZTICKET_BASE_URL || 'https://zticket.zono.com.ar').replace(/\/+$/, '');
}

async function whaticket(env, path, data) {
  return request('https://api.whaticket.com/api/v1' + path, env.WHATICKET_TOKEN, data);
}

async function zticket(env, path, data) {
  return request(zticketBase(env) + '/integration/v1' + path, env.ZTICKET_INTEGRATION_TOKEN, data);
}

async function telegram(env, method, data) {
  try {
    return (await request('https://api.telegram.org/bot' + env.TELEGRAM_TOKEN + '/' + method, null, data)).result;
  } catch {
    throw Error('Telegram no confirmó la operación');
  }
}

export function mobile(value) {
  for (const part of String(value ?? '').split(/[,;/|\n]+/)) {
    const number = part.trim().replace(/[\s()+-]/g, '');
    if (/^549\d{10}$/.test(number)) return number;
    if (/^\d{10}$/.test(number)) return '549' + number;
  }
  return null;
}

const matchesMessage = m => m.fromMe && !m.isNote && !m.isDeleted &&
  m.body?.replaceAll('*', '').includes(coverage);

async function findMessageWith(api, env, path, since, providerLabel) {
  let query = '';
  for (;;) {
    const page = await api(env, path + '/messages' + query);
    if (!page.ok) throw Error(`${providerLabel} no confirmó el historial`);
    const messages = page.result.messages || [];
    const match = messages.find(m => m.createdAt >= since && matchesMessage(m));
    if (match) return match;
    const first = messages[0];
    if (!first || !page.result.hasMoreBefore || first.createdAt < since) return null;
    query = '?' + new URLSearchParams({ cursor: first.createdAt, cursorId: first.id });
  }
}

async function findMessage(env, path, since) {
  return findMessageWith(whaticket, env, path, since, 'Whaticket');
}

async function findMessageZticket(env, path, since) {
  return findMessageWith(zticket, env, path, since, 'ZTicket');
}

const UUID_PATH_RE = /^\/tickets\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/?$/i;
const ZTICKET_PATH_RE = /^\/tickets\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|\d+)\/?$/i;

function parseChatLink(raw, env) {
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    throw Error('Link de Whaticket/ZTicket inválido');
  }
  const zOrigin = (() => {
    try { return new URL(zticketBase(env)).origin; } catch { return 'https://zticket.zono.com.ar'; }
  })();
  if (url.origin === zOrigin) {
    const m = url.pathname.match(ZTICKET_PATH_RE);
    if (!m) throw Error('Link de ZTicket inválido');
    return { originType: 'zticket', id: m[1], isUuid: UUID_PATH_RE.test(url.pathname) };
  }
  if (url.origin === 'https://app.whaticket.com') {
    const m = url.pathname.match(UUID_PATH_RE);
    if (!m) throw Error('Link de Whaticket inválido');
    return { originType: 'whaticket', id: m[1], isUuid: true };
  }
  throw Error('Link de Whaticket/ZTicket inválido');
}

async function prepareZticketTicket(env, ticket, since) {
  if (ticket.isGroup || !ticket.contact?.number) {
    throw Error('Chat de ZTicket inválido');
  }
  const path = '/tickets/' + ticket.id;
  const existing = await findMessageZticket(env, path, since);
  return { type: 'zticket', path, ticket, since, existing };
}

async function prepare(env, order) {
  if (order.link?.trim()) {
    const parsed = parseChatLink(order.link, env);
    const since = order.day + 'T03:00:00.000Z';

    if (parsed.originType === 'zticket') {
      if (!env.ZTICKET_INTEGRATION_TOKEN) throw Error('Falta configurar ZTICKET_INTEGRATION_TOKEN');
      const zRes = await zticket(env, '/tickets/' + parsed.id);
      if (!zRes.ok) throw Error('ZTicket no confirmó el chat');
      const zTicket = zRes.result;
      if (zTicket.whatsapp?.active) {
        return prepareZticketTicket(env, zTicket, since);
      }
      if (!parsed.isUuid || !env.WHATICKET_TOKEN) {
        throw Error('Línea en modo espejo en ZTicket');
      }
      // Line is still operated in commercial Whaticket; fall through using its preserved UUID.
    } else if (env.ZTICKET_INTEGRATION_TOKEN) {
      // Even when the ERP order stores an old app.whaticket.com link, route to ZTicket
      // automatically if that ticket's line is already live (non-shadowMode) in ZTicket.
      const zRes = await zticket(env, '/tickets/' + parsed.id).catch(() => null);
      if (zRes?.ok && zRes.result?.whatsapp?.active && !zRes.result.isGroup && zRes.result.contact?.number) {
        return prepareZticketTicket(env, zRes.result, since);
      }
    }

    const path = '/tickets/' + parsed.id;
    const response = await whaticket(env, path);
    if (!response.ok) throw Error('Whaticket no confirmó el chat');
    const ticket = response.result;
    if (ticket.isGroup || !ticket.contact?.number) {
      throw Error('Chat de Whaticket inválido');
    }
    const existing = await findMessage(env, path, since);
    return { type: 'whaticket', path, ticket, since, existing };
  }
  const phone = mobile(order.phone);
  if (!phone) throw Error('Sin link de Whaticket ni teléfono válido');
  return { type: 'telegram', phone };
}

async function deliver(env, order, target) {
  const message = messageFor(order.id);
  if (target.type === 'telegram') {
    const seller = order.seller?.trim() || 'Vendedor';
    const text = [
      'Posventa termotanque Cooper · entrega ' + formatDay(order.day, true),
      'Pedido ' + order.code + ' · ' + order.customer,
      seller + ', enviá este mensaje al cliente:',
      'https://wa.me/' + target.phone + '?text=' + encodeURIComponent(message),
    ].join('\n');
    const result = await telegram(env, 'sendMessage', { chat_id: salesGroup, text, link_preview_options: { is_disabled: true } });
    if (!result.ok || !result.result?.message_id) throw Error('Telegram no confirmó el aviso');
    return ['sent', String(result.result.message_id)];
  }

  if (target.type === 'zticket') {
    const { path, ticket, since, existing } = target;
    if (existing) return [existing.ack >= 1 ? 'already_sent' : 'review', existing.id];
    if (ticket.whatsapp?.status !== 'CONNECTED') {
      throw Error('Línea desconectada en ZTicket');
    }
    const response = await zticket(env, path + '/messages', {
      body: message,
      clientRequestId: 'cooper-' + order.id,
    });
    if (!response.ok) {
      throw Error('ZTicket rechazó el envío (HTTP ' + response.status + ')');
    }
    const sentId = response.result?.id;
    for (const delay of [1000, 4000, 10000, 20000, 30000]) {
      await new Promise(resolve => setTimeout(resolve, delay));
      if (sentId) {
        const check = await zticket(env, '/messages/' + encodeURIComponent(sentId)).catch(() => null);
        if (check?.ok && check.result?.ack >= 1) return ['sent', check.result.id];
      }
      const found = await findMessageZticket(env, path, since);
      if (found?.ack >= 1) return ['sent', found.id];
    }
    throw Error('ZTicket recibió la solicitud. Revisar el chat antes de reenviar');
  }

  const { path, ticket, since, existing } = target;
  if (existing) return [existing.ack >= 1 ? 'already_sent' : 'review', existing.id];
  let verifyPath = path;
  const response = await whaticket(env, path + '/messages', { body: message });
  if (!response.ok) {
    if (response.result?.error !== 'ERR_REPLY_WINDOW_CLOSED' || ticket.channel !== 'WHATSAPP') {
      throw Error('Whaticket rechazó la respuesta (HTTP ' + response.status + ')');
    }
    const chats = await whaticket(env, '/tickets?searchParam=' + encodeURIComponent(ticket.contact.number));
    const contactTickets = chats.ok && Array.isArray(chats.result?.tickets)
      ? chats.result.tickets.filter(t => t.contact?.id === ticket.contact.id && t.channel === 'WHATSAPP')
      : [];
    const newer = contactTickets
      .filter(t => t.id !== ticket.id && (t.updatedAt ?? '') > (ticket.updatedAt ?? ''))
      .sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))[0];

    let sentViaNewer = false;
    if (newer) {
      const newerPath = '/tickets/' + newer.id;
      const existingNewer = await findMessage(env, newerPath, since);
      if (existingNewer) return [existingNewer.ack >= 1 ? 'already_sent' : 'review', existingNewer.id];
      const retry = await whaticket(env, newerPath + '/messages', { body: message });
      if (retry.ok) {
        verifyPath = newerPath;
        sentViaNewer = true;
      }
    }

    if (!sentViaNewer) {
      const connections = await whaticket(env, '/whatsapps');
      const suffix = String(ticket.connectionExternalId ?? '').match(/\d{4}$/)?.[0];
      const original = connections.ok && suffix && connections.result.filter(c =>
        c.channel === 'WHATSAPP' && c.status === 'CONNECTED' && c.name.trim().endsWith(suffix));
      if (!original || original.length !== 1) throw Error('Línea original sin confirmar');
      const sameLine = chats.ok && !chats.result.hasMore && contactTickets.filter(t =>
        t.connectionExternalId === ticket.connectionExternalId);
      if (!sameLine || sameLine.length !== 1 || sameLine[0].id !== ticket.id) throw Error('Conversación original ambigua');
      const ticketData = {
        status: ticket.status,
        ...(ticket.userId ? { userId: ticket.userId } : {}),
        ...(ticket.queueId ? { queueId: ticket.queueId } : {}),
        force: false,
      };
      const queued = await whaticket(env, '/messages', {
        connectionId: original[0].id, campaignName: 'Posventa Cooper ' + order.code,
        messages: [{ number: ticket.contact.number, body: message, ticketData }],
      });
      if (!queued.ok) throw Error('Whaticket rechazó el envío desde la línea original');
    }
  }
  for (const delay of [1000, 4000, 10000, 20000, 30000]) {
    await new Promise(resolve => setTimeout(resolve, delay));
    const found = await findMessage(env, verifyPath, since);
    if (found?.ack >= 1) return ['sent', found.id];
  }
  throw Error('Whaticket recibió la solicitud. Revisar el chat antes de reenviar');
}

export async function run(env, window, step) {
  if (!window) return [];
  const read = (name, action) => step ? step.do(name, action) : action();
  const orders = await read('Pedidos entregados', () => rpc(env, 'list', { p_from: window.from, p_to: window.to }));
  const groupVerified = await read('Verificar grupo de ventas', async () => {
    if (!orders.some(order => !order.link?.trim() && !order.state)) return false;
    const chat = await telegram(env, 'getChat', { chat_id: salesGroup }).catch(() => null);
    return Boolean(chat?.ok && chat.result.title === 'Optimización de Ventas');
  });
  const results = [];
  const fresh = [];
  for (const [index, order] of orders.entries()) {
    if (order.state) {
      results.push({ code: order.code, day: order.day, customer: order.customer, state: order.state, skipped: true });
      continue;
    }
    const processOrder = async () => {
      const args = { p_order: order.id, p_from: order.day };
      if (step && !await rpc(env, 'claim', args)) return null;
      let state, detail, channel = order.link?.trim() ? 'whaticket' : 'telegram', attempted = false;
      try {
        const target = await prepare(env, order);
        channel = target.type;
        if (target.type === 'telegram' && !groupVerified) throw Error('Grupo de Telegram sin confirmar');
        if (step) {
          attempted = (target.type === 'whaticket' || target.type === 'zticket') && !target.existing;
          [state, detail] = await deliver(env, order, target);
        } else {
          [state, detail] = [target.existing ? 'already_present' : target.type, null];
        }
      } catch (error) {
        [state, detail] = ['review', error.message];
      }
      if (step) await rpc(env, 'finish', { ...args, p_state: state, p_detail: detail, p_channel: channel });
      return {
        code: order.code, day: order.day, customer: order.customer,
        channel, state, detail, pause: attempted ? pauseMilliseconds() : 0,
      };
    };
    const outcome = step
      ? await step.do('Procesar ' + order.id, { retries: { limit: 0, delay: '1 second' }, timeout: '5 minutes' }, processOrder)
      : await processOrder();
    if (!outcome) continue;
    const { pause, ...result } = outcome;
    results.push(result);
    fresh.push(result);
    if (pause && orders.slice(index + 1).some(next => next.link?.trim() && !next.state)) {
      await step.sleep('Pausa después de ' + order.id, pause);
    }
  }
  if (step && fresh.length > 0 && env.TELEGRAM_TOKEN) {
    await step.do('Informar resultado en Telegram', async () => {
      const text = formatReport(window, fresh);
      const res = await telegram(env, 'sendMessage', {
        chat_id: reportGroup, text, link_preview_options: { is_disabled: true },
      });
      if (!res?.ok || !res.result?.message_id) throw Error('Telegram no confirmó el informe de ventas');
      return { messageId: res.result.message_id };
    });
  }
  return results;
}

export default {
  async scheduled(event, env) {
    const window = deliveryWindow(event.scheduledTime);
    if (!window) return;
    const { errors } = await env.COOPER_WORKFLOW.createBatch({
      instances: [{ id: 'cooper-' + window.to, params: window }],
    });
    if (errors.some(error => error.code !== 10405)) throw Error('No se pudo iniciar la posventa Cooper');
  },
  async fetch(request, env) {
    if (!env.CONTROL_TOKEN || request.headers.get('Authorization') !== 'Bearer ' + env.CONTROL_TOKEN) {
      return new Response(null, { status: 404 });
    }
    const url = new URL(request.url);
    try {
      if (url.pathname === '/status') return Response.json(await rpc(env, 'status'));
      if (url.pathname === '/preview') {
        const day = url.searchParams.get('day');
        const from = url.searchParams.get('from');
        const to = url.searchParams.get('to');
        const window = from && to ? { from, to } : day ? { from: day, to: day } : deliveryWindow(Date.now());
        return Response.json({ window, results: await run(env, window) });
      }
      if (url.pathname === '/run' && request.method === 'POST') {
        const body = await request.json();
        const isoDate = /^\d{4}-\d{2}-\d{2}$/;
        if (!isoDate.test(body?.from ?? '') || !isoDate.test(body?.to ?? '') || body.from > body.to) {
          return Response.json({ error: 'Rango inválido' }, { status: 400 });
        }
        const id = body.id ? String(body.id) : 'cooper-manual-' + Date.now();
        const instance = await env.COOPER_WORKFLOW.create({ id, params: { from: body.from, to: body.to } });
        return Response.json({ started: true, id: instance.id, window: { from: body.from, to: body.to } });
      }
    } catch (error) {
      return Response.json({ error: error.message }, { status: 500 });
    }
    return new Response(null, { status: 404 });
  },
};
