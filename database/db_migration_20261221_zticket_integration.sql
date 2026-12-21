begin;

-- 1. Route sales sources & pending queue: support ZTicket alongside Whaticket.
alter table public.route_sales_sources
  add column if not exists zticket_user_id text,
  add column if not exists zticket_scanned_through timestamptz;

update public.route_sales_sources
set zticket_user_id = '3'
where seller_id = '13430e05-b61a-4a3f-9fc3-152d377c4b0c'
  and zticket_user_id is null;

update public.route_sales_sources
set zticket_user_id = '4'
where seller_id = '54b2d319-8f6f-47ff-b794-b7731978410a'
  and zticket_user_id is null;

update public.route_sales_sources
set zticket_scanned_through = greatest(detect_from, now() - interval '12 hours')
where zticket_user_id is not null
  and zticket_scanned_through is null;

alter table public.route_sales_pending_chats
  add column if not exists provider text not null default 'whaticket';

alter table public.route_sales_pending_chats
  drop constraint if exists route_sales_pending_chats_provider_check;

alter table public.route_sales_pending_chats
  add constraint route_sales_pending_chats_provider_check
  check (provider in ('whaticket', 'zticket'));

-- Expand route_sales.source to accept 'zticket'.
alter table public.route_sales
  drop constraint if exists route_sales_source_check;

alter table public.route_sales
  add constraint route_sales_source_check
  check (source in ('whaticket', 'zticket', 'manual', 'erp'));

-- Replace 3-arg record_route_sales_scan with backward-compatible 4-arg version (p_provider default 'whaticket').
drop function if exists public.record_route_sales_scan(uuid, timestamptz, jsonb);

create or replace function public.record_route_sales_scan(
  p_seller_id uuid,
  p_through timestamptz,
  p_tickets jsonb,
  p_provider text default 'whaticket'
)
returns void language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  v_provider text := case when p_provider = 'zticket' then 'zticket' else 'whaticket' end;
begin
  insert into route_sales_pending_chats(ticket_id, seller_id, tagged, provider)
    select
      t.ticket_id,
      p_seller_id,
      coalesce(t.tagged, false),
      case when coalesce(t.provider, v_provider) = 'zticket' then 'zticket' else 'whaticket' end
    from jsonb_to_recordset(p_tickets) as t(ticket_id text, tagged boolean, provider text)
  on conflict(ticket_id) do update set
    seller_id = excluded.seller_id,
    tagged = excluded.tagged,
    provider = case
      when excluded.provider = 'zticket' then 'zticket'
      else route_sales_pending_chats.provider
    end;

  if v_provider = 'zticket' then
    update route_sales_sources
      set zticket_scanned_through = greatest(coalesce(zticket_scanned_through, detect_from), p_through)
      where seller_id = p_seller_id and enabled;
  else
    update route_sales_sources
      set scanned_through = greatest(scanned_through, p_through)
      where seller_id = p_seller_id and enabled;
  end if;
end;
$$;

revoke all on function public.record_route_sales_scan(uuid, timestamptz, jsonb, text) from public, anon, authenticated;
grant execute on function public.record_route_sales_scan(uuid, timestamptz, jsonb, text) to service_role;

-- Allow upsert_detected_route_sale to persist 'zticket' or 'whaticket' source and refresh link while unloaded.
create or replace function public.upsert_detected_route_sale(p_sale jsonb) returns uuid
language plpgsql security definer set search_path=public,pg_temp as $$
declare current_sale route_sales; parsed route_sales; result uuid; v_source text;
begin
 perform pg_advisory_xact_lock(741105);
 select * into current_sale from route_sales where source_key=p_sale->>'source_key';
 if found and current_sale.order_code is not null then return current_sale.id; end if;
 if current_sale.id is null and exists(select 1 from route_sales where ticket_id=p_sale->>'ticket_id' and status in ('pending','review')) then return null; end if;
 parsed:=jsonb_populate_record(null::route_sales,p_sale);
 v_source:=case when parsed.source = 'zticket' then 'zticket' else 'whaticket' end;
 insert into route_sales(source,source_key,ticket_id,seller_id,seller_name,summary,locality,date_label,available_from,availability_uncertain,evidence_ids,whaticket_link,status)
 values(v_source,parsed.source_key,parsed.ticket_id,parsed.seller_id,parsed.seller_name,parsed.summary,parsed.locality,parsed.date_label,parsed.available_from,parsed.availability_uncertain,parsed.evidence_ids,parsed.whaticket_link,parsed.status)
 on conflict(source_key) do update set
  source=excluded.source,
  whaticket_link=coalesce(nullif(excluded.whaticket_link,''), route_sales.whaticket_link),
  summary=excluded.summary,
  locality=excluded.locality,
  date_label=excluded.date_label,
  available_from=excluded.available_from,
  availability_uncertain=excluded.availability_uncertain,
  evidence_ids=excluded.evidence_ids,
  status=excluded.status,
  updated_at=now()
 where route_sales.order_code is null returning id into result;
 return result;
end $$;

revoke all on function public.upsert_detected_route_sale(jsonb) from public, anon, authenticated;
grant execute on function public.upsert_detected_route_sale(jsonb) to service_role;

-- 2. Cooper Posventa: support 'zticket' channel in log and RPC.
alter table public.cooper_posventa_log
  drop constraint if exists cooper_posventa_log_channel_check;

alter table public.cooper_posventa_log
  add constraint cooper_posventa_log_channel_check
  check (channel in ('whaticket', 'zticket', 'telegram'));

drop function if exists public.cooper_posventa(text, text, date, date, uuid, text, text);

create or replace function public.cooper_posventa(
  p_token text,
  p_action text,
  p_from date default null,
  p_to date default null,
  p_order uuid default null,
  p_state text default null,
  p_detail text default null,
  p_channel text default null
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
      case
        when nullif(trim(o.whaticket_link), '') is null then 'telegram'
        when trim(o.whaticket_link) ~* '^https://zticket[.]zono[.]com[.]ar/tickets/' then 'zticket'
        else 'whaticket'
      end,
      'sending'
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
    update cooper_posventa_log
      set state = p_state,
          detail = left(p_detail, 250),
          channel = case
            when p_channel in ('whaticket', 'zticket', 'telegram') then p_channel
            else channel
          end,
          updated_at = now()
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

revoke all on function public.cooper_posventa(text, text, date, date, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.cooper_posventa(text, text, date, date, uuid, text, text, text) to anon;

-- 3. Top customers report: accept both app.whaticket.com and zticket.zono.com.ar ticket links.
CREATE OR REPLACE FUNCTION public.top_customer_report(p_from date, p_to date, p_history boolean, p_channel text, p_seller uuid, p_category text, p_min_days integer, p_sort text, p_client uuid DEFAULT NULL::uuid, p_followup text DEFAULT NULL::text, p_responsible uuid DEFAULT NULL::uuid, p_sellers boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET work_mem TO '20MB'
 SET enable_nestloop TO 'off'
 SET jit TO 'off'
 SET statement_timeout TO '45s'
AS $function$
DECLARE
  as_of date := (now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date;
  ipc_month date;
  ipc_value numeric;
  result jsonb;
BEGIN
  IF NOT coalesce(public.is_admin(), false) THEN
    RAISE EXCEPTION 'Acceso restringido a administradores' USING ERRCODE = '42501';
  END IF;
  IF p_from IS NULL OR p_to IS NULL OR p_from > p_to OR p_from < DATE '2000-01-01'
     OR p_to > as_of OR p_min_days IS NULL OR p_min_days NOT BETWEEN 0 AND 730
     OR coalesce(p_sort, '') NOT IN ('amount','amount_real','orders','units')
     OR coalesce(p_channel, '') NOT IN ('all','retail','wholesale')
     OR (p_followup IS NOT NULL AND p_followup NOT IN ('sin_gestion','pendiente','contactado','sin_respuesta','cerrado')) THEN
    RAISE EXCEPTION 'Revisá el período y los filtros' USING ERRCODE = '22023';
  END IF;
  SELECT month, index_value INTO ipc_month, ipc_value FROM public.customer_price_index
  WHERE month < date_trunc('month', as_of)::date ORDER BY month DESC LIMIT 1;

  WITH purchases AS MATERIALIZED (
    SELECT DISTINCT ON (o.client_id, o.channel, o.seller_id, o.order_date, coalesce(nullif(trim(o.legacy_code), ''), o.id::text))
      o.id, o.client_id, o.seller_id, o.order_date, o.locality,
      coalesce(o.total_amount, 0) AS amount
    FROM public.orders o
    WHERE o.order_date BETWEEN p_from AND p_to AND o.status = 'Entregado'
      AND o.client_id IS NOT NULL AND o.employee_withdrawal IS NOT TRUE
      AND (coalesce(p_history, false) OR o.totals->'importacion_historica' IS NULL)
      AND (p_client IS NULL OR p_client = o.client_id)
      AND (p_seller IS NULL OR p_seller = o.seller_id)
      AND (p_channel = 'all'
        OR (p_channel = 'wholesale' AND o.channel = 'mayorista')
        OR (p_channel = 'retail' AND o.channel IN ('minorista','web_organica','mostrador_minorista','vendedor_externo')))
    ORDER BY o.client_id, o.channel, o.seller_id, o.order_date,
      coalesce(nullif(trim(o.legacy_code), ''), o.id::text),
      (o.totals->'importacion_historica' IS NOT NULL), o.id
  ), lines AS MATERIALIZED (
    SELECT i.order_id, i.product_id, coalesce(nullif(trim(pr.name), ''), nullif(trim(i.product_name), ''), 'Producto sin identificar') AS product,
      coalesce(nullif(trim(pr.category), ''), 'Sin categoría') AS category,
      coalesce(i.quantity, 0) AS units, coalesce(i.quantity * i.unit_price, 0) AS amount
    FROM purchases o JOIN public.order_items i ON i.order_id = o.id
    LEFT JOIN public.products pr ON pr.id = i.product_id AND (p_category IS NOT NULL OR p_client IS NOT NULL)
    WHERE coalesce(i.quantity, 0) > 0
      AND (p_category IS NOT NULL OR p_client IS NOT NULL OR p_sort = 'units')
      AND (p_category IS NULL OR p_category = coalesce(nullif(trim(pr.category), ''), 'Sin categoría'))
  ), item_totals AS (
    SELECT order_id, sum(units) AS units, sum(amount) AS amount
    FROM lines GROUP BY order_id
  ), scoped AS MATERIALIZED (
    SELECT o.*, coalesce(i.units, 0) AS units,
      CASE WHEN p_category IS NULL THEN o.amount ELSE i.amount END AS sales,
      (CASE WHEN p_category IS NULL THEN o.amount ELSE i.amount END) *
        CASE WHEN o.order_date >= ipc_month THEN 1 ELSE ipc_value / ipc.index_value END AS sales_real
    FROM purchases o LEFT JOIN item_totals i ON i.order_id = o.id
    LEFT JOIN public.customer_price_index ipc ON ipc.month = date_trunc('month', o.order_date)::date
    WHERE p_category IS NULL OR i.order_id IS NOT NULL
  ), activity AS MATERIALIZED (
    SELECT client_id, count(*) AS orders, count(DISTINCT order_date) AS days,
      sum(sales) AS sales, sum(units) AS units,
      CASE WHEN bool_and(sales_real IS NOT NULL) THEN sum(sales_real) END AS sales_real,
      (array_agg(seller_id ORDER BY order_date DESC, id))[1] AS seller_id,
      (array_agg(locality ORDER BY order_date DESC, id))[1] AS locality
    FROM scoped GROUP BY client_id
  ), global_purchases AS MATERIALIZED (
    SELECT o.client_id, max(o.order_date) AS last_purchase
    FROM public.orders o
    WHERE o.status = 'Entregado' AND o.employee_withdrawal IS NOT TRUE
      AND o.client_id IS NOT NULL AND o.order_date BETWEEN DATE '2000-01-01' AND as_of
      AND (coalesce(p_history, false) OR o.totals->'importacion_historica' IS NULL)
    GROUP BY o.client_id
  ), recent_phones AS MATERIALIZED (
    SELECT g.client_id, g.last_purchase,
      unnest(ARRAY[public.top_customer_phone(c.phone_primary), public.top_customer_phone(c.phone_secondary)]) AS phone,
      regexp_split_to_array(translate(lower(coalesce(c.business_name, '')), 'áéíóúü', 'aeiouu'), '[^[:alnum:]]+') AS name_parts
    FROM global_purchases g JOIN public.clients c ON c.id = g.client_id
    WHERE p_min_days > 0 AND g.last_purchase > as_of - p_min_days
  ), older_phones AS MATERIALIZED (
    SELECT a.client_id,
      unnest(ARRAY[public.top_customer_phone(c.phone_primary), public.top_customer_phone(c.phone_secondary)]) AS phone,
      regexp_split_to_array(translate(lower(coalesce(c.business_name, '')), 'áéíóúü', 'aeiouu'), '[^[:alnum:]]+') AS name_parts
    FROM activity a JOIN public.clients c ON c.id = a.client_id JOIN global_purchases g ON g.client_id = a.client_id
    WHERE p_min_days > 0 AND g.last_purchase <= as_of - p_min_days
  ), connected AS (
    SELECT a.client_id, max(r.last_purchase) AS last_purchase
    FROM older_phones a JOIN recent_phones r USING (phone)
    WHERE (SELECT count(DISTINCT w) FROM unnest(r.name_parts) AS w
           WHERE char_length(w) >= 3 AND w = ANY(a.name_parts)) >= 2
    GROUP BY a.client_id
  ), qualified AS MATERIALIZED (
    SELECT a.*, c.business_name AS name, s.full_name AS seller,
      greatest(g.last_purchase, connected.last_purchase) AS last_purchase,
      as_of - greatest(g.last_purchase, connected.last_purchase) AS inactive_days,
      f.status AS followup, f.seller_id AS followup_seller_id
    FROM activity a JOIN public.clients c ON c.id = a.client_id
    JOIN global_purchases g ON g.client_id = a.client_id
    LEFT JOIN connected ON connected.client_id = a.client_id
    LEFT JOIN public.sellers s ON s.id = a.seller_id
    LEFT JOIN public.customer_recontact f ON f.client_id = a.client_id
    WHERE (p_min_days = 0 OR as_of - greatest(g.last_purchase, connected.last_purchase) >= p_min_days)
      AND (p_followup IS NULL OR coalesce(f.status, 'sin_gestion') = p_followup)
      AND (p_responsible IS NULL OR f.seller_id = p_responsible)
  ), ranking AS (
    SELECT q.*, row_number() OVER (
      ORDER BY CASE p_sort WHEN 'orders' THEN q.orders WHEN 'units' THEN q.units WHEN 'amount_real' THEN q.sales_real ELSE q.sales END DESC NULLS LAST,
        q.sales DESC, q.last_purchase DESC, q.client_id
    ) AS rank
    FROM qualified q WHERE NOT p_sellers
    ORDER BY rank LIMIT 100
  ), ranking_units AS (
    SELECT o.client_id, sum(i.units) AS units
    FROM scoped o JOIN ranking r ON r.client_id = o.client_id
    CROSS JOIN LATERAL (
      SELECT sum(i.quantity) AS units
      FROM public.order_items i WHERE i.order_id = o.id AND i.quantity > 0
    ) i
    WHERE p_category IS NULL AND p_client IS NULL AND p_sort <> 'units'
    GROUP BY o.client_id
  ), seller_clients AS (
    SELECT o.seller_id, o.client_id, count(*) AS orders, sum(o.sales) AS sales,
      CASE WHEN bool_and(o.sales_real IS NOT NULL) THEN sum(o.sales_real) END AS sales_real
    FROM scoped o JOIN qualified q ON q.client_id = o.client_id
    WHERE p_sellers AND o.seller_id IS NOT NULL
    GROUP BY o.seller_id, o.client_id
  ), seller_totals AS (
    SELECT st.seller_id, s.full_name AS seller, count(*) AS clients, sum(st.orders) AS orders,
      sum(st.sales) AS sales, CASE WHEN bool_and(st.sales_real IS NOT NULL) THEN sum(st.sales_real) END AS sales_real,
      count(*) FILTER (WHERE st.orders >= 2) AS repeat_clients
    FROM seller_clients st JOIN public.sellers s ON s.id = st.seller_id
    GROUP BY st.seller_id, s.full_name
  ), profile_products AS (
    SELECT l.product, l.category, sum(l.units) AS units, sum(l.amount) AS sales, count(DISTINCT l.order_id) AS orders
    FROM lines l
    WHERE p_client IS NOT NULL
    GROUP BY l.product_id, l.product, l.category ORDER BY sum(l.amount) DESC, l.product LIMIT 100
  ), profile AS (
    SELECT c.id, c.business_name AS name, c.phone_primary, c.phone_secondary, c.email,
      (SELECT trim(o.whaticket_link) FROM public.orders o
       WHERE o.client_id = c.id AND trim(o.whaticket_link) ~* '^https://(app[.]whaticket[.]com|zticket[.]zono[.]com[.]ar)/tickets/[^[:space:]]+$'
       ORDER BY o.order_date DESC NULLS LAST, o.created_at DESC NULLS LAST, o.id DESC
       LIMIT 1) AS whaticket_link,
      f.status, f.note, f.seller_id AS followup_seller_id, f.updated_at,
      coalesce((SELECT jsonb_agg(p ORDER BY sales DESC, product) FROM profile_products p), '[]'::jsonb) AS products
    FROM public.clients c LEFT JOIN public.customer_recontact f ON f.client_id = c.id
    WHERE c.id = p_client
  )
  SELECT jsonb_build_object(
    'ipc_month', ipc_month,
    'ranking', coalesce((SELECT jsonb_agg(to_jsonb(r) || jsonb_build_object('units', coalesce(u.units, r.units)) ORDER BY rank)
       FROM ranking r LEFT JOIN ranking_units u ON u.client_id = r.client_id), '[]'::jsonb),
    'total', (SELECT count(*) FROM qualified),
    'sellers', coalesce((SELECT jsonb_agg(s ORDER BY
      (CASE WHEN p_sort = 'amount_real' THEN sales_real ELSE sales END) DESC NULLS LAST, seller) FROM seller_totals s), '[]'::jsonb),
    'seller_options', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'name', s.full_name) ORDER BY s.full_name) FROM public.sellers s), '[]'::jsonb),
    'categories', (SELECT jsonb_agg(category ORDER BY category) FROM (
      SELECT DISTINCT nullif(trim(pr.category), '') AS category FROM public.products pr WHERE nullif(trim(pr.category), '') IS NOT NULL
      UNION SELECT 'Sin categoría'
    ) categories),
    'profile', (SELECT to_jsonb(profile) FROM profile)
  ) INTO result;
  RETURN result;
END;
$function$;

revoke all on function public.top_customer_report(date,date,boolean,text,uuid,text,integer,text,uuid,text,uuid,boolean) from public, anon, authenticated;
grant execute on function public.top_customer_report(date,date,boolean,text,uuid,text,integer,text,uuid,text,uuid,boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
