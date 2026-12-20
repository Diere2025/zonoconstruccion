'use client';

import React, { useState } from 'react';
import {
  Camera,
  Check,
  Copy,
  FileText,
  Loader2,
  Package,
  Search,
  Send,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { optimizeImageUpload } from '@/lib/optimizeImageUpload';
import { formatPrice } from '@/lib/utils';
import {
  AffectedItem,
  CLAIM_CATEGORIES,
  ClaimCategory,
  CustomerClaimRecord,
  OrderSearchResult,
  formatDateCalendar,
  isImageAttachment,
} from './types';

interface Props {
  open: boolean;
  onClose: () => void;
  apiFetch: (path: string, init?: RequestInit) => Promise<Record<string, unknown>>;
  telegramConfigured: boolean;
  telegramTitle?: string;
  onCreated: (
    claim: CustomerClaimRecord,
    meta: { sheetSync?: { success?: boolean; message?: string }; telegramSync?: { sent?: boolean; error?: string } }
  ) => void;
}

export default function NewClaimModal({
  open,
  onClose,
  apiFetch,
  telegramConfigured,
  telegramTitle,
  onCreated,
}: Props) {
  const [manualMode, setManualMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchFeedback, setSearchFeedback] = useState('');
  const [orderResults, setOrderResults] = useState<OrderSearchResult[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<OrderSearchResult | null>(null);

  // Datos manuales o sobreescribibles
  const [customerName, setCustomerName] = useState('');
  const [orderCode, setOrderCode] = useState('');
  const [phone, setPhone] = useState('');
  const [locality, setLocality] = useState('');
  const [address, setAddress] = useState('');
  const [manualProductText, setManualProductText] = useState('');

  // Productos afectados del pedido
  const [affectedMap, setAffectedMap] = useState<Record<string, { selected: boolean; qty: number }>>({});

  // Detalle del reclamo
  const [category, setCategory] = useState<ClaimCategory>('falla_producto');
  const [detail, setDetail] = useState('');
  const [whaticketLink, setWhaticketLink] = useState('');
  const [attachments, setAttachments] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sendToTelegram, setSendToTelegram] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdBanner, setCreatedBanner] = useState<{
    claim: CustomerClaimRecord;
    sheetSync?: { success?: boolean; message?: string };
    telegramSync?: { sent?: boolean; error?: string };
  } | null>(null);
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  function resetAll() {
    setManualMode(false);
    setSearchQuery('');
    setSearchFeedback('');
    setOrderResults([]);
    setSelectedOrder(null);
    setCustomerName('');
    setOrderCode('');
    setPhone('');
    setLocality('');
    setAddress('');
    setManualProductText('');
    setAffectedMap({});
    setCategory('falla_producto');
    setDetail('');
    setWhaticketLink('');
    setAttachments([]);
    setSendToTelegram(true);
    setError('');
    setCreatedBanner(null);
    setCopied(false);
  }

  function handleClose() {
    resetAll();
    onClose();
  }

  async function handleSearchOrders() {
    const q = searchQuery.trim();
    if (!q) return;
    setSearching(true);
    setSearchFeedback('');
    setError('');
    try {
      const res = await apiFetch(`/api/admin/claims?action=search-orders&q=${encodeURIComponent(q)}`);
      const orders = (res.orders as OrderSearchResult[]) || [];
      setOrderResults(orders);
      if (!orders.length) {
        setSearchFeedback('No se encontraron pedidos con esa búsqueda. Podés cargarlo manualmente si es un pedido anterior.');
      }
    } catch (err: unknown) {
      setSearchFeedback(err instanceof Error ? err.message : 'Error al buscar pedidos.');
    } finally {
      setSearching(false);
    }
  }

  function handlePickOrder(order: OrderSearchResult) {
    setSelectedOrder(order);
    setOrderResults([]);
    setCustomerName(order.customer_name || '');
    setOrderCode(order.legacy_code || '');
    const client = Array.isArray(order.clients) ? order.clients[0] : order.clients;
    setPhone(
      client?.phone_primary ||
        order.shipping_address_snapshot?.phone ||
        order.shipping_address_snapshot?.contact_phone ||
        ''
    );
    setLocality(order.locality || '');
    setAddress(order.address || '');
    setWhaticketLink(order.whaticket_link || '');
    setSearchFeedback('');

    const items = order.order_items || [];
    const nextMap: Record<string, { selected: boolean; qty: number }> = {};
    items.forEach((it, idx) => {
      nextMap[it.id] = { selected: items.length === 1 && idx === 0, qty: 1 };
    });
    setAffectedMap(nextMap);
    setError('');
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    setError('');
    try {
      const newUrls: string[] = [];
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const uploadFile = await optimizeImageUpload(file, 'document');
        const ext = (uploadFile.name.split('.').pop() || 'jpg').toLowerCase();
        const fileName = `claim_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.${ext}`;
        const filePath = `postventa/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from('product-images')
          .upload(filePath, uploadFile, { contentType: uploadFile.type });
        if (uploadError) throw uploadError;

        const { data: pub } = supabase.storage.from('product-images').getPublicUrl(filePath);
        newUrls.push(pub.publicUrl);
      }
      setAttachments(prev => [...prev, ...newUrls]);
    } catch (err: unknown) {
      setError('Error al subir archivo: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!selectedOrder && !customerName.trim() && !orderCode.trim()) {
      setError('Seleccioná un pedido o indicá al menos el nombre del cliente / código de pedido.');
      return;
    }
    if (!detail.trim()) {
      setError('Describí qué ocurrió en el reclamo para que pueda ser evaluado.');
      return;
    }

    const affectedItems: AffectedItem[] = [];
    if (selectedOrder?.order_items?.length) {
      for (const it of selectedOrder.order_items) {
        const st = affectedMap[it.id];
        if (st?.selected) {
          affectedItems.push({
            product_id: it.product_id,
            product_name: it.product_name,
            quantity: it.quantity,
            unit_price: it.unit_price,
            affected_qty: Math.max(1, Math.min(it.quantity, st.qty || 1)),
          });
        }
      }
    } else if (manualProductText.trim()) {
      affectedItems.push({
        product_name: manualProductText.trim(),
        affected_qty: 1,
      });
    }

    setSubmitting(true);
    try {
      const res = await apiFetch('/api/admin/claims', {
        method: 'POST',
        body: JSON.stringify({
          orderId: selectedOrder?.id || null,
          orderCode: orderCode.trim() || selectedOrder?.legacy_code || '',
          customerName: customerName.trim() || selectedOrder?.customer_name || '',
          phone: phone.trim(),
          locality: locality.trim(),
          address: address.trim(),
          claimCategory: category,
          affectedItems,
          productType:
            affectedItems.map(i => `${i.product_name}${i.affected_qty > 1 ? ` x${i.affected_qty}` : ''}`).join(', ') ||
            manualProductText.trim(),
          detail: detail.trim(),
          whaticketLink: whaticketLink.trim(),
          attachments,
          sendToTelegram: sendToTelegram && telegramConfigured,
        }),
      });

      const createdClaim = res.claim as CustomerClaimRecord;
      const sheetSync = res.sheetSync as { success?: boolean; message?: string } | undefined;
      const telegramSync = res.telegramSync as { sent?: boolean; error?: string } | undefined;
      setCreatedBanner({
        claim: createdClaim,
        sheetSync,
        telegramSync,
      });
      onCreated(createdClaim, { sheetSync, telegramSync });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir el reclamo.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyTelegramText() {
    if (!createdBanner?.claim) return;
    const text = createdBanner.claim.group_message || '';
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <span className="inline-flex items-center rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800 border border-amber-200">
              Etapa 1 · Apertura de Reclamo
            </span>
            <h2 className="mt-1 text-lg font-bold text-slate-900">Nuevo Reclamo para Evaluación</h2>
            <p className="text-xs text-slate-500">
              Cargá los datos, fotos y descripción. El cambio o devolución se carga recién después de aprobarlo.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Success view */}
        {createdBanner ? (
          <div className="space-y-5 overflow-y-auto p-6">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 space-y-2">
              <div className="flex items-center gap-2 text-emerald-800">
                <Check className="h-5 w-5" />
                <h3 className="text-base font-bold">
                  Reclamo {createdBanner.claim.claim_code} abierto y en evaluación
                </h3>
              </div>
              <p className="text-sm text-emerald-900/80">
                Ya aparece en la bandeja <strong>En evaluación</strong> para que Administración / Logística revise las fotos y defina si se acepta o se rechaza.
              </p>
              <div className="flex flex-wrap gap-2 pt-2 text-xs">
                <span
                  className={`rounded-full px-2.5 py-1 font-medium ${
                    createdBanner.sheetSync?.success
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {createdBanner.sheetSync?.success
                    ? '✓ Respaldado en planilla Reclamos general'
                    : '⚠ Pendiente de respaldo en planilla (podés reintentar desde el detalle)'}
                </span>
                <span
                  className={`rounded-full px-2.5 py-1 font-medium ${
                    createdBanner.telegramSync?.sent
                      ? 'bg-sky-100 text-sky-800'
                      : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {createdBanner.telegramSync?.sent
                    ? '✓ Enviado al grupo de Telegram con fotos'
                    : telegramConfigured
                      ? 'Telegram no enviado'
                      : 'Grupo de Telegram aún no vinculado (usá Copiar texto)'}
                </span>
              </div>
            </div>

            {createdBanner.claim.group_message && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-600">Resumen para Telegram / WhatsApp</label>
                  <button
                    type="button"
                    onClick={handleCopyTelegramText}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copiado' : 'Copiar texto'}
                  </button>
                </div>
                <pre className="whitespace-pre-wrap rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700 font-sans">
                  {createdBanner.claim.group_message}
                </pre>
              </div>
            )}

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button
                type="button"
                onClick={resetAll}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cargar otro reclamo
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="rounded-xl bg-slate-900 px-5 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Volver a la bandeja
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
            <div className="flex-1 space-y-5 overflow-y-auto p-6">
              {/* 1. Buscar Pedido o Carga Manual */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-bold text-slate-900">1. Pedido y cliente</label>
                  {!selectedOrder && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualMode(!manualMode);
                        setOrderResults([]);
                        setError('');
                      }}
                      className="text-xs font-semibold text-blue-600 hover:underline"
                    >
                      {manualMode ? '← Buscar pedido en el ERP' : 'No encuentro el pedido (cargar a mano)'}
                    </button>
                  )}
                </div>

                {!manualMode && !selectedOrder && (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={searchQuery}
                          onChange={e => setSearchQuery(e.target.value)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSearchOrders();
                            }
                          }}
                          placeholder="Buscar por código de pedido (ej: ZON..., M...) o nombre del cliente..."
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleSearchOrders}
                        disabled={searching}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Buscar'}
                      </button>
                    </div>

                    {searchFeedback && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                        {searchFeedback}
                      </div>
                    )}

                    {orderResults.length > 0 && (
                      <div className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                        {orderResults.map(order => (
                          <button
                            key={order.id}
                            type="button"
                            onClick={() => handlePickOrder(order)}
                            className="flex w-full items-center justify-between px-4 py-2.5 text-left hover:bg-blue-50/50 transition"
                          >
                            <div>
                              <div className="text-sm font-semibold text-slate-900">{order.customer_name}</div>
                              <div className="text-xs text-slate-500">
                                <span className="font-mono font-semibold text-slate-700">
                                  {order.legacy_code || order.id.slice(0, 8)}
                                </span>
                                {' · '}Fecha: {formatDateCalendar(order.order_date)}
                                {order.locality ? ` · ${order.locality}` : ''}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className="text-sm font-bold text-slate-900">{formatPrice(order.total_amount)}</div>
                              <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                                {order.status}
                              </span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {selectedOrder && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-blue-700">
                          <User className="h-4 w-4" />
                        </div>
                        <div className="text-xs space-y-0.5">
                          <div className="text-sm font-bold text-slate-900">{selectedOrder.customer_name}</div>
                          <div className="text-slate-600">
                            Pedido <strong className="font-mono">{selectedOrder.legacy_code || selectedOrder.id.slice(0, 8)}</strong>
                            {' · '}Fecha pedido: <strong>{formatDateCalendar(selectedOrder.order_date)}</strong>
                            {selectedOrder.initial_delivery_date && (
                              <> · Entrega: <strong>{formatDateCalendar(selectedOrder.initial_delivery_date)}</strong></>
                            )}
                          </div>
                          <div className="text-slate-500">
                            {locality || 'Sin localidad'}{address ? ` · ${address}` : ''}
                            {phone ? ` · Tel: ${phone}` : ''}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedOrder(null);
                          setAffectedMap({});
                        }}
                        className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-white hover:text-red-600"
                      >
                        Cambiar
                      </button>
                    </div>
                  </div>
                )}

                {manualMode && !selectedOrder && (
                  <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Cliente *</label>
                      <input
                        type="text"
                        value={customerName}
                        onChange={e => setCustomerName(e.target.value)}
                        placeholder="Nombre y apellido / Razón social"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Código de pedido</label>
                      <input
                        type="text"
                        value={orderCode}
                        onChange={e => setOrderCode(e.target.value)}
                        placeholder="Ej: ZON12345 (opcional)"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Teléfono</label>
                      <input
                        type="text"
                        value={phone}
                        onChange={e => setPhone(e.target.value)}
                        placeholder="WhatsApp / Teléfono"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Localidad</label>
                      <input
                        type="text"
                        value={locality}
                        onChange={e => setLocality(e.target.value)}
                        placeholder="Ej: La Plata, Pilar..."
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-semibold text-slate-700">Producto afectado</label>
                      <input
                        type="text"
                        value={manualProductText}
                        onChange={e => setManualProductText(e.target.value)}
                        placeholder="Ej: Tanque AquaFort 1000L Tricapa"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Productos afectados (si hay pedido seleccionado) */}
              {selectedOrder?.order_items && selectedOrder.order_items.length > 0 && (
                <div className="space-y-2">
                  <label className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Package className="h-4 w-4 text-slate-500" />
                    2. ¿Qué producto(s) presentan el inconveniente?
                  </label>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {selectedOrder.order_items.map(it => {
                      const st = affectedMap[it.id] || { selected: false, qty: 1 };
                      return (
                        <div key={it.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                          <label className="flex flex-1 cursor-pointer items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={st.selected}
                              onChange={e =>
                                setAffectedMap(prev => ({
                                  ...prev,
                                  [it.id]: { selected: e.target.checked, qty: st.qty || 1 },
                                }))
                              }
                              className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                            />
                            <div>
                              <div className="text-sm font-medium text-slate-800">{it.product_name}</div>
                              <div className="text-[11px] text-slate-500">
                                Comprado: {it.quantity} un. · {formatPrice(it.unit_price)}
                              </div>
                            </div>
                          </label>
                          {st.selected && it.quantity > 1 && (
                            <div className="flex items-center gap-1.5 text-xs">
                              <span className="text-slate-500">Cant.:</span>
                              <select
                                value={st.qty}
                                onChange={e =>
                                  setAffectedMap(prev => ({
                                    ...prev,
                                    [it.id]: { selected: true, qty: Number(e.target.value) },
                                  }))
                                }
                                className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold"
                              >
                                {Array.from({ length: it.quantity }, (_, n) => n + 1).map(n => (
                                  <option key={n} value={n}>
                                    {n}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* 3. Motivo, descripción y fotos */}
              <div className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-sm font-bold text-slate-900">
                    {selectedOrder?.order_items?.length ? '3.' : '2.'} Motivo y detalle del reclamo
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {CLAIM_CATEGORIES.map(cat => (
                      <button
                        key={cat.value}
                        type="button"
                        onClick={() => setCategory(cat.value)}
                        className={`rounded-full px-3 py-1.5 text-xs font-semibold transition border ${
                          category === cat.value
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Descripción del reclamo *
                  </label>
                  <textarea
                    rows={3}
                    value={detail}
                    onChange={e => setDetail(e.target.value)}
                    placeholder="Explicá qué reportó el cliente, qué falla tiene o qué se entregó mal..."
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    Link de Whaticket / Conversación (opcional)
                  </label>
                  <input
                    type="text"
                    value={whaticketLink}
                    onChange={e => setWhaticketLink(e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                  />
                </div>

                {/* Adjuntos / Fotos */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    Fotos / Videos / Comprobantes del reclamo
                  </label>
                  <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center transition hover:border-blue-400 hover:bg-blue-50/40">
                    {uploading ? (
                      <div className="flex items-center gap-2 text-sm font-medium text-blue-700">
                        <Loader2 className="h-4 w-4 animate-spin" /> Subiendo archivos...
                      </div>
                    ) : (
                      <>
                        <Camera className="h-6 w-6 text-slate-400 mb-1" />
                        <span className="text-xs font-semibold text-slate-700">
                          Hacé clic para adjuntar fotos o documentos
                        </span>
                        <span className="text-[11px] text-slate-500">Podés seleccionar varias fotos a la vez</span>
                      </>
                    )}
                    <input
                      type="file"
                      multiple
                      accept="image/*,.pdf"
                      className="hidden"
                      onChange={handleFileUpload}
                      disabled={uploading}
                    />
                  </label>

                  {attachments.length > 0 && (
                    <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                      {attachments.map((url, idx) => (
                        <div
                          key={url + idx}
                          className="group relative aspect-square overflow-hidden rounded-xl border border-slate-200 bg-slate-100"
                        >
                          {isImageAttachment(url) ? (
                            <img src={url} alt={`Foto ${idx + 1}`} className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full flex-col items-center justify-center p-2 text-[10px] font-semibold text-slate-600">
                              <FileText className="h-5 w-5 mb-1 text-slate-400" />
                              Doc #{idx + 1}
                            </div>
                          )}
                          <button
                            type="button"
                            onClick={() => setAttachments(prev => prev.filter(u => u !== url))}
                            className="absolute right-1 top-1 rounded-full bg-slate-900/75 p-1 text-white opacity-90 hover:bg-red-600"
                            title="Quitar archivo"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Aviso Telegram */}
                <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sendToTelegram && telegramConfigured}
                      disabled={!telegramConfigured}
                      onChange={e => setSendToTelegram(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 disabled:opacity-40"
                    />
                    <span className="flex items-center gap-1.5">
                      <Send className="h-3.5 w-3.5 text-sky-600" />
                      {telegramConfigured
                        ? `Enviar aviso y fotos a Telegram (${telegramTitle || 'Grupo de Reclamos'})`
                        : 'Telegram aún no configurado (igual te damos el texto listo para copiar)'}
                    </span>
                  </label>
                </div>

                {error && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700">
                    {error}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-4">
              <button
                type="button"
                onClick={handleClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || uploading}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Abrir reclamo para evaluación
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
