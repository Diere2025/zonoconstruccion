'use client';

import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Pencil,
  Plus,
  Search,
  Sparkles,
  UserCog,
  Users,
} from 'lucide-react';
import {
  cents,
  formatArs,
  formatPeriodShort,
  newLine,
  type Line,
  type Person,
} from '@/lib/payroll';

type Props = {
  month: string;
  closed: boolean;
  busy: boolean;
  people: Person[];
  lines: Line[];
  recentProfiles: Record<string, Line>;
  onOpenPeopleManager: () => void;
  onEditExistingLine: (line: Line) => void;
  onAddPersonToMonth: (line: Line) => Promise<boolean>;
  onSeedMissingMonthly: () => void;
};

export default function EmployeesMasterTab({
  month,
  closed,
  busy,
  people,
  lines,
  recentProfiles,
  onOpenPeopleManager,
  onEditExistingLine,
  onAddPersonToMonth,
  onSeedMissingMonthly,
}: Props) {
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'monthly' | 'temporary'>('all');

  const lineByKey = useMemo(() => new Map(lines.map((l) => [l.key, l])), [lines]);

  const rows = useMemo(() => {
    const q = query
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

    return people
      .map((person) => {
        const current = lineByKey.get(person.id);
        const recent = recentProfiles[person.id];
        const source = current ?? recent;
        return {
          person,
          current,
          recent,
          inMonth: Boolean(current),
          area: source?.area || '',
          agreement: source?.agreement || (person.temporary ? 'Eventual' : 'Fuera de Convenio'),
          hours: source?.hours ?? 8,
          base: source?.kind === 'Mensual' ? source.base : Number(person.base_salary || 0),
          attendance: source?.kind === 'Mensual' ? source.attendance : 0,
          travel: source?.kind === 'Mensual' ? source.travel : 0,
          fixed: source?.kind === 'Mensual' ? source.fixed : 0,
          notes: source?.notes || '',
        };
      })
      .filter((r) => {
        if (typeFilter === 'monthly' && r.person.temporary) return false;
        if (typeFilter === 'temporary' && !r.person.temporary) return false;
        if (q) {
          const hay = `${r.person.full_name} ${r.area} ${r.agreement} ${r.person.role ?? ''}`
            .toLowerCase()
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [people, lineByKey, recentProfiles, query, typeFilter]);

  const missingMonthlyCount = useMemo(
    () => people.filter((p) => !p.temporary && !lineByKey.has(p.id)).length,
    [people, lineByKey],
  );

  const handleQuickAdd = async (person: Person) => {
    const recent = recentProfiles[person.id];
    const kind = person.temporary ? 'Eventual' : 'Mensual';
    const baseLine: Line =
      kind === 'Mensual' && recent
        ? {
            ...newLine(person, 'Mensual'),
            base: recent.base,
            hours: recent.hours,
            attendance: recent.attendance,
            travel: recent.travel,
            fixed: recent.fixed,
            area: recent.area,
            agreement: recent.agreement,
            reserve: recent.reserve,
          }
        : newLine(person, kind);
    await onAddPersonToMonth(baseLine);
  };

  return (
    <section className="card-enterprise overflow-hidden dark:border-slate-800 dark:bg-slate-900">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 p-4 dark:border-slate-800">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Users className="h-4 w-4 text-brand-600" />
            Padrón y sueldos base (Empleados BD)
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Estructura fija vigente de cada empleado (básico, presentismo, viáticos, extra fijo, jornada, convenio y
            área) sincronizada con el padrón de Personal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!closed && missingMonthlyCount > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={onSeedMissingMonthly}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 text-xs font-semibold text-white shadow-xs hover:bg-brand-700 disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Sumar {missingMonthlyCount} faltantes a {formatPeriodShort(month)}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onOpenPeopleManager}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <UserCog className="h-4 w-4" />
            Altas, bajas y edición de padrón
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/50 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/30">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nombre, área o convenio…"
            className="h-8 w-64 rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-xs focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs dark:border-slate-700 dark:bg-slate-900">
          {(
            [
              ['all', `Todos (${people.length})`],
              ['monthly', `Mensuales (${people.filter((p) => !p.temporary).length})`],
              ['temporary', `Eventuales (${people.filter((p) => p.temporary).length})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTypeFilter(id)}
              className={`rounded-md px-2.5 py-1 font-semibold transition ${
                typeFilter === id
                  ? 'bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[920px] text-left text-sm">
          <thead className="border-b border-slate-200/80 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3">Apellido y Nombre</th>
              <th className="px-4 py-3">Tipo / Convenio</th>
              <th className="px-4 py-3">Área</th>
              <th className="px-4 py-3 text-center">Jornada</th>
              <th className="px-4 py-3 text-right">Básico</th>
              <th className="px-4 py-3 text-right">Presentismo</th>
              <th className="px-4 py-3 text-right">Viáticos</th>
              <th className="px-4 py-3 text-right">Extra fijo</th>
              <th className="px-4 py-3 text-right">En {formatPeriodShort(month)}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((r) => (
              <tr key={r.person.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                <td className="px-4 py-3">
                  <div className="font-bold text-slate-900 dark:text-white">{r.person.full_name}</div>
                  {r.person.role && (
                    <div className="text-[11px] text-slate-400">{r.person.role}</div>
                  )}
                </td>
                <td className="px-4 py-3 text-xs">
                  <span
                    className={`inline-flex rounded-md px-2 py-0.5 font-semibold ${
                      r.person.temporary
                        ? 'bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300'
                        : r.agreement.toLowerCase().includes('comercio')
                          ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {r.person.temporary ? 'Eventual' : r.agreement}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                  {r.area || <span className="text-slate-400">—</span>}
                </td>
                <td className="px-4 py-3 text-center text-xs tabular-nums text-slate-600 dark:text-slate-300">
                  {r.person.temporary ? '—' : `${r.hours} hs`}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                  {r.person.temporary ? '—' : formatArs(cents(r.base))}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                  {r.person.temporary ? '—' : formatArs(cents(r.attendance))}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                  {r.person.temporary ? '—' : formatArs(cents(r.travel))}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums text-slate-600 dark:text-slate-300">
                  {r.person.temporary ? '—' : formatArs(cents(r.fixed))}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-right">
                  {r.current ? (
                    <button
                      type="button"
                      onClick={() => onEditExistingLine(r.current!)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      En nómina
                      <Pencil className="ml-0.5 h-3 w-3 opacity-70" />
                    </button>
                  ) : !closed ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleQuickAdd(r.person)}
                      className="inline-flex items-center gap-1 rounded-lg border border-brand-200 bg-brand-50/70 px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-100 disabled:opacity-50 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Sumar al mes
                    </button>
                  ) : (
                    <span className="text-xs text-slate-400">No incluido</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {rows.length === 0 && (
        <div className="px-4 py-12 text-center text-sm text-slate-500">
          No hay registros activos en el padrón de empleados o eventuales. Usá{' '}
          <strong>Altas, bajas y edición de padrón</strong> para darlos de alta.
        </div>
      )}
    </section>
  );
}
