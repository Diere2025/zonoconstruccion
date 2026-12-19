-- Performance trigram indexes for /admin/cobros-mp search ILIKE queries.
-- Safe for online production execution (CONCURRENTLY, IF NOT EXISTS).

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_mp_payments_payer_name_trgm
  ON public.mp_payments USING gin (payer_name gin_trgm_ops);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_mp_payments_raw_body_trgm
  ON public.mp_payments USING gin (raw_body gin_trgm_ops);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_mp_payments_order_code_trgm
  ON public.mp_payments USING gin (order_code gin_trgm_ops);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_mp_payments_formatted_amount_trgm
  ON public.mp_payments USING gin (formatted_amount gin_trgm_ops);
