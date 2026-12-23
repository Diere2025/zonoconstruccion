import { NextResponse } from 'next/server';
import { captureSupportTelegramGroup, handleSupportTelegramCommand } from '@/lib/support/telegram';
import { buildRechargeReply, buildRechargeSuggestion, buildZonoTelegramReport, zonoAccounts } from '@/lib/metaZonoBalance.mjs';
import { createMetaServiceClient, extractMetaLoadsFromActivities, persistMetaLoads } from '@/lib/metaAdAccountLoads';
import {
  buildPostventaDailyDigest,
  getClaimsTelegramTarget,
  loadPostventaDigestSnapshot,
} from '@/lib/postventa/dailyDigest';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

type TelegramUpdate = {
  message?: { text?: string; chat?: { id?: number | string; title?: string; type?: string }; message_id?: number };
  edited_message?: { text?: string; chat?: { id?: number | string; title?: string; type?: string }; message_id?: number };
  my_chat_member?: { chat?: { id?: number | string; title?: string; type?: string } };
};

type MetaActivity = { event_time?: string; event_type?: string; extra_data?: string | Record<string, unknown> };

function isBalanceRequest(text: string): boolean {
  return /^(?:saldo|\/saldo(?:@ModificacionesZono_Bot)?)\s*$/i.test(text.trim());
}

function isHistoryRequest(text: string): boolean {
  return /^\/(?:cargas|historial)(?:@ModificacionesZono_Bot)?$/i.test(text.trim());
}

async function readHistory() {
  const db = createMetaServiceClient();
  if (!db) throw new Error('Historial no disponible');
  const rows = [];
  let cursor = '';
  for (;;) {
    let query = db.from('meta_ad_account_loads')
      .select('event_key,account_id,event_time,amount_cents')
      .eq('currency', 'ARS').eq('event_type', 'funding_event_successful')
      .in('account_id', zonoAccounts.map(a => a.id))
      .order('event_key').limit(500);
    if (cursor) query = query.gt('event_key', cursor);
    const { data, error } = await query;
    if (error || !data) throw new Error('Historial no disponible');
    rows.push(...data);
    if (data.length < 500) return rows;
    cursor = data[data.length - 1].event_key;
  }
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

async function verifyRechargeGroup(chatId: string) {
  const botToken = process.env.LOGISTICS_TELEGRAM_BOT_TOKEN;
  if (!botToken) throw new Error('Falta la credencial de Telegram.');
  const response = await fetch(`https://api.telegram.org/bot${botToken}/getChatAdministrators?chat_id=${chatId}`, {
    cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error('No se pudo verificar el grupo.');
  // Diego Zono owns both Gerencia and Cargas Publi. A matching title alone is insufficient.
  return data.result.some((admin: {status: string; user: {id: number}}) =>
    admin.status === 'creator' && admin.user.id === 1596599692
  );
}

async function verifyDiegoGroupAdmin(chatId: string) {
  const botToken = process.env.LOGISTICS_TELEGRAM_BOT_TOKEN;
  if (!botToken) return false;
  const response = await fetch(`https://api.telegram.org/bot${botToken}/getChatAdministrators?chat_id=${chatId}`, {
    cache: 'no-store', signal: AbortSignal.timeout(8000),
  });
  const data = await response.json();
  if (!response.ok || !data.ok || !Array.isArray(data.result)) return false;
  return data.result.some((admin: { status: string; user: { id: number } }) =>
    (admin.status === 'creator' || admin.status === 'administrator') && admin.user?.id === 1596599692
  );
}

async function captureClaimsTelegramGroup(update: TelegramUpdate): Promise<boolean> {
  const chat = update.message?.chat || update.my_chat_member?.chat;
  const title = chat?.title?.trim() || '';
  const chatId = String(chat?.id || '');
  const isClaimsGroup =
    /^reclamos\s+general$/i.test(title) &&
    ['group', 'supergroup'].includes(chat?.type || '') &&
    /^-\d+$/.test(chatId);
  if (!isClaimsGroup) return false;

  const text = update.message?.text?.trim() || '';
  const explicitCommand = /^\/(?:reclamos|vincular_reclamos)(?:@ModificacionesZono_Bot)?\s*$/i.test(text);

  const db = createMetaServiceClient();
  if (!db) return false;
  const { data: existing } = await db
    .from('site_settings')
    .select('value')
    .eq('id', 'claims_telegram_config')
    .limit(1);

  let alreadyLinkedSameChat = false;
  const rawVal = existing?.[0]?.value;
  if (rawVal) {
    try {
      const parsed = typeof rawVal === 'string' ? JSON.parse(rawVal) : rawVal;
      if (String(parsed?.chat_id || '').trim() === chatId && parsed?.enabled !== false) {
        alreadyLinkedSameChat = true;
      }
    } catch {
      // ignore malformed value
    }
  }

  if (alreadyLinkedSameChat && !explicitCommand) {
    return false;
  }

  if (!(await verifyDiegoGroupAdmin(chatId))) {
    return false;
  }

  const payload = JSON.stringify({
    chat_id: chatId,
    title: title || 'Reclamos General',
    enabled: true,
  });
  await db.from('site_settings').upsert(
    {
      id: 'claims_telegram_config',
      value: payload,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );

  const botToken = process.env.LOGISTICS_TELEGRAM_BOT_TOKEN;
  if (botToken) {
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: '✅ <b>Grupo Reclamos General vinculado al ERP.</b>\nDesde ahora los nuevos reclamos llegarán aquí con fotos y link directo para revisarlos y evaluarlos en el ERP.',
        parse_mode: 'HTML',
        ...(update.message?.message_id ? { reply_to_message_id: update.message.message_id } : {}),
      }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => {});
  }
  return true;
}

async function handleClaimsDigestCommand(update: TelegramUpdate): Promise<boolean> {
  const message = update.message;
  const chat = message?.chat;
  const text = message?.text?.trim() || '';
  if (!chat || !['group', 'supergroup'].includes(chat.type || '')) return false;
  if (!/^\/(?:pendientes|resumen_reclamos|estado_reclamos)(?:@ModificacionesZono_Bot)?\s*$/i.test(text)) {
    return false;
  }

  const chatId = String(chat.id || '');
  const db = createMetaServiceClient();
  if (!db) return false;
  const target = await getClaimsTelegramTarget(db);
  if (!target.chatId || target.chatId !== chatId) return false;

  const botToken = process.env.LOGISTICS_TELEGRAM_BOT_TOKEN;
  if (!botToken) return false;

  const snapshot = await loadPostventaDigestSnapshot(db);
  const digest = buildPostventaDailyDigest(snapshot, {
    now: new Date(),
    forceIncludeEmpty: true,
  });

  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: digest.html,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...(message?.message_id ? { reply_to_message_id: message.message_id } : {}),
    }),
    signal: AbortSignal.timeout(15000),
  });
  return true;
}

async function sendAccountReply(chatId: string, showHistory: boolean, replyToMessageId?: number, rechargeText?: string, grouped = false) {
  const zonoToken = process.env.META_ZONO_ACCESS_TOKEN;
  const botToken = process.env.LOGISTICS_TELEGRAM_BOT_TOKEN;
  if (!zonoToken || !botToken) throw new Error('Faltan credenciales de Meta o Telegram.');

  const report = rechargeText
    ? {
      text: /^\/sugerir/i.test(rechargeText)
        ? await buildRechargeSuggestion(zonoToken, fetch, new Date())
        : await buildRechargeReply(rechargeText, zonoToken, fetch),
      parseMode: 'HTML',
    }
    : await buildZonoTelegramReport({
      token: zonoToken,
      showHistory,
      grouped,
      readHistory,
      fetcher: fetch,
      now: new Date(),
      onActivities: (account, rawActivities) => persistWebhookActivities(
        { id: account.id, name: account.name, currency: 'ARS' },
        rawActivities
      ),
    });

  let pending = report.text;
  while (pending) {
    const end = pending.length > 3900 ? pending.lastIndexOf('\n', 3900) : pending.length;
    if (end <= 0) throw new Error('Línea demasiado extensa para Telegram.');
    const text = pending.slice(0, end);
    pending = pending.slice(end).trimStart();
    const response = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: report.parseMode,
        reply_to_message_id: replyToMessageId,
      }),
      signal: AbortSignal.timeout(20000),
    });
    const result = await response.json();
    if (!response.ok || !result.ok) throw new Error('Telegram rechazó la respuesta.');
  }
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

  try {
    if (await captureClaimsTelegramGroup(update)) return NextResponse.json({ ok: true });
    if (await handleClaimsDigestCommand(update)) return NextResponse.json({ ok: true });
  } catch (err) {
    console.warn('[Claims Telegram webhook capture]', err);
  }

  const message = update.message || update.edited_message;
  const chatId = String(message?.chat?.id || '');
  const targetChatId = process.env.META_BALANCE_TELEGRAM_CHAT_ID;
  const targetChat = Boolean(targetChatId && chatId === targetChatId);
  const text = message?.text?.trim() || '';
  const rechargeGroup = message?.chat?.title?.trim() === 'Cargas Publi'
    && ['group', 'supergroup'].includes(message.chat.type || '') && /^-\d+$/.test(chatId);
  const rechargeRequest = rechargeGroup && (
    /^\/cargar(?:@ModificacionesZono_Bot)?(?:\s|$)/i.test(text) ||
    /^\/sugerir(?:@ModificacionesZono_Bot)?$/i.test(text)
  );
  const balanceRequest = targetChat && isBalanceRequest(message?.text || '');
  const historyRequest = (targetChat || rechargeGroup) && isHistoryRequest(text);
  console.log('[Telegram webhook update]', {
    kind: update.message ? 'message' : update.edited_message ? 'edited_message' : 'other',
    targetChat,
    balanceRequest,
    historyRequest,
    configured: Boolean(targetChatId),
  });
  if (balanceRequest || historyRequest || rechargeRequest) {
    try {
      if (rechargeGroup && !await verifyRechargeGroup(chatId)) {
        return NextResponse.json({ ok: true, ignored: true });
      }
      await sendAccountReply(chatId, historyRequest, message?.message_id, rechargeRequest ? text : undefined, /^\/historial/i.test(text));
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
