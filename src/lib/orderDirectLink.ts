export interface OrderDirectLinkTarget {
  id: string;
  legacy_code?: string | null;
}

export interface OrderActionAvailabilityInput {
  status?: string | null;
  channel?: string | null;
  role?: string | null;
  canModifyOrder?: boolean;
  isSyncing?: boolean;
  isReactivating?: boolean;
}

export interface OrderActionAvailability {
  isCanceled: boolean;
  canCopyLink: boolean;
  canPrint: boolean;
  canEdit: boolean;
  canViewHistory: boolean;
  canClone: boolean;
  showSyncSheet: boolean;
  canSyncSheet: boolean;
  canCancel: boolean;
  showReactivate: boolean;
  canReactivate: boolean;
  canDeleteTestOrder: boolean;
}

const UUID_ORDER_PARAM_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeOrderLookupParam(raw: string | null | undefined): string {
  return String(raw || "").trim();
}

export function isUuidOrderParam(value: string): boolean {
  return UUID_ORDER_PARAM_REGEX.test(normalizeOrderLookupParam(value));
}

export function getOrderDirectSlug(order: OrderDirectLinkTarget): string {
  const code = String(order.legacy_code || "").trim();
  if (code) return code;
  return String(order.id || "").trim();
}

export function buildOrderDirectPath(order: OrderDirectLinkTarget): string {
  const slug = getOrderDirectSlug(order);
  if (!slug) return "/vendedores/pedidos";
  return `/vendedores/pedidos/${encodeURIComponent(slug)}`;
}

export function buildOrderDirectUrl(
  order: OrderDirectLinkTarget,
  origin?: string | null
): string {
  const path = buildOrderDirectPath(order);
  const cleanOrigin = String(origin || "").trim().replace(/\/+$/, "");
  return cleanOrigin ? `${cleanOrigin}${path}` : path;
}

export function resolveOrderActionAvailability({
  status,
  channel,
  role,
  canModifyOrder = true,
  isSyncing = false,
  isReactivating = false,
}: OrderActionAvailabilityInput): OrderActionAvailability {
  const normalizedStatus = String(status || "").trim();
  const isCanceled = normalizedStatus === "Cancelado" || normalizedStatus === "Anulado";
  const showSyncSheet = canModifyOrder && channel !== "mayorista";

  return {
    isCanceled,
    canCopyLink: true,
    canPrint: true,
    canEdit: canModifyOrder && !isCanceled,
    canViewHistory: true,
    canClone: canModifyOrder,
    showSyncSheet,
    canSyncSheet: showSyncSheet && !isSyncing && !isCanceled,
    canCancel: canModifyOrder && !isCanceled,
    showReactivate: canModifyOrder && isCanceled,
    canReactivate: canModifyOrder && isCanceled && !isReactivating,
    canDeleteTestOrder: role === "admin",
  };
}
