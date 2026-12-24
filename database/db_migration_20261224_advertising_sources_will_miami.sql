BEGIN;

-- Renombrar "Meta - Termotanques Cooper" -> "Meta - Termotanques Will" conservando el mismo ID e historial.
UPDATE public.advertising_sources
SET name = 'Meta - Termotanques Will'
WHERE name = 'Meta - Termotanques Cooper'
  AND NOT EXISTS (
    SELECT 1 FROM public.advertising_sources WHERE name = 'Meta - Termotanques Will'
  );

-- Unificar "Meta - Sillones Miami" -> "Meta - Sillones Miami / Skarpo" y deshabilitar la opción separada de Skarpo.
UPDATE public.advertising_sources
SET name = 'Meta - Sillones Miami / Skarpo'
WHERE name = 'Meta - Sillones Miami'
  AND NOT EXISTS (
    SELECT 1 FROM public.advertising_sources WHERE name = 'Meta - Sillones Miami / Skarpo'
  );

UPDATE public.advertising_sources
SET is_active = false
WHERE name = 'Meta - Sillones Skarpo';

COMMIT;
