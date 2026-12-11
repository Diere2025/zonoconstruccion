begin;

create or replace function public.support_telegram_pending_incidents()
returns table(
 id uuid,
 number bigint,
 title text,
 priority text,
 status text,
 created_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
 select t.id, t.number, t.title, t.priority, t.status, t.created_at
 from public.support_tickets t
 where t.workflow = 'incident'
   and t.status in ('new', 'in_progress', 'waiting_requester', 'waiting_validation')
   and public.support_notification_subscribed(
    '381df0d1-183f-4ccb-aaf2-8147c76159a9',
    t.created_by,
    t.assignee_id,
    t.sector_id
   )
 order by t.number desc, t.id desc;
$$;

revoke all on function public.support_telegram_pending_incidents() from public, anon, authenticated;
grant execute on function public.support_telegram_pending_incidents() to service_role;

notify pgrst, 'reload schema';
commit;
