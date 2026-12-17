import { buildRechargeSuggestion, buildZonoTelegramReport, suggestionUnavailable } from '../../src/lib/metaZonoBalance.mjs';

const chatId = '-5169896257';
const rechargeChatId = '-5047377786';
const timezone = 'America/Argentina/Buenos_Aires';

async function checkDestination(env) {
  const api = 'https://api.telegram.org/bot' + env.LOGISTICS_TELEGRAM_BOT_TOKEN.trim();
  const read = async method => {
    try {
      const res = await fetch(api + '/' + method, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
      return await res.json();
    } catch {
      return { ok: false, error_code: 'network' };
    }
  };
  const [me, chat] = await Promise.all([read('getMe'), read('getChat?chat_id=' + rechargeChatId)]);
  const ready = me.result?.id === 8729986754 && String(chat.result?.id) === rechargeChatId && chat.result?.title === 'Cargas Publi';
  const text = await buildRechargeSuggestion(env.META_ZONO_ACCESS_TOKEN, fetch, new Date());
  console.log('Verificación de Telegram', { ready, botError: me.error_code, groupError: chat.error_code, suggestion: text.includes('<pre>'), credited: text.includes('Corroborar') });
  return ready;
}

async function sendTelegram(token, payload) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token.trim()}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      // Workers supports manual/follow only. Never forward the bot request on a redirect.
      body: JSON.stringify(payload), redirect: 'manual', signal: AbortSignal.timeout(15000),
    });
    if (response.status >= 300 && response.status < 400) return { rejected: response.status };
    const body = await response.json();
    if (body.ok === false && Number.isInteger(body.error_code)) return { rejected: body.error_code };
    if (response.ok && body.ok && Number.isInteger(body.result?.message_id)) return { messageId: body.result.message_id };
  } catch {
    // Telegram may already have accepted the post. Never log a URL containing the token.
  }
  throw new Error('Telegram no confirmó el envío.');
}

// A lost response can mean the message arrived. Only recover a suggestion once,
// using the exact same amounts and a warning, never a second independent order.
function canSend(previous, suggestion, timestamp) {
  if (!previous || previous.state === 'rejected') return true;
  return suggestion && previous.state === 'attempted' && !previous.recovery
    && Boolean(previous.text) && timestamp - previous.at >= 240000;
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
    const url = new URL(request.url);
    const suggestion = url.pathname === '/sugerir';
    const now = suggestion ? new Date(Number(url.searchParams.get('at'))) : new Date();
    const previous = await this.storage.get('delivery');
    if (!canSend(previous, suggestion, now.getTime())) {
      return Response.json({ skipped: true, state: previous.state });
    }
    console.log('Inicio de aviso', { suggestion, previous: previous?.state || 'none' });
    const recovery = previous?.state === 'attempted' || previous?.recovery === true;
    const notice = suggestion
      ? { text: previous?.text || await buildRechargeSuggestion(this.env.META_ZONO_ACCESS_TOKEN, fetch, now), parseMode: 'HTML', urgent: false }
      : await getNotice(this.env, now);
    if (suggestion && notice.text === suggestionUnavailable && now.getUTCMinutes() < 55) {
      console.warn('Datos de Meta incompletos. Se reintentará la consulta.');
      return Response.json({ pending: true });
    }
    const claimed = await this.storage.transaction(async tx => {
      const current = await tx.get('delivery');
      if (!canSend(current, suggestion, now.getTime()) || current?.state !== previous?.state) return false;
      await tx.put('delivery', suggestion
        ? { state: 'attempted', at: now.getTime(), recovery, text: notice.text }
        : { state: 'attempted' });
      return true;
    });
    if (!claimed) return Response.json({ skipped: true });
    const result = await sendTelegram(this.env.LOGISTICS_TELEGRAM_BOT_TOKEN, {
      chat_id: suggestion ? rechargeChatId : chatId,
      text: recovery
        ? '<b>Reenvío de la sugerencia de hoy. Si ya gestionaron la carga, no la repitan.</b>\n\n' + notice.text
        : notice.text,
      parse_mode: notice.parseMode,
      disable_notification: false,
    });
    if (result.rejected) {
      await this.storage.put('delivery', { state: 'rejected', code: result.rejected, recovery, text: notice.text });
      throw new Error('Telegram rechazó el aviso con código ' + result.rejected);
    }
    await this.storage.put('delivery', { state: 'sent', messageId: result.messageId });
    return Response.json({ sent: true, urgent: notice.urgent });
  }
}

const worker = {
  async scheduled(controller, env) {
    if (controller.cron === '*/5 13-14 * * *') {
      await checkDestination(env);
      return;
    }
    const scheduled = new Date(controller.scheduledTime);
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(scheduled);
    const part = type => parts.find(p => p.type === type).value;
    const suggestion = part('hour') === '09';
    if (suggestion ? Number(part('minute')) % 5 !== 0 : part('hour') !== '10' || part('minute') !== '00') {
      throw new Error('Horario de aviso inválido.');
    }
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
