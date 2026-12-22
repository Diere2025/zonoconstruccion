export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import {
  appendClaimToGoogleSheet,
  appendValidatedClaimToOperationalSheets,
  updateClaimInGoogleSheet,
} from '@/lib/googleSheets';
import {
  evaluateClaimAnnulmentPermission,
  validateAnnulmentReason,
} from '@/lib/postventa/claimAnnulment';
import {
  resolveEffectiveClaimStage,
  type ExchangeDeliverySnapshot,
} from '@/lib/postventa/claimLifecycle';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://ckvbyfgsbjbfaqotmeld.supabase.co';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

const ADMIN_EMAILS = new Set(['diego.boveda@gmail.com', 'caroibarra.93@gmail.com']);
const TELEGRAM_CONFIG_KEY = 'claims_telegram_config';

const DECISION_TYPE_LABELS: Record<string, string> = {
  cambio: 'Cambio',
  devolucion: 'Devolución',
  garantia: 'Garantía de fábrica',
  despacho: 'Error de despacho / Faltante',
  bonificacion: 'Bonificación / Nota de crédito',
};

const CATEGORY_LABELS: Record<string, string> = {
  falla_producto: 'Falla de producto / Calidad',
  error_despacho: 'Error de despacho / Variante equivocada',
  faltante: 'Faltante en entrega',
  danio_transporte: 'Daño en transporte',
  cambio_cliente: 'Cambio solicitado por cliente',
  devolucion: 'Devolución',
  otro: 'Otro',
};

interface AuthContext {
  ok: true;
  userId: string;
  userName: string;
  isAdmin: boolean;
  canEvaluate: boolean;
  roles: string[];
}

async function authorizeClaimsUser(req: Request): Promise<AuthContext | { ok: false; response: NextResponse }> {
  const auth = req.headers.get('authorization') || '';
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  if (!token) {
    return { ok: false, response: NextResponse.json({ error: 'Sesión requerida.' }, { status: 401 }) };
  }
  const { data: authData, error: authErr } = await supabaseAdmin.auth.getUser(token);
  if (authErr || !authData?.user) {
    return { ok: false, response: NextResponse.json({ error: 'Sesión inválida o expirada.' }, { status: 401 }) };
  }

  let { data: seller } = await supabaseAdmin
    .from('sellers')
    .select('id, full_name, role, roles, is_active, email')
    .eq('id', authData.user.id)
    .maybeSingle();

  if (!seller && authData.user.email) {
    const byEmail = await supabaseAdmin
      .from('sellers')
      .select('id, full_name, role, roles, is_active, email')
      .ilike('email', authData.user.email.toLowerCase().replace(/[%_]/g, '\\$&'))
      .maybeSingle();
    seller = byEmail.data;
  }

  if (!seller || seller.is_active === false) {
    return { ok: false, response: NextResponse.json({ error: 'Usuario sin acceso autorizado.' }, { status: 403 }) };
  }

  const roleSet = new Set<string>();
  if (seller.role) roleSet.add(String(seller.role).toLowerCase());
  if (Array.isArray(seller.roles)) {
    for (const r of seller.roles) {
      if (r) roleSet.add(String(r).toLowerCase());
    }
  }
  const emailLower = (authData.user.email || seller.email || '').toLowerCase();
  const isAdmin = roleSet.has('admin') || ADMIN_EMAILS.has(emailLower);
  const canEvaluate = isAdmin || roleSet.has('administracion') || roleSet.has('logistica');

  return {
    ok: true,
    userId: authData.user.id,
    userName: String(seller.full_name || authData.user.email || 'Usuario').trim(),
    isAdmin,
    canEvaluate,
    roles: Array.from(roleSet),
  };
}

function argentinaTodayISO(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (t: string) => parts.find(p => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function formatIsoToDDMMYYYY(iso?: string | null): string {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso);
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildPlainGroupMessage(claim: {
  claim_code: string;
  customer_name: string;
  order_code: string;
  phone?: string;
  locality?: string;
  seller_name?: string;
  product_type?: string;
  claim_category?: string;
  detail: string;
  whaticket_link?: string;
  claim_date?: string | null;
}): string {
  const lines = [
    `⚠️ RECLAMO ${claim.claim_code} (EN EVALUACIÓN)`,
    `📅 Fecha: ${formatIsoToDDMMYYYY(claim.claim_date) || formatIsoToDDMMYYYY(argentinaTodayISO())}`,
    `👤 Cliente: ${claim.customer_name || 'Sin especificar'}`,
  ];
  if (claim.order_code) lines.push(`📦 Pedido: ${claim.order_code}`);
  if (claim.phone) lines.push(`📞 Teléfono: ${claim.phone}`);
  if (claim.locality) lines.push(`📍 Localidad: ${claim.locality}`);
  if (claim.seller_name) lines.push(`💼 Reportado por: ${claim.seller_name}`);
  if (claim.claim_category) lines.push(`🏷️ Motivo: ${CATEGORY_LABELS[claim.claim_category] || claim.claim_category}`);
  if (claim.product_type) lines.push(`🧱 Producto(s): ${claim.product_type}`);
  lines.push(`📝 Detalle: ${claim.detail || 'Sin detalle'}`);
  if (claim.whaticket_link) lines.push(`💬 Whaticket: ${claim.whaticket_link}`);
  return lines.join('\n');
}

function buildClaimErpUrl(claimCode: string): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://erp.zono.com.ar').replace(/\/+$/, '');
  return `${base}/vendedores/postventa?claim=${encodeURIComponent(claimCode)}`;
}

function buildTelegramHtmlCaption(claim: {
  claim_code: string;
  customer_name: string;
  order_code: string;
  phone?: string;
  locality?: string;
  seller_name?: string;
  product_type?: string;
  claim_category?: string;
  detail: string;
  whaticket_link?: string;
  claim_date?: string | null;
}, extraLinks: string[] = []): string {
  const erpUrl = buildClaimErpUrl(claim.claim_code);
  const footerLine = `🔗 <a href="${escapeHtml(erpUrl)}">Revisar y evaluar ${escapeHtml(claim.claim_code)} en el ERP</a>`;
  const lines = [
    `⚠️ <b>NUEVO RECLAMO · <code>${escapeHtml(claim.claim_code)}</code></b>`,
    `<i>Estado: En evaluación (pendiente de decisión en ERP)</i>`,
    '───────────────────────',
    `👤 <b>Cliente:</b> ${escapeHtml(claim.customer_name || 'Sin especificar')}`,
  ];
  if (claim.order_code) lines.push(`📦 <b>Pedido:</b> <code>${escapeHtml(claim.order_code)}</code>`);
  if (claim.claim_date) lines.push(`📅 <b>Fecha:</b> ${escapeHtml(formatIsoToDDMMYYYY(claim.claim_date))}`);
  if (claim.phone) lines.push(`📞 <b>Tel:</b> ${escapeHtml(claim.phone)}`);
  if (claim.locality) lines.push(`📍 <b>Localidad:</b> ${escapeHtml(claim.locality)}`);
  if (claim.seller_name) lines.push(`💼 <b>Cargado por:</b> ${escapeHtml(claim.seller_name)}`);
  if (claim.claim_category) {
    lines.push(`🏷️ <b>Categoría:</b> ${escapeHtml(CATEGORY_LABELS[claim.claim_category] || claim.claim_category)}`);
  }
  if (claim.product_type) lines.push(`🧱 <b>Producto(s):</b> ${escapeHtml(claim.product_type)}`);

  const rawDetail = String(claim.detail || 'Sin detalle').trim();
  const safeDetail = rawDetail.length > 350 ? `${rawDetail.slice(0, 347)}...` : rawDetail;
  lines.push(`📝 <b>Detalle:</b> ${escapeHtml(safeDetail)}`);
  if (claim.whaticket_link) lines.push(`💬 <b>Whaticket:</b> ${escapeHtml(claim.whaticket_link)}`);
  if (extraLinks.length > 0) {
    lines.push(`📎 <b>Adjuntos adicionales:</b> ${extraLinks.map(l => escapeHtml(l)).join(' | ')}`);
  }
  lines.push('');
  lines.push(footerLine);

  const full = lines.join('\n');
  if (full.length <= 1000) return full;
  // Garantizar que el link directo al ERP nunca se corte por límite de 1024 caracteres de Telegram
  const maxBody = Math.max(200, 990 - footerLine.length - 2);
  const body = lines.slice(0, -2).join('\n');
  return `${body.slice(0, maxBody)}...\n\n${footerLine}`;
}

async function getClaimsTelegramConfig(): Promise<{ chatId: string; title: string; enabled: boolean }> {
  try {
    const { data } = await supabaseAdmin
      .from('site_settings')
      .select('value')
      .eq('id', TELEGRAM_CONFIG_KEY)
      .maybeSingle();

    if (data?.value) {
      const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
      if (parsed?.chat_id) {
        return {
          chatId: String(parsed.chat_id).trim(),
          title: String(parsed.title || 'Grupo de Reclamos').trim(),
          enabled: parsed.enabled !== false,
        };
      }
    }
  } catch (err) {
    console.warn('[Claims Telegram] Error leyendo claims_telegram_config:', err);
  }

  if (process.env.CLAIMS_TELEGRAM_CHAT_ID) {
    return {
      chatId: process.env.CLAIMS_TELEGRAM_CHAT_ID.trim(),
      title: 'Grupo de Reclamos (ENV)',
      enabled: true,
    };
  }
  return { chatId: '', title: '', enabled: false };
}

function getTelegramBotToken(): string {
  return (process.env.LOGISTICS_TELEGRAM_BOT_TOKEN || '8729986754:AAEHUc4WWKG2Bq-U0D8NKrrwVPm3QSzDe1c').trim();
}

async function sendClaimToTelegramGroup(
  claim: {
    claim_code: string;
    customer_name: string;
    order_code: string;
    phone?: string;
    locality?: string;
    seller_name?: string;
    product_type?: string;
    claim_category?: string;
    detail: string;
    whaticket_link?: string;
    claim_date?: string | null;
  },
  attachments: string[]
): Promise<{ sent: boolean; messageIds?: number[]; error?: string; notConfigured?: boolean }> {
  const cfg = await getClaimsTelegramConfig();
  if (!cfg.chatId || !cfg.enabled) {
    return { sent: false, notConfigured: true, error: 'Grupo de Telegram para reclamos no configurado todavía.' };
  }

  const botToken = getTelegramBotToken();
  const isImageUrl = (u: string) => /\.(jpe?g|png|webp|gif)(\?.*)?$/i.test(u);
  const imageUrls = attachments.filter(isImageUrl).slice(0, 10);
  const otherUrls = attachments.filter(u => !isImageUrl(u));
  const erpUrl = buildClaimErpUrl(claim.claim_code);
  const caption = buildTelegramHtmlCaption(claim, otherUrls);
  const replyMarkup = {
    inline_keyboard: [[{ text: `🔎 Revisar ${claim.claim_code} en el ERP`, url: erpUrl }]],
  };

  try {
    if (imageUrls.length > 1) {
      const media = imageUrls.map((url, idx) => ({
        type: 'photo',
        media: url,
        ...(idx === 0 ? { caption, parse_mode: 'HTML' } : {}),
      }));
      const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMediaGroup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: cfg.chatId, media }),
      });
      const json = await res.json();
      if (!json.ok) {
        return { sent: false, error: json.description || 'Error al enviar álbum a Telegram.' };
      }
      const ids = Array.isArray(json.result)
        ? json.result
            .map((m: { message_id?: number }) => m?.message_id)
            .filter((id: number | undefined): id is number => Boolean(id))
        : [];
      return { sent: true, messageIds: ids };
    }

    if (imageUrls.length === 1) {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: cfg.chatId,
          photo: imageUrls[0],
          caption,
          parse_mode: 'HTML',
          reply_markup: replyMarkup,
        }),
      });
      const json = await res.json();
      if (!json.ok) {
        return { sent: false, error: json.description || 'Error al enviar foto a Telegram.' };
      }
      return { sent: true, messageIds: json.result?.message_id ? [json.result.message_id] : [] };
    }

    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cfg.chatId,
        text: caption,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: replyMarkup,
      }),
    });
    const json = await res.json();
    if (!json.ok) {
      return { sent: false, error: json.description || 'Error al enviar mensaje a Telegram.' };
    }
    return { sent: true, messageIds: json.result?.message_id ? [json.result.message_id] : [] };
  } catch (err: unknown) {
    return { sent: false, error: err instanceof Error ? err.message : 'Error de red con Telegram.' };
  }
}

async function sendDecisionNoticeToTelegram(text: string, claimCode?: string): Promise<void> {
  try {
    const cfg = await getClaimsTelegramConfig();
    if (!cfg.chatId || !cfg.enabled) return;
    const botToken = getTelegramBotToken();
    const erpUrl = claimCode ? buildClaimErpUrl(claimCode) : null;
    const fullText = erpUrl
      ? `${text}\n🔗 <a href="${escapeHtml(erpUrl)}">Ver ${escapeHtml(claimCode!)} en el ERP</a>`
      : text;
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: cfg.chatId,
        text: fullText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(erpUrl
          ? { reply_markup: { inline_keyboard: [[{ text: `🔎 Ver ${claimCode} en el ERP`, url: erpUrl }]] } }
          : {}),
      }),
    });
  } catch (err) {
    console.warn('[Claims Telegram] Error enviando aviso de decisión:', err);
  }
}

async function generateNextClaimCode(): Promise<string> {
  const { data } = await supabaseAdmin
    .from('customer_claims')
    .select('claim_code')
    .ilike('claim_code', 'REC%')
    .order('created_at', { ascending: false })
    .limit(800);

  let maxNum = 0;
  for (const row of data || []) {
    const m = String(row.claim_code || '').toUpperCase().match(/^REC(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `REC${String(maxNum + 1).padStart(4, '0')}`;
}

async function generateNextCambCode(): Promise<string> {
  const { data } = await supabaseAdmin
    .from('orders')
    .select('legacy_code')
    .ilike('legacy_code', 'CAMB%')
    .order('created_at', { ascending: false })
    .limit(500);

  let maxNum = 1554;
  for (const row of data || []) {
    const m = String(row.legacy_code || '').toUpperCase().match(/^CAMB(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  return `CAMB${maxNum + 1}`;
}

export async function GET(req: Request) {
  const auth = await authorizeClaimsUser(req);
  if (!auth.ok) return auth.response;

  try {
    const url = new URL(req.url);
    const action = (url.searchParams.get('action') || '').trim();

    // 1. Configuración de grupo Telegram para Reclamos
    if (action === 'telegram-config') {
      const cfg = await getClaimsTelegramConfig();
      const detectedGroups: Array<{ id: string; title: string; type: string }> = [];
      if (auth.isAdmin) {
        try {
          const res = await fetch(`https://api.telegram.org/bot${getTelegramBotToken()}/getUpdates`);
          const data = await res.json();
          if (data?.ok && Array.isArray(data.result)) {
            const seen = new Set<string>();
            for (const update of data.result) {
              const chat = update.message?.chat || update.my_chat_member?.chat;
              if (chat && (chat.type === 'group' || chat.type === 'supergroup')) {
                const cid = String(chat.id);
                if (!seen.has(cid)) {
                  seen.add(cid);
                  detectedGroups.push({ id: cid, title: chat.title || 'Sin título', type: chat.type });
                }
              }
            }
          }
        } catch {
          // Ignore Telegram polling issues
        }
      }
      return NextResponse.json({
        success: true,
        config: cfg,
        detectedGroups,
      });
    }

    // 2. Buscador de pedidos con auto-completado completo (cliente, ítems, vendedora, pago)
    if (action === 'search-orders') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) return NextResponse.json({ success: true, orders: [] });

      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q);
      let query = supabaseAdmin
        .from('orders')
        .select(`
          id, legacy_code, customer_name, total_amount, order_date, initial_delivery_date, max_delivery_date,
          status, payment_status, client_id, seller_id, payment_method_id,
          locality, address, google_maps_link, whaticket_link, channel, invoice_cuit, logistics_zone_id,
          shipping_address_snapshot, created_at,
          order_items(id, product_id, product_name, quantity, unit_price),
          clients(id, business_name, phone_primary, phone_secondary, email, tax_id),
          sellers:seller_id(id, full_name),
          payment_methods:payment_method_id(id, name)
        `)
        .neq('status', 'Anulado')
        .order('created_at', { ascending: false })
        .limit(12);

      if (isUuid) {
        query = query.eq('id', q);
      } else {
        const safe = q.replace(/[,()]/g, ' ').trim();
        query = query.or(`customer_name.ilike.%${safe}%,legacy_code.ilike.%${safe}%`);
      }

      const { data: orders, error } = await query;
      if (error) throw error;
      return NextResponse.json({ success: true, orders: orders || [] });
    }

    // 3. Listado de reclamos con filtros y contadores por etapa
    const search = (url.searchParams.get('search') || '').trim();
    const stage = (url.searchParams.get('stage') || 'all').trim();
    const sourceFilter = (url.searchParams.get('source') || 'erp').trim(); // 'erp' | 'sheet_backfill' | 'all'
    const limit = Math.min(500, Math.max(20, Number(url.searchParams.get('limit') || 200)));

    let query = supabaseAdmin
      .from('customer_claims')
      .select('*')
      .order('created_at', { ascending: false })
      .order('claim_date', { ascending: false, nullsFirst: false })
      .limit(limit);

    if (sourceFilter === 'erp' || sourceFilter === 'sheet_backfill') {
      query = query.eq('source', sourceFilter);
    }
    if (stage && stage !== 'all') {
      if (stage === 'en_logistica' || stage === 'resuelto') {
        query = query.eq('workflow_stage', 'resuelto');
      } else {
        query = query.eq('workflow_stage', stage);
      }
    }
    if (search) {
      const safe = search.replace(/[,()]/g, ' ').trim();
      query = query.or(
        `claim_code.ilike.%${safe}%,order_code.ilike.%${safe}%,customer_name.ilike.%${safe}%,detail.ilike.%${safe}%,exchange_order_code.ilike.%${safe}%`
      );
    }

    const [claimsRes, countRes, tgCfg] = await Promise.all([
      query,
      supabaseAdmin
        .from('customer_claims')
        .select('workflow_stage, source, exchange_order_id'),
      getClaimsTelegramConfig(),
    ]);

    if (claimsRes.error) throw claimsRes.error;

    const claimRows = (claimsRes.data || []) as Array<
      Record<string, unknown> & {
        workflow_stage?: string | null;
        exchange_order_id?: string | null;
      }
    >;
    const countRows = (countRes.data || []) as Array<{
      workflow_stage?: string | null;
      source?: string | null;
      exchange_order_id?: string | null;
    }>;

    // Enriquecer estado y entrega real de todos los pedidos logísticos CAMB vinculados
    const allExchangeOrderIds = Array.from(
      new Set(
        [...claimRows.map(c => c.exchange_order_id), ...countRows.map(c => c.exchange_order_id)].filter(
          (id): id is string => Boolean(id)
        )
      )
    );

    const exchangeSnapshotMap = new Map<string, ExchangeDeliverySnapshot & { legacy_code?: string }>();
    if (allExchangeOrderIds.length > 0) {
      const [{ data: exOrders }, { data: exDeliveries }] = await Promise.all([
        supabaseAdmin
          .from('orders')
          .select('id, legacy_code, status')
          .in('id', allExchangeOrderIds),
        supabaseAdmin
          .from('deliveries')
          .select('order_id, status, real_delivery_date')
          .in('order_id', allExchangeOrderIds),
      ]);
      for (const eo of exOrders || []) {
        exchangeSnapshotMap.set(eo.id, {
          orderStatus: eo.status,
          legacy_code: eo.legacy_code,
          deliveryStatuses: [],
          deliveredDate: null,
        });
      }
      for (const del of exDeliveries || []) {
        const snap = exchangeSnapshotMap.get(del.order_id) || {
          orderStatus: null,
          deliveryStatuses: [],
          deliveredDate: null,
        };
        snap.deliveryStatuses = [...(snap.deliveryStatuses || []), String(del.status || '')];
        if (String(del.status || '').trim().toLowerCase() === 'entregado' && del.real_delivery_date) {
          const day = String(del.real_delivery_date).slice(0, 10);
          if (!snap.deliveredDate || day > snap.deliveredDate) {
            snap.deliveredDate = day;
          }
        }
        exchangeSnapshotMap.set(del.order_id, snap);
      }
    }

    const counts = {
      en_evaluacion_erp: 0,
      aceptado_erp: 0,
      en_logistica_erp: 0,
      resuelto_erp: 0,
      rechazado_erp: 0,
      anulado_erp: 0,
      erp_total: 0,
      historico_total: 0,
    };
    for (const row of countRows) {
      if (row.source === 'erp') {
        counts.erp_total += 1;
        const eff = resolveEffectiveClaimStage(
          row,
          row.exchange_order_id ? exchangeSnapshotMap.get(row.exchange_order_id) : null
        );
        if (eff === 'en_evaluacion') counts.en_evaluacion_erp += 1;
        else if (eff === 'aceptado') counts.aceptado_erp += 1;
        else if (eff === 'en_logistica') counts.en_logistica_erp += 1;
        else if (eff === 'resuelto') counts.resuelto_erp += 1;
        else if (eff === 'rechazado') counts.rechazado_erp += 1;
        else if (eff === 'anulado') counts.anulado_erp += 1;
      } else {
        counts.historico_total += 1;
      }
    }

    const enrichedClaims = claimRows
      .map(c => {
        const snap = c.exchange_order_id ? exchangeSnapshotMap.get(c.exchange_order_id) : null;
        const effectiveStage = resolveEffectiveClaimStage(c, snap);
        return {
          ...c,
          effective_stage: effectiveStage,
          exchange_order_status: snap?.orderStatus || null,
          exchange_delivered_date: snap?.deliveredDate || null,
        };
      })
      .filter(c => {
        if (stage === 'en_logistica' || stage === 'resuelto') {
          return c.effective_stage === stage;
        }
        return true;
      });

    return NextResponse.json({
      success: true,
      claims: enrichedClaims,
      counts,
      permissions: {
        canEvaluate: auth.canEvaluate,
        isAdmin: auth.isAdmin,
        userId: auth.userId,
        userName: auth.userName,
        roles: auth.roles,
      },
      telegram: {
        configured: Boolean(tgCfg.chatId && tgCfg.enabled),
        title: tgCfg.title,
      },
    });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error al consultar reclamos.' }, { status: 500 });
  }
}

async function loadOrderSheetEnrichment(
  orderId?: string | null,
  affectedItems?: Array<{ product_id?: string | null; product_name?: string }>
): Promise<{
  orderCategory: string;
  adSource: string;
  orderMedium: string;
  freightType: string;
  freightCost: number;
  depositOrPaidAmount: number;
  paymentMethod: string;
  whaticketLink: string;
  items: Array<{ name: string; sku?: string; quantity: number; unitPrice: number }>;
}> {
  if (!orderId || !/^[0-9a-f-]{36}$/i.test(orderId)) {
    return {
      orderCategory: '',
      adSource: '',
      orderMedium: '',
      freightType: '',
      freightCost: 0,
      depositOrPaidAmount: 0,
      paymentMethod: '',
      whaticketLink: '',
      items: [],
    };
  }

  const [{ data: ord }, { data: rawItems }] = await Promise.all([
    supabaseAdmin
      .from('orders')
      .select(`
        id, category, freight_type, totals, whaticket_link,
        payment_methods:payment_method_id(name),
        advertising_sources:advertising_source_id(name),
        order_mediums:order_medium_id(name)
      `)
      .eq('id', orderId)
      .maybeSingle(),
    supabaseAdmin
      .from('order_items')
      .select('product_id, product_name, quantity, unit_price, products(sku)')
      .eq('order_id', orderId),
  ]);

  const pmObj = Array.isArray(ord?.payment_methods) ? ord.payment_methods[0] : ord?.payment_methods;
  const adObj = Array.isArray(ord?.advertising_sources) ? ord.advertising_sources[0] : ord?.advertising_sources;
  const medObj = Array.isArray(ord?.order_mediums) ? ord.order_mediums[0] : ord?.order_mediums;
  const totals = (ord?.totals || {}) as { freight?: number; deposit_amount?: number };

  const affectedIds = new Set((affectedItems || []).map(a => a.product_id).filter(Boolean));
  const affectedNames = new Set((affectedItems || []).map(a => String(a.product_name || '').trim().toLowerCase()).filter(Boolean));

  const mapped = (rawItems || []).map((it: {
    product_id?: string | null;
    product_name?: string | null;
    quantity?: number | null;
    unit_price?: number | null;
    products?: { sku?: string | null } | Array<{ sku?: string | null }> | null;
  }) => {
    const prodObj = Array.isArray(it.products) ? it.products[0] : it.products;
    const isAffected =
      (it.product_id && affectedIds.has(it.product_id)) ||
      affectedNames.has(String(it.product_name || '').trim().toLowerCase());
    return {
      name: String(it.product_name || 'Producto'),
      sku: prodObj?.sku || undefined,
      quantity: Number(it.quantity || 1),
      unitPrice: Number(it.unit_price || 0),
      isAffected,
    };
  });

  // Ordenar colocando primero el/los producto(s) afectados para que la fórmula en col B (&AG) muestre el artículo del reclamo
  mapped.sort((a, b) => (a.isAffected === b.isAffected ? 0 : a.isAffected ? -1 : 1));

  return {
    orderCategory: String(ord?.category || ''),
    adSource: String((adObj as { name?: string } | null)?.name || ''),
    orderMedium: String((medObj as { name?: string } | null)?.name || ''),
    freightType: String(ord?.freight_type || ''),
    freightCost: Number(totals.freight || 0),
    depositOrPaidAmount: Number(totals.deposit_amount || 0),
    paymentMethod: String((pmObj as { name?: string } | null)?.name || ''),
    whaticketLink: String(ord?.whaticket_link || ''),
    items: mapped.map(({ name, sku, quantity, unitPrice }) => ({ name, sku, quantity, unitPrice })),
  };
}

export async function POST(req: Request) {
  const auth = await authorizeClaimsUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const orderId = body?.orderId ? String(body.orderId).trim() : null;
    interface OrderAutoFillRow {
      id: string;
      legacy_code?: string | null;
      customer_name?: string | null;
      order_date?: string | null;
      initial_delivery_date?: string | null;
      max_delivery_date?: string | null;
      locality?: string | null;
      address?: string | null;
      google_maps_link?: string | null;
      whaticket_link?: string | null;
      channel?: string | null;
      invoice_cuit?: string | null;
      payment_status?: string | null;
      client_id?: string | null;
      clients?: { business_name?: string; phone_primary?: string; phone_secondary?: string; email?: string; tax_id?: string } | Array<{ business_name?: string; phone_primary?: string; phone_secondary?: string; email?: string; tax_id?: string }> | null;
      shipping_address_snapshot?: { phone?: string; contact_phone?: string } | null;
      sellers?: { full_name?: string } | Array<{ full_name?: string }> | null;
      payment_methods?: { name?: string } | Array<{ name?: string }> | null;
    }
    let orderData: OrderAutoFillRow | null = null;

    if (orderId && /^[0-9a-f-]{36}$/i.test(orderId)) {
      const { data } = await supabaseAdmin
        .from('orders')
        .select(`
          id, legacy_code, customer_name, order_date, initial_delivery_date, max_delivery_date,
          locality, address, google_maps_link, whaticket_link, channel, invoice_cuit,
          payment_status, client_id, shipping_address_snapshot,
          clients(business_name, phone_primary, phone_secondary, email, tax_id),
          sellers:seller_id(full_name),
          payment_methods:payment_method_id(name)
        `)
        .eq('id', orderId)
        .maybeSingle();
      orderData = data;
    }

    const clientObj = Array.isArray(orderData?.clients) ? orderData.clients[0] : orderData?.clients;
    const sellerObj = Array.isArray(orderData?.sellers) ? orderData.sellers[0] : orderData?.sellers;
    const pmObj = Array.isArray(orderData?.payment_methods) ? orderData.payment_methods[0] : orderData?.payment_methods;

    const claimCode = String(body?.claimCode || '').trim().toUpperCase() || (await generateNextClaimCode());
    const orderCode = String(body?.orderCode || orderData?.legacy_code || '').trim().toUpperCase();
    const claimDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.claimDate || ''))
      ? String(body.claimDate)
      : argentinaTodayISO();
    const customerName = String(body?.customerName || orderData?.customer_name || '').trim();
    const detail = String(body?.detail || '').trim();
    const claimCategory = String(body?.claimCategory || '').trim();
    const affectedItems = Array.isArray(body?.affectedItems) ? body.affectedItems : [];
    const attachments: string[] = Array.isArray(body?.attachments)
      ? body.attachments.map((u: unknown) => String(u || '').trim()).filter(Boolean)
      : [];

    if (!customerName && !orderCode) {
      return NextResponse.json({ error: 'Indicá al menos el cliente o el código de pedido.' }, { status: 400 });
    }
    if (!detail) {
      return NextResponse.json({ error: 'Describí qué sucedió en el reclamo para poder evaluarlo.' }, { status: 400 });
    }

    const productType = String(body?.productType || '').trim() ||
      affectedItems
        .map((i: { product_name?: string; affected_qty?: number; quantity?: number }) => `${i.product_name || 'Producto'}${Number(i.affected_qty || i.quantity) > 1 ? ` x${i.affected_qty || i.quantity}` : ''}`)
        .join(', ');

    const snapshotPhone = orderData?.shipping_address_snapshot?.phone || orderData?.shipping_address_snapshot?.contact_phone || '';
    const phone = String(body?.phone || clientObj?.phone_primary || snapshotPhone || '').trim();
    const phone2 = String(body?.phone2 || clientObj?.phone_secondary || '').trim();
    const locality = String(body?.locality || orderData?.locality || '').trim();
    const address = String(body?.address || orderData?.address || '').trim();
    const mapsLink = String(body?.mapsLink || orderData?.google_maps_link || '').trim();
    const whaticketLink = String(body?.whaticketLink || orderData?.whaticket_link || '').trim();
    const sellerName = String(body?.sellerName || sellerObj?.full_name || auth.userName || '').trim();
    const saleOrigin = String(body?.saleOrigin || orderData?.channel || '').trim();
    const paymentMethod = String(body?.paymentMethod || pmObj?.name || '').trim();
    const paymentStatus = String(body?.paymentStatus || orderData?.payment_status || '').trim();
    const dniCuit = String(body?.dniCuit || orderData?.invoice_cuit || clientObj?.tax_id || '').trim();
    const email = String(body?.email || clientObj?.email || '').trim();
    const orderDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.orderDate || ''))
      ? String(body.orderDate)
      : (orderData?.order_date ? String(orderData.order_date).slice(0, 10) : null);
    const deliveryDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.deliveryDate || ''))
      ? String(body.deliveryDate)
      : (orderData?.initial_delivery_date ? String(orderData.initial_delivery_date).slice(0, 10) : null);
    const deadlineDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.deadlineDate || ''))
      ? String(body.deadlineDate)
      : (orderData?.max_delivery_date ? String(orderData.max_delivery_date).slice(0, 10) : null);

    const groupMessage = String(body?.groupMessage || '').trim() || buildPlainGroupMessage({
      claim_code: claimCode,
      customer_name: customerName,
      order_code: orderCode,
      phone,
      locality,
      seller_name: sellerName,
      product_type: productType,
      claim_category: claimCategory,
      detail,
      whaticket_link: whaticketLink,
      claim_date: claimDate,
    });

    const record = {
      claim_code: claimCode,
      order_id: orderData?.id || null,
      client_id: body?.clientId || orderData?.client_id || null,
      order_code: orderCode,
      claim_date: claimDate,
      delivery_date: deliveryDate,
      order_date: orderDate,
      deadline_date: deadlineDate,
      customer_name: customerName,
      phone,
      phone2,
      email,
      detail,
      group_message: groupMessage,
      sale_origin: saleOrigin,
      seller_name: sellerName,
      status: 'En evaluación',
      workflow_stage: 'en_evaluacion',
      claim_category: claimCategory,
      affected_items: affectedItems,
      attachments,
      whaticket_link: whaticketLink,
      locality,
      address,
      maps_link: mapsLink,
      product_type: productType,
      payment_method: paymentMethod,
      dni_cuit: dniCuit,
      payment_status: paymentStatus,
      source: 'erp' as const,
      created_by: auth.userId,
    };

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from('customer_claims')
      .insert(record)
      .select('*')
      .single();

    if (insErr || !inserted) {
      throw new Error(insErr?.message || 'No se pudo registrar el reclamo en el ERP.');
    }

    // 1. Respaldo completo (reclamo + pedido original con categoría, flete, fórmulas e ítems) en Reclamos general -> Pendientes
    const orderSheetData = await loadOrderSheetEnrichment(inserted.order_id, affectedItems);
    const sheetSync = await appendClaimToGoogleSheet({
      claimCode: inserted.claim_code,
      groupMessage: inserted.group_message,
      claimDate: inserted.claim_date,
      orderCode: inserted.order_code,
      deliveryDate: inserted.delivery_date,
      orderDate: inserted.order_date,
      deadlineDate: inserted.deadline_date,
      customerName: inserted.customer_name,
      phone: inserted.phone,
      phone2: inserted.phone2,
      email: inserted.email,
      whaticketLink: inserted.whaticket_link || orderSheetData.whaticketLink,
      adSource: orderSheetData.adSource,
      detail: inserted.detail,
      saleOrigin: orderSheetData.orderMedium || inserted.sale_origin,
      sellerName: inserted.seller_name,
      status: 'En revisión',
      locality: inserted.locality,
      address: inserted.address,
      mapsLink: inserted.maps_link,
      orderCategory: orderSheetData.orderCategory,
      productType: inserted.product_type,
      paymentMethod: inserted.payment_method || orderSheetData.paymentMethod,
      dniCuit: inserted.dni_cuit,
      paymentStatus: inserted.payment_status,
      depositOrPaidAmount: orderSheetData.depositOrPaidAmount,
      freightType: orderSheetData.freightType,
      freightCost: orderSheetData.freightCost,
      items: orderSheetData.items,
    });

    // 2. Envío automático a Telegram con fotos (si está activado y el grupo está configurado)
    let telegramSync: { sent: boolean; messageIds?: number[]; error?: string; notConfigured?: boolean } = { sent: false };
    if (body?.sendToTelegram !== false) {
      telegramSync = await sendClaimToTelegramGroup(inserted, attachments);
    }

    const syncUpdate: Record<string, unknown> = {
      sheet_row_number: sheetSync.rowNumber ?? null,
      sheet_synced_at: sheetSync.success ? new Date().toISOString() : null,
      sheet_sync_error: sheetSync.success ? null : (sheetSync.message || 'Error al respaldar en Sheets'),
      updated_at: new Date().toISOString(),
    };
    if (telegramSync.sent) {
      syncUpdate.telegram_sent_at = new Date().toISOString();
      syncUpdate.telegram_message_ids = telegramSync.messageIds || [];
      syncUpdate.telegram_error = null;
    } else if (telegramSync.error && !telegramSync.notConfigured) {
      syncUpdate.telegram_error = telegramSync.error;
    }

    const { data: finalClaim } = await supabaseAdmin
      .from('customer_claims')
      .update(syncUpdate)
      .eq('id', inserted.id)
      .select('*')
      .single();

    return NextResponse.json({
      success: true,
      claim: finalClaim || inserted,
      sheetSync,
      telegramSync,
    });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error al crear reclamo.' }, { status: 500 });
  }
}

export async function PATCH(req: Request) {
  const auth = await authorizeClaimsUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = await req.json();
    const action = String(body?.action || '').trim();

    // A. Guardar configuración de grupo Telegram (solo admin)
    if (action === 'save-telegram-config') {
      if (!auth.isAdmin) {
        return NextResponse.json({ error: 'Solo administradores pueden configurar el grupo de Telegram.' }, { status: 403 });
      }
      const chatId = String(body?.chatId || '').trim();
      const title = String(body?.title || 'Grupo de Reclamos').trim();
      const enabled = body?.enabled !== false && Boolean(chatId);
      const { error } = await supabaseAdmin
        .from('site_settings')
        .upsert(
          {
            id: TELEGRAM_CONFIG_KEY,
            value: JSON.stringify({ chat_id: chatId, title, enabled }),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'id' }
        );
      if (error) throw error;
      return NextResponse.json({ success: true, config: { chatId, title, enabled } });
    }

    const id = String(body?.id || '').trim();
    if (!id) return NextResponse.json({ error: 'ID de reclamo requerido.' }, { status: 400 });

    const { data: existing, error: readErr } = await supabaseAdmin
      .from('customer_claims')
      .select('*')
      .eq('id', id)
      .single();

    if (readErr || !existing) {
      return NextResponse.json({ error: 'Reclamo no encontrado.' }, { status: 404 });
    }

    // B. Reintentar respaldo completo en Google Sheets (siempre replica toda la fila del pedido + estado actual)
    if (action === 'retry-sheet' || body?.retrySheetSync === true) {
      const orderSheetData = await loadOrderSheetEnrichment(
        existing.order_id,
        Array.isArray(existing.affected_items) ? existing.affected_items : []
      );
      const sheetStatus =
        existing.workflow_stage === 'anulado'
          ? '❌ Anulado'
          : existing.workflow_stage === 'resuelto'
            ? '🔹 Pasado'
            : existing.workflow_stage === 'aceptado'
              ? 'Resuelto - Pasar a planilla'
              : existing.workflow_stage === 'rechazado'
                ? 'Rechazado'
                : 'En revisión';

      const sheetSync = await appendClaimToGoogleSheet({
        claimCode: existing.claim_code,
        rowNumber: existing.sheet_row_number,
        groupMessage: existing.group_message,
        claimDate: existing.claim_date,
        orderCode: existing.order_code,
        deliveryDate: existing.delivery_date,
        orderDate: existing.order_date,
        deadlineDate: existing.deadline_date,
        customerName: existing.customer_name,
        phone: existing.phone,
        phone2: existing.phone2,
        email: existing.email,
        whaticketLink: existing.whaticket_link || orderSheetData.whaticketLink,
        adSource: orderSheetData.adSource,
        detail: existing.detail,
        saleOrigin: orderSheetData.orderMedium || existing.sale_origin,
        sellerName: existing.seller_name,
        status: sheetStatus,
        locality: existing.locality,
        address: existing.address,
        mapsLink: existing.maps_link,
        orderCategory: orderSheetData.orderCategory,
        productType: existing.product_type,
        paymentMethod: existing.payment_method || orderSheetData.paymentMethod,
        dniCuit: existing.dni_cuit,
        paymentStatus: existing.payment_status,
        depositOrPaidAmount: orderSheetData.depositOrPaidAmount,
        freightType: orderSheetData.freightType,
        freightCost: orderSheetData.freightCost,
        items: orderSheetData.items,
      });

      await supabaseAdmin
        .from('customer_claims')
        .update({
          sheet_row_number: sheetSync.rowNumber ?? existing.sheet_row_number ?? null,
          sheet_synced_at: sheetSync.success ? new Date().toISOString() : existing.sheet_synced_at,
          sheet_sync_error: sheetSync.success ? null : (sheetSync.message || 'Error al respaldar en Sheets'),
          updated_at: new Date().toISOString(),
        })
        .eq('id', id);

      return NextResponse.json({ success: sheetSync.success, sheetSync });
    }

    // C. Enviar o reenviar a Telegram
    if (action === 'send-telegram') {
      if (existing.workflow_stage === 'anulado') {
        return NextResponse.json({ error: 'No se puede enviar a Telegram un reclamo anulado.' }, { status: 400 });
      }
      const attachments: string[] = Array.isArray(existing.attachments) ? existing.attachments : [];
      const telegramSync = await sendClaimToTelegramGroup(existing, attachments);
      await supabaseAdmin
        .from('customer_claims')
        .update({
          telegram_sent_at: telegramSync.sent ? new Date().toISOString() : existing.telegram_sent_at,
          telegram_message_ids: telegramSync.sent ? (telegramSync.messageIds || []) : existing.telegram_message_ids,
          telegram_error: telegramSync.sent ? null : (telegramSync.error || 'No se pudo enviar a Telegram'),
          updated_at: new Date().toISOString(),
        })
        .eq('id', id);
      return NextResponse.json({ success: telegramSync.sent, telegramSync });
    }

    // D. ETAPA 2: Decisión (Aceptar / Rechazar) — solo admin, administracion, logistica
    if (action === 'decide') {
      if (!auth.canEvaluate) {
        return NextResponse.json(
          { error: 'Solo Administradores, Administración o Logística pueden aceptar o rechazar reclamos.' },
          { status: 403 }
        );
      }
      if (existing.workflow_stage === 'anulado') {
        return NextResponse.json({ error: 'Este reclamo fue anulado y no se puede evaluar.' }, { status: 400 });
      }
      if (existing.workflow_stage === 'resuelto') {
        return NextResponse.json({ error: 'Este reclamo ya fue resuelto y no se puede cambiar su decisión.' }, { status: 400 });
      }

      const decision = String(body?.decision || '').trim().toLowerCase();
      if (decision !== 'aceptado' && decision !== 'rechazado') {
        return NextResponse.json({ error: 'Indicá si el reclamo se acepta o se rechaza.' }, { status: 400 });
      }

      const decisionType = decision === 'aceptado' ? String(body?.decisionType || 'cambio').trim().toLowerCase() : null;
      if (decision === 'aceptado' && !['cambio', 'devolucion', 'garantia', 'despacho', 'bonificacion'].includes(decisionType || '')) {
        return NextResponse.json({ error: 'Seleccioná un tipo de resolución válido.' }, { status: 400 });
      }

      const decisionNotes = String(body?.decisionNotes || '').trim();
      if (decision === 'rechazado' && !decisionNotes) {
        return NextResponse.json({ error: 'Indicá el motivo del rechazo para que el equipo pueda responder al cliente.' }, { status: 400 });
      }

      const nextStatus = decision === 'aceptado'
        ? `Aceptado (${DECISION_TYPE_LABELS[decisionType!] || decisionType})`
        : 'Rechazado';

      const detailWithDecision = decisionNotes
        ? `${existing.detail || ''}\n[Decisión ${auth.userName}: ${nextStatus} — ${decisionNotes}]`.trim()
        : existing.detail;

      const { data: updated, error: updErr } = await supabaseAdmin
        .from('customer_claims')
        .update({
          workflow_stage: decision,
          decision,
          decision_type: decisionType,
          decision_notes: decisionNotes,
          decided_by: auth.userId,
          decided_by_name: auth.userName,
          decided_at: new Date().toISOString(),
          status: nextStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select('*')
        .single();

      if (updErr || !updated) throw updErr || new Error('No se pudo guardar la decisión.');

      // En Reclamos general -> Pendientes usamos los estados exactos de la pestaña Validacion reclamos
      const sheetStatus = decision === 'aceptado' ? 'Resuelto - Pasar a planilla' : 'Rechazado';
      const sheetSync = await updateClaimInGoogleSheet({
        claimCode: updated.claim_code,
        rowNumber: updated.sheet_row_number,
        status: sheetStatus,
        detail: detailWithDecision,
      });

      await supabaseAdmin
        .from('customer_claims')
        .update({
          sheet_row_number: sheetSync.rowNumber ?? updated.sheet_row_number ?? null,
          sheet_synced_at: sheetSync.success ? new Date().toISOString() : updated.sheet_synced_at,
          sheet_sync_error: sheetSync.success ? null : (sheetSync.message || updated.sheet_sync_error),
        })
        .eq('id', id);

      if (body?.notifyTelegram !== false) {
        const icon = decision === 'aceptado' ? '✅' : '❌';
        const tgLines = [
          `${icon} <b>RECLAMO ${escapeHtml(updated.claim_code)} · ${escapeHtml(nextStatus.toUpperCase())}</b>`,
          `👤 <b>Cliente:</b> ${escapeHtml(updated.customer_name || 'S/D')}${updated.order_code ? ` · 📦 <code>${escapeHtml(updated.order_code)}</code>` : ''}`,
          `🧑‍⚖️ <b>Evaluó:</b> ${escapeHtml(auth.userName)}`,
        ];
        if (decisionNotes) tgLines.push(`💬 <b>Nota:</b> ${escapeHtml(decisionNotes)}`);
        if (decision === 'aceptado') {
          tgLines.push(`➡️ <i>Habilitado en el ERP para cargar ${escapeHtml(DECISION_TYPE_LABELS[decisionType!] || 'la resolución')}.</i>`);
        }
        await sendDecisionNoticeToTelegram(tgLines.join('\n'), updated.claim_code);
      }

      return NextResponse.json({ success: true, claim: updated, sheetSync });
    }

    // E. Reabrir un reclamo (volver a evaluación si aún no está resuelto ni anulado)
    if (action === 'reopen') {
      if (!auth.canEvaluate) {
        return NextResponse.json({ error: 'Sin permiso para reabrir reclamos.' }, { status: 403 });
      }
      if (existing.workflow_stage === 'anulado') {
        return NextResponse.json({ error: 'No se puede reabrir un reclamo anulado.' }, { status: 400 });
      }
      if (existing.workflow_stage === 'resuelto') {
        return NextResponse.json({ error: 'No se puede reabrir un reclamo ya resuelto.' }, { status: 400 });
      }
      const { data: updated, error: updErr } = await supabaseAdmin
        .from('customer_claims')
        .update({
          workflow_stage: 'en_evaluacion',
          decision: null,
          decision_type: null,
          status: 'En evaluación',
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select('*')
        .single();
      if (updErr || !updated) throw updErr || new Error('Error al reabrir reclamo.');

      await updateClaimInGoogleSheet({
        claimCode: updated.claim_code,
        rowNumber: updated.sheet_row_number,
        status: 'En evaluación',
      });

      return NextResponse.json({ success: true, claim: updated });
    }

    // E2. Anular un reclamo (solo quien lo creó o un administrador, dejando motivo lógico obligatorio)
    if (action === 'annul') {
      const permCheck = evaluateClaimAnnulmentPermission(existing, {
        userId: auth.userId,
        isAdmin: auth.isAdmin,
      });
      if (!permCheck.allowed) {
        return NextResponse.json({ error: permCheck.error }, { status: permCheck.status });
      }

      const reasonCheck = validateAnnulmentReason(body?.reason ?? body?.annulmentReason);
      if (!reasonCheck.valid) {
        return NextResponse.json({ error: reasonCheck.error }, { status: 400 });
      }

      const nowIso = new Date().toISOString();
      const detailWithAnnulment = [
        existing.detail,
        `[Anulado por ${auth.userName}: ${reasonCheck.reason}]`,
      ].filter(Boolean).join('\n');

      const { data: updated, error: updErr } = await supabaseAdmin
        .from('customer_claims')
        .update({
          workflow_stage: 'anulado',
          status: 'Anulado',
          annulment_reason: reasonCheck.reason,
          annulled_by: auth.userId,
          annulled_by_name: auth.userName,
          annulled_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', id)
        .select('*')
        .single();

      if (updErr || !updated) throw updErr || new Error('No se pudo anular el reclamo.');

      const sheetSync = await updateClaimInGoogleSheet({
        claimCode: updated.claim_code,
        rowNumber: updated.sheet_row_number,
        status: '❌ Anulado',
        detail: detailWithAnnulment,
      });

      const { data: syncedClaim } = await supabaseAdmin
        .from('customer_claims')
        .update({
          sheet_row_number: sheetSync.rowNumber ?? updated.sheet_row_number ?? null,
          sheet_synced_at: sheetSync.success ? new Date().toISOString() : updated.sheet_synced_at,
          sheet_sync_error: sheetSync.success ? null : (sheetSync.message || updated.sheet_sync_error),
        })
        .eq('id', id)
        .select('*')
        .single();

      if (body?.notifyTelegram !== false) {
        const tgLines = [
          `🚫 <b>RECLAMO ${escapeHtml(updated.claim_code)} · ANULADO</b>`,
          `👤 <b>Cliente:</b> ${escapeHtml(updated.customer_name || 'S/D')}${updated.order_code ? ` · 📦 <code>${escapeHtml(updated.order_code)}</code>` : ''}`,
          `🙋 <b>Anuló:</b> ${escapeHtml(auth.userName)}`,
          `💬 <b>Motivo:</b> ${escapeHtml(reasonCheck.reason)}`,
        ];
        await sendDecisionNoticeToTelegram(tgLines.join('\n'), updated.claim_code);
      }

      return NextResponse.json({ success: true, claim: syncedClaim || updated, sheetSync });
    }

    // F. ETAPA 3: Ejecutar resolución (Cambio / Devolución / Garantía / Despacho / Bonificación) SOLO si está Aceptado
    if (action === 'execute-resolution') {
      if (existing.workflow_stage !== 'aceptado') {
        return NextResponse.json(
          { error: 'Solo se puede cargar un cambio o devolución sobre reclamos previamente Aceptados.' },
          { status: 400 }
        );
      }

      const opType = String(body?.opType || existing.decision_type || 'cambio').trim().toLowerCase();
      if (!['cambio', 'devolucion', 'garantia', 'despacho', 'bonificacion'].includes(opType)) {
        return NextResponse.json({ error: 'Tipo de resolución inválido.' }, { status: 400 });
      }

      const returnedItems: Array<{
        product_id: string;
        product_name?: string;
        quantity: number;
        unit_price: number;
        restock_action: 'reingreso_stock' | 'descarte_defectuoso';
        fault_responsibility?: 'cliente' | 'proveedor' | 'fabrica' | 'fletero' | 'zono';
        factory_disposition?: 'inutilizable' | 'para_reparar' | 'recuperable' | null;
        responsible_name?: string;
        mark_warranty?: boolean;
        serial_number?: string;
        warranty_issue?: string;
      }> = Array.isArray(body?.returnedItems)
        ? body.returnedItems.filter((i: { product_id?: string; quantity?: number } | null) => Boolean(i && i.product_id && Number(i.quantity) > 0))
        : [];

      const exchangeItems: Array<{
        product_id: string;
        product_name?: string;
        quantity: number;
        unit_price: number;
      }> = Array.isArray(body?.exchangeItems)
        ? body.exchangeItems.filter((i: { product_id?: string; quantity?: number } | null) => Boolean(i && i.product_id && Number(i.quantity) > 0))
        : [];

      const resolutionNotes = String(body?.resolutionNotes || '').trim();
      const createLogisticsOrder = body?.createLogisticsOrder !== false;
      const settlementMethod = String(body?.settlementMethod || 'sin_diferencia').trim();
      const paymentMethodId = body?.paymentMethodId ? String(body.paymentMethodId).trim() : null;

      if (returnedItems.length === 0 && exchangeItems.length === 0 && !resolutionNotes) {
        return NextResponse.json(
          { error: 'Indicá al menos un producto a devolver/reemplazar o una nota de resolución.' },
          { status: 400 }
        );
      }

      const totalReturned = returnedItems.reduce((sum, i) => sum + Number(i.quantity) * Number(i.unit_price || 0), 0);
      const totalExchange = exchangeItems.reduce((sum, i) => sum + Number(i.quantity) * Number(i.unit_price || 0), 0);
      const differenceAmount = opType === 'bonificacion'
        ? -Math.abs(Number(body?.bonificationAmount || 0))
        : totalExchange - totalReturned;

      // Verificar caja abierta SOLO si realmente hay movimiento de caja en efectivo / egreso
      let openRegister: { id: string; expected_balance_ars?: number | null } | null = null;
      let paymentMethodName = 'Postventa';
      if (paymentMethodId) {
        const { data: pm } = await supabaseAdmin
          .from('payment_methods')
          .select('id, name')
          .eq('id', paymentMethodId)
          .maybeSingle();
        if (pm?.name) paymentMethodName = pm.name;
      }
      const isCashPayment = /efectivo|^contado$/i.test(paymentMethodName);
      const needsCashRegister = differenceAmount !== 0 && settlementMethod === 'caja' && (isCashPayment || differenceAmount < 0);

      if (needsCashRegister) {
        const { data: regs } = await supabaseAdmin
          .from('cash_registers')
          .select('*')
          .eq('status', 'Abierta')
          .order('opened_at', { ascending: false })
          .limit(1);
        openRegister = regs?.[0] || null;
        if (!openRegister) {
          return NextResponse.json(
            { error: 'No hay una caja diaria abierta para registrar el movimiento de efectivo. Abrí caja o imputalo a Cuenta Corriente / Sin movimiento.' },
            { status: 400 }
          );
        }
      }

      // Buscar pedido vinculado si existe
      const linkedOrderId = body?.orderId || existing.order_id || null;
      let orderRow: {
        id: string;
        legacy_code?: string | null;
        customer_name?: string | null;
        client_id?: string | null;
        seller_id?: string | null;
        locality?: string | null;
        address?: string | null;
        google_maps_link?: string | null;
        shipping_address_id?: string | null;
        shipping_address_snapshot?: unknown;
        payment_method_id?: string | null;
        logistics_zone_id?: string | null;
      } | null = null;
      if (linkedOrderId) {
        const { data } = await supabaseAdmin
          .from('orders')
          .select('*')
          .eq('id', linkedOrderId)
          .maybeSingle();
        orderRow = data;
      }

      // 1. Insertar returns_exchanges si hay order_id vinculado
      let returnExchangeId: string | null = null;
      if (orderRow?.id) {
        const retType = opType === 'bonificacion' ? 'devolucion' : opType;
        const { data: retEx, error: retExErr } = await supabaseAdmin
          .from('returns_exchanges')
          .insert({
            order_id: orderRow.id,
            claim_id: existing.id,
            claim_code: existing.claim_code,
            type: retType,
            status: 'Resuelto',
            reason: `[${existing.claim_code}] ${CATEGORY_LABELS[existing.claim_category] || existing.claim_category || DECISION_TYPE_LABELS[opType] || opType}`,
            notes: existing.detail || null,
            whaticket_link: existing.whaticket_link || null,
            problem_explanation: existing.detail || null,
            resolution_message: resolutionNotes || existing.decision_notes || `Resuelto desde ${existing.claim_code}`,
            attachments: Array.isArray(existing.attachments) && existing.attachments.length > 0 ? existing.attachments : null,
            refund_amount: totalReturned,
            exchange_amount: totalExchange,
            difference_amount: differenceAmount,
            created_by: auth.userId,
          })
          .select('id')
          .single();

        if (retExErr) throw retExErr;
        returnExchangeId = retEx.id;

        if (returnedItems.length > 0) {
          const allowedResponsibilities = new Set(['cliente', 'proveedor', 'fabrica', 'fletero', 'zono']);
          const allowedFactoryDispositions = new Set(['inutilizable', 'para_reparar', 'recuperable']);
          const { error: riErr } = await supabaseAdmin.from('return_items').insert(
            returnedItems.map(i => {
              const restockAction = i.restock_action === 'descarte_defectuoso' ? 'descarte_defectuoso' : 'reingreso_stock';
              const rawResp = String(i.fault_responsibility || '').trim().toLowerCase();
              const faultResponsibility =
                restockAction === 'reingreso_stock'
                  ? (allowedResponsibilities.has(rawResp) ? rawResp : 'cliente')
                  : (allowedResponsibilities.has(rawResp) ? rawResp : (i.mark_warranty || opType === 'garantia' ? 'proveedor' : 'zono'));
              const rawDisp = String(i.factory_disposition || '').trim().toLowerCase();
              const factoryDisposition =
                restockAction === 'descarte_defectuoso' && faultResponsibility === 'fabrica'
                  ? (allowedFactoryDispositions.has(rawDisp) ? rawDisp : 'inutilizable')
                  : null;
              return {
                return_id: returnExchangeId,
                product_id: i.product_id,
                quantity: Number(i.quantity),
                unit_price: Number(i.unit_price || 0),
                restock_action: restockAction,
                fault_responsibility: faultResponsibility,
                factory_disposition: factoryDisposition,
                responsible_name: String(i.responsible_name || '').trim().slice(0, 160),
              };
            })
          );
          if (riErr) throw riErr;
        }

        if (exchangeItems.length > 0) {
          const { error: eiErr } = await supabaseAdmin.from('exchange_items').insert(
            exchangeItems.map(i => ({
              return_id: returnExchangeId,
              product_id: i.product_id,
              quantity: Number(i.quantity),
              unit_price: Number(i.unit_price || 0),
            }))
          );
          if (eiErr) throw eiErr;
        }

        // Garantías al proveedor externo si corresponde
        const warrantyTargets = returnedItems.filter(
          i =>
            i.restock_action === 'descarte_defectuoso' &&
            (i.mark_warranty || i.fault_responsibility === 'proveedor' || (opType === 'garantia' && i.fault_responsibility !== 'fabrica' && i.fault_responsibility !== 'fletero' && i.fault_responsibility !== 'zono'))
        );
        if (warrantyTargets.length > 0) {
          const { data: fallbackSuppliers } = await supabaseAdmin.from('suppliers').select('id').limit(1);
          const fallbackSupplierId = fallbackSuppliers?.[0]?.id || null;
          const warrantyRows: Array<Record<string, unknown>> = [];

          for (const item of warrantyTargets) {
            const { data: rels } = await supabaseAdmin
              .from('product_supplier_relations')
              .select('supplier_id')
              .eq('product_id', item.product_id)
              .limit(1);
            const supplierId = rels?.[0]?.supplier_id || fallbackSupplierId;
            if (supplierId) {
              warrantyRows.push({
                return_id: returnExchangeId,
                product_id: item.product_id,
                supplier_id: supplierId,
                serial_number: item.serial_number || null,
                issue_description: item.warranty_issue || existing.detail || `Garantía ${existing.claim_code}`,
                customer_resolution: 'pendiente',
                supplier_claim_status: 'no_reclamado',
                notes: resolutionNotes || existing.decision_notes || null,
              });
            }
          }

          if (warrantyRows.length > 0) {
            const { error: wErr } = await supabaseAdmin.from('warranty_claims').insert(warrantyRows);
            if (wErr) throw wErr;
          }
        }
      }

      // 2. Impacto en Caja / Cuenta Corriente solo si hay diferencia económica
      if (differenceAmount !== 0 && settlementMethod !== 'sin_diferencia') {
        const clientId = orderRow?.client_id || existing.client_id || null;
        if (settlementMethod === 'caja' && openRegister) {
          const isRefund = differenceAmount < 0;
          const amt = Math.abs(differenceAmount);
          const { data: txData, error: txErr } = await supabaseAdmin
            .from('cash_transactions')
            .insert({
              register_id: openRegister.id,
              type: isRefund ? 'egreso' : 'ingreso',
              category: isRefund ? 'devolucion_reembolso' : 'cobro_pedido',
              amount: amt,
              currency: 'ARS',
              exchange_rate: 1.0,
              payment_method_id: paymentMethodId,
              reference_id: returnExchangeId || existing.id,
              notes: `Resolución Reclamo ${existing.claim_code}${existing.order_code ? ` (Pedido ${existing.order_code})` : ''}. ${resolutionNotes || existing.detail || ''}`.trim(),
              created_by: auth.userId,
            })
            .select('id')
            .single();
          if (txErr) throw txErr;

          const nextExpected = Number(openRegister.expected_balance_ars || 0) + (isRefund ? -amt : amt);
          await supabaseAdmin
            .from('cash_registers')
            .update({ expected_balance_ars: nextExpected })
            .eq('id', openRegister.id);

          if (clientId && orderRow?.id) {
            await supabaseAdmin.from('client_payments').insert({
              client_id: clientId,
              order_id: orderRow.id,
              amount: -differenceAmount,
              currency: 'ARS',
              exchange_rate: 1.0,
              payment_method_id: paymentMethodId,
              cash_transaction_id: txData.id,
              notes: `Ajuste postventa ${existing.claim_code} (${paymentMethodName})`,
            });
          }
        } else if (settlementMethod === 'cuenta_corriente' && clientId && orderRow?.id) {
          await supabaseAdmin.from('client_payments').insert({
            client_id: clientId,
            order_id: orderRow.id,
            amount: -differenceAmount,
            currency: 'ARS',
            exchange_rate: 1.0,
            payment_method_id: paymentMethodId || 'a3a890a8-b677-4b7b-8ffb-d36c2e7b5ad3',
            notes: `Ajuste postventa ${existing.claim_code} en Cuenta Corriente. ${resolutionNotes || ''}`.trim(),
          });
        }
      }

      // 3. Generar pedido logístico CAMBxxxx si hay retiro o entrega + registrar en Central pedidos (🔹 Pasado) y Entregas Actual -> Vendedores (🔸 Validado)
      let exchangeOrderId: string | null = null;
      let exchangeOrderCode = '';
      let operationalSheetsSync: {
        central?: { success: boolean; sheetName?: string; rowNumbers?: number[]; message?: string };
        deliveriesCurrent?: { success: boolean; sheetName?: string; rowNumbers?: number[]; message?: string };
      } | null = null;
      if (createLogisticsOrder && (exchangeItems.length > 0 || returnedItems.length > 0)) {
        const sellerId = orderRow?.seller_id || auth.userId;
        const returnSummary = returnedItems
          .map(i => `${i.quantity}x ${i.product_name || 'Producto'} (${i.restock_action === 'reingreso_stock' ? 'Reingresar a stock' : 'Descarte defectuoso'})`)
          .join('\n- ');
        const deliveryNotes =
          `🔄 RECLAMO APROBADO ${existing.claim_code}${existing.order_code ? ` (Ped. Orig: ${existing.order_code})` : ''} (${DECISION_TYPE_LABELS[opType] || opType})\n` +
          (returnedItems.length > 0 ? `➡️ RETIRAR DEL CLIENTE:\n- ${returnSummary}\n` : '') +
          `➡️ DETALLE: ${resolutionNotes || existing.detail || ''}`;

        exchangeOrderCode = await generateNextCambCode();
        const todayIso = argentinaTodayISO();

        const orderTotalValue = totalExchange > 0 ? totalExchange : 0;
        const paidCreditAmount =
          differenceAmount <= 0 ? orderTotalValue : Math.min(orderTotalValue, totalReturned);
        const pendingDeliveryBalance = Math.max(0, orderTotalValue - paidCreditAmount);
        const cambPaymentStatus =
          pendingDeliveryBalance <= 0
            ? 'Abonado'
            : paidCreditAmount > 0
              ? 'Señado'
              : 'Pendiente';
        const sheetPaymentStatus =
          pendingDeliveryBalance <= 0
            ? 'Abonado'
            : paidCreditAmount > 0
              ? 'Señado'
              : 'No Abonado';

        const { data: newOrder, error: orderErr } = await supabaseAdmin
          .from('orders')
          .insert({
            seller_id: sellerId,
            customer_name: existing.customer_name || orderRow?.customer_name || 'Cliente',
            client_id: orderRow?.client_id || existing.client_id || null,
            locality: existing.locality || orderRow?.locality || '',
            address: existing.address || orderRow?.address || '',
            google_maps_link: existing.maps_link || orderRow?.google_maps_link || '',
            shipping_address_id: orderRow?.shipping_address_id || null,
            shipping_address_snapshot: orderRow?.shipping_address_snapshot || null,
            payment_method_id: paymentMethodId || orderRow?.payment_method_id || 'a3a890a8-b677-4b7b-8ffb-d36c2e7b5ad3',
            freight_type: 'Flete Propio',
            status: 'Listo para Entregar',
            payment_status: cambPaymentStatus,
            total_amount: orderTotalValue,
            totals: {
              subtotal: orderTotalValue,
              items_subtotal: orderTotalValue,
              total: orderTotalValue,
              freight: 0,
              deposit_amount: paidCreditAmount,
              pending_balance: pendingDeliveryBalance,
            },
            legacy_code: exchangeOrderCode,
            delivery_notes: deliveryNotes,
            delivery_detail: deliveryNotes,
            initial_delivery_date: todayIso,
            max_delivery_date: todayIso,
            logistics_zone_id: orderRow?.logistics_zone_id || null,
          })
          .select('id, legacy_code')
          .single();

        if (orderErr) throw orderErr;
        exchangeOrderId = newOrder.id;
        exchangeOrderCode = newOrder.legacy_code || exchangeOrderCode;

        if (exchangeItems.length > 0) {
          const { error: oiErr } = await supabaseAdmin.from('order_items').insert(
            exchangeItems.map(i => ({
              order_id: newOrder.id,
              product_id: i.product_id,
              product_name: i.product_name || 'Producto',
              quantity: Number(i.quantity),
              unit_price: Number(i.unit_price || 0),
              historical_unit_cost: 0,
              discount_percentage: 0,
            }))
          );
          if (oiErr) throw oiErr;
        }

        // Respaldar el reclamo validado en Central pedidos (🔹 Pasado) + Entregas Actual -> Vendedores (🔸 Validado)
        // En cambios mano a mano: Precio = valor real del producto, Estado = "Abonado", Monto Abonado = mismo valor => Total a Abonar = 0
        const sheetItems =
          exchangeItems.length > 0
            ? exchangeItems.map(i => ({
                name: i.product_name || 'Producto',
                quantity: Number(i.quantity || 1),
                unitPrice: Number(i.unit_price || 0),
              }))
            : returnedItems.map(i => ({
                name: `Retirar: ${i.product_name || 'Producto'}`,
                quantity: Number(i.quantity || 1),
                unitPrice: 0,
              }));

        const targetLocality = existing.locality || orderRow?.locality || '';
        const sheetFreightHint = /la\s+plata|villa\s+elvira|ensenada|berisso|caba|z[aá]rate|cañuelas|canuelas|pilar/i.test(targetLocality)
          ? 'Flete Zonal'
          : 'Flete Regular';

        operationalSheetsSync = await appendValidatedClaimToOperationalSheets(exchangeOrderCode, {
          deliveryDate: todayIso,
          orderDate: todayIso,
          maxDeliveryDate: todayIso,
          clientName: existing.customer_name || orderRow?.customer_name || 'Cliente',
          phonePrimary: existing.phone || '',
          phoneSecondary: existing.phone2 || '',
          whaticketLink: existing.whaticket_link || '',
          source: existing.sale_origin || 'Reclamo ERP',
          deliveryNotes,
          medium: 'Postventa ERP',
          sellerName: existing.seller_name || auth.userName,
          status: 'Listo para Entregar',
          locality: targetLocality,
          address: existing.address || orderRow?.address || '',
          mapsLink: existing.maps_link || orderRow?.google_maps_link || '',
          category: 'Reclamo / Cambio',
          paymentMethod: paymentMethodName || existing.payment_method || '',
          identification: existing.dni_cuit || '',
          paymentStatus: sheetPaymentStatus,
          depositOrPaidAmount: paidCreditAmount,
          freightType: sheetFreightHint,
          freightCost: 0,
          withoutCollection: false,
          items: sheetItems,
        }).catch((err: unknown) => ({
          central: {
            success: false,
            sheetName: 'Central pedidos',
            message: err instanceof Error ? err.message : 'No se pudo cargar en Central pedidos.',
          },
          deliveriesCurrent: {
            success: false,
            sheetName: 'Vendedores',
            message: err instanceof Error ? err.message : 'No se pudo cargar en Entregas Actual (Vendedores).',
          },
        }));
      }

      // 4. Actualizar customer_claims (si genera CAMB queda en logística hasta la entrega física; si no, queda Resuelto directo)
      const passedToSheets = Boolean(
        operationalSheetsSync?.central?.success || operationalSheetsSync?.deliveriesCurrent?.success
      );
      const finalStatus = exchangeOrderCode ? `En logística (${exchangeOrderCode})` : 'Resuelto';
      const reclamosSheetStatus = passedToSheets ? '🔹 Pasado' : 'Resuelto';
      const detailWithResolution = [
        existing.detail,
        `[Resolución ${auth.userName}: ${DECISION_TYPE_LABELS[opType] || opType}${exchangeOrderCode ? ` · ${exchangeOrderCode}` : ''}${resolutionNotes ? ` — ${resolutionNotes}` : ''}]`,
      ].filter(Boolean).join('\n');

      const { data: updated, error: updErr } = await supabaseAdmin
        .from('customer_claims')
        .update({
          workflow_stage: 'resuelto',
          status: finalStatus,
          order_id: orderRow?.id || existing.order_id,
          return_exchange_id: returnExchangeId,
          exchange_order_id: exchangeOrderId,
          exchange_order_code: exchangeOrderCode,
          resolved_by: auth.userId,
          resolved_by_name: auth.userName,
          resolved_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select('*')
        .single();

      if (updErr || !updated) throw updErr || new Error('No se pudo cerrar el reclamo.');

      // 5. Respaldar actualización en Google Sheets (Reclamos general -> Pendientes = "Resuelto - Pasado")
      const sheetSync = await updateClaimInGoogleSheet({
        claimCode: updated.claim_code,
        rowNumber: updated.sheet_row_number,
        status: reclamosSheetStatus,
        detail: detailWithResolution,
      });

      await supabaseAdmin
        .from('customer_claims')
        .update({
          sheet_row_number: sheetSync.rowNumber ?? updated.sheet_row_number ?? null,
          sheet_synced_at: sheetSync.success ? new Date().toISOString() : updated.sheet_synced_at,
          sheet_sync_error: sheetSync.success ? null : (sheetSync.message || updated.sheet_sync_error),
        })
        .eq('id', id);

      return NextResponse.json({
        success: true,
        claim: {
          ...updated,
          effective_stage: exchangeOrderId ? 'en_logistica' : 'resuelto',
          exchange_order_status: exchangeOrderId ? 'Listo para Entregar' : null,
          exchange_delivered_date: null,
        },
        returnExchangeId,
        exchangeOrderCode,
        sheetSync,
        operationalSheetsSync,
        deliveriesSheetSync: operationalSheetsSync?.deliveriesCurrent || null,
      });
    }

    // Fallback simple patch
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof body?.status === 'string') patch.status = body.status.trim();
    if (typeof body?.detail === 'string') patch.detail = body.detail.trim();

    const { data: updated, error: updErr } = await supabaseAdmin
      .from('customer_claims')
      .update(patch)
      .eq('id', id)
      .select('*')
      .single();

    if (updErr) throw updErr;
    return NextResponse.json({ success: true, claim: updated });
  } catch (err: unknown) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Error al actualizar reclamo.' }, { status: 500 });
  }
}
