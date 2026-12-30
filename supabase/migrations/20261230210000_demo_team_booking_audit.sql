begin;

create table if not exists public.demo_team_booking_audit (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete cascade,
  actor_member_id uuid not null references public.demo_barbershop_team_members (id) on delete restrict,
  booking_id uuid references public.demo_appointments (id) on delete set null,
  action text not null check (action in ('created', 'updated', 'cancelled')),
  previous_starts_at timestamptz,
  starts_at timestamptz,
  created_at timestamptz not null default pg_catalog.now()
);

create index if not exists demo_team_booking_audit_recent_idx
  on public.demo_team_booking_audit (barbershop_id, created_at desc, id desc);

alter table public.demo_team_booking_audit enable row level security;
revoke all on table public.demo_team_booking_audit
  from public, anon, authenticated, digibarber_catalog_reader;

create or replace function public.get_demo_team_booking_audit(p_email text)
returns table (
  event_id uuid,
  booking_id uuid,
  action text,
  actor_email text,
  previous_starts_at timestamptz,
  starts_at timestamptz,
  occurred_at timestamptz
)
language sql
security definer
set search_path = ''
as $function$
  select event.id,
         event.booking_id,
         event.action,
         actor.email,
         event.previous_starts_at,
         event.starts_at,
         event.created_at
  from public.demo_barbershop_team_members as requester
  join public.barbershops as shop on shop.id = requester.barbershop_id
  join public.demo_team_booking_audit as event on event.barbershop_id = shop.id
  join public.demo_barbershop_team_members as actor on actor.id = event.actor_member_id
  where requester.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and requester.is_active
    and requester.role in ('owner', 'manager')
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  order by event.created_at desc, event.id desc
  limit 30;
$function$;

create or replace function public.create_demo_team_booking(
  p_email text,
  p_service_id uuid,
  p_barber_id uuid,
  p_booking_date date,
  p_start_time time without time zone,
  p_customer_name text,
  p_customer_phone text,
  p_whatsapp_consent boolean,
  p_idempotency_key uuid,
  p_management_token_hash bytea
)
returns table (
  booking_id uuid,
  service_id uuid,
  service_name text,
  barber_id uuid,
  barber_name text,
  starts_at timestamptz,
  ends_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_member_id uuid;
  member_role text;
  member_barber_id uuid;
  demo_shop_id uuid;
  is_retry boolean;
  created_booking_id uuid;
  created_service_id uuid;
  created_service_name text;
  created_barber_id uuid;
  created_barber_name text;
  created_starts_at timestamptz;
  created_ends_at timestamptz;
begin
  select member.id, member.role, member.barber_id, member.barbershop_id
  into actor_member_id, member_role, member_barber_id, demo_shop_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if actor_member_id is null or member_role not in ('owner', 'manager', 'barber') then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  if member_role = 'barber' and member_barber_id is distinct from p_barber_id then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  perform shop.id
  from public.barbershops as shop
  where shop.id = demo_shop_id and shop.is_active
  for update;

  select exists (
    select 1
    from public.demo_appointments as appointment
    where appointment.idempotency_key = p_idempotency_key
  ) into is_retry;

  select created.booking_id,
         created.service_id,
         created.service_name,
         created.barber_id,
         created.barber_name,
         created.starts_at,
         created.ends_at
  into created_booking_id,
       created_service_id,
       created_service_name,
       created_barber_id,
       created_barber_name,
       created_starts_at,
       created_ends_at
  from public.create_demo_booking(
    p_service_id,
    p_barber_id,
    p_booking_date,
    p_start_time,
    p_customer_name,
    p_customer_phone,
    p_whatsapp_consent,
    p_idempotency_key,
    p_management_token_hash
  ) as created;

  if created_booking_id is null then
    return;
  end if;

  if not coalesce(is_retry, false) then
    insert into public.demo_team_booking_audit (
      barbershop_id,
      actor_member_id,
      booking_id,
      action,
      starts_at
    ) values (
      demo_shop_id,
      actor_member_id,
      created_booking_id,
      'created',
      created_starts_at
    );
  end if;

  return query
    select created_booking_id,
           created_service_id,
           created_service_name,
           created_barber_id,
           created_barber_name,
           created_starts_at,
           created_ends_at;
end;
$function$;

create or replace function public.update_demo_team_booking(
  p_email text,
  p_booking_id uuid,
  p_booking_date date,
  p_start_time time without time zone,
  p_customer_name text,
  p_customer_phone text
)
returns table (
  booking_id uuid,
  starts_at timestamptz,
  ends_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_member_id uuid;
  member_role text;
  member_barber_id uuid;
  demo_shop_id uuid;
  selected_booking_id uuid;
  selected_service_id uuid;
  selected_barber_id uuid;
  selected_service_duration integer;
  current_starts_at timestamptz;
  current_customer_name text;
  current_customer_phone text;
  requested_start timestamptz;
  requested_end timestamptz;
begin
  if p_booking_id is null
    or p_booking_date is null
    or p_start_time is null
    or p_customer_name is null
    or pg_catalog.char_length(pg_catalog.btrim(p_customer_name)) not between 2 and 80
    or p_customer_name ~ '[[:cntrl:]]'
    or p_customer_phone is null
    or p_customer_phone !~ '^[0-9]{10,13}$'
  then
    raise exception using errcode = '22023', message = 'invalid_booking';
  end if;

  select member.id, member.role, member.barber_id, shop.id
  into actor_member_id, member_role, member_barber_id, demo_shop_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if actor_member_id is null or member_role not in ('owner', 'manager', 'barber') then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  perform shop.id
  from public.barbershops as shop
  where shop.id = demo_shop_id
    and shop.is_active
  for update;

  select appointment.id,
         appointment.service_id,
         appointment.barber_id,
         service.duration_minutes,
         appointment.starts_at,
         appointment.customer_name,
         appointment.customer_phone
  into selected_booking_id,
       selected_service_id,
       selected_barber_id,
       selected_service_duration,
       current_starts_at,
       current_customer_name,
       current_customer_phone
  from public.demo_appointments as appointment
  join public.services as service on service.id = appointment.service_id
  join public.barbers as barber on barber.id = appointment.barber_id
  where appointment.id = p_booking_id
    and appointment.barbershop_id = demo_shop_id
    and appointment.status = 'confirmed'
    and appointment.starts_at > pg_catalog.now()
    and service.is_active
    and barber.is_active
    and (member_role in ('owner', 'manager') or member_barber_id = appointment.barber_id)
  for update of appointment;

  if selected_booking_id is null then
    raise exception using errcode = 'P0001', message = 'booking_unavailable';
  end if;

  if p_booking_date < (pg_catalog.now() at time zone 'America/Sao_Paulo')::date
    or p_booking_date > (pg_catalog.now() at time zone 'America/Sao_Paulo')::date + 60
  then
    raise exception using errcode = '22023', message = 'invalid_slot';
  end if;

  requested_start := (p_booking_date + p_start_time) at time zone 'America/Sao_Paulo';
  requested_end := requested_start + pg_catalog.make_interval(mins => selected_service_duration);

  if requested_start <> current_starts_at and (
    requested_start < pg_catalog.now() + interval '30 minutes'
    or not exists (
      select 1
      from public.barber_working_hours as hours
      where hours.barber_id = selected_barber_id
        and hours.weekday = pg_catalog.date_part('isodow', p_booking_date)::smallint
        and p_start_time >= hours.opens_at
        and pg_catalog.mod(
          pg_catalog.date_part('epoch', p_start_time - hours.opens_at)::integer,
          1800
        ) = 0
        and requested_end <= ((p_booking_date + hours.closes_at) at time zone 'America/Sao_Paulo')
    )
  ) then
    raise exception using errcode = 'P0001', message = 'slot_unavailable';
  end if;

  if exists (
    select 1
    from public.demo_appointments as appointment
    where appointment.barber_id = selected_barber_id
      and appointment.id <> selected_booking_id
      and appointment.status = 'confirmed'
      and appointment.starts_at < requested_end
      and appointment.ends_at > requested_start
  ) or exists (
    select 1
    from public.demo_schedule_blocks as block
    where block.barbershop_id = demo_shop_id
      and (block.barber_id is null or block.barber_id = selected_barber_id)
      and block.starts_at < requested_end
      and block.ends_at > requested_start
  ) then
    raise exception using errcode = 'P0001', message = 'slot_unavailable';
  end if;

  update public.demo_appointments as appointment
  set customer_name = pg_catalog.btrim(p_customer_name),
      customer_phone = p_customer_phone,
      starts_at = requested_start,
      ends_at = requested_end
  where appointment.id = selected_booking_id
    and appointment.status = 'confirmed'
  returning appointment.id, appointment.starts_at, appointment.ends_at
  into selected_booking_id, requested_start, requested_end;

  if selected_booking_id is null then
    return;
  end if;

  if current_starts_at is distinct from requested_start
    or current_customer_name is distinct from pg_catalog.btrim(p_customer_name)
    or current_customer_phone is distinct from p_customer_phone
  then
    insert into public.demo_team_booking_audit (
      barbershop_id,
      actor_member_id,
      booking_id,
      action,
      previous_starts_at,
      starts_at
    ) values (
      demo_shop_id,
      actor_member_id,
      selected_booking_id,
      'updated',
      current_starts_at,
      requested_start
    );
  end if;

  return query select selected_booking_id, requested_start, requested_end;
end;
$function$;

create or replace function public.cancel_demo_team_booking(p_email text, p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_member_id uuid;
  member_role text;
  member_barber_id uuid;
  demo_shop_id uuid;
  cancelled_booking_id uuid;
  previous_starts_at timestamptz;
begin
  select member.id, member.role, member.barber_id, shop.id
  into actor_member_id, member_role, member_barber_id, demo_shop_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if actor_member_id is null then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  update public.demo_appointments as appointment
  set status = 'cancelled'
  where appointment.barbershop_id = demo_shop_id
    and appointment.id = p_booking_id
    and appointment.status = 'confirmed'
    and appointment.starts_at > pg_catalog.now()
    and (member_role in ('owner', 'manager') or member_barber_id = appointment.barber_id)
  returning appointment.id, appointment.starts_at
  into cancelled_booking_id, previous_starts_at;

  if cancelled_booking_id is null then
    return false;
  end if;

  insert into public.demo_team_booking_audit (
    barbershop_id,
    actor_member_id,
    booking_id,
    action,
    previous_starts_at
  ) values (
    demo_shop_id,
    actor_member_id,
    cancelled_booking_id,
    'cancelled',
    previous_starts_at
  );

  return true;
end;
$function$;

revoke all on function public.get_demo_team_booking_audit(text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.create_demo_team_booking(
  text, uuid, uuid, date, time without time zone, text, text, boolean, uuid, bytea
) from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.update_demo_team_booking(text, uuid, date, time without time zone, text, text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.cancel_demo_team_booking(text, uuid)
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_team_booking_audit(text)
  to digibarber_catalog_reader;
grant execute on function public.create_demo_team_booking(
  text, uuid, uuid, date, time without time zone, text, text, boolean, uuid, bytea
) to digibarber_catalog_reader;
grant execute on function public.update_demo_team_booking(text, uuid, date, time without time zone, text, text)
  to digibarber_catalog_reader;
grant execute on function public.cancel_demo_team_booking(text, uuid)
  to digibarber_catalog_reader;

commit;
