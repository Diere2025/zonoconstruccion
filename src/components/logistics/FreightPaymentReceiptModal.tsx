'use client';

import {useEffect, useMemo, useRef, useState} from 'react';
import html2canvas from 'html2canvas-pro';
import {
  AlertTriangle,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FileText,
  Image as ImageIcon,
  Plus,
  Printer,
  Trash2,
  Truck,
  Wallet,
  X,
} from 'lucide-react';
import {createPrintablePdf} from '@/lib/printablePdf';
import {
  applyKmExtraSplit,
  buildFreightReceiptDraft,
  formatReceiptDate,
  formatReceiptKm,
  formatReceiptMoney,
  formatReceiptText,
  formatServiceDatesSummary,
  hasDistinctServiceDate,
  RECEIPT_CATEGORY_LABELS,
  RECEIPT_CATEGORY_ORDER,
  RECEIPT_CATEGORY_SHORT,
  receiptFileName,
  receiptReconciliation,
  receiptTotals,
  visibleReceiptItems,
  type FreightReceiptDraft,
  type FreightReceiptSeed,
  type ReceiptCategory,
  type ReceiptLineItem,
} from '@/lib/logisticsDispatch/paymentReceipt';

const CATEGORY_BADGE_STYLES: Record<ReceiptCategory, string> = {
  service: 'bg-blue-50 text-blue-700 border-blue-200',
  km_extra: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  toll: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  extra: 'bg-amber-50 text-amber-800 border-amber-200',
  discount: 'bg-rose-50 text-rose-700 border-rose-200',
};

const DEFAULT_CUSTOM_LABELS: Record<ReceiptCategory, string> = {
  service: 'Servicio adicional',
  km_extra: 'Kilómetros extras',
  toll: 'Telepeaje',
  extra: 'Extra acordado',
  discount: 'Descuento aplicado',
};

const inputCls =
  'w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-none';

export default function FreightPaymentReceiptModal({
  seed,
  onClose,
}: {
  seed: FreightReceiptSeed;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const printableRef = useRef<HTMLDivElement>(null);
  const [includeOthers, setIncludeOthers] = useState(false);
  const [draft, setDraft] = useState<FreightReceiptDraft>(() => buildFreightReceiptDraft(seed, false));
  const [newCategory, setNewCategory] = useState<ReceiptCategory>('extra');
  const [newServiceIdx, setNewServiceIdx] = useState(0);
  const [kmSplit, setKmSplit] = useState<Record<string, {totalKm: string; includedKm: string; unitPrice: string}>>({});
  const [busyAction, setBusyAction] = useState<'pdf' | 'image' | 'print' | null>(null);
  const [copiedMode, setCopiedMode] = useState<'image' | 'text' | null>(null);
  const [feedbackError, setFeedbackError] = useState('');

  useEffect(() => {
    setIncludeOthers(false);
    setDraft(buildFreightReceiptDraft(seed, false));
    setNewServiceIdx(0);
    setKmSplit({});
    setFeedbackError('');
  }, [seed]);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      dialog?.close();
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const visibleItems = useMemo(() => visibleReceiptItems(draft.items), [draft.items]);
  const totals = useMemo(() => receiptTotals(draft.items), [draft.items]);
  const reconciliation = useMemo(() => receiptReconciliation(draft), [draft]);
  const distinctDates = useMemo(
    () => hasDistinctServiceDate(draft.paymentDate, draft.serviceDates),
    [draft.paymentDate, draft.serviceDates]
  );

  const toggleIncludeOthers = (checked: boolean) => {
    setIncludeOthers(checked);
    setDraft(buildFreightReceiptDraft(seed, checked));
    setNewServiceIdx(0);
  };

  const updateItem = (id: string, patch: Partial<ReceiptLineItem>) => {
    setDraft(prev => ({
      ...prev,
      items: prev.items.map(item => {
        if (item.id !== id) return item;
        const next: ReceiptLineItem = {...item, ...patch};
        if (
          next.category === 'km_extra' &&
          ('km' in patch || 'unitPrice' in patch) &&
          !('amount' in patch) &&
          next.km !== null &&
          next.km !== undefined &&
          next.unitPrice !== null &&
          next.unitPrice !== undefined
        ) {
          next.amount = Math.round(next.km * next.unitPrice * 100) / 100;
        }
        return next;
      }),
    }));
  };

  const removeItem = (id: string) => {
    setDraft(prev => ({...prev, items: prev.items.filter(item => item.id !== id)}));
  };

  const handleApplyKmSplit = (serviceIdx: number) => {
    const service = draft.services[serviceIdx];
    if (!service) return;
    const cfg = kmSplit[service.dispatchId] || {
      totalKm: service.totalKm ? String(service.totalKm) : '',
      includedKm: service.includedKm !== null ? String(service.includedKm) : '',
      unitPrice: service.extraKmRate !== null ? String(service.extraKmRate) : '',
    };
    const totalKm = Number(cfg.totalKm);
    const includedKm = Number(cfg.includedKm);
    const unitPrice = Number(cfg.unitPrice);
    if (!Number.isFinite(totalKm) || totalKm <= 0 || !Number.isFinite(includedKm) || includedKm < 0 || totalKm <= includedKm || !Number.isFinite(unitPrice) || unitPrice <= 0) {
      return;
    }
    setDraft(prev => ({
      ...prev,
      services: prev.services.map(s =>
        s.dispatchId === service.dispatchId ? {...s, totalKm, includedKm, extraKmRate: unitPrice} : s
      ),
      items: applyKmExtraSplit(prev.items, service, {totalKm, includedKm, unitPrice}),
    }));
  };

  const addItem = () => {
    const targetService = draft.services[newServiceIdx] || draft.services[0];
    if (!targetService) return;
    const item: ReceiptLineItem = {
      id: `custom:${crypto.randomUUID()}`,
      category: newCategory,
      label: DEFAULT_CUSTOM_LABELS[newCategory],
      amount: 0,
      included: true,
      dispatchCode: targetService.code,
      serviceDate: targetService.serviceDate,
      km: newCategory === 'km_extra' ? null : undefined,
      unitPrice: newCategory === 'km_extra' ? null : undefined,
      observation: '',
      custom: true,
    };
    setDraft(prev => ({...prev, items: [...prev.items, item]}));
  };

  const markCopied = (mode: 'image' | 'text') => {
    setCopiedMode(mode);
    window.setTimeout(() => setCopiedMode(curr => (curr === mode ? null : curr)), 2600);
  };

  const captureCanvas = async () => {
    if (!printableRef.current) throw new Error('No se encontró la vista previa del recibo.');
    return html2canvas(printableRef.current, {
      scale: 2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      logging: false,
      windowWidth: 820,
    });
  };

  const handleDownloadPdf = async () => {
    if (!visibleItems.length) return;
    setBusyAction('pdf');
    setFeedbackError('');
    try {
      const canvas = await captureCanvas();
      const pdf = createPrintablePdf(canvas, printableRef.current!);
      pdf.save(receiptFileName(draft, 'pdf'));
    } catch (e: unknown) {
      setFeedbackError(e instanceof Error ? e.message : 'No se pudo generar el PDF del recibo.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyImage = async () => {
    if (!visibleItems.length) return;
    setBusyAction('image');
    setFeedbackError('');
    try {
      const canvas = await captureCanvas();
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('No se pudo preparar la imagen del recibo.');
      try {
        if (navigator.clipboard && typeof window.ClipboardItem !== 'undefined') {
          await navigator.clipboard.write([new window.ClipboardItem({'image/png': blob})]);
          markCopied('image');
          return;
        }
        throw new Error('Clipboard no disponible');
      } catch {
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = receiptFileName(draft, 'png');
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 5000);
        setFeedbackError('El navegador no permitió copiar la imagen al portapapeles; se descargó el PNG.');
      }
    } catch (e: unknown) {
      setFeedbackError(e instanceof Error ? e.message : 'No se pudo copiar la imagen del recibo.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyText = async () => {
    if (!visibleItems.length) return;
    setFeedbackError('');
    try {
      await navigator.clipboard.writeText(formatReceiptText(draft));
      markCopied('text');
    } catch {
      setFeedbackError('No se pudo copiar el texto al portapapeles.');
    }
  };

  const handlePrint = async () => {
    if (!visibleItems.length) return;
    setBusyAction('print');
    setFeedbackError('');
    try {
      const canvas = await captureCanvas();
      const dataUrl = canvas.toDataURL('image/png');
      const popup = window.open('', '_blank', 'width=900,height=1000');
      if (!popup) {
        setFeedbackError('Permití las ventanas emergentes para imprimir, o descargá el PDF.');
        return;
      }
      popup.document.write(
        `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${receiptFileName(draft, 'pdf')}</title>` +
          `<style>@page{size:A4 portrait;margin:10mm}body{margin:0;display:flex;justify-content:center;background:#fff}img{max-width:100%;height:auto;display:block}</style>` +
          `</head><body><img src="${dataUrl}" alt="Recibo de pago de flete" onload="window.focus();window.print();" /></body></html>`
      );
      popup.document.close();
    } catch (e: unknown) {
      setFeedbackError(e instanceof Error ? e.message : 'No se pudo preparar la impresión del recibo.');
    } finally {
      setBusyAction(null);
    }
  };

  const groupedByCategory = useMemo(() => {
    return RECEIPT_CATEGORY_ORDER.map(category => ({
      category,
      label: RECEIPT_CATEGORY_LABELS[category],
      items: draft.items.filter(i => i.category === category),
    })).filter(g => g.items.length > 0);
  }, [draft.items]);

  const paymentChannel = [draft.paymentMethod, draft.accountName].filter(Boolean).join(' · ') || 'No especificado';
  const multipleLogs = draft.services.length > 1;
  const serviceDateHeading =
    draft.serviceDates.length > 1 ? 'Corresponde a los servicios del' : 'Corresponde al servicio del';
  const otherCount = seed.otherMovementServices?.length || 0;

  return (
    <dialog
      ref={dialogRef}
      onCancel={e => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="freight-receipt-modal-title"
      className="m-auto max-h-[95dvh] w-[calc(100%-1.5rem)] max-w-[1380px] overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 p-0 text-slate-800 shadow-2xl backdrop:bg-slate-950/60"
    >
      <div className="flex max-h-[95dvh] flex-col">
        {/* Sticky toolbar */}
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
              <FileText size={18} />
            </div>
            <div>
              <h2 id="freight-receipt-modal-title" className="text-base font-bold text-slate-900 sm:text-lg">
                Recibo de pago · {draft.movementCode}
              </h2>
              <p className="text-xs text-slate-500">
                Fecha de pago: {formatReceiptDate(draft.paymentDate)} · {serviceDateHeading.toLowerCase()}:{' '}
                {formatServiceDatesSummary(draft.serviceDates)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={busyAction !== null || !visibleItems.length}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Download size={15} />
              {busyAction === 'pdf' ? 'Generando PDF…' : 'Descargar PDF'}
            </button>
            <button
              type="button"
              onClick={handleCopyImage}
              disabled={busyAction !== null || !visibleItems.length}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {copiedMode === 'image' ? <Check size={15} className="text-emerald-600" /> : <ImageIcon size={15} />}
              {busyAction === 'image' ? 'Copiando…' : copiedMode === 'image' ? 'Imagen copiada' : 'Copiar imagen'}
            </button>
            <button
              type="button"
              onClick={handleCopyText}
              disabled={!visibleItems.length}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              {copiedMode === 'text' ? <Check size={15} className="text-emerald-600" /> : <ClipboardCopy size={15} />}
              {copiedMode === 'text' ? 'Texto copiado' : 'Copiar texto'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={busyAction !== null || !visibleItems.length}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Printer size={15} />
              {busyAction === 'print' ? 'Preparando…' : 'Imprimir'}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar recibo"
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
            >
              <X size={18} />
            </button>
          </div>
        </header>

        {feedbackError && (
          <div role="alert" className="shrink-0 border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-sm text-amber-900">
            {feedbackError}
          </div>
        )}

        {/* Content: left editor + right receipt preview */}
        <div className="grid min-h-0 flex-1 overflow-y-auto xl:grid-cols-[430px_1fr] xl:overflow-hidden">
          {/* Left column: configurable breakdown */}
          <aside className="space-y-4 border-b border-slate-200 bg-white p-4 xl:overflow-y-auto xl:border-b-0 xl:border-r">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Configurar detalle del recibo</h3>
              <p className="mt-0.5 text-xs text-slate-500">
                Marcá solo los conceptos incluidos en este pago. Los ítems en $ 0,00 se ocultan automáticamente. Estos
                cambios no modifican el movimiento en Tesorería.
              </p>
            </div>

            {otherCount > 0 && (
              <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={includeOthers}
                  onChange={e => toggleIncludeOthers(e.target.checked)}
                />
                <span>
                  Este movimiento ({seed.movementCode}) también incluye {otherCount}{' '}
                  {otherCount === 1 ? 'otro LOG' : 'otros LOG'}. Incluir todo el movimiento en este recibo.
                </span>
              </label>
            )}

            {/* Reconciliation status */}
            <div
              className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                reconciliation.matches
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-amber-200 bg-amber-50 text-amber-900'
              }`}
            >
              {reconciliation.matches ? (
                <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
              )}
              <div>
                {reconciliation.matches ? (
                  <p className="font-semibold">
                    El detalle coincide con el movimiento registrado ({formatReceiptMoney(reconciliation.movementTotal)}).
                  </p>
                ) : (
                  <>
                    <p className="font-semibold">
                      Diferencia de {formatReceiptMoney(reconciliation.difference)} respecto al movimiento.
                    </p>
                    <p className="mt-0.5">
                      Detalle seleccionado: {formatReceiptMoney(reconciliation.visibleTotal)} · Registrado en Tesorería:{' '}
                      {formatReceiptMoney(reconciliation.movementTotal)}.
                    </p>
                  </>
                )}
              </div>
            </div>

            {/* Concept items grouped by category */}
            <div className="space-y-3">
              {groupedByCategory.map(group => (
                <div key={group.category} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-600">{group.label}</p>
                  {group.items.map(item => (
                    <div
                      key={item.id}
                      className={`space-y-2 rounded-lg border bg-white p-2.5 ${
                        item.included ? 'border-slate-200' : 'border-dashed border-slate-200 opacity-65'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          aria-label={`Incluir ${item.label}`}
                          checked={item.included}
                          onChange={e => updateItem(item.id, {included: e.target.checked})}
                        />
                        <input
                          type="text"
                          aria-label="Descripción del concepto"
                          className={inputCls}
                          value={item.label}
                          onChange={e => updateItem(item.id, {label: e.target.value})}
                        />
                        {item.custom && (
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            aria-label="Quitar concepto"
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>

                      {item.category === 'km_extra' ? (
                        <div className="grid grid-cols-3 gap-2">
                          <label className="text-[11px] font-medium text-slate-500">
                            Km extras
                            <input
                              type="number"
                              min="0"
                              step="0.1"
                              className={inputCls + ' mt-0.5'}
                              value={item.km ?? ''}
                              onChange={e =>
                                updateItem(item.id, {km: e.target.value === '' ? null : Number(e.target.value)})
                              }
                            />
                          </label>
                          <label className="text-[11px] font-medium text-slate-500">
                            Valor / km
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              className={inputCls + ' mt-0.5'}
                              value={item.unitPrice ?? ''}
                              onChange={e =>
                                updateItem(item.id, {
                                  unitPrice: e.target.value === '' ? null : Number(e.target.value),
                                })
                              }
                            />
                          </label>
                          <label className="text-[11px] font-medium text-slate-500">
                            Importe
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              className={inputCls + ' mt-0.5 font-semibold'}
                              value={item.amount || ''}
                              onChange={e => updateItem(item.id, {amount: Math.max(0, Number(e.target.value) || 0)})}
                            />
                          </label>
                        </div>
                      ) : (
                        <label className="block text-[11px] font-medium text-slate-500">
                          {item.category === 'discount' ? 'Importe a descontar' : 'Importe'}
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            className={inputCls + ' mt-0.5 font-semibold'}
                            value={item.amount || ''}
                            onChange={e => updateItem(item.id, {amount: Math.max(0, Number(e.target.value) || 0)})}
                          />
                        </label>
                      )}

                      <label className="block text-[11px] font-medium text-slate-500">
                        Observación {item.category === 'extra' ? '(recomendado para aclarar el extra)' : '(opcional)'}
                        <input
                          type="text"
                          className={inputCls + ' mt-0.5 text-xs'}
                          placeholder={
                            item.category === 'extra'
                              ? 'Ej.: retiro en depósito, espera en descarga…'
                              : 'Detalle u observación opcional…'
                          }
                          value={item.observation || ''}
                          onChange={e => updateItem(item.id, {observation: e.target.value})}
                        />
                      </label>

                      <p className="text-[11px] text-slate-400">
                        {item.dispatchCode} · Servicio del {formatReceiptDate(item.serviceDate)}
                      </p>
                    </div>
                  ))}
                </div>
              ))}
            </div>

            {/* Quick split of extra km from base fare (for agreed-amount dispatches without tariff) */}
            {draft.services.map((service, sIdx) => {
              const hasKmItem = draft.items.some(
                i => i.category === 'km_extra' && i.dispatchCode === service.code && i.included && i.amount > 0
              );
              const hasBaseItem = draft.items.some(i => i.id === `${service.dispatchId}:base` && i.amount > 0);
              if (hasKmItem || !hasBaseItem || !service.totalKm) return null;
              const cfg = kmSplit[service.dispatchId] || {
                totalKm: String(service.totalKm),
                includedKm: service.includedKm !== null ? String(service.includedKm) : '',
                unitPrice: service.extraKmRate !== null ? String(service.extraKmRate) : '',
              };
              const tKm = Number(cfg.totalKm) || 0;
              const iKm = Number(cfg.includedKm) || 0;
              const uPrice = Number(cfg.unitPrice) || 0;
              const previewExcess = Math.round(Math.max(0, tKm - iKm) * 10) / 10;
              const previewAmount = Math.round(previewExcess * uPrice * 100) / 100;
              const canSplit = tKm > 0 && cfg.includedKm !== '' && previewExcess > 0 && uPrice > 0;
              return (
                <div
                  key={`split-${service.dispatchId}`}
                  className="space-y-2 rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-xs"
                >
                  <p className="font-bold text-indigo-950">
                    Desglosar km extras sobre base · {service.code}
                  </p>
                  <p className="text-[11px] text-indigo-800">
                    Este viaje tiene importe acordado ({formatReceiptKm(service.totalKm)} km). Si querés discriminar los km
                    extras en el recibo sin cambiar el total pagado, indicá los km base y el valor/km:
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="text-[11px] font-medium text-indigo-900">
                      Km totales
                      <input
                        type="number"
                        min="0"
                        step="0.1"
                        className={inputCls + ' mt-0.5'}
                        value={cfg.totalKm}
                        onChange={e =>
                          setKmSplit(prev => ({
                            ...prev,
                            [service.dispatchId]: {...cfg, totalKm: e.target.value},
                          }))
                        }
                      />
                    </label>
                    <label className="text-[11px] font-medium text-indigo-900">
                      Km base
                      <input
                        type="number"
                        min="0"
                        step="0.1"
                        placeholder="Ej. 160"
                        className={inputCls + ' mt-0.5'}
                        value={cfg.includedKm}
                        onChange={e =>
                          setKmSplit(prev => ({
                            ...prev,
                            [service.dispatchId]: {...cfg, includedKm: e.target.value},
                          }))
                        }
                      />
                    </label>
                    <label className="text-[11px] font-medium text-indigo-900">
                      Valor / km
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder="Ej. 2050"
                        className={inputCls + ' mt-0.5'}
                        value={cfg.unitPrice}
                        onChange={e =>
                          setKmSplit(prev => ({
                            ...prev,
                            [service.dispatchId]: {...cfg, unitPrice: e.target.value},
                          }))
                        }
                      />
                    </label>
                  </div>
                  {canSplit && (
                    <p className="text-[11px] font-semibold text-indigo-900">
                      Excedente: {formatReceiptKm(previewExcess)} km × {formatReceiptMoney(uPrice)} ={' '}
                      {formatReceiptMoney(previewAmount)} (se descuenta de la tarifa base)
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={!canSplit}
                    onClick={() => handleApplyKmSplit(sIdx)}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-45"
                  >
                    Aplicar desglose de km extras
                  </button>
                </div>
              );
            })}

            {/* Add custom line */}
            <div className="space-y-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-700">Agregar concepto puntual</p>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Categoría del nuevo concepto"
                  className={inputCls + ' flex-1 min-w-[150px]'}
                  value={newCategory}
                  onChange={e => setNewCategory(e.target.value as ReceiptCategory)}
                >
                  {RECEIPT_CATEGORY_ORDER.map(cat => (
                    <option key={cat} value={cat}>
                      {RECEIPT_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
                {multipleLogs && (
                  <select
                    aria-label="LOG del nuevo concepto"
                    className={inputCls + ' w-36'}
                    value={newServiceIdx}
                    onChange={e => setNewServiceIdx(Number(e.target.value))}
                  >
                    {draft.services.map((s, idx) => (
                      <option key={s.dispatchId} value={idx}>
                        {s.code}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={addItem}
                  className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                >
                  <Plus size={14} />
                  Agregar
                </button>
              </div>
            </div>

            {/* General notes */}
            <label className="block text-xs font-semibold text-slate-700">
              Observaciones generales (opcional)
              <textarea
                rows={2}
                className={inputCls + ' mt-1'}
                placeholder="Ej.: Transferencia enviada desde cuenta Galicia. Saldo pendiente cancelado."
                value={draft.generalNotes}
                onChange={e => setDraft(prev => ({...prev, generalNotes: e.target.value}))}
              />
            </label>
          </aside>

          {/* Right column: printable A4 receipt preview */}
          <div className="bg-slate-100 p-4 sm:p-6 xl:overflow-y-auto">
            <div
              ref={printableRef}
              className="mx-auto w-full max-w-[740px] rounded-xl border border-slate-200 bg-white p-6 text-slate-800 shadow-sm sm:p-8"
            >
              {/* Local test watermark */}
              {draft.local && (
                <div className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-center text-xs font-bold uppercase tracking-wider text-amber-900">
                  Comprobante de prueba local · No corresponde a un movimiento real
                </div>
              )}

              {/* Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-5">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-base font-black tracking-tight text-white">
                      Z
                    </div>
                    <div>
                      <p className="text-lg font-extrabold tracking-tight text-slate-900">ZONO CONSTRUCCIÓN</p>
                      <p className="text-xs font-medium text-slate-500">Logística y Tesorería</p>
                    </div>
                  </div>
                </div>
                <div className="text-left sm:text-right">
                  <p className="text-xs font-bold uppercase tracking-widest text-blue-700">Recibo de pago de flete</p>
                  <p className="mt-0.5 text-xl font-black tracking-tight text-slate-900">{draft.movementCode}</p>
                  <p className="mt-1 text-[11px] font-medium text-slate-400">Documento no válido como factura</p>
                </div>
              </div>

              {/* Prominent Payment Date vs Service Date strip */}
              <div
                data-pdf-keep-together
                className={`mt-5 grid gap-3 rounded-xl border p-4 sm:grid-cols-2 ${
                  distinctDates ? 'border-amber-300 bg-amber-50/70' : 'border-slate-200 bg-slate-50'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <CalendarDays size={18} className="mt-0.5 shrink-0 text-slate-700" />
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Fecha de pago</p>
                    <p className="text-base font-extrabold text-slate-900">{formatReceiptDate(draft.paymentDate)}</p>
                    <p className="text-[11px] text-slate-500">Día de transferencia o entrega de efectivo</p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 sm:border-l sm:border-slate-200 sm:pl-4">
                  <Truck size={18} className={`mt-0.5 shrink-0 ${distinctDates ? 'text-amber-700' : 'text-slate-700'}`} />
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{serviceDateHeading}</p>
                    <p className={`text-base font-extrabold ${distinctDates ? 'text-amber-950' : 'text-slate-900'}`}>
                      {formatServiceDatesSummary(draft.serviceDates)}
                    </p>
                    {distinctDates && (
                      <p className="mt-0.5 text-[11px] font-semibold text-amber-800">
                        Pago emitido en fecha posterior/distinta al servicio
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Carrier & dispatch details */}
              <div
                data-pdf-keep-together
                className="mt-5 grid gap-x-6 gap-y-3 rounded-xl border border-slate-200 p-4 text-sm sm:grid-cols-2"
              >
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                    Fletero / Transportista
                  </p>
                  <p className="mt-0.5 font-bold text-slate-900">{draft.carrierName}</p>
                </div>
                {draft.driverNames.length > 0 && (
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Chofer</p>
                    <p className="mt-0.5 font-semibold text-slate-800">{draft.driverNames.join(', ')}</p>
                  </div>
                )}
                {draft.vehicles.length > 0 && (
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">Vehículo</p>
                    <p className="mt-0.5 font-medium text-slate-800">{draft.vehicles.join(', ')}</p>
                  </div>
                )}
                <div className={draft.driverNames.length === 0 && draft.vehicles.length === 0 ? 'sm:col-span-2' : ''}>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                    {multipleLogs ? 'LOG asociados' : 'LOG asociado'}
                  </p>
                  <p className="mt-0.5 font-semibold text-slate-800">
                    {draft.services.map(s => `${s.code} (${formatReceiptDate(s.serviceDate)})`).join(' · ')}
                  </p>
                </div>
                {draft.services.some(s => s.totalKm && s.totalKm > 0) && (
                  <div className="sm:col-span-2">
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                      Kilometraje del recorrido
                    </p>
                    <p className="mt-0.5 font-semibold text-slate-800">
                      {draft.services
                        .filter(s => s.totalKm && s.totalKm > 0)
                        .map(s => {
                          const kmExtras = visibleItems
                            .filter(i => i.category === 'km_extra' && i.dispatchCode === s.code && i.km && i.km > 0)
                            .reduce((sum, i) => sum + Number(i.km || 0), 0);
                          const prefix = multipleLogs ? `${s.code}: ` : '';
                          if (kmExtras > 0 && s.includedKm !== null) {
                            return `${prefix}${formatReceiptKm(s.totalKm!)} km totales (${formatReceiptKm(s.includedKm)} km base + ${formatReceiptKm(kmExtras)} km extras)`;
                          }
                          if (kmExtras > 0) {
                            return `${prefix}${formatReceiptKm(s.totalKm!)} km totales (${formatReceiptKm(kmExtras)} km extras)`;
                          }
                          if (s.includedKm !== null) {
                            return `${prefix}${formatReceiptKm(s.totalKm!)} km totales (base hasta ${formatReceiptKm(s.includedKm)} km)`;
                          }
                          return `${prefix}${formatReceiptKm(s.totalKm!)} km recorridos`;
                        })
                        .join(' · ')}
                    </p>
                  </div>
                )}
              </div>

              {/* Breakdown table — ONLY visible non-zero items */}
              <div className="mt-6">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                  Desglose de conceptos liquidados
                </p>
                {visibleItems.length > 0 ? (
                  <div className="overflow-hidden rounded-xl border border-slate-200">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                          <th className="px-4 py-2.5">Concepto / detalle</th>
                          <th className="px-4 py-2.5 whitespace-nowrap">LOG · fecha servicio</th>
                          <th className="px-4 py-2.5 text-right whitespace-nowrap">Importe</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleItems.map(item => {
                          const isDiscount = item.category === 'discount';
                          const hasKm = item.category === 'km_extra' && item.km !== null && item.km !== undefined && item.km > 0;
                          return (
                            <tr key={item.id} className="border-b border-slate-100 last:border-b-0">
                              <td className="px-4 py-3 align-top">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span
                                    className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${CATEGORY_BADGE_STYLES[item.category]}`}
                                  >
                                    {RECEIPT_CATEGORY_SHORT[item.category]}
                                  </span>
                                  <span className="font-semibold text-slate-900">{item.label}</span>
                                </div>
                                {hasKm && (
                                  <p className="mt-1 text-xs font-medium text-indigo-700">
                                    {formatReceiptKm(item.km!)} km
                                    {item.unitPrice ? ` × ${formatReceiptMoney(item.unitPrice)} / km` : ''}
                                  </p>
                                )}
                                {item.observation?.trim() && (
                                  <p className="mt-1 text-xs text-slate-600">{item.observation.trim()}</p>
                                )}
                              </td>
                              <td className="px-4 py-3 align-top text-xs text-slate-600 whitespace-nowrap">
                                <span className="font-semibold text-slate-800">{item.dispatchCode}</span>
                                <span className="block text-[11px] text-slate-500">
                                  {formatReceiptDate(item.serviceDate)}
                                </span>
                              </td>
                              <td
                                className={`px-4 py-3 align-top text-right font-bold whitespace-nowrap ${
                                  isDiscount ? 'text-rose-700' : 'text-slate-900'
                                }`}
                              >
                                {formatReceiptMoney(isDiscount ? -item.amount : item.amount)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
                    Seleccioná al menos un concepto con importe distinto de $ 0,00 para emitir el recibo.
                  </div>
                )}
              </div>

              {/* Totals & Payment channel */}
              <div data-pdf-keep-together className="mt-5 grid gap-4 sm:grid-cols-[1.15fr_1fr]">
                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                  <div className="space-y-2">
                    <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      <Wallet size={14} />
                      <span>Datos del pago</span>
                    </div>
                    <div>
                      <p className="text-slate-500">Medio / cuenta utilizada</p>
                      <p className="text-sm font-bold text-slate-900">{paymentChannel}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Referencia de Tesorería</p>
                      <p className="font-semibold text-slate-800">{draft.movementCode}</p>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl border-2 border-slate-900 bg-slate-900 p-4 text-white">
                  {totals.discounts > 0 && (
                    <div className="mb-2.5 space-y-1 border-b border-slate-700 pb-2.5 text-xs">
                      <div className="flex justify-between text-slate-300">
                        <span>Subtotal conceptos</span>
                        <span>{formatReceiptMoney(totals.gross)}</span>
                      </div>
                      <div className="flex justify-between text-rose-300">
                        <span>Descuentos aplicados</span>
                        <span>{formatReceiptMoney(-totals.discounts)}</span>
                      </div>
                    </div>
                  )}
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-300">Total neto abonado</p>
                  <p className="mt-1 text-2xl font-black tracking-tight text-white">
                    {formatReceiptMoney(totals.net)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-400">
                    {totals.count} {totals.count === 1 ? 'concepto liquidado' : 'conceptos liquidados'}
                  </p>
                </div>
              </div>

              {/* General notes */}
              {draft.generalNotes.trim() && (
                <div data-pdf-keep-together className="mt-4 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 text-xs">
                  <p className="font-bold uppercase tracking-wide text-slate-500">Observaciones</p>
                  <p className="mt-1 whitespace-pre-wrap text-slate-700">{draft.generalNotes.trim()}</p>
                </div>
              )}

              {/* Footer / Signature */}
              <div
                data-pdf-keep-together
                className="mt-8 flex flex-wrap items-end justify-between gap-6 border-t border-slate-200 pt-5 text-[11px] text-slate-400"
              >
                <div>
                  <p>Comprobante interno emitido desde Zono ERP.</p>
                  <p>Fecha de pago: {formatReceiptDate(draft.paymentDate)} · {draft.movementCode}</p>
                </div>
                <div className="w-52 border-t border-slate-300 pt-1.5 text-center text-slate-500">
                  Recibí conforme · Fletero
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
