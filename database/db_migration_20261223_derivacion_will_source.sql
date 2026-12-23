BEGIN;

INSERT INTO public.advertising_sources (name, is_active, channel, sort_order)
VALUES ('Derivación Will', true, 'ambos', 5)
ON CONFLICT (name) DO UPDATE
SET is_active = true,
    channel = 'ambos',
    sort_order = 5;

COMMIT;
