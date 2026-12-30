begin;

alter table public.demo_booking_notifications
  add column if not exists provider_message_id text
    check (provider_message_id is null or pg_catalog.length(provider_message_id) between 1 and 200),
  add column if not exists delivery_status text
    check (delivery_status is null or delivery_status in ('accepted', 'server_ack', 'delivered', 'read', 'failed')),
  add column if not exists delivery_status_at timestamptz;

create unique index if not exists demo_booking_notifications_provider_message_idx
  on public.demo_booking_notifications (provider_message_id)
  where provider_message_id is not null;

create function public.complete_demo_booking_notification_with_provider(
  p_notification_id uuid,
  p_provider_message_id text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_provider_message_id is not null
    and (pg_catalog.length(p_provider_message_id) not between 1 and 200
      or p_provider_message_id !~ '^[A-Za-z0-9_.:=+-]+$')
  then
    raise exception using errcode = '22023', message = 'invalid_provider_message_id';
  end if;

  update public.demo_booking_notifications
  set status = 'sent',
      claim_expires_at = null,
      failure_code = null,
      sent_at = pg_catalog.now(),
      updated_at = pg_catalog.now(),
      provider_message_id = p_provider_message_id,
      delivery_status = case when p_provider_message_id is null then null else 'accepted' end,
      delivery_status_at = case when p_provider_message_id is null then null else pg_catalog.now() end
  where id = p_notification_id
    and status = 'processing';
  return found;
end;
$function$;

create function public.record_demo_booking_notification_delivery(
  p_provider_message_id text,
  p_delivery_status text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_provider_message_id is null
    or pg_catalog.length(p_provider_message_id) not between 1 and 200
    or p_provider_message_id !~ '^[A-Za-z0-9_.:=+-]+$'
    or p_delivery_status is null
    or p_delivery_status not in ('accepted', 'server_ack', 'delivered', 'read', 'failed')
  then
    raise exception using errcode = '22023', message = 'invalid_delivery_status';
  end if;

  update public.demo_booking_notifications as notification
  set delivery_status = p_delivery_status,
      delivery_status_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where notification.provider_message_id = p_provider_message_id
    and notification.status = 'sent'
    and case notification.delivery_status
      when 'server_ack' then p_delivery_status in ('server_ack', 'delivered', 'read', 'failed')
      when 'delivered' then p_delivery_status in ('delivered', 'read')
      when 'read' then p_delivery_status = 'read'
      when 'failed' then p_delivery_status = 'failed'
      else true
    end
    and notification.delivery_status is distinct from p_delivery_status;
  return found;
end;
$function$;

revoke all on function public.complete_demo_booking_notification_with_provider(uuid, text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.record_demo_booking_notification_delivery(text, text)
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.complete_demo_booking_notification_with_provider(uuid, text)
  to digibarber_catalog_reader;
grant execute on function public.record_demo_booking_notification_delivery(text, text)
  to digibarber_catalog_reader;

commit;
