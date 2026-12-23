export const JAZMIN_SELLER_ID = '13430e05-b61a-4a3f-9fc3-152d377c4b0c';

export const LUDMILA_SELLER_IDS = [
  '54b2d319-8f6f-47ff-b794-b7731978410a',
  '8207801b-b6cb-48cc-af0f-d2f9f2c98032',
] as const;

export const FACUNDO_PEER_SELLER_IDS = [
  '3820a0fe-bb0a-4a84-ad85-79e49868cad7',
  '54b9ce55-7354-4b39-9886-314aa79f6aa6',
] as const;

export const SHARED_RETAIL_SELLER_PEER_IDS = [
  JAZMIN_SELLER_ID,
  ...LUDMILA_SELLER_IDS,
] as const;

const SHARED_RETAIL_PEER_SET = new Set<string>(SHARED_RETAIL_SELLER_PEER_IDS);
const LUDMILA_ID_SET = new Set<string>(LUDMILA_SELLER_IDS);
const FACUNDO_ID_SET = new Set<string>(FACUNDO_PEER_SELLER_IDS);

export function isSharedRetailPeerSeller(sellerId?: string | null): boolean {
  return Boolean(sellerId && SHARED_RETAIL_PEER_SET.has(sellerId));
}

export function canSellerAccessOrder(
  actorUserId?: string | null,
  orderSellerId?: string | null
): boolean {
  if (!actorUserId || !orderSellerId) return false;
  if (actorUserId === orderSellerId) return true;
  if (FACUNDO_ID_SET.has(actorUserId) && FACUNDO_ID_SET.has(orderSellerId)) return true;
  return SHARED_RETAIL_PEER_SET.has(actorUserId) && SHARED_RETAIL_PEER_SET.has(orderSellerId);
}

export function getAccessibleOrderSellerIds(
  userId?: string | null,
  includePeers: boolean = true
): string[] {
  if (!userId) return [];
  if (FACUNDO_ID_SET.has(userId)) return [...FACUNDO_PEER_SELLER_IDS];
  if (SHARED_RETAIL_PEER_SET.has(userId)) {
    if (includePeers) return [...SHARED_RETAIL_SELLER_PEER_IDS];
    return LUDMILA_ID_SET.has(userId) ? [...LUDMILA_SELLER_IDS] : [userId];
  }
  return [userId];
}

export function isModifyingOtherSellerOrder(
  actorUserId?: string | null,
  orderSellerId?: string | null,
  role?: string | null
): boolean {
  if (!actorUserId || !orderSellerId) return false;
  if (role === 'admin') return false;
  if (actorUserId === orderSellerId) return false;
  if (LUDMILA_ID_SET.has(actorUserId) && LUDMILA_ID_SET.has(orderSellerId)) return false;
  if (FACUNDO_ID_SET.has(actorUserId) && FACUNDO_ID_SET.has(orderSellerId)) return false;
  return true;
}
