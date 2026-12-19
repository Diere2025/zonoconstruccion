-- Performance indexes and RPC optimization for Wave A:
-- #6 /admin/finanzas, #7 /vendedores/clientes, #8 /admin/catalogo
-- Safe for online production execution (CONCURRENTLY, IF NOT EXISTS).

-- Full (non-partial) FK indexes so PostgREST embedded joins avoid Seq Scans
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_client_payments_cash_transaction_id
  ON public.client_payments (cash_transaction_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_client_payments_client_id
  ON public.client_payments (client_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_supplier_payments_cash_transaction_id
  ON public.supplier_payments (cash_transaction_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_price_list_items_price_list_id
  ON public.price_list_items (price_list_id);

CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_products_non_outlet_created
  ON public.products (created_at DESC)
  WHERE is_outlet_unit IS FALSE;

-- Split v_search IS NOT NULL into its own branch with search_path including public/extensions
-- so Postgres uses the 4 GIN pg_trgm indexes on clients (business_name, phone_primary, phone_secondary, tax_id)
-- instead of scanning all 94k rows alphabetically.
CREATE OR REPLACE FUNCTION public.get_clients_with_stats(
  p_search text DEFAULT NULL::text,
  p_filter_type text DEFAULT 'all'::text,
  p_is_wholesale boolean DEFAULT false,
  p_limit integer DEFAULT 100
)
 RETURNS TABLE(
   id uuid,
   internal_code text,
   code text,
   business_name text,
   aliases text[],
   phone_primary text,
   phone_secondary text,
   tax_id text,
   billing_address text,
   credit_limit numeric,
   created_at timestamp with time zone,
   email text,
   is_wholesale boolean,
   total_charged numeric,
   total_paid numeric,
   balance numeric,
   orders_count integer
 )
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'extensions'
AS $function$
DECLARE
  v_search text := nullif(btrim(coalesce(p_search, '')), '');
  v_limit integer := greatest(1, least(coalesce(p_limit, 100), 500));
  v_pattern text := '%' || coalesce(v_search, '') || '%';
BEGIN
  -- Case 1a: Active search query -> MATERIALIZED trigram hits first so Postgres uses GIN pg_trgm
  -- instead of walking all 94k rows via idx_clients_business_name when ordering by business_name.
  IF v_search IS NOT NULL THEN
    RETURN QUERY
    WITH search_hits AS MATERIALIZED (
      SELECT c.*
      FROM public.clients c
      WHERE c.business_name IS NOT NULL
        AND c.business_name <> ''
        AND (NOT coalesce(p_is_wholesale, false) OR c.is_wholesale IS TRUE)
        AND (
          c.business_name ILIKE v_pattern
          OR c.phone_primary ILIKE v_pattern
          OR c.phone_secondary ILIKE v_pattern
          OR c.tax_id ILIKE v_pattern
        )
    ),
    matched_clients AS (
      SELECT s.*
      FROM search_hits s
      ORDER BY s.business_name ASC
      LIMIT v_limit
    ),
    ord_stats AS (
      SELECT o.client_id,
             coalesce(sum(o.total_amount), 0)::numeric AS total_charged,
             count(*)::integer AS orders_count
      FROM public.orders o
      WHERE o.client_id IN (SELECT mc.id FROM matched_clients mc)
        AND o.status <> 'Anulado'
        AND o.status <> 'Cancelado'
      GROUP BY o.client_id
    ),
    pay_stats AS (
      SELECT cp.client_id,
             coalesce(sum(cp.amount * coalesce(cp.exchange_rate, 1::numeric)), 0)::numeric AS total_paid
      FROM public.client_payments cp
      WHERE cp.client_id IN (SELECT mc.id FROM matched_clients mc)
        AND cp.status = 'Aprobado'
      GROUP BY cp.client_id
    )
    SELECT
      mc.id, mc.internal_code, mc.code, mc.business_name, mc.aliases,
      mc.phone_primary, mc.phone_secondary, mc.tax_id, mc.billing_address,
      mc.credit_limit, mc.created_at, mc.email, mc.is_wholesale,
      coalesce(os.total_charged, 0)::numeric AS total_charged,
      coalesce(ps.total_paid, 0)::numeric AS total_paid,
      CASE WHEN mc.is_wholesale IS TRUE
        THEN (coalesce(os.total_charged, 0) - coalesce(ps.total_paid, 0))::numeric
        ELSE 0::numeric
      END AS balance,
      coalesce(os.orders_count, 0)::integer AS orders_count
    FROM matched_clients mc
    LEFT JOIN ord_stats os ON os.client_id = mc.id
    LEFT JOIN pay_stats ps ON ps.client_id = mc.id
    ORDER BY mc.business_name ASC;
    RETURN;
  END IF;

  -- Case 1b: Default alphabetical order (no search)
  IF coalesce(p_filter_type, 'all') NOT IN ('top_sales', 'recurrent', 'pending_balance') THEN
    RETURN QUERY
    WITH matched_clients AS (
      SELECT c.*
      FROM public.clients c
      WHERE c.business_name IS NOT NULL
        AND c.business_name <> ''
        AND (NOT coalesce(p_is_wholesale, false) OR c.is_wholesale IS TRUE)
      ORDER BY c.business_name ASC
      LIMIT v_limit
    ),
    ord_stats AS (
      SELECT o.client_id,
             coalesce(sum(o.total_amount), 0)::numeric AS total_charged,
             count(*)::integer AS orders_count
      FROM public.orders o
      WHERE o.client_id IN (SELECT mc.id FROM matched_clients mc)
        AND o.status <> 'Anulado'
        AND o.status <> 'Cancelado'
      GROUP BY o.client_id
    ),
    pay_stats AS (
      SELECT cp.client_id,
             coalesce(sum(cp.amount * coalesce(cp.exchange_rate, 1::numeric)), 0)::numeric AS total_paid
      FROM public.client_payments cp
      WHERE cp.client_id IN (SELECT mc.id FROM matched_clients mc)
        AND cp.status = 'Aprobado'
      GROUP BY cp.client_id
    )
    SELECT
      mc.id, mc.internal_code, mc.code, mc.business_name, mc.aliases,
      mc.phone_primary, mc.phone_secondary, mc.tax_id, mc.billing_address,
      mc.credit_limit, mc.created_at, mc.email, mc.is_wholesale,
      coalesce(os.total_charged, 0)::numeric AS total_charged,
      coalesce(ps.total_paid, 0)::numeric AS total_paid,
      CASE WHEN mc.is_wholesale IS TRUE
        THEN (coalesce(os.total_charged, 0) - coalesce(ps.total_paid, 0))::numeric
        ELSE 0::numeric
      END AS balance,
      coalesce(os.orders_count, 0)::integer AS orders_count
    FROM matched_clients mc
    LEFT JOIN ord_stats os ON os.client_id = mc.id
    LEFT JOIN pay_stats ps ON ps.client_id = mc.id
    ORDER BY mc.business_name ASC;
    RETURN;
  END IF;

  -- Case 2: Pending balance -> only wholesale clients (~871 rows) can have balance > 0
  IF p_filter_type = 'pending_balance' THEN
    RETURN QUERY
    WITH wholesale_clients AS (
      SELECT c.*
      FROM public.clients c
      WHERE c.is_wholesale IS TRUE
        AND c.business_name IS NOT NULL
        AND c.business_name <> ''
    ),
    ord_stats AS (
      SELECT o.client_id,
             coalesce(sum(o.total_amount), 0)::numeric AS total_charged,
             count(*)::integer AS orders_count
      FROM public.orders o
      WHERE o.client_id IN (SELECT wc.id FROM wholesale_clients wc)
        AND o.status <> 'Anulado'
        AND o.status <> 'Cancelado'
      GROUP BY o.client_id
    ),
    pay_stats AS (
      SELECT cp.client_id,
             coalesce(sum(cp.amount * coalesce(cp.exchange_rate, 1::numeric)), 0)::numeric AS total_paid
      FROM public.client_payments cp
      WHERE cp.client_id IN (SELECT wc.id FROM wholesale_clients wc)
        AND cp.status = 'Aprobado'
      GROUP BY cp.client_id
    )
    SELECT
      wc.id, wc.internal_code, wc.code, wc.business_name, wc.aliases,
      wc.phone_primary, wc.phone_secondary, wc.tax_id, wc.billing_address,
      wc.credit_limit, wc.created_at, wc.email, wc.is_wholesale,
      coalesce(os.total_charged, 0)::numeric AS total_charged,
      coalesce(ps.total_paid, 0)::numeric AS total_paid,
      (coalesce(os.total_charged, 0) - coalesce(ps.total_paid, 0))::numeric AS balance,
      coalesce(os.orders_count, 0)::integer AS orders_count
    FROM wholesale_clients wc
    LEFT JOIN ord_stats os ON os.client_id = wc.id
    LEFT JOIN pay_stats ps ON ps.client_id = wc.id
    WHERE (coalesce(os.total_charged, 0) - coalesce(ps.total_paid, 0)) > 0
    ORDER BY (coalesce(os.total_charged, 0) - coalesce(ps.total_paid, 0)) DESC
    LIMIT v_limit;
    RETURN;
  END IF;

  -- Case 3: top_sales or recurrent -> aggregate orders by client_id, take top N, then join payments
  RETURN QUERY
  WITH ranked_orders AS (
    SELECT o.client_id,
           coalesce(sum(o.total_amount), 0)::numeric AS total_charged,
           count(*)::integer AS orders_count
    FROM public.orders o
    JOIN public.clients c ON c.id = o.client_id
    WHERE o.status <> 'Anulado'
      AND o.status <> 'Cancelado'
      AND c.business_name IS NOT NULL
      AND c.business_name <> ''
      AND (NOT coalesce(p_is_wholesale, false) OR c.is_wholesale IS TRUE)
    GROUP BY o.client_id
    ORDER BY
      CASE WHEN p_filter_type = 'top_sales' THEN coalesce(sum(o.total_amount), 0) ELSE count(*)::numeric END DESC
    LIMIT v_limit
  ),
  pay_stats AS (
    SELECT cp.client_id,
           coalesce(sum(cp.amount * coalesce(cp.exchange_rate, 1::numeric)), 0)::numeric AS total_paid
    FROM public.client_payments cp
    WHERE cp.client_id IN (SELECT ro.client_id FROM ranked_orders ro)
      AND cp.status = 'Aprobado'
    GROUP BY cp.client_id
  )
  SELECT
    c.id, c.internal_code, c.code, c.business_name, c.aliases,
    c.phone_primary, c.phone_secondary, c.tax_id, c.billing_address,
    c.credit_limit, c.created_at, c.email, c.is_wholesale,
    ro.total_charged,
    coalesce(ps.total_paid, 0)::numeric AS total_paid,
    CASE WHEN c.is_wholesale IS TRUE
      THEN (ro.total_charged - coalesce(ps.total_paid, 0))::numeric
      ELSE 0::numeric
    END AS balance,
    ro.orders_count
  FROM ranked_orders ro
  JOIN public.clients c ON c.id = ro.client_id
  LEFT JOIN pay_stats ps ON ps.client_id = ro.client_id
  ORDER BY
    CASE WHEN p_filter_type = 'top_sales' THEN ro.total_charged ELSE ro.orders_count::numeric END DESC;
END;
$function$;
