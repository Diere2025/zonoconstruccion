import { buildRechargeSuggestion, suggestionUnavailable, zonoAccounts } from '../../src/lib/metaZonoBalance.mjs';
import { armHoliday, runHoliday } from './holiday.mjs';

const rechargeChatId = '-5047377786';
const timezone = 'America/Argentina/Buenos_Aires';
const defaultClaimsDigestUrl = 'https://erp.zono.com.ar/api/admin/claims/daily-digest';
const defaultSupplierCmvDigestUrl = 'https://erp.zono.com.ar/api/admin/supplier-accounts/cmv-daily-digest';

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
function canSend(previous, timestamp) {
  if (!previous || previous.state === 'rejected') return true;
  return previous.state === 'attempted' && !previous.recovery
    && Boolean(previous.text) && timestamp - previous.at >= 240000;
}

export class DailyDelivery {
  constructor(ctx, env) { this.storage = ctx.storage; this.env = env; }

  async handleClaimsDigest(now) {
    if (!this.env.CLAIMS_DIGEST_SECRET) {
      return Response.json({ skipped: true, reason: 'secret_not_configured' });
    }
    const previous = await this.storage.get('delivery');
    if (previous?.state === 'sent' || previous?.state === 'skipped') {
      return Response.json({ skipped: true, state: previous.state });
    }
    if (previous?.state === 'attempted' && now.getTime() - previous.at < 240000) {
      return Response.json({ skipped: true, state: 'attempted' });
    }
    const claimed = await this.storage.transaction(async tx => {
      const current = await tx.get('delivery');
      if (current?.state === 'sent' || current?.state === 'skipped') return false;
      if (current?.state === 'attempted' && now.getTime() - current.at < 240000) return false;
      await tx.put('delivery', { state: 'attempted', at: now.getTime() });
      return true;
    });
    if (!claimed) return Response.json({ skipped: true });

    const endpoint = (this.env.CLAIMS_DIGEST_URL || defaultClaimsDigestUrl).trim();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-claims-digest-secret': this.env.CLAIMS_DIGEST_SECRET.trim(),
      },
      body: JSON.stringify({ dryRun: false, forceIncludeEmpty: false }),
      redirect: 'manual',
      signal: AbortSignal.timeout(20000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.ok !== true) {
      await this.storage.put('delivery', { state: 'rejected', code: response.status, at: now.getTime() });
      throw new Error(`Falló el resumen diario de reclamos (HTTP ${response.status}).`);
    }
    if (body.sent) {
      await this.storage.put('delivery', { state: 'sent', messageId: body.messageId, at: now.getTime() });
      return Response.json({ sent: true, messageId: body.messageId, counts: body.counts });
    }
    await this.storage.put('delivery', { state: 'skipped', reason: body.reason || 'nothing_pending', at: now.getTime() });
    return Response.json({ skipped: true, reason: body.reason || 'nothing_pending', counts: body.counts });
  }

  async handleSupplierCmvDigest(now) {
    const secret = (this.env.SUPPLIER_CMV_DIGEST_SECRET || this.env.CLAIMS_DIGEST_SECRET || '').trim();
    if (!secret) {
      return Response.json({ skipped: true, reason: 'secret_not_configured' });
    }
    const previous = await this.storage.get('delivery');
    if (previous?.state === 'sent' || previous?.state === 'skipped') {
      return Response.json({ skipped: true, state: previous.state });
    }
    if (previous?.state === 'attempted' && now.getTime() - previous.at < 240000) {
      return Response.json({ skipped: true, state: 'attempted' });
    }
    const claimed = await this.storage.transaction(async tx => {
      const current = await tx.get('delivery');
      if (current?.state === 'sent' || current?.state === 'skipped') return false;
      if (current?.state === 'attempted' && now.getTime() - current.at < 240000) return false;
      await tx.put('delivery', { state: 'attempted', at: now.getTime() });
      return true;
    });
    if (!claimed) return Response.json({ skipped: true });

    const endpoint = (this.env.SUPPLIER_CMV_DIGEST_URL || defaultSupplierCmvDigestUrl).trim();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-claims-digest-secret': secret,
      },
      body: JSON.stringify({ dryRun: false, forceSend: false }),
      redirect: 'manual',
      signal: AbortSignal.timeout(25000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.ok !== true) {
      await this.storage.put('delivery', { state: 'rejected', code: response.status, at: now.getTime() });
      throw new Error(`Falló el aviso diario de CMV por proveedor (HTTP ${response.status}).`);
    }
    if (body.sent) {
      await this.storage.put('delivery', { state: 'sent', sentCount: body.sentCount, at: now.getTime() });
      return Response.json({ sent: true, sentCount: body.sentCount });
    }
    await this.storage.put('delivery', { state: 'skipped', reason: body.reason || 'nothing_to_send', at: now.getTime() });
    return Response.json({ skipped: true, reason: body.reason || 'nothing_to_send' });
  }

  async alarm() {
    await runHoliday(this.storage, this.env.META_ZONO_ACCESS_TOKEN);
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/arm-holiday') {
      return Response.json(await armHoliday(this.storage, this.env.META_ZONO_ACCESS_TOKEN, url.searchParams.get('account')));
    }
    const now = new Date(Number(url.searchParams.get('at')));
    if (url.pathname === '/claims-digest') {
      return this.handleClaimsDigest(now);
    }
    if (url.pathname === '/supplier-cmv-digest') {
      return this.handleSupplierCmvDigest(now);
    }
    if (url.pathname !== '/sugerir') {
      return Response.json({ error: 'Aviso deshabilitado.' }, { status: 404 });
    }
    if (!this.env.META_ZONO_ACCESS_TOKEN || !this.env.LOGISTICS_TELEGRAM_BOT_TOKEN) {
      throw new Error('Faltan secretos del Worker.');
    }
    const previous = await this.storage.get('delivery');
    if (!canSend(previous, now.getTime())) {
      return Response.json({ skipped: true, state: previous.state });
    }
    console.log('Inicio de aviso', { suggestion: true, previous: previous?.state || 'none' });
    const recovery = previous?.state === 'attempted' || previous?.recovery === true;
    const text = previous?.text || await buildRechargeSuggestion(this.env.META_ZONO_ACCESS_TOKEN, fetch, now);
    if (text === suggestionUnavailable && now.getUTCMinutes() < 55) {
      console.warn('Datos de Meta incompletos. Se reintentará la consulta.');
      return Response.json({ pending: true });
    }
    const claimed = await this.storage.transaction(async tx => {
      const current = await tx.get('delivery');
      if (!canSend(current, now.getTime()) || current?.state !== previous?.state) return false;
      await tx.put('delivery', { state: 'attempted', at: now.getTime(), recovery, text });
      return true;
    });
    if (!claimed) return Response.json({ skipped: true });
    const result = await sendTelegram(this.env.LOGISTICS_TELEGRAM_BOT_TOKEN, {
      chat_id: rechargeChatId,
      text: recovery
        ? '<b>Reenvío de la sugerencia de hoy. Si ya gestionaron la carga, no la repitan.</b>\n\n' + text
        : text,
      parse_mode: 'HTML',
      disable_notification: false,
    });
    if (result.rejected) {
      await this.storage.put('delivery', { state: 'rejected', code: result.rejected, recovery, text });
      throw new Error('Telegram rechazó el aviso con código ' + result.rejected);
    }
    await this.storage.put('delivery', { state: 'sent', messageId: result.messageId });
    return Response.json({ sent: true, urgent: false });
  }
}

const worker = {
  async scheduled(controller, env) {
    const scheduled = new Date(controller.scheduledTime);
    if (controller.cron === '* * 23 12 *') {
      if (scheduled.getUTCFullYear() !== 2026) return;
      await Promise.all(zonoAccounts.map(async ({ id }) => {
        const stub = env.DAILY_DELIVERY.get(env.DAILY_DELIVERY.idFromName('holiday-2026:' + id));
        const result = await stub.fetch('https://daily-delivery.internal/arm-holiday?account=' + id);
        const { account, alarm, manage, campaigns, rules } = await result.json();
        console.log('ZONO holiday check', JSON.stringify({ account, alarm, manage, campaigns, rules }));
      }));
      return;
    }
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(scheduled);
    const part = type => parts.find(p => p.type === type).value;
    const hour = part('hour');
    if ((hour !== '09' && hour !== '10') || Number(part('minute')) % 5 !== 0) {
      throw new Error('Horario de aviso inválido.');
    }
    const day = `${part('year')}-${part('month')}-${part('day')}`;
    if (new Date(day).getUTCDay() === 0) return;

    if (hour === '10') {
      if (!(env.SUPPLIER_CMV_DIGEST_SECRET || env.CLAIMS_DIGEST_SECRET)) return;
      const cmvDelivery = env.DAILY_DELIVERY.get(env.DAILY_DELIVERY.idFromName('supplier-cmv-digest:' + day));
      const response = await cmvDelivery.fetch('https://daily-delivery.internal/supplier-cmv-digest?at=' + scheduled.getTime());
      if (!response.ok) throw new Error('Falló el aviso diario de CMV por proveedor.');
      console.log('Aviso diario CMV proveedor:', await response.json());
      return;
    }

    const tasks = [
      (async () => {
        const delivery = env.DAILY_DELIVERY.get(env.DAILY_DELIVERY.idFromName('sugerir:' + day));
        const response = await delivery.fetch('https://daily-delivery.internal/sugerir?at=' + scheduled.getTime());
        if (!response.ok) throw new Error('Falló el aviso de saldo diario.');
        console.log('Aviso de saldo:', await response.json());
      })(),
    ];

    if (env.CLAIMS_DIGEST_SECRET) {
      tasks.push(
        (async () => {
          const claimsDelivery = env.DAILY_DELIVERY.get(env.DAILY_DELIVERY.idFromName('claims-digest:' + day));
          const response = await claimsDelivery.fetch('https://daily-delivery.internal/claims-digest?at=' + scheduled.getTime());
          if (!response.ok) throw new Error('Falló el resumen diario de reclamos.');
          console.log('Resumen diario reclamos:', await response.json());
        })()
      );
    }

    const results = await Promise.allSettled(tasks);
    const rejected = results.find(r => r.status === 'rejected');
    if (rejected && rejected.status === 'rejected') {
      throw rejected.reason;
    }
  },
};

export default worker;
