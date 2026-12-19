-- Migration v299: Performance indexes for /vendedores/ruteo
-- Eliminates PostgREST statement timeout (>9s) on the History tab of Ruteo de Entregas
-- and accelerates failed deliveries and recent route sheets lookups.
-- All indexes use CONCURRENTLY so production reads/writes are never locked.

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_deliveries_history_delivery_date_desc
  ON public.deliveries (delivery_date DESC NULLS LAST)
  WHERE (status IN ('entregado', 'fallido'));

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_deliveries_failed_delivery_date_desc
  ON public.deliveries (delivery_date DESC NULLS LAST)
  WHERE (status = 'fallido');

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_route_sheets_delivery_date_desc
  ON public.route_sheets (delivery_date DESC);

ANALYZE public.deliveries;
ANALYZE public.route_sheets;
