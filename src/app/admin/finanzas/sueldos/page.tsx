'use client';
import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Users,
  Copy,
  Check,
  Wallet,
  ArrowUpRight,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { createAuthenticatedRequester } from '@/lib/authenticatedRequest';
import { localToday, displayDate } from '@/lib/eerrNative/model';
import {
  calculate,
  cents,
  carryForward,
  isCharge,
  validateLines,
  type MonthData,
  type Line,
  type Payment,
} from '@/lib/payroll';
import OperationEditor from '@/components/finanzas/operations/OperationEditor';
import PeopleManager from '@/components/finanzas/operations/PeopleManager';
import LineEditor, { money, button, primary, inputClass } from './LineEditor';

const request = createAuthenticatedRequester(supabase);
const endpoint = '/api/admin/finanzas/sueldos';
const monthLabel = (month: string) => month.slice(5) + '/' + month.slice(0, 4);
const names = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];
const movementLabels: Record<string, string> = {
  salary: 'Sueldo',
  temporary: 'Eventual',
  advance: 'Adelanto',
  agreement: 'Acuerdo',
};
const cell = 'whitespace-nowrap border-b border-slate-100 px-4 py-3 text-right tabular-nums';
const amountLabels = ['Neto / carga', 'SAC a pagar', 'Pagado', 'Saldo', 'Costo EERR'];
const panel = 'overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm';
function shift(month: string, n: number) {
  const date = new Date(month + '-01T00:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + n);
  return date.toISOString().slice(0, 7);
}
function Period({
  value,
  onChange,
  disabled,
  label,
}: {
  value: string;
  onChange: (m: string) => void;
  disabled: boolean;
  label: string;
}) {
  const year = Number(value.slice(0, 4));
  return (
    <fieldset aria-label={label} disabled={disabled} className="flex items-center gap-1">
      <button
        className={button}
        disabled={value === '2020-01'}
        aria-label="Mes anterior"
        onClick={() => onChange(shift(value, -1))}
      >
        <ChevronLeft size={16} />
      </button>
      <select
        aria-label={'Mes de ' + label}
        className={inputClass + ' !w-auto'}
        value={value.slice(5)}
        onChange={(e) => onChange(value.slice(0, 5) + e.target.value)}
      >
        {names.map((name, i) => (
          <option value={String(i + 1).padStart(2, '0')} key={name}>
            {name}
          </option>
        ))}
      </select>
      <select
        className={inputClass + ' !w-auto'}
        aria-label={'Año de ' + label}
        value={year}
        onChange={(e) => onChange(e.target.value + value.slice(4))}
      >
        {Array.from({ length: Math.max(Number(localToday().slice(0, 4)) + 2, year) - 2019 }, (_, i) => (
          <option key={i}>{2020 + i}</option>
        ))}
      </select>
      <button
        className={button}
        disabled={value === '2099-12'}
        aria-label="Mes siguiente"
        onClick={() => onChange(shift(value, 1))}
      >
        <ChevronRight size={16} />
      </button>
    </fieldset>
  );
}
type Action = 'save' | 'close' | 'reopen' | 'link' | 'unlink';
export default function PayrollPage() {
  const [month, setMonth] = useState(() => localToday().slice(0, 7));
  const [cash, setCash] = useState(month);
  const [data, setData] = useState<MonthData | null>(null);
  const [reload, refresh] = useState(0),
    [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [notice, notify] = useState('');
  const [editing, edit] = useState<Line | null | undefined>(undefined);
  const [people, manage] = useState(false),
    [pay, setPay] = useState<Line | null>(null);
  const [tab, show] = useState('Liquidación'),
    [query, search] = useState('');
  const [includeOther, include] = useState(false);
  const [targets, assign] = useState<Record<string, string>>({});
  const period = monthLabel(month);
  const reset = () => {
    setData(null);
    fail('');
    assign({});
    refresh((n) => n + 1);
  };
  useEffect(() => {
    let active = true;
    request(endpoint + '?month=' + month + '&cash=' + cash, { method: 'GET' })
      .then((result) => {
        if (active) setData(result);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [month, cash, reload]);
  const lines = data?.lines ?? [],
    payments = data?.payments ?? [],
    closed = data?.closed ?? false;
  const rows = lines.map((l) => {
    const calc = calculate(l);
    const paid = payments.filter((p) => p.target === l.key).reduce((s, p) => s + cents(p.amount), 0);
    return { ...calc, l, paid, balance: calc.due - paid };
  });
  const sum = (key: 'cost' | 'due' | 'paid' | 'balance' | 'reserve') => rows.reduce((s, r) => s + r[key], 0);
  const pending = payments.filter((p) => p.payroll && !p.target && (p.period || p.day.slice(0, 7)) === month);
  const prior =
    data?.previous.filter(
      (l) =>
        l.kind === 'Mensual' && !lines.some((x) => x.key === l.key) && data.people.some((p) => p.id === l.key),
    ) ?? [];
  const changeTab = (name: string) => {
    show(name);
    search('');
  };
  async function save(action: Action, next = lines, link?: { id: string; amount?: number; target?: string }) {
    if (!data || busy) return;
    fail('');
    notify('');
    lock(true);
    try {
      const update =
        action === 'save' || action === 'close'
          ? validateLines(next, data.people, lines, action === 'close')
          : undefined;
      await request(endpoint, {
        method: 'PUT',
        body: JSON.stringify({ action, version: data.version, month, lines: update, ...link }),
      });
      edit(undefined);
      reset();
      notify(
        {
          save: 'Borrador guardado.',
          close: 'Período confirmado en EERR.',
          reopen: 'Período reabierto.',
          link: 'Movimiento vinculado.',
          unlink: 'Vínculo quitado.',
        }[action],
      );
    } catch (e) {
      fail(e instanceof Error ? e.message : 'No se pudo guardar.');
    } finally {
      lock(false);
    }
  }
  const start = (l: Line | null) => {
    fail('');
    notify('');
    edit(l);
  };
  const copy = () => {
    if (
      !data ||
      !confirm(
        '¿Agregar ' +
          prior.length +
          ' personas con sus importes fijos de ' +
          monthLabel(shift(month, -1)) +
          '? Las novedades y pagos no se copian.',
      )
    )
      return;
    void save('save', [
      ...lines,
      ...prior.map((l) =>
        carryForward(
          l,
          data.people.find((p) => p.id === l.key)!,
        ),
      ),
    ]);
  };
  const confirmPeriod = () => {
    if (closed) {
      if (
        confirm(
          '¿Reabrir ' +
            period +
            '? EERR volverá a usar movimientos y precargas hasta que confirmes nuevamente.',
        )
      )
        void save('reopen');
    } else if (
      confirm(
        '¿Confirmar la nómina completa de ' +
          period +
          '? El costo de ' +
          money(sum('cost')) +
          ' reemplazará las precargas de los rubros liquidados en EERR. No se generarán pagos.' +
          (pending.length
            ? ' Hay ' + pending.length + ' pagos sin vincular que quedarán pendientes de revisión.'
            : ''),
      )
    )
      void save('close');
  };
  const current = rows.find((r) => r.l.key === pay?.key);
  const matches = (text: string) =>
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .includes(
        query
          .toLowerCase()
          .trim()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, ''),
      );
  const visible = rows.filter(({ l }) => matches(l.name + ' ' + l.area + ' ' + l.kind));
  const visiblePayments = payments.filter(
    (p) =>
      (p.target || p.payroll || includeOther) &&
      matches(
        [
          p.code,
          p.concept,
          lines.find((l) => l.key === p.target)?.name,
          data?.people.find((e) => e.id === p.employee_id)?.full_name,
        ].join(' '),
      ),
  );
  const paymentsFor = (p: Payment) =>
    lines.filter((l) => (!p.employee_id || l.key === p.employee_id) && (p.payroll || isCharge(l)));
  const areaSummary = new Map<string, { count: number; net: number; reserve: number; cost: number }>();
  for (const r of rows) {
    const name = r.l.area || (isCharge(r.l) ? 'Cargas generales' : 'Sin área');
    const area = areaSummary.get(name) ?? { count: 0, net: 0, reserve: 0, cost: 0 };
    area.count += isCharge(r.l) ? 0 : 1;
    area.net += r.net;
    area.reserve += r.reserve;
    area.cost += r.cost;
    areaSummary.set(name, area);
  }
  return (
    <main className="mx-auto max-w-[1440px] space-y-5 pb-10 text-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="mb-1 text-xs font-bold uppercase tracking-wider text-indigo-700">
            Tesorería y Finanzas · ZONO
          </div>
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-bold tracking-tight">Sueldos</h1>
            {data && (
              <span
                className={
                  'rounded-full px-2.5 py-1 text-xs font-semibold ' +
                  (closed ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800')
                }
              >
                {closed ? 'Confirmado' : 'Borrador'}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Period
            label="liquidación"
            value={month}
            disabled={busy}
            onChange={(value) => {
              setMonth(value);
              setCash(value);
              reset();
              search('');
              notify('');
            }}
          />
          <button
            aria-label="Actualizar"
            className={button}
            disabled={busy}
            onClick={() => {
              reset();
              notify('');
            }}
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>
      {error && editing === undefined && (
        <div role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <p role="status" className="text-sm font-medium text-emerald-700">
          {notice}
        </p>
      )}
      {!data && !error && <p className="text-sm text-slate-500">Cargando liquidación…</p>}
      {data && (
        <>
          <section className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {(
              [
                ['Total a pagar', sum('due'), 'Neto, SAC y cargas'],
                ['Pagos aplicados', sum('paid'), 'Incluye adelantos'],
                [
                  'Saldo pendiente',
                  rows.reduce((n, r) => n + Math.max(0, r.balance), 0),
                  'Sin compensar saldos a favor',
                ],
                [
                  'Costo mensual EERR',
                  sum('cost'),
                  closed ? 'Devengado del período' : 'Estimado sin confirmar',
                ],
              ] as const
            ).map(([label, value, detail], i) => (
              <div
                key={label}
                className={
                  'rounded-2xl border p-4 ' +
                  (i === 3 ? 'border-indigo-800 bg-indigo-900 text-white' : 'border-slate-200 bg-white')
                }
              >
                <p className="text-xs font-semibold">{label}</p>
                <p className="my-2 break-words text-lg font-bold tracking-tight tabular-nums sm:text-xl">
                  {money(value)}
                </p>
                <p className={'text-xs ' + (i === 3 ? 'text-indigo-200' : 'text-slate-500')}>{detail}</p>
              </div>
            ))}
          </section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
              {['Liquidación', 'Movimientos', 'Por área'].map((name) => (
                <button
                  className={
                    'rounded-lg px-3 py-2 text-sm font-semibold ' +
                    (tab === name ? 'bg-white text-indigo-800 shadow-sm' : 'text-slate-600')
                  }
                  key={name}
                  aria-pressed={tab === name}
                  onClick={() => changeTab(name)}
                >
                  {name}
                  {name === 'Movimientos' && pending.length ? ' (' + pending.length + ')' : ''}
                </button>
              ))}
            </nav>
            <div className="flex flex-wrap gap-2">
              <button className={button} disabled={busy} onClick={() => manage(true)}>
                <Users size={16} />
                Personal
              </button>
              {!closed && (
                <>
                  <button className={button} disabled={busy || !prior.length} onClick={copy}>
                    <Copy size={15} />
                    Traer fijos de {monthLabel(shift(month, -1))}
                  </button>
                  <button className={primary} disabled={busy} onClick={() => start(null)}>
                    <Plus size={16} />
                    Cargar liquidación
                  </button>
                </>
              )}
            </div>
          </div>
          {tab === 'Liquidación' && lines.length > 0 && (
            <p className="text-sm text-slate-600">
              {!closed && (
                <>
                  En <strong>Editar</strong> cargá el básico, premios y extras.{' '}
                </>
              )}
              Con <strong>Pagar</strong> elegís caja o banco y registrás un pago total o parcial. No se envía
              dinero desde el ERP.
            </p>
          )}
          {!!pending.length && (
            <button
              className="w-full rounded-lg bg-amber-50 px-4 py-3 text-left text-sm text-amber-900"
              onClick={() => changeTab('Movimientos')}
            >
              {pending.length} {pending.length === 1 ? 'pago' : 'pagos'} de personal sin vincular en {period}.
              Revisar movimientos →
            </button>
          )}
          {data.stale.map((s) => (
            <div key={s.transaction_id} className="rounded-xl bg-amber-50 p-3 text-sm">
              Un pago de {lines.find((l) => l.key === s.target)?.name} cambió o fue anulado. Ya no suma al
              saldo.{' '}
              <button
                disabled={busy}
                className="underline"
                onClick={() => save('unlink', lines, { id: s.transaction_id })}
              >
                Quitar vínculo anterior
              </button>
            </div>
          ))}
          <section className={panel}>
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
              <div>
                <h2 className="font-bold">
                  {tab === 'Liquidación'
                    ? 'Nómina de ' + period
                    : tab === 'Por área'
                      ? 'Distribución del costo'
                      : 'Pagos y adelantos'}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {tab === 'Movimientos'
                    ? 'Se aplican por persona y período laboral. Para pagos sin período, elegí el mes de caja.'
                    : lines.filter((l) => !isCharge(l)).length +
                      ' personas · ' +
                      lines.filter(isCharge).length +
                      ' cargas · Importes en ARS'}
                </p>
              </div>
              {tab !== 'Por área' && (
                <input
                  type="search"
                  aria-label="Buscar"
                  className={inputClass + ' sm:!w-64'}
                  placeholder={tab === 'Movimientos' ? 'Código, concepto o persona' : 'Buscar persona o área'}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              )}
            </header>
            {tab === 'Liquidación' && (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm max-md:block">
                    <thead className="bg-slate-50 text-xs text-slate-600 max-md:sr-only">
                      <tr>
                        {['Personal y cargas', ...amountLabels, 'Acciones'].map((label) => (
                          <th className={cell + ' first:text-left'} key={label}>
                            {label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="max-md:block">
                      {visible.map(({ l, net, due, paid, balance, cost }) => (
                        <tr
                          key={l.key}
                          className="hover:bg-slate-50 max-md:block max-md:border-b max-md:border-slate-200"
                        >
                          <td className={cell + ' !text-left max-md:block max-md:whitespace-normal'}>
                            <button
                              className="font-bold text-indigo-800 hover:underline"
                              onClick={() => start(l)}
                            >
                              {l.name}
                            </button>
                            <p className="mt-1 text-xs text-slate-500">
                              {[isCharge(l) ? 'Carga' : l.kind, l.area, l.agreement]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </td>
                          {[net, due - net, paid, balance, cost].map((n, i) => (
                            <td
                              key={i}
                              className={
                                cell +
                                ' max-md:flex max-md:justify-between max-md:py-1.5 max-md:border-0' +
                                (i === 3
                                  ? ' font-semibold ' +
                                    (n > 0 ? 'text-amber-800' : n < 0 ? 'text-red-700' : 'text-emerald-700')
                                  : '')
                              }
                            >
                              <span className="font-normal text-slate-500 md:hidden">{amountLabels[i]}</span>
                              {i === 3 && n === 0 && due ? 'Saldado' : money(n)}
                            </td>
                          ))}
                          <td className={cell + ' max-md:block'}>
                            <button
                              className="mr-3 font-semibold text-indigo-700"
                              disabled={busy}
                              onClick={() => start(l)}
                            >
                              {closed ? 'Detalle' : 'Editar'}
                            </button>
                            {!isCharge(l) && balance > 0 && (
                              <button
                                className={button}
                                disabled={busy || !data.people.some((p) => p.id === l.key)}
                                onClick={() => setPay(l)}
                              >
                                <Wallet size={14} />
                                Pagar
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!visible.length && (
                  <div className="px-4 py-12 text-center">
                    <h3 className="font-bold">
                      {lines.length ? 'Sin coincidencias' : 'Todavía no hay liquidaciones para ' + period}
                    </h3>
                    <p className="mt-2 text-sm text-slate-500">
                      {lines.length
                        ? 'Probá con otro nombre o área.'
                        : 'Elegí Cargar liquidación para ingresar el básico, premios y extras. En Personal podés dar de alta a quien falte.'}
                    </p>
                  </div>
                )}
              </>
            )}
            {tab === 'Movimientos' && (
              <>
                <div className="flex flex-wrap items-center gap-3 p-4 text-sm">
                  <span>Mes de caja</span>
                  <Period
                    value={cash}
                    onChange={(v) => {
                      setCash(v);
                      reset();
                    }}
                    label="caja"
                    disabled={busy}
                  />
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={includeOther} onChange={(e) => include(e.target.checked)} />
                    Incluir impuestos y gastos para vincular cargas
                  </label>
                  <a href="/admin/finanzas" className="ml-auto inline-flex items-center gap-1 text-indigo-700">
                    Ir a Movimientos <ArrowUpRight size={16} />
                  </a>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-slate-50 text-xs text-slate-600">
                      <tr>
                        {['Movimiento', 'Fecha de caja', 'Importe', 'Aplicación a ' + period].map((k) => (
                          <th className={cell + ' first:text-left'} key={k}>
                            {k}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {visiblePayments.map((p) => (
                        <tr key={p.id}>
                          <td className={cell + ' !text-left'}>
                            {p.code} · {movementLabels[p.kind || ''] || p.concept}
                            <p className="text-xs text-slate-500">
                              {data.people.find((x) => x.id === p.employee_id)?.full_name}{' '}
                              {p.kind ? p.concept : ''}
                            </p>
                          </td>
                          <td className={cell}>{displayDate(p.day)}</td>
                          <td className={cell}>{money(cents(p.amount))}</td>
                          <td className={cell}>
                            {p.target ? (
                              <>
                                {lines.find((l) => l.key === p.target)?.name}{' '}
                                {p.manual ? (
                                  <button
                                    className="ml-2 text-indigo-700 underline"
                                    disabled={busy}
                                    onClick={() => {
                                      if (confirm('¿Desvincular este pago sin modificar la caja?'))
                                        void save('unlink', lines, { id: p.id });
                                    }}
                                  >
                                    Desvincular
                                  </button>
                                ) : (
                                  <span className="text-xs text-emerald-700">· Automático</span>
                                )}
                              </>
                            ) : paymentsFor(p).length ? (
                              <div className="flex justify-end gap-2">
                                <select
                                  className={inputClass + ' !w-52'}
                                  aria-label={'Destino ' + p.code}
                                  value={targets[p.id] || ''}
                                  onChange={(e) => assign({ ...targets, [p.id]: e.target.value })}
                                >
                                  <option value="">Elegir fila</option>
                                  {paymentsFor(p).map((l) => (
                                    <option key={l.key} value={l.key}>
                                      {l.name}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  className={button}
                                  disabled={busy || !targets[p.id]}
                                  onClick={() =>
                                    save('link', lines, {
                                      id: p.id,
                                      target: targets[p.id],
                                      amount: Number(p.amount),
                                    })
                                  }
                                >
                                  Vincular
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs">Agregá la fila correspondiente</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!visiblePayments.length && (
                  <p className="p-8 text-center text-sm text-slate-500">
                    Sin movimientos compatibles en ARS para ZONO.
                  </p>
                )}
              </>
            )}
            {tab === 'Por área' && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50">
                    <tr>
                      {['Área', 'Personas', 'Neto y cargas', 'Provisión SAC', 'Costo EERR'].map((k) => (
                        <th className={cell + ' first:text-left'} key={k}>
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...areaSummary].map(([area, v]) => (
                      <tr key={area}>
                        <td className={cell + ' !text-left'}>{area}</td>
                        <td className={cell}>{v.count}</td>
                        {[v.net, v.reserve, v.cost].map((n, i) => (
                          <td className={cell} key={i}>
                            {money(n)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-2xl text-xs leading-5 text-slate-600">
              {closed
                ? 'El EERR toma los costos de este período y excluye los pagos vinculados, incluso si se pagan otro mes.'
                : 'Al confirmar, el costo de personal reemplaza la precarga de cada rubro liquidado. Verificá la nómina completa y los pagos antes del cierre.'}{' '}
              <a className="font-semibold text-indigo-700 underline" href="/admin/finanzas/eerr/sistema">
                Ver EERR
              </a>
            </p>
            <button
              className={closed ? button : primary}
              disabled={!lines.length || busy}
              onClick={confirmPeriod}
            >
              <Check size={16} />
              {closed ? 'Reabrir período' : 'Confirmar período'}
            </button>
          </div>
          {editing !== undefined && (
            <LineEditor
              initial={editing ?? undefined}
              period={period}
              closed={closed}
              people={data.people}
              lines={lines}
              busy={busy}
              error={error}
              onDismiss={() => {
                edit(undefined);
                fail('');
              }}
              onSave={(l) =>
                save('save', editing ? lines.map((x) => (x.key === l.key ? l : x)) : [...lines, l])
              }
              onRemove={() => {
                if (
                  editing &&
                  confirm('¿Quitar esta fila de la liquidación? Se conservan los movimientos de caja.')
                )
                  void save(
                    'save',
                    lines.filter((x) => x.key !== editing.key),
                  );
              }}
            />
          )}
          {people && (
            <PeopleManager
              payrollOnly
              onChanged={() => {}}
              onClose={() => {
                manage(false);
                reset();
              }}
            />
          )}
          {pay && current && (
            <OperationEditor
              kind="payroll_payment"
              payrollKind={pay.kind === 'Eventual' ? 'temporary' : 'salary'}
              initialPayroll={{ employeeId: pay.key, period: month }}
              initialAmount={(current.balance / 100).toFixed(2)}
              initialCurrency="ARS"
              onClose={() => setPay(null)}
              onSaved={() => {
                setPay(null);
                reset();
                notify('Movimiento registrado. Verificá el saldo aplicado.');
              }}
            />
          )}
        </>
      )}
    </main>
  );
}
