import { buildRechargeSuggestion, buildZonoTelegramReport } from '../../src/lib/metaZonoBalance.mjs';

const chatId = '-5169896257';
const rechargeChatId = '-5047377786';
const timezone = 'America/Argentina/Buenos_Aires';

async function requestJson(url, service, options = {}) {
  try {
    const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) });
    const body = await response.json();
    if (response.ok && !body.error && body.ok !== false) return body;
    throw new Error(String(response.status));
  } catch {
    // URLs and upstream error text can contain credentials.
    throw new Error(`No se pudo completar la operación en ${service}.`);
  }
}

export async function getNotice(env, now = new Date()) {
  if (!env.META_ZONO_ACCESS_TOKEN || !env.LOGISTICS_TELEGRAM_BOT_TOKEN) {
    throw new Error('Faltan secretos del Worker.');
  }
  return buildZonoTelegramReport({
    token: env.META_ZONO_ACCESS_TOKEN,
    now,
    includeTimestamp: true,
  });
}

export class DailyDelivery {
  constructor(ctx, env) { this.storage = ctx.storage; this.env = env; }

  async fetch(request) {
    if (await this.storage.get('delivery')) return Response.json({ skipped: true });
    const url = new URL(request.url);
    const suggestion = url.pathname === '/sugerir';
    const now = suggestion ? new Date(Number(url.searchParams.get('at'))) : new Date();
    const notice = suggestion
      ? { text: await buildRechargeSuggestion(this.env.META_ZONO_ACCESS_TOKEN, fetch, now), parseMode: 'HTML', urgent: false }
      : await getNotice(this.env, now);
    const claimed = await this.storage.transaction(async tx => {
      if (await tx.get('delivery')) return false;
      await tx.put('delivery', { state: 'attempted' });
      return true;
    });
    if (!claimed) return Response.json({ skipped: true });
    const result = await requestJson(`https://api.telegram.org/bot${this.env.LOGISTICS_TELEGRAM_BOT_TOKEN}/sendMessage`, 'Telegram', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: suggestion ? rechargeChatId : chatId,
        text: notice.text,
        parse_mode: notice.parseMode,
        disable_notification: false,
      }),
    });
    if (!result.ok || !Number.isInteger(result.result?.message_id)) throw new Error('Telegram no confirmó el envío.');
    await this.storage.put('delivery', { state: 'sent', messageId: result.result.message_id });
    return Response.json({ sent: true, urgent: notice.urgent });
  }
}

const worker = {
  async scheduled(controller, env) {
    const scheduled = new Date(controller.scheduledTime);
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(scheduled);
    const part = type => parts.find(p => p.type === type).value;
    const suggestion = part('hour') === '09';
    if ((!suggestion && part('hour') !== '10') || part('minute') !== '00') throw new Error('Horario de aviso inválido.');
    const day = `${part('year')}-${part('month')}-${part('day')}`;
    if (suggestion && new Date(day).getUTCDay() === 0) return;
    const key = suggestion ? 'sugerir:' + day : day;
    const delivery = env.DAILY_DELIVERY.get(env.DAILY_DELIVERY.idFromName(key));
    const response = await delivery.fetch('https://daily-delivery.internal/' + (suggestion ? 'sugerir?at=' + scheduled.getTime() : ''));
    if (!response.ok) throw new Error('Falló el aviso de saldo diario.');
    console.log('Aviso de saldo:', await response.json());
  },
};

export default worker;
