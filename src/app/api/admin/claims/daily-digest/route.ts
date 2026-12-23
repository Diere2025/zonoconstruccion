import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  buildPostventaDailyDigest,
  getClaimsTelegramTarget,
  loadPostventaDigestSnapshot,
} from '@/lib/postventa/dailyDigest';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

function getAuthorizedSecret(): string {
  return (
    process.env.CLAIMS_DIGEST_SECRET ||
    process.env.META_BALANCE_WEBHOOK_SECRET ||
    ''
  ).trim();
}

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Faltan credenciales de Supabase para el resumen diario de postventa.');
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getTelegramBotToken(): string {
  return (process.env.LOGISTICS_TELEGRAM_BOT_TOKEN || '').trim();
}

export async function POST(request: NextRequest) {
  const expectedSecret = getAuthorizedSecret();
  const providedSecret = (request.headers.get('x-claims-digest-secret') || '').trim();
  if (!expectedSecret || providedSecret !== expectedSecret) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  let dryRun = false;
  let forceIncludeEmpty = false;
  try {
    const body = await request.json().catch(() => null);
    if (body && typeof body === 'object') {
      dryRun = body.dryRun === true;
      forceIncludeEmpty = body.forceIncludeEmpty === true;
    }
  } catch {
    // body is optional
  }

  try {
    const supabaseAdmin = getSupabaseAdmin();
    const target = await getClaimsTelegramTarget(supabaseAdmin);
    if (!target.chatId || !target.enabled) {
      return NextResponse.json({
        ok: true,
        sent: false,
        skipped: true,
        reason: 'telegram_not_configured',
      });
    }

    const snapshot = await loadPostventaDigestSnapshot(supabaseAdmin);
    const digest = buildPostventaDailyDigest(snapshot, {
      now: new Date(),
      forceIncludeEmpty,
    });

    if (!digest.shouldSend) {
      return NextResponse.json({
        ok: true,
        sent: false,
        skipped: true,
        reason: 'nothing_pending',
        counts: digest.counts,
      });
    }

    if (dryRun) {
      return NextResponse.json({
        ok: true,
        sent: false,
        dryRun: true,
        chatId: target.chatId,
        chatTitle: target.title,
        counts: digest.counts,
        html: digest.html,
      });
    }

    const botToken = getTelegramBotToken();
    if (!botToken) {
      return NextResponse.json(
        { error: 'Falta LOGISTICS_TELEGRAM_BOT_TOKEN.' },
        { status: 503 }
      );
    }

    const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: target.chatId,
        text: digest.html,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(15000),
    });

    const tgJson = (await tgRes.json().catch(() => ({}))) as {
      ok?: boolean;
      error_code?: number;
      description?: string;
      result?: { message_id?: number };
    };

    if (!tgRes.ok || !tgJson.ok || !Number.isInteger(tgJson.result?.message_id)) {
      return NextResponse.json(
        {
          error: tgJson.description || 'Telegram rechazó el resumen diario.',
          telegramErrorCode: tgJson.error_code ?? tgRes.status,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      sent: true,
      messageId: tgJson.result?.message_id,
      chatTitle: target.title,
      counts: digest.counts,
    });
  } catch (err) {
    console.error('[POST /api/admin/claims/daily-digest] Error:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Error interno generando resumen diario.' },
      { status: 500 }
    );
  }
}
