export function isExcludedDeliveryStatus(status: string): boolean {
  const normalized = status.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  return /\b(postergad[oa]?|anulad[oa]?|cancelad[oa]?|no entregad[oa]?|fallid[oa]?|pendiente[_ ]ruteo)\b/.test(normalized);
}

export function isNoCollectionTerm(value?: string | null): boolean {
  const term = (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[._-]+/g, " ").replace(/\s+/g, " ").replace(/ \)/g, ")").trim();
  return /^(?:(?:cuenta corriente|cta cte)(?:\s*\(?(?:a\s+)?\d+\s+dias\)?)?|sin cobro(?: en (?:la entrega|destino))?(?:\s*\((?:cuenta corriente|cta cte)\))?|descuento(?: por)? (?:sueldo|nomina)|retiro de empleado)$/.test(term);
}

export function settlementNoCollectionTotal(
  orders: Array<{ noCollection?: boolean; routeCollectionAmount?: number; deliveryStatus?: string }>,
  gross: number,
): number {
  const total = orders.reduce((sum, order) =>
    order.noCollection && !isExcludedDeliveryStatus(order.deliveryStatus || "")
      ? sum + Math.max(0, Number(order.routeCollectionAmount) || 0) : sum, 0);
  return Math.min(Math.max(0, gross), Math.round(total * 100) / 100);
}

// A generic routing synchronization must not erase the result of this attempt.
export function settlementDeliveryStatus(status?: string | null, failureReason?: string | null): string {
  const normalized = String(status || "").trim().toLowerCase();
  if (normalized === "entregado" || normalized === "entregada") return status || "Entregado";
  if (/^pendiente[_ ]ruteo$/i.test(String(failureReason || "").trim())) return normalized === "fallido" ? "Entregando" : (status || "");
  if (isExcludedDeliveryStatus(failureReason || "")) return failureReason!;
  return normalized === "fallido" ? (failureReason || "No entregado") : (status || "");
}

// Routing placeholders are not a manually recorded failed delivery.
export function isSettlementDeliveryCorrection(status?: string | null, failureReason?: string | null): boolean {
  const reason = String(failureReason || '').trim().toLowerCase();
  if (reason === 'pendiente_ruteo' || reason === 'pendiente ruteo') return false;
  return isExcludedDeliveryStatus(settlementDeliveryStatus(status, failureReason));
}

// An explicit outcome from the logistics sheet wins over an older draft correction.
export function settlementPreviewDeliveryStatus(sheetStatus: string, correction?: string): string {
  return correction && sheetStatus === 'Entregando' ? correction : sheetStatus;
}

export function settlementOrderAmount(order: { toCollectAmount?: number; totalAmount?: number; deliveryStatus?: string }): number {
  if (isExcludedDeliveryStatus(order.deliveryStatus || "")) return 0;
  return Math.max(0, Number(order.toCollectAmount ?? order.totalAmount ?? 0) || 0);
}

export function settlementOrdersTotal(orders: Array<{ toCollectAmount?: number; totalAmount?: number; deliveryStatus?: string }>): number {
  return orders.reduce((sum, order) => sum + settlementOrderAmount(order), 0);
}

export interface SettlementTicketReference {
  amount: number;
  orderId?: string | null;
  orderCode?: string | null;
  mpPaymentId?: string | null;
}

export interface SettlementOrderReference {
  orderId?: string | null;
  orderCode?: string | null;
  deliveryStatus?: string | null;
  noCollection?: boolean;
  linkedPayments?: Array<{ id: string }>;
}

const normalizeCode = (code?: string | null) => String(code || "").trim().toUpperCase();

export function isExcludedSettlementTicket(ticket: SettlementTicketReference, orders: SettlementOrderReference[]): boolean {
  const code = normalizeCode(ticket.orderCode);
  return orders.some(order => {
    if (!order.noCollection && !isExcludedDeliveryStatus(order.deliveryStatus || "")) return false;
    return Boolean(
      (ticket.orderId && order.orderId && ticket.orderId === order.orderId) ||
      (code && normalizeCode(order.orderCode) === code) ||
      (!ticket.orderId && !code && ticket.mpPaymentId && order.linkedPayments?.some(payment => payment.id === ticket.mpPaymentId)),
    );
  });
}

export function settlementElectronicTicketTotals<T extends SettlementTicketReference>(
  tickets: T[], orders: SettlementOrderReference[],
): { included: number; excluded: number; excludedCount: number } {
  return tickets.reduce((totals, ticket) => {
    const amount = Number(ticket.amount) || 0;
    if (isExcludedSettlementTicket(ticket, orders)) {
      totals.excluded += amount;
      totals.excludedCount += 1;
    } else {
      totals.included += amount;
    }
    return totals;
  }, { included: 0, excluded: 0, excludedCount: 0 });
}

const formatIsoDay = (iso?: string | null): string => {
  const match = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : String(iso || "");
};

export function confirmedDeliveryOverwriteError(
  orderCode: string,
  existingDelivery: { status?: string | null; real_delivery_date?: string | null; route_sheet_id?: string | null } | null | undefined,
  targetDate: string,
  targetRouteSheetId: string,
  priorConfirmedSettlement: { code?: string | null; settlement_date?: string | null } | null | undefined,
): string | null {
  if (!existingDelivery || !priorConfirmedSettlement) return null;
  const status = String(existingDelivery.status || "").trim().toLowerCase();
  const realDate = String(existingDelivery.real_delivery_date || "").slice(0, 10);
  if (status !== "entregado" || !realDate || realDate === targetDate) return null;
  if (existingDelivery.route_sheet_id && existingDelivery.route_sheet_id === targetRouteSheetId) return null;
  const code = priorConfirmedSettlement.code || "otra rendición";
  return `El pedido ${orderCode} ya figura entregado el ${formatIsoDay(realDate)} en la rendición confirmada ${code}. Revisá si el código está repetido en Entregados antes de continuar.`;
}

export function duplicateConfirmedPaymentError(
  tickets: Array<{ amount?: number | string | null; order_code?: string | null; reference?: string | null; mp_payment_id?: string | null }>,
  confirmedUsages: Array<{ mp_payment_id: string; settlement_code?: string | null; settlement_date?: string | null }>,
): string | null {
  if (!confirmedUsages.length) return null;
  const byPaymentId = new Map(confirmedUsages.map(u => [u.mp_payment_id, u]));
  for (const ticket of tickets) {
    if (!(Number(ticket.amount) > 0) || !ticket.mp_payment_id) continue;
    const conflict = byPaymentId.get(ticket.mp_payment_id);
    if (!conflict) continue;
    const label = ticket.order_code || ticket.reference || ticket.mp_payment_id;
    const datePart = conflict.settlement_date ? ` (${formatIsoDay(conflict.settlement_date)})` : "";
    return `El cobro digital de ${label} ya fue rendido en la rendición confirmada ${conflict.settlement_code || "anterior"}${datePart}. Quitá o reemplazá ese ticket antes de confirmar.`;
  }
  return null;
}

export function cancelledOrderSettlementError(
  orders: Array<{ legacy_code?: string | null; status?: string | null }>,
): string | null {
  const cancelled = orders.filter(o => {
    const s = String(o.status || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    return s.includes("cancelad") || s.includes("anulad");
  });
  if (!cancelled.length) return null;
  const codes = [...new Set(cancelled.map(o => o.legacy_code || "sin código"))].join(", ");
  return `El pedido ${codes} figura Cancelado/Anulado en el ERP pero tiene entrega o cobro registrado en esta rendición. Reactivá el pedido o corregí la rendición antes de confirmar.`;
}
