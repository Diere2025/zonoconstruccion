import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { requireFinanceAdmin } from '@/lib/financeAdminAccess';
import { isAccountDate, isUuid } from '@/lib/supplierAccount';
import {
  calculateSupplierCmvSummary,
  readSupplierCmvAlertsConfig,
  saveSupplierCmvAlertsConfig,
} from '@/lib/supplierAccounts/cmvDailyDigest';

export const runtime = 'edge';
export const dynamic = 'force-dynamic';

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('Faltan credenciales de Supabase.');
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getTelegramBotToken(): string {
  return (process.env.LOGISTICS_TELEGRAM_BOT_TOKEN || '').trim();
}

export async function GET(request: NextRequest) {
  const denied = await requireFinanceAdmin(request, 'supplier-accounts');
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });

  try {
    const db = getSupabaseAdmin();
    const url = new URL(request.url);
    const supplierId = url.searchParams.get('supplierId')?.trim() || '';
    const startDateOverride = url.searchParams.get('startDate')?.trim() || '';
    const config = await readSupplierCmvAlertsConfig(db);

    if (!supplierId) {
      return NextResponse.json({ config });
    }

    if (!isUuid(supplierId)) {
      return NextResponse.json({ error: 'Proveedor inválido.' }, { status: 400 });
    }

    const existingRule = config.rules.find((r) => r.supplierId === supplierId) || null;
    const effectiveStartDate =
      startDateOverride && isAccountDate(startDateOverride)
        ? startDateOverride
        : existingRule?.startDate || '';

    let preview = null;
    if (effectiveStartDate) {
      preview = await calculateSupplierCmvSummary(db, {
        supplierId,
        startDate: effectiveStartDate,
      });
    }

    return NextResponse.json({
      config: { chatId: config.chatId, chatTitle: config.chatTitle },
      rule: existingRule,
      preview,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'No se pudo consultar el aviso CMV.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const denied = await requireFinanceAdmin(request, 'supplier-accounts');
  if (denied) return NextResponse.json({ error: denied.error }, { status: denied.status });

  try {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Solicitud inválida.' }, { status: 400 });
    }

    const db = getSupabaseAdmin();
    const action = String(body.action || '');
    const current = await readSupplierCmvAlertsConfig(db);

    if (action === 'saveRule') {
      const supplierId = typeof body.supplierId === 'string' ? body.supplierId.trim() : '';
      const startDate = typeof body.startDate === 'string' ? body.startDate.trim() : '';
      const enabled = body.enabled === true;
      const notes = typeof body.notes === 'string' ? body.notes.trim().slice(0, 300) : '';

      if (!isUuid(supplierId)) {
        return NextResponse.json({ error: 'Proveedor inválido.' }, { status: 400 });
      }
      if (!isAccountDate(startDate)) {
        return NextResponse.json(
          { error: 'Ingresá una fecha de inicio válida.' },
          { status: 400 }
        );
      }

      const nextRules = current.rules.filter((r) => r.supplierId !== supplierId);
      nextRules.push({ supplierId, enabled, startDate, notes });
      const saved = await saveSupplierCmvAlertsConfig(db, {
        ...current,
        rules: nextRules,
      });
      const rule = saved.rules.find((r) => r.supplierId === supplierId) || null;
      const preview = await calculateSupplierCmvSummary(db, { supplierId, startDate });
      return NextResponse.json({
        ok: true,
        config: { chatId: saved.chatId, chatTitle: saved.chatTitle },
        rule,
        preview,
      });
    }

    if (action === 'sendNow') {
      const supplierId = typeof body.supplierId === 'string' ? body.supplierId.trim() : '';
      if (!isUuid(supplierId)) {
        return NextResponse.json({ error: 'Proveedor inválido.' }, { status: 400 });
      }
      const existingRule = current.rules.find((r) => r.supplierId === supplierId);
      const startDate =
        typeof body.startDate === 'string' && isAccountDate(body.startDate.trim())
          ? body.startDate.trim()
          : existingRule?.startDate || '';

      if (!startDate) {
        return NextResponse.json(
          { error: 'Configurá una fecha de inicio antes de enviar el aviso.' },
          { status: 400 }
        );
      }

      const botToken = getTelegramBotToken();
      if (!botToken) {
        return NextResponse.json(
          { error: 'Falta LOGISTICS_TELEGRAM_BOT_TOKEN en el servidor.' },
          { status: 503 }
        );
      }

      const summary = await calculateSupplierCmvSummary(db, { supplierId, startDate });
      const tgRes = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: current.chatId,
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
            error: tgJson.description || 'Telegram rechazó el envío del aviso.',
            telegramErrorCode: tgJson.error_code ?? tgRes.status,
          },
          { status: 502 }
        );
      }

      return NextResponse.json({
        ok: true,
        sent: true,
        messageId: tgJson.result?.message_id,
        chatTitle: current.chatTitle,
        preview: summary,
      });
    }

    return NextResponse.json({ error: 'Acción no reconocida.' }, { status: 400 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'No se pudo procesar el aviso CMV.' },
      { status: 500 }
    );
  }
}
