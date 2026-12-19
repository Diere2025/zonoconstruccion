begin;

alter table public.logistics_freight_novelties
  add column if not exists settled_at timestamptz,
  add column if not exists settled_by uuid,
  add column if not exists resolution_note text,
  add column if not exists resolution_date date;

do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.logistics_freight_novelties'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ~* 'status'
  loop
    execute format('alter table public.logistics_freight_novelties drop constraint %I', c_name);
  end loop;
end $$;

alter table public.logistics_freight_novelties
  add constraint logistics_freight_novelties_status_check
  check (status in ('approved', 'settled', 'cancelled'));

alter table public.logistics_freight_novelties
  drop constraint if exists logistics_freight_novelties_resolution_note_check;

alter table public.logistics_freight_novelties
  add constraint logistics_freight_novelties_resolution_note_check
  check (resolution_note is null or length(trim(resolution_note)) <= 500);

create or replace function public.treasury_shortage_covered(p_settlement uuid, p_difference numeric) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists(
    select 1
    from treasury_settlement_shortage_links l
    join treasury_settlements s on s.id = l.settlement_id
    join logistics_freight_novelties n on n.id = l.novelty_id
    where l.settlement_id = p_settlement
      and n.status in ('approved', 'settled')
      and n.kind = 'shortage'
      and n.amount >= abs(p_difference)
      and n.source_dispatch_id = treasury_shortage_dispatch(p_settlement)
      and case
        when logistics_company_for_carrier(s.carrier_id) is null then n.carrier_id = s.carrier_id
        else n.company_key = logistics_company_for_carrier(s.carrier_id)
      end
  );
$$;

create or replace function public.resolve_logistics_freight_novelty(
  p_actor uuid,
  p_id uuid,
  p_status text,
  p_note text default null,
  p_date date default null
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  n logistics_freight_novelties;
  saved logistics_freight_novelties;
  clean_note text := nullif(trim(coalesce(p_note, '')), '');
  eff_date date := coalesce(p_date, (now() at time zone 'America/Argentina/Buenos_Aires')::date);
begin
  if not coalesce(can_manage_financial_operations(p_actor), false) then
    raise exception 'Sin permiso de Tesorería' using errcode = '42501';
  end if;
  if p_status not in ('settled', 'cancelled') then
    raise exception 'Estado de resolución inválido.';
  end if;
  if clean_note is not null and length(clean_note) > 500 then
    raise exception 'El motivo no puede superar los 500 caracteres.';
  end if;

  perform pg_advisory_xact_lock(hashtext('sync_logistics_dispatch_links'));

  select * into n from logistics_freight_novelties where id = p_id for update;
  if not found then
    raise exception 'No se encontró la novedad.';
  end if;

  if n.status <> 'approved' then
    if n.status = p_status then
      return to_jsonb(n);
    end if;
    raise exception 'La novedad ya fue resuelta con otro estado.';
  end if;

  if exists(select 1 from logistics_freight_novelty_applications where novelty_id = p_id) then
    raise exception 'No se puede anular ni saldar una novedad que ya fue aplicada a una liquidación.';
  end if;

  update logistics_freight_novelties
     set status = p_status,
         settled_at = now(),
         settled_by = p_actor,
         resolution_note = clean_note,
         resolution_date = eff_date
   where id = p_id
   returning * into saved;

  insert into logistics_freight_accounting_events(actor_id, kind, previous_data, new_data)
  values(
    p_actor,
    case when p_status = 'settled' then 'novelty_settled' else 'novelty_cancelled' end,
    to_jsonb(n),
    to_jsonb(saved)
  );

  return to_jsonb(saved);
end $$;

revoke all on function public.treasury_shortage_covered(uuid, numeric), public.resolve_logistics_freight_novelty(uuid, uuid, text, text, date) from public, anon, authenticated;
grant execute on function public.resolve_logistics_freight_novelty(uuid, uuid, text, text, date) to service_role;

notify pgrst, 'reload schema';

commit;
