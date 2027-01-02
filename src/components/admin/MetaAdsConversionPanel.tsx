'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  RefreshCw,
  Target,
  TrendingUp,
  TrendingDown,
  Minus,
  BarChart3,
  Users,
  UserCheck,
  Sparkles,
  Download,
  Search,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Clock,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  X,
  Loader2,
  Layers,
  Info,
  ShieldCheck,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatPrice } from '@/lib/utils';
import ReportDateRangePicker, { displayReportDate } from '@/components/ui/ReportDateRangePicker';
import { financeDateRange } from '@/lib/financeDateRange';
import type {
  AttributionBucket,
  CampaignConversionRow,
  ClassifiedOrder,
  ConversionReport,
  ConversionTrendSummary,
} from '@/lib/metaAdsAttribution';

interface SyncStatus {
  pendingSyncOrders: number;
  unmappedAdOrders: number;
  lastSyncedAt: string | null;
  zticketConfigured: boolean;
  metaConfigured: boolean;
}

type SortField =
  | 'totalOrders'
  | 'conversionRatePct'
  | 'messages'
  | 'totalInvestmentArs'
  | 'cpaArs'
  | 'revenueArs'
  | 'roas';

const AR_DATETIME_PARTS = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/Argentina/Buenos_Aires',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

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

function formatArDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  const parts = AR_DATETIME_PARTS.formatToParts(d);
  const get = (t: string) => parts.find(p => p.type === t)?.value || '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')} hs`;
}

function formatIsoDateAr(isoDate: string | null | undefined): string {
  if (!isoDate) return '-';
  const parts = isoDate.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : isoDate;
}

function formatPct(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${value.toLocaleString('es-AR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

function formatShortDayAr(isoDate: string): string {
  const parts = isoDate.split('-');
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : isoDate;
}

function formatCompactMoney(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '$0';
  if (Math.abs(value) >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (Math.abs(value) >= 1_000) return `$${Math.round(value / 1_000)}k`;
  return `$${Math.round(value)}`;
}

function TrendBadge({
  trend,
  onClick,
  compact = false,
}: {
  trend: ConversionTrendSummary;
  onClick?: () => void;
  compact?: boolean;
}) {
  const title =
    trend.direction === 'insufficient'
      ? 'Muestra insuficiente para comparar tendencia (se requieren al menos 10 mensajes por tramo).'
      : `Tramo reciente (${trend.recentLabel}): ${formatPct(trend.recentConvPct, 1)} vs tramo anterior (${trend.previousLabel}): ${formatPct(trend.previousConvPct, 1)}`;

  const cls =
    trend.direction === 'up'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
      : trend.direction === 'down'
      ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
      : trend.direction === 'flat'
      ? 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200/70'
      : 'bg-slate-50 text-slate-400 border-slate-200/80 hover:bg-slate-100';

  const Icon =
    trend.direction === 'up'
      ? TrendingUp
      : trend.direction === 'down'
      ? TrendingDown
      : Minus;

  const deltaText =
    trend.deltaPctPoints !== null
      ? `${trend.deltaPctPoints > 0 ? '+' : ''}${trend.deltaPctPoints.toLocaleString('es-AR', {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        })} pp`
      : '';

  const label =
    trend.direction === 'up'
      ? compact
        ? deltaText
        : `Subiendo ${deltaText}`
      : trend.direction === 'down'
      ? compact
        ? deltaText
        : `Bajando ${deltaText}`
      : trend.direction === 'flat'
      ? compact
        ? 'Estable'
        : `Estable (${deltaText})`
      : compact
      ? '—'
      : 'Sin tendencia aún';

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={`${title} · Clic para ver evolución diaria`}
        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10.5px] font-mono font-black border transition-colors cursor-pointer ${cls}`}
      >
        <Icon className="w-3 h-3 shrink-0" />
        <span>{label}</span>
      </button>
    );
  }

  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[11px] font-mono font-black border ${cls}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}

const BUCKET_STYLES: Record<
  AttributionBucket,
  { bar: string; badge: string; dot: string; cardBg: string; label: string }
> = {
  meta_ad_new: {
    bar: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    dot: 'bg-emerald-500',
    cardBg: 'border-emerald-200/80 bg-emerald-50/40',
    label: 'Meta · Nuevo',
  },
  meta_ad_repeat: {
    bar: 'bg-violet-500',
    badge: 'bg-violet-50 text-violet-800 border-violet-200',
    dot: 'bg-violet-500',
    cardBg: 'border-violet-200/80 bg-violet-50/40',
    label: 'Meta · Recompra',
  },
  repeat_direct: {
    bar: 'bg-sky-500',
    badge: 'bg-sky-50 text-sky-800 border-sky-200',
    dot: 'bg-sky-500',
    cardBg: 'border-sky-200/80 bg-sky-50/40',
    label: 'Cliente Directo',
  },
  organic_direct: {
    bar: 'bg-amber-400',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    dot: 'bg-amber-400',
    cardBg: 'border-amber-200/80 bg-amber-50/40',
    label: 'Orgánico / Otros',
  },
  untraceable: {
    bar: 'bg-slate-300',
    badge: 'bg-slate-100 text-slate-600 border-slate-200',
    dot: 'bg-slate-400',
    cardBg: 'border-slate-200 bg-slate-50/60',
    label: 'Sin trazabilidad',
  },
};

export default function MetaAdsConversionPanel({
  refreshTrigger = 0,
}: {
  refreshTrigger?: number;
}) {
  // Default to since 23/12/2026 (or last 15 days once further into 2027)
  const [dateFrom, setDateFrom] = useState<string>(() => {
    const today = argentinaTodayISO();
    const min15 = shiftIsoDays(today, -14);
    return min15 < '2026-12-23' ? '2026-12-23' : min15;
  });
  const [dateTo, setDateTo] = useState<string>(() => argentinaTodayISO());
  const [deliveredOnly, setDeliveredOnly] = useState<boolean>(false);
  const [accountFilter, setAccountFilter] = useState<string>('all');
  const [campaignSearch, setCampaignSearch] = useState<string>('');
  const [sortField, setSortField] = useState<SortField>('totalOrders');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [expandedCampaigns, setExpandedCampaigns] = useState<Set<string>>(new Set());

  // Daily Evolution Panel State
  const dailySectionRef = useRef<HTMLDivElement | null>(null);
  const autoSyncedRangeRef = useRef<string>('');
  const [dailyCampaignKey, setDailyCampaignKey] = useState<string>('all');
  const [dailyMetric, setDailyMetric] = useState<'conversion' | 'orders' | 'cpa' | 'roas'>('conversion');
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(null);
  const [showDailyTable, setShowDailyTable] = useState<boolean>(true);
  const [autoSyncing, setAutoSyncing] = useState<boolean>(false);

  // Audit Orders Section
  const [showOrdersAudit, setShowOrdersAudit] = useState<boolean>(false);
  const [orderBucketFilter, setOrderBucketFilter] = useState<'all' | AttributionBucket | 'discrepancy'>('all');
  const [orderSearch, setOrderSearch] = useState<string>('');

  // API state
  const [report, setReport] = useState<ConversionReport | null>(null);
  const [accounts, setAccounts] = useState<string[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [syncProgress, setSyncProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncFeedback, setSyncFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    message: string;
    warnings?: string[];
  } | null>(null);

  const getAuthHeaders = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const token = session?.access_token;
    if (!token) {
      throw new Error('Tu sesión expiró. Volvé a iniciar sesión para consultar la conversión.');
    }
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }, []);

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = await getAuthHeaders();
      const qs = new URLSearchParams({
        dateFrom,
        dateTo,
        deliveredOnly: String(deliveredOnly),
        account: accountFilter,
      });
      const res = await fetch(`/api/admin/meta-ads-conversion?${qs.toString()}`, {
        headers: { Authorization: headers.Authorization },
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'No se pudo cargar el reporte de conversión.');
      }
      setReport(data.report);
      setAccounts(data.accounts || []);
      setSyncStatus(data.syncStatus || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error consultando el índice de conversión.');
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders, dateFrom, dateTo, deliveredOnly, accountFilter]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport, refreshTrigger]);

  // Quiet automatic sync on open when there are a few newly created ZTicket orders pending
  useEffect(() => {
    const rangeKey = `${dateFrom}|${dateTo}`;
    if (
      loading ||
      syncing ||
      autoSyncing ||
      !syncStatus ||
      !syncStatus.zticketConfigured ||
      syncStatus.pendingSyncOrders <= 0 ||
      syncStatus.pendingSyncOrders > 30 ||
      autoSyncedRangeRef.current === rangeKey
    ) {
      return;
    }
    autoSyncedRangeRef.current = rangeKey;
    let cancelled = false;
    (async () => {
      setAutoSyncing(true);
      try {
        const headers = await getAuthHeaders();
        const res = await fetch('/api/admin/meta-ads-conversion', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            dateFrom,
            dateTo,
            maxOrders: 30,
            force: false,
            syncCatalog: true,
          }),
        });
        if (!cancelled && res.ok) {
          await fetchReport();
        }
      } catch {
        // Silent best-effort auto-sync; manual button remains available
      } finally {
        if (!cancelled) setAutoSyncing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loading, syncing, autoSyncing, syncStatus, dateFrom, dateTo, getAuthHeaders, fetchReport]);

  // Reset campaign daily filter if the selected campaign disappears on date/account change
  useEffect(() => {
    if (dailyCampaignKey !== 'all' && report && !report.campaigns.some(c => c.key === dailyCampaignKey)) {
      setDailyCampaignKey('all');
    }
  }, [dailyCampaignKey, report]);

  const inspectCampaignDaily = (campaignKey: string) => {
    setDailyCampaignKey(campaignKey);
    setSelectedDayIso(null);
    dailySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Unified daily series for either Global or a selected Campaign
  const dailySeries = useMemo(() => {
    if (!report) return [];
    if (dailyCampaignKey === 'all') {
      return report.dailyTrend.map(d => ({
        isoDate: d.isoDate,
        dateAr: d.dateAr,
        messages: d.metaMessages,
        metaOrders: d.metaOrders,
        newOrders: d.metaAdNew,
        repeatAdOrders: d.metaAdRepeat,
        repeatDirect: d.repeatDirect,
        organicDirect: d.organicDirect,
        untraceable: d.untraceable,
        totalOrders: d.totalOrders,
        investmentArs: d.metaInvestmentArs,
        revenueArs: d.attributedRevenueArs,
        conversionRatePct: d.conversionRatePct,
        newConversionRatePct: d.newConversionRatePct,
        cpaArs: d.cpaArs,
        roas: d.roas,
      }));
    }
    const camp = report.campaigns.find(c => c.key === dailyCampaignKey);
    if (!camp) return [];
    return camp.daily.map(d => ({
      isoDate: d.isoDate,
      dateAr: d.dateAr,
      messages: d.messages,
      metaOrders: d.totalOrders,
      newOrders: d.newOrders,
      repeatAdOrders: d.repeatAdOrders,
      repeatDirect: 0,
      organicDirect: 0,
      untraceable: 0,
      totalOrders: d.totalOrders,
      investmentArs: d.totalInvestmentArs,
      revenueArs: d.revenueArs,
      conversionRatePct: d.conversionRatePct,
      newConversionRatePct: d.newConversionRatePct,
      cpaArs: d.cpaArs,
      roas: d.roas,
    }));
  }, [report, dailyCampaignKey]);

  const activeDailyCampaign = useMemo(
    () => (dailyCampaignKey === 'all' ? null : report?.campaigns.find(c => c.key === dailyCampaignKey) || null),
    [report, dailyCampaignKey]
  );

  const activeDailyTrend: ConversionTrendSummary | null = activeDailyCampaign
    ? activeDailyCampaign.trend
    : report?.summary.globalTrend || null;

  const activeDailyAvgConv = activeDailyCampaign
    ? activeDailyCampaign.conversionRatePct
    : report?.summary.overallConversionRatePct ?? null;

  const activeDailyAvgRoas = activeDailyCampaign
    ? activeDailyCampaign.roas
    : report?.summary.attributedRoas ?? null;

  const activeDailyAvgCpa = activeDailyCampaign
    ? activeDailyCampaign.cpaArs
    : report?.summary.blendedCpaArs ?? null;

  const activeDayPoint = useMemo(() => {
    if (!dailySeries.length) return null;
    if (selectedDayIso) {
      const found = dailySeries.find(d => d.isoDate === selectedDayIso);
      if (found) return found;
    }
    // Default highlight to the latest day with activity
    const latestActive = [...dailySeries].reverse().find(d => d.messages > 0 || d.totalOrders > 0);
    return latestActive || dailySeries[dailySeries.length - 1];
  }, [dailySeries, selectedDayIso]);

  const prevDayOfActive = useMemo(() => {
    if (!activeDayPoint) return null;
    const idx = dailySeries.findIndex(d => d.isoDate === activeDayPoint.isoDate);
    if (idx <= 0) return null;
    for (let i = idx - 1; i >= 0; i--) {
      if (dailySeries[i].messages > 0 || dailySeries[i].metaOrders > 0) return dailySeries[i];
    }
    return null;
  }, [dailySeries, activeDayPoint]);

  const handleSyncAttribution = async (force = false) => {
    setSyncing(true);
    setSyncFeedback(null);
    setSyncProgress('Sincronizando catálogo de Meta Ads y pedidos en ZTicket...');
    try {
      const headers = await getAuthHeaders();
      let totalZticket = 0;
      let totalNonZticket = 0;
      let totalCatalog = 0;
      let totalResolved = 0;
      let totalErrors = 0;
      let allWarnings: string[] = [];
      let remaining = 1;
      let loop = 0;

      while (remaining > 0 && loop < 12) {
        const res = await fetch('/api/admin/meta-ads-conversion', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            dateFrom,
            dateTo,
            maxOrders: 50,
            force: force && loop === 0,
            syncCatalog: loop === 0,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'No se pudo sincronizar la atribución.');
        }
        totalZticket += Number(data.syncedZticketOrders || 0);
        totalNonZticket += Number(data.syncedNonZticketOrders || 0);
        totalCatalog += Number(data.catalogSynced || 0);
        totalResolved += Number(data.resolvedFromMeta || 0);
        totalErrors += Number(data.errors || 0);
        if (Array.isArray(data.warnings)) {
          allWarnings = Array.from(new Set([...allWarnings, ...data.warnings]));
        }
        remaining = Number(data.remainingPending || 0);
        loop += 1;
        if (remaining > 0) {
          setSyncProgress(`Procesados ${totalZticket} tickets de ZTicket · restan ${remaining}...`);
        }
        if (force) break;
      }

      setSyncFeedback({
        type: totalErrors > 0 || allWarnings.length > 0 ? 'warning' : 'success',
        message: `Sincronización completada: ${totalZticket} pedidos ZTicket analizados, ${totalNonZticket} pedidos de otros canales clasificados, ${totalCatalog} anuncios en catálogo Meta${totalResolved > 0 ? ` (+${totalResolved} resueltos por ID)` : ''}${remaining > 0 ? ` · Quedan ${remaining} pendientes` : ''}.`,
        warnings: allWarnings.length ? allWarnings : undefined,
      });
      await fetchReport();
    } catch (err) {
      setSyncFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Error al sincronizar atribución.',
      });
    } finally {
      setSyncing(false);
      setSyncProgress(null);
    }
  };

  const applyQuickRange = (preset: 'hoy' | 'ayer' | '7dias' | '15dias' | 'zticket' | 'mes') => {
    const today = argentinaTodayISO();
    if (preset === 'zticket') {
      setDateFrom('2026-12-23');
      setDateTo(today);
      return;
    }
    const range = financeDateRange(preset);
    setDateFrom(range.start);
    setDateTo(range.end);
  };

  const toggleCampaignExpand = (key: string) => {
    setExpandedCampaigns(prev => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortOrder(prev => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortField(field);
      setSortOrder('desc');
    }
  };

  const filteredCampaigns = useMemo(() => {
    const list = (report?.campaigns || []).filter(c => {
      const q = campaignSearch.trim().toLowerCase();
      if (!q) return true;
      return (
        c.campaignName.toLowerCase().includes(q) ||
        c.accountName.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.phoneLine.toLowerCase().includes(q) ||
        (c.campaignId || '').includes(q) ||
        c.ads.some(a => a.adName.toLowerCase().includes(q) || (a.adTitle || '').toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      const val = (row: CampaignConversionRow): number => {
        const v = row[sortField];
        return v === null || v === undefined ? -1 : Number(v);
      };
      const diff = val(b) - val(a);
      return sortOrder === 'desc' ? diff : -diff;
    });
  }, [report?.campaigns, campaignSearch, sortField, sortOrder]);

  const filteredAuditOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return (report?.orders || []).filter(o => {
      if (orderBucketFilter === 'discrepancy') {
        const isDiscrepancy =
          (o.bucket === 'repeat_direct' && o.manualSourceWasMeta) ||
          (o.bucket === 'organic_direct' && o.manualSourceWasMeta);
        if (!isDiscrepancy) return false;
      } else if (orderBucketFilter !== 'all' && o.bucket !== orderBucketFilter) {
        return false;
      }
      if (!q) return true;
      return (
        o.legacyCode.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        (o.campaignName || '').toLowerCase().includes(q) ||
        (o.adName || '').toLowerCase().includes(q) ||
        (o.adTitle || '').toLowerCase().includes(q) ||
        o.advertisingSourceName.toLowerCase().includes(q) ||
        o.sellerName.toLowerCase().includes(q)
      );
    });
  }, [report?.orders, orderBucketFilter, orderSearch]);

  const handleExportCsv = () => {
    if (!filteredCampaigns.length) return;
    const headers = [
      'Período',
      'Cuenta',
      'ID Campaña',
      'Campaña',
      'Categoría',
      'Mensajes Meta',
      'Pedidos Totales',
      'Pedidos Cliente Nuevo',
      'Pedidos Recompra vía Anuncio',
      'Conversión Total (%)',
      'Conversión Nuevos (%)',
      'Inversión Total ARS',
      'CPR ARS',
      'CPA Real ARS',
      'Facturación Atribuida ARS',
      'ROAS Real',
      'Días Promedio Compra',
    ];
    const periodLabel = `${displayReportDate(dateFrom)} - ${displayReportDate(dateTo)}`;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredCampaigns.map(c =>
      [
        periodLabel,
        c.accountName,
        c.campaignId || '',
        c.campaignName,
        c.category,
        c.messages,
        c.totalOrders,
        c.newOrders,
        c.repeatAdOrders,
        c.conversionRatePct ?? '',
        c.newConversionRatePct ?? '',
        c.totalInvestmentArs,
        c.cprArs,
        c.cpaArs ?? '',
        c.revenueArs,
        c.roas ?? '',
        c.avgDaysToPurchase ?? '',
      ]
        .map(esc)
        .join(',')
    );
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `conversion-campanas-${dateFrom}_a_${dateTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const summary = report?.summary;
  const sortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown className="w-2.5 h-2.5 opacity-30" />;
    return sortOrder === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-indigo-600" />
    ) : (
      <ArrowUp className="w-3 h-3 text-indigo-600" />
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-indigo-600 text-white rounded-2xl shadow-md shadow-indigo-600/20 shrink-0">
              <Target className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-black text-slate-900">
                  Índice de Conversión por Campaña y Origen Real de Ventas
                </h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Atribución Last-Touch · ZTicket + Meta API
                </span>
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200"
                  title="Un Cloudflare Worker sincroniza automáticamente cada hora los pedidos nuevos de ZTicket, el catálogo de anuncios y el histórico diario de Meta Ads."
                >
                  <Clock className="w-3 h-3" />
                  {autoSyncing ? 'Auto-sincronizando...' : 'Sync automática cada 1 h'}
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                Cruza cada pedido válido del ERP con el anuncio exacto (`ad_id`) en ZTicket y el historial del cliente para separar pauta nueva, recompra vía anuncio, compra directa por ser cliente y orgánico.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {syncStatus?.lastSyncedAt && (
              <span className="text-[11px] font-semibold text-slate-500 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl">
                Última sync:{' '}
                <strong className="text-slate-800 font-mono">{formatArDateTime(syncStatus.lastSyncedAt)}</strong>
              </span>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!filteredCampaigns.length}
              className="px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={() => handleSyncAttribution(false)}
              disabled={syncing}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-black flex items-center gap-2 shadow-sm shadow-indigo-600/20 transition-all cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              {syncing ? 'Sincronizando...' : 'Sincronizar Atribución'}
            </button>
          </div>
        </div>

        {/* Date Presets + Range Picker + Status Toggle */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-[260px]">
              <ReportDateRangePicker
                from={dateFrom}
                to={dateTo}
                onChange={(f, t) => {
                  setDateFrom(f);
                  setDateTo(t);
                }}
                hideLabel
                includeCurrentYear
              />
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  { id: 'hoy', label: 'Hoy' },
                  { id: 'ayer', label: 'Ayer' },
                  { id: '7dias', label: '7 días' },
                  { id: '15dias', label: '15 días' },
                  { id: 'zticket', label: 'Desde 23/12' },
                  { id: 'mes', label: 'Este mes' },
                ] as const
              ).map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyQuickRange(p.id)}
                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-50 hover:bg-slate-100 text-slate-600 border border-slate-200 cursor-pointer transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Valid vs Delivered toggle */}
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
              <button
                type="button"
                onClick={() => setDeliveredOnly(false)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                  !deliveredOnly ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Todos los válidos
              </button>
              <button
                type="button"
                onClick={() => setDeliveredOnly(true)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                  deliveredOnly ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Solo Entregados
              </button>
            </div>

            <select
              value={accountFilter}
              onChange={e => setAccountFilter(e.target.value)}
              className="h-9 px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="all">Todas las cuentas Meta</option>
              {accounts.map(acc => (
                <option key={acc} value={acc}>
                  {acc}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Sync Progress / Feedback / Pending Banner */}
      {syncProgress && (
        <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-900 text-xs font-bold flex items-center gap-2.5">
          <Loader2 className="w-4 h-4 animate-spin text-indigo-600 shrink-0" />
          <span>{syncProgress}</span>
        </div>
      )}

      {syncFeedback && (
        <div
          className={`p-4 rounded-2xl border text-xs space-y-1.5 ${
            syncFeedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : syncFeedback.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <p className="font-bold">{syncFeedback.message}</p>
            <button
              type="button"
              onClick={() => setSyncFeedback(null)}
              className="opacity-60 hover:opacity-100 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {syncFeedback.warnings && syncFeedback.warnings.length > 0 && (
            <ul className="list-disc pl-4 text-[11px] opacity-90 space-y-0.5">
              {syncFeedback.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!syncing && syncStatus && (syncStatus.pendingSyncOrders > 0 || syncStatus.unmappedAdOrders > 0) && (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-black">
                {syncStatus.pendingSyncOrders > 0
                  ? `Hay ${syncStatus.pendingSyncOrders} pedidos con link de ZTicket pendientes de analizar en este período.`
                  : `Hay ${syncStatus.unmappedAdOrders} pedidos con anuncio detectado aún sin campaña mapeada en el catálogo.`}
              </p>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Ejecutá &quot;Sincronizar Atribución&quot; para consultar ZTicket y vincular cada pedido a su campaña exacta de Meta Ads.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => handleSyncAttribution(false)}
            className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black shrink-0 cursor-pointer transition-colors"
          >
            Sincronizar ahora
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex flex-col items-center justify-center p-16 space-y-3 bg-white rounded-3xl border border-slate-100">
          <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
          <p className="text-xs text-slate-500 font-bold">Calculando conversión y atribución de campañas...</p>
        </div>
      ) : report && summary ? (
        <>
          {/* KPI Summary Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {/* 1. Conversión Global Meta */}
            <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Conversión Meta Ads
                </span>
                <div className="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
                  <Target className="w-4 h-4" />
                </div>
              </div>
              <div className="text-3xl font-black text-emerald-700 font-mono tracking-tight">
                {formatPct(summary.overallConversionRatePct, 1)}
              </div>
              <div className="text-[11px] text-slate-500 font-semibold space-y-0.5">
                <div>
                  Solo nuevos:{' '}
                  <strong className="text-slate-800 font-mono">
                    {formatPct(summary.newClientConversionRatePct, 1)}
                  </strong>
                </div>
                <div className="text-[10.5px] text-slate-400">
                  {summary.metaAttributedOrders} ped. / {summary.metaMessages.toLocaleString('es-AR')} msgs
                </div>
              </div>
            </div>

            {/* 2. Pedidos Atribuidos a Meta */}
            <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Pedidos por Anuncio
                </span>
                <div className="p-2 bg-indigo-50 text-indigo-600 rounded-xl">
                  <Sparkles className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-black text-slate-900 font-mono">
                  {summary.metaAttributedOrders}
                </span>
                <span className="text-xs font-bold text-slate-400">
                  de {summary.totalOrders}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold">
                <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {summary.metaAdNewOrders} nuevos
                </span>
                <span className="px-2 py-0.5 rounded-lg bg-violet-50 text-violet-700 border border-violet-200">
                  {summary.metaAdRepeatOrders} recompra
                </span>
              </div>
            </div>

            {/* 3. CPA & ROAS Real */}
            <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  CPA y ROAS Atribuido
                </span>
                <div className="p-2 bg-violet-50 text-violet-600 rounded-xl">
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black text-slate-900 font-mono">
                  {summary.blendedCpaArs !== null ? formatPrice(summary.blendedCpaArs) : '—'}
                </span>
                <span className="text-[10px] font-bold text-slate-400 uppercase">CPA</span>
              </div>
              <div className="text-[11px] text-slate-500 font-semibold flex items-center justify-between">
                <span>
                  ROAS:{' '}
                  <strong className="text-indigo-700 font-mono">
                    {summary.attributedRoas !== null ? `${summary.attributedRoas.toFixed(2)}x` : '—'}
                  </strong>
                </span>
                {summary.avgDaysToPurchase !== null && (
                  <span className="inline-flex items-center gap-1 text-slate-400" title="Días promedio desde el último clic en el anuncio hasta el pedido">
                    <Clock className="w-3 h-3" />
                    {summary.avgDaysToPurchase}d
                  </span>
                )}
              </div>
            </div>

            {/* 4. Compra por ser Cliente (Directo) */}
            <div className="bg-white p-5 rounded-3xl border border-sky-100 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-sky-600">
                  Compran por ser Clientes
                </span>
                <div className="p-2 bg-sky-50 text-sky-600 rounded-xl">
                  <UserCheck className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-black text-sky-700 font-mono">
                  {summary.repeatDirectOrders}
                </span>
                <span className="text-xs font-black text-sky-600/80 font-mono">
                  ({summary.totalOrders > 0 ? ((summary.repeatDirectOrders / summary.totalOrders) * 100).toFixed(1) : '0.0'}%)
                </span>
              </div>
              <div className="text-[11px] text-slate-500 font-semibold">
                Sin clic en anuncio ·{' '}
                <strong className="text-slate-800 font-mono">
                  {formatPrice(
                    report.originBreakdown.find(b => b.bucket === 'repeat_direct')?.revenueArs || 0
                  )}
                </strong>
              </div>
            </div>

            {/* 5. Cobertura de Trazabilidad */}
            <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Cobertura Trazable
                </span>
                <div className="p-2 bg-slate-100 text-slate-600 rounded-xl">
                  <ShieldCheck className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-black text-slate-900 font-mono">
                  {summary.traceableCoveragePct}%
                </span>
                <span className="text-xs font-bold text-slate-400">
                  ({summary.traceableOrders}/{summary.totalOrders})
                </span>
              </div>
              <div className="text-[11px] text-slate-500 font-semibold">
                Orgánico/Otros: <strong className="text-amber-700">{summary.organicDirectOrders}</strong> · Sin dato:{' '}
                <strong className="text-slate-700">{summary.untraceableOrders}</strong>
              </div>
            </div>
          </div>

          {/* Origin Breakdown Visual Bar + Cards */}
          <div className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-indigo-600" />
                  ¿De dónde vinieron realmente los {summary.totalOrders} pedidos?
                </h3>
                <p className="text-[11px] text-slate-500 font-medium">
                  Facturación total del período ({displayReportDate(dateFrom)} al {displayReportDate(dateTo)}):{' '}
                  <strong className="text-slate-800 font-mono">{formatPrice(summary.totalRevenueArs)}</strong>
                  {deliveredOnly ? ' · Solo pedidos Entregados' : ' · Excluye Cancelados y Retiros de empleados'}
                </p>
              </div>
              {(summary.manualMetaActuallyRepeatDirect > 0 || summary.manualMetaActuallyOrganic > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setShowOrdersAudit(true);
                    setOrderBucketFilter('discrepancy');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-[11px] font-bold transition-colors cursor-pointer"
                >
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {summary.manualMetaActuallyRepeatDirect + summary.manualMetaActuallyOrganic} pedidos cargados como Meta eran clientes directos/orgánicos (ver)
                  </span>
                </button>
              )}
            </div>

            {/* Stacked Progress Bar */}
            {summary.totalOrders > 0 && (
              <div className="w-full h-4 rounded-full bg-slate-100 overflow-hidden flex shadow-inner">
                {report.originBreakdown.map(item => {
                  if (item.ordersCount <= 0) return null;
                  const st = BUCKET_STYLES[item.bucket];
                  return (
                    <div
                      key={item.bucket}
                      className={`${st.bar} h-full transition-all`}
                      style={{ width: `${item.sharePct}%` }}
                      title={`${item.label}: ${item.ordersCount} pedidos (${item.sharePct}%) · ${formatPrice(item.revenueArs)}`}
                    />
                  );
                })}
              </div>
            )}

            {/* 5 Bucket Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {report.originBreakdown.map(item => {
                const st = BUCKET_STYLES[item.bucket];
                return (
                  <button
                    key={item.bucket}
                    type="button"
                    onClick={() => {
                      setShowOrdersAudit(true);
                      setOrderBucketFilter(item.bucket);
                    }}
                    className={`text-left p-3.5 rounded-2xl border transition-all hover:shadow-sm cursor-pointer space-y-1.5 ${st.cardBg}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-black text-slate-800">
                        <span className={`w-2.5 h-2.5 rounded-full ${st.dot}`} />
                        {item.shortLabel}
                      </span>
                      <span className="text-xs font-black font-mono text-slate-900">{item.sharePct}%</span>
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xl font-black font-mono text-slate-900">{item.ordersCount}</span>
                      <span className="text-[11px] font-mono font-bold text-slate-600">
                        {formatPrice(item.revenueArs)}
                      </span>
                    </div>
                    <p className="text-[10px] text-slate-500 font-medium truncate" title={item.label}>
                      {item.label}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Subchannels breakdown pills (Organic + Untraceable) */}
            {(report.organicSubchannels.length > 0 || report.untraceableBreakdown.length > 0) && (
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px]">
                {report.organicSubchannels.map(sc => (
                  <span
                    key={`org-${sc.label}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50/70 text-amber-900 border border-amber-200/80 font-semibold"
                  >
                    <span>{sc.label}:</span>
                    <strong className="font-mono">{sc.ordersCount}</strong>
                    <span className="text-amber-700/80 font-mono">({formatPrice(sc.revenueArs)})</span>
                  </span>
                ))}
                {report.untraceableBreakdown.map(ut => (
                  <span
                    key={`ut-${ut.label}`}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 text-slate-600 border border-slate-200 font-semibold"
                  >
                    <span>{ut.label}:</span>
                    <strong className="font-mono">{ut.ordersCount}</strong>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Daily Evolution Chart & Day-by-Day Decision Table */}
          <div
            ref={dailySectionRef}
            className="bg-white p-5 rounded-3xl border border-slate-100 shadow-sm space-y-4 scroll-mt-4"
          >
            <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                    <BarChart3 className="w-4 h-4 text-indigo-600" />
                    Evolución Diaria de Conversión
                  </h3>
                  {activeDailyTrend && <TrendBadge trend={activeDailyTrend} />}
                  {activeDailyAvgConv !== null && (
                    <span className="px-2.5 py-0.5 rounded-xl bg-slate-100 text-slate-700 text-[11px] font-mono font-bold">
                      Prom. período: {formatPct(activeDailyAvgConv, 1)}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 font-medium">
                  {activeDailyCampaign
                    ? `Campaña filtrada: ${activeDailyCampaign.campaignName} (${activeDailyCampaign.accountName}) · Comparación ${activeDailyTrend?.recentLabel || 'reciente'} vs ${activeDailyTrend?.previousLabel || 'anterior'}.`
                    : 'Seguimiento día por día para detectar subas o bajas en la conversión, CPA y ROAS (global o filtrando por campaña).'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={dailyCampaignKey}
                  onChange={e => {
                    setDailyCampaignKey(e.target.value);
                    setSelectedDayIso(null);
                  }}
                  className="h-9 max-w-xs px-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="all">🌐 Todas las campañas (Global)</option>
                  {report.campaigns
                    .filter(c => c.messages > 0 || c.totalOrders > 0)
                    .map(c => (
                      <option key={c.key} value={c.key}>
                        {c.campaignName.slice(0, 48)}
                        {c.conversionRatePct !== null ? ` (${c.conversionRatePct.toFixed(1)}%)` : ''}
                      </option>
                    ))}
                </select>

                <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
                  {(
                    [
                      { id: 'conversion', label: 'Conv. %' },
                      { id: 'orders', label: 'Pedidos' },
                      { id: 'cpa', label: 'CPA $' },
                      { id: 'roas', label: 'ROAS' },
                    ] as const
                  ).map(m => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setDailyMetric(m.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                        dailyMetric === m.id
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Selected/Hovered Day Inspection Bar */}
            {activeDayPoint && (
              <div className="p-3.5 rounded-2xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="px-2.5 py-1 rounded-lg bg-white/10 font-mono font-black text-indigo-200">
                    {activeDayPoint.dateAr}
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span className="text-lg font-black font-mono text-emerald-400">
                      {formatPct(activeDayPoint.conversionRatePct, 1)}
                    </span>
                    <span className="text-[11px] text-slate-300 font-semibold">
                      ({activeDayPoint.metaOrders} ped. / {activeDayPoint.messages} msgs)
                    </span>
                    {prevDayOfActive &&
                      activeDayPoint.conversionRatePct !== null &&
                      prevDayOfActive.conversionRatePct !== null && (() => {
                        const dpp = Number(
                          (activeDayPoint.conversionRatePct - prevDayOfActive.conversionRatePct).toFixed(1)
                        );
                        return (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-black ${
                              dpp > 0
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : dpp < 0
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-white/10 text-slate-300'
                            }`}
                          >
                            {dpp > 0 ? '↑ +' : dpp < 0 ? '↓ ' : '→ '}
                            {dpp} pp vs {formatShortDayAr(prevDayOfActive.isoDate)}
                          </span>
                        );
                      })()}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono">
                  <span>
                    <span className="text-slate-400">Nuevos/Rec: </span>
                    <strong className="text-emerald-300">{activeDayPoint.newOrders}N</strong>
                    {' / '}
                    <strong className="text-violet-300">{activeDayPoint.repeatAdOrders}R</strong>
                  </span>
                  {dailyCampaignKey === 'all' && (
                    <span>
                      <span className="text-slate-400">Cli. Directo: </span>
                      <strong className="text-sky-300">{activeDayPoint.repeatDirect}</strong>
                      <span className="text-slate-500"> · </span>
                      <span className="text-slate-400">Org.: </span>
                      <strong className="text-amber-300">{activeDayPoint.organicDirect}</strong>
                    </span>
                  )}
                  <span>
                    <span className="text-slate-400">Inv: </span>
                    <strong>{formatPrice(activeDayPoint.investmentArs)}</strong>
                  </span>
                  <span>
                    <span className="text-slate-400">CPA: </span>
                    <strong>{activeDayPoint.cpaArs !== null ? formatPrice(activeDayPoint.cpaArs) : '—'}</strong>
                  </span>
                  <span>
                    <span className="text-slate-400">ROAS: </span>
                    <strong className="text-emerald-300">
                      {activeDayPoint.roas !== null ? `${activeDayPoint.roas.toFixed(1)}x` : '—'}
                    </strong>
                  </span>
                </div>
              </div>
            )}

            {/* Vertical Interactive Bar Chart */}
            {dailySeries.length > 0 ? (() => {
              const rawMax = Math.max(
                ...dailySeries.map(d => {
                  if (dailyMetric === 'conversion') return d.conversionRatePct || 0;
                  if (dailyMetric === 'orders') return dailyCampaignKey === 'all' ? d.totalOrders : d.metaOrders;
                  if (dailyMetric === 'cpa') return d.cpaArs || 0;
                  return d.roas || 0;
                }),
                1
              );
              const refLineVal =
                dailyMetric === 'conversion'
                  ? activeDailyAvgConv
                  : dailyMetric === 'roas'
                  ? activeDailyAvgRoas
                  : dailyMetric === 'cpa'
                  ? activeDailyAvgCpa
                  : null;
              const chartMax = Math.max(rawMax, refLineVal || 0) * 1.15;
              const refLineBottomPct =
                refLineVal !== null && refLineVal > 0 && chartMax > 0
                  ? Math.min(95, (refLineVal / chartMax) * 100)
                  : null;

              return (
                <div className="space-y-2">
                  <div className="relative h-56 pt-6 pb-1 px-2 bg-slate-50/70 rounded-2xl border border-slate-100 overflow-x-auto">
                    <div
                      className="relative h-full flex items-end gap-1.5"
                      style={{ minWidth: `${Math.max(dailySeries.length * 44, 520)}px` }}
                    >
                      {/* Period Average Reference Line */}
                      {refLineBottomPct !== null && (
                        <div
                          className="pointer-events-none absolute left-0 right-0 border-t-2 border-dashed border-indigo-400/70 z-10"
                          style={{ bottom: `${refLineBottomPct}%` }}
                        >
                          <span className="absolute right-1 -top-5 px-1.5 py-0.5 rounded bg-indigo-600 text-white text-[9.5px] font-mono font-black shadow-xs">
                            Prom:{' '}
                            {dailyMetric === 'conversion'
                              ? formatPct(refLineVal, 1)
                              : dailyMetric === 'roas'
                              ? `${refLineVal?.toFixed(1)}x`
                              : formatCompactMoney(refLineVal || 0)}
                          </span>
                        </div>
                      )}

                      {dailySeries.map(d => {
                        const isSelected = activeDayPoint?.isoDate === d.isoDate;
                        const val =
                          dailyMetric === 'conversion'
                            ? d.conversionRatePct || 0
                            : dailyMetric === 'orders'
                            ? dailyCampaignKey === 'all'
                              ? d.totalOrders
                              : d.metaOrders
                            : dailyMetric === 'cpa'
                            ? d.cpaArs || 0
                            : d.roas || 0;
                        const heightPct = val > 0 ? Math.max(4, (val / chartMax) * 100) : 0;

                        const topLabel =
                          dailyMetric === 'conversion'
                            ? d.conversionRatePct !== null
                              ? `${d.conversionRatePct.toFixed(1)}%`
                              : ''
                            : dailyMetric === 'orders'
                            ? val > 0
                              ? String(val)
                              : ''
                            : dailyMetric === 'cpa'
                            ? d.cpaArs
                              ? formatCompactMoney(d.cpaArs)
                              : ''
                            : d.roas
                            ? `${d.roas.toFixed(1)}x`
                            : '';

                        const barColor =
                          dailyMetric === 'conversion'
                            ? activeDailyAvgConv !== null && (d.conversionRatePct || 0) >= activeDailyAvgConv
                              ? 'bg-emerald-500'
                              : (d.conversionRatePct || 0) > 0
                              ? 'bg-amber-400'
                              : 'bg-slate-200'
                            : dailyMetric === 'cpa'
                            ? activeDailyAvgCpa !== null && d.cpaArs !== null && d.cpaArs <= activeDailyAvgCpa
                              ? 'bg-emerald-500'
                              : 'bg-rose-400'
                            : dailyMetric === 'roas'
                            ? (d.roas || 0) >= 6
                              ? 'bg-emerald-500'
                              : (d.roas || 0) >= 3
                              ? 'bg-indigo-500'
                              : 'bg-amber-400'
                            : 'bg-indigo-500';

                        return (
                          <button
                            key={d.isoDate}
                            type="button"
                            onMouseEnter={() => setSelectedDayIso(d.isoDate)}
                            onClick={() => setSelectedDayIso(d.isoDate)}
                            className={`flex-1 h-full flex flex-col justify-end items-center group cursor-pointer rounded-xl px-0.5 transition-colors ${
                              isSelected ? 'bg-indigo-100/60' : 'hover:bg-slate-100/80'
                            }`}
                          >
                            <span
                              className={`text-[9.5px] font-mono font-black mb-1 leading-none ${
                                isSelected ? 'text-indigo-700' : 'text-slate-500'
                              }`}
                            >
                              {topLabel}
                            </span>
                            {dailyMetric === 'orders' && val > 0 ? (
                              <div
                                className="w-full max-w-[32px] rounded-t-lg overflow-hidden flex flex-col-reverse shadow-xs"
                                style={{ height: `${heightPct}%` }}
                              >
                                {d.newOrders > 0 && (
                                  <div
                                    className="w-full bg-emerald-500"
                                    style={{ height: `${(d.newOrders / val) * 100}%` }}
                                  />
                                )}
                                {d.repeatAdOrders > 0 && (
                                  <div
                                    className="w-full bg-violet-500"
                                    style={{ height: `${(d.repeatAdOrders / val) * 100}%` }}
                                  />
                                )}
                                {dailyCampaignKey === 'all' && d.repeatDirect > 0 && (
                                  <div
                                    className="w-full bg-sky-500"
                                    style={{ height: `${(d.repeatDirect / val) * 100}%` }}
                                  />
                                )}
                                {dailyCampaignKey === 'all' && d.organicDirect > 0 && (
                                  <div
                                    className="w-full bg-amber-400"
                                    style={{ height: `${(d.organicDirect / val) * 100}%` }}
                                  />
                                )}
                                {dailyCampaignKey === 'all' && d.untraceable > 0 && (
                                  <div
                                    className="w-full bg-slate-300"
                                    style={{ height: `${(d.untraceable / val) * 100}%` }}
                                  />
                                )}
                              </div>
                            ) : (
                              <div
                                className={`w-full max-w-[32px] rounded-t-lg transition-all ${barColor} ${
                                  isSelected ? 'ring-2 ring-indigo-600 ring-offset-1' : ''
                                }`}
                                style={{ height: `${heightPct}%` }}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* X-Axis Dates (DD/MM) */}
                  <div className="overflow-x-auto px-2">
                    <div
                      className="flex items-center gap-1.5"
                      style={{ minWidth: `${Math.max(dailySeries.length * 44, 520)}px` }}
                    >
                      {dailySeries.map(d => (
                        <button
                          key={`lbl-${d.isoDate}`}
                          type="button"
                          onClick={() => setSelectedDayIso(d.isoDate)}
                          className={`flex-1 text-center text-[10px] font-mono font-bold cursor-pointer ${
                            activeDayPoint?.isoDate === d.isoDate ? 'text-indigo-700 font-black' : 'text-slate-400'
                          }`}
                        >
                          {formatShortDayAr(d.isoDate)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Legend when viewing stacked orders */}
                  {dailyMetric === 'orders' && (
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[10.5px] font-bold text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Meta Nuevo
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-sm bg-violet-500" /> Meta Recompra
                      </span>
                      {dailyCampaignKey === 'all' && (
                        <>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-sm bg-sky-500" /> Cliente Directo
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-sm bg-amber-400" /> Orgánico / Otros
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-2.5 h-2.5 rounded-sm bg-slate-300" /> Sin trazabilidad
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })() : (
              <p className="text-xs text-slate-400 text-center py-6">Sin datos diarios para el rango seleccionado.</p>
            )}

            {/* Toggleable Day-by-Day Table */}
            <div className="pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowDailyTable(prev => !prev)}
                className="text-xs font-black text-indigo-600 hover:text-indigo-800 flex items-center gap-1.5 cursor-pointer"
              >
                {showDailyTable ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                {showDailyTable ? 'Ocultar tabla día por día' : `Ver tabla día por día (${dailySeries.length} días)`}
              </button>

              {showDailyTable && dailySeries.length > 0 && (
                <div className="mt-3 overflow-x-auto max-h-80 overflow-y-auto rounded-2xl border border-slate-200/80">
                  <table className="w-full min-w-[820px] text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[9px] font-black uppercase tracking-wider text-slate-400">
                      <tr>
                        <th className="py-2.5 px-3">Fecha</th>
                        <th className="py-2.5 px-3 text-right">Msgs Meta</th>
                        <th className="py-2.5 px-3 text-right">Pedidos Meta (N / R)</th>
                        <th className="py-2.5 px-3 text-right">Conversión %</th>
                        {dailyCampaignKey === 'all' && (
                          <>
                            <th className="py-2.5 px-3 text-right">Cli. Directo</th>
                            <th className="py-2.5 px-3 text-right">Orgánico</th>
                          </>
                        )}
                        <th className="py-2.5 px-3 text-right">Inversión</th>
                        <th className="py-2.5 px-3 text-right">CPA Real</th>
                        <th className="py-2.5 px-3 text-right">Facturación Atrib.</th>
                        <th className="py-2.5 px-3 text-right">ROAS</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                      {[...dailySeries].reverse().map((d, revIdx, arr) => {
                        const prevChrono = arr[revIdx + 1];
                        const delta =
                          d.conversionRatePct !== null && prevChrono?.conversionRatePct !== null && prevChrono?.conversionRatePct !== undefined
                            ? Number((d.conversionRatePct - prevChrono.conversionRatePct).toFixed(1))
                            : null;
                        const isSelected = activeDayPoint?.isoDate === d.isoDate;

                        return (
                          <tr
                            key={`row-${d.isoDate}`}
                            onClick={() => setSelectedDayIso(d.isoDate)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-indigo-50/60' : 'hover:bg-slate-50/70'
                            }`}
                          >
                            <td className="py-2 px-3 font-mono font-black text-slate-900 whitespace-nowrap">
                              {d.dateAr}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-indigo-600">
                              {d.messages.toLocaleString('es-AR')}
                            </td>
                            <td className="py-2 px-3 text-right font-mono">
                              <span className="text-slate-900 font-black">{d.metaOrders}</span>
                              {d.metaOrders > 0 && (
                                <span className="ml-1.5 text-[10px] text-slate-400">
                                  ({d.newOrders}N / {d.repeatAdOrders}R)
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right font-mono whitespace-nowrap">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-black border ${
                                  d.conversionRatePct === null
                                    ? 'bg-slate-50 text-slate-400 border-slate-200'
                                    : activeDailyAvgConv !== null && d.conversionRatePct >= activeDailyAvgConv
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                                }`}
                              >
                                {formatPct(d.conversionRatePct, 1)}
                              </span>
                              {delta !== null && delta !== 0 && (
                                <span
                                  className={`ml-1.5 text-[10px] font-black ${
                                    delta > 0 ? 'text-emerald-600' : 'text-rose-600'
                                  }`}
                                >
                                  {delta > 0 ? `↑+${delta}` : `↓${delta}`}
                                </span>
                              )}
                            </td>
                            {dailyCampaignKey === 'all' && (
                              <>
                                <td className="py-2 px-3 text-right font-mono text-sky-700">{d.repeatDirect}</td>
                                <td className="py-2 px-3 text-right font-mono text-amber-700">{d.organicDirect}</td>
                              </>
                            )}
                            <td className="py-2 px-3 text-right font-mono text-slate-800">
                              {formatPrice(d.investmentArs)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-slate-700">
                              {d.cpaArs !== null ? formatPrice(d.cpaArs) : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-emerald-700">
                              {formatPrice(d.revenueArs)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-slate-900">
                              {d.roas !== null ? `${d.roas.toFixed(1)}x` : '—'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Campaign Conversion Table */}
          <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
            <div className="p-5 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-indigo-600" />
                  Conversión por Campaña ({filteredCampaigns.length})
                </h3>
                <p className="text-[11px] text-slate-500 font-medium">
                  Hacé clic en una campaña para desplegar el rendimiento de cada anuncio individual (`ad_id`).
                </p>
              </div>
              <div className="relative w-full md:w-72">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Buscar campaña, anuncio o línea..."
                  value={campaignSearch}
                  onChange={e => setCampaignSearch(e.target.value)}
                  className="w-full h-9 pl-9 pr-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[1040px] text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-400 font-black uppercase tracking-wider text-[9px] select-none">
                    <th className="p-4">Campaña / Cuenta</th>
                    <th
                      className="p-4 text-right cursor-pointer hover:bg-slate-100"
                      onClick={() => handleSort('messages')}
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>Mensajes</span>
                        {sortIcon('messages')}
                      </div>
                    </th>
                    <th
                      className="p-4 text-right cursor-pointer hover:bg-slate-100"
                      onClick={() => handleSort('totalOrders')}
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>Pedidos (Nuevo / Rec.)</span>
                        {sortIcon('totalOrders')}
                      </div>
                    </th>
                    <th
                      className="p-4 text-right cursor-pointer hover:bg-emerald-50/50"
                      onClick={() => handleSort('conversionRatePct')}
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>Conversión %</span>
                        {sortIcon('conversionRatePct')}
                      </div>
                    </th>
                    <th
                      className="p-4 text-right cursor-pointer hover:bg-slate-100"
                      onClick={() => handleSort('totalInvestmentArs')}
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>Inversión + Fee</span>
                        {sortIcon('totalInvestmentArs')}
                      </div>
                    </th>
                    <th
                      className="p-4 text-right cursor-pointer hover:bg-slate-100"
                      onClick={() => handleSort('cpaArs')}
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>CPA Real</span>
                        {sortIcon('cpaArs')}
                      </div>
                    </th>
                    <th
                      className="p-4 text-right cursor-pointer hover:bg-slate-100"
                      onClick={() => handleSort('revenueArs')}
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>Facturación Atrib.</span>
                        {sortIcon('revenueArs')}
                      </div>
                    </th>
                    <th
                      className="p-4 text-right cursor-pointer hover:bg-slate-100"
                      onClick={() => handleSort('roas')}
                    >
                      <div className="inline-flex items-center gap-1 justify-end">
                        <span>ROAS Real</span>
                        {sortIcon('roas')}
                      </div>
                    </th>
                    <th className="p-4 text-center">Tendencia</th>
                    <th className="p-4 text-center">Maduración</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                  {filteredCampaigns.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="p-10 text-center text-slate-400">
                        No hay campañas con actividad o pedidos atribuidos para los filtros elegidos.
                      </td>
                    </tr>
                  ) : (
                    filteredCampaigns.map(c => {
                      const expanded = expandedCampaigns.has(c.key);
                      const hasAds = c.ads.length > 0;
                      const convBadge =
                        c.conversionRatePct === null
                          ? 'bg-slate-100 text-slate-500 border-slate-200'
                          : c.conversionRatePct >= 10
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : c.conversionRatePct >= 5
                          ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                          : c.conversionRatePct > 0
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200';

                      return (
                        <React.Fragment key={c.key}>
                          <tr
                            className={`hover:bg-slate-50/70 transition-colors ${
                              c.isUnmapped ? 'bg-amber-50/40' : ''
                            }`}
                          >
                            <td className="p-4">
                              <div className="flex items-start gap-2">
                                {hasAds ? (
                                  <button
                                    type="button"
                                    onClick={() => toggleCampaignExpand(c.key)}
                                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-indigo-600 cursor-pointer shrink-0 mt-0.5"
                                    title={expanded ? 'Ocultar anuncios' : `Ver ${c.ads.length} anuncios`}
                                  >
                                    {expanded ? (
                                      <ChevronDown className="w-4 h-4 text-indigo-600" />
                                    ) : (
                                      <ChevronRight className="w-4 h-4" />
                                    )}
                                  </button>
                                ) : (
                                  <span className="w-6 shrink-0" />
                                )}
                                <div className="min-w-0 max-w-md space-y-1">
                                  <div className="font-bold text-slate-900 truncate" title={c.campaignName}>
                                    {c.campaignName}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                    <span className="px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 font-black">
                                      {c.accountName}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 font-bold">
                                      {c.category}
                                    </span>
                                    {c.phoneLine && (
                                      <span className="text-slate-400 font-mono">WA {c.phoneLine}</span>
                                    )}
                                    {hasAds && (
                                      <button
                                        type="button"
                                        onClick={() => toggleCampaignExpand(c.key)}
                                        className="text-indigo-600 hover:underline font-bold cursor-pointer"
                                      >
                                        {c.ads.length} {c.ads.length === 1 ? 'anuncio' : 'anuncios'} con ventas
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="p-4 text-right font-mono text-indigo-600 text-sm font-black">
                              {c.messages.toLocaleString('es-AR')}
                            </td>
                            <td className="p-4 text-right">
                              <div className="text-sm font-black text-slate-900 font-mono">{c.totalOrders}</div>
                              {c.totalOrders > 0 && (
                                <div className="flex items-center justify-end gap-1 mt-0.5 text-[10px] font-bold">
                                  <span className="text-emerald-700">{c.newOrders} N</span>
                                  <span className="text-slate-300">·</span>
                                  <span className="text-violet-700">{c.repeatAdOrders} R</span>
                                </div>
                              )}
                            </td>
                            <td className="p-4 text-right">
                              <span
                                className={`inline-flex items-center px-2.5 py-1 rounded-xl text-xs font-mono font-black border ${convBadge}`}
                              >
                                {formatPct(c.conversionRatePct, 1)}
                              </span>
                              {c.newConversionRatePct !== null && c.repeatAdOrders > 0 && (
                                <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                  Nuevos: {formatPct(c.newConversionRatePct, 1)}
                                </div>
                              )}
                            </td>
                            <td className="p-4 text-right font-mono">
                              <div className="text-slate-900 font-bold">{formatPrice(c.totalInvestmentArs)}</div>
                              {c.cprArs > 0 && (
                                <div className="text-[10px] text-slate-400">CPR {formatPrice(c.cprArs)}</div>
                              )}
                            </td>
                            <td className="p-4 text-right font-mono text-slate-900">
                              {c.cpaArs !== null ? formatPrice(c.cpaArs) : <span className="text-slate-300">—</span>}
                            </td>
                            <td className="p-4 text-right font-mono text-emerald-700 font-black">
                              {c.revenueArs > 0 ? formatPrice(c.revenueArs) : <span className="text-slate-300">$0</span>}
                            </td>
                            <td className="p-4 text-right font-mono">
                              {c.roas !== null ? (
                                <span
                                  className={`inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-black border ${
                                    c.roas >= 8
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : c.roas >= 4
                                      ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                      : 'bg-amber-50 text-amber-700 border-amber-200'
                                  }`}
                                >
                                  {c.roas.toFixed(1)}x
                                </span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                            <td className="p-4 text-center whitespace-nowrap">
                              <TrendBadge
                                trend={c.trend}
                                compact
                                onClick={() => inspectCampaignDaily(c.key)}
                              />
                            </td>
                            <td className="p-4 text-center font-mono text-slate-500">
                              {c.avgDaysToPurchase !== null ? `${c.avgDaysToPurchase}d` : '—'}
                            </td>
                          </tr>

                          {/* Expanded Per-Ad Attribution Rows */}
                          {expanded && hasAds && (
                            <tr className="bg-slate-50/70">
                              <td colSpan={10} className="p-3 pl-10">
                                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                                  <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                                    <span className="text-[10.5px] font-black uppercase tracking-wider text-slate-700">
                                      Desglose por Anuncio ({c.ads.length})
                                    </span>
                                    <span className="text-[10px] text-slate-400 font-semibold">
                                      Atribución Last-Touch por ad_id de ZTicket
                                    </span>
                                  </div>
                                  <table className="w-full text-left border-collapse text-xs">
                                    <thead>
                                      <tr className="text-[9px] uppercase tracking-wider text-slate-400 border-b border-slate-100 bg-slate-50/40">
                                        <th className="py-2 px-3">Anuncio / Adset / Título</th>
                                        <th className="py-2 px-3 text-right">Pedidos</th>
                                        <th className="py-2 px-3 text-right">Nuevos</th>
                                        <th className="py-2 px-3 text-right">Recompra Ad</th>
                                        <th className="py-2 px-3 text-right">Facturación</th>
                                        <th className="py-2 px-3 text-center">Maduración</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {c.ads.map(ad => (
                                        <tr key={ad.adId} className="hover:bg-slate-50/60">
                                          <td className="py-2.5 px-3">
                                            <div className="font-bold text-slate-900">{ad.adName}</div>
                                            <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-1.5">
                                              <span className="font-mono">ID: {ad.adId}</span>
                                              {ad.adsetName && (
                                                <>
                                                  <span>•</span>
                                                  <span>{ad.adsetName}</span>
                                                </>
                                              )}
                                              {ad.adTitle && ad.adTitle !== ad.adName && (
                                                <>
                                                  <span>•</span>
                                                  <span className="text-slate-600 truncate max-w-xs">{ad.adTitle}</span>
                                                </>
                                              )}
                                            </div>
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900">
                                            {ad.totalOrders}
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-mono text-emerald-700 font-bold">
                                            {ad.newOrders}
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-mono text-violet-700 font-bold">
                                            {ad.repeatAdOrders}
                                          </td>
                                          <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                                            {formatPrice(ad.revenueArs)}
                                          </td>
                                          <td className="py-2.5 px-3 text-center font-mono text-slate-500">
                                            {ad.avgDaysToPurchase !== null ? `${ad.avgDaysToPurchase}d` : '—'}
                                          </td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Expandable Orders Audit Table */}
          <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-hidden">
            <button
              type="button"
              onClick={() => setShowOrdersAudit(prev => !prev)}
              className="w-full p-5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors cursor-pointer text-left"
            >
              <div>
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  Detalle y Auditoría Pedido por Pedido ({report.orders.length})
                </h3>
                <p className="text-[11px] text-slate-500 font-medium">
                  Verificá la atribución real de ZTicket vs el origen manual cargado en el ERP, clientes recurrentes y links al chat.
                </p>
              </div>
              <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold shrink-0">
                {showOrdersAudit ? 'Ocultar detalle' : 'Ver pedidos'}
                {showOrdersAudit ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
              </span>
            </button>

            {showOrdersAudit && (
              <div className="border-t border-slate-100">
                <div className="p-4 bg-slate-50/60 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: `Todos (${report.orders.length})` },
                        { id: 'meta_ad_new', label: `Meta Nuevo (${summary.metaAdNewOrders})` },
                        { id: 'meta_ad_repeat', label: `Meta Recompra (${summary.metaAdRepeatOrders})` },
                        { id: 'repeat_direct', label: `Cliente Directo (${summary.repeatDirectOrders})` },
                        { id: 'organic_direct', label: `Orgánico (${summary.organicDirectOrders})` },
                        { id: 'untraceable', label: `Sin trazabilidad (${summary.untraceableOrders})` },
                        {
                          id: 'discrepancy',
                          label: `Discrepancia ERP (${summary.manualMetaActuallyRepeatDirect + summary.manualMetaActuallyOrganic})`,
                        },
                      ] as const
                    ).map(tab => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setOrderBucketFilter(tab.id)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                          orderBucketFilter === tab.id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative w-full lg:w-64">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Buscar código, cliente, campaña..."
                      value={orderSearch}
                      onChange={e => setOrderSearch(e.target.value)}
                      className="w-full h-9 pl-9 pr-3 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="w-full min-w-[1000px] text-left border-collapse text-xs">
                    <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[9px] font-black uppercase tracking-wider text-slate-400">
                      <tr>
                        <th className="py-3 px-4">Pedido / Fecha</th>
                        <th className="py-3 px-4">Cliente</th>
                        <th className="py-3 px-4">Clasificación Real</th>
                        <th className="py-3 px-4">Campaña / Anuncio Real</th>
                        <th className="py-3 px-4">Origen Manual ERP</th>
                        <th className="py-3 px-4 text-right">Importe</th>
                        <th className="py-3 px-4 text-center">Chat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                      {filteredAuditOrders.slice(0, 200).map((o: ClassifiedOrder) => {
                        const st = BUCKET_STYLES[o.bucket];
                        const isDiscrepancy =
                          (o.bucket === 'repeat_direct' || o.bucket === 'organic_direct') && o.manualSourceWasMeta;
                        return (
                          <tr key={o.orderId} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 whitespace-nowrap">
                              <div className="font-mono font-black text-slate-900">{o.legacyCode}</div>
                              <div className="text-[10px] text-slate-400 font-mono">
                                {formatIsoDateAr(o.orderDate)} · {o.status}
                              </div>
                            </td>
                            <td className="py-2.5 px-4">
                              <div className="font-bold text-slate-900 truncate max-w-[180px]" title={o.customerName}>
                                {o.customerName}
                              </div>
                              <div className="text-[10px] text-slate-400 flex items-center gap-1.5">
                                <span>{o.sellerName}</span>
                                {o.priorOrdersCount > 0 && (
                                  <span className="px-1.5 py-0.2 rounded bg-sky-50 text-sky-700 border border-sky-200 font-black">
                                    {o.priorOrdersCount} {o.priorOrdersCount === 1 ? 'previo' : 'previos'}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg text-[10.5px] font-black border ${st.badge}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${st.dot}`} />
                                {st.label}
                              </span>
                              <div className="text-[10px] text-slate-400 mt-0.5">{o.subChannel}</div>
                            </td>
                            <td className="py-2.5 px-4 max-w-xs">
                              {o.adId ? (
                                <div>
                                  <div className="font-bold text-slate-900 truncate" title={o.campaignName || o.adId}>
                                    {o.campaignName || `Anuncio ${o.adId}`}
                                  </div>
                                  <div className="text-[10px] text-slate-500 truncate" title={o.adTitle || o.adName || ''}>
                                    {o.adTitle || o.adName || `ID ${o.adId}`}
                                    {o.daysToPurchase !== null && ` · ${o.daysToPurchase}d`}
                                    {o.touchpointsCount > 1 && ` · ${o.touchpointsCount} anuncios`}
                                  </div>
                                </div>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4">
                              <span
                                className={`text-[11px] font-semibold ${
                                  isDiscrepancy
                                    ? 'px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 font-bold'
                                    : 'text-slate-600'
                                }`}
                              >
                                {o.advertisingSourceName}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-bold text-slate-900 whitespace-nowrap">
                              {formatPrice(o.totalAmount)}
                            </td>
                            <td className="py-2.5 px-4 text-center">
                              {o.whaticketLink ? (
                                <a
                                  href={o.whaticketLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10.5px] font-bold"
                                >
                                  {o.linkProvider === 'zticket' ? 'ZTicket' : 'Chat'}
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                      {filteredAuditOrders.length > 200 && (
                        <tr>
                          <td colSpan={7} className="p-3 text-center text-[11px] text-slate-400 font-semibold">
                            Mostrando los primeros 200 de {filteredAuditOrders.length} pedidos. Filtrá por categoría o buscador para afinar.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
