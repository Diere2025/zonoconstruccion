-- INC-005495: Permitir que Administración (ej. Laura Guerra) lea proveedores
-- para visualizar las Órdenes de Compra (solo lectura) con el nombre del proveedor y el filtro.

DROP POLICY IF EXISTS "Administration can read suppliers" ON public.suppliers;
CREATE POLICY "Administration can read suppliers"
  ON public.suppliers
  FOR SELECT
  TO authenticated
  USING (public.can_register_supplier_payment());
