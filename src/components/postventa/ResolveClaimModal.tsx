'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Package,
  Search,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { formatPrice } from '@/lib/utils';
import {
  CustomerClaimRecord,
  DECISION_TYPES,
  DecisionType,
} from './types';
import {
  RECOVERY_DISPOSITION_OPTIONS,
  type DeliveryMode,
  type RecoveryDisposition,
} from '@/lib/postventa/claimMessages';

type FaultResponsibility = 'cliente' | 'proveedor' | 'fabrica' | 'fletero' | 'zono';
type FactoryDisposition = 'inutilizable' | 'para_reparar' | 'recuperable';

interface ReturnLine {
  id: string;
  product_id: string;
  product_name: string;
  max_qty: number;
  unit_price: number;
  returned_qty: number;
  restock_action: 'reingreso_stock' | 'descarte_defectuoso';
  fault_responsibility: FaultResponsibility;
  factory_disposition: FactoryDisposition | null;
  responsible_name: string;
  mark_warranty: boolean;
  serial_number: string;
  warranty_issue: string;
}

const RESPONSIBILITY_OPTIONS: Array<{ value: FaultResponsibility; label: string; hint: string }> = [
  { value: 'proveedor', label: 'Proveedor externo (Garantía)', hint: 'Se reclama reposición o nota de crédito al proveedor' },
  { value: 'fabrica', label: 'Fábrica propia (AquaFort / BioFort)', hint: 'Definir si es inutilizable, para reparar o recuperable' },
  { value: 'fletero', label: 'Transporte / Fletero', hint: 'Daño en envío imputable al fletero' },
  { value: 'zono', label: 'Asumido por Zono', hint: 'Pérdida absorbida directamente en el CMV' },
];

const FACTORY_DISPOSITIONS: Array<{ value: FactoryDisposition; label: string }> = [
  { value: 'inutilizable', label: 'Inutilizable (pérdida CMV)' },
  { value: 'para_reparar', label: 'Para reparar / outlet' },
  { value: 'recuperable', label: 'Recuperable (restituye costo)' },
];

function inferDefaultLineAccounting(
  productName: string,
  opType: DecisionType,
  claimCategory?: string | null
): {
  restock_action: 'reingreso_stock' | 'descarte_defectuoso';
  fault_responsibility: FaultResponsibility;
  factory_disposition: FactoryDisposition | null;
  mark_warranty: boolean;
} {
  const isOwnBrand = /\b(aquafort|biofort)\b/i.test(productName || '');
  if (claimCategory === 'danio_transporte') {
    return {
      restock_action: 'descarte_defectuoso',
      fault_responsibility: 'fletero',
      factory_disposition: null,
      mark_warranty: false,
    };
  }
  if (opType === 'garantia' || claimCategory === 'falla_producto') {
    if (isOwnBrand) {
      return {
        restock_action: 'descarte_defectuoso',
        fault_responsibility: 'fabrica',
        factory_disposition: 'inutilizable',
        mark_warranty: false,
      };
    }
    return {
      restock_action: 'descarte_defectuoso',
      fault_responsibility: 'proveedor',
      factory_disposition: null,
      mark_warranty: true,
    };
  }
  return {
    restock_action: 'reingreso_stock',
    fault_responsibility: claimCategory === 'error_despacho' ? 'zono' : 'cliente',
    factory_disposition: null,
    mark_warranty: false,
  };
}

interface ExchangeLine {
  product_id: string;
  product_name: string;
  sku?: string;
  stock?: number;
  quantity: number;
  unit_price: number;
}

interface Props {
  claim: CustomerClaimRecord | null;
  allProducts: Array<{ id: string; name: string; sku?: string; price: number; stock_current?: number; stock_physical?: number }>;
  paymentMethods: Array<{ id: string; name: string }>;
  apiFetch: (path: string, init?: RequestInit) => Promise<Record<string, unknown>>;
  onClose: () => void;
  onResolved: (
    claim: CustomerClaimRecord,
    meta: {
      exchangeOrderCode?: string;
      clientMessage?: string;
      createdProviderTickets?: Array<{ id: string; ticket_code: string; supplier_name: string }>;
      createdOutletUnits?: Array<{ id: string; code: string }>;
      operationalSheetsSync?: {
        central?: { success?: boolean; rowNumbers?: number[]; message?: string };
        deliveriesCurrent?: { success?: boolean; rowNumbers?: number[]; message?: string };
      };
    }
  ) => void;
}

export default function ResolveClaimModal({
  claim,
  allProducts,
  paymentMethods,
  apiFetch,
  onClose,
  onResolved,
}: Props) {
  const [opType, setOpType] = useState<DecisionType>('cambio');
  const [loadingOrder, setLoadingOrder] = useState(false);
  const [returnLines, setReturnLines] = useState<ReturnLine[]>([]);
  const [exchangeLines, setExchangeLines] = useState<ExchangeLine[]>([]);
  const [productQuery, setProductQuery] = useState('');
  const [showCatalog, setShowCatalog] = useState(false);

  const [createLogisticsOrder, setCreateLogisticsOrder] = useState(true);
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode>('envio');
  const [recoveryDisposition, setRecoveryDisposition] = useState<RecoveryDisposition>('pendiente');
  const [recoveryNotes, setRecoveryNotes] = useState('');
  const [providerName, setProviderName] = useState('');
  const [settlementMethod, setSettlementMethod] = useState<'sin_diferencia' | 'caja' | 'cuenta_corriente'>('sin_diferencia');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [bonificationAmount, setBonificationAmount] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!claim) return;
    const initialType: DecisionType = claim.decision_type || 'cambio';
    setOpType(initialType);
    setExchangeLines([]);
    setProductQuery('');
    setShowCatalog(false);
    setCreateLogisticsOrder(initialType !== 'bonificacion');
    setDeliveryMode(claim.delivery_mode === 'retiro_deposito' ? 'retiro_deposito' : 'envio');
    setRecoveryDisposition(
      claim.recovery_disposition && claim.recovery_disposition !== 'pendiente'
        ? claim.recovery_disposition
        : initialType === 'garantia' || claim.claim_category === 'falla_producto'
          ? /\b(aquafort|biofort)\b/i.test(claim.product_type || '')
            ? 'fabrica_perdida'
            : 'cambio_proveedor'
          : claim.claim_category === 'danio_transporte'
            ? 'fletero'
            : claim.claim_category === 'faltante'
              ? 'sin_retiro'
              : 'reingreso_stock'
    );
    setRecoveryNotes(claim.recovery_notes || '');
    setProviderName('');
    setSettlementMethod('sin_diferencia');
    setBonificationAmount('');
    setResolutionNotes(claim.decision_notes || '');
    setError('');

    const cashMethod = paymentMethods.find(p => /efectivo|^contado$/i.test(p.name || ''));
    setPaymentMethodId(cashMethod?.id || paymentMethods[0]?.id || '');

    async function loadOrderItems() {
      if (!claim?.order_id) {
        setReturnLines([]);
        return;
      }
      setLoadingOrder(true);
      try {
        const { data } = await supabase
          .from('order_items')
          .select('id, product_id, product_name, quantity, unit_price')
          .eq('order_id', claim.order_id);

        const affectedList = Array.isArray(claim.affected_items) ? claim.affected_items : [];
        const lines: ReturnLine[] = (data || []).map((item: { id: string; product_id: string; product_name: string; quantity?: number; unit_price?: number }) => {
          const matched = affectedList.find(
            a => (a.product_id && a.product_id === item.product_id) || a.product_name === item.product_name
          );
          const defaults = inferDefaultLineAccounting(item.product_name, initialType, claim.claim_category);
          return {
            id: item.id,
            product_id: item.product_id,
            product_name: item.product_name,
            max_qty: Number(item.quantity || 1),
            unit_price: Number(item.unit_price || 0),
            returned_qty: matched ? Math.min(Number(item.quantity || 1), Number(matched.affected_qty || 1)) : 0,
            restock_action: defaults.restock_action,
            fault_responsibility: defaults.fault_responsibility,
            factory_disposition: defaults.factory_disposition,
            responsible_name: '',
            mark_warranty: defaults.mark_warranty,
            serial_number: '',
            warranty_issue: claim.detail || '',
          };
        });
        setReturnLines(lines);
        // Si los productos devueltos del pedido son de fabricación propia (AquaFort/BioFort)
        // y todavía no tenía un destino guardado, cambiar el default de 'cambio_proveedor' a 'fabrica_perdida'.
        const hasOwnBrandReturn = lines.some(
          l => (l.returned_qty > 0 || lines.length === 1) && /\b(aquafort|biofort)\b/i.test(l.product_name || '')
        );
        if (
          hasOwnBrandReturn &&
          (!claim.recovery_disposition || claim.recovery_disposition === 'pendiente') &&
          (initialType === 'garantia' || claim.claim_category === 'falla_producto')
        ) {
          setRecoveryDisposition(prev => (prev === 'cambio_proveedor' ? 'fabrica_perdida' : prev));
        }
      } catch {
        setReturnLines([]);
      } finally {
        setLoadingOrder(false);
      }
    }

    loadOrderItems();
  }, [claim, paymentMethods]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    return allProducts
      .filter(p => !q || p.name.toLowerCase().includes(q) || (p.sku && p.sku.toLowerCase().includes(q)))
      .slice(0, 35);
  }, [allProducts, productQuery]);

  if (!claim) return null;

  const totalReturned = returnLines.reduce((sum, l) => sum + l.returned_qty * l.unit_price, 0);
  const totalExchange = exchangeLines.reduce((sum, l) => sum + l.quantity * l.unit_price, 0);
  const differenceAmount =
    opType === 'bonificacion'
      ? -Math.abs(Number(bonificationAmount || 0))
      : totalExchange - totalReturned;

  function handleAddExchangeProduct(prod: {
    id: string;
    name: string;
    sku?: string;
    price: number;
    stock_current?: number;
    stock_physical?: number;
  }) {
    if (exchangeLines.some(l => l.product_id === prod.id)) return;
    const matchedReturn = returnLines.find(r => r.returned_qty > 0 && r.product_id === prod.id);
    setExchangeLines(prev => [
      ...prev,
      {
        product_id: prod.id,
        product_name: prod.name,
        sku: prod.sku,
        stock: prod.stock_current ?? prod.stock_physical ?? 0,
        quantity: matchedReturn ? matchedReturn.returned_qty : 1,
        unit_price: matchedReturn ? matchedReturn.unit_price : Number(prod.price || 0),
      },
    ]);
    setProductQuery('');
    setShowCatalog(false);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!claim) return;
    setError('');

    const activeReturns = returnLines
      .filter(l => l.returned_qty > 0)
      .map(l => ({
        product_id: l.product_id,
        product_name: l.product_name,
        quantity: l.returned_qty,
        unit_price: l.unit_price,
        restock_action: l.restock_action,
        fault_responsibility: l.restock_action === 'reingreso_stock' ? 'cliente' : l.fault_responsibility,
        factory_disposition:
          l.restock_action === 'descarte_defectuoso' && l.fault_responsibility === 'fabrica'
            ? l.factory_disposition || 'inutilizable'
            : null,
        responsible_name:
          l.restock_action === 'descarte_defectuoso' && (l.fault_responsibility === 'proveedor' || l.fault_responsibility === 'fletero')
            ? l.responsible_name.trim()
            : '',
        mark_warranty: l.restock_action === 'descarte_defectuoso' && (l.mark_warranty || l.fault_responsibility === 'proveedor'),
        serial_number: l.serial_number,
        warranty_issue: l.warranty_issue,
      }));

    if (activeReturns.length === 0 && exchangeLines.length === 0 && !resolutionNotes.trim()) {
      setError('Seleccioná los productos del cambio/devolución o escribí una nota de resolución.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/admin/claims', {
        method: 'PATCH',
        body: JSON.stringify({
          id: claim.id,
          action: 'execute-resolution',
          opType,
          returnedItems: activeReturns,
          exchangeItems: exchangeLines,
          createLogisticsOrder: createLogisticsOrder && opType !== 'bonificacion',
          deliveryMode,
          recoveryDisposition,
          recoveryNotes: recoveryNotes.trim(),
          providerName: providerName.trim(),
          settlementMethod: differenceAmount === 0 ? 'sin_diferencia' : settlementMethod,
          paymentMethodId: differenceAmount !== 0 && settlementMethod !== 'sin_diferencia' ? paymentMethodId : null,
          bonificationAmount: opType === 'bonificacion' ? Number(bonificationAmount || 0) : 0,
          resolutionNotes: resolutionNotes.trim(),
        }),
      });
      onResolved(res.claim as CustomerClaimRecord, {
        exchangeOrderCode: typeof res.exchangeOrderCode === 'string' ? res.exchangeOrderCode : undefined,
        clientMessage: typeof res.clientMessage === 'string' ? res.clientMessage : undefined,
        createdProviderTickets: Array.isArray(res.createdProviderTickets)
          ? (res.createdProviderTickets as Array<{ id: string; ticket_code: string; supplier_name: string }>)
          : undefined,
        createdOutletUnits: Array.isArray(res.createdOutletUnits)
          ? (res.createdOutletUnits as Array<{ id: string; code: string }>)
          : undefined,
        operationalSheetsSync: res.operationalSheetsSync as
          | {
              central?: { success?: boolean; rowNumbers?: number[]; message?: string };
              deliveriesCurrent?: { success?: boolean; rowNumbers?: number[]; message?: string };
            }
          | undefined,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar la resolución.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
              {claim.workflow_stage === 'en_evaluacion'
                ? `Aprobar y Cargar Resolución · ${claim.claim_code}`
                : `Cargar Resolución · ${claim.claim_code}`}
            </span>
            <h2 className="mt-1 text-lg font-bold text-slate-900">
              {claim.workflow_stage === 'en_evaluacion'
                ? `Aprobar y Ejecutar Cambio / Dev. · ${claim.customer_name}`
                : `Ejecutar Cambio / Devolución · ${claim.customer_name}`}
            </h2>
            <p className="text-xs text-slate-500">
              {claim.workflow_stage === 'en_evaluacion'
                ? 'Aprueba el reclamo, genera la acción logística, registra el destino/recupero y redacta el mensaje para el cliente en un solo paso.'
                : `Reclamo aprobado${claim.decided_by_name ? ` por ${claim.decided_by_name}` : ''}.`}
              {claim.order_code ? ` Pedido original: ${claim.order_code}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-5 overflow-y-auto p-6">
            {/* Tipo de resolución */}
            <div>
              <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-slate-500">
                1. Tipo de resolución
              </label>
              <div className="flex flex-wrap gap-1.5">
                {DECISION_TYPES.map(dt => (
                  <button
                    key={dt.value}
                    type="button"
                    onClick={() => {
                      setOpType(dt.value);
                      if (dt.value === 'bonificacion') setCreateLogisticsOrder(false);
                      if (dt.value === 'garantia') {
                        setReturnLines(prev =>
                          prev.map(l => {
                            const defaults = inferDefaultLineAccounting(l.product_name, 'garantia', claim.claim_category);
                            return {
                              ...l,
                              restock_action: 'descarte_defectuoso',
                              fault_responsibility: defaults.fault_responsibility,
                              factory_disposition: defaults.factory_disposition,
                              mark_warranty: defaults.mark_warranty,
                            };
                          })
                        );
                      }
                    }}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                      opType === dt.value
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {dt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Mercadería que vuelve del cliente */}
            {opType !== 'bonificacion' && (
              <div className="space-y-2">
                <label className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <Package className="h-3.5 w-3.5" />
                  2. Mercadería que vuelve del cliente (retiro / devolución)
                </label>

                {loadingOrder ? (
                  <div className="flex items-center gap-2 rounded-xl border border-slate-200 p-4 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" /> Cargando productos del pedido original...
                  </div>
                ) : returnLines.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                    Este reclamo no tiene ítems vinculados de un pedido del ERP (o es solo entrega de faltante). Continuá con los productos de reemplazo o notas de cierre.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {returnLines.map((line, idx) => (
                      <div key={line.id} className="space-y-2.5 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-slate-900">{line.product_name}</div>
                            <div className="text-[11px] text-slate-500">
                              Pedido: {line.max_qty} un. · {formatPrice(line.unit_price)} c/u
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-slate-500">Devuelve:</span>
                            <select
                              value={line.returned_qty}
                              onChange={e =>
                                setReturnLines(prev =>
                                  prev.map((x, i) => (i === idx ? { ...x, returned_qty: Number(e.target.value) } : x))
                                )
                              }
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold"
                            >
                              {Array.from({ length: line.max_qty + 1 }, (_, n) => (
                                <option key={n} value={n}>
                                  {n}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        {line.returned_qty > 0 && (
                          <div className="space-y-2.5 border-t border-dashed border-slate-100 pt-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setReturnLines(prev =>
                                    prev.map((x, i) =>
                                      i === idx
                                        ? {
                                            ...x,
                                            restock_action: 'reingreso_stock',
                                            fault_responsibility: 'cliente',
                                            factory_disposition: null,
                                            mark_warranty: false,
                                          }
                                        : x
                                    )
                                  )
                                }
                                className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                                  line.restock_action === 'reingreso_stock'
                                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                    : 'border-slate-200 bg-white text-slate-500'
                                }`}
                              >
                                Reingresar a stock (buen estado)
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setReturnLines(prev =>
                                    prev.map((x, i) => {
                                      if (i !== idx) return x;
                                      const defaults = inferDefaultLineAccounting(x.product_name, 'garantia', claim.claim_category);
                                      return {
                                        ...x,
                                        restock_action: 'descarte_defectuoso',
                                        fault_responsibility: x.fault_responsibility === 'cliente' ? defaults.fault_responsibility : x.fault_responsibility,
                                        factory_disposition:
                                          (x.fault_responsibility === 'cliente' ? defaults.fault_responsibility : x.fault_responsibility) === 'fabrica'
                                            ? x.factory_disposition || 'inutilizable'
                                            : null,
                                        mark_warranty:
                                          (x.fault_responsibility === 'cliente' ? defaults.fault_responsibility : x.fault_responsibility) === 'proveedor',
                                      };
                                    })
                                  )
                                }
                                className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                                  line.restock_action === 'descarte_defectuoso'
                                    ? 'border-red-300 bg-red-50 text-red-700'
                                    : 'border-slate-200 bg-white text-slate-500'
                                }`}
                              >
                                Defectuoso / En mal estado
                              </button>
                            </div>

                            {line.restock_action === 'reingreso_stock' ? (
                              <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[11px] font-medium text-emerald-800">
                                Impacto EERR: el producto vuelve a stock vendible y su costo se restituye automáticamente en el CMV.
                              </div>
                            ) : (
                              <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5">
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  <div>
                                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-600">
                                      ¿A quién corresponde el costo / cambio?
                                    </label>
                                    <select
                                      value={line.fault_responsibility === 'cliente' ? 'zono' : line.fault_responsibility}
                                      onChange={e => {
                                        const nextResp = e.target.value as FaultResponsibility;
                                        setReturnLines(prev =>
                                          prev.map((x, i) =>
                                            i === idx
                                              ? {
                                                  ...x,
                                                  fault_responsibility: nextResp,
                                                  factory_disposition: nextResp === 'fabrica' ? x.factory_disposition || 'inutilizable' : null,
                                                  mark_warranty: nextResp === 'proveedor',
                                                }
                                              : x
                                          )
                                        );
                                      }}
                                      className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                                    >
                                      {RESPONSIBILITY_OPTIONS.map(opt => (
                                        <option key={opt.value} value={opt.value}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  {line.fault_responsibility === 'fabrica' && (
                                    <div>
                                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-600">
                                        Destino en fábrica
                                      </label>
                                      <select
                                        value={line.factory_disposition || 'inutilizable'}
                                        onChange={e =>
                                          setReturnLines(prev =>
                                            prev.map((x, i) =>
                                              i === idx
                                                ? { ...x, factory_disposition: e.target.value as FactoryDisposition }
                                                : x
                                            )
                                          )
                                        }
                                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                                      >
                                        {FACTORY_DISPOSITIONS.map(opt => (
                                          <option key={opt.value} value={opt.value}>
                                            {opt.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                  )}

                                  {(line.fault_responsibility === 'proveedor' || line.fault_responsibility === 'fletero') && (
                                    <div>
                                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wide text-slate-600">
                                        {line.fault_responsibility === 'proveedor' ? 'Proveedor (opcional)' : 'Fletero / transporte (opcional)'}
                                      </label>
                                      <input
                                        type="text"
                                        maxLength={160}
                                        value={line.responsible_name}
                                        onChange={e =>
                                          setReturnLines(prev =>
                                            prev.map((x, i) => (i === idx ? { ...x, responsible_name: e.target.value } : x))
                                          )
                                        }
                                        placeholder={line.fault_responsibility === 'proveedor' ? 'Ej: Cooper, Daewoo...' : 'Ej: Fletero / chofer'}
                                        className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                                      />
                                    </div>
                                  )}
                                </div>

                                {line.fault_responsibility === 'proveedor' && (
                                  <div className="flex flex-wrap items-center gap-3 pt-0.5">
                                    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={line.mark_warranty}
                                        onChange={e =>
                                          setReturnLines(prev =>
                                            prev.map((x, i) => (i === idx ? { ...x, mark_warranty: e.target.checked } : x))
                                          )
                                        }
                                        className="rounded border-slate-300 text-amber-600"
                                      />
                                      Registrar reclamo de garantía al proveedor
                                    </label>
                                    {line.mark_warranty && (
                                      <input
                                        type="text"
                                        value={line.serial_number}
                                        onChange={e =>
                                          setReturnLines(prev =>
                                            prev.map((x, i) => (i === idx ? { ...x, serial_number: e.target.value } : x))
                                          )
                                        }
                                        placeholder="N° de serie / lote (opcional)"
                                        className="flex-1 min-w-[160px] rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
                                      />
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Mercadería de reemplazo a entregar */}
            {(opType === 'cambio' || opType === 'despacho' || opType === 'garantia') && (
              <div className="space-y-2">
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                  3. Mercadería a entregar en reemplazo / reposición
                </label>

                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={productQuery}
                    onFocus={() => setShowCatalog(true)}
                    onChange={e => {
                      setProductQuery(e.target.value);
                      setShowCatalog(true);
                    }}
                    placeholder="Buscar producto del catálogo para agregar al cambio..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:bg-white focus:outline-none"
                  />
                  {showCatalog && (
                    <>
                      <div className="fixed inset-0 z-10" onClick={() => setShowCatalog(false)} />
                      <div className="absolute z-20 mt-1 max-h-52 w-full divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                        {filteredProducts.map(p => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => handleAddExchangeProduct(p)}
                            className="flex w-full items-center justify-between px-3.5 py-2 text-left text-xs hover:bg-blue-50/50"
                          >
                            <div>
                              <div className="font-semibold text-slate-900">{p.name}</div>
                              <div className="text-[11px] text-slate-500">
                                SKU: {p.sku || 'S/D'} · Stock: {p.stock_current ?? p.stock_physical ?? 0} un.
                              </div>
                            </div>
                            <span className="font-bold text-blue-700">{formatPrice(p.price)}</span>
                          </button>
                        ))}
                        {filteredProducts.length === 0 && (
                          <div className="p-3 text-center text-xs text-slate-400">Sin resultados</div>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {exchangeLines.length > 0 && (
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {exchangeLines.map((line, idx) => (
                      <div key={line.product_id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                        <div className="flex-1 min-w-[180px]">
                          <div className="text-sm font-semibold text-slate-900">{line.product_name}</div>
                          <div className="text-[11px] text-slate-500">Stock actual: {line.stock ?? 0} un.</div>
                        </div>
                        <div className="flex items-center gap-2 text-xs">
                          <label className="text-slate-500">Cant.:</label>
                          <input
                            type="number"
                            min={1}
                            value={line.quantity}
                            onChange={e =>
                              setExchangeLines(prev =>
                                prev.map((x, i) => (i === idx ? { ...x, quantity: Math.max(1, Number(e.target.value) || 1) } : x))
                              )
                            }
                            className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-center font-bold"
                          />
                          <label className="text-slate-500">Precio:</label>
                          <input
                            type="number"
                            min={0}
                            value={line.unit_price}
                            onChange={e =>
                              setExchangeLines(prev =>
                                prev.map((x, i) => (i === idx ? { ...x, unit_price: Math.max(0, Number(e.target.value) || 0) } : x))
                              )
                            }
                            className="w-24 rounded-lg border border-slate-200 px-2 py-1 text-right font-bold"
                          />
                          <button
                            type="button"
                            onClick={() => setExchangeLines(prev => prev.filter((_, i) => i !== idx))}
                            className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Monto de bonificación si corresponde */}
            {opType === 'bonificacion' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Monto de bonificación / nota de crédito ($)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bonificationAmount}
                  onChange={e => setBonificationAmount(e.target.value)}
                  placeholder="0"
                  className="w-48 rounded-xl border border-slate-200 px-3 py-2 text-sm font-bold"
                />
              </div>
            )}

            {/* Seguimiento de destino / recupero de la mercadería */}
            {opType !== 'bonificacion' && (
              <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600">
                    4. Seguimiento / destino de la mercadería devuelta (impacta en EERR)
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Si al retirar llega en otro estado, podés actualizar este destino después desde el detalle del reclamo.
                  </p>
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <select
                      value={recoveryDisposition}
                      onChange={e => setRecoveryDisposition(e.target.value as RecoveryDisposition)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
                    >
                      {RECOVERY_DISPOSITION_OPTIONS.map(opt => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-[11px] text-slate-500">
                      {RECOVERY_DISPOSITION_OPTIONS.find(o => o.value === recoveryDisposition)?.hint}
                    </p>
                  </div>
                  <div className="space-y-2">
                    {recoveryDisposition === 'cambio_proveedor' && (
                      <>
                        <input
                          type="text"
                          value={providerName}
                          onChange={e => setProviderName(e.target.value)}
                          placeholder="Nombre del proveedor (ej: Cooper, Daewoo...)"
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                        />
                        {returnLines.some(
                          l => l.returned_qty > 0 && /\b(aquafort|biofort)\b/i.test(l.product_name || '')
                        ) && (
                          <div className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                            Producto de fabricación propia (AquaFort/BioFort): si va a Segunda o Descarte, elegí{' '}
                            <strong>Pasa a Segunda / Outlet</strong> o <strong>Fábrica · Pérdida / descarte</strong>.
                          </div>
                        )}
                      </>
                    )}
                    <input
                      type="text"
                      value={recoveryNotes}
                      onChange={e => setRecoveryNotes(e.target.value)}
                      placeholder="Nota de recupero / estado físico (opcional)"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Logística CAMB y Modalidad */}
            {opType !== 'bonificacion' && (
              <div className="space-y-2.5 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3.5 text-xs">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createLogisticsOrder}
                    onChange={e => setCreateLogisticsOrder(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <div>
                    <div className="flex items-center gap-1.5 font-bold text-indigo-950">
                      <Truck className="h-3.5 w-3.5" />
                      Generar pedido CAMBxxxx + pasar a Central pedidos y Entregas Actual (Vendedores)
                    </div>
                    <p className="text-indigo-900/75">
                      Crea el pedido en estado &ldquo;Listo para Entregar&rdquo;, genera el mensaje listo para la vendedora/cliente y deja el reclamo en <strong>En logística</strong> hasta su entrega.
                    </p>
                  </div>
                </label>

                {createLogisticsOrder && (
                  <div className="flex flex-wrap items-center gap-2 border-t border-indigo-200/70 pt-2.5">
                    <span className="font-semibold text-indigo-950">Modalidad:</span>
                    <button
                      type="button"
                      onClick={() => setDeliveryMode('envio')}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        deliveryMode === 'envio'
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-indigo-200 bg-white text-indigo-900'
                      }`}
                    >
                      Envío a domicilio
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeliveryMode('retiro_deposito')}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${
                        deliveryMode === 'retiro_deposito'
                          ? 'border-indigo-600 bg-indigo-600 text-white'
                          : 'border-indigo-200 bg-white text-indigo-900'
                      }`}
                    >
                      Retiro por depósito
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Resumen económico (sin molestar si es $0) */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex gap-4">
                  <span>
                    Devuelto: <strong className="text-slate-900">{formatPrice(totalReturned)}</strong>
                  </span>
                  <span>
                    Reemplazo: <strong className="text-slate-900">{formatPrice(totalExchange)}</strong>
                  </span>
                </div>
                <div className="text-sm font-bold">
                  {differenceAmount === 0 ? (
                    <span className="inline-flex items-center gap-1 text-emerald-700">
                      <CheckCircle2 className="h-4 w-4" /> Sin diferencia económica ($0)
                    </span>
                  ) : differenceAmount > 0 ? (
                    <span className="text-amber-700">Cliente abona diferencia: {formatPrice(differenceAmount)}</span>
                  ) : (
                    <span className="text-emerald-700">Saldo a favor / reintegro: {formatPrice(Math.abs(differenceAmount))}</span>
                  )}
                </div>
              </div>

              {differenceAmount !== 0 && (
                <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">Imputación de diferencia</label>
                    <select
                      value={settlementMethod}
                      onChange={e =>
                        setSettlementMethod(e.target.value as 'sin_diferencia' | 'caja' | 'cuenta_corriente')
                      }
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                    >
                      <option value="sin_diferencia">Sin movimiento automático (lo liquida Administración)</option>
                      {claim.client_id && <option value="cuenta_corriente">Imputar en Cuenta Corriente del cliente</option>}
                      <option value="caja">Registrar en Caja diaria</option>
                    </select>
                  </div>
                  {settlementMethod === 'caja' && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Medio de pago</label>
                      <select
                        value={paymentMethodId}
                        onChange={e => setPaymentMethodId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                      >
                        {paymentMethods.map(pm => (
                          <option key={pm.id} value={pm.id}>
                            {pm.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Observaciones de cierre */}
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Observaciones de resolución / indicaciones para logística
              </label>
              <textarea
                rows={2}
                value={resolutionNotes}
                onChange={e => setResolutionNotes(e.target.value)}
                placeholder="Ej: Coordinar entrega martes por la mañana y retirar tanque fisurado..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>

            {error && (
              <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
              {claim.workflow_stage === 'en_evaluacion'
                ? 'Aprobar y generar resolución'
                : 'Confirmar y finalizar resolución'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
