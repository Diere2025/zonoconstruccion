'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  Lock,
  Pencil,
  PieChart,
  Plus,
  Receipt,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  accruals,
  calculate,
  cents,
  charges,
  formatArs,
  formatPeriodName,
  isCharge,
  newLine,
  type Line,
  type Payment,
} from '@/lib/payroll';

type ChargeKind = (typeof charges)[number];

const CHARGE_DESCRIPTIONS: Record<ChargeKind, string> = {
  SUSS: 'Aportes y contribuciones patronales (F.931 / Seguridad Social).',
  Autónomos: 'Cuota mensual de autónomos / dirección.',
  Prepaga: 'Obra social adicional o prepaga a cargo de la empresa.',
  'Otras cargas': 'ART, sindicato, seguro de vida obligatorio u otros cargos laborales.',
};

type Props = {
  month: string;
  closed: boolean;
  busy: boolean;
  lines: Line[];
  payments: Payment[];
  unlinkedCount: number;
  onSaveCharge: (line: Line, isNew: boolean) => Promise<boolean>;
  onRemoveCharge: (line: Line) => void;
  onRequestCloseOrReopen: () => void;
  onGoToPayments: () => void;
};

export default function ChargesAndEerrTab({
  month,
  closed,
  busy,
  lines,
  payments,
  unlinkedCount,
  onSaveCharge,
  onRemoveCharge,
  onRequestCloseOrReopen,
  onGoToPayments,
}: Props) {
  const [editingKind, setEditingKind] = useState<ChargeKind | null>(null);
  const [draftCharge, setDraftCharge] = useState<number>(0);
  const [draftIncluded, setDraftIncluded] = useState<number>(0);
  const [draftArea, setDraftArea] = useState<string>('');
  const [draftNotes, setDraftNotes] = useState<string>('');

  const chargeLines = useMemo(() => lines.filter(isCharge), [lines]);
  const eerrTotals = useMemo(() => accruals(lines), [lines]);
  const eerrSueldos = eerrTotals.Sueldos ?? 0;
  const eerrEventuales = eerrTotals.Eventuales ?? 0;
  const eerrGrandTotal = eerrSueldos + eerrEventuales;

  const totalPayrollWithholdings = useMemo(
    () => lines.filter((l) => !isCharge(l)).reduce((s, l) => s + cents(l.withholding), 0),
    [lines],
  );
  const totalChargeIncluded = useMemo(
    () => chargeLines.reduce((s, l) => s + cents(l.included), 0),
    [chargeLines],
  );
  const withholdingMismatch = totalChargeIncluded > totalPayrollWithholdings;

  const areaSummary = useMemo(() => {
    const map = new Map<
      string,
      { people: number; net: number; reserve: number; cost: number; isGeneralCharge: boolean }
    >();
    for (const l of lines) {
      const c = calculate(l);
      const areaName = l.area.trim() || (isCharge(l) ? 'Cargas generales' : 'Sin área');
      const current = map.get(areaName) ?? {
        people: 0,
        net: 0,
        reserve: 0,
        cost: 0,
        isGeneralCharge: isCharge(l) && !l.area.trim(),
      };
      if (!isCharge(l)) current.people += 1;
      current.net += c.net;
      current.reserve += c.reserve;
      current.cost += c.cost;
      map.set(areaName, current);
    }
    return [...map.entries()].sort((a, b) => b[1].cost - a[1].cost);
  }, [lines]);

  const startEditingCharge = (kind: ChargeKind) => {
    const existing = chargeLines.find((l) => l.key === kind);
    setEditingKind(kind);
    setDraftCharge(existing?.charge ?? 0);
    setDraftIncluded(existing?.included ?? 0);
    setDraftArea(existing?.area ?? '');
    setDraftNotes(existing?.notes ?? '');
  };

  const handleSaveCharge = async () => {
    if (!editingKind) return;
    const existing = chargeLines.find((l) => l.key === editingKind);
    const base = existing ? { ...existing } : newLine(undefined, editingKind);
    const updated: Line = {
      ...base,
      charge: draftCharge,
      included: draftIncluded,
      area: draftArea,
      notes: draftNotes,
      reserve: false,
    };
    const ok = await onSaveCharge(updated, !existing);
    if (ok) setEditingKind(null);
  };

  return (
    <div className="space-y-5">
      {/* 1. Cargas Sociales Cards */}
      <section className="card-enterprise overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-4 dark:border-slate-800">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <Receipt className="h-4 w-4 text-brand-600" />
              Cargas sociales y costos laborales fijos
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Cargá el total a pagar de cada concepto. Si incluye retenciones ya descontadas a empleados, indicalas
              para que EERR sume únicamente la diferencia patronal.
            </p>
          </div>
          {totalPayrollWithholdings > 0 && (
            <div
              className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                withholdingMismatch
                  ? 'border-rose-200 bg-rose-50 text-rose-700'
                  : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              Retenciones en nómina: {formatArs(totalPayrollWithholdings)} · Incluidas en cargas:{' '}
              {formatArs(totalChargeIncluded)}
            </div>
          )}
        </div>

        <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-4">
          {charges.map((kind) => {
            const line = chargeLines.find((l) => l.key === kind);
            const calc = line ? calculate(line) : null;
            const paid = line
              ? payments.filter((p) => p.target === line.key).reduce((s, p) => s + cents(p.amount), 0)
              : 0;
            const balance = calc ? calc.due - paid : 0;
            const isEditing = editingKind === kind;

            return (
              <div
                key={kind}
                className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                  isEditing
                    ? 'border-brand-500 bg-brand-50/30 ring-2 ring-brand-500/20 dark:bg-brand-950/20'
                    : line
                      ? 'border-slate-200 bg-white shadow-2xs dark:border-slate-700 dark:bg-slate-900'
                      : 'border-dashed border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/40'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">{kind}</h3>
                      <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                        {CHARGE_DESCRIPTIONS[kind]}
                      </p>
                    </div>
                    {line && !isEditing && !closed && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => startEditingCharge(kind)}
                          aria-label={`Editar ${kind}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onRemoveCharge(line)}
                          aria-label={`Quitar ${kind}`}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="mt-4 space-y-2.5">
                      <div>
                        <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          Total a pagar ($)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={draftCharge || ''}
                          onChange={(e) => setDraftCharge(Number(e.target.value) || 0)}
                          className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm tabular-nums focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          Retenciones incluidas ($)
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={draftIncluded || ''}
                          onChange={(e) => setDraftIncluded(Number(e.target.value) || 0)}
                          className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm tabular-nums focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          Observaciones (opcional)
                        </label>
                        <input
                          type="text"
                          maxLength={200}
                          placeholder="Ej. F.931 vto 10/12"
                          value={draftNotes}
                          onChange={(e) => setDraftNotes(e.target.value)}
                          className="mt-1 h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-1.5 pt-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setEditingKind(null)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSaveCharge()}
                          className="inline-flex items-center gap-1 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Guardar
                        </button>
                      </div>
                    </div>
                  ) : line && calc ? (
                    <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                      <div className="flex items-baseline justify-between">
                        <span className="text-slate-500">Total carga</span>
                        <span className="text-base font-bold text-slate-900 tabular-nums dark:text-white">
                          {formatArs(calc.due)}
                        </span>
                      </div>
                      {line.included > 0 && (
                        <div className="flex justify-between text-slate-500">
                          <span>Retenciones incluidas</span>
                          <span className="tabular-nums">-{formatArs(cents(line.included))}</span>
                        </div>
                      )}
                      <div className="flex justify-between font-semibold text-brand-700 dark:text-brand-400">
                        <span>Impacto EERR</span>
                        <span className="tabular-nums">{formatArs(calc.cost)}</span>
                      </div>
                      <div className="flex justify-between border-t border-slate-100 pt-2 dark:border-slate-800">
                        <span className="text-slate-500">Pagado / Saldo</span>
                        <span
                          className={`font-semibold tabular-nums ${
                            balance === 0 && calc.due > 0
                              ? 'text-emerald-600'
                              : balance > 0
                                ? 'text-amber-700'
                                : 'text-rose-600'
                          }`}
                        >
                          {balance === 0 && calc.due > 0 ? 'Saldado' : formatArs(balance)}
                        </span>
                      </div>
                      {line.notes && (
                        <p className="pt-1 text-[11px] italic text-slate-400">{line.notes}</p>
                      )}
                    </div>
                  ) : (
                    <div className="mt-4">
                      {!closed ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => startEditingCharge(kind)}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white py-2 text-xs font-semibold text-slate-700 hover:border-brand-300 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Cargar {kind}
                        </button>
                      ) : (
                        <p className="text-center text-xs text-slate-400">Sin cargar</p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Split layout: Distribución por Área + Impacto y Cierre EERR */}
      <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        {/* Distribución por Área */}
        <section className="card-enterprise overflow-hidden dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200/80 p-4 dark:border-slate-800">
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <Building2 className="h-4 w-4 text-brand-600" />
              Distribución del costo por área
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Análisis por sector para control de estructura (igual a Análisis de Sueldos).
            </p>
          </div>
          {areaSummary.length === 0 ? (
            <p className="p-8 text-center text-sm text-slate-500">
              Cargá empleados o cargas para ver la distribución por área.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/50 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Área</th>
                    <th className="px-4 py-2.5 text-center">Pers.</th>
                    <th className="px-4 py-2.5 text-right">Neto</th>
                    <th className="px-4 py-2.5 text-right">Prov. SAC</th>
                    <th className="px-4 py-2.5 text-right">Costo EERR</th>
                    <th className="px-4 py-2.5 text-right">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {areaSummary.map(([area, v]) => {
                    const pct = eerrGrandTotal > 0 ? Math.round((v.cost / eerrGrandTotal) * 100) : 0;
                    return (
                      <tr key={area} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-white">{area}</div>
                          <div className="mt-1 h-1.5 w-28 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                            <div
                              className="h-full rounded-full bg-brand-500"
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-4 py-3 text-center tabular-nums text-slate-600 dark:text-slate-300">
                          {v.people || '—'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-300">
                          {formatArs(v.net)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-500">
                          {formatArs(v.reserve)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatArs(v.cost)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right text-xs font-bold tabular-nums text-slate-500">
                          {pct}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Panel Integración EERR y Cierre */}
        <section className="card-enterprise flex flex-col justify-between overflow-hidden dark:border-slate-800 dark:bg-slate-900">
          <div className="p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
                <PieChart className="h-4 w-4 text-brand-600" />
                Impacto en EERR Sistema
              </h2>
              <span className={closed ? 'badge-success' : 'badge-warning'}>
                <span className={`h-1.5 w-1.5 rounded-full ${closed ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                {closed ? 'Confirmado en EERR' : 'En borrador'}
              </span>
            </div>

            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {closed
                ? `Los importes confirmados de ${formatPeriodName(month)} reemplazan las precargas de los rubros liquidados en EERR (distribuidos de lunes a sábado hasta la fecha de corte) y excluyen los pagos vinculados para no duplicar gasto.`
                : `Mientras el período esté en borrador, el EERR continúa usando precargas o movimientos de caja. Al confirmar, se devengan estos costos exactos en ${formatPeriodName(month)}.`}
            </p>

            {/* EERR Rubros Breakdown */}
            <div className="mt-4 space-y-2.5 rounded-2xl bg-slate-900 p-4 text-white">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Rubro Sueldos (Mensuales + SAC + Cargas netas)</span>
                <span className="font-bold tabular-nums">{formatArs(eerrSueldos)}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Rubro Eventuales (Personal eventual)</span>
                <span className="font-bold tabular-nums">{formatArs(eerrEventuales)}</span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-700 pt-2.5 text-sm">
                <span className="font-semibold text-brand-300">Total devengado EERR</span>
                <span className="text-lg font-bold tabular-nums">{formatArs(eerrGrandTotal)}</span>
              </div>
            </div>

            {/* Pre-closure checklist */}
            <div className="mt-4 space-y-2 text-xs">
              <p className="font-bold uppercase tracking-wider text-slate-400">Control previo al cierre</p>
              <div className="flex items-center gap-2">
                {lines.length > 0 ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                )}
                <span className="text-slate-700 dark:text-slate-300">
                  {lines.length > 0
                    ? `${lines.filter((l) => !isCharge(l)).length} personas y ${chargeLines.length} cargas registradas`
                    : 'Todavía no hay filas en la nómina'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {!withholdingMismatch ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" />
                )}
                <span className={withholdingMismatch ? 'font-semibold text-rose-600' : 'text-slate-700 dark:text-slate-300'}>
                  {withholdingMismatch
                    ? 'Las retenciones incluidas en cargas superan las retenciones de nómina'
                    : 'Retenciones y cargas sociales consistentes'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {unlinkedCount === 0 ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
                  )}
                  <span className="text-slate-700 dark:text-slate-300">
                    {unlinkedCount === 0
                      ? 'Todos los pagos de personal del período están vinculados'
                      : `${unlinkedCount} ${unlinkedCount === 1 ? 'pago' : 'pagos'} de personal sin vincular`}
                  </span>
                </div>
                {unlinkedCount > 0 && (
                  <button
                    type="button"
                    onClick={onGoToPayments}
                    className="shrink-0 font-semibold text-brand-600 hover:underline"
                  >
                    Revisar
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 bg-slate-50/70 px-5 py-4 dark:border-slate-800 dark:bg-slate-800/40">
            <a
              href="/admin/finanzas/eerr/sistema"
              className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline dark:text-brand-400"
            >
              Abrir EERR Sistema
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              disabled={busy || (!closed && (!lines.length || withholdingMismatch))}
              onClick={onRequestCloseOrReopen}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold shadow-xs transition disabled:opacity-50 ${
                closed
                  ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  : 'bg-brand-600 text-white hover:bg-brand-700'
              }`}
            >
              {closed ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              {closed ? 'Reabrir período' : 'Confirmar período en EERR'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
