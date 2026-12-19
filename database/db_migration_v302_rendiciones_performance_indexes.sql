-- Performance index for /admin/rendiciones electronic ticket reconciliation lookup.
-- Safe for online production execution (CONCURRENTLY, IF NOT EXISTS).

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_treasury_settlement_electronic_tickets_mp_payment
  ON public.treasury_settlement_electronic_tickets (mp_payment_id)
  WHERE mp_payment_id IS NOT NULL;
