import type { DeliveryMode, RecoveryDisposition } from '@/lib/postventa/claimMessages';

export type WorkflowStage = 'en_evaluacion' | 'aceptado' | 'rechazado' | 'resuelto' | 'anulado';
export type EffectiveClaimStage = 'en_evaluacion' | 'aceptado' | 'en_logistica' | 'resuelto' | 'rechazado' | 'anulado';
export type DecisionType = 'cambio' | 'devolucion' | 'garantia' | 'despacho' | 'bonificacion';
export type ProviderTicketStatus =
  | 'pendiente_reclamo'
  | 'reclamado'
  | 'aprobado_esperando'
  | 'cerrado_recuperado'
  | 'cerrado_rechazado'
  | 'cerrado_segunda'
  | 'cerrado_descarte'
  | 'cerrado_reclasificado'
  | 'no_reclamado'
  | 'enviado_a_fabrica'
  | 'aprobado_por_proveedor'
  | 'rechazado_por_proveedor';
export type PhysicalStage = 'en_cliente' | 'en_deposito' | 'enviado_proveedor' | 'resuelto';
export type ProviderRecoveryType = 'reposicion_fisica' | 'nota_credito' | 'descuento_cta_cte' | 'sin_recupero';

export interface ProviderTicketRecord {
  id: string;
  ticket_code?: string | null;
  claim_id?: string | null;
  claim_code?: string | null;
  return_id?: string | null;
  exchange_order_id?: string | null;
  exchange_order_code?: string | null;
  product_id?: string | null;
  supplier_id?: string | null;
  supplier_name?: string | null;
  quantity?: number | null;
  estimated_cost?: number | null;
  serial_number?: string | null;
  issue_description?: string | null;
  physical_stage?: PhysicalStage | null;
  supplier_claim_status?: ProviderTicketStatus | null;
  supplier_reference?: string | null;
  customer_resolution?: string | null;
  recovery_type?: ProviderRecoveryType | null;
  recovered_amount?: number | null;
  claimed_at?: string | null;
  resolved_at?: string | null;
  outlet_unit_id?: string | null;
  photos?: string[] | null;
  notes?: string | null;
  created_at?: string;
  updated_at?: string;
  products?: { name?: string; sku?: string } | null;
  suppliers?: { name?: string } | null;
}
export type ClaimCategory =
  | 'falla_producto'
  | 'error_despacho'
  | 'faltante'
  | 'danio_transporte'
  | 'cambio_cliente'
  | 'devolucion'
  | 'otro';

export interface AffectedItem {
  product_id?: string | null;
  product_name: string;
  quantity?: number;
  unit_price?: number;
  affected_qty: number;
}

export interface CustomerClaimRecord {
  id: string;
  claim_code: string;
  order_id?: string | null;
  client_id?: string | null;
  order_code: string;
  claim_date?: string | null;
  delivery_date?: string | null;
  order_date?: string | null;
  deadline_date?: string | null;
  customer_name: string;
  phone: string;
  phone2?: string;
  email?: string;
  detail: string;
  group_message?: string;
  sale_origin?: string;
  seller_name?: string;
  status: string;
  workflow_stage: WorkflowStage;
  effective_stage?: EffectiveClaimStage;
  claim_category?: string;
  affected_items?: AffectedItem[];
  attachments?: string[];
  whaticket_link?: string;
  locality?: string;
  address?: string;
  maps_link?: string;
  product_type?: string;
  payment_method?: string;
  dni_cuit?: string;
  payment_status?: string;
  decision?: 'aceptado' | 'rechazado' | null;
  decision_type?: DecisionType | null;
  decision_notes?: string;
  decided_by?: string | null;
  decided_by_name?: string;
  decided_at?: string | null;
  return_exchange_id?: string | null;
  exchange_order_id?: string | null;
  exchange_order_code?: string;
  exchange_order_status?: string | null;
  exchange_delivered_date?: string | null;
  resolved_by?: string | null;
  resolved_by_name?: string;
  resolved_at?: string | null;
  annulment_reason?: string;
  annulled_by?: string | null;
  annulled_by_name?: string;
  annulled_at?: string | null;
  client_message?: string;
  recovery_disposition?: RecoveryDisposition;
  recovery_notes?: string;
  recovery_updated_by_name?: string;
  recovery_updated_at?: string | null;
  outlet_unit_id?: string | null;
  outlet_unit_code?: string | null;
  delivery_mode?: DeliveryMode;
  coordination_notes?: string;
  coordination_updated_by_name?: string;
  coordination_updated_at?: string | null;
  provider_tickets?: Array<{
    id: string;
    ticket_code?: string | null;
    supplier_name?: string | null;
    supplier_claim_status?: string | null;
    physical_stage?: string | null;
    recovered_amount?: number | null;
  }>;
  sheet_row_number?: number | null;
  sheet_synced_at?: string | null;
  sheet_sync_error?: string | null;
  telegram_sent_at?: string | null;
  telegram_error?: string | null;
  source: 'erp' | 'sheet_backfill';
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderSearchResult {
  id: string;
  legacy_code?: string | null;
  customer_name: string;
  total_amount: number;
  order_date?: string | null;
  initial_delivery_date?: string | null;
  max_delivery_date?: string | null;
  status: string;
  payment_status?: string | null;
  client_id?: string | null;
  seller_id?: string | null;
  payment_method_id?: string | null;
  locality?: string | null;
  address?: string | null;
  google_maps_link?: string | null;
  whaticket_link?: string | null;
  channel?: string | null;
  invoice_cuit?: string | null;
  order_items?: Array<{
    id: string;
    product_id: string;
    product_name: string;
    quantity: number;
    unit_price: number;
  }>;
  shipping_address_snapshot?: { phone?: string; contact_phone?: string } | null;
  clients?:
    | { id: string; business_name?: string; phone_primary?: string; phone_secondary?: string; email?: string; tax_id?: string }
    | Array<{ id: string; business_name?: string; phone_primary?: string; phone_secondary?: string; email?: string; tax_id?: string }>
    | null;
  sellers?: { id: string; full_name?: string } | Array<{ id: string; full_name?: string }> | null;
  payment_methods?: { id: string; name?: string } | Array<{ id: string; name?: string }> | null;
}

export interface ClaimsCounts {
  en_evaluacion_erp: number;
  aceptado_erp: number;
  en_logistica_erp: number;
  resuelto_erp: number;
  rechazado_erp: number;
  anulado_erp: number;
  erp_total: number;
  historico_total: number;
}

export interface ClaimsPermissions {
  canEvaluate: boolean;
  isAdmin: boolean;
  userId: string;
  userName: string;
  roles: string[];
}

export const CLAIM_CATEGORIES: Array<{ value: ClaimCategory; label: string }> = [
  { value: 'falla_producto', label: 'Falla de producto / Calidad' },
  { value: 'error_despacho', label: 'Error de despacho / Variante' },
  { value: 'faltante', label: 'Faltante en entrega' },
  { value: 'danio_transporte', label: 'Daño en transporte' },
  { value: 'cambio_cliente', label: 'Cambio pedido por cliente' },
  { value: 'devolucion', label: 'Devolución' },
  { value: 'otro', label: 'Otro motivo' },
];

export const DECISION_TYPES: Array<{ value: DecisionType; label: string; description: string }> = [
  { value: 'cambio', label: 'Cambio de mercadería', description: 'Se retira el producto y se entrega reemplazo' },
  { value: 'despacho', label: 'Error de despacho / Faltante', description: 'Reposición o entrega de faltante por logística' },
  { value: 'garantia', label: 'Garantía de fábrica', description: 'Descarte por falla técnica + seguimiento a proveedor' },
  { value: 'devolucion', label: 'Devolución', description: 'Retiro de mercadería con reintegro o saldo a favor' },
  { value: 'bonificacion', label: 'Bonificación / Nota de crédito', description: 'Descuento o crédito sin movimiento físico' },
];

export function categoryLabel(value?: string | null): string {
  if (!value) return 'Sin categoría';
  return CLAIM_CATEGORIES.find(c => c.value === value)?.label || value;
}

export function decisionTypeLabel(value?: string | null): string {
  if (!value) return '';
  return DECISION_TYPES.find(d => d.value === value)?.label || value;
}

/** Formatea fecha calendario YYYY-MM-DD sin conversión de zona horaria a DD/MM/YYYY */
export function formatDateCalendar(iso?: string | null): string {
  if (!iso) return '—';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return String(iso);
}

/** Formatea timestamp ISO en America/Argentina/Buenos_Aires (DD/MM/YYYY HH:mm 24h) */
export function formatDateTimeAR(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Argentina/Buenos_Aires',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find(p => p.type === t)?.value || '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

export function isImageAttachment(url: string): boolean {
  return /\.(jpe?g|png|webp|gif)(\?.*)?$/i.test(url);
}
