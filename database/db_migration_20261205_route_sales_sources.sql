begin;

create table if not exists public.route_sales_sources (
  seller_id uuid primary key references public.sellers(id),
  seller_name text not null,
  whaticket_user_id text not null unique,
  enabled boolean not null default true,
  detect_from timestamptz not null,
  scanned_through timestamptz not null
);

create table if not exists public.route_sales_pending_chats (
  ticket_id text primary key,
  seller_id uuid not null references public.route_sales_sources(seller_id),
  tagged boolean not null default false,
  first_seen_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  attempts integer not null default 0
);
create index if not exists route_sales_pending_chats_available
  on public.route_sales_pending_chats(available_at, first_seen_at, ticket_id);

alter table public.route_sales_sources enable row level security;
alter table public.route_sales_pending_chats enable row level security;
revoke all on public.route_sales_sources, public.route_sales_pending_chats from public, anon, authenticated;
grant select, insert, update, delete on public.route_sales_sources, public.route_sales_pending_chats to service_role;

-- Advance the watermark only after the discovered chats are durably queued.
create or replace function public.record_route_sales_scan(p_seller_id uuid,p_through timestamptz,p_tickets jsonb)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
begin
  insert into route_sales_pending_chats(ticket_id,seller_id,tagged)
    select t.ticket_id,p_seller_id,t.tagged
    from jsonb_to_recordset(p_tickets) as t(ticket_id text,tagged boolean)
  on conflict(ticket_id) do update set seller_id=excluded.seller_id,tagged=excluded.tagged;
  update route_sales_sources set scanned_through=greatest(scanned_through,p_through)
    where seller_id=p_seller_id and enabled;
end;
$$;
revoke all on function public.record_route_sales_scan(uuid,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.record_route_sales_scan(uuid,timestamptz,jsonb) to service_role;

notify pgrst,'reload schema';
commit;
