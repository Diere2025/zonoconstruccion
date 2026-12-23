import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  calculateSupplierCmvSummary,
  readSupplierCmvAlertsConfig,
} from '@/lib/supplierAccounts/cmvDailyDigest';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

function getAuthorizedSecrets(): string[] {
  return [
    process.env.SUPPLIER_CMV_DIGEST_SECRET || '',
    process.env.CLAIMS_DIGEST_SECRET || '',
    process.env.META_BALANCE_WEBHOOK_SECRET || '',
  ]
    .map((s) => s.trim())
    .filter(Boolean);
}

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Faltan credenciales de Supabase para el aviso diario CMV.');
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getTelegramBotToken(): string {
  return (process.env.LOGISTICS_TELEGRAM_BOT_TOKEN || '').trim();
}

export async function POST(request: NextRequest) {
  const expectedSecrets = getAuthorizedSecrets();
  const providedSecret = (
    request.headers.get('x-supplier-cmv-secret') ||
    request.headers.get('x-claims-digest-secret') ||
    ''
  ).trim();
  if (!expectedSecrets.length || !providedSecret || !expectedSecrets.includes(providedSecret)) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  let dryRun = false;
  let forceSend = false;
  let asOfDate: string | undefined;
  try {
    const body = await request.json().catch(() => null);
    if (body && typeof body === 'object') {
      dryRun = body.dryRun === true;
      forceSend = body.forceSend === true;
      if (typeof body.asOfDate === 'string' && body.asOfDate.trim()) {
        asOfDate = body.asOfDate.trim();
      }
    }
  } catch {
    // optional body
  }

  try {
    const db = getSupabaseAdmin();
    const config = await readSupplierCmvAlertsConfig(db);
    const activeRules = config.rules.filter((r) => r.enabled);

    if (!config.chatId || activeRules.length === 0) {
      return NextResponse.json({
        ok: true,
        sent: false,
        sentCount: 0,
        skipped: true,
        reason: activeRules.length === 0 ? 'no_active_rules' : 'telegram_not_configured',
      });
    }

    const botToken = getTelegramBotToken();
    if (!dryRun && !botToken) {
      return NextResponse.json(
        { error: 'Falta LOGISTICS_TELEGRAM_BOT_TOKEN.' },
        { status: 503 }
      );
    }

    const results: Array<{
      supplierId: string;
      supplierName: string;
      sent: boolean;
      skipped?: boolean;
      reason?: string;
      messageId?: number;
      ccPendingArs: number;
      cmvAccumulatedArs: number;
      cmvYesterdayArs: number;
      paidSinceStartArs: number;
      enabledToPayArs: number;
      html?: string;
    }> = [];

    let sentCount = 0;

    for (const rule of activeRules) {
      const summary = await calculateSupplierCmvSummary(db, rule, { asOfDate });
      if (!summary.shouldSend && !forceSend) {
        results.push({
          supplierId: summary.supplierId,
          supplierName: summary.supplierName,
          sent: false,
          skipped: true,
          reason: 'no_yesterday_deliveries_and_zero_enabled',
          ccPendingArs: summary.ccPendingArs,
          cmvAccumulatedArs: summary.cmvAccumulatedArs,
          cmvYesterdayArs: summary.cmvYesterdayArs,
          paidSinceStartArs: summary.paidSinceStartArs,
          enabledToPayArs: summary.enabledToPayArs,
        });
        continue;
      }

      if (dryRun) {
        results.push({
          supplierId: summary.supplierId,
          supplierName: summary.supplierName,
          sent: false,
          ccPendingArs: summary.ccPendingArs,
          cmvAccumulatedArs: summary.cmvAccumulatedArs,
          cmvYesterdayArs: summary.cmvYesterdayArs,
          paidSinceStartArs: summary.paidSinceStartArs,
          enabledToPayArs: summary.enabledToPayArs,
          html: summary.html,
        });
        continue;
      }

      const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: config.chatId,
          text: summary.html,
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
            error: tgJson.description || `Telegram rechazó el aviso CMV para ${summary.supplierName}.`,
            telegramErrorCode: tgJson.error_code ?? tgRes.status,
            results,
          },
          { status: 502 }
        );
      }

      sentCount += 1;
      results.push({
        supplierId: summary.supplierId,
        supplierName: summary.supplierName,
        sent: true,
        messageId: tgJson.result?.message_id,
        ccPendingArs: summary.ccPendingArs,
        cmvAccumulatedArs: summary.cmvAccumulatedArs,
        cmvYesterdayArs: summary.cmvYesterdayArs,
        paidSinceStartArs: summary.paidSinceStartArs,
        enabledToPayArs: summary.enabledToPayArs,
      });
    }

    return NextResponse.json({
      ok: true,
      dryRun,
      sent: sentCount > 0,
      sentCount,
      chatId: config.chatId,
      chatTitle: config.chatTitle,
      reason: sentCount > 0 ? undefined : 'nothing_to_send',
      results,
    });
  } catch (err) {
    console.error('[POST /api/admin/supplier-accounts/cmv-daily-digest] Error:', err);
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : 'Error interno generando el aviso diario CMV por proveedor.',
      },
      { status: 500 }
    );
  }
}
