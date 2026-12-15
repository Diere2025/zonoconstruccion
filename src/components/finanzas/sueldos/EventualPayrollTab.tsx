'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  HardHat,
  MessageSquare,
  Pencil,
  Plus,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  AREA_SUGGESTIONS,
  buildLiquidationMessage,
  calculate,
  cents,
  formatArs,
  formatDateDDMMYYYY,
  formatPeriodName,
  newLine,
  type EventualEntry,
  type Line,
  type Payment,
  type Person,
} from '@/lib/payroll';

type Props = {
  month: string;
  closed: boolean;
  busy: boolean;
  error: string;
  lines: Line[];
  allLines: Line[];
  payments: Payment[];
  people: Person[];
  onSaveLine: (line: Line, isNew: boolean) => Promise<boolean>;
  onRemoveLine: (line: Line) => void;
  onPayLine: (line: Line) => void;
  onOpenPeople: () => void;
  onClearError: () => void;
};

const inputBase =
  'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100';

function monthDays(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const total = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: total }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

export default function EventualPayrollTab({
  month,
  closed,
  busy,
  error,
  lines,
  allLines,
  payments,
  people,
  onSaveLine,
  onRemoveLine,
  onPayLine,
  onOpenPeople,
  onClearError,
}: Props) {
  const [editing, setEditing] = useState<Line | null | undefined>(undefined);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const rows = useMemo(() => {
    return lines.map((line) => {
      const calc = calculate(line);
      const linePayments = payments.filter((p) => p.target === line.key);
      const paid = linePayments.reduce((s, p) => s + cents(p.amount), 0);
      const balance = calc.due - paid;
      return {
        line,
        calc,
        paid,
        balance,
        paymentCount: linePayments.length,
        canPay: people.some((p) => p.id === line.key),
      };
    });
  }, [lines, payments, people]);

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          due: acc.due + r.calc.due,
          paid: acc.paid + r.paid,
          balance: acc.balance + Math.max(0, r.balance),
          cost: acc.cost + r.calc.cost,
        }),
        { due: 0, paid: 0, balance: 0, cost: 0 },
      ),
    [rows],
  );

  const handleCopy = async (line: Line, paid: number) => {
    try {
      await navigator.clipboard.writeText(buildLiquidationMessage(line, formatPeriodName(month), paid));
      setCopiedKey(line.key);
      window.setTimeout(() => setCopiedKey((c) => (c === line.key ? null : c)), 2200);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-4">
      {/* Mini KPI row for Eventuales */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card-enterprise p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Eventuales del mes</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums dark:text-white">{rows.length}</p>
          <p className="mt-0.5 text-[11px] text-slate-400">Imputa al rubro Eventuales en EERR</p>
        </div>
        <div className="card-enterprise p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Total liquidado</p>
          <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {formatArs(totals.due)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">Costo EERR: {formatArs(totals.cost)}</p>
        </div>
        <div className="card-enterprise p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Pagado</p>
          <p className="mt-1 text-2xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
            {formatArs(totals.paid)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">Movimientos vinculados</p>
        </div>
        <div className="card-enterprise p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs font-semibold text-slate-500">Saldo pendiente</p>
          <p
            className={`mt-1 text-2xl font-bold tabular-nums ${
              totals.balance > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {totals.balance === 0 && totals.due > 0 ? 'Saldado' : formatArs(totals.balance)}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">Por abonar en caja</p>
        </div>
      </div>

      {/* Main Eventuales Table / Empty State */}
      <section className="card-enterprise overflow-hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Personal Eventual · {formatPeriodName(month)}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Cargá jornales, horas o trabajos puntuales con fecha y tarifa. Se devengan en el rubro{' '}
              <strong>Eventuales</strong> del EERR.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onOpenPeople}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Users className="h-3.5 w-3.5" />
              Alta eventual (Personal)
            </button>
            {!closed && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  onClearError();
                  setEditing(null);
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Cargar eventual
              </button>
            )}
          </div>
        </div>

        {rows.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800">
              <HardHat className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
              Sin personal eventual cargado en {formatPeriodName(month)}
            </h3>
            <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
              Registrá ayudantes, refuerzos de depósito, carga/descarga o tareas eventuales por jornada u hora, y
              vinculá sus pagos desde caja.
            </p>
            {!closed && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  onClearError();
                  setEditing(null);
                }}
                className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-brand-700"
              >
                <UserPlus className="h-4 w-4" />
                Cargar primer eventual
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-slate-200/80 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Persona</th>
                  <th className="px-4 py-3">Detalle de jornales / horas</th>
                  <th className="px-4 py-3 text-right">Neto a pagar</th>
                  <th className="px-4 py-3 text-right">Pagado</th>
                  <th className="px-4 py-3 text-right">Saldo</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {rows.map(({ line, calc, paid, balance, paymentCount, canPay }) => {
                  const hasEntries = Boolean(line.entries && line.entries.length > 0);
                  return (
                    <tr
                      key={line.key}
                      className="transition hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3.5 align-top">
                        <button
                          type="button"
                          onClick={() => {
                            onClearError();
                            setEditing(line);
                          }}
                          className="text-left font-bold text-slate-900 hover:text-brand-600 dark:text-white"
                        >
                          {line.name}
                        </button>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {line.area || 'Sin área'}
                          {line.agreement ? ` · ${line.agreement}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-top text-xs text-slate-600 dark:text-slate-300">
                        {hasEntries ? (
                          <div className="space-y-1">
                            {line.entries!.slice(0, 3).map((e) => (
                              <div key={e.id} className="flex items-center gap-2">
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-semibold text-slate-700 tabular-nums dark:bg-slate-800 dark:text-slate-300">
                                  {e.date ? formatDateDDMMYYYY(e.date) : 'Sin fecha'}
                                </span>
                                <span className="truncate">{e.detail || 'Jornada eventual'}</span>
                                <span className="shrink-0 font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                                  ({e.units} × {formatArs(cents(e.rate), { compact: true })})
                                </span>
                              </div>
                            ))}
                            {line.entries!.length > 3 && (
                              <span className="text-[11px] font-semibold text-brand-600">
                                + {line.entries!.length - 3} jornadas más…
                              </span>
                            )}
                          </div>
                        ) : (
                          <div>
                            <span className="font-semibold text-slate-800 tabular-nums dark:text-slate-200">
                              {line.units} {line.units === 1 ? 'unidad' : 'unidades'} × {formatArs(cents(line.rate))}
                            </span>
                            {line.travel > 0 && (
                              <span className="ml-2 text-slate-500">
                                + Viáticos {formatArs(cents(line.travel), { compact: true })}
                              </span>
                            )}
                            {line.bonus > 0 && (
                              <span className="ml-2 text-emerald-600">
                                + Premio {formatArs(cents(line.bonus), { compact: true })}
                              </span>
                            )}
                            {line.notes && <p className="mt-0.5 italic text-slate-400">{line.notes}</p>}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right align-top font-bold text-slate-900 tabular-nums dark:text-white">
                        {formatArs(calc.due)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right align-top tabular-nums">
                        <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                          {formatArs(paid)}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {paymentCount} {paymentCount === 1 ? 'pago' : 'pagos'}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right align-top tabular-nums">
                        {balance === 0 && calc.due > 0 ? (
                          <span className="badge-success">
                            <CheckCircle2 className="h-3 w-3" />
                            Saldado
                          </span>
                        ) : balance > 0 ? (
                          <span className="font-bold text-amber-700 dark:text-amber-400">
                            {formatArs(balance)}
                          </span>
                        ) : (
                          <span className="font-bold text-rose-600">{formatArs(balance)}</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3.5 text-right align-top">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              onClearError();
                              setEditing(line);
                            }}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            {closed ? 'Ver' : 'Editar'}
                          </button>
                          {balance > 0 && (
                            <button
                              type="button"
                              disabled={busy || !canPay}
                              onClick={() => onPayLine(line)}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-2.5 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                            >
                              <Wallet className="h-3.5 w-3.5" />
                              Pagar
                            </button>
                          )}
                          <button
                            type="button"
                            title="Copiar detalle"
                            onClick={() => void handleCopy(line, paid)}
                            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border ${
                              copiedKey === line.key
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800'
                            }`}
                          >
                            {copiedKey === line.key ? (
                              <Check className="h-3.5 w-3.5" />
                            ) : (
                              <MessageSquare className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Eventual Drawer */}
      {editing !== undefined && (
        <EventualDrawer
          month={month}
          initial={editing ?? undefined}
          closed={closed}
          busy={busy}
          error={error}
          people={people}
          existingLines={allLines}
          onClose={() => setEditing(undefined)}
          onSave={async (line) => {
            const ok = await onSaveLine(line, !editing);
            if (ok) setEditing(undefined);
          }}
          onRemove={(line) => {
            setEditing(undefined);
            onRemoveLine(line);
          }}
          onOpenPeople={() => {
            setEditing(undefined);
            onOpenPeople();
          }}
        />
      )}
    </div>
  );
}

function EventualDrawer({
  month,
  initial,
  closed,
  busy,
  error,
  people,
  existingLines,
  onClose,
  onSave,
  onRemove,
  onOpenPeople,
}: {
  month: string;
  initial?: Line;
  closed: boolean;
  busy: boolean;
  error: string;
  people: Person[];
  existingLines: Line[];
  onClose: () => void;
  onSave: (line: Line) => void;
  onRemove: (line: Line) => void;
  onOpenPeople: () => void;
}) {
  const [line, setLine] = useState<Line>(() =>
    initial ? { ...initial, entries: initial.entries ? [...initial.entries] : [] } : { ...newLine(undefined, 'Eventual'), key: '', name: '' },
  );
  const [mode, setMode] = useState<'simple' | 'detailed'>(() =>
    initial?.entries && initial.entries.length > 0 ? 'detailed' : 'simple',
  );
  const days = useMemo(() => monthDays(month), [month]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const availablePeople = useMemo(() => {
    const filtered = people.filter((p) => !existingLines.some((l) => l.key === p.id));
    // Put temporary workers first so they are easy to pick!
    return [...filtered].sort((a, b) => Number(b.temporary) - Number(a.temporary) || a.full_name.localeCompare(b.full_name, 'es-AR'));
  }, [people, existingLines]);

  const calc = useMemo(() => calculate(line), [line]);

  const update = (patch: Partial<Line>) => setLine((prev) => ({ ...prev, ...patch }));

  const addEntry = () => {
    const defaultDate = days[0] ?? `${month}-01`;
    const lastRate = line.entries?.at(-1)?.rate ?? line.rate ?? 0;
    const entry: EventualEntry = {
      id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
      date: defaultDate,
      detail: '',
      units: 1,
      rate: lastRate,
    };
    update({ entries: [...(line.entries ?? []), entry] });
  };

  const updateEntry = (id: string, patch: Partial<EventualEntry>) => {
    update({
      entries: (line.entries ?? []).map((e) => (e.id === id ? { ...e, ...patch } : e)),
    });
  };

  const removeEntry = (id: string) => {
    update({
      entries: (line.entries ?? []).filter((e) => e.id !== id),
    });
  };

  const switchMode = (nextMode: 'simple' | 'detailed') => {
    setMode(nextMode);
    if (nextMode === 'simple') {
      const workCents = calc.parts['Trabajo eventual'] ?? 0;
      update({ entries: [], units: 1, rate: workCents / 100 });
    } else if (!line.entries || line.entries.length === 0) {
      update({
        entries: [
          {
            id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
            date: days[0] ?? `${month}-01`,
            detail: 'Jornada laboral',
            units: line.units || 1,
            rate: line.rate || 0,
          },
        ],
      });
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={initial ? `Editar eventual ${initial.name}` : 'Cargar personal eventual'}
      className="fixed inset-0 z-[90] flex justify-end bg-slate-950/45 backdrop-blur-[2px]"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        className="flex h-full w-full max-w-3xl flex-col bg-slate-50 shadow-2xl dark:bg-slate-950"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-brand-600">
              Personal Eventual · {formatPeriodName(month)}
            </p>
            <h2 className="mt-0.5 text-lg font-bold text-slate-900 dark:text-white">
              {initial ? initial.name : line.name || 'Cargar pago de eventual'}
            </h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Cerrar"
            className="rounded-xl border border-slate-200 bg-white p-2 text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-6">
          <fieldset disabled={busy || closed} className="space-y-5">
            {!initial && (
              <div className="rounded-2xl border border-brand-200 bg-brand-50/50 p-4 dark:border-brand-900 dark:bg-brand-950/30">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-brand-700 dark:text-brand-300">
                    Persona eventual
                  </label>
                  <button
                    type="button"
                    onClick={onOpenPeople}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-brand-700 shadow-2xs ring-1 ring-brand-200 hover:bg-brand-50 dark:bg-slate-800 dark:text-brand-300 dark:ring-brand-800"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Alta nueva en Personal
                  </button>
                </div>
                {availablePeople.length > 0 ? (
                  <select
                    required
                    value={line.key}
                    onChange={(e) => {
                      const person = availablePeople.find((p) => p.id === e.target.value);
                      update({
                        key: person?.id ?? '',
                        name: person?.full_name ?? '',
                      });
                    }}
                    className={`${inputBase} mt-2`}
                  >
                    <option value="">Elegir del padrón…</option>
                    {availablePeople.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name} {p.temporary ? '(Eventual)' : '(Empleado)'}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/90 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                    <p className="font-semibold">
                      Todas las personas activas del padrón ya están cargadas en {formatPeriodName(month)}.
                    </p>
                    <p className="mt-1 text-amber-800 dark:text-amber-300">
                      Si querés sumar una jornada a alguien que ya figura en la tabla (por ejemplo Samuel o Flavia),
                      cerrá este panel y tocá <strong>Editar</strong> en su fila. Si es una persona eventual nueva,
                      usá <strong>Alta nueva en Personal</strong> arriba.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Area & Mode */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Área</label>
                  <input
                    list="eventual-areas-list"
                    placeholder="Ej. Depósito, Logística, Producción"
                    value={line.area}
                    onChange={(e) => update({ area: e.target.value })}
                    className={`${inputBase} mt-1`}
                  />
                  <datalist id="eventual-areas-list">
                    {AREA_SUGGESTIONS.map((a) => (
                      <option key={a} value={a} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Forma de carga
                  </label>
                  <div className="mt-1 grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs dark:border-slate-700 dark:bg-slate-800">
                    <button
                      type="button"
                      disabled={closed || busy}
                      onClick={() => switchMode('simple')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition ${
                        mode === 'simple'
                          ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-700 dark:text-white'
                          : 'text-slate-500'
                      }`}
                    >
                      <Clock className="h-3.5 w-3.5" />
                      Resumen rápido
                    </button>
                    <button
                      type="button"
                      disabled={closed || busy}
                      onClick={() => switchMode('detailed')}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold transition ${
                        mode === 'detailed'
                          ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-700 dark:text-white'
                          : 'text-slate-500'
                      }`}
                    >
                      <CalendarDays className="h-3.5 w-3.5" />
                      Por fechas / tareas
                    </button>
                  </div>
                </div>
              </div>

              {mode === 'simple' ? (
                <div className="mt-4 grid gap-4 sm:grid-cols-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Jornales u horas
                    </label>
                    <input
                      type="number"
                      min={0.01}
                      step="0.5"
                      value={line.units || ''}
                      onChange={(e) => update({ units: Number(e.target.value) })}
                      className={`${inputBase} mt-1 tabular-nums`}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Valor unitario ($)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      placeholder="0"
                      value={line.rate || ''}
                      onChange={(e) => update({ rate: Number(e.target.value) })}
                      className={`${inputBase} mt-1 tabular-nums`}
                    />
                  </div>
                  <div className="flex flex-col justify-end">
                    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-right dark:border-slate-700 dark:bg-slate-800">
                      <span className="block text-[10px] font-semibold uppercase text-slate-400">
                        Subtotal trabajo
                      </span>
                      <span className="text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                        {formatArs(calc.parts['Trabajo eventual'] ?? 0)}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Detalle de jornadas / trabajos ({line.entries?.length ?? 0})
                    </span>
                    {!closed && (
                      <button
                        type="button"
                        onClick={addEntry}
                        className="inline-flex items-center gap-1 rounded-lg bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-100"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Agregar fecha
                      </button>
                    )}
                  </div>

                  {(line.entries ?? []).map((entry) => {
                    const sub = Math.round((cents(entry.rate) * cents(entry.units)) / 100);
                    return (
                      <div
                        key={entry.id}
                        className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40"
                      >
                        <div className="col-span-4 sm:col-span-3">
                          <label className="text-[10px] font-semibold text-slate-500">Fecha</label>
                          <select
                            value={entry.date}
                            onChange={(e) => updateEntry(entry.id, { date: e.target.value })}
                            className="mt-0.5 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                          >
                            {days.map((d) => (
                              <option key={d} value={d}>
                                {formatDateDDMMYYYY(d)}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-8 sm:col-span-4">
                          <label className="text-[10px] font-semibold text-slate-500">Tarea / detalle</label>
                          <input
                            type="text"
                            maxLength={200}
                            placeholder="Ej. Descarga camión"
                            value={entry.detail}
                            onChange={(e) => updateEntry(entry.id, { detail: e.target.value })}
                            className="mt-0.5 h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                        <div className="col-span-4 sm:col-span-2">
                          <label className="text-[10px] font-semibold text-slate-500">Cant.</label>
                          <input
                            type="number"
                            min={0.01}
                            step="0.5"
                            value={entry.units || ''}
                            onChange={(e) => updateEntry(entry.id, { units: Number(e.target.value) })}
                            className="mt-0.5 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-right text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                        <div className="col-span-5 sm:col-span-2">
                          <label className="text-[10px] font-semibold text-slate-500">Tarifa ($)</label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={entry.rate || ''}
                            onChange={(e) => updateEntry(entry.id, { rate: Number(e.target.value) })}
                            className="mt-0.5 h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-right text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                          />
                        </div>
                        <div className="col-span-3 flex flex-col items-end justify-center sm:col-span-1">
                          {!closed && (line.entries?.length ?? 0) > 1 && (
                            <button
                              type="button"
                              aria-label="Quitar jornada"
                              onClick={() => removeEntry(entry.id)}
                              className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <span className="text-[11px] font-bold text-slate-700 tabular-nums dark:text-slate-300">
                            {formatArs(sub, { compact: true })}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Adicionales y descuentos */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">
                Adicionales y descuentos
              </h3>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Viáticos ($)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0"
                    value={line.travel || ''}
                    onChange={(e) => update({ travel: Number(e.target.value) || 0 })}
                    className={`${inputBase} mt-1 tabular-nums`}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Premios ($)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0"
                    value={line.bonus || ''}
                    onChange={(e) => update({ bonus: Number(e.target.value) || 0 })}
                    className={`${inputBase} mt-1 tabular-nums`}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Otros extras ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0"
                    value={line.extra || ''}
                    onChange={(e) => update({ extra: Number(e.target.value) || 0 })}
                    className={`${inputBase} mt-1 tabular-nums`}
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Descuentos ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="0"
                    value={line.discount || ''}
                    onChange={(e) => update({ discount: Number(e.target.value) || 0 })}
                    className={`${inputBase} mt-1 tabular-nums`}
                  />
                </div>
              </div>

              <div className="mt-4">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">Observaciones</label>
                <textarea
                  rows={2}
                  maxLength={1000}
                  placeholder="Detalle adicional del trabajo eventual…"
                  value={line.notes}
                  onChange={(e) => update({ notes: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-sm focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            {/* Summary box */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-slate-900 p-4 text-white">
              <div>
                <p className="text-xs text-slate-400">Total neto a pagar (rubro Eventuales en EERR)</p>
                <p className="text-2xl font-bold tabular-nums">{formatArs(calc.due)}</p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      buildLiquidationMessage(line, formatPeriodName(month)),
                    );
                  } catch {
                    // ignore
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-700"
              >
                <Copy className="h-3.5 w-3.5" />
                Copiar detalle
              </button>
            </div>
          </fieldset>
        </div>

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
          <div className="flex items-center justify-between gap-3">
            <div>
              {initial && !closed && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onRemove(initial)}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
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
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {closed ? 'Cerrar' : 'Cancelar'}
              </button>
              {!closed && (
                <button
                  type="button"
                  disabled={busy || !line.key}
                  onClick={() => onSave(line)}
                  className="rounded-xl bg-brand-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
                >
                  {busy ? 'Guardando…' : initial ? 'Guardar cambios' : 'Agregar eventual'}
                </button>
              )}
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
