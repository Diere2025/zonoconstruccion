'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calculator,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  MessageSquare,
  Package,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  AGREEMENT_SUGGESTIONS,
  AREA_SUGGESTIONS,
  buildLiquidationMessage,
  calculate,
  cents,
  formatArs,
  formatDateDDMMYYYY,
  formatPeriodName,
  newLine,
  type Line,
  type LineStatus,
  type Payment,
  type Person,
  type WithdrawalInstallment,
} from '@/lib/payroll';

type DrawerTab = 'calc' | 'payments' | 'whatsapp';

type Props = {
  month: string;
  initial?: Line;
  initialTab?: DrawerTab;
  closed: boolean;
  busy: boolean;
  error: string;
  people: Person[];
  existingLines: Line[];
  recentProfiles: Record<string, Line>;
  payments: Payment[];
  withdrawals: WithdrawalInstallment[];
  onClose: () => void;
  onSave: (line: Line) => void;
  onRemove: (line: Line) => void;
  onRegisterPayment: (line: Line) => void;
};

const MOVEMENT_LABELS: Record<string, string> = {
  salary: 'Sueldo',
  temporary: 'Eventual',
  advance: 'Adelanto',
  agreement: 'Acuerdo',
};

const inputBase =
  'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 transition focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:bg-slate-50 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

function MoneyInput({
  label,
  value,
  onChange,
  disabled,
  prefix = '$',
  suffix,
  step = '0.01',
  hint,
  badge,
  badgeTone = 'neutral',
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  disabled: boolean;
  prefix?: string;
  suffix?: string;
  step?: string;
  hint?: string;
  badge?: string;
  badgeTone?: 'neutral' | 'positive' | 'negative' | 'warning';
}) {
  const toneClass =
    badgeTone === 'positive'
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
      : badgeTone === 'negative'
        ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
        : badgeTone === 'warning'
          ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{label}</label>
        {badge && (
          <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${toneClass}`}>
            {badge}
          </span>
        )}
      </div>
      <div className="relative flex items-center">
        {prefix && (
          <span className="pointer-events-none absolute left-3 text-xs font-semibold text-slate-400">
            {prefix}
          </span>
        )}
        <input
          type="number"
          min={0}
          step={step}
          disabled={disabled}
          placeholder="0"
          value={value === 0 ? '' : value}
          onChange={(e) => {
            const v = e.target.value === '' ? 0 : Number(e.target.value);
            if (Number.isFinite(v) && v >= 0) onChange(v);
          }}
          className={`${inputBase} tabular-nums ${prefix ? 'pl-7' : ''} ${suffix ? 'pr-12' : ''}`}
        />
        {suffix && (
          <span className="pointer-events-none absolute right-3 text-xs font-semibold text-slate-400">
            {suffix}
          </span>
        )}
      </div>
      {hint && <p className="text-[11px] text-slate-400 dark:text-slate-500">{hint}</p>}
    </div>
  );
}

export default function EmployeeDetailDrawer({
  month,
  initial,
  initialTab = 'calc',
  closed,
  busy,
  error,
  people,
  existingLines,
  recentProfiles,
  payments,
  withdrawals,
  onClose,
  onSave,
  onRemove,
  onRegisterPayment,
}: Props) {
  const [line, setLine] = useState<Line>(() =>
    initial ? { ...initial } : { ...newLine(undefined, 'Mensual'), key: '', name: '' },
  );
  const [tab, setTab] = useState<DrawerTab>(initialTab);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const availablePeople = useMemo(
    () => people.filter((p) => !existingLines.some((l) => l.key === p.id)),
    [people, existingLines],
  );

  const calc = useMemo(() => calculate(line), [line]);
  const empPayments = useMemo(
    () => (line.key ? payments.filter((p) => p.target === line.key) : []),
    [payments, line.key],
  );
  const paidCents = useMemo(
    () => empPayments.reduce((sum, p) => sum + cents(p.amount), 0),
    [empPayments],
  );
  const balanceCents = calc.due - paidCents;

  const empWithdrawals = useMemo(
    () => (line.key ? withdrawals.filter((w) => w.employee_id === line.key) : []),
    [withdrawals, line.key],
  );
  const totalWithdrawals = useMemo(
    () => empWithdrawals.reduce((sum, w) => sum + w.amount, 0),
    [empWithdrawals],
  );

  const breakdown = useMemo(
    () => Object.entries(calc.parts).filter(([, amount]) => amount !== 0),
    [calc.parts],
  );

  const whatsappMessage = useMemo(
    () => buildLiquidationMessage(line, formatPeriodName(month), paidCents),
    [line, month, paidCents],
  );

  const update = (patch: Partial<Line>) => setLine((prev) => ({ ...prev, ...patch }));

  const handleSelectPerson = (personId: string) => {
    const person = availablePeople.find((p) => p.id === personId);
    if (!person) {
      update({ key: '', name: '', base: 0 });
      return;
    }
    const recent = recentProfiles[person.id];
    if (recent) {
      update({
        key: person.id,
        name: person.full_name,
        base: recent.base,
        hours: recent.hours,
        attendance: recent.attendance,
        travel: recent.travel,
        fixed: recent.fixed,
        area: recent.area,
        agreement: recent.agreement,
        reserve: recent.reserve,
      });
    } else {
      update({
        key: person.id,
        name: person.full_name,
        base: Number(person.base_salary || 0),
        hours: 8,
        agreement: 'Fuera de Convenio',
      });
    }
  };

  const handleCopyWhatsapp = async () => {
    try {
      await navigator.clipboard.writeText(whatsappMessage);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // Clipboard blocked
    }
  };

  const hourly50 = Math.round(calc.hourly * 1.5);
  const hourly100 = Math.round(calc.hourly * 2);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={initial ? `Liquidación de ${initial.name}` : 'Agregar empleado a la liquidación'}
      className="fixed inset-0 z-[90] flex justify-end bg-slate-950/45 backdrop-blur-[2px]"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="flex h-full w-full max-w-5xl flex-col bg-slate-50 shadow-2xl dark:bg-slate-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand-600 dark:text-brand-400">
              <span>Liquidación mensual</span>
              <span>·</span>
              <span>{formatPeriodName(month)}</span>
            </div>
            <h2 className="mt-0.5 truncate text-xl font-bold text-slate-900 dark:text-white">
              {initial ? initial.name : line.name || 'Agregar empleado a la nómina'}
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {!closed && (
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
                {(
                  [
                    ['pending', 'Pendiente'],
                    ['review', 'Revisar'],
                    ['ok', 'OK'],
                  ] as const
                ).map(([st, label]) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => update({ status: st as LineStatus })}
                    className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                      (line.status ?? 'pending') === st
                        ? st === 'ok'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : st === 'review'
                            ? 'bg-amber-500 text-white shadow-xs'
                            : 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label="Cerrar panel"
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-50 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Sub-tabs */}
        {initial && (
          <div className="flex items-center gap-1 border-b border-slate-200 bg-white px-6 py-2 dark:border-slate-800 dark:bg-slate-900">
            {(
              [
                ['calc', 'Liquidación y novedades', Calculator],
                ['payments', `Pagos y retiros (${empPayments.length + empWithdrawals.length})`, CreditCard],
                ['whatsapp', 'Mensaje de liquidación', MessageSquare],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  tab === id
                    ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'calc' && (
            <div className="grid items-start gap-6 lg:grid-cols-[1fr_310px]">
              <fieldset disabled={busy || closed} className="min-w-0 space-y-5">
                {/* Employee Selector when adding new */}
                {!initial && (
                  <div className="rounded-2xl border border-brand-200 bg-brand-50/50 p-4 dark:border-brand-900 dark:bg-brand-950/30">
                    <label className="block text-xs font-bold uppercase tracking-wider text-brand-700 dark:text-brand-300">
                      Seleccioná el empleado del padrón
                    </label>
                    <select
                      required
                      value={line.key}
                      onChange={(e) => handleSelectPerson(e.target.value)}
                      className={`${inputBase} mt-2`}
                    >
                      <option value="">Elegir persona…</option>
                      {availablePeople.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.full_name}
                          {p.temporary ? ' · Eventual' : ''}
                          {p.base_salary > 0 ? ` · Base ${formatArs(cents(p.base_salary), { compact: true })}` : ''}
                        </option>
                      ))}
                    </select>
                    {availablePeople.length === 0 && (
                      <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                        Todos los empleados activos ya están cargados en este período. Si falta alguien, dalo de
                        alta desde el botón Personal.
                      </p>
                    )}
                  </div>
                )}

                {/* Card 1: Estructura Fija */}
                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      1. Estructura fija y puesto
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-500 tabular-nums dark:text-slate-400">
                      <span>Día: {formatArs(calc.daily)}</span>
                      <span>·</span>
                      <span>Hr normal: {formatArs(calc.hourly)}</span>
                      <span>·</span>
                      <span>50%: {formatArs(hourly50)}</span>
                      <span>·</span>
                      <span>100%: {formatArs(hourly100)}</span>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Área</label>
                      <input
                        list="payroll-areas-list"
                        maxLength={100}
                        placeholder="Ej. Logística"
                        value={line.area}
                        onChange={(e) => update({ area: e.target.value })}
                        className={`${inputBase} mt-1`}
                      />
                      <datalist id="payroll-areas-list">
                        {AREA_SUGGESTIONS.map((a) => (
                          <option key={a} value={a} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Convenio</label>
                      <input
                        list="payroll-agreements-list"
                        maxLength={100}
                        placeholder="Fuera de Convenio / Comercio"
                        value={line.agreement}
                        onChange={(e) => update({ agreement: e.target.value })}
                        className={`${inputBase} mt-1`}
                      />
                      <datalist id="payroll-agreements-list">
                        {AGREEMENT_SUGGESTIONS.map((a) => (
                          <option key={a} value={a} />
                        ))}
                      </datalist>
                    </div>

                    <div>
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Jornada diaria
                        </label>
                        <div className="flex gap-1">
                          {[4, 6, 8].map((h) => (
                            <button
                              key={h}
                              type="button"
                              disabled={closed || busy}
                              onClick={() => update({ hours: h })}
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold transition ${
                                line.hours === h
                                  ? 'bg-brand-600 text-white'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {h}h
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="relative mt-1 flex items-center">
                        <input
                          type="number"
                          min={0.5}
                          max={24}
                          step="0.5"
                          value={line.hours || ''}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            if (Number.isFinite(v) && v >= 0) update({ hours: v });
                          }}
                          className={`${inputBase} pr-10 tabular-nums`}
                        />
                        <span className="pointer-events-none absolute right-3 text-xs font-semibold text-slate-400">
                          hs
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <MoneyInput
                      label="Sueldo básico"
                      value={line.base}
                      onChange={(n) => update({ base: n })}
                      disabled={closed || busy}
                    />
                    <MoneyInput
                      label="Presentismo"
                      value={line.attendance}
                      onChange={(n) => update({ attendance: n })}
                      disabled={closed || busy}
                      badge={
                        line.attendance > 0
                          ? line.absent > 0
                            ? 'Perdido'
                            : 'Aplica ✓'
                          : undefined
                      }
                      badgeTone={line.absent > 0 ? 'negative' : 'positive'}
                    />
                    <MoneyInput
                      label="Viáticos"
                      value={line.travel}
                      onChange={(n) => update({ travel: n })}
                      disabled={closed || busy}
                    />
                    <MoneyInput
                      label="Extra fijo"
                      value={line.fixed}
                      onChange={(n) => update({ fixed: n })}
                      disabled={closed || busy}
                    />
                  </div>
                </div>

                {/* Card 2: Asistencia, Horas Extra y Feriados */}
                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      2. Asistencia, horas extra, feriados y vacaciones
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        line.absent > 0
                          ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                      }`}
                    >
                      {line.absent > 0
                        ? `Con ausencias (${line.absent} d) · Sin presentismo`
                        : 'Presentismo perfecto ✓'}
                    </span>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <MoneyInput
                      label="Ausencias"
                      prefix=""
                      suffix="días"
                      step="0.5"
                      value={line.absent}
                      onChange={(n) => update({ absent: n })}
                      disabled={closed || busy}
                      badge={calc.parts['Ausencias'] ? formatArs(calc.parts['Ausencias']) : undefined}
                      badgeTone="negative"
                      hint="Descuenta Básico / 30 por día y quita presentismo."
                    />
                    <MoneyInput
                      label="Horas extra al 50%"
                      prefix=""
                      suffix="hs"
                      step="0.5"
                      value={line.overtime50}
                      onChange={(n) => update({ overtime50: n })}
                      disabled={closed || busy}
                      badge={calc.parts['Extras 50 %'] ? `+${formatArs(calc.parts['Extras 50 %'])}` : undefined}
                      badgeTone="positive"
                    />
                    <MoneyInput
                      label="Horas extra al 100%"
                      prefix=""
                      suffix="hs"
                      step="0.5"
                      value={line.overtime100}
                      onChange={(n) => update({ overtime100: n })}
                      disabled={closed || busy}
                      badge={calc.parts['Extras 100 %'] ? `+${formatArs(calc.parts['Extras 100 %'])}` : undefined}
                      badgeTone="positive"
                    />
                    <MoneyInput
                      label="Feriados trabajados"
                      prefix=""
                      suffix="días"
                      step="0.5"
                      value={line.holidays}
                      onChange={(n) => update({ holidays: n })}
                      disabled={closed || busy}
                      badge={calc.parts['Feriados'] ? `+${formatArs(calc.parts['Feriados'])}` : undefined}
                      badgeTone="positive"
                      hint="Suma (Básico + Presentismo) / 30 por día."
                    />
                    <MoneyInput
                      label="Días de vacaciones"
                      prefix=""
                      suffix="días"
                      step="1"
                      value={line.vacation}
                      onChange={(n) => update({ vacation: n })}
                      disabled={closed || busy}
                      badge={
                        calc.parts['Plus vacacional']
                          ? `+${formatArs(calc.parts['Plus vacacional'])}`
                          : undefined
                      }
                      badgeTone="positive"
                      hint="Calcula el plus vacacional (base 25 vs base 30)."
                    />
                  </div>
                </div>

                {/* Card 3: Premios, Productividad y Comisiones */}
                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
                    3. Productividad, premios y comisiones
                  </h3>
                  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    <MoneyInput
                      label="Productividad base"
                      value={line.productivity}
                      onChange={(n) => update({ productivity: n })}
                      disabled={closed || busy}
                      badge={
                        calc.parts['Productividad']
                          ? `${line.absent ? 'x1' : 'x2'} = ${formatArs(calc.parts['Productividad'])}`
                          : undefined
                      }
                      badgeTone="positive"
                      hint="Sin ausencias se duplica automáticamente."
                    />
                    <MoneyInput
                      label="Premios"
                      value={line.bonus}
                      onChange={(n) => update({ bonus: n })}
                      disabled={closed || busy}
                    />
                    <MoneyInput
                      label="Comisión directa ($)"
                      value={line.commission || 0}
                      onChange={(n) => update({ commission: n })}
                      disabled={closed || busy}
                      hint="Importe ya calculado (ej. vendedoras). Suma a la columna Comisiones."
                    />
                    <MoneyInput
                      label="Otros extras"
                      value={line.extra}
                      onChange={(n) => update({ extra: n })}
                      disabled={closed || busy}
                      hint="Adicionales puntuales o arrastres de saldo."
                    />
                    <MoneyInput
                      label="Facturación personal"
                      value={line.sales}
                      onChange={(n) => update({ sales: n })}
                      disabled={closed || busy}
                    />
                    <MoneyInput
                      label="Comisión (%)"
                      prefix=""
                      suffix="%"
                      step="0.01"
                      value={line.percent}
                      onChange={(n) => update({ percent: n })}
                      disabled={closed || busy}
                      badge={
                        calc.parts['Comisiones'] ? `+${formatArs(calc.parts['Comisiones'])}` : undefined
                      }
                      badgeTone="positive"
                    />
                  </div>
                </div>

                {/* Card 4: Descuentos, Retenciones y SAC */}
                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                  <h3 className="mb-4 text-sm font-bold text-slate-900 dark:text-white">
                    4. Descuentos, retenciones y aguinaldo (SAC)
                  </h3>

                  {empWithdrawals.length > 0 && (
                    <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/80 p-3.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-bold">
                          <Package className="h-4 w-4 text-amber-600" />
                          Retiros de mercadería con cuota en {formatPeriodName(month)}:{' '}
                          {formatArs(cents(totalWithdrawals))}
                        </div>
                        {!closed && (
                          <button
                            type="button"
                            onClick={() =>
                              update({
                                discount: Number((line.discount + totalWithdrawals).toFixed(2)),
                              })
                            }
                            className="rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700"
                          >
                            Sumar a descuentos
                          </button>
                        )}
                      </div>
                      <ul className="mt-2 space-y-1 text-[11px]">
                        {empWithdrawals.map((w) => (
                          <li key={`${w.order_id}-${w.number}`} className="flex justify-between">
                            <span>
                              {w.order_code || 'Retiro'} · Cuota #{w.number} (vence{' '}
                              {formatDateDDMMYYYY(w.expected_on)})
                            </span>
                            <span className="font-semibold tabular-nums">
                              {formatArs(cents(w.amount))}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <MoneyInput
                      label="Descuentos"
                      value={line.discount}
                      onChange={(n) => update({ discount: n })}
                      disabled={closed || busy}
                      hint="Retiros de mercadería u otros descuentos. Los adelantos de caja se restan automáticamente en Pagos."
                    />
                    <MoneyInput
                      label="Retenciones"
                      value={line.withholding}
                      onChange={(n) => update({ withholding: n })}
                      disabled={closed || busy}
                      hint="Reduce el neto en mano, pero se mantiene en el costo laboral de EERR."
                    />
                    <MoneyInput
                      label="SAC a pagar este mes"
                      value={line.sac}
                      onChange={(n) => update({ sac: n })}
                      disabled={closed || busy}
                      hint="Solo cargar en meses de pago de aguinaldo o liquidación final."
                    />
                    <MoneyInput
                      label="SAC sin provisionar (impacto EERR)"
                      value={line.sacExpense}
                      onChange={(n) => update({ sacExpense: n })}
                      disabled={closed || busy}
                      hint="Parte del SAC a pagar que NO había sido provisionada mes a mes."
                    />
                  </div>

                  <label className="mt-4 flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/60">
                    <div className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={line.reserve}
                        onChange={(e) => update({ reserve: e.target.checked })}
                        className="h-4 w-4 rounded accent-brand-600"
                      />
                      <div>
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          Provisionar 1/12 mensual de SAC en EERR
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Distribuye el costo del aguinaldo mes a mes sobre el neto.
                        </p>
                      </div>
                    </div>
                    <span className="font-bold text-slate-700 tabular-nums dark:text-slate-200">
                      {line.reserve ? `+${formatArs(calc.reserve)}` : formatArs(0)}
                    </span>
                  </label>
                </div>

                {/* Card 5: Observaciones */}
                <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                  <label className="block text-sm font-bold text-slate-900 dark:text-white">
                    Observaciones / Notas del período
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1000}
                    placeholder="Ej. Aumento al básico, acuerdo de vacaciones, detalle de extras…"
                    value={line.notes}
                    onChange={(e) => update({ notes: e.target.value })}
                    className="mt-2 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </fieldset>

              {/* Sticky Receipt Preview */}
              <aside className="rounded-2xl border border-slate-800 bg-slate-900 p-5 text-white shadow-lg lg:sticky lg:top-0">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-brand-300">
                      Recibo interno
                    </p>
                    <h3 className="text-sm font-bold text-white">Composición en ARS</h3>
                  </div>
                  <Calculator className="h-4 w-4 text-slate-400" />
                </div>

                <div className="mt-3 space-y-2 text-xs">
                  {breakdown.length === 0 ? (
                    <p className="py-3 text-center text-slate-400">Cargá importes para ver el desglose</p>
                  ) : (
                    breakdown.map(([label, amount]) => (
                      <div key={label} className="flex items-center justify-between gap-2">
                        <span className="text-slate-300">{label}</span>
                        <span
                          className={`font-medium tabular-nums ${
                            amount < 0 ? 'text-rose-300' : 'text-slate-100'
                          }`}
                        >
                          {formatArs(amount)}
                        </span>
                      </div>
                    ))
                  )}
                </div>

                <div className="mt-4 space-y-2 border-t border-slate-800 pt-3 text-xs">
                  <div className="flex justify-between text-slate-300">
                    <span>Neto mensual</span>
                    <span className="font-semibold tabular-nums text-white">{formatArs(calc.net)}</span>
                  </div>
                  {line.sac > 0 && (
                    <div className="flex justify-between text-sky-300">
                      <span>SAC a pagar</span>
                      <span className="font-semibold tabular-nums">{formatArs(cents(line.sac))}</span>
                    </div>
                  )}
                </div>

                <div className="mt-3 rounded-xl bg-white/5 p-3">
                  <p className="text-[11px] font-medium text-slate-400">Total a pagar</p>
                  <p className="mt-0.5 text-2xl font-bold tracking-tight text-white tabular-nums">
                    {formatArs(calc.due)}
                  </p>
                  {initial && (
                    <div className="mt-2 space-y-1 border-t border-white/10 pt-2 text-xs">
                      <div className="flex justify-between text-emerald-300">
                        <span>Abonado / adelantos</span>
                        <span className="font-semibold tabular-nums">{formatArs(paidCents)}</span>
                      </div>
                      <div className="flex justify-between font-bold">
                        <span className="text-slate-200">Saldo pendiente</span>
                        <span
                          className={`tabular-nums ${
                            balanceCents > 0
                              ? 'text-amber-300'
                              : balanceCents < 0
                                ? 'text-rose-300'
                                : 'text-emerald-300'
                          }`}
                        >
                          {balanceCents === 0 && calc.due > 0 ? 'Saldado' : formatArs(balanceCents)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="mt-3 space-y-1.5 border-t border-slate-800 pt-3 text-xs">
                  <div className="flex justify-between text-slate-400">
                    <span>Provisión SAC (1/12)</span>
                    <span className="tabular-nums">{formatArs(calc.reserve)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-brand-300">
                    <span>Costo mensual EERR</span>
                    <span className="tabular-nums">{formatArs(calc.cost)}</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopyWhatsapp()}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-700"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Mensaje copiado' : 'Copiar mensaje WhatsApp'}
                </button>
              </aside>
            </div>
          )}

          {/* PAYMENTS TAB */}
          {tab === 'payments' && initial && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap gap-6 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Total a pagar</p>
                    <p className="font-bold text-slate-900 tabular-nums dark:text-white">
                      {formatArs(calc.due)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Abonado</p>
                    <p className="font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                      {formatArs(paidCents)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Saldo restante</p>
                    <p
                      className={`font-bold tabular-nums ${
                        balanceCents > 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {balanceCents === 0 && calc.due > 0 ? 'Saldado' : formatArs(balanceCents)}
                    </p>
                  </div>
                </div>
                {balanceCents > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRegisterPayment(initial)}
                    className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
                  >
                    <Wallet className="h-4 w-4" />
                    Registrar pago / adelanto
                  </button>
                )}
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
                <div className="border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Movimientos aplicados ({empPayments.length})
                  </h3>
                </div>
                {empPayments.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">
                    Todavía no hay pagos ni adelantos aplicados a {initial.name} en {formatPeriodName(month)}.
                  </p>
                ) : (
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/50">
                      <tr>
                        <th className="px-4 py-2.5">Fecha</th>
                        <th className="px-4 py-2.5">Movimiento</th>
                        <th className="px-4 py-2.5">Cuenta</th>
                        <th className="px-4 py-2.5">Vínculo</th>
                        <th className="px-4 py-2.5 text-right">Importe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {empPayments.map((p) => (
                        <tr key={p.id}>
                          <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                            {formatDateDDMMYYYY(p.day)}
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-semibold text-slate-900 dark:text-white">{p.code}</span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span className="text-slate-700 dark:text-slate-300">
                              {MOVEMENT_LABELS[p.kind || ''] || p.concept || 'Pago'}
                            </span>
                            {p.kind && p.concept && (
                              <p className="text-xs text-slate-500">{p.concept}</p>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                            {p.account_name || '—'}
                          </td>
                          <td className="whitespace-nowrap px-4 py-3">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                p.manual
                                  ? 'bg-brand-50 text-brand-700'
                                  : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              {p.manual ? 'Manual' : 'Automático'}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatArs(cents(p.amount))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {empWithdrawals.length > 0 && (
                <div className="overflow-hidden rounded-2xl border border-amber-200 bg-white dark:border-amber-900 dark:bg-slate-900">
                  <div className="border-b border-amber-100 bg-amber-50/70 px-4 py-3 dark:border-amber-900 dark:bg-amber-950/30">
                    <h3 className="text-sm font-bold text-amber-900 dark:text-amber-200">
                      Retiros de mercadería del período ({empWithdrawals.length})
                    </h3>
                  </div>
                  <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/50">
                      <tr>
                        <th className="px-4 py-2.5">Código</th>
                        <th className="px-4 py-2.5">Cuota</th>
                        <th className="px-4 py-2.5">Vencimiento</th>
                        <th className="px-4 py-2.5 text-right">Importe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {empWithdrawals.map((w) => (
                        <tr key={`${w.order_id}-${w.number}`}>
                          <td className="px-4 py-3 font-semibold">{w.order_code || '—'}</td>
                          <td className="px-4 py-3">Cuota #{w.number}</td>
                          <td className="px-4 py-3 tabular-nums">{formatDateDDMMYYYY(w.expected_on)}</td>
                          <td className="px-4 py-3 text-right font-bold tabular-nums text-amber-800">
                            {formatArs(cents(w.amount))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* WHATSAPP MESSAGE TAB */}
          {tab === 'whatsapp' && initial && (
            <div className="mx-auto max-w-2xl space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Detalle listo para enviar al empleado
                    </h3>
                    <p className="text-xs text-slate-500">
                      Generado automáticamente con los conceptos activos de la liquidación.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyWhatsapp()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    {copied ? <CheckCircle2 className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copied ? 'Copiado' : 'Copiar texto'}
                  </button>
                </div>
                <pre className="mt-4 whitespace-pre-wrap rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-4 font-sans text-sm leading-relaxed text-slate-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-slate-100">
                  {whatsappMessage}
                </pre>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <footer className="border-t border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
          {error && (
            <div
              role="alert"
              className="mb-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              {initial && !closed && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onRemove(initial)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:hover:bg-rose-950/50"
                >
                  <Trash2 className="h-4 w-4" />
                  Quitar del mes
                </button>
              )}
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {closed ? 'Cerrar' : 'Cancelar'}
              </button>
              {!closed && (
                <button
                  type="button"
                  disabled={busy || !line.key}
                  onClick={() => onSave(line)}
                  className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-5 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-700 disabled:opacity-50"
                >
                  {busy ? 'Guardando…' : initial ? 'Guardar cambios' : 'Agregar a la nómina'}
                </button>
              )}
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
