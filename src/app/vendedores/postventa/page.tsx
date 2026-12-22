'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight,
  Ban,
  Camera,
  CheckCircle2,
  Clock,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  ShieldAlert,
  Truck,
  XCircle,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import NewClaimModal from '@/components/postventa/NewClaimModal';
import ClaimDetailModal, { StageBadge } from '@/components/postventa/ClaimDetailModal';
import ResolveClaimModal from '@/components/postventa/ResolveClaimModal';
import TelegramConfigModal from '@/components/postventa/TelegramConfigModal';
import {
  ClaimsCounts,
  ClaimsPermissions,
  CustomerClaimRecord,
  categoryLabel,
  decisionTypeLabel,
  formatDateCalendar,
  isImageAttachment,
} from '@/components/postventa/types';
import { canAnnulClaim } from '@/lib/postventa/claimAnnulment';

type TabKey = 'en_evaluacion' | 'aceptado' | 'en_logistica' | 'resuelto' | 'rechazado' | 'anulado' | 'garantias' | 'historico';

export default function PostventaPage() {
  const [activeTab, setActiveTab] = useState<TabKey>('en_evaluacion');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const [claims, setClaims] = useState<CustomerClaimRecord[]>([]);
  const [counts, setCounts] = useState<ClaimsCounts>({
    en_evaluacion_erp: 0,
    aceptado_erp: 0,
    en_logistica_erp: 0,
    resuelto_erp: 0,
    rechazado_erp: 0,
    anulado_erp: 0,
    erp_total: 0,
    historico_total: 0,
  });
  const [permissions, setPermissions] = useState<ClaimsPermissions>({
    canEvaluate: false,
    isAdmin: false,
    userId: '',
    userName: '',
    roles: [],
  });
  const [telegramState, setTelegramState] = useState<{ configured: boolean; title: string }>({
    configured: false,
    title: '',
  });

  // Catálogos auxiliares para Etapa 3 y Garantías
  const [allProducts, setAllProducts] = useState<Array<{ id: string; name: string; sku?: string; price: number; stock_physical?: number; stock_current?: number }>>([]);
  const [paymentMethods, setPaymentMethods] = useState<Array<{ id: string; name: string }>>([]);
  const [warrantyClaims, setWarrantyClaims] = useState<Array<{
    id: string;
    serial_number?: string | null;
    issue_description?: string | null;
    supplier_claim_status?: string | null;
    customer_resolution?: string | null;
    notes?: string | null;
    products?: { name?: string; sku?: string } | null;
    suppliers?: { name?: string } | null;
  }>>([]);
  const [updatingWarrantyId, setUpdatingWarrantyId] = useState<string | null>(null);

  // Modales
  const [showNewModal, setShowNewModal] = useState(false);
  const [showTelegramModal, setShowTelegramModal] = useState(false);
  const [selectedClaim, setSelectedClaim] = useState<CustomerClaimRecord | null>(null);
  const [selectedClaimAnnulMode, setSelectedClaimAnnulMode] = useState(false);
  const [resolvingClaim, setResolvingClaim] = useState<CustomerClaimRecord | null>(null);

  // Leer ?tab=... y ?claim=RECxxxx (deep-link desde Telegram) al montar
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const param = params.get('tab');
    if (
      param === 'en_evaluacion' ||
      param === 'aceptado' ||
      param === 'en_logistica' ||
      param === 'resuelto' ||
      param === 'rechazado' ||
      param === 'anulado' ||
      param === 'garantias' ||
      param === 'historico'
    ) {
      setActiveTab(param);
    }

    const claimParam = (params.get('claim') || params.get('claimId') || '').trim();
    if (!claimParam) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await apiFetch(
          `/api/admin/claims?source=all&stage=all&limit=50&search=${encodeURIComponent(claimParam)}`
        );
        if (cancelled) return;
        const rows = (res.claims as CustomerClaimRecord[]) || [];
        const target = claimParam.toUpperCase();
        const match =
          rows.find(c => String(c.claim_code || '').toUpperCase() === target || c.id === claimParam) || rows[0];
        if (!match) return;
        const targetTab: TabKey =
          match.source === 'sheet_backfill'
            ? 'historico'
            : ((match.effective_stage || match.workflow_stage) as TabKey);
        if (
          targetTab === 'en_evaluacion' ||
          targetTab === 'aceptado' ||
          targetTab === 'en_logistica' ||
          targetTab === 'resuelto' ||
          targetTab === 'rechazado' ||
          targetTab === 'anulado' ||
          targetTab === 'historico'
        ) {
          setActiveTab(targetTab);
        }
        setSelectedClaimAnnulMode(false);
        setSelectedClaim(match);
      } catch {
        // ignore deep-link error
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apiFetch]);

  const apiFetch = useCallback(async (path: string, init?: RequestInit) => {
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData.session?.access_token;
    const res = await fetch(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers || {}),
      },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error || `Error ${res.status}`);
    }
    return json;
  }, []);

  const loadClaims = useCallback(
    async (tab: TabKey, search: string, silent = false) => {
      if (tab === 'garantias') return;
      if (!silent) setRefreshing(true);
      setError('');
      try {
        const params = new URLSearchParams();
        if (tab === 'historico') {
          params.set('source', 'sheet_backfill');
          params.set('stage', 'all');
          params.set('limit', '200');
        } else {
          params.set('source', 'erp');
          params.set('stage', tab);
          params.set('limit', '200');
        }
        if (search.trim()) params.set('search', search.trim());

        const data = await apiFetch(`/api/admin/claims?${params.toString()}`);
        setClaims((data.claims as CustomerClaimRecord[]) || []);
        if (data.counts) setCounts(data.counts as ClaimsCounts);
        if (data.permissions) setPermissions(data.permissions as ClaimsPermissions);
        if (data.telegram) setTelegramState(data.telegram as { configured: boolean; title: string });
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'No se pudieron cargar los reclamos.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [apiFetch]
  );

  const loadAuxData = useCallback(async () => {
    try {
      const [prodsRes, pmsRes, warrantiesRes] = await Promise.all([
        supabase
          .from('products')
          .select('id, name, sku, price, stock_physical, stock_current')
          .eq('is_active', true)
          .order('name', { ascending: true }),
        supabase.from('payment_methods').select('id, name').eq('is_active', true).order('name'),
        supabase
          .from('warranty_claims')
          .select('*, products(name, sku), suppliers(name)')
          .order('created_at', { ascending: false }),
      ]);
      if (prodsRes.data) setAllProducts(prodsRes.data);
      if (pmsRes.data) setPaymentMethods(pmsRes.data);
      if (warrantiesRes.data) setWarrantyClaims(warrantiesRes.data);
    } catch {
      // ignore aux errors
    }
  }, []);

  useEffect(() => {
    loadAuxData();
  }, [loadAuxData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadClaims(activeTab, searchQuery, false);
    }, searchQuery ? 250 : 0);
    return () => clearTimeout(timer);
  }, [activeTab, searchQuery, loadClaims]);

  function showToastMessage(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(''), 4500);
  }

  async function handleUpdateWarranty(claimId: string, supplierStatus: string, customerRes: string, notes: string) {
    setUpdatingWarrantyId(claimId);
    try {
      const { error: updErr } = await supabase
        .from('warranty_claims')
        .update({
          supplier_claim_status: supplierStatus,
          customer_resolution: customerRes,
          notes,
          updated_at: new Date().toISOString(),
        })
        .eq('id', claimId);
      if (updErr) throw updErr;
      showToastMessage('Garantía actualizada.');
      await loadAuxData();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la garantía.');
    } finally {
      setUpdatingWarrantyId(null);
    }
  }

  const tabs: Array<{ key: TabKey; label: string; count?: number; tone: string }> = [
    { key: 'en_evaluacion', label: '1. En evaluación', count: counts.en_evaluacion_erp, tone: 'amber' },
    { key: 'aceptado', label: '2. Aceptados · Por cargar', count: counts.aceptado_erp, tone: 'blue' },
    { key: 'en_logistica', label: '3. En logística', count: counts.en_logistica_erp, tone: 'indigo' },
    { key: 'resuelto', label: '4. Resueltos', count: counts.resuelto_erp, tone: 'emerald' },
    { key: 'rechazado', label: 'Rechazados', count: counts.rechazado_erp, tone: 'red' },
    { key: 'anulado', label: 'Anulados', count: counts.anulado_erp, tone: 'slate' },
    { key: 'garantias', label: 'Garantías fábrica', count: warrantyClaims.length, tone: 'slate' },
    { key: 'historico', label: 'Histórico planilla', count: counts.historico_total, tone: 'slate' },
  ];

  return (
    <div className="mx-auto max-w-7xl space-y-6 pb-12">
      {/* Header limpio */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                <RefreshCw className="h-3 w-3" /> Postventa y Reclamos
              </span>
              {permissions.canEvaluate && (
                <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                  Permiso evaluador habilitado
                </span>
              )}
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Centro de Reclamos y Postventa</h1>
            <p className="text-sm text-slate-500">
              Flujo unificado desde la apertura con fotos hasta la entrega del cambio, con respaldo en planilla y aviso a Telegram.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {permissions.isAdmin && (
              <button
                type="button"
                onClick={() => setShowTelegramModal(true)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition ${
                  telegramState.configured
                    ? 'border-sky-200 bg-sky-50 text-sky-800 hover:bg-sky-100'
                    : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                }`}
              >
                <Send className="h-3.5 w-3.5" />
                {telegramState.configured ? `Telegram: ${telegramState.title}` : 'Vincular grupo Telegram'}
                <Settings className="h-3.5 w-3.5 opacity-60" />
              </button>
            )}
            <button
              type="button"
              onClick={() => loadClaims(activeTab, searchQuery, false)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Actualizar
            </button>
            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" />
              Nuevo reclamo
            </button>
          </div>
        </div>

        {/* Guía visual del flujo en 4 etapas */}
        <div className="mt-5 grid grid-cols-1 gap-3 border-t border-slate-100 pt-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-start gap-3 rounded-xl border border-amber-200/80 bg-amber-50/50 p-3.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-500 text-xs font-bold text-white">
              1
            </span>
            <div>
              <div className="text-xs font-bold text-slate-900">Abrir reclamo (con fotos)</div>
              <p className="text-[11px] text-slate-600">
                Se carga pedido, descripción y fotos. Asigna <strong>RECxxxx</strong>, respalda en Sheets y avisa en Telegram.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-blue-200/80 bg-blue-50/50 p-3.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-blue-600 text-xs font-bold text-white">
              2
            </span>
            <div>
              <div className="text-xs font-bold text-slate-900">Evaluación (Aceptar / Rechazar)</div>
              <p className="text-[11px] text-slate-600">
                Administración, Logística o Admin deciden si procede. Si se rechaza, se cierra en <strong>Rechazados</strong>.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-3.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
              3
            </span>
            <div>
              <div className="text-xs font-bold text-slate-900">En logística (CAMB)</div>
              <p className="text-[11px] text-slate-600">
                Al cargar el cambio se genera el <strong>CAMB</strong> y queda aquí hasta que Logística confirme la entrega.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3.5">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">
              4
            </span>
            <div>
              <div className="text-xs font-bold text-slate-900">Resuelto / Entregado</div>
              <p className="text-[11px] text-slate-600">
                Pasa automáticamente aquí cuando se entrega el <strong>CAMB</strong> (o directo si es bonificación sin logística).
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Toast & Error */}
      {toast && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 shadow-sm">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {toast}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
          {error}
        </div>
      )}

      {/* Pestañas + Buscador */}
      <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {tabs.map(t => {
              const active = activeTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setActiveTab(t.key)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                    active
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'bg-slate-100/80 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                  }`}
                >
                  <span>{t.label}</span>
                  {typeof t.count === 'number' && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                        active
                          ? 'bg-white/20 text-white'
                          : t.tone === 'amber' && t.count > 0
                            ? 'bg-amber-200 text-amber-900'
                            : t.tone === 'blue' && t.count > 0
                              ? 'bg-blue-200 text-blue-900'
                              : t.tone === 'indigo' && t.count > 0
                                ? 'bg-indigo-200 text-indigo-900'
                                : 'bg-slate-200 text-slate-700'
                      }`}
                    >
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {activeTab !== 'garantias' && (
            <div className="relative w-full lg:w-72">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                placeholder="Buscar por REC, pedido, cliente..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs font-medium focus:border-blue-500 focus:bg-white focus:outline-none"
              />
            </div>
          )}
        </div>

        {/* Contenido de pestañas de reclamos */}
        {activeTab !== 'garantias' ? (
          <div className="p-4">
            {loading ? (
              <div className="flex items-center justify-center py-14 text-slate-500 text-sm">
                <Loader2 className="h-5 w-5 animate-spin mr-2" /> Cargando reclamos...
              </div>
            ) : claims.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 py-14 px-6 text-center space-y-2">
                {activeTab === 'en_evaluacion' ? (
                  <>
                    <Clock className="mx-auto h-9 w-9 text-amber-400" />
                    <h3 className="text-sm font-bold text-slate-800">No hay reclamos pendientes de evaluación</h3>
                    <p className="text-xs text-slate-500">
                      Cuando alguien cargue un nuevo reclamo con el botón <strong>+ Nuevo reclamo</strong>, aparecerá aquí para evaluar.
                    </p>
                  </>
                ) : activeTab === 'aceptado' ? (
                  <>
                    <CheckCircle2 className="mx-auto h-9 w-9 text-blue-400" />
                    <h3 className="text-sm font-bold text-slate-800">No hay reclamos aceptados pendientes de carga</h3>
                    <p className="text-xs text-slate-500">
                      Los reclamos aprobados en la Etapa 2 aparecerán aquí listos para cargar el cambio o devolución.
                    </p>
                  </>
                ) : activeTab === 'en_logistica' ? (
                  <>
                    <Truck className="mx-auto h-9 w-9 text-indigo-400" />
                    <h3 className="text-sm font-bold text-slate-800">No hay cambios pendientes de entrega</h3>
                    <p className="text-xs text-slate-500">
                      Los reclamos con pedido <strong>CAMB</strong> generado aparecerán aquí hasta que Logística confirme la entrega.
                    </p>
                  </>
                ) : activeTab === 'resuelto' ? (
                  <>
                    <CheckCircle2 className="mx-auto h-9 w-9 text-emerald-400" />
                    <h3 className="text-sm font-bold text-slate-800">Sin reclamos resueltos todavía</h3>
                    <p className="text-xs text-slate-500">
                      Aquí figuran los reclamos cuyo cambio ya fue entregado al cliente o las bonificaciones/devoluciones cerradas sin logística.
                    </p>
                  </>
                ) : activeTab === 'rechazado' ? (
                  <>
                    <XCircle className="mx-auto h-9 w-9 text-slate-300" />
                    <h3 className="text-sm font-bold text-slate-800">Sin reclamos rechazados</h3>
                  </>
                ) : activeTab === 'anulado' ? (
                  <>
                    <Ban className="mx-auto h-9 w-9 text-slate-300" />
                    <h3 className="text-sm font-bold text-slate-800">Sin reclamos anulados</h3>
                    <p className="text-xs text-slate-500">
                      Los reclamos anulados por quien los cargó (o por un administrador) aparecen aquí con su motivo registrado.
                    </p>
                  </>
                ) : (
                  <>
                    <History className="mx-auto h-9 w-9 text-slate-300" />
                    <h3 className="text-sm font-bold text-slate-800">No se encontraron reclamos con esa búsqueda</h3>
                  </>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {claims.map(claim => {
                  const photos = (Array.isArray(claim.attachments) ? claim.attachments : []).filter(isImageAttachment);
                  return (
                    <div
                      key={claim.id}
                      className="flex flex-col gap-3 bg-white p-4 transition hover:bg-slate-50/70 lg:flex-row lg:items-center lg:justify-between"
                    >
                      {/* Info principal */}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900">{claim.claim_code}</span>
                          <StageBadge
                            stage={claim.effective_stage || claim.workflow_stage}
                            statusText={claim.status}
                            hasExchangeOrder={Boolean(claim.exchange_order_id || claim.exchange_order_code)}
                          />
                          {claim.order_code && (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                              Pedido {claim.order_code}
                            </span>
                          )}
                          {claim.exchange_order_code && (
                            <span className="rounded-md bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700 border border-indigo-200">
                              {claim.exchange_order_code}
                              {claim.exchange_order_status ? ` · ${claim.exchange_order_status}` : ''}
                              {claim.exchange_delivered_date ? ` (${formatDateCalendar(claim.exchange_delivered_date)})` : ''}
                            </span>
                          )}
                          <span className="text-[11px] text-slate-400">
                            {formatDateCalendar(claim.claim_date || claim.created_at)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-sm font-bold text-slate-900">
                            {claim.customer_name || 'Sin nombre'}
                          </span>
                          {claim.locality && <span className="text-xs text-slate-500">· {claim.locality}</span>}
                          {claim.claim_category && (
                            <span className="text-xs font-medium text-slate-600">
                              · {categoryLabel(claim.claim_category)}
                            </span>
                          )}
                        </div>

                        <p className="line-clamp-2 text-xs text-slate-600">{claim.detail || 'Sin detalle'}</p>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                          {claim.product_type && (
                            <span>
                              <strong>Producto:</strong> {claim.product_type}
                            </span>
                          )}
                          {claim.seller_name && (
                            <span>
                              <strong>Cargó:</strong> {claim.seller_name}
                            </span>
                          )}
                          {claim.decided_by_name && (
                            <span>
                              <strong>Evaluó:</strong> {claim.decided_by_name}
                              {claim.decision_type ? ` (${decisionTypeLabel(claim.decision_type)})` : ''}
                            </span>
                          )}
                          {claim.workflow_stage === 'rechazado' && claim.decision_notes && (
                            <span className="text-red-700 font-medium">Motivo: {claim.decision_notes}</span>
                          )}
                          {claim.workflow_stage === 'anulado' && claim.annulled_by_name && (
                            <span>
                              <strong>Anuló:</strong> {claim.annulled_by_name}
                            </span>
                          )}
                          {claim.workflow_stage === 'anulado' && claim.annulment_reason && (
                            <span className="text-slate-700 font-medium">Motivo anulación: {claim.annulment_reason}</span>
                          )}
                        </div>
                      </div>

                      {/* Miniaturas + Acciones */}
                      <div className="flex shrink-0 flex-wrap items-center gap-3">
                        {photos.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedClaimAnnulMode(false);
                              setSelectedClaim(claim);
                            }}
                            className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 hover:border-blue-300"
                            title={`Ver ${photos.length} foto(s)`}
                          >
                            {photos.slice(0, 3).map((url, idx) => (
                              <img
                                key={idx}
                                src={url}
                                alt={`Foto ${idx + 1}`}
                                className="h-10 w-10 rounded-lg object-cover"
                              />
                            ))}
                            {photos.length > 3 && (
                              <span className="px-1.5 text-[11px] font-bold text-slate-600">
                                +{photos.length - 3}
                              </span>
                            )}
                          </button>
                        )}
                        {photos.length === 0 && claim.source === 'erp' && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                            <Camera className="h-3.5 w-3.5" /> Sin fotos
                          </span>
                        )}

                        <div className="flex items-center gap-2">
                          {claim.workflow_stage === 'aceptado' && (
                            <button
                              type="button"
                              onClick={() => setResolvingClaim(claim)}
                              className="inline-flex items-center gap-1 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700"
                            >
                              Cargar Cambio / Dev.
                              <ArrowRight className="h-3.5 w-3.5" />
                            </button>
                          )}

                          {canAnnulClaim(claim, permissions) && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedClaimAnnulMode(true);
                                setSelectedClaim(claim);
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-100"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              Anular
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setSelectedClaimAnnulMode(false);
                              setSelectedClaim(claim);
                            }}
                            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                              claim.workflow_stage === 'en_evaluacion' && permissions.canEvaluate
                                ? 'bg-amber-500 text-white hover:bg-amber-600 shadow-sm'
                                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {claim.workflow_stage === 'en_evaluacion' && permissions.canEvaluate
                              ? 'Evaluar'
                              : 'Ver detalle'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Pestaña Garantías de Fábrica */
          <div className="p-4 space-y-4">
            {warrantyClaims.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 py-14 text-center space-y-2">
                <ShieldAlert className="mx-auto h-9 w-9 text-slate-300" />
                <h3 className="text-sm font-bold text-slate-800">No hay reclamos de garantía de fábrica activos</h3>
                <p className="text-xs text-slate-500">
                  Cuando en la Etapa 3 marques un producto como <strong>Garantía de fábrica</strong>, aparecerá aquí para seguimiento con el proveedor.
                </p>
              </div>
            ) : (
              warrantyClaims.map(w => (
                <WarrantyRow
                  key={w.id}
                  claim={w}
                  busy={updatingWarrantyId === w.id}
                  onSave={handleUpdateWarranty}
                />
              ))
            )}
          </div>
        )}
      </div>

      {/* Modales */}
      <NewClaimModal
        open={showNewModal}
        onClose={() => setShowNewModal(false)}
        apiFetch={apiFetch}
        telegramConfigured={telegramState.configured}
        telegramTitle={telegramState.title}
        onCreated={claim => {
          setActiveTab('en_evaluacion');
          loadClaims('en_evaluacion', searchQuery, true);
          showToastMessage(`Reclamo ${claim.claim_code} creado y enviado a evaluación.`);
        }}
      />

      <ClaimDetailModal
        claim={selectedClaim}
        canEvaluate={permissions.canEvaluate}
        currentUserId={permissions.userId}
        isAdmin={permissions.isAdmin}
        initialShowAnnul={selectedClaimAnnulMode}
        telegramConfigured={telegramState.configured}
        apiFetch={apiFetch}
        onClose={() => {
          setSelectedClaim(null);
          setSelectedClaimAnnulMode(false);
        }}
        onUpdated={updated => {
          setSelectedClaim(updated);
          setSelectedClaimAnnulMode(false);
          loadClaims(activeTab, searchQuery, true);
          if (updated.workflow_stage === 'anulado') {
            showToastMessage(`Reclamo ${updated.claim_code} anulado correctamente.`);
          }
        }}
        onOpenResolve={claim => {
          setSelectedClaim(null);
          setSelectedClaimAnnulMode(false);
          setResolvingClaim(claim);
        }}
      />

      <ResolveClaimModal
        claim={resolvingClaim}
        allProducts={allProducts}
        paymentMethods={paymentMethods}
        apiFetch={apiFetch}
        onClose={() => setResolvingClaim(null)}
        onResolved={(updated, meta) => {
          setResolvingClaim(null);
          const nextTab: TabKey = meta.exchangeOrderCode ? 'en_logistica' : 'resuelto';
          setActiveTab(nextTab);
          loadClaims(nextTab, searchQuery, true);
          loadAuxData();
          const opSync = meta.operationalSheetsSync;
          const syncedTargets: string[] = [];
          if (opSync?.central?.success) syncedTargets.push('Central pedidos');
          if (opSync?.deliveriesCurrent?.success) syncedTargets.push('Entregas Actual → Vendedores');
          const sheetsNote = syncedTargets.length
            ? ` y pasado a ${syncedTargets.join(' + ')}`
            : opSync
              ? ` (revisar respaldo planillas: ${opSync.central?.message || opSync.deliveriesCurrent?.message || 'error'})`
              : '';
          showToastMessage(
            meta.exchangeOrderCode
              ? `Resolución de ${updated.claim_code} cargada (${meta.exchangeOrderCode} en logística${sheetsNote}). Pasará a Resueltos al entregarse.`
              : `Resolución de ${updated.claim_code} finalizada con éxito.`
          );
        }}
      />

      <TelegramConfigModal
        open={showTelegramModal}
        onClose={() => setShowTelegramModal(false)}
        apiFetch={apiFetch}
        onSaved={() => {
          loadClaims(activeTab, searchQuery, true);
          showToastMessage('Grupo de Telegram para reclamos actualizado.');
        }}
      />
    </div>
  );
}

function WarrantyRow({
  claim,
  busy,
  onSave,
}: {
  claim: {
    id: string;
    serial_number?: string | null;
    issue_description?: string | null;
    supplier_claim_status?: string | null;
    customer_resolution?: string | null;
    notes?: string | null;
    products?: { name?: string; sku?: string } | null;
    suppliers?: { name?: string } | null;
  };
  busy: boolean;
  onSave: (id: string, supplierStatus: string, customerRes: string, notes: string) => Promise<void>;
}) {
  const [supplierStatus, setSupplierStatus] = useState(claim.supplier_claim_status || 'no_reclamado');
  const [customerRes, setCustomerRes] = useState(claim.customer_resolution || 'pendiente');
  const [notes, setNotes] = useState(claim.notes || '');
  const [dirty, setDirty] = useState(false);

  return (
    <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-4 lg:grid-cols-4">
      <div className="lg:col-span-2 space-y-1.5">
        <div className="flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-amber-500 shrink-0" />
          <span className="text-sm font-bold text-slate-900">{claim.products?.name || 'Producto'}</span>
        </div>
        <div className="text-xs text-slate-500">
          SKU: {claim.products?.sku || 'S/D'} · Proveedor: {claim.suppliers?.name || 'S/D'}
          {claim.serial_number ? ` · N/S: ${claim.serial_number}` : ''}
        </div>
        <div className="rounded-xl bg-slate-50 p-2.5 text-xs text-slate-700">{claim.issue_description}</div>
      </div>

      <div className="space-y-2 text-xs">
        <div>
          <label className="mb-1 block font-semibold text-slate-600">Estado proveedor</label>
          <select
            value={supplierStatus}
            onChange={e => {
              setSupplierStatus(e.target.value);
              setDirty(true);
            }}
            className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold"
          >
            <option value="no_reclamado">No reclamado</option>
            <option value="enviado_a_fabrica">Enviado a fábrica</option>
            <option value="aprobado_por_proveedor">Aprobado por proveedor</option>
            <option value="rechazado_por_proveedor">Rechazado por proveedor</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block font-semibold text-slate-600">Resolución cliente</label>
          <select
            value={customerRes}
            onChange={e => {
              setCustomerRes(e.target.value);
              setDirty(true);
            }}
            className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold"
          >
            <option value="pendiente">Pendiente</option>
            <option value="reemplazo_entregado">Reemplazo entregado</option>
            <option value="nota_credito_emitida">Nota de crédito</option>
            <option value="rechazado">Rechazado</option>
          </select>
        </div>
      </div>

      <div className="flex flex-col justify-between gap-2 text-xs">
        <div>
          <label className="mb-1 block font-semibold text-slate-600">Observaciones</label>
          <textarea
            rows={2}
            value={notes}
            onChange={e => {
              setNotes(e.target.value);
              setDirty(true);
            }}
            className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5"
          />
        </div>
        <button
          type="button"
          disabled={!dirty || busy}
          onClick={async () => {
            await onSave(claim.id, supplierStatus, customerRes, notes);
            setDirty(false);
          }}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
        >
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          Guardar garantía
        </button>
      </div>
    </div>
  );
}
