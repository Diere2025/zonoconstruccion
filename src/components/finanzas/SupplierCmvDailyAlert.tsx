"use client";

import { useCallback, useEffect, useMemo, useState } from 'react';
import ErpDateInput from '@/components/ui/ErpDateInput';
import { supabase } from '@/lib/supabase';
import { createAuthenticatedRequester } from '@/lib/authenticatedRequest';
import { treasuryToday } from '@/lib/treasuryTransactionTime';
import { supplierMoney as money } from './SupplierAccountsDashboard';

interface CmvBreakdownItem {
  productId: string | null;
  name: string;
  quantity: number;
  cmv: number;
  missingCost: boolean;
}

interface CmvPreview {
  supplierId: string;
  supplierName: string;
  startDate: string;
  asOfDate: string;
  cutoffDate: string;
  ccPendingArs: number;
  ccConfigured: boolean;
  cmvAccumulatedArs: number;
  unitsAccumulated: number;
  cmvYesterdayArs: number;
  unitsYesterday: number;
  paidSinceStartArs: number;
  enabledToPayArs: number;
  missingCostItems: string[];
  yesterdayItems: CmvBreakdownItem[];
  shouldSend: boolean;
}

interface CmvRule {
  supplierId: string;
  enabled: boolean;
  startDate: string;
  notes?: string;
}

function formatDateAr(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export default function SupplierCmvDailyAlert({ supplierId }: { supplierId: string }) {
  const api = useMemo(() => createAuthenticatedRequester(supabase), []);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [chatTitle, setChatTitle] = useState('Avisos Gerencia');
  const [enabled, setEnabled] = useState(false);
  const [startDate, setStartDate] = useState(treasuryToday());
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState<CmvPreview | null>(null);

  const load = useCallback(
    async (overrideStartDate?: string) => {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ supplierId });
        if (overrideStartDate) params.set('startDate', overrideStartDate);
        const data = (await api(`/api/admin/supplier-accounts/cmv-alerts?${params.toString()}`)) as {
          config?: { chatId: string; chatTitle: string };
          rule?: CmvRule | null;
          preview?: CmvPreview | null;
        };
        if (data.config?.chatTitle) setChatTitle(data.config.chatTitle);
        if (!overrideStartDate) {
          if (data.rule) {
            setEnabled(data.rule.enabled);
            setStartDate(data.rule.startDate);
            setNotes(data.rule.notes || '');
          } else {
            setEnabled(false);
            setStartDate(treasuryToday());
            setNotes('');
          }
        }
        setPreview(data.preview || null);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo cargar la configuración.');
      } finally {
        setLoading(false);
      }
    },
    [api, supplierId]
  );

  useEffect(() => {
    void load();
  }, [load]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const data = (await api('/api/admin/supplier-accounts/cmv-alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'saveRule',
          supplierId,
          enabled,
          startDate,
          notes,
        }),
      })) as { preview?: CmvPreview | null };
      setPreview(data.preview || null);
      setNotice(
        enabled
          ? `Aviso diario activado. Se enviará a las 10:00 (lun-sáb) al grupo ${chatTitle} cuando haya entregas del día anterior o saldo habilitado.`
          : 'Configuración guardada (aviso diario desactivado).'
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar la configuración.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSendNow() {
    if (
      !confirm(
        `¿Enviar ahora el resumen de CMV entregado (desde ${formatDateAr(startDate)}) al grupo "${chatTitle}" en Telegram?`
      )
    ) {
      return;
    }
    setSending(true);
    setError('');
    setNotice('');
    try {
      const data = (await api('/api/admin/supplier-accounts/cmv-alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'sendNow',
          supplierId,
          startDate,
        }),
      })) as { chatTitle?: string; preview?: CmvPreview | null };
      if (data.preview) setPreview(data.preview);
      setNotice(`Aviso enviado correctamente al grupo ${data.chatTitle || chatTitle}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo enviar el aviso por Telegram.');
    } finally {
      setSending(false);
    }
  }

  if (loading && !preview) {
    return <p className="text-xs text-slate-500">Cargando configuración de aviso CMV…</p>;
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-600">
        Envía un resumen diario a las <b>10:00</b> (lunes a sábado) al grupo de Telegram{' '}
        <b>{chatTitle}</b> con lo entregado el día anterior, el CMV acumulado desde la fecha de
        inicio, lo abonado y el importe habilitado a abonar (si hubo entregas ayer o hay saldo
        habilitado).
      </p>

      {error && (
        <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          {notice}
        </p>
      )}

      <form onSubmit={handleSave} className="space-y-3 rounded-lg bg-slate-50 p-3">
        <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300"
          />
          Activar aviso diario a Gerencia (10:00 lun-sáb)
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-slate-700">
            Fecha de inicio del seguimiento
            <ErpDateInput
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="text-xs text-slate-700">
            Referencia / acuerdo (opcional)
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Ej: Pago habilitado contra CMV entregado"
              className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={busy || sending}
            className="rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            {busy ? 'Guardando…' : 'Guardar configuración'}
          </button>
          <button
            type="button"
            disabled={busy || sending || !startDate}
            onClick={() => void load(startDate)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 disabled:opacity-50"
          >
            {loading ? 'Calculando…' : 'Recalcular vista previa'}
          </button>
          <button
            type="button"
            disabled={busy || sending || !startDate}
            onClick={() => void handleSendNow()}
            className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 disabled:opacity-50"
          >
            {sending ? 'Enviando…' : 'Enviar aviso ahora a Gerencia'}
          </button>
        </div>
      </form>

      {preview && (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-800">
              Vista previa del cálculo (entregas del {formatDateAr(preview.startDate)} al{' '}
              {formatDateAr(preview.cutoffDate)})
            </p>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                preview.shouldSend
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-slate-100 text-slate-600'
              }`}
            >
              {preview.shouldSend ? 'Se enviaría hoy' : 'Sin entregas ayer ni saldo habilitado'}
            </span>
          </div>

          <div className="grid gap-2 sm:grid-cols-4">
            <div className="rounded-lg border p-2">
              <p className="text-[11px] text-slate-500">CC pendiente</p>
              <p className="text-sm font-bold text-slate-900">{money(preview.ccPendingArs, 'ARS')}</p>
            </div>
            <div className="rounded-lg border p-2">
              <p className="text-[11px] text-slate-500">
                CMV entregado ({preview.unitsAccumulated} u.)
              </p>
              <p className="text-sm font-bold text-slate-900">
                {money(preview.cmvAccumulatedArs, 'ARS')}
              </p>
            </div>
            <div className="rounded-lg border p-2">
              <p className="text-[11px] text-slate-500">
                Abonado (desde {formatDateAr(preview.startDate)})
              </p>
              <p className="text-sm font-bold text-slate-900">
                {money(preview.paidSinceStartArs, 'ARS')}
              </p>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-2">
              <p className="text-[11px] text-emerald-800">Habilitado a abonar</p>
              <p className="text-sm font-bold text-emerald-900">
                {money(preview.enabledToPayArs, 'ARS')}
              </p>
            </div>
          </div>

          <div className="text-xs text-slate-700">
            <p className="font-medium">
              Entregado ayer ({formatDateAr(preview.cutoffDate)}):{' '}
              {preview.yesterdayItems.length > 0
                ? `${money(preview.cmvYesterdayArs, 'ARS')} (${preview.unitsYesterday} u.)`
                : 'Sin entregas'}
            </p>
            {preview.yesterdayItems.length > 0 && (
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-slate-600">
                {preview.yesterdayItems.map((item) => (
                  <li key={`${item.productId || item.name}`}>
                    {item.quantity}x {item.name} —{' '}
                    {item.missingCost ? 'sin costo' : money(item.cmv, 'ARS')}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {preview.missingCostItems.length > 0 && (
            <p className="text-xs text-amber-700">
              ⚠️ Hay {preview.missingCostItems.length} producto(s) entregados sin costo identificable:{' '}
              {preview.missingCostItems.join(', ')}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
