begin;

create table if not exists public.demo_booking_notifications (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null
    references public.demo_appointments (id) on delete cascade,
  notification_type text not null
    check (notification_type in ('confirmation', 'reminder')),
  available_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'cancelled', 'failed')),
  attempt_count integer not null default 0 check (attempt_count between 0 and 5),
  claim_expires_at timestamptz,
  failure_code text
    check (failure_code is null or failure_code ~ '^[a-z][a-z0-9_]{0,63}$'),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  sent_at timestamptz,
  unique (appointment_id, notification_type)
);

create index if not exists demo_booking_notifications_due_idx
  on public.demo_booking_notifications (available_at, id)
  where status = 'pending';

create index if not exists demo_booking_notifications_failed_idx
  on public.demo_booking_notifications (updated_at desc)
  where status = 'failed';

alter table public.demo_booking_notifications enable row level security;
revoke all on table public.demo_booking_notifications
  from public, anon, authenticated, digibarber_catalog_reader;

create or replace function public.sync_demo_booking_notifications()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    if new.status = 'confirmed' and new.whatsapp_consent then
      insert into public.demo_booking_notifications (
        appointment_id, notification_type, available_at
      ) values (
        new.id, 'confirmation', pg_catalog.now()
      ) on conflict (appointment_id, notification_type) do nothing;

      if new.starts_at > pg_catalog.now() + interval '1 hour' then
        insert into public.demo_booking_notifications (
          appointment_id, notification_type, available_at
        ) values (
          new.id, 'reminder', new.starts_at - interval '1 hour'
        ) on conflict (appointment_id, notification_type) do nothing;
      end if;
    end if;
    return new;
  end if;

  if new.status <> 'confirmed' or not new.whatsapp_consent then
    update public.demo_booking_notifications
    set status = 'cancelled',
        claim_expires_at = null,
        updated_at = pg_catalog.now()
    where appointment_id = new.id
      and status in ('pending', 'processing');
    return new;
  end if;

  if (old.status <> 'confirmed' or not old.whatsapp_consent)
    and new.status = 'confirmed'
    and new.whatsapp_consent
  then
    insert into public.demo_booking_notifications (
      appointment_id, notification_type, available_at
    ) values (
      new.id, 'confirmation', pg_catalog.now()
    ) on conflict (appointment_id, notification_type) do update
      set available_at = excluded.available_at,
          status = 'pending',
          attempt_count = 0,
          claim_expires_at = null,
          failure_code = null,
          sent_at = null,
          updated_at = pg_catalog.now();

    if new.starts_at > pg_catalog.now() + interval '1 hour' then
      insert into public.demo_booking_notifications (
        appointment_id, notification_type, available_at
      ) values (
        new.id, 'reminder', new.starts_at - interval '1 hour'
      ) on conflict (appointment_id, notification_type) do update
        set available_at = excluded.available_at,
            status = 'pending',
            attempt_count = 0,
            claim_expires_at = null,
            failure_code = null,
            sent_at = null,
            updated_at = pg_catalog.now();
    end if;
    return new;
  end if;

  if new.starts_at is distinct from old.starts_at then
    insert into public.demo_booking_notifications (
      appointment_id, notification_type, available_at
    ) values (
      new.id, 'confirmation', pg_catalog.now()
    ) on conflict (appointment_id, notification_type) do update
      set available_at = excluded.available_at,
          status = 'pending',
          attempt_count = 0,
          claim_expires_at = null,
          failure_code = null,
          sent_at = null,
          updated_at = pg_catalog.now();

    if new.starts_at > pg_catalog.now() + interval '1 hour' then
      insert into public.demo_booking_notifications (
        appointment_id, notification_type, available_at
      ) values (
        new.id, 'reminder', new.starts_at - interval '1 hour'
      ) on conflict (appointment_id, notification_type) do update
        set available_at = excluded.available_at,
            status = 'pending',
            attempt_count = 0,
            claim_expires_at = null,
            failure_code = null,
            sent_at = null,
            updated_at = pg_catalog.now();
    else
      update public.demo_booking_notifications
      set status = 'cancelled',
          claim_expires_at = null,
          updated_at = pg_catalog.now()
      where appointment_id = new.id
        and notification_type = 'reminder'
        and status in ('pending', 'processing');
    end if;
  end if;

  return new;
end;
$function$;

revoke all on function public.sync_demo_booking_notifications()
  from public, anon, authenticated, digibarber_catalog_reader;

drop trigger if exists demo_appointments_sync_notifications
  on public.demo_appointments;

create trigger demo_appointments_sync_notifications
after insert or update of starts_at, status, whatsapp_consent
on public.demo_appointments
for each row
execute function public.sync_demo_booking_notifications();

create or replace function public.claim_demo_booking_notifications(
  p_limit integer default 5,
  p_lease_seconds integer default 120
)
returns table (
  notification_id uuid,
  notification_type text,
  customer_name text,
  customer_phone text,
  service_name text,
  barber_name text,
  barbershop_name text,
  timezone text,
  starts_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  batch_limit integer := greatest(1, least(coalesce(p_limit, 1), 20));
  lease_seconds integer := greatest(30, least(coalesce(p_lease_seconds, 120), 600));
begin
  update public.demo_booking_notifications as notification
  set status = 'cancelled',
      claim_expires_at = null,
      updated_at = pg_catalog.now()
  from public.demo_appointments as appointment
  where notification.appointment_id = appointment.id
    and notification.status = 'pending'
    and (
      appointment.status <> 'confirmed'
      or not appointment.whatsapp_consent
      or appointment.starts_at <= pg_catalog.now()
    );

  update public.demo_booking_notifications as notification
  set status = 'failed',
      claim_expires_at = null,
      failure_code = 'delivery_unknown',
      updated_at = pg_catalog.now()
  where notification.status = 'processing'
    and notification.claim_expires_at <= pg_catalog.now();

  return query
  with due as (
    select notification.id
    from public.demo_booking_notifications as notification
    join public.demo_appointments as appointment
      on appointment.id = notification.appointment_id
    where notification.status = 'pending'
      and notification.available_at <= pg_catalog.now()
      and appointment.status = 'confirmed'
      and appointment.whatsapp_consent
      and appointment.starts_at > pg_catalog.now()
    order by notification.available_at, notification.id
    limit batch_limit
    for update of notification skip locked
  ), claimed as (
    update public.demo_booking_notifications as notification
    set status = 'processing',
        attempt_count = notification.attempt_count + 1,
        claim_expires_at = pg_catalog.now()
          + pg_catalog.make_interval(secs => lease_seconds::double precision),
        failure_code = null,
        updated_at = pg_catalog.now()
    from due
    where notification.id = due.id
    returning notification.id, notification.appointment_id, notification.notification_type
  )
  select claimed.id,
         claimed.notification_type,
         appointment.customer_name,
         appointment.customer_phone,
         service.name,
         barber.name,
         shop.name,
         shop.timezone,
         appointment.starts_at
  from claimed
  join public.demo_appointments as appointment
    on appointment.id = claimed.appointment_id
  join public.services as service
    on service.id = appointment.service_id
  join public.barbers as barber
    on barber.id = appointment.barber_id
  join public.barbershops as shop
    on shop.id = appointment.barbershop_id;
end;
$function$;

create or replace function public.complete_demo_booking_notification(p_notification_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.demo_booking_notifications
  set status = 'sent',
      claim_expires_at = null,
      failure_code = null,
      sent_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where id = p_notification_id
    and status = 'processing';
  return found;
end;
$function$;

create or replace function public.fail_demo_booking_notification(
  p_notification_id uuid,
  p_failure_code text,
  p_retryable boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_failure_code is null or p_failure_code !~ '^[a-z][a-z0-9_]{0,63}$' then
    raise exception using errcode = '22023', message = 'invalid_failure_code';
  end if;

  update public.demo_booking_notifications as notification
  set status = case
        when p_retryable and notification.attempt_count < 5 then 'pending'
        else 'failed'
      end,
      available_at = case
        when p_retryable and notification.attempt_count < 5 then
          pg_catalog.now() + case notification.attempt_count
            when 1 then interval '1 minute'
            when 2 then interval '5 minutes'
            when 3 then interval '15 minutes'
            else interval '1 hour'
          end
        else notification.available_at
      end,
      claim_expires_at = null,
      failure_code = p_failure_code,
      updated_at = pg_catalog.now()
  where notification.id = p_notification_id
    and notification.status = 'processing';
  return found;
end;
$function$;

create or replace function public.get_demo_booking_notification_failures(p_owner_email text)
returns table (
  notification_id uuid,
  notification_type text,
  customer_name text,
  service_name text,
  barber_name text,
  starts_at timestamptz,
  attempt_count integer,
  failure_code text,
  updated_at timestamptz
)
language sql
security definer
set search_path = ''
as $function$
  select notification.id,
         notification.notification_type,
         appointment.customer_name,
         service.name,
         barber.name,
         appointment.starts_at,
         notification.attempt_count,
         notification.failure_code,
         notification.updated_at
  from public.demo_booking_notifications as notification
  join public.demo_appointments as appointment
    on appointment.id = notification.appointment_id
  join public.services as service
    on service.id = appointment.service_id
  join public.barbers as barber
    on barber.id = appointment.barber_id
  join public.demo_barbershop_team_members as member
    on member.barbershop_id = appointment.barbershop_id
   and pg_catalog.lower(member.email) = pg_catalog.lower(pg_catalog.btrim(p_owner_email))
   and member.role = 'owner'
  where notification.status = 'failed'
  order by notification.updated_at desc
  limit 25;
$function$;

create or replace function public.retry_demo_booking_notification(
  p_owner_email text,
  p_notification_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.demo_booking_notifications as notification
  set status = 'pending',
      available_at = pg_catalog.now(),
      attempt_count = 0,
      claim_expires_at = null,
      failure_code = null,
      updated_at = pg_catalog.now()
  from public.demo_appointments as appointment
  join public.demo_barbershop_team_members as member
    on member.barbershop_id = appointment.barbershop_id
   and pg_catalog.lower(member.email) = pg_catalog.lower(pg_catalog.btrim(p_owner_email))
   and member.role = 'owner'
  where notification.id = p_notification_id
    and notification.appointment_id = appointment.id
    and notification.status = 'failed'
    and appointment.status = 'confirmed'
    and appointment.whatsapp_consent
    and appointment.starts_at > pg_catalog.now();
  return found;
end;
$function$;

revoke all on function public.claim_demo_booking_notifications(integer, integer)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.complete_demo_booking_notification(uuid)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.fail_demo_booking_notification(uuid, text, boolean)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.get_demo_booking_notification_failures(text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.retry_demo_booking_notification(text, uuid)
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.claim_demo_booking_notifications(integer, integer)
  to digibarber_catalog_reader;
grant execute on function public.complete_demo_booking_notification(uuid)
  to digibarber_catalog_reader;
grant execute on function public.fail_demo_booking_notification(uuid, text, boolean)
  to digibarber_catalog_reader;
grant execute on function public.get_demo_booking_notification_failures(text)
  to digibarber_catalog_reader;
grant execute on function public.retry_demo_booking_notification(text, uuid)
  to digibarber_catalog_reader;

commit;
