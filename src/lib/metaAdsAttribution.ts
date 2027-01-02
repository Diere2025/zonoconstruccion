export type LinkProvider = 'zticket' | 'whaticket' | 'none' | 'other';

export type AttributionStatus =
  | 'ad_attributed'
  | 'no_ad_referral'
  | 'untraceable_link'
  | 'zticket_error';

export type AttributionBucket =
  | 'meta_ad_new'
  | 'meta_ad_repeat'
  | 'repeat_direct'
  | 'organic_direct'
  | 'untraceable';

export interface ParsedTicketLink {
  provider: LinkProvider;
  zticketId: string | null;
}

export interface ZTicketAdReferral {
  sourceId?: string | number | null;
  title?: string | null;
  body?: string | null;
  sourceUrl?: string | null;
  thumbnailUrl?: string | null;
}

export interface ZTicketMessageLike {
  id?: string;
  fromMe?: boolean;
  isDeleted?: boolean;
  isNote?: boolean;
  mediaType?: string | null;
  createdAt?: string | null;
  adReferral?: ZTicketAdReferral | null;
}

export interface SelectedAdTouchpoint {
  adId: string;
  adTitle: string | null;
  adBody: string | null;
  adSourceUrl: string | null;
  adClickedAt: string;
  firstAdId: string;
  firstAdClickedAt: string;
  touchpointsCount: number;
}

export interface RawOrderAttributionRow {
  order_id: string;
  legacy_code: string | null;
  order_date: string;
  created_at: string;
  status: string;
  channel: string | null;
  total_amount: number | string;
  client_id: string | null;
  customer_name: string | null;
  whaticket_link: string | null;
  advertising_source_name: string | null;
  order_medium_name: string | null;
  seller_name: string | null;
  prior_orders_count: number;
  last_prior_order_date: string | null;
  last_prior_order_at: string | null;
  link_provider: LinkProvider | null;
  attribution_status: AttributionStatus | null;
  zticket_id: string | null;
  zticket_numeric_id: number | null;
  zticket_line_name: string | null;
  ad_id: string | null;
  ad_title: string | null;
  ad_source_url: string | null;
  ad_clicked_at: string | null;
  first_ad_id: string | null;
  first_ad_clicked_at: string | null;
  touchpoints_count: number | null;
  campaign_id: string | null;
  campaign_name: string | null;
  adset_id: string | null;
  adset_name: string | null;
  ad_name: string | null;
  account_id: string | null;
  account_name: string | null;
  ticket_tags: string[] | null;
  last_error: string | null;
  synced_at: string | null;
}

export interface MetaDailyCampaignMetric {
  date_ar: string;
  account_name: string;
  currency: 'USD' | 'ARS';
  campaign_id: string | null;
  campaign_name: string;
  messages: number;
  spend_ars: number;
  fee_ars: number;
  spend_usd: number;
  impressions: number;
  reach: number;
}

export interface ClassifiedOrder {
  orderId: string;
  legacyCode: string;
  orderDate: string;
  createdAt: string;
  status: string;
  channel: string;
  totalAmount: number;
  clientId: string | null;
  customerName: string;
  sellerName: string;
  whaticketLink: string | null;
  advertisingSourceName: string;
  orderMediumName: string;
  priorOrdersCount: number;
  lastPriorOrderDate: string | null;
  linkProvider: LinkProvider;
  attributionStatus: AttributionStatus | null;
  bucket: AttributionBucket;
  subChannel: string;
  pendingSync: boolean;
  adId: string | null;
  adName: string | null;
  adTitle: string | null;
  adClickedAt: string | null;
  firstAdId: string | null;
  touchpointsCount: number;
  campaignId: string | null;
  campaignName: string | null;
  adsetName: string | null;
  accountName: string | null;
  zticketLineName: string | null;
  daysToPurchase: number | null;
  manualSourceWasMeta: boolean;
  lastError: string | null;
  syncedAt: string | null;
}

export interface AdConversionRow {
  adId: string;
  adName: string;
  adTitle: string | null;
  adsetName: string | null;
  totalOrders: number;
  newOrders: number;
  repeatAdOrders: number;
  revenueArs: number;
  avgDaysToPurchase: number | null;
}

export interface CampaignDailyPoint {
  isoDate: string;
  dateAr: string;
  messages: number;
  totalOrders: number;
  newOrders: number;
  repeatAdOrders: number;
  totalInvestmentArs: number;
  revenueArs: number;
  conversionRatePct: number | null;
  newConversionRatePct: number | null;
  cpaArs: number | null;
  roas: number | null;
}

export interface ConversionTrendSummary {
  recentConvPct: number | null;
  previousConvPct: number | null;
  deltaPctPoints: number | null;
  direction: 'up' | 'down' | 'flat' | 'insufficient';
  recentLabel: string;
  previousLabel: string;
}

export interface CampaignConversionRow {
  key: string;
  campaignId: string | null;
  campaignName: string;
  accountName: string;
  currency: 'USD' | 'ARS';
  category: string;
  phoneLine: string;
  messages: number;
  spendArs: number;
  feeArs: number;
  totalInvestmentArs: number;
  cprArs: number;
  totalOrders: number;
  newOrders: number;
  repeatAdOrders: number;
  revenueArs: number;
  newRevenueArs: number;
  repeatAdRevenueArs: number;
  conversionRatePct: number | null;
  newConversionRatePct: number | null;
  cpaArs: number | null;
  roas: number | null;
  avgDaysToPurchase: number | null;
  isUnmapped: boolean;
  trend: ConversionTrendSummary;
  daily: CampaignDailyPoint[];
  ads: AdConversionRow[];
}

export interface OriginBucketSummary {
  bucket: AttributionBucket;
  label: string;
  shortLabel: string;
  ordersCount: number;
  sharePct: number;
  revenueArs: number;
  revenueSharePct: number;
}

export interface DailyConversionPoint {
  isoDate: string;
  dateAr: string;
  totalOrders: number;
  metaOrders: number;
  metaAdNew: number;
  metaAdRepeat: number;
  repeatDirect: number;
  organicDirect: number;
  untraceable: number;
  metaMessages: number;
  metaInvestmentArs: number;
  attributedRevenueArs: number;
  totalRevenueArs: number;
  conversionRatePct: number | null;
  newConversionRatePct: number | null;
  cpaArs: number | null;
  roas: number | null;
}

export interface ConversionReport {
  dateFrom: string;
  dateTo: string;
  deliveredOnly: boolean;
  summary: {
    totalOrders: number;
    totalRevenueArs: number;
    traceableOrders: number;
    traceableCoveragePct: number;
    metaAttributedOrders: number;
    metaAdNewOrders: number;
    metaAdRepeatOrders: number;
    repeatDirectOrders: number;
    organicDirectOrders: number;
    untraceableOrders: number;
    pendingSyncOrders: number;
    unmappedAdOrders: number;
    metaMessages: number;
    metaInvestmentArs: number;
    metaAttributedRevenueArs: number;
    overallConversionRatePct: number | null;
    newClientConversionRatePct: number | null;
    blendedCpaArs: number | null;
    attributedRoas: number | null;
    avgDaysToPurchase: number | null;
    manualMetaActuallyRepeatDirect: number;
    manualMetaActuallyOrganic: number;
    globalTrend: ConversionTrendSummary;
  };
  originBreakdown: OriginBucketSummary[];
  organicSubchannels: Array<{ label: string; ordersCount: number; revenueArs: number }>;
  untraceableBreakdown: Array<{ label: string; ordersCount: number; revenueArs: number }>;
  campaigns: CampaignConversionRow[];
  dailyTrend: DailyConversionPoint[];
  campaignIndex: Record<
    string,
    {
      totalOrders: number;
      newOrders: number;
      repeatAdOrders: number;
      revenueArs: number;
      avgDaysToPurchase: number | null;
      ads: Record<
        string,
        {
          totalOrders: number;
          newOrders: number;
          repeatAdOrders: number;
          revenueArs: number;
        }
      >;
    }
  >;
  orders: ClassifiedOrder[];
}

export const ATTRIBUTION_WINDOW_DAYS = 45;
const ORDER_TIME_GRACE_MS = 15 * 60 * 1000;
const DAY_MS = 86_400_000;

export function parseChatTicketLink(rawUrl: string | null | undefined): ParsedTicketLink {
  const clean = String(rawUrl || '').trim();
  if (!clean) return { provider: 'none', zticketId: null };
  const ztMatch = clean.match(/^https?:\/\/zticket\.zono\.com\.ar\/tickets\/([^/?#\s]+)/i);
  if (ztMatch?.[1]) {
    return { provider: 'zticket', zticketId: ztMatch[1].trim() };
  }
  if (/whaticket\.com/i.test(clean)) {
    return { provider: 'whaticket', zticketId: null };
  }
  return { provider: 'other', zticketId: null };
}

function endOfArDayMs(isoDate: string): number {
  // Argentina is UTC-3 (no DST): 23:59:59.999 AR = next day 02:59:59.999 UTC
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return Number.NaN;
  return Date.UTC(y, m - 1, d + 1, 2, 59, 59, 999);
}

/**
 * Selects the Last-Touch Meta ad referral from ZTicket messages before the order,
 * strictly respecting previous purchases (so a returning customer messaging without
 * clicking a new ad is NOT re-attributed to an old ad from an earlier order).
 */
export function selectLastTouchAdReferral(
  messages: ZTicketMessageLike[],
  options: {
    orderCreatedAt: string;
    orderDate: string;
    lastPriorOrderAt?: string | null;
    lastPriorOrderDate?: string | null;
    windowDays?: number;
  }
): SelectedAdTouchpoint | null {
  const createdMs = Date.parse(options.orderCreatedAt);
  const orderDayEndMs = endOfArDayMs(options.orderDate);
  // Many ERP orders store synthetic noon AR (T15:00:00.000Z) in created_at,
  // so an afternoon ad click on the same order_date happens after 15:00Z.
  // Use the later of end-of-day AR for order_date and created_at + grace.
  const upperBoundMs =
    Number.isFinite(orderDayEndMs) && Number.isFinite(createdMs)
      ? Math.max(orderDayEndMs, createdMs + ORDER_TIME_GRACE_MS)
      : Number.isFinite(orderDayEndMs)
      ? orderDayEndMs
      : createdMs + ORDER_TIME_GRACE_MS;
  if (!Number.isFinite(upperBoundMs)) return null;

  const windowDays = options.windowDays ?? ATTRIBUTION_WINDOW_DAYS;
  let lowerBoundMs = upperBoundMs - windowDays * DAY_MS;

  if (options.lastPriorOrderDate) {
    // Prior orders are strictly earlier calendar days (o2.order_date < o.order_date).
    // Bound by end of that prior order's AR day so afternoon clicks from that prior order
    // never leak into a later organic repeat order.
    const priorEndMs = endOfArDayMs(options.lastPriorOrderDate);
    if (Number.isFinite(priorEndMs) && priorEndMs > lowerBoundMs) {
      lowerBoundMs = priorEndMs;
    }
  } else if (options.lastPriorOrderAt) {
    const priorMs = Date.parse(options.lastPriorOrderAt);
    if (Number.isFinite(priorMs) && priorMs > lowerBoundMs) {
      lowerBoundMs = priorMs;
    }
  }

  const eligible = (messages || [])
    .filter(m => !m?.isDeleted && !m?.isNote && m?.mediaType !== 'systemEvent')
    .filter(m => {
      const ref = m?.adReferral;
      if (!ref) return false;
      const sid = ref.sourceId != null ? String(ref.sourceId).trim() : '';
      return Boolean(sid);
    })
    .map(m => ({
      adId: String(m.adReferral!.sourceId).trim(),
      adTitle: m.adReferral?.title ? String(m.adReferral.title).trim() : null,
      adBody: m.adReferral?.body ? String(m.adReferral.body).trim() : null,
      adSourceUrl: m.adReferral?.sourceUrl ? String(m.adReferral.sourceUrl).trim() : null,
      createdAt: String(m.createdAt || ''),
      ms: Date.parse(String(m.createdAt || '')),
    }))
    .filter(item => Number.isFinite(item.ms) && item.ms <= upperBoundMs && item.ms > lowerBoundMs)
    .sort((a, b) => a.ms - b.ms);

  if (eligible.length === 0) return null;

  const first = eligible[0];
  const last = eligible[eligible.length - 1];
  return {
    adId: last.adId,
    adTitle: last.adTitle,
    adBody: last.adBody,
    adSourceUrl: last.adSourceUrl,
    adClickedAt: last.createdAt,
    firstAdId: first.adId,
    firstAdClickedAt: first.createdAt,
    touchpointsCount: eligible.length,
  };
}

export function categorizeCampaignName(campaign: string): string {
  const lower = String(campaign || '').toLowerCase();
  if (lower.includes('termo') || lower.includes('cooper') || lower.includes('universal') || lower.includes('will')) return 'Termotanques';
  if (lower.includes('tanque') || lower.includes('aquafort') || lower.includes('rotoplas') || lower.includes('tricapa') || lower.includes('cisterna')) return 'Tanques';
  if (lower.includes('biofort') || lower.includes('biodigestor') || lower.includes('bio auto') || lower.includes('bios')) return 'Biodigestores';
  if (lower.includes('meps') || lower.includes('equilibrio')) return 'MEPS';
  if (lower.includes('ingletadora') || lower.includes('daewoo') || lower.includes('herramienta') || lower.includes('escalera') || lower.includes('omaha') || lower.includes('gl16') || lower.includes('cargador') || lower.includes('cat')) return 'Herramientas';
  if (lower.includes('calefactor') || lower.includes('sirena') || lower.includes('flowater') || lower.includes('sillón') || lower.includes('sillon') || lower.includes('colombraro') || lower.includes('miami') || lower.includes('tolix') || lower.includes('silla')) return 'Hogar';
  if (lower.includes('latex') || lower.includes('látex')) return 'Pinturas';
  return 'Otros';
}

export function extractPhoneLineFromCampaign(campaign: string): string {
  const lineMatch = String(campaign || '').match(/\[([\d|]+)\]/);
  if (lineMatch?.[1]) return lineMatch[1].replaceAll('|', ' / ');
  const waMatch = String(campaign || '').match(/WA\s*(\d{4})/i);
  if (waMatch?.[1]) return waMatch[1];
  return '';
}

function resolveNonWhatsAppChannelLabel(channel: string | null): string | null {
  const norm = String(channel || '').trim().toLowerCase();
  if (norm === 'web_organica') return 'Web Orgánica';
  if (norm === 'mostrador_minorista') return 'Mostrador';
  if (norm === 'mayorista') return 'Mayorista';
  return null;
}

export function classifyOrderAttribution(row: RawOrderAttributionRow): ClassifiedOrder {
  const parsed = parseChatTicketLink(row.whaticket_link);
  const linkProvider: LinkProvider = row.link_provider || parsed.provider;
  const priorOrdersCount = Number(row.prior_orders_count || 0);
  const isRepeatCustomer = priorOrdersCount > 0;
  const totalAmount = Number(row.total_amount || 0);
  const manualSource = String(row.advertising_source_name || '').trim();
  const manualSourceWasMeta = /\b(meta|facebook|publicidad meta|fb)\b/i.test(manualSource);
  const nonWaLabel = resolveNonWhatsAppChannelLabel(row.channel);

  let bucket: AttributionBucket = 'untraceable';
  let subChannel = 'Sin trazabilidad';
  let pendingSync = false;

  if (row.attribution_status === 'ad_attributed' && row.ad_id) {
    bucket = isRepeatCustomer ? 'meta_ad_repeat' : 'meta_ad_new';
    subChannel = isRepeatCustomer ? 'Recompra vía Anuncio Meta' : 'Cliente Nuevo vía Anuncio Meta';
  } else if (row.attribution_status === 'no_ad_referral') {
    if (isRepeatCustomer) {
      bucket = 'repeat_direct';
      subChannel = nonWaLabel ? `Cliente habitual (${nonWaLabel})` : 'Cliente habitual · WhatsApp directo';
    } else {
      bucket = 'organic_direct';
      subChannel = nonWaLabel || (manualSource && !manualSourceWasMeta ? manualSource : 'WhatsApp directo / Orgánico');
    }
  } else if (linkProvider === 'none' && nonWaLabel) {
    // Non-WhatsApp channels (Web orgánica, Mostrador, Mayorista) don't use ZTicket links
    if (isRepeatCustomer) {
      bucket = 'repeat_direct';
      subChannel = `Cliente habitual (${nonWaLabel})`;
    } else {
      bucket = 'organic_direct';
      subChannel = nonWaLabel;
    }
  } else if (linkProvider === 'zticket') {
    bucket = 'untraceable';
    pendingSync = row.attribution_status === null || row.attribution_status === 'zticket_error';
    subChannel = row.attribution_status === 'zticket_error' ? 'Error al consultar ZTicket' : 'Pendiente de sincronizar (ZTicket)';
  } else if (linkProvider === 'whaticket') {
    bucket = 'untraceable';
    subChannel = 'Whaticket legacy (sin dato de anuncio)';
  } else {
    bucket = 'untraceable';
    subChannel = 'WhatsApp sin link de ticket';
  }

  let daysToPurchase: number | null = null;
  if (row.ad_clicked_at) {
    const clickedMs = Date.parse(row.ad_clicked_at);
    const orderDayEndMs = endOfArDayMs(row.order_date);
    const createdMs = Date.parse(row.created_at);
    const isSyntheticNoon = /T15:00:00(?:\.000)?(?:Z|\+00:00)$/.test(String(row.created_at || ''));
    if (Number.isFinite(clickedMs)) {
      if (isSyntheticNoon && Number.isFinite(orderDayEndMs)) {
        // Compute calendar day delta in Argentina timezone (UTC-3)
        const clickedArDate = new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Argentina/Buenos_Aires',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        }).format(new Date(clickedMs));
        const d1 = Date.parse(`${clickedArDate}T12:00:00Z`);
        const d2 = Date.parse(`${row.order_date}T12:00:00Z`);
        if (Number.isFinite(d1) && Number.isFinite(d2)) {
          daysToPurchase = Math.max(0, Math.round((d2 - d1) / DAY_MS));
        }
      } else if (Number.isFinite(createdMs)) {
        daysToPurchase = Math.max(0, Math.round(((createdMs - clickedMs) / DAY_MS) * 10) / 10);
      }
    }
  }

  return {
    orderId: row.order_id,
    legacyCode: row.legacy_code || row.order_id.slice(0, 8),
    orderDate: row.order_date,
    createdAt: row.created_at,
    status: row.status,
    channel: row.channel || 'vendedor_externo',
    totalAmount,
    clientId: row.client_id,
    customerName: row.customer_name || 'Sin nombre',
    sellerName: row.seller_name || 'Sin vendedor',
    whaticketLink: row.whaticket_link,
    advertisingSourceName: manualSource || 'Sin origen',
    orderMediumName: row.order_medium_name || '-',
    priorOrdersCount,
    lastPriorOrderDate: row.last_prior_order_date,
    linkProvider,
    attributionStatus: row.attribution_status,
    bucket,
    subChannel,
    pendingSync,
    adId: row.ad_id,
    adName: row.ad_name,
    adTitle: row.ad_title,
    adClickedAt: row.ad_clicked_at,
    firstAdId: row.first_ad_id,
    touchpointsCount: Number(row.touchpoints_count || 0),
    campaignId: row.campaign_id,
    campaignName: row.campaign_name,
    adsetName: row.adset_name,
    accountName: row.account_name,
    zticketLineName: row.zticket_line_name,
    daysToPurchase,
    manualSourceWasMeta,
    lastError: row.last_error,
    syncedAt: row.synced_at,
  };
}

function isoToAr(iso: string): string {
  const parts = iso.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : iso;
}

function enumerateIsoDates(dateFrom: string, dateTo: string, maxDays = 180): string[] {
  const out: string[] = [];
  const start = Date.parse(`${dateFrom}T12:00:00Z`);
  const end = Date.parse(`${dateTo}T12:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return out;
  const totalDays = Math.min(maxDays, Math.round((end - start) / DAY_MS) + 1);
  for (let i = 0; i < totalDays; i++) {
    out.push(new Date(start + i * DAY_MS).toISOString().slice(0, 10));
  }
  return out;
}

export function computeConversionTrend(
  points: Array<{ isoDate: string; messages: number; orders: number }>
): ConversionTrendSummary {
  const active = points
    .filter(p => p.messages > 0 || p.orders > 0)
    .sort((a, b) => a.isoDate.localeCompare(b.isoDate));

  if (active.length < 2) {
    return {
      recentConvPct: null,
      previousConvPct: null,
      deltaPctPoints: null,
      direction: 'insufficient',
      recentLabel: '',
      previousLabel: '',
    };
  }

  const recentCount = active.length >= 6 ? 3 : Math.max(1, Math.floor(active.length / 2));
  const previousSlice = active.slice(0, active.length - recentCount);
  const recentSlice = active.slice(active.length - recentCount);

  const prevMsgs = previousSlice.reduce((s, d) => s + d.messages, 0);
  const prevOrders = previousSlice.reduce((s, d) => s + d.orders, 0);
  const recMsgs = recentSlice.reduce((s, d) => s + d.messages, 0);
  const recOrders = recentSlice.reduce((s, d) => s + d.orders, 0);

  const shortAr = (iso: string) => {
    const p = iso.split('-');
    return p.length === 3 ? `${p[2]}/${p[1]}` : iso;
  };
  const rangeLabel = (slice: typeof active) =>
    slice.length === 1
      ? shortAr(slice[0].isoDate)
      : `${shortAr(slice[0].isoDate)}–${shortAr(slice[slice.length - 1].isoDate)}`;

  const recentLabel = rangeLabel(recentSlice);
  const previousLabel = rangeLabel(previousSlice);

  if (prevMsgs < 10 || recMsgs < 10) {
    return {
      recentConvPct: recMsgs > 0 ? Number(((recOrders / recMsgs) * 100).toFixed(1)) : null,
      previousConvPct: prevMsgs > 0 ? Number(((prevOrders / prevMsgs) * 100).toFixed(1)) : null,
      deltaPctPoints: null,
      direction: 'insufficient',
      recentLabel,
      previousLabel,
    };
  }

  const previousConvPct = Number(((prevOrders / prevMsgs) * 100).toFixed(1));
  const recentConvPct = Number(((recOrders / recMsgs) * 100).toFixed(1));
  const deltaPctPoints = Number((recentConvPct - previousConvPct).toFixed(1));
  const direction: ConversionTrendSummary['direction'] =
    deltaPctPoints >= 0.8 ? 'up' : deltaPctPoints <= -0.8 ? 'down' : 'flat';

  return {
    recentConvPct,
    previousConvPct,
    deltaPctPoints,
    direction,
    recentLabel,
    previousLabel,
  };
}

const BUCKET_META: Array<{ bucket: AttributionBucket; label: string; shortLabel: string }> = [
  { bucket: 'meta_ad_new', label: 'Meta Ads · Cliente Nuevo', shortLabel: 'Meta Nuevo' },
  { bucket: 'meta_ad_repeat', label: 'Meta Ads · Recompra vía Anuncio', shortLabel: 'Meta Recompra' },
  { bucket: 'repeat_direct', label: 'Compra por ser Cliente (Directo)', shortLabel: 'Cliente Directo' },
  { bucket: 'organic_direct', label: 'Orgánico / Web / Mostrador / Otros', shortLabel: 'Orgánico / Otros' },
  { bucket: 'untraceable', label: 'Sin trazabilidad (Legacy / Pendiente)', shortLabel: 'Sin trazabilidad' },
];

export function buildConversionReport({
  orders: rawOrders,
  metaRows,
  dateFrom,
  dateTo,
  deliveredOnly,
  accountFilter = 'all',
}: {
  orders: RawOrderAttributionRow[];
  metaRows: MetaDailyCampaignMetric[];
  dateFrom: string;
  dateTo: string;
  deliveredOnly: boolean;
  accountFilter?: string;
}): ConversionReport {
  const normalizedAccFilter = accountFilter && accountFilter !== 'all' ? accountFilter.trim().toUpperCase() : null;
  const classified = rawOrders.map(classifyOrderAttribution);

  // 1. Aggregate Meta Ads campaign metrics from meta_ads_daily_campaigns
  type MutableCampaign = {
    key: string;
    campaignId: string | null;
    campaignName: string;
    accountName: string;
    currency: 'USD' | 'ARS';
    messages: number;
    spendArs: number;
    feeArs: number;
    totalOrders: number;
    newOrders: number;
    repeatAdOrders: number;
    revenueArs: number;
    newRevenueArs: number;
    repeatAdRevenueArs: number;
    daysSum: number;
    daysCount: number;
    isUnmapped: boolean;
    daily: Map<
      string,
      {
        isoDate: string;
        messages: number;
        totalOrders: number;
        newOrders: number;
        repeatAdOrders: number;
        totalInvestmentArs: number;
        revenueArs: number;
      }
    >;
    ads: Map<
      string,
      {
        adId: string;
        adName: string;
        adTitle: string | null;
        adsetName: string | null;
        totalOrders: number;
        newOrders: number;
        repeatAdOrders: number;
        revenueArs: number;
        daysSum: number;
        daysCount: number;
      }
    >;
  };

  const campaignsByKey = new Map<string, MutableCampaign>();
  const keyByCampaignId = new Map<string, string>();
  const dailyMap = new Map<
    string,
    {
      isoDate: string;
      totalOrders: number;
      metaAdNew: number;
      metaAdRepeat: number;
      repeatDirect: number;
      organicDirect: number;
      untraceable: number;
      metaMessages: number;
      metaInvestmentArs: number;
      attributedRevenueArs: number;
      totalRevenueArs: number;
    }
  >();

  const ensureDay = (isoDate: string) => {
    let d = dailyMap.get(isoDate);
    if (!d) {
      d = {
        isoDate,
        totalOrders: 0,
        metaAdNew: 0,
        metaAdRepeat: 0,
        repeatDirect: 0,
        organicDirect: 0,
        untraceable: 0,
        metaMessages: 0,
        metaInvestmentArs: 0,
        attributedRevenueArs: 0,
        totalRevenueArs: 0,
      };
      dailyMap.set(isoDate, d);
    }
    return d;
  };

  // Pre-seed every calendar day in [dateFrom, dateTo] so daily charts never skip quiet days
  const allRangeDates = enumerateIsoDates(dateFrom, dateTo);
  for (const d of allRangeDates) {
    ensureDay(d);
  }

  const ensureCampaignDay = (camp: MutableCampaign, isoDate: string) => {
    let cd = camp.daily.get(isoDate);
    if (!cd) {
      cd = {
        isoDate,
        messages: 0,
        totalOrders: 0,
        newOrders: 0,
        repeatAdOrders: 0,
        totalInvestmentArs: 0,
        revenueArs: 0,
      };
      camp.daily.set(isoDate, cd);
    }
    return cd;
  };

  for (const r of metaRows) {
    if (normalizedAccFilter && r.account_name.trim().toUpperCase() !== normalizedAccFilter) continue;
    const cid = r.campaign_id ? String(r.campaign_id).trim() : null;
    const key = cid ? `id:${cid}` : `name:${r.account_name.trim().toUpperCase()}|${r.campaign_name.trim().toUpperCase()}`;

    let camp = campaignsByKey.get(key);
    if (!camp) {
      camp = {
        key,
        campaignId: cid,
        campaignName: r.campaign_name,
        accountName: r.account_name,
        currency: r.currency === 'USD' ? 'USD' : 'ARS',
        messages: 0,
        spendArs: 0,
        feeArs: 0,
        totalOrders: 0,
        newOrders: 0,
        repeatAdOrders: 0,
        revenueArs: 0,
        newRevenueArs: 0,
        repeatAdRevenueArs: 0,
        daysSum: 0,
        daysCount: 0,
        isUnmapped: false,
        daily: new Map(),
        ads: new Map(),
      };
      campaignsByKey.set(key, camp);
      if (cid) keyByCampaignId.set(cid, key);
    } else if (r.campaign_name && camp.campaignName !== r.campaign_name) {
      // Keep the latest name seen (rows come ordered newest first or by date)
      camp.campaignName = r.campaign_name;
    }

    const spend = Number(r.spend_ars || 0);
    const fee = Number(r.fee_ars || 0);
    const msgs = Number(r.messages || 0);
    camp.messages += msgs;
    camp.spendArs += spend;
    camp.feeArs += fee;

    if (r.date_ar) {
      const day = ensureDay(r.date_ar);
      day.metaMessages += msgs;
      day.metaInvestmentArs += spend + fee;
      const cDay = ensureCampaignDay(camp, r.date_ar);
      cDay.messages += msgs;
      cDay.totalInvestmentArs += spend + fee;
    }
  }

  // 2. Process classified orders into buckets & campaigns
  const bucketTotals = new Map<AttributionBucket, { count: number; revenue: number }>(
    BUCKET_META.map(b => [b.bucket, { count: 0, revenue: 0 }])
  );
  const organicSubMap = new Map<string, { ordersCount: number; revenueArs: number }>();
  const untraceableSubMap = new Map<string, { ordersCount: number; revenueArs: number }>();

  let totalOrders = 0;
  let totalRevenueArs = 0;
  let pendingSyncOrders = 0;
  let unmappedAdOrders = 0;
  let daysGlobalSum = 0;
  let daysGlobalCount = 0;
  let manualMetaActuallyRepeatDirect = 0;
  let manualMetaActuallyOrganic = 0;

  for (const o of classified) {
    // If an account filter is active, filter Meta attributed orders to that account (and skip others only in campaign list)
    const matchesAccount =
      !normalizedAccFilter ||
      !o.accountName ||
      o.accountName.trim().toUpperCase() === normalizedAccFilter;

    if (normalizedAccFilter && (o.bucket === 'meta_ad_new' || o.bucket === 'meta_ad_repeat') && !matchesAccount) {
      continue;
    }

    totalOrders += 1;
    totalRevenueArs += o.totalAmount;
    const bt = bucketTotals.get(o.bucket)!;
    bt.count += 1;
    bt.revenue += o.totalAmount;

    if (o.pendingSync) pendingSyncOrders += 1;
    if (o.bucket === 'repeat_direct' && o.manualSourceWasMeta) manualMetaActuallyRepeatDirect += 1;
    if (o.bucket === 'organic_direct' && o.manualSourceWasMeta) manualMetaActuallyOrganic += 1;

    if (o.bucket === 'organic_direct') {
      const cur = organicSubMap.get(o.subChannel) || { ordersCount: 0, revenueArs: 0 };
      cur.ordersCount += 1;
      cur.revenueArs += o.totalAmount;
      organicSubMap.set(o.subChannel, cur);
    } else if (o.bucket === 'untraceable') {
      const cur = untraceableSubMap.get(o.subChannel) || { ordersCount: 0, revenueArs: 0 };
      cur.ordersCount += 1;
      cur.revenueArs += o.totalAmount;
      untraceableSubMap.set(o.subChannel, cur);
    }

    const day = ensureDay(o.orderDate);
    day.totalOrders += 1;
    day.totalRevenueArs += o.totalAmount;
    if (o.bucket === 'meta_ad_new') {
      day.metaAdNew += 1;
      day.attributedRevenueArs += o.totalAmount;
    } else if (o.bucket === 'meta_ad_repeat') {
      day.metaAdRepeat += 1;
      day.attributedRevenueArs += o.totalAmount;
    } else if (o.bucket === 'repeat_direct') {
      day.repeatDirect += 1;
    } else if (o.bucket === 'organic_direct') {
      day.organicDirect += 1;
    } else {
      day.untraceable += 1;
    }

    if (o.bucket === 'meta_ad_new' || o.bucket === 'meta_ad_repeat') {
      if (o.daysToPurchase !== null) {
        daysGlobalSum += o.daysToPurchase;
        daysGlobalCount += 1;
      }

      const cid = o.campaignId ? String(o.campaignId).trim() : null;
      const campKey = cid ? keyByCampaignId.get(cid) || `id:${cid}` : '__unmapped__';
      let camp = campaignsByKey.get(campKey);

      if (!camp) {
        const isUnmapped = !cid;
        if (isUnmapped) unmappedAdOrders += 1;
        camp = {
          key: campKey,
          campaignId: cid,
          campaignName: o.campaignName || (isUnmapped ? 'Anuncios sin campaña sincronizada (ejecutar sync)' : `Campaña ${cid}`),
          accountName: o.accountName || (isUnmapped ? 'Sin cuenta' : 'Meta Ads'),
          currency: 'ARS',
          messages: 0,
          spendArs: 0,
          feeArs: 0,
          totalOrders: 0,
          newOrders: 0,
          repeatAdOrders: 0,
          revenueArs: 0,
          newRevenueArs: 0,
          repeatAdRevenueArs: 0,
          daysSum: 0,
          daysCount: 0,
          isUnmapped,
          daily: new Map(),
          ads: new Map(),
        };
        campaignsByKey.set(campKey, camp);
        if (cid) keyByCampaignId.set(cid, campKey);
      }

      camp.totalOrders += 1;
      camp.revenueArs += o.totalAmount;
      const cDay = ensureCampaignDay(camp, o.orderDate);
      cDay.totalOrders += 1;
      cDay.revenueArs += o.totalAmount;
      if (o.bucket === 'meta_ad_new') {
        camp.newOrders += 1;
        camp.newRevenueArs += o.totalAmount;
        cDay.newOrders += 1;
      } else {
        camp.repeatAdOrders += 1;
        camp.repeatAdRevenueArs += o.totalAmount;
        cDay.repeatAdOrders += 1;
      }
      if (o.daysToPurchase !== null) {
        camp.daysSum += o.daysToPurchase;
        camp.daysCount += 1;
      }

      if (o.adId) {
        let ad = camp.ads.get(o.adId);
        if (!ad) {
          ad = {
            adId: o.adId,
            adName: o.adName || o.adTitle || `Anuncio ${o.adId}`,
            adTitle: o.adTitle,
            adsetName: o.adsetName,
            totalOrders: 0,
            newOrders: 0,
            repeatAdOrders: 0,
            revenueArs: 0,
            daysSum: 0,
            daysCount: 0,
          };
          camp.ads.set(o.adId, ad);
        }
        ad.totalOrders += 1;
        ad.revenueArs += o.totalAmount;
        if (o.bucket === 'meta_ad_new') ad.newOrders += 1;
        else ad.repeatAdOrders += 1;
        if (o.daysToPurchase !== null) {
          ad.daysSum += o.daysToPurchase;
          ad.daysCount += 1;
        }
      }
    }
  }

  // 3. Finalize campaign rows & index
  const campaignIndex: ConversionReport['campaignIndex'] = {};
  let totalMetaMessages = 0;
  let totalMetaInvestmentArs = 0;

  const campaigns: CampaignConversionRow[] = Array.from(campaignsByKey.values())
    .map(c => {
      const totalInvestmentArs = c.spendArs + c.feeArs;
      totalMetaMessages += c.messages;
      totalMetaInvestmentArs += totalInvestmentArs;
      const conversionRatePct = c.messages > 0 ? Number(((c.totalOrders / c.messages) * 100).toFixed(2)) : null;
      const newConversionRatePct = c.messages > 0 ? Number(((c.newOrders / c.messages) * 100).toFixed(2)) : null;
      const cpaArs = c.totalOrders > 0 ? Math.round(totalInvestmentArs / c.totalOrders) : null;
      const roas = totalInvestmentArs > 0 ? Number((c.revenueArs / totalInvestmentArs).toFixed(2)) : null;
      const avgDaysToPurchase = c.daysCount > 0 ? Number((c.daysSum / c.daysCount).toFixed(1)) : null;

      const ads: AdConversionRow[] = Array.from(c.ads.values())
        .map(a => ({
          adId: a.adId,
          adName: a.adName,
          adTitle: a.adTitle,
          adsetName: a.adsetName,
          totalOrders: a.totalOrders,
          newOrders: a.newOrders,
          repeatAdOrders: a.repeatAdOrders,
          revenueArs: Math.round(a.revenueArs),
          avgDaysToPurchase: a.daysCount > 0 ? Number((a.daysSum / a.daysCount).toFixed(1)) : null,
        }))
        .sort((a, b) => b.totalOrders - a.totalOrders || b.revenueArs - a.revenueArs);

      if (c.campaignId) {
        const adIdx: Record<string, { totalOrders: number; newOrders: number; repeatAdOrders: number; revenueArs: number }> = {};
        for (const a of ads) {
          adIdx[a.adId] = {
            totalOrders: a.totalOrders,
            newOrders: a.newOrders,
            repeatAdOrders: a.repeatAdOrders,
            revenueArs: a.revenueArs,
          };
        }
        campaignIndex[c.campaignId] = {
          totalOrders: c.totalOrders,
          newOrders: c.newOrders,
          repeatAdOrders: c.repeatAdOrders,
          revenueArs: Math.round(c.revenueArs),
          avgDaysToPurchase,
          ads: adIdx,
        };
      }

      const dailyDates = allRangeDates.length
        ? allRangeDates
        : Array.from(c.daily.keys()).sort();
      const daily: CampaignDailyPoint[] = dailyDates.map(isoDate => {
        const d = c.daily.get(isoDate) || {
          isoDate,
          messages: 0,
          totalOrders: 0,
          newOrders: 0,
          repeatAdOrders: 0,
          totalInvestmentArs: 0,
          revenueArs: 0,
        };
        return {
          isoDate,
          dateAr: isoToAr(isoDate),
          messages: d.messages,
          totalOrders: d.totalOrders,
          newOrders: d.newOrders,
          repeatAdOrders: d.repeatAdOrders,
          totalInvestmentArs: Math.round(d.totalInvestmentArs),
          revenueArs: Math.round(d.revenueArs),
          conversionRatePct: d.messages > 0 ? Number(((d.totalOrders / d.messages) * 100).toFixed(1)) : null,
          newConversionRatePct: d.messages > 0 ? Number(((d.newOrders / d.messages) * 100).toFixed(1)) : null,
          cpaArs: d.totalOrders > 0 ? Math.round(d.totalInvestmentArs / d.totalOrders) : null,
          roas: d.totalInvestmentArs > 0 ? Number((d.revenueArs / d.totalInvestmentArs).toFixed(2)) : null,
        };
      });

      const trend = computeConversionTrend(
        daily.map(d => ({ isoDate: d.isoDate, messages: d.messages, orders: d.totalOrders }))
      );

      return {
        key: c.key,
        campaignId: c.campaignId,
        campaignName: c.campaignName,
        accountName: c.accountName,
        currency: c.currency,
        category: c.isUnmapped ? 'Sin clasificar' : categorizeCampaignName(c.campaignName),
        phoneLine: extractPhoneLineFromCampaign(c.campaignName),
        messages: c.messages,
        spendArs: Math.round(c.spendArs),
        feeArs: Math.round(c.feeArs),
        totalInvestmentArs: Math.round(totalInvestmentArs),
        cprArs: c.messages > 0 ? Math.round(totalInvestmentArs / c.messages) : 0,
        totalOrders: c.totalOrders,
        newOrders: c.newOrders,
        repeatAdOrders: c.repeatAdOrders,
        revenueArs: Math.round(c.revenueArs),
        newRevenueArs: Math.round(c.newRevenueArs),
        repeatAdRevenueArs: Math.round(c.repeatAdRevenueArs),
        conversionRatePct,
        newConversionRatePct,
        cpaArs,
        roas,
        avgDaysToPurchase,
        isUnmapped: c.isUnmapped,
        trend,
        daily,
        ads,
      };
    })
    .sort((a, b) => b.totalOrders - a.totalOrders || b.totalInvestmentArs - a.totalInvestmentArs);

  const metaAdNew = bucketTotals.get('meta_ad_new')!;
  const metaAdRepeat = bucketTotals.get('meta_ad_repeat')!;
  const repeatDirect = bucketTotals.get('repeat_direct')!;
  const organicDirect = bucketTotals.get('organic_direct')!;
  const untraceable = bucketTotals.get('untraceable')!;

  const metaAttributedOrders = metaAdNew.count + metaAdRepeat.count;
  const metaAttributedRevenueArs = metaAdNew.revenue + metaAdRepeat.revenue;
  const traceableOrders = totalOrders - untraceable.count;
  const traceableCoveragePct = totalOrders > 0 ? Number(((traceableOrders / totalOrders) * 100).toFixed(1)) : 0;

  const originBreakdown: OriginBucketSummary[] = BUCKET_META.map(meta => {
    const t = bucketTotals.get(meta.bucket)!;
    return {
      bucket: meta.bucket,
      label: meta.label,
      shortLabel: meta.shortLabel,
      ordersCount: t.count,
      sharePct: totalOrders > 0 ? Number(((t.count / totalOrders) * 100).toFixed(1)) : 0,
      revenueArs: Math.round(t.revenue),
      revenueSharePct: totalRevenueArs > 0 ? Number(((t.revenue / totalRevenueArs) * 100).toFixed(1)) : 0,
    };
  });

  const dailyTrend: DailyConversionPoint[] = Array.from(dailyMap.values())
    .sort((a, b) => a.isoDate.localeCompare(b.isoDate))
    .map(d => {
      const metaOrders = d.metaAdNew + d.metaAdRepeat;
      const invest = Math.round(d.metaInvestmentArs);
      const attrRev = Math.round(d.attributedRevenueArs);
      return {
        isoDate: d.isoDate,
        dateAr: isoToAr(d.isoDate),
        totalOrders: d.totalOrders,
        metaOrders,
        metaAdNew: d.metaAdNew,
        metaAdRepeat: d.metaAdRepeat,
        repeatDirect: d.repeatDirect,
        organicDirect: d.organicDirect,
        untraceable: d.untraceable,
        metaMessages: d.metaMessages,
        metaInvestmentArs: invest,
        attributedRevenueArs: attrRev,
        totalRevenueArs: Math.round(d.totalRevenueArs),
        conversionRatePct: d.metaMessages > 0 ? Number(((metaOrders / d.metaMessages) * 100).toFixed(1)) : null,
        newConversionRatePct: d.metaMessages > 0 ? Number(((d.metaAdNew / d.metaMessages) * 100).toFixed(1)) : null,
        cpaArs: metaOrders > 0 ? Math.round(invest / metaOrders) : null,
        roas: invest > 0 ? Number((attrRev / invest).toFixed(2)) : null,
      };
    });

  const globalTrend = computeConversionTrend(
    dailyTrend.map(d => ({ isoDate: d.isoDate, messages: d.metaMessages, orders: d.metaOrders }))
  );

  return {
    dateFrom,
    dateTo,
    deliveredOnly,
    summary: {
      totalOrders,
      totalRevenueArs: Math.round(totalRevenueArs),
      traceableOrders,
      traceableCoveragePct,
      metaAttributedOrders,
      metaAdNewOrders: metaAdNew.count,
      metaAdRepeatOrders: metaAdRepeat.count,
      repeatDirectOrders: repeatDirect.count,
      organicDirectOrders: organicDirect.count,
      untraceableOrders: untraceable.count,
      pendingSyncOrders,
      unmappedAdOrders,
      metaMessages: totalMetaMessages,
      metaInvestmentArs: Math.round(totalMetaInvestmentArs),
      metaAttributedRevenueArs: Math.round(metaAttributedRevenueArs),
      overallConversionRatePct:
        totalMetaMessages > 0 ? Number(((metaAttributedOrders / totalMetaMessages) * 100).toFixed(2)) : null,
      newClientConversionRatePct:
        totalMetaMessages > 0 ? Number(((metaAdNew.count / totalMetaMessages) * 100).toFixed(2)) : null,
      blendedCpaArs: metaAttributedOrders > 0 ? Math.round(totalMetaInvestmentArs / metaAttributedOrders) : null,
      attributedRoas:
        totalMetaInvestmentArs > 0 ? Number((metaAttributedRevenueArs / totalMetaInvestmentArs).toFixed(2)) : null,
      avgDaysToPurchase: daysGlobalCount > 0 ? Number((daysGlobalSum / daysGlobalCount).toFixed(1)) : null,
      manualMetaActuallyRepeatDirect,
      manualMetaActuallyOrganic,
      globalTrend,
    },
    originBreakdown,
    organicSubchannels: Array.from(organicSubMap.entries())
      .map(([label, v]) => ({ label, ordersCount: v.ordersCount, revenueArs: Math.round(v.revenueArs) }))
      .sort((a, b) => b.ordersCount - a.ordersCount),
    untraceableBreakdown: Array.from(untraceableSubMap.entries())
      .map(([label, v]) => ({ label, ordersCount: v.ordersCount, revenueArs: Math.round(v.revenueArs) }))
      .sort((a, b) => b.ordersCount - a.ordersCount),
    campaigns,
    dailyTrend,
    campaignIndex,
    orders: classified,
  };
}
