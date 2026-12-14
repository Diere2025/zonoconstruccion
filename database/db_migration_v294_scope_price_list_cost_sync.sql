-- Migration V294: Acotar sincronización de costos por lista de precios al proveedor/moneda afectados
-- Evita que activar o editar la lista de un proveedor pise products.cost_price de otros proveedores
-- y que cambiar el tipo de cambio USD sobreescriba listas en ARS.

BEGIN;

DROP FUNCTION IF EXISTS public.sync_product_costs_from_active_price_lists(UUID);

CREATE OR REPLACE FUNCTION public.sync_product_costs_from_active_price_lists(
  p_product_id UUID DEFAULT NULL,
  p_supplier_id UUID DEFAULT NULL,
  p_currency TEXT DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
  v_usd_rate NUMERIC;
  v_rec RECORD;
BEGIN
  SELECT COALESCE(value::NUMERIC, 1.0) INTO v_usd_rate
  FROM public.site_settings
  WHERE id = 'usd_exchange_rate';

  IF v_usd_rate IS NULL OR v_usd_rate <= 0 THEN
    v_usd_rate := 1.0;
  END IF;

  FOR v_rec IN
    SELECT
      p.id,
      p.sku,
      pli.final_cost,
      pl.currency,
      COALESCE(s.base_discount_percentage, 0) AS supplier_discount
    FROM public.products p
    JOIN public.product_supplier_relations psr
      ON psr.product_id = p.id
     AND psr.is_primary = true
    JOIN public.price_lists pl
      ON pl.supplier_id = psr.supplier_id
     AND pl.is_active = true
    JOIN public.price_list_items pli
      ON pli.price_list_id = pl.id
     AND pli.sku = p.sku
    JOIN public.suppliers s
      ON s.id = psr.supplier_id
    WHERE p.production_type = 'comprado'
      AND (p_product_id IS NULL OR p.id = p_product_id)
      AND (p_supplier_id IS NULL OR psr.supplier_id = p_supplier_id)
      AND (p_currency IS NULL OR UPPER(COALESCE(pl.currency, 'ARS')) = UPPER(p_currency))
  LOOP
    DECLARE
      v_new_cost NUMERIC;
    BEGIN
      v_new_cost := v_rec.final_cost * (1 - v_rec.supplier_discount / 100.0);

      IF UPPER(COALESCE(v_rec.currency, 'ARS')) = 'USD' THEN
        v_new_cost := v_new_cost * v_usd_rate;
      END IF;

      v_new_cost := ROUND(v_new_cost, 2);

      UPDATE public.products
      SET cost_price = v_new_cost
      WHERE id = v_rec.id
        AND cost_price IS DISTINCT FROM v_new_cost;
    END;
  END LOOP;
END;
$$ LANGUAGE plpgsql;

-- A) Cambios en tipo de cambio USD: solo recalcular listas activas en USD (no tocar listas en ARS)
CREATE OR REPLACE FUNCTION public.trg_site_settings_usd_rate_change()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.id = 'usd_exchange_rate' AND (OLD.value IS DISTINCT FROM NEW.value) THEN
    PERFORM public.sync_product_costs_from_active_price_lists(NULL, NULL, 'USD');
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- B) Activación o cambio de moneda de una lista: solo recalcular el proveedor de esa lista
CREATE OR REPLACE FUNCTION public.trg_price_lists_active_change()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.is_active = true AND (
    TG_OP = 'INSERT'
    OR OLD.is_active IS DISTINCT FROM true
    OR NEW.currency IS DISTINCT FROM OLD.currency
  ) THEN
    PERFORM public.sync_product_costs_from_active_price_lists(NULL, NEW.supplier_id, NULL);
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- C) Cambios en ítems de una lista: solo recalcular si esa lista está activa y para su proveedor
CREATE OR REPLACE FUNCTION public.trg_price_list_items_change()
RETURNS TRIGGER AS $$
DECLARE
  v_prod_id UUID;
  v_sku TEXT;
  v_price_list_id UUID;
  v_supplier_id UUID;
  v_is_active BOOLEAN;
BEGIN
  v_sku := COALESCE(NEW.sku, OLD.sku);
  v_price_list_id := COALESCE(NEW.price_list_id, OLD.price_list_id);

  SELECT pl.supplier_id, pl.is_active
  INTO v_supplier_id, v_is_active
  FROM public.price_lists pl
  WHERE pl.id = v_price_list_id;

  IF COALESCE(v_is_active, false) THEN
    FOR v_prod_id IN
      SELECT id FROM public.products WHERE sku = v_sku
    LOOP
      PERFORM public.sync_product_costs_from_active_price_lists(v_prod_id, v_supplier_id, NULL);
    END LOOP;
  END IF;

  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

-- D) Cambios en relación producto-proveedor: solo recalcular si afecta al proveedor primario
CREATE OR REPLACE FUNCTION public.trg_product_supplier_relations_change()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF COALESCE(OLD.is_primary, false) THEN
      PERFORM public.sync_product_costs_from_active_price_lists(OLD.product_id, NULL, NULL);
    END IF;
  ELSIF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.is_primary, false) THEN
      PERFORM public.sync_product_costs_from_active_price_lists(NEW.product_id, NEW.supplier_id, NULL);
    END IF;
  ELSIF COALESCE(NEW.is_primary, false) AND (
    OLD.is_primary IS DISTINCT FROM NEW.is_primary
    OR OLD.supplier_id IS DISTINCT FROM NEW.supplier_id
    OR OLD.product_id IS DISTINCT FROM NEW.product_id
  ) THEN
    PERFORM public.sync_product_costs_from_active_price_lists(NEW.product_id, NEW.supplier_id, NULL);
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

-- Corregir el recargo erróneo (11%) en la lista histórica COSTOS-SINC-2026-06-03 de Garden Life para TE1700
-- y devolver products.cost_price de TE1700 a $107.000
UPDATE public.price_list_items pli
SET taxes = 0
FROM public.price_lists pl
WHERE pli.price_list_id = pl.id
  AND pl.list_number = 'COSTOS-SINC-2026-06-03'
  AND pli.sku = 'GardenLife - Escalera Multifunción Alum 16 escalones (TE1700)'
  AND pli.list_cost = 107000
  AND pli.taxes = 11;

UPDATE public.products
SET cost_price = 107000
WHERE id = 'e3a40c0c-200a-48d4-942c-c593956dfe25'
  AND cost_price = 118770;

COMMIT;
