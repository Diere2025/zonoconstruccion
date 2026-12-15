'use client';

import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  FileSpreadsheet,
  LayoutList,
  MessageSquare,
  Package,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Scale,
  Search,
  Sparkles,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import {
  buildLiquidationMessage,
  calculate,
  cents,
  formatArs,
  formatPeriodName,
  formatPeriodShort,
  type Field,
  type Line,
  type LineStatus,
  type Payment,
  type Person,
  type WithdrawalInstallment,
} from '@/lib/payroll';

type ViewMode = 'summary' | 'grid';
type BalanceFilter = 'all' | 'pending' | 'settled' | 'review';

type GridColumn = {
  field: Field;
  label: string;
  shortLabel: string;
  width: string;
  step?: string;
  unit?: '$' | 'hs' | 'd';
};

const GRID_COLUMNS: GridColumn[] = [
  { field: 'base', label: 'Sueldo básico', shortLabel: 'Básico', width: 'w-28', unit: '$' },
  { field: 'attendance', label: 'Presentismo', shortLabel: 'Present.', width: 'w-24', unit: '$' },
  { field: 'absent', label: 'Ausencias (días)', shortLabel: 'Aus. (d)', width: 'w-20', step: '0.5', unit: 'd' },
  { field: 'overtime50', label: 'Hs extra 50%', shortLabel: 'Hs 50%', width: 'w-20', step: '0.5', unit: 'hs' },
  { field: 'overtime100', label: 'Hs extra 100%', shortLabel: 'Hs 100%', width: 'w-20', step: '0.5', unit: 'hs' },
  { field: 'holidays', label: 'Feriados trabajados', shortLabel: 'Fer. (d)', width: 'w-20', step: '1', unit: 'd' },
  { field: 'vacation', label: 'Vacaciones (días)', shortLabel: 'Vac. (d)', width: 'w-20', step: '1', unit: 'd' },
  { field: 'productivity', label: 'Productividad base', shortLabel: 'Prod. base', width: 'w-24', unit: '$' },
  { field: 'bonus', label: 'Premios', shortLabel: 'Premios', width: 'w-24', unit: '$' },
  { field: 'commission', label: 'Comisiones ($)', shortLabel: 'Comis. ($)', width: 'w-24', unit: '$' },
  { field: 'extra', label: 'Otros extras', shortLabel: 'Otros ext.', width: 'w-24', unit: '$' },
  { field: 'travel', label: 'Viáticos', shortLabel: 'Viáticos', width: 'w-24', unit: '$' },
  { field: 'discount', label: 'Descuentos', shortLabel: 'Descuentos', width: 'w-24', unit: '$' },
  { field: 'withholding', label: 'Retenciones', shortLabel: 'Retenc.', width: 'w-24', unit: '$' },
  { field: 'sac', label: 'SAC a pagar', shortLabel: 'SAC', width: 'w-24', unit: '$' },
];

const STATUS_META: Record<LineStatus, { label: string; className: string }> = {
  pending: {
    label: 'Pendiente',
    className:
      'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/70 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  review: {
    label: 'Revisar',
    className:
      'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  },
  ok: {
    label: 'OK',
    className:
      'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  },
};

function nextStatus(current?: LineStatus): LineStatus {
  if (current === 'ok') return 'pending';
  if (current === 'review') return 'ok';
  return 'ok';
}

function normalizeSearch(s: string) {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

type Props = {
  month: string;
  previousMonth: string;
  closed: boolean;
  busy: boolean;
  lines: Line[];
  payments: Payment[];
  people: Person[];
  withdrawals: WithdrawalInstallment[];
  priorCount: number;
  missingActiveCount: number;
  onAddNew: () => void;
  onEditLine: (line: Line, initialTab?: 'calc' | 'payments' | 'whatsapp') => void;
  onPayLine: (line: Line) => void;
  onSettleBalance: (line: Line, balanceCents: number) => void;
  onCopyPrevious: () => void;
  onSeedAllActive: () => void;
  onOpenPeople: () => void;
  onQuickSaveLines: (updatedMonthlyLines: Line[]) => Promise<boolean>;
};

export default function MonthlyPayrollTable({
  month,
  previousMonth,
  closed,
  busy,
  lines,
  payments,
  people,
  withdrawals,
  priorCount,
  missingActiveCount,
  onAddNew,
  onEditLine,
  onPayLine,
  onSettleBalance,
  onCopyPrevious,
  onSeedAllActive,
  onOpenPeople,
  onQuickSaveLines,
}: Props) {
  const [viewMode, setViewMode] = useState<ViewMode>('summary');
  const [query, setQuery] = useState('');
  const [areaFilter, setAreaFilter] = useState('all');
  const [balanceFilter, setBalanceFilter] = useState<BalanceFilter>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Inline draft state for Grid mode & quick status toggles
  const [draftMap, setDraftMap] = useState<Record<string, Line>>({});
  const dirtyCount = Object.keys(draftMap).length;

  const effectiveLines = useMemo(
    () => lines.map((line) => draftMap[line.key] ?? line),
    [lines, draftMap],
  );

  const areas = useMemo(() => {
    const set = new Set<string>();
    for (const l of effectiveLines) {
      if (l.area.trim()) set.add(l.area.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'es-AR'));
  }, [effectiveLines]);

  const withdrawalsByEmployee = useMemo(() => {
    const map = new Map<string, WithdrawalInstallment[]>();
    for (const w of withdrawals) {
      const list = map.get(w.employee_id) ?? [];
      list.push(w);
      map.set(w.employee_id, list);
    }
    return map;
  }, [withdrawals]);

  const rows = useMemo(() => {
    return effectiveLines.map((line) => {
      const calc = calculate(line);
      const linePayments = payments.filter((p) => p.target === line.key);
      const paid = linePayments.reduce((sum, p) => sum + cents(p.amount), 0);
      const balance = calc.due - paid;
      const empWithdrawals = withdrawalsByEmployee.get(line.key) ?? [];
      const withdrawalTotal = empWithdrawals.reduce((sum, w) => sum + cents(w.amount), 0);
      const fixedSum =
        cents(line.base) +
        (line.absent ? 0 : cents(line.attendance)) +
        cents(line.travel) +
        cents(line.fixed);
      return {
        line,
        calc,
        paid,
        balance,
        paymentCount: linePayments.length,
        empWithdrawals,
        withdrawalTotal,
        fixedSum,
        isDirty: Boolean(draftMap[line.key]),
        canPay: people.some((p) => p.id === line.key),
      };
    });
  }, [effectiveLines, payments, withdrawalsByEmployee, draftMap, people]);

  const visibleRows = useMemo(() => {
    const q = normalizeSearch(query.trim());
    return rows.filter((r) => {
      if (areaFilter !== 'all' && (r.line.area.trim() || 'Sin área') !== areaFilter) return false;
      if (balanceFilter === 'pending' && r.balance <= 0) return false;
      if (balanceFilter === 'settled' && r.balance !== 0) return false;
      if (balanceFilter === 'review' && r.line.status === 'ok') return false;
      if (q) {
        const hay = normalizeSearch(`${r.line.name} ${r.line.area} ${r.line.agreement} ${r.line.notes}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, query, areaFilter, balanceFilter]);

  const totals = useMemo(() => {
    return visibleRows.reduce(
      (acc, r) => ({
        fixed: acc.fixed + r.fixedSum,
        commissions: acc.commissions + (r.calc.parts['Comisiones'] ?? 0),
        net: acc.net + r.calc.net,
        sac: acc.sac + (r.calc.due - r.calc.net),
        due: acc.due + r.calc.due,
        paid: acc.paid + r.paid,
        balance: acc.balance + Math.max(0, r.balance),
        reserve: acc.reserve + r.calc.reserve,
        cost: acc.cost + r.calc.cost,
      }),
      { fixed: 0, commissions: 0, net: 0, sac: 0, due: 0, paid: 0, balance: 0, reserve: 0, cost: 0 },
    );
  }, [visibleRows]);

  const groupedBySector = useMemo(() => {
    const map = new Map<
      string,
      {
        sector: string;
        rows: typeof visibleRows;
        fixed: number;
        commissions: number;
        due: number;
        paid: number;
        balance: number;
        cost: number;
      }
    >();
    for (const row of visibleRows) {
      const sector = row.line.area.trim() || 'Sin área';
      const group = map.get(sector) ?? {
        sector,
        rows: [],
        fixed: 0,
        commissions: 0,
        due: 0,
        paid: 0,
        balance: 0,
        cost: 0,
      };
      group.rows.push(row);
      group.fixed += row.fixedSum;
      group.commissions += row.calc.parts['Comisiones'] ?? 0;
      group.due += row.calc.due;
      group.paid += row.paid;
      group.balance += Math.max(0, row.balance);
      group.cost += row.calc.cost;
      map.set(sector, group);
    }
    return [...map.values()]
      .map((g) => ({
        ...g,
        rows: [...g.rows].sort(
          (a, b) => b.calc.cost - a.calc.cost || a.line.name.localeCompare(b.line.name, 'es-AR'),
        ),
      }))
      .sort((a, b) => b.cost - a.cost || a.sector.localeCompare(b.sector, 'es-AR'));
  }, [visibleRows]);

  const updateCell = (line: Line, field: Field, rawValue: string) => {
    if (closed) return;
    const numeric = rawValue === '' ? 0 : Number(rawValue);
    if (!Number.isFinite(numeric) || numeric < 0) return;
    setDraftMap((prev) => ({
      ...prev,
      [line.key]: {
        ...(prev[line.key] ?? line),
        [field]: numeric,
      },
    }));
  };

  const handleCycleStatus = async (line: Line) => {
    if (closed || busy) return;
    const updatedLine: Line = { ...line, status: nextStatus(line.status) };
    if (dirtyCount > 0) {
      setDraftMap((prev) => ({ ...prev, [line.key]: updatedLine }));
      return;
    }
    const nextList = effectiveLines.map((item) => (item.key === line.key ? updatedLine : item));
    await onQuickSaveLines(nextList);
  };

  const handleSaveGrid = async () => {
    if (!dirtyCount || busy || closed) return;
    const ok = await onQuickSaveLines(effectiveLines);
    if (ok) setDraftMap({});
  };

  const handleCopyMessage = async (line: Line, paid: number) => {
    try {
      await navigator.clipboard.writeText(buildLiquidationMessage(line, formatPeriodName(month), paid));
      setCopiedKey(line.key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === line.key ? null : current));
      }, 2200);
    } catch {
      // Clipboard blocked
    }
  };

  // Empty state: super intuitive onboarding!
  if (lines.length === 0) {
    return (
      <section className="card-enterprise p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-brand-600 dark:bg-brand-950/60 dark:text-brand-400">
          <Users className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
          Todavía no iniciaste la liquidación mensual de {formatPeriodName(month)}
        </h2>
        <p className="mx-auto mt-1.5 max-w-xl text-sm text-slate-500 dark:text-slate-400">
          Podés traer los sueldos fijos del mes anterior, inicializar automáticamente con todos los empleados
          activos del padrón o cargar personas de a una.
        </p>

        {!closed && (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {priorCount > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={onCopyPrevious}
                className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-brand-700 disabled:opacity-50"
              >
                <Copy className="h-4 w-4" />
                Traer fijos de {formatPeriodShort(previousMonth)} ({priorCount})
              </button>
            )}
            {missingActiveCount > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={onSeedAllActive}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold shadow-xs transition disabled:opacity-50 ${
                  priorCount > 0
                    ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    : 'bg-brand-600 text-white hover:bg-brand-700'
                }`}
              >
                <Sparkles className="h-4 w-4" />
                Cargar padrón activo ({missingActiveCount}{' '}
                {missingActiveCount === 1 ? 'empleado' : 'empleados'})
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={onAddNew}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <UserPlus className="h-4 w-4" />
              Agregar empleado
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onOpenPeople}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Users className="h-4 w-4" />
              Administrar Personal
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <section className="card-enterprise overflow-hidden dark:border-slate-800 dark:bg-slate-900">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-4 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar empleado, área o convenio…"
              className="h-9 w-56 rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 sm:w-64 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          {areas.length > 0 && (
            <select
              aria-label="Filtrar por área"
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="h-9 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="all">Todas las áreas</option>
              {areas.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
              <option value="Sin área">Sin área</option>
            </select>
          )}

          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
            {(
              [
                ['all', 'Todos'],
                ['pending', 'Con saldo'],
                ['settled', 'Saldados'],
                ['review', 'Por revisar'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setBalanceFilter(id)}
                className={`rounded-lg px-2.5 py-1.5 font-semibold transition ${
                  balanceFilter === id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Toggle */}
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 text-xs dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('summary')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                viewMode === 'summary'
                  ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-700 dark:text-brand-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <LayoutList className="h-3.5 w-3.5" />
              Resumen
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-semibold transition ${
                viewMode === 'grid'
                  ? 'bg-white text-brand-700 shadow-xs dark:bg-slate-700 dark:text-brand-300'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Grilla rápida
            </button>
          </div>

          {!closed && priorCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={onCopyPrevious}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Copy className="h-3.5 w-3.5" />
              Traer faltantes ({priorCount})
            </button>
          )}

          {!closed && missingActiveCount > 0 && priorCount === 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={onSeedAllActive}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Sumar activos ({missingActiveCount})
            </button>
          )}

          {!closed && (
            <button
              type="button"
              disabled={busy}
              onClick={onAddNew}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-brand-700 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              Agregar empleado
            </button>
          )}
        </div>
      </div>

      {/* Unsaved grid changes bar */}
      {dirtyCount > 0 && !closed && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-brand-200 bg-brand-50/90 px-4 py-2.5 text-sm dark:border-brand-900 dark:bg-brand-950/60">
          <div className="flex items-center gap-2 font-medium text-brand-900 dark:text-brand-200">
            <span className="h-2 w-2 rounded-full bg-brand-600" />
            Tenés cambios sin guardar en {dirtyCount}{' '}
            {dirtyCount === 1 ? 'empleado' : 'empleados'} de la grilla.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setDraftMap({})}
              className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Descartar
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveGrid()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              {busy ? 'Guardando…' : 'Guardar cambios'}
            </button>
          </div>
        </div>
      )}

      {/* SUMMARY MODE — Compact, grouped by Sector (highest to lowest EERR cost) */}
      {viewMode === 'summary' && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-xs">
            <thead className="border-b border-slate-200/80 bg-slate-50/90 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
              <tr>
                <th className="px-3 py-2">Empleado</th>
                <th className="px-3 py-2 text-right">Fijos</th>
                <th className="px-3 py-2 text-right">Comisiones</th>
                <th className="px-3 py-2">Novedades</th>
                <th className="px-3 py-2 text-right">Neto a cobrar</th>
                <th className="px-3 py-2 text-right">Abonado</th>
                <th className="px-3 py-2 text-right">Saldo</th>
                <th className="px-3 py-2 text-center">Estado</th>
                <th className="px-3 py-2 text-right">Acciones</th>
              </tr>
            </thead>
            {groupedBySector.map((group) => {
              const sectorPct = totals.cost > 0 ? Math.round((group.cost / totals.cost) * 100) : 0;
              return (
                <tbody key={group.sector} className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {/* Sector Header Row */}
                  <tr className="border-t border-slate-200 bg-slate-100/85 text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200">
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-2">
                        <span className="uppercase tracking-wide text-slate-900 dark:text-white">
                          {group.sector}
                        </span>
                        <span className="rounded-full bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 shadow-2xs dark:bg-slate-700 dark:text-slate-300">
                          {group.rows.length}
                        </span>
                        <span className="text-[10px] font-semibold text-brand-700 tabular-nums dark:text-brand-300">
                          Costo EERR {formatArs(group.cost, { compact: true })} ({sectorPct}%)
                        </span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-slate-600 dark:text-slate-300">
                      {formatArs(group.fixed, { compact: true })}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-amber-800 dark:text-amber-300">
                      {group.commissions > 0 ? formatArs(group.commissions, { compact: true }) : '—'}
                    </td>
                    <td className="px-3 py-1.5" />
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-slate-900 dark:text-white">
                      {formatArs(group.due)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatArs(group.paid)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-amber-700 dark:text-amber-400">
                      {group.balance > 0 ? formatArs(group.balance) : 'Saldado'}
                    </td>
                    <td colSpan={2} className="px-3 py-1.5" />
                  </tr>

                  {/* Compact Employee Rows */}
                  {group.rows.map(
                    ({
                      line,
                      calc,
                      paid,
                      balance,
                      paymentCount,
                      empWithdrawals,
                      withdrawalTotal,
                      fixedSum,
                      canPay,
                    }) => {
                      const status: LineStatus = line.status ?? 'pending';
                      const statusMeta = STATUS_META[status];
                      const chips = buildNovedadChips(line);
                      const shortAgreement =
                        line.agreement.toLowerCase() === 'fuera de convenio' ? 'FC' : line.agreement;

                      return (
                        <tr
                          key={line.key}
                          className="group transition hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                        >
                          {/* Empleado */}
                          <td className="px-3 py-2 align-middle">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              <button
                                type="button"
                                onClick={() => onEditLine(line, 'calc')}
                                className="text-left text-[13px] font-bold text-slate-900 transition group-hover:text-brand-700 dark:text-white dark:group-hover:text-brand-400"
                              >
                                {line.name}
                              </button>
                              <span className="text-[10px] font-medium text-slate-400">
                                {[shortAgreement, `${line.hours}h`].filter(Boolean).join(' · ')}
                              </span>
                              {empWithdrawals.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => onEditLine(line, 'payments')}
                                  className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                                >
                                  <Package className="h-2.5 w-2.5" />
                                  Retiro {formatArs(withdrawalTotal, { compact: true })}
                                </button>
                              )}
                            </div>
                          </td>

                          {/* Estructura fija */}
                          <td className="whitespace-nowrap px-3 py-2 text-right align-middle tabular-nums">
                            <div className="font-semibold text-slate-800 dark:text-slate-200">
                              {formatArs(fixedSum)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Bás. {formatArs(cents(line.base), { compact: true })}
                              {line.attendance > 0 && (
                                <span className={line.absent ? ' line-through text-rose-500' : ''}>
                                  {' '}
                                  · Pr. {formatArs(cents(line.attendance), { compact: true })}
                                </span>
                              )}
                              {line.travel > 0 &&
                                ` · Viát. ${formatArs(cents(line.travel), { compact: true })}`}
                              {line.fixed > 0 &&
                                ` · Ext. ${formatArs(cents(line.fixed), { compact: true })}`}
                            </div>
                          </td>

                          {/* Comisiones */}
                          <td className="whitespace-nowrap px-3 py-2 text-right align-middle tabular-nums">
                            {(calc.parts['Comisiones'] ?? 0) > 0 ? (
                              <button
                                type="button"
                                onClick={() => onEditLine(line, 'calc')}
                                className="font-semibold text-amber-800 hover:underline dark:text-amber-300"
                              >
                                {formatArs(calc.parts['Comisiones'])}
                              </button>
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600">—</span>
                            )}
                          </td>

                          {/* Novedades */}
                          <td className="max-w-[240px] px-3 py-2 align-middle">
                            <div className="flex flex-wrap items-center gap-1">
                              {chips.length > 0 ? (
                                chips.map((chip) => (
                                  <button
                                    key={chip.label}
                                    type="button"
                                    onClick={() => onEditLine(line, 'calc')}
                                    className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold transition hover:brightness-95 ${chip.className}`}
                                  >
                                    {chip.label}
                                  </button>
                                ))
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => onEditLine(line, 'calc')}
                                  className="inline-flex items-center rounded border border-dashed border-slate-200 px-1.5 py-0.5 text-[10px] text-slate-400 transition hover:border-brand-300 hover:text-brand-600 dark:border-slate-700"
                                >
                                  {closed ? '—' : '+ Novedad'}
                                </button>
                              )}
                            </div>
                          </td>

                          {/* Neto a cobrar */}
                          <td className="whitespace-nowrap px-3 py-2 text-right align-middle tabular-nums">
                            <div className="text-[13px] font-bold text-slate-900 dark:text-white">
                              {formatArs(calc.due)}
                            </div>
                            {line.sac > 0 ? (
                              <div className="text-[10px] text-sky-600 dark:text-sky-400">
                                Incl. SAC {formatArs(cents(line.sac), { compact: true })}
                              </div>
                            ) : calc.reserve > 0 ? (
                              <div className="text-[10px] text-slate-400">
                                SAC {formatArs(calc.reserve, { compact: true })}
                              </div>
                            ) : null}
                          </td>

                          {/* Abonado */}
                          <td className="whitespace-nowrap px-3 py-2 text-right align-middle tabular-nums">
                            <button
                              type="button"
                              onClick={() => onEditLine(line, 'payments')}
                              className="text-right hover:underline"
                            >
                              <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                                {formatArs(paid)}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                {paymentCount === 0
                                  ? 'Sin pagos'
                                  : `${paymentCount} ${paymentCount === 1 ? 'mov.' : 'movs.'}`}
                              </div>
                            </button>
                          </td>

                          {/* Saldo */}
                          <td className="whitespace-nowrap px-3 py-2 text-right align-middle tabular-nums">
                            {balance === 0 && calc.due > 0 ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" />
                                Saldado
                              </span>
                            ) : (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <span
                                  className={
                                    balance > 0
                                      ? 'font-bold text-amber-700 dark:text-amber-400'
                                      : balance < 0
                                        ? 'font-bold text-rose-600 dark:text-rose-400'
                                        : 'text-slate-400'
                                  }
                                >
                                  {formatArs(balance)}
                                </span>
                                {!closed && balance !== 0 && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    title="Saldar por redondeo o trasladar saldo al mes siguiente"
                                    onClick={() => onSettleBalance(line, balance)}
                                    className={`inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition disabled:opacity-50 ${
                                      Math.abs(balance) <= 500000
                                        ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                        : 'border-slate-200 bg-white text-slate-500 hover:border-brand-300 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800'
                                    }`}
                                  >
                                    <Scale className="h-2.5 w-2.5" />
                                    {Math.abs(balance) <= 500000 ? 'Saldar' : ''}
                                  </button>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Estado */}
                          <td className="whitespace-nowrap px-3 py-2 text-center align-middle">
                            <button
                              type="button"
                              disabled={closed || busy}
                              onClick={() => void handleCycleStatus(line)}
                              title={closed ? 'Período confirmado' : 'Clic para cambiar estado'}
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold transition disabled:cursor-default ${statusMeta.className}`}
                            >
                              {statusMeta.label}
                            </button>
                          </td>

                          {/* Acciones */}
                          <td className="whitespace-nowrap px-3 py-2 text-right align-middle">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => onEditLine(line, 'calc')}
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                              >
                                <Pencil className="h-3 w-3" />
                                {closed ? 'Ver' : 'Editar'}
                              </button>
                              {balance > 0 && (
                                <button
                                  type="button"
                                  disabled={busy || !canPay}
                                  onClick={() => onPayLine(line)}
                                  className="inline-flex h-7 items-center gap-1 rounded-lg bg-brand-600 px-2 text-[11px] font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
                                >
                                  <Wallet className="h-3 w-3" />
                                  Pagar
                                </button>
                              )}
                              <button
                                type="button"
                                title="Copiar detalle para WhatsApp"
                                aria-label={'Copiar liquidación de ' + line.name}
                                onClick={() => void handleCopyMessage(line, paid)}
                                className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border transition ${
                                  copiedKey === line.key
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                                    : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {copiedKey === line.key ? (
                                  <Check className="h-3 w-3" />
                                ) : (
                                  <MessageSquare className="h-3 w-3" />
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    },
                  )}
                </tbody>
              );
            })}
            {visibleRows.length > 0 && (
              <tfoot className="border-t-2 border-slate-200 bg-slate-50/90 text-xs font-bold text-slate-800 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100">
                <tr>
                  <td className="px-3 py-2.5">
                    Total ({visibleRows.length}{' '}
                    {visibleRows.length === 1 ? 'empleado' : 'empleados'})
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                    {formatArs(totals.fixed)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right text-amber-800 tabular-nums dark:text-amber-300">
                    {totals.commissions > 0 ? formatArs(totals.commissions) : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Prov. SAC: {formatArs(totals.reserve)} · Costo EERR: {formatArs(totals.cost)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                    {formatArs(totals.due)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right text-emerald-700 tabular-nums dark:text-emerald-400">
                    {formatArs(totals.paid)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right text-amber-700 tabular-nums dark:text-amber-400">
                    {formatArs(totals.balance)}
                  </td>
                  <td colSpan={2} className="px-3 py-2.5" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {/* QUICK SPREADSHEET GRID MODE */}
      {viewMode === 'grid' && (
        <div className="overflow-x-auto">
          <div className="border-b border-slate-100 bg-slate-50/60 px-4 py-2 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/30 dark:text-slate-400">
            Modo planilla rápida: editá directamente las celdas de novedades con Tab/Enter y guardá todo junto al
            terminar. Para comisiones por facturación o notas detalladas, hacé clic en el nombre del empleado.
          </div>
          <table className="w-full border-collapse text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
              <tr>
                <th className="sticky left-0 z-10 min-w-[200px] border-r border-slate-200 bg-slate-50 px-3 py-2.5 text-left dark:border-slate-700 dark:bg-slate-800">
                  Empleado
                </th>
                {GRID_COLUMNS.map((col) => (
                  <th
                    key={col.field}
                    title={col.label}
                    className="whitespace-nowrap border-r border-slate-200/70 px-2 py-2.5 text-right dark:border-slate-800"
                  >
                    {col.shortLabel}
                  </th>
                ))}
                <th className="sticky right-[108px] z-10 min-w-[112px] border-l border-slate-200 bg-slate-100 px-3 py-2.5 text-right dark:border-slate-700 dark:bg-slate-800">
                  Neto a cobrar
                </th>
                <th className="sticky right-0 z-10 min-w-[108px] border-l border-slate-200 bg-slate-100 px-3 py-2.5 text-right dark:border-slate-700 dark:bg-slate-800">
                  Saldo
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {groupedBySector.flatMap((group) => [
                <tr
                  key={'grid-sector-' + group.sector}
                  className="bg-slate-100/90 text-[10px] font-bold uppercase tracking-wide text-slate-700 dark:bg-slate-800/80 dark:text-slate-200"
                >
                  <td
                    colSpan={GRID_COLUMNS.length + 3}
                    className="sticky left-0 px-3 py-1"
                  >
                    {group.sector} ({group.rows.length}) · Costo EERR {formatArs(group.cost, { compact: true })}
                  </td>
                </tr>,
                ...group.rows.map(({ line, calc, balance, isDirty }) => (
                  <tr
                    key={line.key}
                    className={
                      isDirty
                        ? 'bg-brand-50/40 dark:bg-brand-950/20'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                    }
                  >
                    <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-1.5 dark:border-slate-700 dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => onEditLine(line, 'calc')}
                        className="block truncate text-left font-bold text-slate-900 hover:text-brand-600 dark:text-white"
                      >
                        {line.name}
                      </button>
                      <span className="text-[10px] text-slate-400">
                        {line.hours}h · Hr {formatArs(calc.hourly, { compact: true })}
                      </span>
                    </td>
                    {GRID_COLUMNS.map((col) => {
                      const value = line[col.field];
                      const lostAttendance = col.field === 'attendance' && line.absent > 0 && line.attendance > 0;
                      return (
                        <td
                          key={col.field}
                          className="border-r border-slate-100 p-1 dark:border-slate-800/80"
                        >
                          <input
                            type="number"
                            min={0}
                            step={col.step ?? '0.01'}
                            disabled={closed || busy}
                            aria-label={`${line.name} · ${col.label}`}
                            value={value === 0 ? '' : value}
                            placeholder="0"
                            onChange={(e) => updateCell(line, col.field, e.target.value)}
                            className={`${col.width} h-7 rounded-md border px-2 text-right font-medium tabular-nums focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:bg-slate-50 disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 ${
                              lostAttendance
                                ? 'border-rose-200 bg-rose-50/50 text-rose-500 line-through'
                                : value > 0 && ['absent', 'discount', 'withholding'].includes(col.field)
                                  ? 'border-rose-200 bg-rose-50/40 text-rose-700'
                                  : value > 0 &&
                                      ['overtime50', 'overtime100', 'holidays', 'vacation', 'productivity', 'bonus', 'extra', 'sac'].includes(
                                        col.field,
                                      )
                                    ? 'border-brand-200 bg-brand-50/40 text-brand-800'
                                    : 'border-slate-200 bg-white text-slate-800'
                            }`}
                          />
                        </td>
                      );
                    })}
                    <td className="sticky right-[108px] z-10 whitespace-nowrap border-l border-slate-200 bg-slate-50/95 px-3 py-1.5 text-right font-bold text-slate-900 tabular-nums dark:border-slate-700 dark:bg-slate-800/95 dark:text-white">
                      {formatArs(calc.due)}
                    </td>
                    <td
                      className={`sticky right-0 z-10 whitespace-nowrap border-l border-slate-200 bg-slate-50/95 px-3 py-1.5 text-right font-bold tabular-nums dark:border-slate-700 dark:bg-slate-800/95 ${
                        balance > 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : balance < 0
                            ? 'text-rose-600'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {balance === 0 && calc.due > 0 ? 'Saldado' : formatArs(balance)}
                    </td>
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      )}

      {visibleRows.length === 0 && (
        <div className="px-4 py-12 text-center">
          <p className="font-semibold text-slate-700 dark:text-slate-300">
            No hay empleados que coincidan con el filtro aplicado.
          </p>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setAreaFilter('all');
              setBalanceFilter('all');
            }}
            className="mt-2 text-xs font-semibold text-brand-600 hover:underline"
          >
            Limpiar filtros
          </button>
        </div>
      )}
    </section>
  );
}

function buildNovedadChips(line: Line) {
  const chips: Array<{ label: string; className: string }> = [];
  if (line.absent > 0) {
    chips.push({
      label: `-${line.absent}d aus.`,
      className: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300',
    });
  }
  if (line.overtime50 > 0) {
    chips.push({
      label: `+${line.overtime50}h 50%`,
      className: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300',
    });
  }
  if (line.overtime100 > 0) {
    chips.push({
      label: `+${line.overtime100}h 100%`,
      className: 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300',
    });
  }
  if (line.holidays > 0) {
    chips.push({
      label: `${line.holidays} fer.`,
      className: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950/60 dark:text-violet-300',
    });
  }
  if (line.vacation > 0) {
    chips.push({
      label: `${line.vacation}d vac.`,
      className: 'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-900 dark:bg-teal-950/60 dark:text-teal-300',
    });
  }
  if (line.productivity > 0) {
    chips.push({
      label: `Prod. ${line.absent ? 'x1' : 'x2'}`,
      className: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300',
    });
  }
  if (line.bonus > 0) {
    chips.push({
      label: `Premio ${formatArs(cents(line.bonus), { compact: true })}`,
      className: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300',
    });
  }
  if (line.extra > 0) {
    chips.push({
      label: `+Ext. ${formatArs(cents(line.extra), { compact: true })}`,
      className: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-300',
    });
  }
  if (line.discount > 0) {
    chips.push({
      label: `Desc. -${formatArs(cents(line.discount), { compact: true })}`,
      className: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300',
    });
  }
  if (line.withholding > 0) {
    chips.push({
      label: `Ret. -${formatArs(cents(line.withholding), { compact: true })}`,
      className: 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    });
  }
  if (line.sac > 0) {
    chips.push({
      label: `SAC ${formatArs(cents(line.sac), { compact: true })}`,
      className: 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-300',
    });
  }
  return chips;
}
