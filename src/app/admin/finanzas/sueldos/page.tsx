'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calculator,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Download,
  HardHat,
  Lock,
  RefreshCw,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { createAuthenticatedRequester } from '@/lib/authenticatedRequest';
import { localToday } from '@/lib/eerrNative/model';
import {
  accruals,
  applyCarryoverBalance,
  buildPayrollCsv,
  calculate,
  carryForward,
  cents,
  charges,
  formatArs,
  formatPeriodName,
  formatPeriodShort,
  isCharge,
  MONTH_NAMES,
  newLine,
  settleLineBalance,
  validateLines,
  type Line,
  type MonthData,
  type Payment,
} from '@/lib/payroll';
import OperationEditor from '@/components/finanzas/operations/OperationEditor';
import PeopleManager from '@/components/finanzas/operations/PeopleManager';
import ConfirmModal from '@/components/finanzas/sueldos/ConfirmModal';
import SettleBalanceModal from '@/components/finanzas/sueldos/SettleBalanceModal';
import KpiStrip from '@/components/finanzas/sueldos/KpiStrip';
import MonthlyPayrollTable from '@/components/finanzas/sueldos/MonthlyPayrollTable';
import EmployeeDetailDrawer from '@/components/finanzas/sueldos/EmployeeDetailDrawer';
import EventualPayrollTab from '@/components/finanzas/sueldos/EventualPayrollTab';
import ChargesAndEerrTab from '@/components/finanzas/sueldos/ChargesAndEerrTab';
import PaymentsReconciliationTab from '@/components/finanzas/sueldos/PaymentsReconciliationTab';
import PaymentPlanTab, { type PlannedOrder } from '@/components/finanzas/sueldos/PaymentPlanTab';
import EmployeesMasterTab from '@/components/finanzas/sueldos/EmployeesMasterTab';

const request = createAuthenticatedRequester(supabase);
const endpoint = '/api/admin/finanzas/sueldos';

type Action = 'save' | 'close' | 'reopen' | 'link' | 'unlink';
type TabId = 'monthly' | 'eventual' | 'charges' | 'payments' | 'plan' | 'master';

type PendingConfirm = {
  title: string;
  description: string;
  details?: string[];
  confirmLabel: string;
  variant?: 'primary' | 'danger' | 'warning';
  action: () => Promise<void> | void;
};

function shiftMonth(month: string, delta: number): string {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

export default function PayrollPage() {
  const [month, setMonth] = useState(() => localToday().slice(0, 7));
  const [cashMonth, setCashMonth] = useState(() => localToday().slice(0, 7));
  const [data, setData] = useState<MonthData | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [tab, setTab] = useState<TabId>('monthly');
  const [drawerState, setDrawerState] = useState<{
    line: Line | null;
    initialTab: 'calc' | 'payments' | 'whatsapp';
  } | null>(null);
  const [showPeople, setShowPeople] = useState(false);
  const [payTarget, setPayTarget] = useState<Line | 'general' | null>(null);
  const [executingOrder, setExecutingOrder] = useState<PlannedOrder | null>(null);
  const [planRefreshTick, setPlanRefreshTick] = useState(0);
  const [confirmState, setConfirmState] = useState<PendingConfirm | null>(null);
  const [settleTarget, setSettleTarget] = useState<{ line: Line; balanceCents: number } | null>(null);

  const previousMonth = useMemo(() => shiftMonth(month, -1), [month]);
  const nextMonth = useMemo(() => shiftMonth(month, 1), [month]);

  const reload = useCallback(() => {
    setError('');
    setReloadTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let active = true;
    setData(null);
    request(`${endpoint}?month=${month}&cash=${cashMonth}`, { method: 'GET' })
      .then((result: MonthData) => {
        if (active) setData(result);
      })
      .catch((e: Error) => {
        if (active) setError(e.message || 'No se pudo cargar el período.');
      });
    return () => {
      active = false;
    };
  }, [month, cashMonth, reloadTick]);

  const lines = useMemo(() => data?.lines ?? [], [data]);
  const payments = useMemo(() => data?.payments ?? [], [data]);
  const people = useMemo(() => data?.people ?? [], [data]);
  const withdrawals = useMemo(() => data?.withdrawals ?? [], [data]);
  const recentProfiles = useMemo(() => data?.recentProfiles ?? {}, [data]);
  const closed = data?.closed ?? false;

  const monthlyLines = useMemo(() => lines.filter((l) => l.kind === 'Mensual'), [lines]);
  const eventualLines = useMemo(() => lines.filter((l) => l.kind === 'Eventual'), [lines]);
  const chargeLines = useMemo(() => lines.filter(isCharge), [lines]);

  const metrics = useMemo(() => {
    let totalDue = 0;
    let monthlyDue = 0;
    let eventualDue = 0;
    let chargesDue = 0;
    let totalPaid = 0;
    let pendingBalance = 0;
    let pendingPeopleCount = 0;
    let linkedPaymentsCount = 0;

    for (const l of lines) {
      const c = calculate(l);
      const linePayments = payments.filter((p) => p.target === l.key);
      const paid = linePayments.reduce((s, p) => s + cents(p.amount), 0);
      const balance = c.due - paid;
      totalDue += c.due;
      if (l.kind === 'Mensual') monthlyDue += c.due;
      else if (l.kind === 'Eventual') eventualDue += c.due;
      else chargesDue += c.due;
      totalPaid += paid;
      linkedPaymentsCount += linePayments.length;
      if (balance > 0) {
        pendingBalance += balance;
        pendingPeopleCount += 1;
      }
    }

    const eerr = accruals(lines);
    const unlinkedPayroll = payments.filter(
      (p) =>
        p.payroll &&
        !p.target &&
        [month, nextMonth].includes(p.period || p.day.slice(0, 7)),
    );

    return {
      totalDue,
      monthlyDue,
      eventualDue,
      chargesDue,
      totalPaid,
      linkedPaymentsCount,
      pendingBalance,
      pendingPeopleCount,
      eerrSueldos: eerr.Sueldos ?? 0,
      eerrEventuales: eerr.Eventuales ?? 0,
      unlinkedCount: unlinkedPayroll.length,
    };
  }, [lines, payments, month, nextMonth]);

  const priorMissing = useMemo(
    () =>
      (data?.previous ?? []).filter(
        (l) =>
          l.kind === 'Mensual' &&
          !lines.some((x) => x.key === l.key) &&
          people.some((p) => p.id === l.key),
      ),
    [data?.previous, lines, people],
  );

  const activeMissingMonthly = useMemo(
    () => people.filter((p) => !p.temporary && !lines.some((l) => l.key === p.id)),
    [people, lines],
  );

  const commit = useCallback(
    async (
      action: Action,
      nextLines: Line[] = lines,
      link?: { id: string; amount?: number; target?: string },
      customNotice?: string,
    ): Promise<boolean> => {
      if (!data || busy) return false;
      setError('');
      setNotice('');
      setBusy(true);
      try {
        const validated =
          action === 'save' || action === 'close'
            ? validateLines(nextLines, data.people, lines, action === 'close')
            : undefined;
        await request(endpoint, {
          method: 'PUT',
          body: JSON.stringify({
            action,
            version: data.version,
            month,
            lines: validated,
            ...link,
          }),
        });
        setDrawerState(null);
        setConfirmState(null);
        setReloadTick((n) => n + 1);
        setNotice(
          customNotice ??
            {
              save: 'Cambios guardados en el borrador.',
              close: `Período ${formatPeriodShort(month)} confirmado en EERR.`,
              reopen: `Período ${formatPeriodShort(month)} reabierto para edición.`,
              link: 'Movimiento vinculado correctamente.',
              unlink: 'Vínculo quitado (la caja no fue modificada).',
            }[action],
        );
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo procesar la operación.');
        return false;
      } finally {
        setBusy(false);
      }
    },
    [data, busy, lines, month],
  );

  const handleSaveSingleLine = async (updatedLine: Line, isNew: boolean): Promise<boolean> => {
    const next = isNew
      ? [...lines, updatedLine]
      : lines.map((x) => (x.key === updatedLine.key ? updatedLine : x));
    return commit('save', next);
  };

  const handleQuickSaveMonthlyLines = async (updatedMonthlyLines: Line[]): Promise<boolean> => {
    const updatedMap = new Map(updatedMonthlyLines.map((l) => [l.key, l]));
    const next = lines.map((l) => (l.kind === 'Mensual' && updatedMap.has(l.key) ? updatedMap.get(l.key)! : l));
    return commit('save', next, undefined, 'Liquidación mensual actualizada.');
  };

  const handleRoundBalanceHere = async () => {
    if (!settleTarget || busy || closed) return;
    const { line, balanceCents } = settleTarget;
    const adjusted = settleLineBalance(line, balanceCents, 'Redondeo de saldo');
    const next = lines.map((l) => (l.key === line.key ? adjusted : l));
    const ok = await commit(
      'save',
      next,
      undefined,
      `${line.name} saldado por redondeo (${formatArs(Math.abs(balanceCents))}).`,
    );
    if (ok) setSettleTarget(null);
  };

  const handleCarryBalanceToNext = async () => {
    if (!settleTarget || !data || busy || closed) return;
    const { line, balanceCents } = settleTarget;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      // 1. Fetch next month state
      const nextData: MonthData = await request(`${endpoint}?month=${nextMonth}&cash=${nextMonth}`, {
        method: 'GET',
      });
      if (nextData.closed) {
        throw new Error(
          `El período ${formatPeriodName(nextMonth)} está confirmado. Reabrilo antes de trasladar un saldo.`,
        );
      }

      // 2. Build updated next month lines with carryover applied
      const existingNextLine = nextData.lines.find((l) => l.key === line.key);
      const person = nextData.people.find((p) => p.id === line.key);
      if (!existingNextLine && !person) {
        throw new Error(`No se encontró a ${line.name} habilitado en el padrón para ${formatPeriodName(nextMonth)}.`);
      }
      const baseNextLine =
        existingNextLine ??
        (line.kind === 'Mensual' ? carryForward(line, person!) : newLine(person, line.kind));
      const carriedLine = applyCarryoverBalance(baseNextLine, balanceCents, month);
      const updatedNextLines = existingNextLine
        ? nextData.lines.map((l) => (l.key === line.key ? carriedLine : l))
        : [...nextData.lines, carriedLine];
      const validatedNext = validateLines(updatedNextLines, nextData.people, nextData.lines, false);

      // 3. Build settled current month lines
      const settledCurrentLine = settleLineBalance(
        line,
        balanceCents,
        `Trasladado a ${formatPeriodShort(nextMonth)}`,
      );
      const updatedCurrentLines = lines.map((l) => (l.key === line.key ? settledCurrentLine : l));
      const validatedCurrent = validateLines(updatedCurrentLines, data.people, lines, false);

      // 4. Save next month first, then current month
      await request(endpoint, {
        method: 'PUT',
        body: JSON.stringify({
          action: 'save',
          version: nextData.version,
          month: nextMonth,
          lines: validatedNext,
        }),
      });
      await request(endpoint, {
        method: 'PUT',
        body: JSON.stringify({
          action: 'save',
          version: data.version,
          month,
          lines: validatedCurrent,
        }),
      });

      setSettleTarget(null);
      setReloadTick((n) => n + 1);
      setNotice(
        `Saldo de ${formatArs(Math.abs(balanceCents))} de ${line.name} saldado en ${formatPeriodShort(month)} y trasladado a ${formatPeriodShort(nextMonth)}.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo trasladar el saldo.');
    } finally {
      setBusy(false);
    }
  };

  const requestRemoveLine = (targetLine: Line) => {
    setConfirmState({
      title: `Quitar a ${targetLine.name}`,
      description: `Se eliminará esta fila de la liquidación de ${formatPeriodName(month)}. Los movimientos de caja registrados no se modifican.`,
      confirmLabel: 'Quitar de la nómina',
      variant: 'danger',
      action: async () => {
        await commit(
          'save',
          lines.filter((x) => x.key !== targetLine.key),
          undefined,
          `${targetLine.name} quitado de la liquidación.`,
        );
      },
    });
  };

  const requestCopyPrevious = () => {
    if (!data || priorMissing.length === 0) return;
    setConfirmState({
      title: `Traer fijos de ${formatPeriodShort(previousMonth)}`,
      description: `Se agregarán ${priorMissing.length} ${priorMissing.length === 1 ? 'empleado mensual' : 'empleados mensuales'} con su sueldo básico, jornada, presentismo, viáticos, extra fijo, área y convenio del mes anterior.`,
      details: ['Las ausencias, horas extra, premios, comisiones y pagos NO se copian.'],
      confirmLabel: `Traer ${priorMissing.length} ${priorMissing.length === 1 ? 'empleado' : 'empleados'}`,
      variant: 'primary',
      action: async () => {
        const added = priorMissing.map((prev) =>
          carryForward(
            prev,
            data.people.find((p) => p.id === prev.key)!,
          ),
        );
        await commit(
          'save',
          [...lines, ...added],
          undefined,
          `Se importaron ${added.length} empleados con su estructura fija.`,
        );
      },
    });
  };

  const requestSeedActive = () => {
    if (!data || activeMissingMonthly.length === 0) return;
    setConfirmState({
      title: `Cargar padrón activo en ${formatPeriodName(month)}`,
      description: `Se agregarán ${activeMissingMonthly.length} ${activeMissingMonthly.length === 1 ? 'empleado activo' : 'empleados activos'} a la nómina mensual tomando su última estructura fija registrada o sueldo base del padrón.`,
      details: ['Podrás ajustar cualquier básico, presentismo o novedad en la grilla o en el detalle individual.'],
      confirmLabel: `Cargar ${activeMissingMonthly.length} ${activeMissingMonthly.length === 1 ? 'empleado' : 'empleados'}`,
      variant: 'primary',
      action: async () => {
        const added = activeMissingMonthly.map((person) => {
          const recent = recentProfiles[person.id];
          if (recent) return carryForward(recent, person);
          return newLine(person, 'Mensual');
        });
        await commit(
          'save',
          [...lines, ...added],
          undefined,
          `Se cargaron ${added.length} empleados activos del padrón.`,
        );
      },
    });
  };

  const requestCloseOrReopen = () => {
    if (closed) {
      setConfirmState({
        title: `Reabrir ${formatPeriodName(month)}`,
        description:
          'Al reabrir el período podrás editar importes y novedades nuevamente. Mientras esté abierto, el EERR volverá a usar precargas y movimientos de caja.',
        confirmLabel: 'Reabrir período',
        variant: 'warning',
        action: async () => {
          await commit('reopen');
        },
      });
    } else {
      const eerrTotal = metrics.eerrSueldos + metrics.eerrEventuales;
      const details = [
        `Rubro Sueldos en EERR: ${formatArs(metrics.eerrSueldos)}`,
        ...(metrics.eerrEventuales > 0
          ? [`Rubro Eventuales en EERR: ${formatArs(metrics.eerrEventuales)}`]
          : []),
        'Confirmar el período NO genera movimientos automáticos de caja ni transferencias.',
      ];
      if (metrics.unlinkedCount > 0) {
        details.push(
          `Atención: hay ${metrics.unlinkedCount} pagos de personal sin vincular que quedarán marcados para revisión en EERR.`,
        );
      }
      setConfirmState({
        title: `Confirmar período ${formatPeriodName(month)} en EERR`,
        description: `El costo devengado total de ${formatArs(eerrTotal)} reemplazará las precargas de los rubros liquidados en EERR Sistema.`,
        details,
        confirmLabel: 'Confirmar en EERR',
        variant: 'primary',
        action: async () => {
          await commit('close');
        },
      });
    }
  };

  const handleLinkPayment = async (payment: Payment, target: string) => {
    if (!data || busy) return;
    const isStandardCharge = (charges as readonly string[]).includes(target);
    const existsInLines = lines.some((l) => l.key === target);

    // If user chose a standard charge (Autónomos, Prepaga, Otras cargas, SUSS) not yet in the month, create it first!
    if (isStandardCharge && !existsInLines) {
      if (closed) {
        setError(`Reabrí el período antes de crear y vincular la carga "${target}".`);
        return;
      }
      setError('');
      setNotice('');
      setBusy(true);
      try {
        const chargeKind = target as (typeof charges)[number];
        const newChargeLine: Line = {
          ...newLine(undefined, chargeKind),
          charge: Number(payment.amount),
          notes: payment.concept ? `${payment.concept} (${payment.code})` : payment.code,
        };
        const validated = validateLines([...lines, newChargeLine], data.people, lines, false);
        const saveRes: { version: number } = await request(endpoint, {
          method: 'PUT',
          body: JSON.stringify({
            action: 'save',
            version: data.version,
            month,
            lines: validated,
          }),
        });
        await request(endpoint, {
          method: 'PUT',
          body: JSON.stringify({
            action: 'link',
            version: saveRes.version,
            month,
            id: payment.id,
            target,
            amount: Number(payment.amount),
          }),
        });
        setReloadTick((n) => n + 1);
        setNotice(`Carga "${target}" creada y movimiento ${payment.code} vinculado.`);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'No se pudo crear y vincular la carga.');
      } finally {
        setBusy(false);
      }
      return;
    }

    await commit('link', lines, {
      id: payment.id,
      target,
      amount: Number(payment.amount),
    });
  };

  const requestUnlinkPayment = (transactionId: string, label: string) => {
    setConfirmState({
      title: 'Desvincular movimiento',
      description: `Se quitará la aplicación de ${label} de este período. El movimiento original en Tesorería no se borra ni se modifica.`,
      confirmLabel: 'Desvincular',
      variant: 'warning',
      action: async () => {
        await commit('unlink', lines, { id: transactionId });
      },
    });
  };

  const handleExportCsv = () => {
    if (!lines.length) return;
    const csv = buildPayrollCsv(month, lines, payments);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sueldos-zono-${month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleChangeMonth = (nextMonth: string) => {
    setMonth(nextMonth);
    setCashMonth(nextMonth);
    setError('');
    setNotice('');
  };

  const year = Number(month.slice(0, 4));
  const currentYear = Number(localToday().slice(0, 4));

  const payTargetBalance = useMemo(() => {
    if (executingOrder) return executingOrder.remaining_amount.toFixed(2);
    if (!payTarget || payTarget === 'general') return '';
    const c = calculate(payTarget);
    const paid = payments
      .filter((p) => p.target === payTarget.key)
      .reduce((s, p) => s + cents(p.amount), 0);
    return (Math.max(0, c.due - paid) / 100).toFixed(2);
  }, [executingOrder, payTarget, payments]);

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 pb-12 text-slate-900 dark:text-slate-100">
      {/* Top Header */}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-brand-600 dark:text-brand-400">
            Tesorería y Finanzas · ZONO
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
              Sueldos y Liquidaciones
            </h1>
            {data && (
              <span className={closed ? 'badge-success' : 'badge-warning'}>
                <span className={`h-1.5 w-1.5 rounded-full ${closed ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                {closed ? 'Confirmado en EERR' : 'Borrador'}
              </span>
            )}
          </div>
        </div>

        {/* Period Picker & Global Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-2xs dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              disabled={busy || month === '2020-01'}
              onClick={() => handleChangeMonth(shiftMonth(month, -1))}
              aria-label="Mes anterior"
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <select
              aria-label="Mes de liquidación"
              disabled={busy}
              value={month.slice(5)}
              onChange={(e) => handleChangeMonth(month.slice(0, 5) + e.target.value)}
              className="h-8 rounded-lg bg-transparent px-2 text-sm font-bold text-slate-900 focus:outline-none dark:text-white"
            >
              {MONTH_NAMES.map((name, i) => (
                <option key={name} value={String(i + 1).padStart(2, '0')}>
                  {name}
                </option>
              ))}
            </select>
            <select
              aria-label="Año de liquidación"
              disabled={busy}
              value={year}
              onChange={(e) => handleChangeMonth(e.target.value + month.slice(4))}
              className="h-8 rounded-lg bg-transparent px-1.5 text-sm font-bold text-slate-900 focus:outline-none dark:text-white"
            >
              {Array.from({ length: Math.max(currentYear + 2, year) - 2019 }, (_, i) => (
                <option key={2020 + i} value={2020 + i}>
                  {2020 + i}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={busy || month === '2099-12'}
              onClick={() => handleChangeMonth(shiftMonth(month, 1))}
              aria-label="Mes siguiente"
              className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40 dark:hover:bg-slate-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={busy || !lines.length}
            onClick={handleExportCsv}
            title="Exportar liquidación a Excel / CSV"
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Download className="h-4 w-4" />
            <span className="hidden sm:inline">Exportar</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => setShowPeople(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-2xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <Users className="h-4 w-4" />
            <span className="hidden sm:inline">Personal</span>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={reload}
            aria-label="Actualizar liquidación"
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 shadow-2xs hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          >
            <RefreshCw className={`h-4 w-4 ${!data && !error ? 'animate-spin' : ''}`} />
          </button>

          {data && (
            <button
              type="button"
              disabled={busy || (!closed && !lines.length)}
              onClick={requestCloseOrReopen}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold shadow-xs transition disabled:opacity-50 ${
                closed
                  ? 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  : 'bg-brand-600 text-white hover:bg-brand-700'
              }`}
            >
              {closed ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              {closed ? 'Reabrir período' : 'Confirmar en EERR'}
            </button>
          )}
        </div>
      </header>

      {/* Alerts */}
      {error && !drawerState && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            aria-label="Cerrar error"
            className="rounded-lg p-1 hover:bg-rose-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice('')}
            aria-label="Cerrar aviso"
            className="rounded-lg p-1 hover:bg-emerald-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Loading skeleton */}
      {!data && !error && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-28 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
              />
            ))}
          </div>
          <div className="h-72 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
        </div>
      )}

      {/* Main Content */}
      {data && (
        <>
          <KpiStrip
            totalDue={metrics.totalDue}
            monthlyDue={metrics.monthlyDue}
            eventualDue={metrics.eventualDue}
            chargesDue={metrics.chargesDue}
            totalPaid={metrics.totalPaid}
            linkedPaymentsCount={metrics.linkedPaymentsCount}
            pendingBalance={metrics.pendingBalance}
            pendingPeopleCount={metrics.pendingPeopleCount}
            unlinkedCount={metrics.unlinkedCount}
            eerrSueldos={metrics.eerrSueldos}
            eerrEventuales={metrics.eerrEventuales}
            closed={closed}
            onGoToPayments={() => setTab('payments')}
            onGoToEerr={() => setTab('charges')}
          />

          {/* Unlinked payments attention bar */}
          {metrics.unlinkedCount > 0 && tab !== 'payments' && (
            <button
              type="button"
              onClick={() => setTab('payments')}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-left text-sm text-amber-950 transition hover:bg-amber-100/80 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
            >
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Hay{' '}
                  <strong>
                    {metrics.unlinkedCount}{' '}
                    {metrics.unlinkedCount === 1 ? 'pago de personal' : 'pagos de personal'}
                  </strong>{' '}
                  sin vincular en {formatPeriodName(month)}.
                </span>
              </div>
              <span className="shrink-0 text-xs font-bold text-amber-800 underline dark:text-amber-300">
                Ir a conciliar →
              </span>
            </button>
          )}

          {/* Main Navigation Tabs */}
          <nav
            aria-label="Secciones de Sueldos"
            className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-1.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
          >
            {(
              [
                ['monthly', 'Liquidación mensual', Calculator, monthlyLines.length, false],
                ['eventual', 'Personal eventual', HardHat, eventualLines.length, false],
                ['charges', 'Cargas y EERR', Building2, chargeLines.length, false],
                [
                  'payments',
                  'Pagos y conciliación',
                  CreditCard,
                  metrics.unlinkedCount > 0 ? metrics.unlinkedCount : payments.filter((p) => p.target).length,
                  metrics.unlinkedCount > 0,
                ],
                ['plan', 'Plan de pagos', CalendarClock, null, false],
                ['master', 'Empleados base', Users, people.length, false],
              ] as const
            ).map(([id, label, Icon, count, alertBadge]) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-bold transition sm:text-sm ${
                    active
                      ? 'bg-brand-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                  {count !== null && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                        active
                          ? 'bg-white/20 text-white'
                          : alertBadge
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Active Tab Workspace */}
          {tab === 'monthly' && (
            <MonthlyPayrollTable
              key={`${month}-${data.version}`}
              month={month}
              previousMonth={previousMonth}
              closed={closed}
              busy={busy}
              lines={monthlyLines}
              payments={payments}
              people={people}
              withdrawals={withdrawals}
              priorCount={priorMissing.length}
              missingActiveCount={activeMissingMonthly.length}
              onAddNew={() => {
                setError('');
                setDrawerState({ line: null, initialTab: 'calc' });
              }}
              onEditLine={(line, initialTab = 'calc') => {
                setError('');
                setDrawerState({ line, initialTab });
              }}
              onPayLine={(line) => setPayTarget(line)}
              onSettleBalance={(line, balanceCents) => setSettleTarget({ line, balanceCents })}
              onCopyPrevious={requestCopyPrevious}
              onSeedAllActive={requestSeedActive}
              onOpenPeople={() => setShowPeople(true)}
              onQuickSaveLines={handleQuickSaveMonthlyLines}
            />
          )}

          {tab === 'eventual' && (
            <EventualPayrollTab
              month={month}
              closed={closed}
              busy={busy}
              error={error}
              lines={eventualLines}
              allLines={lines}
              payments={payments}
              people={people}
              onSaveLine={handleSaveSingleLine}
              onRemoveLine={requestRemoveLine}
              onPayLine={(line) => setPayTarget(line)}
              onOpenPeople={() => setShowPeople(true)}
              onClearError={() => setError('')}
            />
          )}

          {tab === 'charges' && (
            <ChargesAndEerrTab
              month={month}
              closed={closed}
              busy={busy}
              lines={lines}
              payments={payments}
              unlinkedCount={metrics.unlinkedCount}
              onSaveCharge={handleSaveSingleLine}
              onRemoveCharge={requestRemoveLine}
              onRequestCloseOrReopen={requestCloseOrReopen}
              onGoToPayments={() => setTab('payments')}
            />
          )}

          {tab === 'payments' && (
            <PaymentsReconciliationTab
              month={month}
              cashMonth={cashMonth}
              busy={busy}
              lines={lines}
              people={people}
              payments={payments}
              withdrawals={withdrawals}
              stale={data.stale}
              onChangeCashMonth={(nextCash) => setCashMonth(nextCash)}
              onLinkPayment={handleLinkPayment}
              onUnlinkPayment={requestUnlinkPayment}
              onRegisterNewPayment={() => setPayTarget('general')}
            />
          )}

          {tab === 'plan' && (
            <PaymentPlanTab
              month={month}
              lines={lines}
              payments={payments}
              refreshSignal={planRefreshTick}
              onExecuteOrder={(order, targetLine) => {
                setExecutingOrder(order);
                setPayTarget(targetLine ?? 'general');
              }}
            />
          )}

          {tab === 'master' && (
            <EmployeesMasterTab
              month={month}
              closed={closed}
              busy={busy}
              people={people}
              lines={lines}
              recentProfiles={recentProfiles}
              onOpenPeopleManager={() => setShowPeople(true)}
              onEditExistingLine={(line) => {
                setError('');
                if (line.kind === 'Mensual') {
                  setTab('monthly');
                  setDrawerState({ line, initialTab: 'calc' });
                } else if (line.kind === 'Eventual') {
                  setTab('eventual');
                }
              }}
              onAddPersonToMonth={(line) => handleSaveSingleLine(line, true)}
              onSeedMissingMonthly={requestSeedActive}
            />
          )}

          {/* Monthly Employee Detail Drawer */}
          {drawerState && (
            <EmployeeDetailDrawer
              month={month}
              initial={drawerState.line ?? undefined}
              initialTab={drawerState.initialTab}
              closed={closed}
              busy={busy}
              error={error}
              people={people}
              existingLines={lines}
              recentProfiles={recentProfiles}
              payments={payments}
              withdrawals={withdrawals}
              onClose={() => {
                setDrawerState(null);
                setError('');
              }}
              onSave={(savedLine) => {
                void handleSaveSingleLine(savedLine, !drawerState.line);
              }}
              onRemove={(targetLine) => {
                setDrawerState(null);
                requestRemoveLine(targetLine);
              }}
              onRegisterPayment={(targetLine) => {
                setDrawerState(null);
                setPayTarget(targetLine);
              }}
            />
          )}

          {/* People Manager Modal */}
          {showPeople && (
            <PeopleManager
              payrollOnly
              onChanged={() => {}}
              onClose={() => {
                setShowPeople(false);
                reload();
              }}
            />
          )}

          {/* Payment Registration Modal (OperationEditor) */}
          {payTarget && (
            <OperationEditor
              kind="payroll_payment"
              payrollKind={
                payTarget === 'general'
                  ? 'salary'
                  : payTarget.kind === 'Eventual'
                    ? 'temporary'
                    : 'salary'
              }
              initialPayroll={
                payTarget === 'general' ? undefined : { employeeId: payTarget.key, period: month }
              }
              initialAmount={payTarget === 'general' && !executingOrder ? undefined : payTargetBalance}
              initialCurrency="ARS"
              onClose={() => {
                setPayTarget(null);
                setExecutingOrder(null);
              }}
              onSaved={() => {
                const doneOrder = executingOrder;
                setPayTarget(null);
                setExecutingOrder(null);
                if (doneOrder) {
                  void request('/api/admin/finanzas/sueldos/plan', {
                    method: 'POST',
                    body: JSON.stringify({
                      action: 'mark_paid',
                      month,
                      id: doneOrder.id,
                      effective_date: localToday(),
                      amount: doneOrder.remaining_amount,
                      notes: 'Ejecutado desde Plan de pagos (Sueldos)',
                    }),
                  })
                    .catch(() => {})
                    .finally(() => {
                      setPlanRefreshTick((n) => n + 1);
                    });
                }
                reload();
                setNotice(
                  doneOrder
                    ? 'Orden ejecutada en Tesorería, vinculada al período y marcada como pagada.'
                    : 'Pago registrado en Tesorería y aplicado al período.',
                );
              }}
            />
          )}

          {/* Reusable Confirmation Modal */}
          <ConfirmModal
            open={Boolean(confirmState)}
            title={confirmState?.title ?? ''}
            description={confirmState?.description ?? ''}
            details={confirmState?.details}
            confirmLabel={confirmState?.confirmLabel ?? 'Confirmar'}
            variant={confirmState?.variant}
            busy={busy}
            onCancel={() => setConfirmState(null)}
            onConfirm={() => {
              if (confirmState) void confirmState.action();
            }}
          />

          {/* Balance Rounding / Carryover Modal */}
          <SettleBalanceModal
            open={Boolean(settleTarget)}
            line={settleTarget?.line ?? null}
            balanceCents={settleTarget?.balanceCents ?? 0}
            currentMonth={month}
            nextMonth={nextMonth}
            busy={busy}
            onRoundHere={() => void handleRoundBalanceHere()}
            onCarryToNext={() => void handleCarryBalanceToNext()}
            onClose={() => setSettleTarget(null)}
          />
        </>
      )}
    </main>
  );
}
