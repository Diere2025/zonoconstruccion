'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Loader2,
  Package,
  Search,
  ShieldAlert,
  Tag,
  Trash2,
} from 'lucide-react';
import { formatPrice } from '@/lib/utils';
import {
  PhysicalStage,
  ProviderRecoveryType,
  ProviderTicketRecord,
  ProviderTicketStatus,
  formatDateCalendar,
  isImageAttachment,
} from './types';

const STATUS_OPTIONS: Array<{ value: ProviderTicketStatus; label: string; tone: string }> = [
  { value: 'pendiente_reclamo', label: '1. Pendiente de reclamar', tone: 'amber' },
  { value: 'reclamado', label: '2. Reclamado al proveedor', tone: 'blue' },
  { value: 'aprobado_esperando', label: '3. Aprobado · Esperando reposición / NC', tone: 'indigo' },
  { value: 'cerrado_recuperado', label: '4. Cerrado · Recuperado (acredita EERR)', tone: 'emerald' },
  { value: 'cerrado_rechazado', label: '5. Cerrado · Rechazado por proveedor', tone: 'red' },
  { value: 'cerrado_segunda', label: '6. Cerrado · Derivado a Segunda / Outlet', tone: 'purple' },
  { value: 'cerrado_descarte', label: '7. Cerrado · Descarte / Pérdida', tone: 'slate' },
  { value: 'cerrado_reclasificado', label: '8. Cerrado · Reclasificado desde reclamo', tone: 'slate' },
];

const CLOSED_STATUSES = new Set<ProviderTicketStatus>([
  'cerrado_recuperado',
  'cerrado_rechazado',
  'cerrado_segunda',
  'cerrado_descarte',
  'cerrado_reclasificado',
]);

const PHYSICAL_OPTIONS: Array<{ value: PhysicalStage; label: string }> = [
  { value: 'en_cliente', label: 'En domicilio del cliente (a retirar)' },
  { value: 'en_deposito', label: 'En depósito Zono (retirado)' },
  { value: 'enviado_proveedor', label: 'Enviado / entregado al proveedor' },
  { value: 'resuelto', label: 'Resuelto / cerrado' },
];

const RECOVERY_OPTIONS: Array<{ value: ProviderRecoveryType; label: string }> = [
  { value: 'reposicion_fisica', label: 'Reposición física de unidad nueva' },
  { value: 'nota_credito', label: 'Nota de crédito del proveedor' },
  { value: 'descuento_cta_cte', label: 'Descuento en cuenta corriente' },
  { value: 'sin_recupero', label: 'Sin recupero (pérdida)' },
];

function normalizeStatus(status?: string | null): ProviderTicketStatus {
  if (!status || status === 'no_reclamado') return 'pendiente_reclamo';
  if (status === 'enviado_a_fabrica') return 'reclamado';
  if (status === 'aprobado_por_proveedor') return 'aprobado_esperando';
  if (status === 'rechazado_por_proveedor') return 'cerrado_rechazado';
  return status as ProviderTicketStatus;
}

export interface ProviderTicketsSummary {
  total: number;
  pendientes: number;
  en_gestion: number;
  recuperados: number;
  rechazados: number;
  derivados?: number;
  monto_recuperado: number;
  costo_estimado_abierto: number;
}

interface Props {
  tickets: ProviderTicketRecord[];
  summary: ProviderTicketsSummary;
  canEvaluate: boolean;
  loading: boolean;
  onUpdateTicket: (payload: {
    ticketId: string;
    supplierClaimStatus: ProviderTicketStatus;
    physicalStage: PhysicalStage;
    supplierName: string;
    supplierReference: string;
    recoveryType: ProviderRecoveryType | null;
    recoveredAmount: number | null;
    notes: string;
    sendToOutlet?: boolean;
    sendToDiscard?: boolean;
  }) => Promise<void>;
  onOpenClaimByCode?: (claimCode: string) => void;
}

export default function ProviderTicketsPanel({
  tickets,
  summary,
  canEvaluate,
  loading,
  onUpdateTicket,
  onOpenClaimByCode,
}: Props) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'abiertos' | 'segunda_descarte' | ProviderTicketStatus>('abiertos');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return tickets.filter(t => {
      const st = normalizeStatus(t.supplier_claim_status);
      if (statusFilter === 'abiertos' && CLOSED_STATUSES.has(st)) {
        return false;
      }
      if (
        statusFilter === 'segunda_descarte' &&
        st !== 'cerrado_segunda' &&
        st !== 'cerrado_descarte' &&
        st !== 'cerrado_reclasificado'
      ) {
        return false;
      }
      if (statusFilter !== 'all' && statusFilter !== 'abiertos' && statusFilter !== 'segunda_descarte' && st !== statusFilter) {
        return false;
      }
      if (!needle) return true;
      const hay = [
        t.ticket_code,
        t.claim_code,
        t.exchange_order_code,
        t.supplier_name,
        t.suppliers?.name,
        t.products?.name,
        t.products?.sku,
        t.supplier_reference,
        t.issue_description,
      ]
        .map(v => String(v || '').toLowerCase())
        .join(' ');
      return hay.includes(needle);
    });
  }, [tickets, statusFilter, query]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-14 text-sm text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Cargando tickets con proveedores...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
          <div className="text-[11px] font-semibold text-amber-800">Pendientes de reclamar</div>
          <div className="mt-0.5 text-xl font-bold text-amber-950">{summary.pendientes}</div>
        </div>
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3.5">
          <div className="text-[11px] font-semibold text-indigo-800">En gestión / esperando</div>
          <div className="mt-0.5 text-xl font-bold text-indigo-950">{summary.en_gestion}</div>
          {summary.costo_estimado_abierto > 0 && (
            <div className="text-[11px] text-indigo-700">
              Costo abierto est.: {formatPrice(summary.costo_estimado_abierto)}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
          <div className="text-[11px] font-semibold text-emerald-800">Cerrados · Recuperados</div>
          <div className="mt-0.5 text-xl font-bold text-emerald-950">{summary.recuperados}</div>
          <div className="text-[11px] text-emerald-700">
            Recuperado: {formatPrice(summary.monto_recuperado)}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div className="text-[11px] font-semibold text-slate-600">Rechazados / Segunda / Descarte</div>
          <div className="mt-0.5 text-xl font-bold text-slate-900">
            {summary.rechazados + (summary.derivados || 0)}
          </div>
          {(summary.derivados || 0) > 0 && (
            <div className="text-[11px] text-slate-500">
              {summary.rechazados} rech. · {summary.derivados} segunda/descarte
            </div>
          )}
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'abiertos', label: 'Activos' },
            { key: 'pendiente_reclamo', label: 'Pendientes' },
            { key: 'reclamado', label: 'Reclamados' },
            { key: 'aprobado_esperando', label: 'Esperando reposición/NC' },
            { key: 'cerrado_recuperado', label: 'Recuperados' },
            { key: 'segunda_descarte', label: 'Segunda / Descarte' },
            { key: 'cerrado_rechazado', label: 'Rechazados' },
            { key: 'all', label: 'Todos' },
          ].map(opt => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setStatusFilter(opt.key as 'all' | 'abiertos' | 'segunda_descarte' | ProviderTicketStatus)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                statusFilter === opt.key
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Buscar PROV, REC, proveedor..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-1.5 pl-9 pr-3 text-xs focus:border-blue-500 focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 py-14 text-center space-y-2">
          <ShieldAlert className="mx-auto h-9 w-9 text-slate-300" />
          <h3 className="text-sm font-bold text-slate-800">No hay tickets de cambio con proveedores en este filtro</h3>
          <p className="text-xs text-slate-500">
            Cuando al aprobar un reclamo elegís <strong>Cambio / reclamo con proveedor</strong>, se crea automáticamente un ticket <strong>PROV-xxxx</strong> acá.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(ticket => (
            <ProviderTicketRow
              key={ticket.id}
              ticket={ticket}
              canEvaluate={canEvaluate}
              busy={busyId === ticket.id}
              onSave={async payload => {
                setBusyId(ticket.id);
                try {
                  await onUpdateTicket(payload);
                } finally {
                  setBusyId(null);
                }
              }}
              onOpenClaimByCode={onOpenClaimByCode}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ProviderTicketRow({
  ticket,
  canEvaluate,
  busy,
  onSave,
  onOpenClaimByCode,
}: {
  ticket: ProviderTicketRecord;
  canEvaluate: boolean;
  busy: boolean;
  onSave: (payload: {
    ticketId: string;
    supplierClaimStatus: ProviderTicketStatus;
    physicalStage: PhysicalStage;
    supplierName: string;
    supplierReference: string;
    recoveryType: ProviderRecoveryType | null;
    recoveredAmount: number | null;
    notes: string;
    sendToOutlet?: boolean;
    sendToDiscard?: boolean;
  }) => Promise<void>;
  onOpenClaimByCode?: (claimCode: string) => void;
}) {
  const [status, setStatus] = useState<ProviderTicketStatus>(normalizeStatus(ticket.supplier_claim_status));
  const [physicalStage, setPhysicalStage] = useState<PhysicalStage>(ticket.physical_stage || 'en_cliente');
  const [supplierName, setSupplierName] = useState(ticket.supplier_name || ticket.suppliers?.name || '');
  const [supplierReference, setSupplierReference] = useState(ticket.supplier_reference || '');
  const [recoveryType, setRecoveryType] = useState<ProviderRecoveryType | ''>(ticket.recovery_type || '');
  const [recoveredAmount, setRecoveredAmount] = useState(
    ticket.recovered_amount != null ? String(Math.round(Number(ticket.recovered_amount) * 100) / 100) : ''
  );
  const [notes, setNotes] = useState(ticket.notes || '');
  const [dirty, setDirty] = useState(false);

  const photos = (Array.isArray(ticket.photos) ? ticket.photos : []).filter(isImageAttachment);
  const estTotal = Math.round(Number(ticket.estimated_cost || 0) * Math.max(1, Number(ticket.quantity || 1)));
  const isAlreadyClosed = CLOSED_STATUSES.has(normalizeStatus(ticket.supplier_claim_status));

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
      {/* Encabezado del ticket */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
              {ticket.ticket_code || `PROV-${ticket.id.slice(0, 6).toUpperCase()}`}
            </span>
            {ticket.claim_code && (
              <button
                type="button"
                onClick={() => onOpenClaimByCode?.(ticket.claim_code!)}
                className="rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-800 hover:bg-blue-100"
              >
                {ticket.claim_code}
              </button>
            )}
            {ticket.exchange_order_code && (
              <span className="rounded-md border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-800">
                {ticket.exchange_order_code}
              </span>
            )}
            {ticket.outlet_unit_id && (
              <a
                href="/admin/outlet"
                className="inline-flex items-center gap-1 rounded-md border border-purple-200 bg-purple-50 px-2 py-0.5 text-[11px] font-semibold text-purple-800 hover:bg-purple-100"
              >
                <Tag className="h-3 w-3" /> En Segunda/Outlet <ExternalLink className="h-3 w-3" />
              </a>
            )}
            <span className="text-[11px] text-slate-400">{formatDateCalendar(ticket.created_at)}</span>
          </div>
          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <Package className="h-4 w-4 text-slate-400 shrink-0" />
            <span>
              {ticket.quantity && Number(ticket.quantity) > 1 ? `${ticket.quantity}× ` : ''}
              {ticket.products?.name || 'Producto'}
            </span>
          </div>
          <div className="text-xs text-slate-500">
            SKU: {ticket.products?.sku || 'S/D'}
            {ticket.serial_number ? ` · N/S: ${ticket.serial_number}` : ''}
            {estTotal > 0 ? ` · Costo ref.: ${formatPrice(estTotal)}` : ''}
          </div>
        </div>

        {photos.length > 0 && (
          <div className="flex items-center gap-1.5">
            {photos.slice(0, 3).map((url, idx) => (
              <a key={idx} href={url} target="_blank" rel="noopener noreferrer">
                <img src={url} alt={`Foto ${idx + 1}`} className="h-11 w-11 rounded-lg border border-slate-200 object-cover" />
              </a>
            ))}
          </div>
        )}
      </div>

      {ticket.issue_description && (
        <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-700">{ticket.issue_description}</div>
      )}

      {/* Formulario de seguimiento */}
      <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <label className="mb-1 block font-semibold text-slate-600">Estado con proveedor</label>
          <select
            disabled={!canEvaluate || busy}
            value={status}
            onChange={e => {
              const next = e.target.value as ProviderTicketStatus;
              setStatus(next);
              if (next === 'cerrado_recuperado' && !recoveredAmount && estTotal > 0) {
                setRecoveredAmount(String(estTotal));
              }
              if (next === 'cerrado_recuperado' && !recoveryType) {
                setRecoveryType('reposicion_fisica');
              }
              setDirty(true);
            }}
            className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-semibold"
          >
            {STATUS_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block font-semibold text-slate-600">Ubicación física de la unidad</label>
          <select
            disabled={!canEvaluate || busy}
            value={physicalStage}
            onChange={e => {
              setPhysicalStage(e.target.value as PhysicalStage);
              setDirty(true);
            }}
            className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 font-semibold"
          >
            {PHYSICAL_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block font-semibold text-slate-600">Proveedor</label>
          <input
            disabled={!canEvaluate || busy}
            type="text"
            value={supplierName}
            onChange={e => {
              setSupplierName(e.target.value);
              setDirty(true);
            }}
            placeholder="Ej: Cooper, Daewoo..."
            className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5"
          />
        </div>

        <div>
          <label className="mb-1 block font-semibold text-slate-600">N° de caso / Nota de Crédito</label>
          <input
            disabled={!canEvaluate || busy}
            type="text"
            value={supplierReference}
            onChange={e => {
              setSupplierReference(e.target.value);
              setDirty(true);
            }}
            placeholder="Ej: NC-000123 / Caso #45"
            className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5"
          />
        </div>

        <div>
          <label className="mb-1 block font-semibold text-slate-600">Forma de recupero</label>
          <select
            disabled={!canEvaluate || busy}
            value={recoveryType}
            onChange={e => {
              setRecoveryType(e.target.value as ProviderRecoveryType | '');
              setDirty(true);
            }}
            className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-1.5"
          >
            <option value="">Sin definir</option>
            {RECOVERY_OPTIONS.map(o => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block font-semibold text-slate-600">
            Monto recuperado ARS <span className="font-normal text-emerald-700">(acredita EERR)</span>
          </label>
          <input
            disabled={!canEvaluate || busy}
            type="number"
            min="0"
            step="0.01"
            value={recoveredAmount}
            onChange={e => {
              setRecoveredAmount(e.target.value);
              setDirty(true);
            }}
            placeholder={estTotal > 0 ? String(estTotal) : '0'}
            className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold"
          />
        </div>

        <div className="sm:col-span-2">
          <label className="mb-1 block font-semibold text-slate-600">Observaciones de seguimiento</label>
          <input
            disabled={!canEvaluate || busy}
            type="text"
            value={notes}
            onChange={e => {
              setNotes(e.target.value);
              setDirty(true);
            }}
            placeholder="Ej: Enviado foto por WhatsApp al representante, prometió NC próxima compra..."
            className="w-full rounded-xl border border-slate-200 px-2.5 py-1.5"
          />
        </div>
      </div>

      {canEvaluate && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {!ticket.outlet_unit_id && normalizeStatus(ticket.supplier_claim_status) !== 'cerrado_recuperado' && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  await onSave({
                    ticketId: ticket.id,
                    supplierClaimStatus: status === 'cerrado_rechazado' ? 'cerrado_rechazado' : 'cerrado_segunda',
                    physicalStage: 'resuelto',
                    supplierName,
                    supplierReference,
                    recoveryType: 'sin_recupero',
                    recoveredAmount: null,
                    notes: notes || 'Derivado a Segunda / Outlet desde Cambios con Proveedores',
                    sendToOutlet: true,
                  });
                  setStatus(status === 'cerrado_rechazado' ? 'cerrado_rechazado' : 'cerrado_segunda');
                  setDirty(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-purple-200 bg-purple-50 px-3 py-1.5 text-xs font-semibold text-purple-800 hover:bg-purple-100 disabled:opacity-40"
              >
                <Tag className="h-3.5 w-3.5" /> Pasar a Segunda / Outlet
              </button>
            )}
            {!isAlreadyClosed && (
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  await onSave({
                    ticketId: ticket.id,
                    supplierClaimStatus: 'cerrado_descarte',
                    physicalStage: 'resuelto',
                    supplierName,
                    supplierReference,
                    recoveryType: 'sin_recupero',
                    recoveredAmount: 0,
                    notes: notes || 'Enviado a descarte / pérdida',
                    sendToDiscard: true,
                  });
                  setStatus('cerrado_descarte');
                  setDirty(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" /> Enviar a Descarte / Pérdida
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={!dirty || busy}
            onClick={async () => {
              await onSave({
                ticketId: ticket.id,
                supplierClaimStatus: status,
                physicalStage,
                supplierName,
                supplierReference,
                recoveryType: recoveryType || null,
                recoveredAmount: recoveredAmount !== '' ? Number(recoveredAmount) : null,
                notes,
                sendToOutlet: status === 'cerrado_segunda' && !ticket.outlet_unit_id,
                sendToDiscard: status === 'cerrado_descarte',
              });
              setDirty(false);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-40"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            Guardar ticket
          </button>
        </div>
      )}
    </div>
  );
}
