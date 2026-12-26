begin;

alter table public.eerr_monthly_provisions
  add column if not exists holidays jsonb not null default '[]'::jsonb;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'eerr_monthly_provisions_holidays_is_array'
      and conrelid = 'public.eerr_monthly_provisions'::regclass
  ) then
    alter table public.eerr_monthly_provisions
      add constraint eerr_monthly_provisions_holidays_is_array
      check (jsonb_typeof(holidays) = 'array');
  end if;
end $$;

drop function if exists public.save_eerr_provisions(uuid, date, integer, jsonb);

create or replace function public.save_eerr_provisions(
  p_actor uuid,
  p_month date,
  p_version integer,
  p_provisions jsonb,
  p_holidays jsonb default '[]'::jsonb
) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare
  previous eerr_monthly_provisions;
  saved eerr_monthly_provisions;
  entry record;
  amount numeric;
  h_text text;
  h_date date;
  normalized_holidays jsonb;
  mon_sat_count integer;
  holiday_count integer;
begin
  if not can_manage_financial_operations(p_actor) then
    raise exception 'Sin permiso' using errcode='42501';
  end if;
  if p_month is null or extract(day from p_month)<>1 or p_month<'2020-01-01' or p_month>date_trunc('month',now() at time zone 'America/Argentina/Buenos_Aires')::date then
    raise exception 'Mes inválido';
  end if;
  if p_version is null or p_version<0 or jsonb_typeof(p_provisions) is distinct from 'object' then
    raise exception 'Precarga inválida';
  end if;
  if p_holidays is null or jsonb_typeof(p_holidays) is distinct from 'array' then
    raise exception 'Lista de feriados inválida';
  end if;

  for entry in select * from jsonb_each(p_provisions) loop
    if entry.key<>all(array['Insumo de Producto','Insumo GLP','Publicidad','Publicidad (Fee)','IVA + IIBB','Costo Financiera','Alquileres','Sueldos','Honorarios','Servicio de Flete','Costos MercadoPago','Gastos Operativos','Vehículos','Eventuales','Gasto Peajes','Otros Ingresos y Egresos','Pérdida Extraordinaria','IIGG','Impuestos']) then
      raise exception 'Rubro inválido';
    end if;
    if jsonb_typeof(entry.value->'amount') is distinct from 'number'
      or coalesce(entry.value->>'status','') not in ('estimated','confirmed')
      or jsonb_typeof(entry.value->'note') is distinct from 'string'
      or coalesce(length(trim(entry.value->>'note')),0) not between 1 and 500 then
      raise exception 'Importe, estado o fundamento inválido';
    end if;
    amount:=(entry.value->>'amount')::numeric;
    if amount<0 or amount>1000000000000 or amount<>round(amount,2) then
      raise exception 'Importe inválido';
    end if;
  end loop;

  for h_text in select jsonb_array_elements_text(p_holidays) loop
    if h_text !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'Feriado inválido: %', h_text;
    end if;
    h_date := h_text::date;
    if to_char(h_date, 'YYYY-MM-DD') <> h_text then
      raise exception 'Feriado inexistente: %', h_text;
    end if;
    if h_date < p_month or h_date >= (p_month + interval '1 month')::date then
      raise exception 'El feriado debe pertenecer al mes seleccionado';
    end if;
    if extract(dow from h_date) = 0 then
      raise exception 'Los domingos ya valen 0 y no deben cargarse como feriado';
    end if;
  end loop;

  select coalesce(jsonb_agg(val order by val), '[]'::jsonb), count(*)
    into normalized_holidays, holiday_count
  from (
    select distinct jsonb_array_elements_text(p_holidays) as val
  ) distinct_holidays;

  select count(*)
    into mon_sat_count
  from generate_series(p_month, (p_month + interval '1 month - 1 day')::date, interval '1 day') as d
  where extract(dow from d) <> 0;

  if holiday_count >= mon_sat_count then
    raise exception 'Debe quedar al menos un día hábil en el mes';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('eerr:'||p_month::text,0));
  select * into previous from eerr_monthly_provisions where month=p_month for update;
  if coalesce(previous.version,0)<>p_version then
    raise exception 'La precarga cambió. Recargá antes de guardar.' using errcode='40001';
  end if;

  insert into eerr_monthly_provisions(month,provisions,holidays,version,updated_by)
    values(p_month,p_provisions,normalized_holidays,1,p_actor)
  on conflict(month) do update
    set provisions=excluded.provisions,
        holidays=excluded.holidays,
        version=eerr_monthly_provisions.version+1,
        updated_at=now(),
        updated_by=p_actor
  returning * into saved;

  insert into eerr_provision_events(month,before_value,after_value,actor_id)
    values(p_month,case when previous.month is not null then to_jsonb(previous) end,to_jsonb(saved),p_actor);

  return to_jsonb(saved);
end $$;

revoke all on function public.save_eerr_provisions(uuid,date,integer,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.save_eerr_provisions(uuid,date,integer,jsonb,jsonb) to service_role;

notify pgrst,'reload schema';
commit;
