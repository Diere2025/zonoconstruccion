export const runtime = 'edge';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  buildConversionReport,
  parseChatTicketLink,
  selectLastTouchAdReferral,
  type MetaDailyCampaignMetric,
  type RawOrderAttributionRow,
  type ZTicketMessageLike,
} from '@/lib/metaAdsAttribution';
import {
  resolveUnknownAdIdsFromMeta,
  syncMetaAdsCatalogFromMeta,
  type MetaAdCatalogRow,
} from '@/lib/metaAdsCatalogServer';
import { zonoAccounts } from '@/lib/metaZonoBalance.mjs';

const ALLOWED_ROLES = new Set([
  'admin',
  'superadmin',
  'owner',
  'gerencia',
  'finanzas',
  'tesoreria',
  'marketing',
]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ZONO_ARS_FEE_RATE = 0.05;

function jsonError(message: string, status = 400) {
  return NextResponse.json({ success: false, error: message }, { status });
}

function argentinaTodayISO(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function shiftIsoDays(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function authorizeCronSecret(request: NextRequest): {
  db: SupabaseClient;
  actorName: string;
} | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const expectedSecret = (
    process.env.ATTRIBUTION_CRON_SECRET ||
    process.env.META_BALANCE_WEBHOOK_SECRET ||
    ''
  ).trim();
  const provided = (request.headers.get('x-cron-secret') || '').trim();
  if (!url || !serviceKey || !expectedSecret || !provided) return null;
  if (!constantTimeEqual(provided, expectedSecret)) return null;
  return {
    db: createClient(url, serviceKey, { auth: { persistSession: false } }),
    actorName: 'cron:attribution-sync',
  };
}

async function authorizeAdmin(request: NextRequest): Promise<{
  db: SupabaseClient;
  user: { id: string; email?: string | null };
  actorName: string;
} | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();

  if (!url || !anonKey || !serviceKey || !token) return null;

  const authClient = createClient(url, anonKey, { auth: { persistSession: false } });
  const {
    data: { user },
    error: authError,
  } = await authClient.auth.getUser(token);
  if (authError || !user) return null;

  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  let seller: { full_name?: string | null; role?: string | null; roles?: string[] | null } | null = null;
  const { data: byId } = await db
    .from('sellers')
    .select('full_name,role,roles')
    .eq('id', user.id)
    .maybeSingle();
  seller = byId;

  if (!seller && user.email) {
    const { data: byEmail } = await db
      .from('sellers')
      .select('full_name,role,roles')
      .ilike('email', user.email)
      .maybeSingle();
    seller = byEmail;
  }

  const primaryRole = String(seller?.role || '').trim().toLowerCase();
  const extraRoles = Array.isArray(seller?.roles)
    ? seller.roles.map(r => String(r || '').trim().toLowerCase())
    : [];
  let allowed = ALLOWED_ROLES.has(primaryRole) || extraRoles.some(r => ALLOWED_ROLES.has(r));

  if (!allowed) {
    const { data: canManage } = await db.rpc('can_manage_treasury_settlements', {
      p_user_id: user.id,
    });
    allowed = Boolean(canManage);
  }

  if (!allowed) return null;

  return {
    db,
    user: { id: user.id, email: user.email },
    actorName: (seller?.full_name || user.email || 'Admin').trim(),
  };
}

async function fetchOrdersForAttribution(
  db: SupabaseClient,
  dateFrom: string,
  dateTo: string,
  deliveredOnly: boolean
): Promise<RawOrderAttributionRow[]> {
  const rows: RawOrderAttributionRow[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db
      .rpc('get_orders_for_attribution', {
        p_from: dateFrom,
        p_to: dateTo,
        p_delivered_only: deliveredOnly,
      })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(`Error leyendo pedidos para atribución: ${error.message}`);
    const chunk = (data || []) as RawOrderAttributionRow[];
    rows.push(...chunk);
    if (chunk.length < pageSize) break;
  }
  return rows;
}

async function fetchMetaDailyMetrics(
  db: SupabaseClient,
  dateFrom: string,
  dateTo: string
): Promise<MetaDailyCampaignMetric[]> {
  const rows: MetaDailyCampaignMetric[] = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await db
      .from('meta_ads_daily_campaigns')
      .select('date_ar,account_name,currency,campaign_id,campaign_name,messages,spend_ars,fee_ars,spend_usd,impressions,reach')
      .gte('date_ar', dateFrom)
      .lte('date_ar', dateTo)
      .order('date_ar', { ascending: false })
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(`Error leyendo histórico de Meta Ads: ${error.message}`);
    const chunk = (data || []) as Array<Record<string, unknown>>;
    for (const r of chunk) {
      rows.push({
        date_ar: String(r.date_ar || ''),
        account_name: String(r.account_name || ''),
        currency: r.currency === 'USD' ? 'USD' : 'ARS',
        campaign_id: r.campaign_id ? String(r.campaign_id).trim() : null,
        campaign_name: String(r.campaign_name || ''),
        messages: Number(r.messages || 0),
        spend_ars: Number(r.spend_ars || 0),
        fee_ars: Number(r.fee_ars || 0),
        spend_usd: Number(r.spend_usd || 0),
        impressions: Number(r.impressions || 0),
        reach: Number(r.reach || 0),
      });
    }
    if (chunk.length < pageSize) break;
  }

  // If the requested range includes today (or yesterday) and Zono Meta token is configured,
  // merge fresh daily campaign insights from Meta API so live conversion rate is always current.
  const todayAr = argentinaTodayISO();
  const zonoToken = process.env.META_ZONO_ACCESS_TOKEN;
  const zonoVersion = process.env.META_ZONO_API_VERSION || 'v24.0';
  if (zonoToken && dateTo >= shiftIsoDays(todayAr, -1)) {
    const liveFrom = dateFrom > shiftIsoDays(todayAr, -2) ? dateFrom : shiftIsoDays(todayAr, -2);
    const liveTo = dateTo < todayAr ? dateTo : todayAr;
    if (liveFrom <= liveTo) {
      const settled = await Promise.allSettled(
        zonoAccounts.map(async acc => {
          const url = new URL(`https://graph.facebook.com/${zonoVersion}/${acc.id}/insights`);
          url.searchParams.set('fields', 'date_start,campaign_id,campaign_name,spend,actions,impressions,reach');
          url.searchParams.set('level', 'campaign');
          url.searchParams.set('time_increment', '1');
          url.searchParams.set('time_range', JSON.stringify({ since: liveFrom, until: liveTo }));
          url.searchParams.set('limit', '500');
          const res = await fetch(url, {
            cache: 'no-store',
            headers: { Authorization: `Bearer ${zonoToken}` },
            signal: AbortSignal.timeout(12000),
          });
          const body = (await res.json().catch(() => null)) as {
            data?: Array<{
              date_start?: string;
              campaign_id?: string;
              campaign_name?: string;
              spend?: string | number;
              actions?: Array<{ action_type?: string; value?: string | number }>;
              impressions?: string | number;
              reach?: string | number;
            }>;
            error?: unknown;
          } | null;
          if (!res.ok || !body || body.error || !Array.isArray(body.data)) {
            throw new Error(`Meta API (${acc.name}) HTTP ${res.status}`);
          }
          return { acc, data: body.data };
        })
      );

      const liveKeys = new Set<string>();
      const liveRows: MetaDailyCampaignMetric[] = [];
      for (const r of settled) {
        if (r.status !== 'fulfilled') continue;
        const { acc, data } = r.value;
        for (const item of data) {
          const isoDate = String(item.date_start || '').trim();
          const cid = String(item.campaign_id || '').trim();
          const cname = String(item.campaign_name || cid).trim();
          if (!isoDate || (!cid && !cname)) continue;
          const spendArs = Number(item.spend || 0);
          const actions = Array.isArray(item.actions) ? item.actions : [];
          const messages = Number(
            actions.find(a => a.action_type === 'onsite_conversion.messaging_conversation_started_7d')?.value || 0
          );
          const feeArs = Math.round(spendArs * ZONO_ARS_FEE_RATE * 100) / 100;
          liveKeys.add(`${isoDate}|${acc.name.toUpperCase()}`);
          liveRows.push({
            date_ar: isoDate,
            account_name: acc.name,
            currency: 'ARS',
            campaign_id: cid || null,
            campaign_name: cname,
            messages,
            spend_ars: spendArs,
            fee_ars: feeArs,
            spend_usd: 0,
            impressions: Number(item.impressions || 0),
            reach: Number(item.reach || 0),
          });
        }
      }

      if (liveRows.length) {
        const filtered = rows.filter(r => !liveKeys.has(`${r.date_ar}|${r.account_name.toUpperCase()}`));
        filtered.push(...liveRows);
        return filtered;
      }
    }
  }

  return rows;
}

async function zticketFetch(path: string): Promise<{ ok: boolean; status: number; body: Record<string, unknown> | null }> {
  const base = String(process.env.ZTICKET_BASE_URL || 'https://zticket.zono.com.ar').replace(/\/+$/, '');
  const token = process.env.ZTICKET_INTEGRATION_TOKEN;
  if (!token) {
    return { ok: false, status: 503, body: { error: 'ZTICKET_INTEGRATION_TOKEN no configurado' } };
  }
  const res = await fetch(`${base}/integration/v1${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
    signal: AbortSignal.timeout(15000),
  });
  const body = await res.json().catch(() => null);
  return { ok: res.ok, status: res.status, body };
}

async function runWithConcurrency<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>) {
  const limit = Math.max(1, concurrency);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const current = items[idx++];
      await fn(current);
    }
  });
  await Promise.all(workers);
}

export async function GET(request: NextRequest) {
  try {
    const auth = await authorizeAdmin(request);
    if (!auth) {
      return jsonError('No autorizado para consultar atribución de campañas.', 401);
    }

    const params = new URL(request.url).searchParams;
    const todayAr = argentinaTodayISO();
    const defaultFrom = shiftIsoDays(todayAr, -14);
    const dateFrom = (params.get('dateFrom') || defaultFrom).trim();
    const dateTo = (params.get('dateTo') || todayAr).trim();
    const deliveredOnly = params.get('deliveredOnly') === 'true';
    const accountFilter = (params.get('account') || 'all').trim();
    const includeOrders = params.get('includeOrders') !== 'false';

    if (!isValidIsoDate(dateFrom) || !isValidIsoDate(dateTo)) {
      return jsonError('Rango de fechas inválido. Usar YYYY-MM-DD.', 400);
    }
    if (dateFrom > dateTo) {
      return jsonError('La fecha desde no puede ser mayor que la fecha hasta.', 400);
    }

    const [orders, metaRows] = await Promise.all([
      fetchOrdersForAttribution(auth.db, dateFrom, dateTo, deliveredOnly),
      fetchMetaDailyMetrics(auth.db, dateFrom, dateTo),
    ]);

    const report = buildConversionReport({
      orders,
      metaRows,
      dateFrom,
      dateTo,
      deliveredOnly,
      accountFilter,
    });

    const accounts = Array.from(
      new Set([
        ...metaRows.map(r => r.account_name).filter(Boolean),
        ...orders.map(o => o.account_name).filter((v): v is string => Boolean(v)),
      ])
    ).sort();

    let lastSyncedAt: string | null = null;
    for (const o of orders) {
      if (o.synced_at && (!lastSyncedAt || o.synced_at > lastSyncedAt)) {
        lastSyncedAt = o.synced_at;
      }
    }

    return NextResponse.json({
      success: true,
      report: includeOrders ? report : { ...report, orders: [] },
      accounts,
      syncStatus: {
        pendingSyncOrders: report.summary.pendingSyncOrders,
        unmappedAdOrders: report.summary.unmappedAdOrders,
        lastSyncedAt,
        zticketConfigured: Boolean(process.env.ZTICKET_INTEGRATION_TOKEN),
        metaConfigured: Boolean(process.env.META_ZONO_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN),
      },
    });
  } catch (err: unknown) {
    console.error('[meta-ads-conversion GET]', err);
    return jsonError(err instanceof Error ? err.message : 'Error interno consultando conversión.', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const cronAuth = authorizeCronSecret(request);
    const auth = cronAuth || (await authorizeAdmin(request));
    if (!auth) {
      return jsonError('No autorizado para sincronizar atribución de campañas.', 401);
    }

    const body = (await request.json().catch(() => ({}))) as {
      dateFrom?: string;
      dateTo?: string;
      maxOrders?: number;
      force?: boolean;
      syncCatalog?: boolean;
    };

    const todayAr = argentinaTodayISO();
    const dateFrom = (body.dateFrom || shiftIsoDays(todayAr, -30)).trim();
    const dateTo = (body.dateTo || todayAr).trim();
    const maxOrders = Math.max(1, Math.min(120, Number(body.maxOrders || 50)));
    const force = Boolean(body.force);
    const syncCatalog = body.syncCatalog !== false;

    if (!isValidIsoDate(dateFrom) || !isValidIsoDate(dateTo) || dateFrom > dateTo) {
      return jsonError('Rango de fechas inválido.', 400);
    }

    const warnings: string[] = [];
    let catalogSynced = 0;

    // 1. Sync Meta Ads catalog (ad_id -> campaign_id)
    if (syncCatalog) {
      try {
        const catRes = await syncMetaAdsCatalogFromMeta(auth.db);
        catalogSynced = catRes.synced;
        warnings.push(...catRes.warnings);
      } catch (err) {
        warnings.push(err instanceof Error ? err.message : 'No se pudo sincronizar el catálogo de anuncios Meta.');
      }
    }

    // Load current catalog into memory
    const catalogMap = new Map<string, MetaAdCatalogRow>();
    const { data: catRows } = await auth.db
      .from('meta_ads_catalog')
      .select('ad_id,account_id,account_name,currency,campaign_id,campaign_name,adset_id,adset_name,ad_name,ad_status,effective_status,title,body,thumbnail_url')
      .limit(5000);
    for (const r of (catRows || []) as MetaAdCatalogRow[]) {
      catalogMap.set(r.ad_id, r);
    }

    // 2. Load orders in range
    const orders = await fetchOrdersForAttribution(auth.db, dateFrom, dateTo, false);
    const nowIso = new Date().toISOString();

    // 2a. Instantly persist non-ZTicket orders that have no attribution row yet
    const nonZticketToUpsert: Array<Record<string, unknown>> = [];
    const zticketCandidates: Array<{ order: RawOrderAttributionRow; zticketId: string }> = [];
    const unmappedExisting: RawOrderAttributionRow[] = [];

    for (const o of orders) {
      const parsed = parseChatTicketLink(o.whaticket_link);
      if (parsed.provider === 'zticket' && parsed.zticketId) {
        const needsScan =
          force ||
          o.attribution_status === null ||
          o.attribution_status === 'zticket_error';
        if (needsScan) {
          zticketCandidates.push({ order: o, zticketId: parsed.zticketId });
        } else if (o.attribution_status === 'ad_attributed' && o.ad_id && !o.campaign_id) {
          unmappedExisting.push(o);
        }
      } else if (o.attribution_status === null || force) {
        const isNonWa = ['web_organica', 'mostrador_minorista', 'mayorista'].includes(
          String(o.channel || '').trim().toLowerCase()
        );
        nonZticketToUpsert.push({
          order_id: o.order_id,
          link_provider: parsed.provider,
          attribution_status: parsed.provider === 'none' && isNonWa ? 'no_ad_referral' : 'untraceable_link',
          synced_at: nowIso,
          updated_at: nowIso,
        });
      }
    }

    if (nonZticketToUpsert.length > 0) {
      for (let i = 0; i < nonZticketToUpsert.length; i += 200) {
        await auth.db
          .from('order_ad_attributions')
          .upsert(nonZticketToUpsert.slice(i, i + 200), { onConflict: 'order_id' });
      }
    }

    // 2b. Scan ZTicket orders (bounded batch with concurrency 5)
    const zticketBatch = zticketCandidates.slice(0, maxOrders);
    const remainingPending = Math.max(0, zticketCandidates.length - zticketBatch.length);
    const hasZticketToken = Boolean(process.env.ZTICKET_INTEGRATION_TOKEN);

    if (zticketBatch.length > 0 && !hasZticketToken) {
      warnings.push('Falta configurar ZTICKET_INTEGRATION_TOKEN en el entorno del servidor para consultar los tickets de ZTicket.');
    }

    const scannedRows: Array<Record<string, unknown>> = [];
    const unknownAdIds = new Set<string>();
    let errorCount = 0;

    if (hasZticketToken && zticketBatch.length > 0) {
      await runWithConcurrency(zticketBatch, 5, async ({ order, zticketId }) => {
        try {
          const [tRes, mRes] = await Promise.all([
            zticketFetch(`/tickets/${encodeURIComponent(zticketId)}`),
            zticketFetch(`/tickets/${encodeURIComponent(zticketId)}/messages?limit=500`),
          ]);

          if (!mRes.ok) {
            errorCount += 1;
            scannedRows.push({
              order_id: order.order_id,
              zticket_id: zticketId,
              link_provider: 'zticket',
              attribution_status: 'zticket_error',
              last_error: `ZTicket mensajes HTTP ${mRes.status}`,
              synced_at: nowIso,
              updated_at: nowIso,
            });
            return;
          }

          const messages = (Array.isArray(mRes.body?.messages) ? mRes.body.messages : []) as ZTicketMessageLike[];
          const ticket = (tRes.ok ? tRes.body : null) as {
            numericId?: number | null;
            whatsappId?: number | string | null;
            whatsapp?: { name?: string | null } | null;
            contactId?: number | string | null;
            contact?: { id?: number | string | null; number?: string | null; tags?: Array<string | { name?: string }> } | null;
            tags?: Array<string | { name?: string }>;
          } | null;
          const rawTags = [
            ...(Array.isArray(ticket?.tags) ? ticket.tags : []),
            ...(Array.isArray(ticket?.contact?.tags) ? ticket.contact.tags : []),
          ];
          const ticketTags = Array.from(
            new Set(
              rawTags
                .map(t => String(typeof t === 'string' ? t : t?.name || '').trim())
                .filter(Boolean)
            )
          );

          const selected = selectLastTouchAdReferral(messages, {
            orderCreatedAt: order.created_at,
            orderDate: order.order_date,
            lastPriorOrderAt: order.last_prior_order_at,
            lastPriorOrderDate: order.last_prior_order_date,
          });

          const cat = selected?.adId ? catalogMap.get(selected.adId) : undefined;
          if (selected?.adId && !cat) {
            unknownAdIds.add(selected.adId);
          }

          scannedRows.push({
            order_id: order.order_id,
            zticket_id: zticketId,
            zticket_numeric_id: ticket?.numericId ?? null,
            zticket_whatsapp_id: ticket?.whatsappId != null ? Number(ticket.whatsappId) : null,
            zticket_line_name: ticket?.whatsapp?.name || null,
            zticket_contact_id: ticket?.contactId != null ? String(ticket.contactId) : (ticket?.contact?.id != null ? String(ticket.contact.id) : null),
            zticket_contact_number: ticket?.contact?.number || null,
            link_provider: 'zticket',
            attribution_status: selected ? 'ad_attributed' : 'no_ad_referral',
            ad_id: selected?.adId || null,
            ad_title: selected?.adTitle || cat?.title || null,
            ad_body: selected?.adBody || cat?.body || null,
            ad_source_url: selected?.adSourceUrl || null,
            ad_clicked_at: selected?.adClickedAt || null,
            first_ad_id: selected?.firstAdId || null,
            first_ad_clicked_at: selected?.firstAdClickedAt || null,
            touchpoints_count: selected?.touchpointsCount || 0,
            campaign_id: cat?.campaign_id || null,
            campaign_name: cat?.campaign_name || null,
            adset_id: cat?.adset_id || null,
            adset_name: cat?.adset_name || null,
            ad_name: cat?.ad_name || null,
            account_id: cat?.account_id || null,
            account_name: cat?.account_name || null,
            ticket_tags: ticketTags,
            scanned_messages_count: messages.length,
            last_error: null,
            synced_at: nowIso,
            updated_at: nowIso,
          });
        } catch (err) {
          errorCount += 1;
          scannedRows.push({
            order_id: order.order_id,
            zticket_id: zticketId,
            link_provider: 'zticket',
            attribution_status: 'zticket_error',
            last_error: err instanceof Error ? err.message.slice(0, 200) : 'Error desconocido en ZTicket',
            synced_at: nowIso,
            updated_at: nowIso,
          });
        }
      });
    }

    // 3. Collect any previously unmapped ad_ids and resolve them directly from Meta Graph API
    for (const u of unmappedExisting) {
      if (u.ad_id && !catalogMap.has(u.ad_id)) {
        unknownAdIds.add(u.ad_id);
      }
    }

    let resolvedFromMeta = 0;
    if (unknownAdIds.size > 0) {
      try {
        const res = await resolveUnknownAdIdsFromMeta(auth.db, Array.from(unknownAdIds));
        resolvedFromMeta = res.resolved.length;
        warnings.push(...res.warnings);
        for (const cat of res.resolved) {
          catalogMap.set(cat.ad_id, cat);
        }
      } catch (err) {
        warnings.push(err instanceof Error ? err.message : 'No se pudieron resolver anuncios históricos en Meta.');
      }
    }

    // Enrich scannedRows with newly resolved catalog entries
    for (const row of scannedRows) {
      const adId = row.ad_id ? String(row.ad_id) : null;
      if (adId && !row.campaign_id && catalogMap.has(adId)) {
        const cat = catalogMap.get(adId)!;
        row.campaign_id = cat.campaign_id;
        row.campaign_name = cat.campaign_name;
        row.adset_id = cat.adset_id;
        row.adset_name = cat.adset_name;
        row.ad_name = cat.ad_name;
        row.account_id = cat.account_id;
        row.account_name = cat.account_name;
      }
    }

    if (scannedRows.length > 0) {
      for (let i = 0; i < scannedRows.length; i += 100) {
        const { error } = await auth.db
          .from('order_ad_attributions')
          .upsert(scannedRows.slice(i, i + 100), { onConflict: 'order_id' });
        if (error) {
          throw new Error(`Error guardando order_ad_attributions: ${error.message}`);
        }
      }
    }

    // Backfill campaign snapshots on previously unmapped rows that now match catalogMap
    const backfillUpdates: Array<Record<string, unknown>> = [];
    for (const u of unmappedExisting) {
      if (u.ad_id && catalogMap.has(u.ad_id)) {
        const cat = catalogMap.get(u.ad_id)!;
        backfillUpdates.push({
          order_id: u.order_id,
          link_provider: u.link_provider || 'zticket',
          attribution_status: 'ad_attributed',
          campaign_id: cat.campaign_id,
          campaign_name: cat.campaign_name,
          adset_id: cat.adset_id,
          adset_name: cat.adset_name,
          ad_name: cat.ad_name,
          account_id: cat.account_id,
          account_name: cat.account_name,
          updated_at: nowIso,
        });
      }
    }
    if (backfillUpdates.length > 0) {
      for (const patch of backfillUpdates) {
        await auth.db
          .from('order_ad_attributions')
          .update({
            campaign_id: patch.campaign_id,
            campaign_name: patch.campaign_name,
            adset_id: patch.adset_id,
            adset_name: patch.adset_name,
            ad_name: patch.ad_name,
            account_id: patch.account_id,
            account_name: patch.account_name,
            updated_at: nowIso,
          })
          .eq('order_id', patch.order_id);
      }
    }

    return NextResponse.json({
      success: true,
      syncedZticketOrders: scannedRows.length,
      syncedNonZticketOrders: nonZticketToUpsert.length,
      backfilledCampaignMappings: backfillUpdates.length,
      catalogSynced,
      resolvedFromMeta,
      remainingPending,
      errors: errorCount,
      warnings: warnings.length ? warnings.slice(0, 8) : undefined,
    });
  } catch (err: unknown) {
    console.error('[meta-ads-conversion POST]', err);
    return jsonError(err instanceof Error ? err.message : 'Error interno sincronizando atribución.', 500);
  }
}
