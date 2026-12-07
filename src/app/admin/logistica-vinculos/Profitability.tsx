'use client';

import { Fragment, useState } from 'react';
import { totalDispatchProfit } from '@/lib/logisticsDispatch/profitability';
import { displayReportDate } from '@/components/ui/ReportDateRangePicker';

type Row = Record<string, any>;

const money = (v: any) =>
  v === null || v === undefined
    ? 'Pendiente'
    : new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' }).format(v);

const percent = (v: any) =>
  v === null || v === undefined
    ? '—'
    : new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 }).format(v) + ' %';

const tone = (v: any) =>
  v === null || v === undefined ? 'text-slate-500' : v < 0 ? 'text-red-700' : 'text-emerald-700';

function SummaryCells({ items }: { items: Row[] }) {
  const t = totalDispatchProfit(items);
  const pending = items.flatMap((r) => r.profit.orders.filter((o: Row) => o.reason));

  return (
    <>
      <td className="p-3">{t.routes}</td>
      <td className="p-3">{t.delivered}</td>
      <td className="p-3">{percent(t.deliveryIndex)}</td>
      <td className="p-3">{money(t.costPerDelivery)}</td>
      <td className="p-3">{money(t.revenue)}</td>
      <td className="p-3">{money(t.paid)}</td>
      <td className="p-3">{percent(t.freightPercent)}</td>
      <td className="p-3">{money(t.before)}</td>
      <td className={'p-3 font-semibold ' + tone(t.after)}>{money(t.after)}</td>
      <td className="p-3 text-xs">
        {t.pendingRoutes ? (
          <details>
            <summary className="cursor-pointer text-amber-700">
              {t.pendingRoutes} recorridos pendientes · ver motivos
            </summary>
            <ul className="mt-2 min-w-64 space-y-2">
              {pending.map((o: Row, i: number) => (
                <li key={i}>
                  {o.id && !String(o.id).startsWith('central:') ? (
                    <a className="font-semibold text-blue-700 hover:underline" href={'/admin/finanzas?tab=flow&order=' + o.id}>
                      {o.codes.join(' / ')}
                    </a>
                  ) : (
                    <strong>{o.codes.join(' / ')}</strong>
                  )}
                  : {o.reason}
                </li>
              ))}
              {!pending.length && <li>Pago de flete o resultados de entrega pendientes de conciliación.</li>}
            </ul>
          </details>
        ) : t.after! < 0 ? (
          'Pérdida después del flete'
        ) : t.after === 0 ? (
          'Equilibrio'
        ) : (
          'Ganancia después del flete'
        )}
      </td>
    </>
  );
}

export function ProfitSummary({
  rows,
  error,
  loading,
  loadError,
}: {
  rows: Row[];
  error: string;
  loading: boolean;
  loadError?: string;
}) {
  const [by, setBy] = useState<'day' | 'carrier'>('day');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const toggle = (key: string) =>
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const totals = totalDispatchProfit(rows);
  const unavailable = Boolean(loadError);
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    if (!r.profit.applicable) continue;
    const key = by === 'day' ? r.delivery_date : r.carrier_name || 'Sin fletero';
    groups.set(key, [...(groups.get(key) || []), r]);
  }

  const kpis: Array<[string, string, string]> = unavailable
    ? [
        ['—', 'Facturación entregada', 'text-slate-400'],
        ['—', 'Flete abonado', 'text-slate-400'],
        ['—', 'Flete / facturación', 'text-slate-400'],
        ['—', 'Ganancia después del flete', 'text-slate-400'],
      ]
    : [
        [money(totals.revenue), 'Facturación entregada', 'text-slate-900'],
        [money(totals.paid), 'Flete abonado', 'text-slate-900'],
        [percent(totals.freightPercent), 'Flete / facturación', 'text-slate-900'],
        [money(totals.after), 'Ganancia después del flete', tone(totals.after)],
      ];

  return (
    <section
      aria-label="Rentabilidad de entregas"
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
    >
      <div>
        <h2 className="text-lg font-bold text-slate-900">Facturación, flete y ganancia</h2>
        <p className="mt-1 text-sm text-slate-500">
          Mismo cálculo de Resultado diario de entregas, descontando el flete realmente abonado. Facturación =
          ventas netas de descuentos + flete cobrado + recargos de los pedidos entregados habituales. Los cambios
          CAMB quedan fuera de facturación y ganancia de esta comparación, con flete atribuido cero; se conservan
          en el historial.
        </p>
      </div>

      {unavailable && (
        <p role="alert" className="text-sm text-amber-800">
          No se puede calcular el resumen hasta que se carguen las salidas del período.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-amber-800">
          No se pudo cruzar la ganancia: {error}
        </p>
      )}
      {loading && (
        <p role="status" className="text-sm text-slate-500">
          Consultando ganancia de los pedidos…
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(([value, label, valueClass]) => (
          <div key={label} className="rounded-xl bg-slate-50 p-3">
            <p className={'text-lg font-bold ' + valueClass}>{value}</p>
            <p className="mt-1 text-xs text-slate-500">{label}</p>
          </div>
        ))}
      </div>

      <p className="text-xs text-slate-500">
        Los materiales mantienen las estimaciones del informe de origen. Fabricación, comisiones, financiación,
        impuestos y otros gastos no descontados allí siguen fuera de este resultado.{' '}
        {!unavailable &&
          totals.pendingRoutes > 0 &&
          `${totals.pendingRoutes} recorridos con resultado pendiente; el total no se presenta como completo.`}
      </p>

      <div role="group" aria-label="Agrupar rentabilidad" className="flex gap-2">
        {[
          ['day', 'Por día'],
          ['carrier', 'Por fletero'],
        ].map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={by === key}
            onClick={() => setBy(key as 'day' | 'carrier')}
            className={
              'rounded-xl border px-4 py-2 text-sm font-medium ' +
              (by === key ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 text-slate-600')
            }
          >
            {label}
          </button>
        ))}
      </div>

      <p className="text-xs text-slate-500">
        Costo por entrega = flete abonado / entregados. Índice de entrega = entregados / pedidos de la salida;
        excluye retiros, cambios CAMB y registros sin salida. Expandí una fecha para comparar sus fleteros.
      </p>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1150px] text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              {[
                by === 'day' ? 'Fecha' : 'Fletero',
                'Recorridos',
                'Entregados',
                'Índice de entrega',
                'Costo por entrega',
                'Facturación',
                'Flete abonado',
                '% flete',
                'Ganancia antes de flete',
                'Ganancia después de flete',
                'Estado',
              ].map((h) => (
                <th key={h} className="p-3">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...groups]
              .sort(([a], [b]) => (by === 'day' ? b.localeCompare(a) : a.localeCompare(b, 'es')))
              .map(([key, items]) => {
                const carriers = new Map<string, Row[]>();
                for (const r of items) {
                  const name = r.carrier_name || 'Sin fletero';
                  carriers.set(name, [...(carriers.get(name) || []), r]);
                }
                return (
                  <Fragment key={key}>
                    <tr className="border-t border-slate-100">
                      <td className="p-3 font-medium">
                        {by === 'day' ? (
                          <button
                            type="button"
                            aria-label={'Ver fleteros del ' + displayReportDate(key)}
                            aria-expanded={expanded.has(key)}
                            onClick={() => toggle(key)}
                            className="whitespace-nowrap text-blue-700"
                          >
                            {expanded.has(key) ? '▾' : '▸'} {displayReportDate(key)}
                          </button>
                        ) : (
                          key
                        )}
                      </td>
                      <SummaryCells items={items} />
                    </tr>
                    {by === 'day' && expanded.has(key) && (
                      <tr>
                        <td colSpan={11} className="bg-blue-50/40 p-3">
                          <div
                            role="region"
                            aria-label={'Costos por fletero del ' + displayReportDate(key)}
                            className="overflow-x-auto rounded-xl border border-blue-100 bg-white"
                          >
                            <table className="w-full text-left text-sm">
                              <thead className="bg-blue-50 text-xs text-slate-500">
                                <tr>
                                  {[
                                    'Fletero',
                                    'Recorridos',
                                    'Entregados',
                                    'Índice de entrega',
                                    'Costo por entrega',
                                    'Facturación',
                                    'Flete abonado',
                                    '% flete',
                                    'Ganancia antes de flete',
                                    'Ganancia después de flete',
                                    'Estado',
                                  ].map((h) => (
                                    <th key={h} className="p-3">
                                      {h}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {[...carriers]
                                  .sort(([a], [b]) => a.localeCompare(b, 'es'))
                                  .map(([name, carrierRows]) => (
                                    <tr key={name} className="border-t border-slate-100">
                                      <td className="p-3 font-medium">{name}</td>
                                      <SummaryCells items={carrierRows} />
                                    </tr>
                                  ))}
                              </tbody>
                            </table>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function ProfitDetail({ profit }: { profit: Row }) {
  return (
    <section aria-label="Ganancia del recorrido" className="space-y-3 rounded-2xl border border-slate-200 p-4">
      <h3 className="text-lg font-bold">Ganancia del recorrido y sus pedidos</h3>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          [money(profit.revenue), 'Facturación'],
          [percent(profit.freightPercent), 'Flete / facturación'],
          [money(profit.before), 'Ganancia antes del flete'],
          [money(profit.after), 'Ganancia después del flete'],
        ].map(([v, l]) => (
          <div key={l} className="rounded-xl bg-slate-50 p-3">
            <p className={'text-lg font-bold ' + (l === 'Ganancia después del flete' ? tone(profit.after) : '')}>
              {v}
            </p>
            <p className="text-xs text-slate-500">{l}</p>
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-500">
        El flete completo se atribuye a los entregados. Los postergados conservan su costo comparativo en el
        desglose de flete; no generan una venta nueva en esta salida. Los cambios CAMB no suman venta ni ganancia
        en esta comparación y tienen flete atribuido cero. Su resultado propio requiere conciliación por separado.
      </p>
      {profit.excludedChanges?.length > 0 && (
        <p className="text-xs text-slate-500">
          Cambios excluidos del resultado principal: {profit.excludedChanges.join(', ')}.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[750px] text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500">
            <tr>
              {[
                'Pedido',
                'Facturación',
                'Ganancia antes de flete',
                'Flete atribuido',
                'Ganancia después de flete',
                'Estado',
              ].map((h) => (
                <th className="p-3" key={h}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {profit.orders.map((o: Row) => (
              <tr key={o.id || o.codes.join('/')} className="border-t border-slate-100">
                <td className="p-3">{o.codes.join(' / ')}</td>
                <td className="p-3">{money(o.revenue)}</td>
                <td className="p-3">{money(o.before)}</td>
                <td className="p-3">{money(o.freight)}</td>
                <td className={'p-3 font-semibold ' + tone(o.after)}>{money(o.after)}</td>
                <td className="p-3 text-xs">
                  {o.reason || (o.after < 0 ? 'Pérdida' : o.after === 0 ? 'Equilibrio' : 'Ganancia')}
                  {o.estimated && <span className="block text-slate-500">Materiales estimados</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
