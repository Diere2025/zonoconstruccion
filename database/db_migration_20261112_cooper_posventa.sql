create table if not exists public.cooper_posventa_auth (
  singleton boolean primary key check (singleton),
  token_hash text not null
);

create table if not exists public.cooper_posventa_log (
  order_id uuid primary key,
  order_code text not null,
  delivery_day date not null,
  channel text not null check (channel in ('whaticket', 'telegram')),
  state text not null check (state in ('sending', 'sent', 'review', 'already_sent')),
  detail text,
  updated_at timestamptz not null default now()
);

alter table public.cooper_posventa_auth enable row level security;
alter table public.cooper_posventa_log enable row level security;
revoke all on public.cooper_posventa_auth, public.cooper_posventa_log from public, anon, authenticated;

create or replace function public.cooper_posventa(
  p_token text, p_action text, p_from date default null, p_to date default null,
  p_order uuid default null, p_state text default null, p_detail text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  result jsonb;
begin
  if not exists (
    select 1 from cooper_posventa_auth where singleton
    and token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')
  ) then
    raise exception 'Credencial inválida' using errcode = '42501';
  end if;

  if p_action = 'list' then
    if p_from is null or p_to is null or p_to - p_from not between 0 and 7 then
      raise exception 'Rango inválido';
    end if;
    select coalesce(jsonb_agg(to_jsonb(candidate) order by candidate.code), '[]') into result
    from (
      select o.id, coalesce(nullif(trim(o.legacy_code), ''), o.id::text) as code,
        o.customer_name as customer, s.full_name as seller, c.phone_primary as phone,
        o.whaticket_link as link, m.name as medium, min(d.real_delivery_date) as day,
        l.state
      from deliveries d
      join orders o on o.id = d.order_id
      left join sellers s on s.id = o.seller_id
      left join clients c on c.id = o.client_id
      left join order_mediums m on m.id = o.order_medium_id
      left join cooper_posventa_log l on l.order_id = o.id
      where d.status = 'entregado' and d.real_delivery_date between p_from and p_to
        and lower(o.status::text) = 'entregado'
        and exists (
          select 1 from order_items i where i.order_id = o.id and i.quantity > 0
            and i.product_name ~* '^[[:space:]]*cooper[[:space:]]*[-–]?[[:space:]]*termotanque([[:space:]]|$)'
            and i.product_name !~* 'repuesto|accesorio'
        )
      group by o.id, s.full_name, c.phone_primary, m.name, l.state
    ) candidate;
    return result;
  elsif p_action = 'claim' then
    insert into cooper_posventa_log (order_id, order_code, delivery_day, channel, state)
    select o.id, coalesce(nullif(trim(o.legacy_code), ''), o.id::text), p_from,
      case when nullif(trim(o.whaticket_link), '') is null then 'telegram' else 'whaticket' end, 'sending'
    from orders o where o.id = p_order and lower(o.status::text) = 'entregado'
      and exists (select 1 from deliveries d where d.order_id = o.id and d.status = 'entregado' and d.real_delivery_date = p_from)
      and exists (
        select 1 from order_items i where i.order_id = o.id and i.quantity > 0
          and i.product_name ~* '^[[:space:]]*cooper[[:space:]]*[-–]?[[:space:]]*termotanque([[:space:]]|$)'
          and i.product_name !~* 'repuesto|accesorio'
      )
    on conflict (order_id) do nothing;
    return to_jsonb(found);
  elsif p_action = 'finish' then
    update cooper_posventa_log set state = p_state, detail = left(p_detail, 250), updated_at = now()
    where order_id = p_order and state = 'sending' and p_state in ('sent', 'review', 'already_sent');
    return to_jsonb(found);
  elsif p_action = 'status' then
    select coalesce(jsonb_agg(to_jsonb(recent) order by updated_at desc), '[]') into result
    from (select order_code, delivery_day, channel, state, detail, updated_at
          from cooper_posventa_log order by updated_at desc limit 100) recent;
    return result;
  end if;
  raise exception 'Acción inválida';
end $$;

revoke all on function public.cooper_posventa(text,text,date,date,uuid,text,text) from public, anon, authenticated;
grant execute on function public.cooper_posventa(text,text,date,date,uuid,text,text) to anon;
