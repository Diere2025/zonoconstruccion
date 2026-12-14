'use client';
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  calculate,
  fields,
  monthly,
  events,
  additions,
  isCharge,
  newLine,
  charges,
  type Field,
  type Line,
  type Person,
  type Kind,
} from '@/lib/payroll';

const formatter = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS' });
export const money = (n: number) => formatter.format(n / 100);
export const inputClass =
  'h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-sm font-normal text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100';
export const button =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
export const primary =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-50';
type Props = {
  initial?: Line;
  period: string;
  people: Person[];
  lines: Line[];
  closed: boolean;
  busy: boolean;
  error: string;
  onDismiss: () => void;
  onSave: (l: Line) => void;
  onRemove: () => void;
};
export default function LineEditor({
  initial,
  period,
  people,
  lines,
  closed,
  busy,
  error,
  onDismiss,
  onSave,
  onRemove,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [l, set] = useState<Line>(() => initial ?? { ...newLine(undefined, 'Mensual'), key: '', name: '' });
  const [dirty, mark] = useState(false);
  const [copied, copy] = useState('');
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  const update = (patch: Partial<Line>) => {
    mark(true);
    set((prev) => ({ ...prev, ...patch }));
    copy('');
  };
  const dismiss = () => {
    if (!busy && (!dirty || confirm('¿Descartar los cambios de esta fila?'))) onDismiss();
  };
  const calc = calculate(l);
  const charge = isCharge(l);
  const available = people.filter((p) => !lines.some((line) => line.key === p.id));
  const breakdown = Object.entries(calc.parts).filter(([, v]) => v !== 0);
  const numbers = (keys: Field[]) => (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {keys.map((k) => (
        <label key={k}>
          {fields[k]}
          <input
            className={inputClass + ' mt-1'}
            type="number"
            min={k === 'hours' || k === 'units' ? 0.01 : 0}
            step="0.01"
            placeholder="0"
            value={l[k] || ''}
            onChange={(e) => update({ [k]: Number(e.target.value) })}
          />
        </label>
      ))}
    </div>
  );
  async function copyDetail() {
    try {
      await navigator.clipboard.writeText(
        [
          l.name + ' · ' + period,
          ...breakdown.map(([label, value]) => label + ' ' + money(value)),
          ...(l.sac ? ['SAC ' + money(calc.due - calc.net)] : []),
          'Total a pagar ' + money(calc.due),
        ].join('\n'),
      );
      copy('Detalle copiado');
    } catch {
      copy('No se pudo copiar el detalle.');
    }
  }
  return (
    <dialog
      ref={dialog}
      className="m-auto max-h-[94dvh] w-[min(960px,96vw)] rounded-2xl bg-white text-slate-900 shadow-2xl backdrop:bg-slate-950/45"
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!closed && !busy) onSave(l);
        }}
      >
        <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white p-5">
          <div>
            <div className="mb-1 text-xs font-bold text-indigo-700">ZONO · {period}</div>
            <h2 className="text-lg font-bold">{initial ? initial.name : 'Nueva liquidación'}</h2>
          </div>
          <button type="button" onClick={dismiss} aria-label="Cerrar" className={button}>
            <X size={16} />
          </button>
        </header>
        <div className="grid items-start gap-5 p-5 lg:grid-cols-[1fr_280px]">
          <fieldset
            disabled={busy || closed}
            className="min-w-0 space-y-5 text-xs font-semibold text-slate-700"
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Modalidad
                <select
                  className={inputClass + ' mt-1'}
                  disabled={!!initial}
                  value={l.kind}
                  onChange={(e) => {
                    const kind = e.target.value as Kind;
                    const row = newLine(undefined, kind);
                    update(isCharge(row) ? row : { ...row, key: '', name: '' });
                  }}
                >
                  {['Mensual', 'Eventual', ...charges].map((k) => (
                    <option key={k} disabled={charges.some((c) => c === k) && lines.some((x) => x.key === k)}>
                      {k}
                    </option>
                  ))}
                </select>
              </label>
              {!charge && !initial && (
                <label>
                  Persona
                  <select
                    required
                    className={inputClass + ' mt-1'}
                    value={l.key}
                    onChange={(e) => {
                      const p = available.find((x) => x.id === e.target.value);
                      update({
                        key: p?.id ?? '',
                        name: p?.full_name ?? '',
                        base: l.kind === 'Mensual' ? Number(p?.base_salary || 0) : 0,
                      });
                    }}
                  >
                    <option value="">Elegir del padrón</option>
                    {available.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                        {p.temporary ? ' · Eventual' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Área
                <input
                  className={inputClass + ' mt-1'}
                  maxLength={100}
                  placeholder="Ej. Logística"
                  value={l.area}
                  onChange={(e) => update({ area: e.target.value })}
                />
              </label>
              {!charge && (
                <label>
                  Convenio
                  <input
                    className={inputClass + ' mt-1'}
                    maxLength={100}
                    placeholder="Ej. Comercio"
                    value={l.agreement}
                    onChange={(e) => update({ agreement: e.target.value })}
                  />
                </label>
              )}
            </div>
            {charge ? (
              <>
                {numbers(['charge', 'included'])}
                <p className="font-normal">
                  Ingresá el total a pagar y cuánto corresponde a retenciones ya registradas en la nómina. El
                  EERR suma solo la diferencia.
                </p>
              </>
            ) : (
              <>
                <h3 className="border-t border-slate-200 pt-4 text-sm text-slate-950">
                  {l.kind === 'Mensual' ? 'Remuneración fija' : 'Trabajo eventual'}
                </h3>
                {numbers(l.kind === 'Mensual' ? monthly : ['units', 'rate', 'travel'])}
                <h3 className="border-t border-slate-200 pt-4 text-sm text-slate-950">Novedades del mes</h3>
                {l.kind === 'Mensual' && (
                  <>
                    {numbers(events)}
                    <p className="rounded-lg bg-slate-50 p-3 font-normal leading-5">
                      Hora normal {money(calc.hourly)} · Con ausencias se descuenta el básico por día sobre 30 y
                      se pierde el presentismo. Sin ausencias se duplica la productividad base.
                    </p>
                  </>
                )}
                {numbers(additions)}
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={l.reserve}
                    onChange={(e) => update({ reserve: e.target.checked })}
                  />
                  Provisionar 1/12 del neto para SAC en EERR
                </label>
                <p className="font-normal">
                  Los adelantos se descuentan desde Movimientos. Del SAC a pagar, indicá la parte sin
                  provisionar para sumarla al costo de este mes.
                </p>
              </>
            )}
            <label className="block">
              Observaciones
              <textarea
                maxLength={1000}
                className={inputClass + ' mt-1 min-h-20 py-2'}
                value={l.notes}
                onChange={(e) => update({ notes: e.target.value })}
              />
            </label>
          </fieldset>
          <aside className="space-y-3 rounded-xl bg-slate-900 p-5 text-sm text-white lg:sticky lg:top-28">
            <h3 className="font-semibold">Composición en ARS</h3>
            {breakdown.map(([key, n]) => (
              <div className="flex justify-between gap-2 text-xs text-slate-300" key={key}>
                <span>{key}</span>
                <span className="tabular-nums">{money(n)}</span>
              </div>
            ))}
            {!charge && (
              <>
                <div className="flex justify-between border-t border-slate-700 pt-3">
                  <span>Neto</span>
                  {money(calc.net)}
                </div>
                <div className="flex justify-between">
                  <span>SAC a pagar</span>
                  {money(calc.due - calc.net)}
                </div>
              </>
            )}
            <div className="border-t border-slate-700 pt-3">
              Total a pagar<div className="text-2xl font-bold tabular-nums">{money(calc.due)}</div>
            </div>
            <div className="flex justify-between text-xs text-indigo-200">
              <span>Provisión SAC</span>
              {money(calc.reserve)}
            </div>
            <div className="flex justify-between font-semibold">
              <span>Costo EERR</span>
              {money(calc.cost)}
            </div>
            <button type="button" className="text-xs underline" onClick={copyDetail}>
              {copied || 'Copiar detalle de pago'}
            </button>
          </aside>
        </div>
        <footer className="sticky bottom-0 border-t border-slate-200 bg-white p-4">
          {error && (
            <p role="alert" className="mb-2 text-sm font-semibold text-red-700">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            {initial && !closed && (
              <button
                type="button"
                className="mr-auto text-sm font-semibold text-red-700"
                disabled={busy}
                onClick={onRemove}
              >
                Quitar fila
              </button>
            )}
            <button type="button" className={button} onClick={dismiss}>
              {closed ? 'Cerrar' : 'Cancelar'}
            </button>
            {!closed && (
              <button className={primary} disabled={busy || !l.key}>
                Guardar borrador
              </button>
            )}
          </div>
        </footer>
      </form>
    </dialog>
  );
}
