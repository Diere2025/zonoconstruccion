'use client';

import { useEffect } from 'react';
import { ArrowRight, CheckCircle2, Scale, X } from 'lucide-react';
import { formatArs, formatPeriodName, type Line } from '@/lib/payroll';

type Props = {
  open: boolean;
  line: Line | null;
  balanceCents: number;
  currentMonth: string;
  nextMonth: string;
  busy: boolean;
  onRoundHere: () => void;
  onCarryToNext: () => void;
  onClose: () => void;
};

export default function SettleBalanceModal({
  open,
  line,
  balanceCents,
  currentMonth,
  nextMonth,
  busy,
  onRoundHere,
  onCarryToNext,
  onClose,
}: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onClose]);

  if (!open || !line || !balanceCents) return null;

  const absText = formatArs(Math.abs(balanceCents));
  const owedToEmployee = balanceCents > 0;
  const currentLabel = formatPeriodName(currentMonth);
  const nextLabel = formatPeriodName(nextMonth);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settle-balance-title"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <h3 id="settle-balance-title" className="text-base font-bold text-slate-900 dark:text-white">
                Saldar o trasladar saldo
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {line.name} · {currentLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 rounded-xl border border-slate-200/80 bg-slate-50 px-4 py-3 text-sm dark:border-slate-800 dark:bg-slate-800/60">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              {owedToEmployee ? 'Saldo pendiente a favor del empleado' : 'Saldo abonado de más (a favor de ZONO)'}
            </span>
            <span
              className={`text-base font-bold tabular-nums ${
                owedToEmployee ? 'text-amber-700 dark:text-amber-400' : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatArs(balanceCents)}
            </span>
          </div>
        </div>

        <div className="mt-4 space-y-2.5">
          {/* Option 1: Round & settle in current month */}
          <button
            type="button"
            disabled={busy}
            onClick={onRoundHere}
            className="group flex w-full items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-emerald-300 hover:bg-emerald-50/40 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-emerald-700"
          >
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Saldar por redondeo en {currentLabel}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Ajusta {owedToEmployee ? `Descuentos (+${absText})` : `Otros extras (+${absText})`} por redondeo
                de caja, marca la fila como <strong>OK</strong> y deja el saldo en <strong>Saldado</strong>.
              </p>
            </div>
          </button>

          {/* Option 2: Settle here and carry to next month */}
          <button
            type="button"
            disabled={busy}
            onClick={onCarryToNext}
            className="group flex w-full items-start gap-3 rounded-xl border border-brand-200 bg-brand-50/30 p-3.5 text-left transition hover:border-brand-400 hover:bg-brand-50/70 disabled:opacity-50 dark:border-brand-900 dark:bg-brand-950/20"
          >
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300">
              <ArrowRight className="h-4 w-4" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Saldar {currentLabel} y trasladar {absText} a {nextLabel}
              </p>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Deja {currentLabel} en <strong>Saldado</strong> y suma automáticamente{' '}
                <strong>
                  {owedToEmployee ? `+${absText} en Otros extras` : `-${absText} en Descuentos`}
                </strong>{' '}
                en la liquidación de {nextLabel}.
              </p>
            </div>
          </button>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Cancelar
          </button>
        </div>
      </div>
    </div>
  );
}
