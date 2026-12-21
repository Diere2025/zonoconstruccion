'use client';

import { useEffect, useRef, useState } from 'react';
import { displayDate, type buildReport } from '@/lib/eerrNative/model';
import {
  exchangeStatuses,
  initialExchangeReview,
  recognizedAmountStatuses,
  restoredCostStatuses,
  validateExchangeReview,
  type ExchangeReview,
  type ExchangeStatus,
  type FaultResponsibility,
} from '@/lib/eerrNative/exchanges';

type Report = ReturnType<typeof buildReport>;
type Exchange = Report['exchanges'][number];
type PureReturn = Report['returns'][number];

const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });
const field = 'block w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-slate-900';

const responsibilityLabels: Record<FaultResponsibility, string> = {
  cliente: 'Cliente / buen estado',
  proveedor: 'Proveedor externo',
  fabrica: 'Fábrica propia',
  fletero: 'Transporte / Fletero',
  zono: 'Asumido por Zono',
};

const factoryDispositionLabels: Record<string, string> = {
  inutilizable: 'Inutilizable',
  para_reparar: 'Para reparar',
  recuperable: 'Recuperable',
};

export default function NativeEerrExchanges({
  exchanges,
  returns = [],
  canReview,
  onSave,
}: {
  exchanges: Exchange[];
  returns?: PureReturn[];
  canReview: boolean;
  onSave: (id: string, review: ExchangeReview) => Promise<void>;
}) {
  const [selected, setSelected] = useState<Exchange | null>(null);
  const [draft, setDraft] = useState<ExchangeReview>(initialExchangeReview);
  const [recognizedInput, setRecognizedInput] = useState('');
  const [restoredInput, setRestoredInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const statusField = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (selected) statusField.current?.focus();
  }, [selected]);

  function edit(exchange: Exchange) {
    const existing = exchange.review;
    const hint = exchange.context?.detailHint ?? null;
    const suggestedStatus: ExchangeStatus =
      exchange.effectiveStatus !== 'pending'
        ? exchange.effectiveStatus
        : hint?.suggestedStatus ?? 'pending';
    const suggestedRestoredCost =
      restoredCostStatuses.has(suggestedStatus)
        ? exchange.restoredCost > 0
          ? exchange.restoredCost
          : hint?.suggestFullRestoredCost && exchange.cost > 0
            ? exchange.cost
            : null
        : null;
    const defaultNoteParts = [
      exchange.context?.claimCode || '',
      exchange.context?.orderDetail || exchange.context?.detail || '',
    ].filter(Boolean);
    const baseReview: ExchangeReview = existing
      ? { ...existing, restored_cost: existing.restored_cost ?? null }
      : {
          status: suggestedStatus,
          supplier:
            suggestedStatus.startsWith('supplier_') || suggestedStatus === 'carrier_charged'
              ? exchange.context?.suggestedSupplier || hint?.suggestedSupplier || ''
              : '',
          recognized_amount: null,
          restored_cost: suggestedRestoredCost,
          note: defaultNoteParts.join(' — ').slice(0, 400),
          version: 0,
        };
    setSelected(exchange);
    setDraft(baseReview);
    setRecognizedInput(baseReview.recognized_amount == null ? '' : String(baseReview.recognized_amount));
    setRestoredInput(baseReview.restored_cost == null ? '' : String(baseReview.restored_cost));
    setError('');
  }

  const supplierReview = draft.status.startsWith('supplier_');
  const carrierReview = draft.status === 'carrier_charged';
  const allowsRecognized = recognizedAmountStatuses.has(draft.status);
  const allowsRestored = restoredCostStatuses.has(draft.status);

  const previewRecovery = allowsRecognized
    ? Number(recognizedInput) > 0
      ? Number(recognizedInput)
      : 0
    : allowsRestored
      ? restoredInput !== '' && Number(restoredInput) >= 0
        ? Number(restoredInput)
        : (draft.status === 'restocked' || draft.status === 'own_reusable') && selected?.context?.returnedCostComplete
          ? selected.context.returnedCost
          : 0
      : 0;

  async function save() {
    if (!selected || saving) return;
    setError('');
    try {
      const review = validateExchangeReview({
        ...draft,
        recognized_amount: allowsRecognized && recognizedInput.trim() !== '' ? Number(recognizedInput) : null,
        restored_cost: allowsRestored && restoredInput.trim() !== '' ? Number(restoredInput) : null,
      });
      setSaving(true);
      await onSave(selected.id, review);
      setSelected(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la revisión.');
    } finally {
      setSaving(false);
    }
  }

  const totalReplacement = exchanges.reduce((sum, e) => sum + e.cost, 0);
  const totalRestoredExchanges = exchanges.reduce((sum, e) => sum + e.restoredCost, 0);
  const totalRestoredReturns = returns.reduce((sum, r) => sum + r.restoredCost, 0);
  const totalRestored = totalRestoredExchanges + totalRestoredReturns;
  const totalNetCmv = totalReplacement - totalRestored;
  const totalRevenueAdj =
    exchanges.reduce((sum, e) => sum + e.revenueImpact, 0) +
    returns.reduce((sum, r) => sum + r.revenueImpact, 0);
  const pendingCount = exchanges.filter(e => e.needsReview).length;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="font-semibold">Cambios y devoluciones · impacto en EERR</h2>
        <p className="text-sm text-slate-600">
          Cada cambio suma el costo del producto entregado y descuenta del CMV el costo restituido o recupero según el
          destino y responsable de la mercadería devuelta (reingreso a stock, proveedor, fábrica propia o fletero).
        </p>
      </div>

      {(exchanges.length > 0 || returns.length > 0) && (
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
            <div className="text-xs text-slate-600">Costo reposición entregado</div>
            <div className="mt-0.5 text-base font-bold tabular-nums">{money.format(totalReplacement)}</div>
            <div className="text-xs text-slate-500">
              {exchanges.length} {exchanges.length === 1 ? 'cambio' : 'cambios'}
              {pendingCount > 0 ? ` · ${pendingCount} pendiente${pendingCount === 1 ? '' : 's'}` : ' · todos definidos'}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
            <div className="text-xs text-emerald-800">Costo restituido / recupero</div>
            <div className="mt-0.5 text-base font-bold tabular-nums text-emerald-900">
              {totalRestored > 0 ? `−${money.format(totalRestored)}` : money.format(0)}
            </div>
            <div className="text-xs text-emerald-700">Se acredita reduciendo el CMV</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-600">Impacto neto en CMV</div>
            <div className="mt-0.5 text-base font-bold tabular-nums">{money.format(totalNetCmv)}</div>
            <div className="text-xs text-slate-500">Reposición menos restituido</div>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-3">
            <div className="text-xs text-slate-600">Ajuste neto en Ventas</div>
            <div className={`mt-0.5 text-base font-bold tabular-nums ${totalRevenueAdj < 0 ? 'text-rose-700' : totalRevenueAdj > 0 ? 'text-emerald-700' : ''}`}>
              {totalRevenueAdj > 0 ? `+${money.format(totalRevenueAdj)}` : money.format(totalRevenueAdj)}
            </div>
            <div className="text-xs text-slate-500">Diferencias de cambio y devoluciones</div>
          </div>
        </div>
      )}

      {!canReview && (
        <p role="status" className="text-sm text-amber-800">
          El seguimiento todavía no está habilitado para guardar.
        </p>
      )}

      {exchanges.length === 0 ? (
        <p className="text-sm text-slate-600">No hay cambios entregados en el período.</p>
      ) : (
        <div className="overflow-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b text-xs text-slate-600">
                <th className="p-2">Fecha</th>
                <th className="p-2">Cambio y reposición</th>
                <th className="p-2">Devuelto por cliente / Detalle</th>
                <th className="p-2 text-right">Impacto EERR</th>
                <th className="p-2">Estado / Responsable</th>
                <th className="p-2"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody>
              {[...exchanges]
                .sort((a, b) => b.day.localeCompare(a.day) || a.code.localeCompare(b.code))
                .map(exchange => (
                  <tr key={exchange.id} className="border-b align-top">
                    <td className="whitespace-nowrap p-2">{displayDate(exchange.day)}</td>
                    <td className="min-w-44 p-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong>{exchange.code}</strong>
                        {exchange.context?.claimCode && (
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-semibold text-indigo-800">
                            {exchange.context.claimCode}
                          </span>
                        )}
                        {exchange.context?.originalOrderCode && (
                          <span className="text-[11px] text-slate-500">
                            Orig. {exchange.context.originalOrderCode}
                          </span>
                        )}
                      </div>
                      {exchange.products.map(({ name, quantity }, i) => (
                        <span key={i} className="block text-xs text-slate-600">
                          {quantity} × {name}
                        </span>
                      ))}
                    </td>
                    <td className="min-w-56 max-w-sm p-2">
                      {exchange.context && exchange.context.returnedItems.length > 0 ? (
                        <div className="space-y-1">
                          {exchange.context.returnedItems.map((item, idx) => (
                            <div key={idx} className="text-xs">
                              <div className="font-medium text-slate-800">
                                {item.quantity} × {item.productName}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <span
                                  className={`rounded px-1.5 py-0.5 font-medium ${
                                    item.restockAction === 'reingreso_stock'
                                      ? 'bg-emerald-50 text-emerald-800'
                                      : 'bg-amber-50 text-amber-900'
                                  }`}
                                >
                                  {item.restockAction === 'reingreso_stock'
                                    ? 'Reingresa a stock'
                                    : `Defectuoso · ${responsibilityLabels[item.faultResponsibility]}${
                                        item.factoryDisposition
                                          ? ` (${factoryDispositionLabels[item.factoryDisposition] || item.factoryDisposition})`
                                          : ''
                                      }`}
                                </span>
                                {item.responsibleName && (
                                  <span className="text-slate-600">{item.responsibleName}</span>
                                )}
                                <span className="text-slate-500 tabular-nums">
                                  {item.totalCost != null ? `Costo ${money.format(item.totalCost)}` : 'Sin costo'}
                                </span>
                              </div>
                            </div>
                          ))}
                          {exchange.context.orderDetail && (
                            <p className="whitespace-pre-wrap break-words text-[11px] text-slate-500">
                              {exchange.context.orderDetail}
                            </p>
                          )}
                        </div>
                      ) : exchange.context && (exchange.context.orderDetail || exchange.context.detail) ? (
                        <div className="space-y-1">
                          {exchange.context.detailHint && (
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${
                                exchange.context.detailHint.kind === 'restock' ||
                                exchange.context.detailHint.kind === 'return_only_restock'
                                  ? 'bg-emerald-50 text-emerald-800'
                                  : exchange.context.detailHint.kind === 'missing_item_delivery'
                                    ? 'bg-sky-50 text-sky-800'
                                    : exchange.context.detailHint.kind === 'no_return'
                                      ? 'bg-slate-100 text-slate-700'
                                      : 'bg-amber-50 text-amber-900'
                              }`}
                            >
                              {exchange.context.detailHint.conditionLabel}
                            </span>
                          )}
                          {exchange.context.orderDetail && (
                            <p className="whitespace-pre-wrap break-words text-xs text-slate-800">
                              {exchange.context.orderDetail}
                            </p>
                          )}
                          {exchange.context.detail &&
                            exchange.context.detail !== exchange.context.orderDetail && (
                              <p className="whitespace-pre-wrap break-words text-[11px] text-slate-500">
                                Reclamo: {exchange.context.detail}
                              </p>
                            )}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">Sin detalle de devolución registrado</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap p-2 text-right tabular-nums">
                      <div className="text-xs text-slate-600">Rep. {money.format(exchange.cost)}</div>
                      {exchange.restoredCost > 0 && (
                        <div className="text-xs font-medium text-emerald-700">
                          Rest. −{money.format(exchange.restoredCost)}
                        </div>
                      )}
                      <div className="font-semibold text-slate-900">
                        CMV neto {money.format(exchange.netCmvImpact)}
                      </div>
                      {exchange.revenueImpact !== 0 && (
                        <div
                          className={`text-xs font-medium ${
                            exchange.revenueImpact > 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          Ventas {exchange.revenueImpact > 0 ? '+' : ''}
                          {money.format(exchange.revenueImpact)}
                        </div>
                      )}
                      {exchange.costIncomplete && (
                        <span className="block text-xs text-amber-800">Costo reposición incompleto</span>
                      )}
                    </td>
                    <td className="min-w-44 p-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-xs font-medium ${
                            exchange.needsReview
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-emerald-50 text-emerald-800'
                          }`}
                        >
                          {exchangeStatuses[exchange.effectiveStatus]}
                        </span>
                        {exchange.derivedFromPostventa && !exchange.review && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                            Desde Postventa
                          </span>
                        )}
                      </div>
                      {exchange.review?.supplier && (
                        <span className="mt-0.5 block text-xs text-slate-700">{exchange.review.supplier}</span>
                      )}
                      {!exchange.review?.supplier && exchange.context?.suggestedSupplier && (
                        <span className="mt-0.5 block text-xs text-slate-500">
                          Sugerido: {exchange.context.suggestedSupplier}
                        </span>
                      )}
                      {exchange.review?.note && (
                        <span className="mt-0.5 block whitespace-pre-wrap break-words text-xs text-slate-600">
                          {exchange.review.note}
                        </span>
                      )}
                    </td>
                    <td className="p-2">
                      <button
                        type="button"
                        disabled={!canReview || saving}
                        onClick={() => edit(exchange)}
                        className="text-indigo-700 underline disabled:opacity-40"
                      >
                        Revisar<span className="sr-only"> {exchange.code}</span>
                      </button>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <form
          onSubmit={event => {
            event.preventDefault();
            void save();
          }}
          className="space-y-3 rounded-lg border border-indigo-200 bg-indigo-50/30 p-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold">
                Revisión de {selected.code}
                {selected.context?.claimCode ? ` · ${selected.context.claimCode}` : ''}
              </h3>
              <p className="text-xs text-slate-600">
                Costo de reposición: <strong>{money.format(selected.cost)}</strong>
                {selected.context && selected.context.returnedCost > 0 && (
                  <>
                    {' '}· Costo valuado devuelto: <strong>{money.format(selected.context.returnedCost)}</strong>
                  </>
                )}
              </p>
              {selected.context?.orderDetail && (
                <p className="mt-1 rounded bg-white/80 px-2 py-1 text-xs text-slate-700">
                  <strong>Detalle del pedido:</strong> {selected.context.orderDetail}
                </p>
              )}
              {selected.context?.detailHint && !selected.review && (
                <p className="mt-1 text-xs text-indigo-800">
                  Sugerencia detectada del detalle: <strong>{selected.context.detailHint.conditionLabel}</strong>
                </p>
              )}
            </div>
            <div className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs">
              Impacto neto CMV estimado:{' '}
              <strong className="tabular-nums">{money.format(selected.cost - previewRecovery)}</strong>
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded bg-rose-50 px-3 py-2 text-sm text-rose-700">
              {error}
            </p>
          )}

          <fieldset disabled={saving || !canReview} className="grid gap-3 text-sm sm:grid-cols-2">
            <label>
              Decisión y destino del producto devuelto
              <select
                ref={statusField}
                className={field}
                value={draft.status}
                onChange={event => {
                  const nextStatus = event.target.value as ExchangeStatus;
                  setDraft(prev => ({
                    ...prev,
                    status: nextStatus,
                    supplier:
                      nextStatus.startsWith('supplier_') || nextStatus === 'carrier_charged'
                        ? prev.supplier || selected.context?.suggestedSupplier || ''
                        : '',
                  }));
                  if ((nextStatus === 'restocked' || nextStatus === 'own_reusable') && restoredInput === '') {
                    const suggested =
                      selected.context && selected.context.returnedCost > 0
                        ? selected.context.returnedCost
                        : selected.cost;
                    if (suggested > 0) setRestoredInput(String(suggested));
                  }
                }}
              >
                {Object.entries(exchangeStatuses).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            {(supplierReview || carrierReview) && (
              <label>
                {carrierReview ? 'Fletero / transporte (opcional)' : 'Proveedor'}
                <input
                  className={field}
                  required={supplierReview}
                  maxLength={160}
                  placeholder={carrierReview ? 'Ej: Fletero / chofer responsable' : 'Ej: Cooper, Daewoo...'}
                  value={draft.supplier}
                  onChange={event => setDraft({ ...draft, supplier: event.target.value })}
                />
              </label>
            )}

            {allowsRecognized && (
              <label>
                {carrierReview ? 'Importe imputado al fletero en ARS' : 'Importe reconocido por proveedor en ARS'}
                <input
                  className={field}
                  type="number"
                  min="0.01"
                  max="1000000000000"
                  step="0.01"
                  value={recognizedInput}
                  onChange={event => setRecognizedInput(event.target.value)}
                />
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span>Se descuenta del CMV como recupero.</span>
                  {selected.cost > 0 && (
                    <button
                      type="button"
                      className="text-indigo-700 underline"
                      onClick={() => setRecognizedInput(String(selected.cost))}
                    >
                      Usar costo reposición ({money.format(selected.cost)})
                    </button>
                  )}
                </div>
              </label>
            )}

            {allowsRestored && (
              <label>
                Costo restituido en ARS
                <input
                  className={field}
                  type="number"
                  min="0"
                  max="1000000000000"
                  step="0.01"
                  value={restoredInput}
                  onChange={event => setRestoredInput(event.target.value)}
                />
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span>Se acredita en el CMV al reingresar o recuperar la unidad.</span>
                  {selected.context && selected.context.returnedCost > 0 && (
                    <button
                      type="button"
                      className="text-indigo-700 underline"
                      onClick={() => setRestoredInput(String(selected.context!.returnedCost))}
                    >
                      Usar costo devuelto ({money.format(selected.context.returnedCost)})
                    </button>
                  )}
                  {selected.cost > 0 && (
                    <button
                      type="button"
                      className="text-indigo-700 underline"
                      onClick={() => setRestoredInput(String(selected.cost))}
                    >
                      Usar costo reposición ({money.format(selected.cost)})
                    </button>
                  )}
                </div>
              </label>
            )}

            <label className="sm:col-span-2">
              Detalle o referencia del comprobante
              <textarea
                className={field}
                rows={3}
                required={draft.status !== 'pending'}
                maxLength={1500}
                placeholder={
                  supplierReview
                    ? 'Por ejemplo, reposición del proveedor o número de nota de crédito'
                    : carrierReview
                      ? 'Por ejemplo, descuento acordado en liquidación del fletero'
                      : 'Indicá el producto devuelto, su estado y qué se hizo con él'
                }
                value={draft.note}
                onChange={event => setDraft({ ...draft, note: event.target.value })}
              />
            </label>

            <div className="flex gap-3 sm:col-span-2">
              <button className="rounded bg-indigo-700 px-3 py-2 text-white" type="submit">
                {saving ? 'Guardando…' : 'Guardar y recalcular EERR'}
              </button>
              <button className="underline" type="button" onClick={() => setSelected(null)}>
                Cancelar
              </button>
            </div>
          </fieldset>
        </form>
      )}

      {returns.length > 0 && (
        <div className="space-y-2 border-t border-slate-200 pt-4">
          <h3 className="font-semibold">Devoluciones y bonificaciones sin pedido CAMB ({returns.length})</h3>
          <p className="text-xs text-slate-600">
            Restan el reintegro o bonificación de Ventas y acreditan el costo en CMV únicamente si la mercadería devuelta reingresó a stock.
          </p>
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-slate-600">
                  <th className="p-2">Fecha</th>
                  <th className="p-2">Reclamo / Pedido</th>
                  <th className="p-2">Mercadería devuelta</th>
                  <th className="p-2 text-right">Ajuste Ventas</th>
                  <th className="p-2 text-right">Costo restituido</th>
                  <th className="p-2 text-right">Impacto neto</th>
                </tr>
              </thead>
              <tbody>
                {[...returns]
                  .sort((a, b) => b.day.localeCompare(a.day))
                  .map(ret => (
                    <tr key={ret.id} className="border-b align-top">
                      <td className="whitespace-nowrap p-2">{displayDate(ret.day)}</td>
                      <td className="p-2">
                        <strong>{ret.claimCode || ret.originalOrderCode || ret.id.slice(0, 8)}</strong>
                        {ret.originalOrderCode && ret.claimCode && (
                          <span className="ml-1.5 text-xs text-slate-500">Orig. {ret.originalOrderCode}</span>
                        )}
                        {ret.customerName && <span className="block text-xs text-slate-600">{ret.customerName}</span>}
                        {ret.note && <span className="block text-xs text-slate-500">{ret.note}</span>}
                      </td>
                      <td className="p-2">
                        {ret.returnedItems.length > 0 ? (
                          ret.returnedItems.map((item, idx) => (
                            <div key={idx} className="text-xs">
                              {item.quantity} × {item.productName}{' '}
                              <span
                                className={
                                  item.restockAction === 'reingreso_stock' ? 'text-emerald-700' : 'text-amber-800'
                                }
                              >
                                ({item.restockAction === 'reingreso_stock' ? 'Reingresa a stock' : 'Defectuoso'})
                              </span>
                            </div>
                          ))
                        ) : (
                          <span className="text-xs text-slate-400">Bonificación / sin retiro</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums text-rose-700">
                        {money.format(ret.revenueImpact)}
                      </td>
                      <td className="whitespace-nowrap p-2 text-right tabular-nums text-emerald-700">
                        {ret.restoredCost > 0 ? `−${money.format(ret.restoredCost)}` : money.format(0)}
                      </td>
                      <td className="whitespace-nowrap p-2 text-right font-semibold tabular-nums">
                        {money.format(ret.netImpact)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
