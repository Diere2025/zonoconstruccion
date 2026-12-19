begin;

-- Habilitar conceptos de categoría Eventuales para operaciones de Pago al personal (payroll_payment).
insert into public.financial_concept_operation_types(financial_concept_id, operation_type)
select id, 'payroll_payment'
from public.financial_concepts
where category = 'Eventuales'
on conflict do nothing;

-- Quitar el mapeo erróneo operating_expense para Eventuales si ninguna operación histórica operating_expense lo referencia.
delete from public.financial_concept_operation_types fcot
using public.financial_concepts fc
where fcot.financial_concept_id = fc.id
  and fc.category = 'Eventuales'
  and fcot.operation_type = 'operating_expense'
  and not exists (
    select 1
    from public.cash_transactions ct
    join public.financial_operations fo on fo.id = ct.operation_id
    where ct.financial_concept_id = fc.id
      and fo.operation_type = 'operating_expense'
  );

-- Mantener alineado el alta de presets del catálogo para Eventuales e Insumo de Producto.
do $$
declare
  target_fn regprocedure;
  definition text;
begin
  target_fn := coalesce(
    to_regprocedure('public.manage_financial_classification_before_v198(uuid,uuid,uuid,integer,jsonb)'),
    to_regprocedure('public.manage_financial_classification(uuid,uuid,uuid,integer,jsonb)')
  );
  if target_fn is not null then
    definition := pg_get_functiondef(target_fn);
    definition := replace(
      definition,
      $old$when cat.name='Sueldos' then 'payroll_payment'$old$,
      $new$when cat.name in ('Sueldos','Eventuales') then 'payroll_payment'$new$
    );
    definition := replace(
      definition,
      $old$when cat.name in ('Proveedores','Proveedores (Deuda)') then 'supplier_payment'$old$,
      $new$when cat.name in ('Proveedores','Proveedores (Deuda)','Insumo de Producto') then 'supplier_payment'$new$
    );
    execute definition;
  end if;
end $$;

-- Alinear la inferencia de operaciones históricas sin operation_id en financial_operation_snapshot.
do $$
declare
  snapshot_fn regprocedure := to_regprocedure('public.financial_operation_snapshot(uuid)');
  definition text;
begin
  if snapshot_fn is not null then
    definition := pg_get_functiondef(snapshot_fn);
    definition := replace(
      definition,
      $old$when t.employee_id is not null or t.category='Sueldos' then 'payroll_payment'$old$,
      $new$when t.employee_id is not null or t.category in ('Sueldos','Eventuales') then 'payroll_payment'$new$
    );
    execute definition;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
