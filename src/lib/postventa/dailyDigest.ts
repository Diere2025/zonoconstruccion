import type { SupabaseClient } from '@supabase/supabase-js';
import {
  resolveEffectiveClaimStage,
  type ExchangeDeliverySnapshot,
} from './claimLifecycle';

const AR_TIMEZONE = 'America/Argentina/Buenos_Aires';
const ERP_BASE_URL = 'https://erp.zono.com.ar';
const TELEGRAM_CONFIG_KEY = 'claims_telegram_config';

const CATEGORY_LABELS: Record<string, string> = {
  falla_producto: 'Falla de producto',
  error_despacho: 'Error de despacho',
  faltante: 'Faltante',
  danio_transporte: 'Daño en transporte',
  cambio_cliente: 'Cambio cliente',
  devolucion: 'Devolución',
  otro: 'Otro',
};

const TICKET_STATUS_LABELS: Record<string, string> = {
  pendiente_reclamo: 'pendiente de reclamar',
  reclamado: 'reclamado',
  esperando_reposicion: 'esperando reposición/NC',
};

export interface DigestClaimItem {
  claim_code: string;
  order_code?: string | null;
  customer_name?: string | null;
  claim_date?: string | null;
  claim_category?: string | null;
  product_type?: string | null;
  seller_name?: string | null;
  workflow_stage: 'en_evaluacion' | 'aceptado';
}

export interface DigestProviderTicketItem {
  ticket_code: string;
  claim_code?: string | null;
  supplier_name?: string | null;
  supplier_claim_status: 'pendiente_reclamo' | 'reclamado' | 'esperando_reposicion';
}

export interface PostventaDigestSnapshot {
  pendingEvaluation: DigestClaimItem[];
  acceptedPendingLoad: DigestClaimItem[];
  openProviderTickets: DigestProviderTicketItem[];
  inLogisticsCount: number;
}

export interface PostventaDigestResult {
  shouldSend: boolean;
  html: string;
  counts: {
    pendingEvaluation: number;
    acceptedPendingLoad: number;
    openProviderTickets: number;
    inLogistics: number;
  };
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function truncate(text: string, maxLen: number): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

export function getBuenosAiresDateIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: AR_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function formatDateDDMMYYYY(isoDate: string): string {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function formatDateDDMM(isoDate?: string | null): string {
  const m = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return `${m[3]}/${m[2]}`;
}

function calendarDaysDiff(fromIso?: string | null, toIso?: string | null): number | null {
  const a = String(fromIso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  const b = String(toIso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!a || !b) return null;
  const utcA = Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  const utcB = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
  return Math.max(0, Math.round((utcB - utcA) / 86_400_000));
}

function formatAgeLabel(days: number | null): string {
  if (days === null) return '';
  if (days === 0) return 'hoy';
  if (days === 1) return '1 día';
  return `${days} días`;
}

function buildClaimUrl(claimCode: string): string {
  return `${ERP_BASE_URL}/vendedores/postventa?claim=${encodeURIComponent(claimCode)}`;
}

function summarizeClaimBullet(item: DigestClaimItem, todayIso: string): string {
  const code = escapeHtml(item.claim_code);
  const url = buildClaimUrl(item.claim_code);
  const customer = escapeHtml(truncate(item.customer_name || 'Sin cliente', 28));
  const ddmm = formatDateDDMM(item.claim_date);
  const age = formatAgeLabel(calendarDaysDiff(item.claim_date, todayIso));
  const datePart = ddmm ? (age ? `${ddmm} (${age})` : ddmm) : '';
  const subject =
    truncate(item.product_type || '', 30) ||
    CATEGORY_LABELS[String(item.claim_category || '').trim()] ||
    '';
  const parts = [
    `<a href="${url}"><b>${code}</b></a>`,
    customer,
    datePart,
    subject ? escapeHtml(subject) : '',
  ].filter(Boolean);
  return `• ${parts.join(' · ')}`;
}

function sortOldestFirst(items: DigestClaimItem[]): DigestClaimItem[] {
  return [...items].sort((a, b) => {
    const da = String(a.claim_date || '9999-99-99');
    const db = String(b.claim_date || '9999-99-99');
    if (da !== db) return da.localeCompare(db);
    return String(a.claim_code || '').localeCompare(String(b.claim_code || ''));
  });
}

export function buildPostventaDailyDigest(
  snapshot: PostventaDigestSnapshot,
  options: { now?: Date; forceIncludeEmpty?: boolean; maxItemsPerSection?: number } = {}
): PostventaDigestResult {
  const now = options.now ?? new Date();
  const forceIncludeEmpty = options.forceIncludeEmpty === true;
  const maxItems = options.maxItemsPerSection ?? 12;
  const todayIso = getBuenosAiresDateIso(now);
  const todayFormatted = formatDateDDMMYYYY(todayIso);

  const pendingEval = sortOldestFirst(snapshot.pendingEvaluation || []);
  const acceptedLoad = sortOldestFirst(snapshot.acceptedPendingLoad || []);
  const openTickets = snapshot.openProviderTickets || [];
  const inLogistics = Math.max(0, Number(snapshot.inLogisticsCount || 0));

  const hasActionable =
    pendingEval.length > 0 || acceptedLoad.length > 0 || openTickets.length > 0;

  const counts = {
    pendingEvaluation: pendingEval.length,
    acceptedPendingLoad: acceptedLoad.length,
    openProviderTickets: openTickets.length,
    inLogistics,
  };

  if (!hasActionable && !forceIncludeEmpty) {
    return { shouldSend: false, html: '', counts };
  }

  const lines: string[] = [`📋 <b>Postventa · Estado pendiente (${todayFormatted})</b>`];

  if (!hasActionable) {
    lines.push('');
    lines.push('✅ Sin reclamos pendientes de validación ni tickets a proveedor abiertos.');
  } else {
    if (pendingEval.length > 0) {
      lines.push('');
      lines.push(`⏳ <b>Sin validar (${pendingEval.length}):</b>`);
      for (const item of pendingEval.slice(0, maxItems)) {
        lines.push(summarizeClaimBullet(item, todayIso));
      }
      if (pendingEval.length > maxItems) {
        lines.push(`• <i>… y ${pendingEval.length - maxItems} más en el ERP</i>`);
      }
    }

    if (acceptedLoad.length > 0) {
      lines.push('');
      lines.push(`📝 <b>Aprobados sin cargar CAMB (${acceptedLoad.length}):</b>`);
      for (const item of acceptedLoad.slice(0, maxItems)) {
        lines.push(summarizeClaimBullet(item, todayIso));
      }
      if (acceptedLoad.length > maxItems) {
        lines.push(`• <i>… y ${acceptedLoad.length - maxItems} más en el ERP</i>`);
      }
    }

    if (openTickets.length > 0) {
      const pendReclamar = openTickets.filter(t => t.supplier_claim_status === 'pendiente_reclamo').length;
      const reclamados = openTickets.filter(t => t.supplier_claim_status === 'reclamado').length;
      const esperando = openTickets.filter(t => t.supplier_claim_status === 'esperando_reposicion').length;
      const statusSummary = [
        pendReclamar > 0 ? `${pendReclamar} sin reclamar` : '',
        reclamados > 0 ? `${reclamados} reclamado${reclamados === 1 ? '' : 's'}` : '',
        esperando > 0 ? `${esperando} esperando NC/reposición` : '',
      ].filter(Boolean).join(' · ');

      lines.push('');
      lines.push(`🏷️ <b>Proveedores (${openTickets.length}):</b> ${statusSummary}`);
      for (const t of openTickets.slice(0, 6)) {
        const supplier = t.supplier_name ? ` · ${escapeHtml(truncate(t.supplier_name, 20))}` : '';
        const st = TICKET_STATUS_LABELS[t.supplier_claim_status] || t.supplier_claim_status;
        lines.push(`• <b>${escapeHtml(t.ticket_code)}</b>${supplier} (${escapeHtml(st)})`);
      }
      if (openTickets.length > 6) {
        lines.push(`• <i>… y ${openTickets.length - 6} tickets más</i>`);
      }
    }
  }

  lines.push('');
  const footerParts: string[] = [];
  if (inLogistics > 0) {
    footerParts.push(`🚚 En logística (sin entregar): ${inLogistics}`);
  }
  footerParts.push(`<a href="${ERP_BASE_URL}/vendedores/postventa">Abrir Centro de Reclamos</a>`);
  lines.push(footerParts.join(' · '));

  return {
    shouldSend: hasActionable || forceIncludeEmpty,
    html: lines.join('\n'),
    counts,
  };
}

export async function getClaimsTelegramTarget(
  supabaseAdmin: SupabaseClient
): Promise<{ chatId: string; title: string; enabled: boolean }> {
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
          title: String(parsed.title || 'Reclamos General').trim(),
          enabled: parsed.enabled !== false,
        };
      }
    }
  } catch (err) {
    console.warn('[Postventa Daily Digest] Error leyendo claims_telegram_config:', err);
  }

  if (process.env.CLAIMS_TELEGRAM_CHAT_ID) {
    return {
      chatId: process.env.CLAIMS_TELEGRAM_CHAT_ID.trim(),
      title: 'Reclamos General',
      enabled: true,
    };
  }
  return { chatId: '', title: '', enabled: false };
}

export async function loadPostventaDigestSnapshot(
  supabaseAdmin: SupabaseClient
): Promise<PostventaDigestSnapshot> {
  const { data: claimsData, error: claimsErr } = await supabaseAdmin
    .from('customer_claims')
    .select(
      'claim_code, order_code, customer_name, claim_date, claim_category, product_type, seller_name, workflow_stage, exchange_order_id, source'
    )
    .eq('source', 'erp')
    .in('workflow_stage', ['en_evaluacion', 'aceptado', 'resuelto'])
    .limit(500);

  if (claimsErr) {
    throw new Error(`Error consultando reclamos: ${claimsErr.message}`);
  }

  const rows = (claimsData || []) as Array<{
    claim_code: string;
    order_code?: string | null;
    customer_name?: string | null;
    claim_date?: string | null;
    claim_category?: string | null;
    product_type?: string | null;
    seller_name?: string | null;
    workflow_stage?: string | null;
    exchange_order_id?: string | null;
  }>;

  const exchangeOrderIds = Array.from(
    new Set(
      rows
        .filter(r => r.workflow_stage === 'resuelto' && r.exchange_order_id)
        .map(r => String(r.exchange_order_id))
    )
  );

  const exchangeSnapshotMap = new Map<string, ExchangeDeliverySnapshot>();
  if (exchangeOrderIds.length > 0) {
    const [{ data: ordersData }, { data: delivData }] = await Promise.all([
      supabaseAdmin.from('orders').select('id, status').in('id', exchangeOrderIds),
      supabaseAdmin.from('deliveries').select('order_id, status').in('order_id', exchangeOrderIds),
    ]);

    for (const ord of (ordersData || []) as Array<{ id: string; status?: string | null }>) {
      exchangeSnapshotMap.set(ord.id, { orderStatus: ord.status ?? null, deliveryStatuses: [] });
    }
    for (const del of (delivData || []) as Array<{ order_id: string; status?: string | null }>) {
      const snap = exchangeSnapshotMap.get(del.order_id) || { deliveryStatuses: [] };
      if (del.status) {
        snap.deliveryStatuses = [...(snap.deliveryStatuses || []), del.status];
      }
      exchangeSnapshotMap.set(del.order_id, snap);
    }
  }

  const pendingEvaluation: DigestClaimItem[] = [];
  const acceptedPendingLoad: DigestClaimItem[] = [];
  let inLogisticsCount = 0;

  for (const row of rows) {
    const eff = resolveEffectiveClaimStage(
      row,
      row.exchange_order_id ? exchangeSnapshotMap.get(row.exchange_order_id) : null
    );
    if (eff === 'en_evaluacion') {
      pendingEvaluation.push({
        claim_code: row.claim_code,
        order_code: row.order_code,
        customer_name: row.customer_name,
        claim_date: row.claim_date,
        claim_category: row.claim_category,
        product_type: row.product_type,
        seller_name: row.seller_name,
        workflow_stage: 'en_evaluacion',
      });
    } else if (eff === 'aceptado') {
      acceptedPendingLoad.push({
        claim_code: row.claim_code,
        order_code: row.order_code,
        customer_name: row.customer_name,
        claim_date: row.claim_date,
        claim_category: row.claim_category,
        product_type: row.product_type,
        seller_name: row.seller_name,
        workflow_stage: 'aceptado',
      });
    } else if (eff === 'en_logistica') {
      inLogisticsCount += 1;
    }
  }

  const { data: ticketsData, error: ticketsErr } = await supabaseAdmin
    .from('warranty_claims')
    .select('ticket_code, claim_code, supplier_name, supplier_claim_status')
    .not('ticket_code', 'is', null)
    .in('supplier_claim_status', ['pendiente_reclamo', 'reclamado', 'esperando_reposicion'])
    .order('created_at', { ascending: true })
    .limit(50);

  if (ticketsErr) {
    throw new Error(`Error consultando tickets a proveedor: ${ticketsErr.message}`);
  }

  const openProviderTickets = ((ticketsData || []) as Array<{
    ticket_code?: string | null;
    claim_code?: string | null;
    supplier_name?: string | null;
    supplier_claim_status?: string | null;
  }>)
    .filter((t): t is DigestProviderTicketItem => Boolean(t.ticket_code && t.supplier_claim_status))
    .map(t => ({
      ticket_code: String(t.ticket_code),
      claim_code: t.claim_code ?? null,
      supplier_name: t.supplier_name ?? null,
      supplier_claim_status: t.supplier_claim_status as DigestProviderTicketItem['supplier_claim_status'],
    }));

  return {
    pendingEvaluation,
    acceptedPendingLoad,
    openProviderTickets,
    inLogisticsCount,
  };
}
