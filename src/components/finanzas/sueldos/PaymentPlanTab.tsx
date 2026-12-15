'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Pencil,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { createAuthenticatedRequester } from '@/lib/authenticatedRequest';
import { localToday } from '@/lib/eerrNative/model';
import {
  calculate,
  cents,
  formatArs,
  formatDateDDMMYYYY,
  formatPeriodName,
  formatPeriodShort,
  isCharge,
  MONTH_NAMES,
  type Line,
  type Payment,
} from '@/lib/payroll';

const request = createAuthenticatedRequester(supabase);
const planEndpoint = '/api/admin/finanzas/sueldos/plan';

export type PlanningFund = {
  id: string;
  name: string;
  kind: 'cash' | 'personal' | 'company' | 'other';
  currency: string;
};

export type PlannedOrder = {
  id: string;
  fund_id: string;
  fund_name: string;
  fund_kind: string;
  title: string;
  amount: number;
  realized_amount: number;
  closed_amount: number;
  remaining_amount: number;
  scheduled_date: string;
  status: string;
  notes: string;
  employee_id: string | null;
  target_key: string;
  version: number;
};

const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

function formatDateWithWeekday(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || 'Sin fecha';
  const d = new Date(iso + 'T12:00:00Z');
  return `${WEEKDAYS[d.getUTCDay()]} ${formatDateDDMMYYYY(iso)}`;
}

type Props = {
  month: string;
  lines: Line[];
  payments: Payment[];
  refreshSignal: number;
  onExecuteOrder: (order: PlannedOrder, line: Line | undefined) => void;
};

export default function PaymentPlanTab({
  month,
  lines,
  payments,
  refreshSignal,
  onExecuteOrder,
}: Props) {
  const [funds, setFunds] = useState<PlanningFund[]>([]);
  const [items, setItems] = useState<PlannedOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copiedDate, setCopiedDate] = useState<string | null>(null);
  const [showExecuted, setShowExecuted] = useState(false);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<PlannedOrder | null>(null);
  const [formTargetKey, setFormTargetKey] = useState('');
  const [formFundId, setFormFundId] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formDate, setFormDate] = useState(() => localToday());
  const [formNotes, setFormNotes] = useState('');

  const loadPlan = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const res: { funds: PlanningFund[]; items: PlannedOrder[] } = await request(
        `${planEndpoint}?month=${month}`,
        { method: 'GET' },
      );
      setFunds(res.funds ?? []);
      setItems(res.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el plan de pagos.');
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    void loadPlan();
  }, [loadPlan, refreshSignal]);

  const lineByKey = useMemo(() => new Map(lines.map((l) => [l.key, l])), [lines]);

  // Pending balance & scheduled totals per person/charge
  const personBalances = useMemo(() => {
    return lines
      .map((line) => {
        const calc = calculate(line);
        const paid = payments
          .filter((p) => p.target === line.key)
          .reduce((s, p) => s + cents(p.amount), 0);
        const balance = calc.due - paid;
        const scheduled = items
          .filter((it) => it.target_key === line.key && it.remaining_amount > 0)
          .reduce((s, it) => s + cents(it.remaining_amount), 0);
        return {
          line,
          due: calc.due,
          paid,
          balance,
          scheduled,
          unscheduled: Math.max(0, balance - scheduled),
        };
      })
      .filter((r) => r.balance > 0 || r.scheduled > 0)
      .sort((a, b) => b.unscheduled - a.unscheduled || b.balance - a.balance);
  }, [lines, payments, items]);

  const activeItems = useMemo(
    () => items.filter((it) => showExecuted || it.remaining_amount > 0),
    [items, showExecuted],
  );

  const groupedByDate = useMemo(() => {
    const map = new Map<
      string,
      {
        date: string;
        orders: PlannedOrder[];
        total: number;
        cashTotal: number;
        transferTotal: number;
      }
    >();
    for (const order of activeItems) {
      const key = order.scheduled_date || 'sin-fecha';
      const g = map.get(key) ?? { date: key, orders: [], total: 0, cashTotal: 0, transferTotal: 0 };
      const amt = cents(order.remaining_amount > 0 ? order.remaining_amount : order.amount);
      g.orders.push(order);
      g.total += amt;
      if (order.fund_kind === 'cash') g.cashTotal += amt;
      else g.transferTotal += amt;
      map.set(key, g);
    }
    return [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
  }, [activeItems]);

  const summary = useMemo(() => {
    const pendingItems = items.filter((it) => it.remaining_amount > 0);
    const totalScheduled = pendingItems.reduce((s, it) => s + cents(it.remaining_amount), 0);
    const cashScheduled = pendingItems
      .filter((it) => it.fund_kind === 'cash')
      .reduce((s, it) => s + cents(it.remaining_amount), 0);
    const transferScheduled = totalScheduled - cashScheduled;
    const totalPendingBalance = personBalances.reduce((s, r) => s + Math.max(0, r.balance), 0);
    const executedCount = items.filter((it) => it.remaining_amount <= 0).length;
    return {
      totalScheduled,
      cashScheduled,
      transferScheduled,
      totalPendingBalance,
      pendingCount: pendingItems.length,
      executedCount,
    };
  }, [items, personBalances]);

  const openCreateModal = (presetLine?: Line, presetAmountCents?: number) => {
    setEditingOrder(null);
    setFormTargetKey(presetLine?.key ?? '');
    const defaultFund = funds.find((f) => f.kind === 'company') ?? funds[0];
    setFormFundId(defaultFund?.id ?? '');
    setFormAmount(presetAmountCents && presetAmountCents > 0 ? (presetAmountCents / 100).toFixed(2) : '');
    setFormDate(localToday());
    setFormNotes('');
    setError('');
    setModalOpen(true);
  };

  const openEditModal = (order: PlannedOrder) => {
    setEditingOrder(order);
    setFormTargetKey(order.target_key);
    setFormFundId(order.fund_id);
    setFormAmount(String(order.amount));
    setFormDate(order.scheduled_date || localToday());
    setFormNotes(order.notes);
    setError('');
    setModalOpen(true);
  };

  const handleSaveOrder = async () => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      const targetLine = lineByKey.get(formTargetKey);
      if (editingOrder) {
        await request(planEndpoint, {
          method: 'POST',
          body: JSON.stringify({
            action: 'update',
            month,
            id: editingOrder.id,
            fund_id: formFundId,
            amount: Number(formAmount),
            scheduled_date: formDate,
            notes: formNotes,
          }),
        });
      } else {
        if (!targetLine) throw new Error('Seleccioná una persona o carga.');
        await request(planEndpoint, {
          method: 'POST',
          body: JSON.stringify({
            action: 'create',
            month,
            fund_id: formFundId,
            target_key: targetLine.key,
            target_name: targetLine.name,
            employee_id: isCharge(targetLine) ? null : targetLine.key,
            amount: Number(formAmount),
            scheduled_date: formDate,
            notes: formNotes,
          }),
        });
      }
      setModalOpen(false);
      await loadPlan();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar la orden.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrder = async (order: PlannedOrder) => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await request(planEndpoint, {
        method: 'POST',
        body: JSON.stringify({ action: 'cancel', month, id: order.id }),
      });
      await loadPlan();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cancelar la orden.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyDayOrder = async (group: (typeof groupedByDate)[number]) => {
    const cashRows = group.orders.filter((o) => o.fund_kind === 'cash');
    const transferRows = group.orders.filter((o) => o.fund_kind !== 'cash');
    const out: string[] = [
      `Orden de pagos Sueldos ${formatPeriodShort(month)} · ${formatDateWithWeekday(group.date)}`,
    ];
    if (cashRows.length > 0) {
      out.push(`EFECTIVO (${formatArs(group.cashTotal)}):`);
      for (const o of cashRows) {
        const name = lineByKey.get(o.target_key)?.name ?? o.title;
        out.push(`- ${name}: ${formatArs(cents(o.amount))}${o.notes ? ` (${o.notes})` : ''}`);
      }
    }
    if (transferRows.length > 0) {
      out.push(`TRANSFERENCIA (${formatArs(group.transferTotal)}):`);
      for (const o of transferRows) {
        const name = lineByKey.get(o.target_key)?.name ?? o.title;
        out.push(`- ${name}: ${formatArs(cents(o.amount))}${o.notes ? ` (${o.notes})` : ''}`);
      }
    }
    out.push(`TOTAL DEL DÍA: ${formatArs(group.total)}`);
    try {
      await navigator.clipboard.writeText(out.join('\n'));
      setCopiedDate(group.date);
      window.setTimeout(() => setCopiedDate((c) => (c === group.date ? null : c)), 2200);
    } catch {
      // ignore
    }
  };

  const dateYear = Number(formDate.slice(0, 4)) || new Date().getFullYear();
  const dateMonth = formDate.slice(5, 7) || '01';
  const dateDay = formDate.slice(8, 10) || '01';
  const daysInFormMonth = new Date(Date.UTC(dateYear, Number(dateMonth), 0)).getUTCDate();

  return (
    <div className="space-y-5">
      {/* KPI strip for Payment Plan */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card-enterprise p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Programado pendiente</p>
          <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums dark:text-white">
            {formatArs(summary.totalScheduled)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {summary.pendingCount} {summary.pendingCount === 1 ? 'orden activa' : 'órdenes activas'}
            {summary.executedCount > 0 ? ` · ${summary.executedCount} ejecutadas` : ''}
          </p>
        </div>
        <div className="card-enterprise p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Efectivo programado</p>
          <p className="mt-1 text-xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
            {formatArs(summary.cashScheduled)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">Fondo Efectivo (Planificación)</p>
        </div>
        <div className="card-enterprise p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Transferencias programadas</p>
          <p className="mt-1 text-xl font-bold text-brand-700 tabular-nums dark:text-brand-400">
            {formatArs(summary.transferScheduled)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">Cuentas ZONO / Personales</p>
        </div>
        <div className="card-enterprise p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Saldo total del mes</p>
          <p className="mt-1 text-xl font-bold text-amber-700 tabular-nums dark:text-amber-400">
            {formatArs(summary.totalPendingBalance)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">Sincronizado con Planificación de Pagos</p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-800"
        >
          {error}
        </div>
      )}

      {/* Main Orders Board grouped by Date */}
      <section className="card-enterprise overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-4 dark:border-slate-800">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <CalendarClock className="h-4 w-4 text-brand-600" />
              Órdenes de pago programadas · {formatPeriodName(month)}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Cada orden impacta también en <strong>Planificación de Pagos</strong>. Tocá{' '}
              <strong>Ejecutar pago</strong> el día previsto para registrar el movimiento real y vincularlo en 1
              clic.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {summary.executedCount > 0 && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={showExecuted}
                  onChange={(e) => setShowExecuted(e.target.checked)}
                  className="accent-brand-600"
                />
                Ver ejecutadas ({summary.executedCount})
              </label>
            )}
            <a
              href="/admin/finanzas/planificacion"
              className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Planificación de Pagos
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
            <button
              type="button"
              disabled={busy || !lines.length}
              onClick={() => openCreateModal()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Programar pago
            </button>
          </div>
        </div>

        {loading ? (
          <p className="p-8 text-center text-sm text-slate-500">Cargando plan de pagos…</p>
        ) : groupedByDate.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              No hay órdenes de pago pendientes para {formatPeriodName(month)}.
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Usá <strong>Programar pago</strong> arriba o elegí un empleado con saldo en la tabla inferior.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {groupedByDate.map((group) => (
              <div key={group.date}>
                {/* Date Group Header */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-100/85 px-4 py-2 text-xs dark:bg-slate-800/70">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {formatDateWithWeekday(group.date)}
                    </span>
                    <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                      {group.orders.length} {group.orders.length === 1 ? 'orden' : 'órdenes'}
                    </span>
                    {group.cashTotal > 0 && (
                      <span className="font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                        Efectivo: {formatArs(group.cashTotal, { compact: true })}
                      </span>
                    )}
                    {group.transferTotal > 0 && (
                      <span className="font-semibold text-brand-700 tabular-nums dark:text-brand-300">
                        Transf.: {formatArs(group.transferTotal, { compact: true })}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-slate-900 tabular-nums dark:text-white">
                      Total: {formatArs(group.total)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyDayOrder(group)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {copiedDate === group.date ? (
                        <Check className="h-3 w-3 text-emerald-600" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedDate === group.date ? 'Copiado' : 'Copiar orden del día'}
                    </button>
                  </div>
                </div>

                {/* Orders in Date */}
                <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {group.orders.map((order) => {
                    const line = lineByKey.get(order.target_key);
                    const isDone = order.remaining_amount <= 0;
                    return (
                      <div
                        key={order.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                          <span className="text-[13px] font-bold text-slate-900 dark:text-white">
                            {line?.name ?? order.title}
                          </span>
                          <span
                            className={`inline-flex rounded-md px-2 py-0.5 text-[10px] font-bold ${
                              order.fund_kind === 'cash'
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : 'bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                            }`}
                          >
                            {order.fund_name}
                          </span>
                          {order.notes && (
                            <span className="truncate text-slate-500 dark:text-slate-400">{order.notes}</span>
                          )}
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                            {formatArs(cents(order.amount))}
                          </span>

                          {isDone ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Ejecutado
                            </span>
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onExecuteOrder(order, line)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg bg-brand-600 px-2.5 text-[11px] font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                              >
                                <Wallet className="h-3 w-3" />
                                Ejecutar pago
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                title="Editar orden"
                                onClick={() => openEditModal(order)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800"
                              >
                                <Pencil className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                title="Cancelar orden"
                                onClick={() => void handleCancelOrder(order)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-rose-500 hover:bg-rose-50 dark:border-slate-700 dark:bg-slate-800"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Balance vs Scheduled per Employee */}
      {personBalances.length > 0 && (
        <section className="card-enterprise overflow-hidden dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200/80 px-4 py-3 dark:border-slate-800">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Control de saldos vs. pagos programados
            </h3>
            <p className="text-xs text-slate-500">
              Compará lo que falta abonar de {formatPeriodName(month)} contra las órdenes ya planificadas.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:bg-slate-800/50">
                <tr>
                  <th className="px-4 py-2">Persona / Carga</th>
                  <th className="px-4 py-2 text-right">Saldo pendiente</th>
                  <th className="px-4 py-2 text-right">Programado</th>
                  <th className="px-4 py-2 text-right">Sin programar</th>
                  <th className="px-4 py-2 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {personBalances.map((r) => (
                  <tr key={r.line.key} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2 font-bold text-slate-900 dark:text-white">{r.line.name}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-right font-semibold tabular-nums text-amber-700">
                      {formatArs(r.balance)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right font-semibold tabular-nums text-brand-700">
                      {formatArs(r.scheduled)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right font-bold tabular-nums">
                      {r.unscheduled > 0 ? (
                        <span className="text-rose-600">{formatArs(r.unscheduled)}</span>
                      ) : (
                        <span className="text-emerald-600">Cubierto</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 text-right">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openCreateModal(r.line, r.unscheduled > 0 ? r.unscheduled : r.balance)}
                        className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-brand-50/70 px-2.5 py-1 text-[11px] font-semibold text-brand-700 hover:bg-brand-100"
                      >
                        <Plus className="h-3 w-3" />
                        Programar
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Create / Edit Order Modal */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingOrder ? 'Editar orden programada' : 'Programar pago de sueldo'}
          className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]"
          onClick={() => {
            if (!busy) setModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {editingOrder ? 'Editar orden de pago' : `Programar pago · ${formatPeriodName(month)}`}
              </h3>
              <button
                type="button"
                disabled={busy}
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3.5 text-xs">
              {!editingOrder && (
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">Persona o carga</label>
                  <select
                    value={formTargetKey}
                    onChange={(e) => setFormTargetKey(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">Elegir de la nómina…</option>
                    {lines.map((l) => (
                      <option key={l.key} value={l.key}>
                        {l.name} ({l.kind})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300">
                  Fecha prevista (DD/MM/YYYY)
                </label>
                <div className="mt-1 grid grid-cols-3 gap-2">
                  <select
                    aria-label="Día previsto"
                    value={dateDay}
                    onChange={(e) => setFormDate(`${dateYear}-${dateMonth}-${e.target.value}`)}
                    className="h-10 rounded-xl border border-slate-200 bg-white px-2.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800"
                  >
                    {Array.from({ length: daysInFormMonth }, (_, i) => String(i + 1).padStart(2, '0')).map(
                      (d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ),
                    )}
                  </select>
                  <select
                    aria-label="Mes previsto"
                    value={dateMonth}
                    onChange={(e) => {
                      const nextM = e.target.value;
                      const maxD = new Date(Date.UTC(dateYear, Number(nextM), 0)).getUTCDate();
                      const clampedD = String(Math.min(Number(dateDay), maxD)).padStart(2, '0');
                      setFormDate(`${dateYear}-${nextM}-${clampedD}`);
                    }}
                    className="h-10 rounded-xl border border-slate-200 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    {MONTH_NAMES.map((name, i) => (
                      <option key={name} value={String(i + 1).padStart(2, '0')}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Año previsto"
                    value={dateYear}
                    onChange={(e) => setFormDate(`${e.target.value}-${dateMonth}-${dateDay}`)}
                    className="h-10 rounded-xl border border-slate-200 bg-white px-2 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800"
                  >
                    {[dateYear - 1, dateYear, dateYear + 1].map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">Importe ($)</label>
                  <input
                    type="number"
                    min={0.01}
                    step="0.01"
                    placeholder="0"
                    value={formAmount}
                    onChange={(e) => setFormAmount(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm tabular-nums focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-700 dark:text-slate-300">Fondo / Medio</label>
                  <select
                    value={formFundId}
                    onChange={(e) => setFormFundId(e.target.value)}
                    className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    {funds.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="font-semibold text-slate-700 dark:text-slate-300">Nota (opcional)</label>
                <input
                  type="text"
                  maxLength={200}
                  placeholder="Ej. Cuota semanal, Efectivo, Transferencia…"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="mt-1 h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={busy || (!editingOrder && !formTargetKey) || !formAmount || !formFundId}
                onClick={() => void handleSaveOrder()}
                className="rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
              >
                {busy ? 'Guardando…' : editingOrder ? 'Guardar cambios' : 'Crear orden'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
