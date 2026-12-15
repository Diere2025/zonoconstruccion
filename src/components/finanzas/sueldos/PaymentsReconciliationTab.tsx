'use client';

import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Link2,
  Package,
  Plus,
  Search,
  Unlink,
} from 'lucide-react';
import {
  cents,
  charges,
  formatArs,
  formatDateDDMMYYYY,
  formatPeriodName,
  isCharge,
  MONTH_NAMES,
  type Line,
  type Payment,
  type Person,
  type WithdrawalInstallment,
} from '@/lib/payroll';

const MOVEMENT_LABELS: Record<string, string> = {
  salary: 'Sueldo',
  temporary: 'Eventual',
  advance: 'Adelanto',
  agreement: 'Acuerdo',
};

function shiftMonth(month: string, delta: number) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

function normalize(s: string) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

type Props = {
  month: string;
  cashMonth: string;
  busy: boolean;
  lines: Line[];
  people: Person[];
  payments: Payment[];
  withdrawals: WithdrawalInstallment[];
  stale: { transaction_id: string; target: string }[];
  onChangeCashMonth: (m: string) => void;
  onLinkPayment: (payment: Payment, target: string) => void;
  onUnlinkPayment: (transactionId: string, label: string) => void;
  onRegisterNewPayment: () => void;
};

export default function PaymentsReconciliationTab({
  month,
  cashMonth,
  busy,
  lines,
  people,
  payments,
  withdrawals,
  stale,
  onChangeCashMonth,
  onLinkPayment,
  onUnlinkPayment,
  onRegisterNewPayment,
}: Props) {
  const [query, setQuery] = useState('');
  const [includeOther, setIncludeOther] = useState(false);
  const [personFilter, setPersonFilter] = useState('all');
  const [targets, setTargets] = useState<Record<string, string>>({});

  const lineByKey = useMemo(() => new Map(lines.map((l) => [l.key, l])), [lines]);
  const personById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const compatibleTargetsFor = (p: Payment) => {
    const existingPeople = lines
      .filter((l) => !isCharge(l) && (!p.employee_id || l.key === p.employee_id) && p.payroll)
      .map((l) => ({ key: l.key, label: `${l.name} (${l.kind})`, group: 'people' as const }));

    const chargeOptions = p.employee_id
      ? []
      : charges.map((c) => {
          const exists = lineByKey.has(c);
          return {
            key: c,
            label: exists ? `${c} (Carga)` : `${c} (Carga · se creará)`,
            group: 'charges' as const,
          };
        });

    return { people: existingPeople, charges: chargeOptions, total: existingPeople.length + chargeOptions.length };
  };

  // Suggest automatic target based on employee_id or name/charge match in concept!
  const suggestedTargetFor = (p: Payment): string => {
    if (targets[p.id]) return targets[p.id];
    const compatible = compatibleTargetsFor(p);
    if (p.employee_id && compatible.people.some((o) => o.key === p.employee_id)) return p.employee_id;
    const conceptNorm = normalize(p.concept || '');
    if (conceptNorm) {
      if (/\b(f931|f\.?931|suss|afip)\b/.test(conceptNorm)) return 'SUSS';
      if (/\bautonom/.test(conceptNorm)) return 'Autónomos';
      if (/\b(prepaga|medicus|osde|swiss|galeno|obra social)\b/.test(conceptNorm)) return 'Prepaga';
      if (/\b(sindicato|faecys|osecac|art)\b/.test(conceptNorm)) return 'Otras cargas';
      const matched = lines.find((l) => {
        if (isCharge(l) || !p.payroll) return false;
        const tokens = normalize(l.name)
          .split(/[\s,]+/)
          .filter((t) => t.length >= 4);
        return tokens.some((token) => conceptNorm.includes(token));
      });
      if (matched) return matched.key;
    }
    return '';
  };

  const filteredPayments = useMemo(() => {
    const q = normalize(query.trim());
    return payments.filter((p) => {
      if (!p.target && !p.payroll && !includeOther) return false;
      if (personFilter !== 'all' && p.target !== personFilter && p.employee_id !== personFilter) {
        return false;
      }
      if (q) {
        const hay = normalize(
          [
            p.code,
            p.concept,
            p.account_name,
            p.category,
            lineByKey.get(p.target ?? '')?.name,
            personById.get(p.employee_id ?? '')?.full_name,
          ].join(' '),
        );
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [payments, includeOther, personFilter, query, lineByKey, personById]);

  const unlinkedPayments = useMemo(
    () => filteredPayments.filter((p) => !p.target),
    [filteredPayments],
  );
  const linkedPayments = useMemo(
    () => filteredPayments.filter((p) => Boolean(p.target)),
    [filteredPayments],
  );

  const cashYear = Number(cashMonth.slice(0, 4));
  const currentYear = new Date().getFullYear();

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <section className="card-enterprise p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Código, concepto, persona o cuenta…"
                className="h-9 w-60 rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm focus:border-brand-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <select
              aria-label="Filtrar por fila de liquidación"
              value={personFilter}
              onChange={(e) => setPersonFilter(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Todas las personas y cargas</option>
              {lines.map((l) => (
                <option key={l.key} value={l.key}>
                  {l.name}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800">
              <span className="font-semibold text-slate-500">Caja:</span>
              <button
                type="button"
                disabled={busy || cashMonth === '2020-01'}
                onClick={() => onChangeCashMonth(shiftMonth(cashMonth, -1))}
                aria-label="Mes de caja anterior"
                className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-slate-900 disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <select
                aria-label="Mes de caja"
                value={cashMonth.slice(5)}
                onChange={(e) => onChangeCashMonth(cashMonth.slice(0, 5) + e.target.value)}
                className="bg-transparent font-bold text-slate-800 focus:outline-none dark:text-white"
              >
                {MONTH_NAMES.map((name, i) => (
                  <option key={name} value={String(i + 1).padStart(2, '0')}>
                    {name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Año de caja"
                value={cashYear}
                onChange={(e) => onChangeCashMonth(e.target.value + cashMonth.slice(4))}
                className="bg-transparent font-bold text-slate-800 focus:outline-none dark:text-white"
              >
                {Array.from({ length: Math.max(currentYear + 2, cashYear) - 2019 }, (_, i) => (
                  <option key={2020 + i} value={2020 + i}>
                    {2020 + i}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={busy || cashMonth === '2099-12'}
                onClick={() => onChangeCashMonth(shiftMonth(cashMonth, 1))}
                aria-label="Mes de caja siguiente"
                className="rounded-md p-1 text-slate-500 hover:bg-white hover:text-slate-900 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/admin/finanzas"
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Ir a Movimientos
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              disabled={busy}
              onClick={onRegisterNewPayment}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Registrar pago al personal
            </button>
          </div>
        </div>

        <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
          <input
            type="checkbox"
            checked={includeOther}
            onChange={(e) => setIncludeOther(e.target.checked)}
            className="h-4 w-4 rounded accent-brand-600"
          />
          Incluir egresos de <strong>Impuestos</strong>, <strong>IIGG</strong> y{' '}
          <strong>Gastos Operativos</strong> para vincular a cargas sociales (SUSS, Autónomos, Prepaga, Otras cargas)
        </label>
      </section>

      {/* Stale links notice */}
      {stale.length > 0 && (
        <div className="space-y-2">
          {stale.map((s) => (
            <div
              key={s.transaction_id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Un pago vinculado a <strong>{lineByKey.get(s.target)?.name ?? 'una fila'}</strong> fue
                  modificado o anulado en caja y ya no descuenta saldo.
                </span>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => onUnlinkPayment(s.transaction_id, 'vínculo obsoleto')}
                className="font-bold underline hover:text-amber-950"
              >
                Limpiar vínculo anterior
              </button>
            </div>
          ))}
        </div>
      )}

      {/* 1. Pendientes de vincular */}
      {unlinkedPayments.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-amber-200 bg-white shadow-xs dark:border-amber-900/70 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-100 bg-amber-50/70 px-4 py-3 dark:border-amber-900/60 dark:bg-amber-950/30">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <h3 className="text-sm font-bold text-amber-950 dark:text-amber-200">
                Movimientos pendientes de vincular ({unlinkedPayments.length})
              </h3>
            </div>
            <p className="text-xs text-amber-800 dark:text-amber-300">
              Elegí a qué persona o carga de {formatPeriodName(month)} corresponde cada egreso.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/50">
                <tr>
                  <th className="px-4 py-2.5">Fecha</th>
                  <th className="px-4 py-2.5">Movimiento y concepto</th>
                  <th className="px-4 py-2.5">Cuenta</th>
                  <th className="px-4 py-2.5 text-right">Importe</th>
                  <th className="px-4 py-2.5 text-right">Vincular a {formatPeriodName(month)}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {unlinkedPayments.map((p) => {
                  const options = compatibleTargetsFor(p);
                  const chosen = suggestedTargetFor(p);
                  return (
                    <tr key={p.id} className="hover:bg-amber-50/30 dark:hover:bg-slate-800/40">
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-700 dark:text-slate-300">
                        {formatDateDDMMYYYY(p.day)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-slate-900 dark:text-white">{p.code}</span>
                          {p.category && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                              {p.category}
                            </span>
                          )}
                          {p.kind && (
                            <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700">
                              {MOVEMENT_LABELS[p.kind] || p.kind}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                          {personById.get(p.employee_id ?? '')?.full_name
                            ? `${personById.get(p.employee_id ?? '')?.full_name} · `
                            : ''}
                          {p.concept || 'Sin concepto'}
                        </p>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                        {p.account_name || '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums text-slate-900 dark:text-white">
                        {formatArs(cents(p.amount))}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {options.total > 0 ? (
                          <div className="inline-flex items-center gap-2">
                            <select
                              aria-label={`Destino para ${p.code}`}
                              value={chosen}
                              onChange={(e) => setTargets((prev) => ({ ...prev, [p.id]: e.target.value }))}
                              className="h-8 w-56 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-800 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                            >
                              <option value="">Elegir persona o carga…</option>
                              {options.people.length > 0 && (
                                <optgroup label="Personal">
                                  {options.people.map((o) => (
                                    <option key={o.key} value={o.key}>
                                      {o.label}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                              {options.charges.length > 0 && (
                                <optgroup label="Cargas sociales">
                                  {options.charges.map((o) => (
                                    <option key={o.key} value={o.key}>
                                      {o.label}
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </select>
                            <button
                              type="button"
                              disabled={busy || !chosen}
                              onClick={() => onLinkPayment(p, chosen)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-3 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                            >
                              <Link2 className="h-3.5 w-3.5" />
                              Vincular
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            Primero agregá la fila en Liquidación / Cargas
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 2. Pagos aplicados al período */}
      <section className="card-enterprise overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Pagos y adelantos aplicados a {formatPeriodName(month)} ({linkedPayments.length})
            </h3>
          </div>
          <span className="text-xs font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
            Total aplicado: {formatArs(linkedPayments.reduce((s, p) => s + cents(p.amount), 0))}
          </span>
        </div>

        {linkedPayments.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            No hay movimientos aplicados que coincidan con los filtros actuales.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/50">
                <tr>
                  <th className="px-4 py-2.5">Fecha de caja</th>
                  <th className="px-4 py-2.5">Movimiento</th>
                  <th className="px-4 py-2.5">Cuenta</th>
                  <th className="px-4 py-2.5">Aplicado a</th>
                  <th className="px-4 py-2.5 text-right">Importe</th>
                  <th className="px-4 py-2.5 text-right">Vínculo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {linkedPayments.map((p) => {
                  const targetLine = lineByKey.get(p.target ?? '');
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="whitespace-nowrap px-4 py-3 tabular-nums text-slate-700 dark:text-slate-300">
                        {formatDateDDMMYYYY(p.day)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900 dark:text-white">{p.code}</span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            {MOVEMENT_LABELS[p.kind || ''] || p.category || 'Pago'}
                          </span>
                        </div>
                        {p.concept && (
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{p.concept}</p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                        {p.account_name || '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-semibold text-slate-800 dark:text-slate-200">
                        {targetLine?.name ?? '—'}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatArs(cents(p.amount))}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {p.manual ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              onUnlinkPayment(
                                p.id,
                                `${p.code} (${formatArs(cents(p.amount))}) de ${targetLine?.name ?? ''}`,
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300"
                          >
                            <Unlink className="h-3 w-3" />
                            Desvincular
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                            Automático
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 3. Retiros de Mercadería del período */}
      {withdrawals.length > 0 && (
        <section className="card-enterprise overflow-hidden dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-amber-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Retiros de mercadería con cuota en {formatPeriodName(month)} ({withdrawals.length})
              </h3>
            </div>
            <span className="text-xs font-bold text-amber-700 tabular-nums">
              Total cuotas: {formatArs(withdrawals.reduce((s, w) => s + cents(w.amount), 0))}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/50">
                <tr>
                  <th className="px-4 py-2.5">Empleado</th>
                  <th className="px-4 py-2.5">Código de retiro</th>
                  <th className="px-4 py-2.5">Cuota</th>
                  <th className="px-4 py-2.5">Fecha prevista</th>
                  <th className="px-4 py-2.5 text-right">Importe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {withdrawals.map((w) => {
                  const empName =
                    lineByKey.get(w.employee_id)?.name ??
                    personById.get(w.employee_id)?.full_name ??
                    'Empleado';
                  return (
                    <tr key={`${w.order_id}-${w.number}`}>
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{empName}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                        {w.order_code || '—'}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        Cuota #{w.number} ({w.cadence === 'weekly' ? 'Semanal' : 'Mensual'})
                      </td>
                      <td className="px-4 py-3 tabular-nums text-slate-600 dark:text-slate-300">
                        {formatDateDDMMYYYY(w.expected_on)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums text-amber-700">
                        {formatArs(cents(w.amount))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
