import { NextResponse } from 'next/server';
import { captureSupportTelegramGroup, handleSupportTelegramCommand } from '@/lib/support/telegram';
import { buildZonoTelegramReport } from '@/lib/metaZonoBalance.mjs';
import { extractMetaLoadsFromActivities, persistMetaLoads } from '@/lib/metaAdAccountLoads';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

type TelegramUpdate = {
  message?: { text?: string; chat?: { id?: number | string; title?: string; type?: string }; message_id?: number };
  edited_message?: { text?: string; chat?: { id?: number | string }; message_id?: number };
};

type MetaActivity = { event_time?: string; event_type?: string; extra_data?: string | Record<string, unknown> };

function isBalanceRequest(text: string): boolean {
  return /^(?:saldo|\/saldo(?:@ModificacionesZono_Bot)?)\s*$/i.test(text.trim());
}

function isHistoryRequest(text: string): boolean {
  return /^\/cargas(?:@ModificacionesZono_Bot)?$/i.test(text.trim());
}

async function persistWebhookActivities(
  account: { id: string; name: string; currency: 'USD' | 'ARS' },
  activities: MetaActivity[]
) {
  if (typeof extractMetaLoadsFromActivities !== 'function' || typeof persistMetaLoads !== 'function') return;
  try {
    const parsed = extractMetaLoadsFromActivities(account, activities);
    if (parsed.length) {
      await persistMetaLoads(parsed, 'telegram_webhook');
    }
  } catch (persistError) {
    console.warn(`[Meta balance webhook] No se pudieron guardar cargas de ${account.name}:`, persistError);
  }
}

async function sendAccountReply(chatId: string, showHistory: boolean, replyToMessageId?: number) {
  const zonoToken = process.env.META_ZONO_ACCESS_TOKEN;
  const botToken = process.env.LOGISTICS_TELEGRAM_BOT_TOKEN;
  if (!zonoToken || !botToken) throw new Error('Faltan credenciales de Meta o Telegram.');

  const report = await buildZonoTelegramReport({
    token: zonoToken,
    showHistory,
    fetcher: fetch,
    now: new Date(),
    onActivities: (account, rawActivities) => persistWebhookActivities(
      { id: account.id, name: account.name, currency: 'ARS' },
      rawActivities
    ),
  });

  const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: report.text,
      parse_mode: report.parseMode,
      reply_to_message_id: replyToMessageId,
    }),
    signal: AbortSignal.timeout(20000),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error('Telegram rechazó la respuesta.');
}

export async function POST(request: Request) {
  const secret = process.env.META_BALANCE_WEBHOOK_SECRET;
  if (!secret || request.headers.get('x-telegram-bot-api-secret-token') !== secret) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  const raw = await request.text();
  let update: TelegramUpdate;
  try { update = JSON.parse(raw); }
  catch { return NextResponse.json({ error: 'Solicitud inválida' }, { status: 400 }); }

  try {
    if (await captureSupportTelegramGroup(update)) return NextResponse.json({ ok: true });
    if (await handleSupportTelegramCommand(update)) return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'No se pudo procesar el comando de incidencias.' }, { status: 503 });
  }

  const message = update.message || update.edited_message;
  const chatId = String(message?.chat?.id || '');
  const targetChatId = process.env.META_BALANCE_TELEGRAM_CHAT_ID;
  const targetChat = Boolean(targetChatId && chatId === targetChatId);
  const balanceRequest = targetChat && isBalanceRequest(message?.text || '');
  const historyRequest = targetChat && isHistoryRequest(message?.text || '');
  console.log('[Telegram webhook update]', {
    kind: update.message ? 'message' : update.edited_message ? 'edited_message' : 'other',
    targetChat,
    balanceRequest,
    historyRequest,
    configured: Boolean(targetChatId),
  });
  if (balanceRequest || historyRequest) {
    try {
      await sendAccountReply(chatId, historyRequest, message?.message_id);
      return NextResponse.json({ ok: true });
    } catch (error) {
      console.error('[Meta balance webhook]', error);
      return NextResponse.json({ error: 'No se pudo responder' }, { status: 503 });
    }
  }

  // This group is dedicated to Meta balance notices; acknowledge its other messages.
  if (targetChat) return NextResponse.json({ ok: true, ignored: true });

  // Keep every existing bot workflow on its current webhook service.
  const existingWebhook = process.env.TELEGRAM_EXISTING_WEBHOOK_URL;
  if (!existingWebhook) return NextResponse.json({ error: 'Falta el webhook existente' }, { status: 503 });
  try {
    const response = await fetch(existingWebhook, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: raw,
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error(`Webhook existente: HTTP ${response.status}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[Telegram webhook forwarding]', error);
    return NextResponse.json({ error: 'No se pudo entregar al webhook existente' }, { status: 503 });
  }
}
