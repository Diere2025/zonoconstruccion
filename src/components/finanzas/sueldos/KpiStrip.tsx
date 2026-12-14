'use client';

import { CheckCircle2, Clock, CreditCard, TrendingUp, Wallet } from 'lucide-react';
import { formatArs } from '@/lib/payroll';

type Props = {
  totalDue: number;
  monthlyDue: number;
  eventualDue: number;
  chargesDue: number;
  totalPaid: number;
  linkedPaymentsCount: number;
  pendingBalance: number;
  pendingPeopleCount: number;
  unlinkedCount: number;
  eerrSueldos: number;
  eerrEventuales: number;
  closed: boolean;
  onGoToPayments: () => void;
  onGoToEerr: () => void;
};

export default function KpiStrip({
  totalDue,
  monthlyDue,
  eventualDue,
  chargesDue,
  totalPaid,
  linkedPaymentsCount,
  pendingBalance,
  pendingPeopleCount,
  unlinkedCount,
  eerrSueldos,
  eerrEventuales,
  closed,
  onGoToPayments,
  onGoToEerr,
}: Props) {
  const paidPct = totalDue > 0 ? Math.min(100, Math.round((totalPaid / totalDue) * 100)) : 0;
  const eerrTotal = eerrSueldos + eerrEventuales;

  return (
    <section className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
      {/* 1. Total a Pagar */}
      <div className="card-enterprise p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total a pagar
          </span>
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
            <Wallet className="h-4 w-4" />
          </div>
        </div>
        <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 tabular-nums dark:text-white">
          {formatArs(totalDue)}
        </p>
        <div className="mt-2 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Mens. {formatArs(monthlyDue, { compact: true })}</span>
          {eventualDue > 0 && <span>· Event. {formatArs(eventualDue, { compact: true })}</span>}
          {chargesDue > 0 && <span>· Cargas {formatArs(chargesDue, { compact: true })}</span>}
        </div>
      </div>

      {/* 2. Abonado / Adelantos */}
      <button
        type="button"
        onClick={onGoToPayments}
        className="card-enterprise-hover p-4 text-left dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Abonado y adelantos
          </span>
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
            <CreditCard className="h-4 w-4" />
          </div>
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <p className="text-2xl font-bold tracking-tight text-emerald-700 tabular-nums dark:text-emerald-400">
            {formatArs(totalPaid)}
          </p>
          <span className="text-xs font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
            {paidPct}%
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${paidPct}%` }}
          />
        </div>
        <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
          {linkedPaymentsCount}{' '}
          {linkedPaymentsCount === 1 ? 'movimiento aplicado' : 'movimientos aplicados'}
        </p>
      </button>

      {/* 3. Saldo Pendiente */}
      <div className="card-enterprise p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Saldo pendiente
          </span>
          <div
            className={`flex h-8 w-8 items-center justify-center rounded-xl ${
              pendingBalance > 0
                ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400'
                : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400'
            }`}
          >
            {pendingBalance > 0 ? <Clock className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
          </div>
        </div>
        <p
          className={`mt-2 text-2xl font-bold tracking-tight tabular-nums ${
            pendingBalance > 0
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-emerald-700 dark:text-emerald-400'
          }`}
        >
          {pendingBalance === 0 && totalDue > 0 ? 'Saldado' : formatArs(pendingBalance)}
        </p>
        <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
          {pendingPeopleCount > 0
            ? `${pendingPeopleCount} ${pendingPeopleCount === 1 ? 'fila con saldo' : 'filas con saldo'}`
            : totalDue > 0
              ? 'Sin saldos por abonar'
              : 'Cargá la nómina para calcular'}
          {unlinkedCount > 0 && (
            <span className="font-semibold text-amber-700 dark:text-amber-400">
              {' '}
              · {unlinkedCount} sin vincular
            </span>
          )}
        </p>
      </div>

      {/* 4. Costo EERR */}
      <button
        type="button"
        onClick={onGoToEerr}
        className="group relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 p-4 text-left text-white shadow-sm transition hover:border-brand-500/60 hover:shadow-md dark:border-slate-700 dark:bg-slate-950"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Costo mensual EERR
          </span>
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-brand-300">
            <TrendingUp className="h-4 w-4" />
          </div>
        </div>
        <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums text-white">
          {formatArs(eerrTotal)}
        </p>
        <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
          <span className="text-slate-300">
            Sueldos {formatArs(eerrSueldos, { compact: true })}
            {eerrEventuales > 0 ? ` · Ev. ${formatArs(eerrEventuales, { compact: true })}` : ''}
          </span>
          <span
            className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
              closed
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'bg-amber-500/20 text-amber-300'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${closed ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            {closed ? 'Confirmado' : 'Borrador'}
          </span>
        </div>
      </button>
    </section>
  );
}
