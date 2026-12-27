'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  MapPin,
  MessageSquare,
  Package,
  Phone,
  RefreshCw,
  RotateCcw,
  Send,
  Tag,
  Truck,
  User,
  X,
  XCircle,
} from 'lucide-react';
import {
  CustomerClaimRecord,
  DECISION_TYPES,
  DecisionType,
  categoryLabel,
  decisionTypeLabel,
  formatDateCalendar,
  formatDateTimeAR,
  isImageAttachment,
} from './types';
import {
  RECOVERY_DISPOSITION_OPTIONS,
  recoveryDispositionLabel,
  type DeliveryMode,
  type RecoveryDisposition,
} from '@/lib/postventa/claimMessages';
import {
  ANNULMENT_REASON_MIN_LENGTH,
  ANNULMENT_REASON_SUGGESTIONS,
  canAnnulClaim,
  validateAnnulmentReason,
} from '@/lib/postventa/claimAnnulment';

interface Props {
  claim: CustomerClaimRecord | null;
  canEvaluate: boolean;
  currentUserId: string;
  isAdmin: boolean;
  initialShowAnnul?: boolean;
  telegramConfigured: boolean;
  apiFetch: (path: string, init?: RequestInit) => Promise<Record<string, unknown>>;
  onClose: () => void;
  onUpdated: (claim: CustomerClaimRecord) => void;
  onOpenResolve: (claim: CustomerClaimRecord) => void;
}

export default function ClaimDetailModal({
  claim,
  canEvaluate,
  currentUserId,
  isAdmin,
  initialShowAnnul = false,
  telegramConfigured,
  apiFetch,
  onClose,
  onUpdated,
  onOpenResolve,
}: Props) {
  const [decisionMode, setDecisionMode] = useState<'none' | 'aceptado' | 'rechazado'>('none');
  const [decisionType, setDecisionType] = useState<DecisionType>('cambio');
  const [decisionNotes, setDecisionNotes] = useState('');
  const [showAnnulForm, setShowAnnulForm] = useState(initialShowAnnul);
  const [annulReason, setAnnulReason] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedClientMsg, setCopiedClientMsg] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  // Ajuste mínimo de coordinación (modalidad retiro/envío, dirección, horario)
  const [showCoordForm, setShowCoordForm] = useState(false);
  const [coordMode, setCoordMode] = useState<DeliveryMode>('envio');
  const [coordLocality, setCoordLocality] = useState('');
  const [coordAddress, setCoordAddress] = useState('');
  const [coordMaps, setCoordMaps] = useState('');
  const [coordPhone, setCoordPhone] = useState('');
  const [coordNotes, setCoordNotes] = useState('');
  const [coordNotifyTg, setCoordNotifyTg] = useState(true);

  // Actualización de destino / recupero de la mercadería devuelta
  const [showRecoveryForm, setShowRecoveryForm] = useState(false);
  const [recDisposition, setRecDisposition] = useState<RecoveryDisposition>('pendiente');
  const [recResponsible, setRecResponsible] = useState('');
  const [recNotes, setRecNotes] = useState('');

  useEffect(() => {
    setDecisionMode('none');
    setDecisionNotes('');
    setAnnulReason('');
    setError('');
    setNotice('');
    setShowAnnulForm(false);
    setShowCoordForm(false);
    setShowRecoveryForm(false);
    setCopiedClientMsg(false);
    if (claim) {
      setCoordMode(claim.delivery_mode === 'retiro_deposito' ? 'retiro_deposito' : 'envio');
      setCoordLocality(claim.locality || '');
      setCoordAddress(claim.address || '');
      setCoordMaps(claim.maps_link || '');
      setCoordPhone(claim.phone || '');
      setCoordNotes(claim.coordination_notes || '');
      setRecDisposition(claim.recovery_disposition || 'pendiente');
      setRecResponsible('');
      setRecNotes(claim.recovery_notes || '');
    }
  }, [claim]);

  useEffect(() => {
    if (claim?.id && initialShowAnnul) {
      setShowAnnulForm(true);
      setDecisionMode('none');
    }
  }, [claim?.id, initialShowAnnul]);

  if (!claim) return null;

  const attachments = Array.isArray(claim.attachments) ? claim.attachments : [];
  const affectedItems = Array.isArray(claim.affected_items) ? claim.affected_items : [];
  const allowAnnul = canAnnulClaim(claim, { userId: currentUserId, isAdmin });
  const annulValidation = validateAnnulmentReason(annulReason);
  const effectiveStage = claim.effective_stage || claim.workflow_stage;

  const stageStep =
    effectiveStage === 'en_evaluacion'
      ? 1
      : effectiveStage === 'aceptado'
        ? 2
        : effectiveStage === 'en_logistica'
          ? 3
          : effectiveStage === 'resuelto'
            ? 4
            : 2;

  async function handleConfirmDecision(e: React.FormEvent) {
    e.preventDefault();
    if (!claim || decisionMode === 'none') return;
    if (decisionMode === 'rechazado' && !decisionNotes.trim()) {
      setError('Indicá el motivo del rechazo para que el equipo pueda responder al cliente.');
      return;
    }
    setBusyAction('decide');
    setError('');
    setNotice('');
    try {
      const res = await apiFetch('/api/admin/claims', {
        method: 'PATCH',
        body: JSON.stringify({
          id: claim.id,
          action: 'decide',
          decision: decisionMode,
          decisionType: decisionMode === 'aceptado' ? decisionType : null,
          decisionNotes: decisionNotes.trim(),
          notifyTelegram: telegramConfigured,
        }),
      });
      setDecisionMode('none');
      setDecisionNotes('');
      setNotice(
        decisionMode === 'aceptado'
          ? 'Reclamo aceptado. Ya está habilitado para cargar el cambio o devolución.'
          : 'Reclamo rechazado y actualizado en el respaldo.'
      );
      onUpdated(res.claim as CustomerClaimRecord);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la decisión.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleConfirmAnnul(e: React.FormEvent) {
    e.preventDefault();
    if (!claim) return;
    const check = validateAnnulmentReason(annulReason);
    if (!check.valid) {
      setError(check.error);
      return;
    }
    setBusyAction('annul');
    setError('');
    setNotice('');
    try {
      const res = await apiFetch('/api/admin/claims', {
        method: 'PATCH',
        body: JSON.stringify({
          id: claim.id,
          action: 'annul',
          reason: check.reason,
          notifyTelegram: telegramConfigured,
        }),
      });
      setShowAnnulForm(false);
      setAnnulReason('');
      setNotice('Reclamo anulado correctamente y actualizado en el respaldo.');
      onUpdated(res.claim as CustomerClaimRecord);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo anular el reclamo.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleReopen() {
    if (!claim) return;
    setBusyAction('reopen');
    setError('');
    try {
      const res = await apiFetch('/api/admin/claims', {
        method: 'PATCH',
        body: JSON.stringify({ id: claim.id, action: 'reopen' }),
      });
      setNotice('Reclamo devuelto a estado En evaluación.');
      onUpdated(res.claim as CustomerClaimRecord);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo reabrir.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRetrySheet() {
    if (!claim) return;
    setBusyAction('sheet');
    setError('');
    try {
      const res = await apiFetch('/api/admin/claims', {
        method: 'PATCH',
        body: JSON.stringify({ id: claim.id, action: 'retry-sheet' }),
      });
      const sheetSync = res.sheetSync as { rowNumber?: number; message?: string } | undefined;
      if (res.success) {
        setNotice('Respaldo en Google Sheets actualizado correctamente.');
        onUpdated({
          ...claim,
          sheet_synced_at: new Date().toISOString(),
          sheet_sync_error: null,
          sheet_row_number: sheetSync?.rowNumber ?? claim.sheet_row_number,
        });
      } else {
        setError(sheetSync?.message || 'No se pudo sincronizar con Sheets.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al sincronizar con Sheets.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSendTelegram() {
    if (!claim) return;
    setBusyAction('telegram');
    setError('');
    try {
      const res = await apiFetch('/api/admin/claims', {
        method: 'PATCH',
        body: JSON.stringify({ id: claim.id, action: 'send-telegram' }),
      });
      const telegramSync = res.telegramSync as { error?: string } | undefined;
      if (res.success) {
        setNotice('Aviso y fotos enviados al grupo de Telegram.');
        onUpdated({ ...claim, telegram_sent_at: new Date().toISOString(), telegram_error: null });
      } else {
        setError(telegramSync?.error || 'No se pudo enviar a Telegram.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error al enviar a Telegram.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyClientMessage() {
    if (!claim?.client_message) return;
    try {
      await navigator.clipboard.writeText(claim.client_message);
      setCopiedClientMsg(true);
      setTimeout(() => setCopiedClientMsg(false), 2200);
    } catch {
      // ignore
    }
  }

  async function handleSaveCoordination(e: React.FormEvent) {
    e.preventDefault();
    if (!claim) return;
    setBusyAction('coord');
    setError('');
    setNotice('');
    try {
      const res = await apiFetch('/api/admin/claims', {
        method: 'PATCH',
        body: JSON.stringify({
          id: claim.id,
          action: 'update-coordination',
          deliveryMode: coordMode,
          locality: coordLocality.trim(),
          address: coordAddress.trim(),
          mapsLink: coordMaps.trim(),
          phone: coordPhone.trim(),
          coordinationNotes: coordNotes.trim(),
          notifyTelegram: coordNotifyTg && telegramConfigured,
        }),
      });
      setShowCoordForm(false);
      setNotice(
        coordMode === 'retiro_deposito'
          ? 'Coordinación actualizada a Retiro por depósito y reflejada en el pedido CAMB.'
          : 'Datos de coordinación actualizados correctamente.'
      );
      onUpdated({ ...claim, ...(res.claim as CustomerClaimRecord) });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la coordinación.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSaveRecovery(e: React.FormEvent) {
    e.preventDefault();
    if (!claim) return;
    setBusyAction('recovery');
    setError('');
    setNotice('');
    try {
      const res = await apiFetch('/api/admin/claims', {
        method: 'PATCH',
        body: JSON.stringify({
          id: claim.id,
          action: 'update-recovery',
          recoveryDisposition: recDisposition,
          responsibleName: recResponsible.trim(),
          recoveryNotes: recNotes.trim(),
        }),
      });
      const createdTicket = res.createdTicket as { ticket_code?: string } | null | undefined;
      const outletCode = typeof res.outletUnitCode === 'string' ? res.outletUnitCode : null;
      const extras = [
        createdTicket?.ticket_code ? `Ticket proveedor ${createdTicket.ticket_code} creado` : '',
        outletCode ? `Borrador Segunda/Outlet ${outletCode} creado` : '',
      ].filter(Boolean);
      setShowRecoveryForm(false);
      setNotice(
        `Destino / recupero actualizado (${recoveryDispositionLabel(recDisposition)})${extras.length ? ` · ${extras.join(' · ')}` : ''}. El EERR reflejará este criterio.`
      );
      onUpdated({ ...claim, ...(res.claim as CustomerClaimRecord) });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar el destino / recupero.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyText() {
    if (!claim) return;
    const text =
      claim.group_message ||
      `⚠️ RECLAMO ${claim.claim_code}\n👤 Cliente: ${claim.customer_name}\n📦 Pedido: ${claim.order_code || 'S/C'}\n📝 Detalle: ${claim.detail}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Top bar */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-slate-900">{claim.claim_code}</span>
              <StageBadge
                stage={effectiveStage}
                statusText={claim.status}
                hasExchangeOrder={Boolean(claim.exchange_order_id || claim.exchange_order_code)}
              />
              {claim.source === 'sheet_backfill' && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                  Histórico planilla
                </span>
              )}
              {claim.exchange_order_code && (
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-indigo-700 border border-indigo-200">
                  {claim.exchange_order_code}
                  {claim.exchange_order_status ? ` · ${claim.exchange_order_status}` : ''}
                </span>
              )}
            </div>
            <h2 className="text-lg font-bold text-slate-900">
              {claim.customer_name || 'Cliente sin nombre'}
              {claim.order_code && (
                <span className="ml-2 font-mono text-sm font-semibold text-slate-500">
                  Pedido {claim.order_code}
                </span>
              )}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 4-Step Visual Stepper */}
        <div className="grid grid-cols-2 gap-y-2 border-b border-slate-100 bg-slate-50/70 px-6 py-3 text-xs sm:grid-cols-4">
          <div className="flex items-center gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-bold text-white">
              1
            </span>
            <div>
              <div className="font-semibold text-slate-800">Reclamo abierto</div>
              <div className="text-[11px] text-slate-500">{formatDateCalendar(claim.claim_date || claim.created_at)}</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                effectiveStage === 'anulado'
                  ? 'bg-slate-500 text-white'
                  : effectiveStage === 'rechazado'
                    ? 'bg-red-600 text-white'
                    : stageStep >= 2
                      ? 'bg-emerald-600 text-white'
                      : 'bg-amber-500 text-white'
              }`}
            >
              2
            </span>
            <div>
              <div className="font-semibold text-slate-800">
                {effectiveStage === 'anulado'
                  ? 'Anulado'
                  : effectiveStage === 'rechazado'
                    ? 'Rechazado'
                    : stageStep >= 2
                      ? 'Aceptado'
                      : 'En evaluación'}
              </div>
              <div className="text-[11px] text-slate-500">
                {effectiveStage === 'anulado'
                  ? claim.annulled_by_name || 'Anulado'
                  : claim.decided_by_name
                    ? claim.decided_by_name
                    : 'Pendiente decisión'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                effectiveStage === 'resuelto'
                  ? 'bg-emerald-600 text-white'
                  : effectiveStage === 'en_logistica'
                    ? 'bg-indigo-600 text-white'
                    : effectiveStage === 'aceptado'
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-200 text-slate-500'
              }`}
            >
              3
            </span>
            <div>
              <div className="font-semibold text-slate-800">
                {effectiveStage === 'anulado' || effectiveStage === 'rechazado'
                  ? 'Sin logística'
                  : effectiveStage === 'en_logistica'
                    ? 'En logística'
                    : effectiveStage === 'resuelto'
                      ? claim.exchange_order_code
                        ? 'Cambio cargado'
                        : 'Sin logística'
                      : effectiveStage === 'aceptado'
                        ? 'Listo para cargar'
                        : 'Cambio / Dev.'}
              </div>
              <div className="text-[11px] text-slate-500">
                {effectiveStage === 'anulado'
                  ? 'Reclamo anulado'
                  : effectiveStage === 'rechazado'
                    ? 'Cerrado por rechazo'
                    : claim.exchange_order_code
                      ? `${claim.exchange_order_code}${claim.exchange_order_status ? ` · ${claim.exchange_order_status}` : ''}`
                      : effectiveStage === 'resuelto'
                        ? 'Resolución directa'
                        : 'Requiere aceptación'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                effectiveStage === 'resuelto'
                  ? 'bg-emerald-600 text-white'
                  : effectiveStage === 'rechazado'
                    ? 'bg-red-600 text-white'
                    : 'bg-slate-200 text-slate-500'
              }`}
            >
              4
            </span>
            <div>
              <div className="font-semibold text-slate-800">
                {effectiveStage === 'resuelto'
                  ? claim.exchange_order_code
                    ? 'Entregado'
                    : 'Resuelto'
                  : effectiveStage === 'rechazado'
                    ? 'Cerrado'
                    : 'Entrega / Cierre'}
              </div>
              <div className="text-[11px] text-slate-500">
                {effectiveStage === 'resuelto'
                  ? claim.exchange_delivered_date
                    ? formatDateCalendar(claim.exchange_delivered_date)
                    : 'Finalizado'
                  : effectiveStage === 'en_logistica'
                    ? 'Pendiente entrega'
                    : effectiveStage === 'rechazado'
                      ? 'Rechazado'
                      : 'Pendiente'}
              </div>
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {notice && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {notice}
            </div>
          )}
          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          {/* Callout de Etapa 3 cuando está Aceptado */}
          {claim.workflow_stage === 'aceptado' && (
            <div className="flex flex-col gap-3 rounded-2xl border border-blue-200 bg-blue-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <div className="text-sm font-bold text-blue-950">
                  ✓ Reclamo aceptado como {decisionTypeLabel(claim.decision_type) || 'Postventa'}
                </div>
                <p className="text-xs text-blue-900/80">
                  {claim.decided_by_name ? `Aprobó ${claim.decided_by_name}` : 'Aprobado'}
                  {claim.decided_at ? ` el ${formatDateTimeAR(claim.decided_at)}` : ''}.
                  {claim.decision_notes ? ` Nota: "${claim.decision_notes}"` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenResolve(claim)}
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700"
              >
                Cargar Cambio / Devolución
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Callout cuando fue Anulado */}
          {claim.workflow_stage === 'anulado' && (
            <div className="rounded-2xl border border-slate-300 bg-slate-100/80 p-4 space-y-1">
              <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                <Ban className="h-4 w-4 text-slate-600" />
                Reclamo anulado
              </div>
              <p className="text-xs text-slate-800">
                <strong>Motivo de anulación:</strong> {claim.annulment_reason || 'Sin motivo registrado.'}
              </p>
              <p className="text-[11px] text-slate-600">
                Anulado por {claim.annulled_by_name || 'Usuario'}
                {claim.annulled_at ? ` · ${formatDateTimeAR(claim.annulled_at)}` : ''}
              </p>
            </div>
          )}

          {/* Callout cuando está Rechazado */}
          {claim.workflow_stage === 'rechazado' && (
            <div className="rounded-2xl border border-red-200 bg-red-50/70 p-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="text-sm font-bold text-red-900">✕ Reclamo rechazado</div>
                {canEvaluate && (
                  <button
                    type="button"
                    onClick={handleReopen}
                    disabled={busyAction === 'reopen'}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1 text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Reabrir evaluación
                  </button>
                )}
              </div>
              <p className="text-xs text-red-800">
                <strong>Motivo para el cliente:</strong> {claim.decision_notes || 'Sin motivo cargado.'}
              </p>
              <p className="text-[11px] text-red-700/80">
                Decidido por {claim.decided_by_name || 'Evaluador'} {claim.decided_at ? `· ${formatDateTimeAR(claim.decided_at)}` : ''}
              </p>
            </div>
          )}

          {/* Callout cuando está En logística (CAMB pendiente de entrega) */}
          {effectiveStage === 'en_logistica' && (
            <div className="rounded-2xl border border-indigo-200 bg-indigo-50/70 p-4 space-y-1">
              <div className="text-sm font-bold text-indigo-950">
                🚚 Cambio cargado · En logística pendiente de entrega
                {claim.exchange_order_code ? ` (${claim.exchange_order_code})` : ''}
              </div>
              <p className="text-xs text-indigo-900/85">
                {claim.exchange_order_status ? `Estado actual del pedido: ${claim.exchange_order_status}. ` : ''}
                Pasará automáticamente a <strong>Resueltos</strong> cuando Logística confirme la entrega al cliente.
              </p>
              <p className="text-[11px] text-indigo-800/80">
                {claim.decision_type ? `Tipo: ${decisionTypeLabel(claim.decision_type)}. ` : ''}
                {claim.resolved_by_name ? `Cargó ${claim.resolved_by_name}` : ''}
                {claim.resolved_at ? ` el ${formatDateTimeAR(claim.resolved_at)}` : ''}.
              </p>
              {claim.decision_notes && (
                <p className="text-xs text-indigo-900/80">Nota de decisión: {claim.decision_notes}</p>
              )}
            </div>
          )}

          {/* Callout cuando ya fue Resuelto / Entregado */}
          {effectiveStage === 'resuelto' && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-1">
              <div className="text-sm font-bold text-emerald-900">
                {claim.exchange_order_code
                  ? `✓ Cambio entregado y reclamo resuelto · ${claim.exchange_order_code}`
                  : '✓ Resolución cargada y finalizada'}
              </div>
              <p className="text-xs text-emerald-800">
                {claim.exchange_delivered_date
                  ? `Entregado el ${formatDateCalendar(claim.exchange_delivered_date)}. `
                  : ''}
                {claim.decision_type ? `Tipo: ${decisionTypeLabel(claim.decision_type)}. ` : ''}
                {claim.resolved_by_name ? `Cargó ${claim.resolved_by_name}` : ''}
                {claim.resolved_at ? ` el ${formatDateTimeAR(claim.resolved_at)}` : ''}.
              </p>
              {claim.decision_notes && (
                <p className="text-xs text-emerald-900/80">Nota de decisión: {claim.decision_notes}</p>
              )}
            </div>
          )}

          {/* Mensaje redactado automáticamente para la vendedora / cliente (Whaticket) */}
          {claim.client_message && (
            <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-900">
                  <MessageSquare className="h-3.5 w-3.5" />
                  Mensaje listo para enviar al cliente (Whaticket)
                </div>
                <button
                  type="button"
                  onClick={handleCopyClientMessage}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-700 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-sky-800"
                >
                  {copiedClientMsg ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedClientMsg ? 'Copiado para pegar' : 'Copiar mensaje'}
                </button>
              </div>
              <pre className="whitespace-pre-wrap rounded-xl border border-sky-200/80 bg-white p-3 font-sans text-xs text-slate-800">
                {claim.client_message}
              </pre>
            </div>
          )}

          {/* Destino y recupero de mercadería + tickets PROV / Segunda */}
          {(effectiveStage === 'en_logistica' || effectiveStage === 'resuelto') && (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-slate-600">
                    Seguimiento de mercadería / recupero (EERR)
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-md bg-white border border-slate-200 px-2 py-0.5 font-bold text-slate-800">
                      {recoveryDispositionLabel(claim.recovery_disposition)}
                    </span>
                    {Array.isArray(claim.provider_tickets) &&
                      claim.provider_tickets.map(t => {
                        const closedReassigned = ['cerrado_segunda', 'cerrado_descarte', 'cerrado_reclasificado'].includes(
                          String(t.supplier_claim_status || '')
                        );
                        return (
                          <span
                            key={t.id}
                            className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${
                              closedReassigned
                                ? 'border-slate-200 bg-slate-100 text-slate-500 line-through'
                                : 'border-amber-200 bg-amber-50 text-amber-900'
                            }`}
                            title={
                              closedReassigned
                                ? 'Ticket cerrado por reclasificación a Segunda/Descarte'
                                : 'Ticket de cambio con proveedor'
                            }
                          >
                            {t.ticket_code || 'PROV'}
                            {t.supplier_name ? ` · ${t.supplier_name}` : ''}
                          </span>
                        );
                      })}
                    {(claim.outlet_unit_code || claim.outlet_unit_id) && (
                      <a
                        href="/admin/outlet"
                        className="inline-flex items-center gap-1 rounded-md border border-purple-200 bg-purple-50 px-2 py-0.5 text-[11px] font-bold text-purple-800 hover:bg-purple-100"
                      >
                        <Tag className="h-3 w-3" />
                        Segunda/Outlet {claim.outlet_unit_code || ''}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  {claim.recovery_notes && (
                    <p className="text-xs text-slate-600">{claim.recovery_notes}</p>
                  )}
                </div>
                {canEvaluate && !showRecoveryForm && (
                  <button
                    type="button"
                    onClick={() => setShowRecoveryForm(true)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Actualizar destino / recupero
                  </button>
                )}
              </div>

              {canEvaluate && showRecoveryForm && (
                <form onSubmit={handleSaveRecovery} className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 text-xs">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700">Nuevo destino de la mercadería</label>
                      <select
                        value={recDisposition}
                        onChange={e => setRecDisposition(e.target.value as RecoveryDisposition)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold"
                      >
                        {RECOVERY_DISPOSITION_OPTIONS.map(o => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {(recDisposition === 'cambio_proveedor' || recDisposition === 'fletero') && (
                      <div>
                        <label className="mb-1 block font-semibold text-slate-700">
                          {recDisposition === 'cambio_proveedor' ? 'Proveedor' : 'Fletero / transporte'}
                        </label>
                        <input
                          type="text"
                          value={recResponsible}
                          onChange={e => setRecResponsible(e.target.value)}
                          placeholder={recDisposition === 'cambio_proveedor' ? 'Ej: Cooper, Daewoo...' : 'Nombre del fletero'}
                          className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                        />
                      </div>
                    )}
                    <div className="sm:col-span-2">
                      <label className="mb-1 block font-semibold text-slate-700">Observaciones de recepción / recupero</label>
                      <input
                        type="text"
                        value={recNotes}
                        onChange={e => setRecNotes(e.target.value)}
                        placeholder="Ej: Llegó golpeado al depósito, se deriva a Segunda / se reclama a Cooper..."
                        className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowRecoveryForm(false)}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-600"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction === 'recovery'}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-1.5 font-semibold text-white disabled:opacity-50"
                    >
                      {busyAction === 'recovery' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Guardar destino
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Ajuste mínimo de coordinación (para vendedoras / logística mientras el CAMB no fue entregado) */}
          {effectiveStage === 'en_logistica' && (
            <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-indigo-950">
                    <Truck className="h-3.5 w-3.5" />
                    Coordinación de entrega ·{' '}
                    {claim.delivery_mode === 'retiro_deposito' ? 'Retiro por depósito' : 'Envío a domicilio'}
                  </div>
                  {claim.coordination_notes && (
                    <p className="mt-0.5 text-xs text-indigo-900/80">
                      Nota coordinación: {claim.coordination_notes}
                      {claim.coordination_updated_by_name ? ` (${claim.coordination_updated_by_name})` : ''}
                    </p>
                  )}
                </div>
                {!showCoordForm && (
                  <button
                    type="button"
                    onClick={() => setShowCoordForm(true)}
                    className="rounded-xl border border-indigo-300 bg-white px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-50"
                  >
                    Ajustar entrega / retiro
                  </button>
                )}
              </div>

              {showCoordForm && (
                <form onSubmit={handleSaveCoordination} className="space-y-2.5 rounded-xl border border-indigo-200 bg-white p-3.5 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-700">Modalidad:</span>
                    <button
                      type="button"
                      onClick={() => setCoordMode('envio')}
                      className={`rounded-lg border px-2.5 py-1 font-semibold ${
                        coordMode === 'envio'
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      Envío a domicilio
                    </button>
                    <button
                      type="button"
                      onClick={() => setCoordMode('retiro_deposito')}
                      className={`rounded-lg border px-2.5 py-1 font-semibold ${
                        coordMode === 'retiro_deposito'
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-slate-200 bg-white text-slate-600'
                      }`}
                    >
                      Retiro por depósito
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <input
                      type="text"
                      value={coordLocality}
                      onChange={e => setCoordLocality(e.target.value)}
                      placeholder="Localidad"
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5"
                    />
                    <input
                      type="text"
                      value={coordPhone}
                      onChange={e => setCoordPhone(e.target.value)}
                      placeholder="Teléfono de contacto"
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5"
                    />
                    <input
                      type="text"
                      value={coordAddress}
                      onChange={e => setCoordAddress(e.target.value)}
                      placeholder="Dirección de entrega"
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5"
                    />
                    <input
                      type="text"
                      value={coordMaps}
                      onChange={e => setCoordMaps(e.target.value)}
                      placeholder="Link de Google Maps (opcional)"
                      className="rounded-lg border border-slate-200 px-2.5 py-1.5"
                    />
                    <input
                      type="text"
                      value={coordNotes}
                      onChange={e => setCoordNotes(e.target.value)}
                      placeholder="Detalle mínimo (ej: retira jueves 10hs, llamar 30 min antes...)"
                      className="sm:col-span-2 rounded-lg border border-slate-200 px-2.5 py-1.5"
                    />
                  </div>
                  {telegramConfigured && (
                    <label className="flex items-center gap-1.5 text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={coordNotifyTg}
                        onChange={e => setCoordNotifyTg(e.target.checked)}
                        className="rounded border-slate-300"
                      />
                      Avisar este cambio de coordinación en Telegram
                    </label>
                  )}
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCoordForm(false)}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-600"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction === 'coord'}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 font-semibold text-white disabled:opacity-50"
                    >
                      {busyAction === 'coord' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Guardar coordinación
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Ficha principal */}
          <div className="grid grid-cols-1 gap-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-4 text-xs sm:grid-cols-2">
            <div className="flex items-start gap-2">
              <User className="mt-0.5 h-4 w-4 text-slate-400 shrink-0" />
              <div>
                <div className="text-[11px] text-slate-500">Cliente / Vendedora</div>
                <div className="font-semibold text-slate-900">{claim.customer_name || '—'}</div>
                {claim.seller_name && <div className="text-slate-600">Cargó: {claim.seller_name}</div>}
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Phone className="mt-0.5 h-4 w-4 text-slate-400 shrink-0" />
              <div>
                <div className="text-[11px] text-slate-500">Contacto y Fechas</div>
                <div className="font-semibold text-slate-900">{claim.phone || 'Sin teléfono'}</div>
                <div className="text-slate-600">
                  Pedido: {formatDateCalendar(claim.order_date)} · Entrega: {formatDateCalendar(claim.delivery_date)}
                </div>
              </div>
            </div>
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-4 w-4 text-slate-400 shrink-0" />
              <div>
                <div className="text-[11px] text-slate-500">Localidad / Dirección</div>
                <div className="font-semibold text-slate-900">{claim.locality || '—'}</div>
                {claim.address && <div className="text-slate-600">{claim.address}</div>}
              </div>
            </div>
            <div className="flex items-start gap-2">
              <Package className="mt-0.5 h-4 w-4 text-slate-400 shrink-0" />
              <div>
                <div className="text-[11px] text-slate-500">Categoría y Producto(s)</div>
                <div className="font-semibold text-slate-900">{categoryLabel(claim.claim_category)}</div>
                <div className="text-slate-600">{claim.product_type || 'Sin especificar'}</div>
              </div>
            </div>
          </div>

          {/* Descripción + Productos afectados */}
          <div className="space-y-3">
            <div>
              <h4 className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-500">Descripción del reclamo</h4>
              <div className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-3.5 text-sm text-slate-800">
                {claim.detail || 'Sin detalle registrado.'}
              </div>
            </div>

            {claim.whaticket_link && (
              <a
                href={claim.whaticket_link}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Abrir conversación en Whaticket
              </a>
            )}

            {affectedItems.length > 0 && (
              <div>
                <h4 className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">Productos afectados</h4>
                <div className="flex flex-wrap gap-2">
                  {affectedItems.map((it, idx) => (
                    <span
                      key={idx}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800"
                    >
                      {it.product_name} × {it.affected_qty || it.quantity || 1}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Galería de fotos */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Fotos y adjuntos ({attachments.length})
            </h4>
            {attachments.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No se adjuntaron fotos en este reclamo.</p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {attachments.map((url, idx) =>
                  isImageAttachment(url) ? (
                    <button
                      key={url + idx}
                      type="button"
                      onClick={() => setLightboxUrl(url)}
                      className="group relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-100 hover:ring-2 hover:ring-blue-500"
                    >
                      <img src={url} alt={`Adjunto ${idx + 1}`} className="h-full w-full object-cover transition group-hover:scale-105" />
                      <span className="absolute bottom-1.5 right-1.5 rounded-md bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        Ampliar
                      </span>
                    </button>
                  ) : (
                    <a
                      key={url + idx}
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex aspect-square flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-3 text-center text-xs font-semibold text-slate-700 hover:bg-slate-100"
                    >
                      <FileText className="mb-1.5 h-6 w-6 text-slate-400" />
                      Abrir doc #{idx + 1}
                    </a>
                  )
                )}
              </div>
            )}
          </div>

          {/* ETAPA 2: Bloque de Evaluación unificada (Aprobar y cargar cambio en 1 paso, o Rechazar) */}
          {claim.workflow_stage === 'en_evaluacion' && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-amber-950">Evaluación del reclamo (Logística / Gerencia)</h4>
                  <p className="text-xs text-amber-900/80">
                    {canEvaluate
                      ? 'Aprobá y cargá la acción del cambio en un solo paso (genera CAMB, destino y mensaje para el cliente) o rechazá con motivo.'
                      : 'Pendiente de revisión por Administración, Logística o Administrador.'}
                  </p>
                </div>
                {canEvaluate && decisionMode === 'none' && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenResolve(claim)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-4 w-4" /> Aprobar y cargar cambio / dev.
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDecisionMode('rechazado');
                        setError('');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-red-300 bg-white px-4 py-2 text-xs font-bold text-red-700 hover:bg-red-50"
                    >
                      <XCircle className="h-4 w-4" /> Rechazar
                    </button>
                  </div>
                )}
              </div>

              {canEvaluate && decisionMode !== 'none' && (
                <form onSubmit={handleConfirmDecision} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between">
                    <span
                      className={`text-sm font-bold ${
                        decisionMode === 'aceptado' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {decisionMode === 'aceptado'
                        ? '✓ Confirmar aceptación del reclamo'
                        : '✕ Confirmar rechazo del reclamo'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDecisionMode('none')}
                      className="text-xs text-slate-500 hover:text-slate-700"
                    >
                      Cancelar
                    </button>
                  </div>

                  {decisionMode === 'aceptado' && (
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                        ¿Qué tipo de resolución se autoriza?
                      </label>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {DECISION_TYPES.map(dt => (
                          <button
                            key={dt.value}
                            type="button"
                            onClick={() => setDecisionType(dt.value)}
                            className={`rounded-xl border p-2.5 text-left transition ${
                              decisionType === dt.value
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div className="text-xs font-bold">{dt.label}</div>
                            <div className="text-[11px] text-slate-500">{dt.description}</div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      {decisionMode === 'rechazado'
                        ? 'Motivo del rechazo (obligatorio — lo verá la vendedora para responder al cliente)'
                        : 'Indicaciones para cargar el cambio / devolución (opcional)'}
                    </label>
                    <textarea
                      rows={2}
                      value={decisionNotes}
                      onChange={e => setDecisionNotes(e.target.value)}
                      placeholder={
                        decisionMode === 'rechazado'
                          ? 'Ej: El producto presenta mala instalación, fuera de garantía...'
                          : 'Ej: Cambiar sin cargo y retirar tanque dañado...'
                      }
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="submit"
                      disabled={busyAction === 'decide'}
                      className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50 ${
                        decisionMode === 'aceptado'
                          ? 'bg-emerald-600 hover:bg-emerald-700'
                          : 'bg-red-600 hover:bg-red-700'
                      }`}
                    >
                      {busyAction === 'decide' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {decisionMode === 'aceptado' ? 'Confirmar aceptación' : 'Confirmar rechazo'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Anulación del reclamo por quien lo creó o administrador */}
          {allowAnnul && (
            <div className="rounded-2xl border border-rose-200/80 bg-rose-50/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-rose-900">
                    Anular reclamo
                  </h4>
                  <p className="text-xs text-rose-800/80">
                    Si el reclamo fue cargado por error, de prueba o el cliente desistió, podés anularlo dejando un motivo lógico.
                  </p>
                </div>
                {!showAnnulForm && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAnnulForm(true);
                      setDecisionMode('none');
                      setError('');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50"
                  >
                    <Ban className="h-3.5 w-3.5" /> Anular reclamo
                  </button>
                )}
              </div>

              {showAnnulForm && (
                <form onSubmit={handleConfirmAnnul} className="space-y-3 rounded-xl border border-rose-200 bg-white p-4">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-sm font-bold text-rose-800">
                      <Ban className="h-4 w-4" /> Confirmar anulación de {claim.claim_code}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAnnulForm(false);
                        setError('');
                      }}
                      className="text-xs text-slate-500 hover:text-slate-700"
                    >
                      Cancelar
                    </button>
                  </div>

                  <div>
                    <span className="mb-1.5 block text-[11px] font-semibold text-slate-500">
                      Motivos rápidos (opcionales, podés editarlos):
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {ANNULMENT_REASON_SUGGESTIONS.map(suggestion => (
                        <button
                          key={suggestion}
                          type="button"
                          onClick={() => {
                            setAnnulReason(suggestion);
                            setError('');
                          }}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                            annulReason.trim() === suggestion
                              ? 'border-rose-400 bg-rose-50 text-rose-800'
                              : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                          }`}
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Motivo de anulación (obligatorio — mínimo {ANNULMENT_REASON_MIN_LENGTH} caracteres y al menos dos palabras)
                    </label>
                    <textarea
                      rows={2}
                      value={annulReason}
                      onChange={e => {
                        setAnnulReason(e.target.value);
                        if (error) setError('');
                      }}
                      placeholder="Ej: Reclamo cargado de prueba / Se cargó en el pedido equivocado / El cliente desistió..."
                      className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
                    />
                    <div className="mt-1 flex items-center justify-between text-[11px]">
                      <span className={annulReason.trim() && !annulValidation.valid ? 'text-rose-600 font-medium' : 'text-slate-400'}>
                        {annulReason.trim() && !annulValidation.valid
                          ? annulValidation.error
                          : 'Quedará registrado en el historial del reclamo y en la planilla.'}
                      </span>
                      <span className="shrink-0 font-mono text-slate-400">
                        {annulReason.trim().length}/{ANNULMENT_REASON_MIN_LENGTH}+
                      </span>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowAnnulForm(false);
                        setError('');
                      }}
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={busyAction === 'annul' || !annulValidation.valid}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      {busyAction === 'annul' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Confirmar anulación
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Barra de Respaldo Sheets + Telegram */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs">
            <div className="space-y-0.5">
              <div className="font-semibold text-slate-700">
                Respaldo Google Sheets:{' '}
                {claim.sheet_synced_at ? (
                  <span className="text-emerald-700">
                    ✓ Sincronizado {claim.sheet_row_number ? `(fila ${claim.sheet_row_number})` : ''}
                  </span>
                ) : (
                  <span className="text-amber-700">Pendiente {claim.sheet_sync_error ? `· ${claim.sheet_sync_error}` : ''}</span>
                )}
              </div>
              <div className="text-[11px] text-slate-500">
                Telegram:{' '}
                {claim.telegram_sent_at
                  ? `Enviado el ${formatDateTimeAR(claim.telegram_sent_at)}`
                  : claim.telegram_error || 'No enviado automáticamente'}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyText}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copiado' : 'Copiar para Telegram'}
              </button>
              {telegramConfigured && claim.workflow_stage !== 'anulado' && (
                <button
                  type="button"
                  onClick={handleSendTelegram}
                  disabled={busyAction === 'telegram'}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                >
                  {busyAction === 'telegram' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  {claim.telegram_sent_at ? 'Reenviar Telegram' : 'Enviar a Telegram'}
                </button>
              )}
              <button
                type="button"
                onClick={handleRetrySheet}
                disabled={busyAction === 'sheet'}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                {busyAction === 'sheet' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                Sincronizar Sheets
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Lightbox para fotos */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/85 p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute right-5 top-5 rounded-full bg-white/15 p-2 text-white hover:bg-white/30"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={lightboxUrl}
            alt="Foto ampliada del reclamo"
            className="max-h-[90vh] max-w-[92vw] rounded-xl object-contain shadow-2xl"
            onClick={e => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}

export function StageBadge({
  stage,
  statusText,
  hasExchangeOrder = false,
}: {
  stage: string;
  statusText?: string;
  hasExchangeOrder?: boolean;
}) {
  if (stage === 'en_evaluacion') {
    return (
      <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
        En evaluación
      </span>
    );
  }
  if (stage === 'aceptado') {
    return (
      <span className="inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-800">
        {statusText && statusText.startsWith('Aceptado') ? statusText : 'Aceptado · Por cargar'}
      </span>
    );
  }
  if (stage === 'en_logistica') {
    return (
      <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-800">
        En logística · Pendiente de entrega
      </span>
    );
  }
  if (stage === 'rechazado') {
    return (
      <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-[11px] font-semibold text-red-700">
        Rechazado
      </span>
    );
  }
  if (stage === 'anulado') {
    return (
      <span className="inline-flex items-center rounded-full border border-slate-300 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
        Anulado
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
      {hasExchangeOrder ? 'Resuelto · Entregado' : 'Resuelto'}
    </span>
  );
}
