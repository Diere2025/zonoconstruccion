-- Performance indexes for /admin/compras queries and PostgREST nested joins.
-- Safe for online production execution (CONCURRENTLY, IF NOT EXISTS).

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_purchase_order_items_po_id
  ON public.purchase_order_items (purchase_order_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_purchase_reception_items_rec_id
  ON public.purchase_reception_items (purchase_reception_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_purchase_reception_items_po_item_id
  ON public.purchase_reception_items (purchase_order_item_id)
  WHERE purchase_order_item_id IS NOT NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_purchase_receptions_po_id
  ON public.purchase_receptions (purchase_order_id)
  WHERE purchase_order_id IS NOT NULL;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_purchase_receptions_date_desc
  ON public.purchase_receptions (reception_date DESC NULLS LAST);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_product_cost_alerts_pending_created
  ON public.product_cost_alerts (created_at DESC)
  WHERE status = 'Pendiente';

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_purchase_orders_date_oc_desc
  ON public.purchase_orders (order_date DESC NULLS LAST, oc_code DESC NULLS LAST);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_supplier_purchases_created_desc
  ON public.supplier_purchases (created_at DESC NULLS LAST);
