begin;

alter table public.support_telegram_jobs
 drop constraint if exists support_telegram_jobs_state_check;
alter table public.support_telegram_jobs
 add constraint support_telegram_jobs_state_check
 check(state in ('pending','sending','sent','error','unknown','skipped'));

update public.support_telegram_jobs j
set status = t.status,
    state = 'skipped',
    claim_token = null,
    last_error = 'Omitido: la incidencia ya estaba cerrada antes de enviarse a Telegram.'
from public.support_tickets t
where t.id = j.ticket_id
  and j.telegram_message_id is null
  and j.state in ('pending','error')
  and t.status in ('closed','cancelled');

create or replace function public.support_enqueue_telegram() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare destination text; creator text;
begin
 if new.workflow<>'incident'
    or new.status in ('closed','cancelled')
    or not public.support_notification_subscribed(
     '381df0d1-183f-4ccb-aaf2-8147c76159a9',new.created_by,new.assignee_id,new.sector_id) then
  return new;
 end if;
 select chat_id into destination from public.support_telegram_settings where id and enabled;
 if destination is null then return new; end if;
 select s.full_name into creator from public.support_profiles p join public.sellers s on s.id=p.seller_id where p.user_id=new.created_by;
 insert into public.support_telegram_jobs(ticket_id,ticket_number,title,creator_name,priority,status,chat_id)
 values(new.id,new.number,new.title,coalesce(nullif(trim(creator),''),'Usuario del ERP'),new.priority,new.status,destination)
 on conflict(ticket_id) do nothing;
 return new;
end $$;
revoke all on function public.support_enqueue_telegram() from public,anon,authenticated,service_role;

create or replace function public.support_sync_telegram_on_ticket_update() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 if new.workflow<>'incident' then return new; end if;
 if old.status is not distinct from new.status
    and old.title is not distinct from new.title
    and old.priority is not distinct from new.priority then
  return new;
 end if;

 update public.support_telegram_jobs
 set status = new.status,
     title = new.title,
     priority = new.priority,
     state = case
      when telegram_message_id is not null then 'pending'
      when new.status in ('closed','cancelled') and state in ('pending','error') then 'skipped'
      when new.status not in ('closed','cancelled') and state = 'skipped' then 'pending'
      else state
     end,
     attempts = case
      when telegram_message_id is not null then 0
      when new.status not in ('closed','cancelled') and state = 'skipped' then 0
      else attempts
     end,
     next_attempt_at = case
      when telegram_message_id is not null then now()
      when new.status not in ('closed','cancelled') and state = 'skipped' then now()
      else next_attempt_at
     end,
     claim_token = case
      when telegram_message_id is not null then null
      when new.status in ('closed','cancelled') and state in ('pending','error') then null
      when new.status not in ('closed','cancelled') and state = 'skipped' then null
      else claim_token
     end,
     last_error = case
      when telegram_message_id is not null then ''
      when new.status in ('closed','cancelled') and state in ('pending','error') then 'Omitido: la incidencia ya estaba cerrada antes de enviarse a Telegram.'
      when new.status not in ('closed','cancelled') and state = 'skipped' then ''
      else last_error
     end
 where ticket_id = new.id;

 return new;
end $$;
revoke all on function public.support_sync_telegram_on_ticket_update() from public,anon,authenticated,service_role;

create or replace function public.support_claim_telegram_jobs(p_ticket uuid default null,p_limit integer default 3)
returns setof public.support_telegram_jobs language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 -- Telegram has no sendMessage idempotency key. A lost sendMessage response must be reviewed,
 -- while lost editMessageText updates are idempotent and can be retried automatically.
 update public.support_telegram_jobs
 set state = case when telegram_message_id is null then 'unknown' else 'error' end,
     next_attempt_at = case when telegram_message_id is null then next_attempt_at else now() end,
     last_error = case when telegram_message_id is null
      then 'El envío quedó sin confirmación; revisar Telegram antes de reenviar.'
      else 'No se pudo confirmar la actualización del aviso en Telegram.' end
 where state='sending' and claimed_at<now()-interval '2 minutes';

 update public.support_telegram_jobs j
 set status = t.status,
     state = 'skipped',
     claim_token = null,
     last_error = 'Omitido: la incidencia ya estaba cerrada antes de enviarse a Telegram.'
 from public.support_tickets t
 where t.id = j.ticket_id
   and j.telegram_message_id is null
   and j.state in ('pending','error')
   and t.status in ('closed','cancelled');

 if not exists(select 1 from public.support_telegram_settings where id and enabled) then return; end if;

 return query with candidates as (
  select j.id from public.support_telegram_jobs j
  where j.state in ('pending','error') and j.attempts<5 and j.next_attempt_at<=now()
   and (p_ticket is null or j.ticket_id=p_ticket)
   and (
    j.telegram_message_id is not null
    or exists(select 1 from public.support_tickets t where t.id=j.ticket_id and t.workflow='incident'
     and t.status not in ('closed','cancelled')
     and public.support_notification_subscribed('381df0d1-183f-4ccb-aaf2-8147c76159a9',t.created_by,t.assignee_id,t.sector_id))
   )
  order by j.next_attempt_at,j.created_at,j.id limit greatest(1,least(coalesce(p_limit,3),10)) for update skip locked
 ) update public.support_telegram_jobs j set state='sending',attempts=j.attempts+1,claimed_at=now(),claim_token=gen_random_uuid()
 from candidates c where j.id=c.id returning j.*;
end $$;
revoke all on function public.support_claim_telegram_jobs(uuid,integer) from public,anon,authenticated;
grant execute on function public.support_claim_telegram_jobs(uuid,integer) to service_role;

notify pgrst,'reload schema';
commit;
