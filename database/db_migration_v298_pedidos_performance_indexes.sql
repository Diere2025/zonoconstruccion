-- Migration v298: Performance indexes for /vendedores/pedidos and /api/vendedores/pedidos-init
-- All indexes are created with CONCURRENTLY so production reads/writes are never blocked.
-- Run each statement individually outside a transaction block.

-- 1. Clients recent lookup in /api/vendedores/pedidos-init (eliminates 3.6s seq-scan/sort on 94k clients)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_clients_created_at_desc
  ON public.clients (created_at DESC);

-- 2. Active orders filtered by status (e.g. Pendiente/Entregando/En Espera)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_active_status_date_created_at
  ON public.orders (status, order_date DESC, created_at DESC)
  WHERE ((totals -> 'importacion_historica') IS NULL);

-- 3. Active orders filtered by channel (e.g. mayorista list)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_active_channel_date_created_at
  ON public.orders (channel, order_date DESC, created_at DESC)
  WHERE ((totals -> 'importacion_historica') IS NULL);

-- 4. Historical orders list (avoids skipping 16k+ active rows before reaching historical imports)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_historical_date_created_at
  ON public.orders (order_date DESC, created_at DESC)
  WHERE ((totals -> 'importacion_historica') IS NOT NULL);

-- 5. Locality trigram search on orders
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_orders_locality_trgm
  ON public.orders USING gin (locality public.gin_trgm_ops);

-- 6. Product filter inner join on order_items (266k+ rows)
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_order_items_product_id_order_id
  ON public.order_items (product_id, order_id)
  WHERE (product_id IS NOT NULL);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_order_items_orphan_product_name_trgm
  ON public.order_items USING gin (product_name public.gin_trgm_ops)
  WHERE (product_id IS NULL);

ANALYZE public.clients;
ANALYZE public.orders;
ANALYZE public.order_items;
