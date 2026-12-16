begin;

alter table public.mp_daily_aliases
  drop constraint if exists mp_daily_aliases_aliases_check;

alter table public.mp_daily_aliases
  add constraint mp_daily_aliases_aliases_check check (
    cardinality(aliases) between 1 and 2
    and array_ndims(aliases) = 1
    and array_lower(aliases, 1) = 1
    and array_position(aliases, null) is null
    and (cardinality(aliases) = 1 or aliases[1] <> aliases[2])
    and aliases <@ array['diegozono.mp', 'pagoszono.26', 'cobroszono']
  );

notify pgrst, 'reload schema';

commit;
