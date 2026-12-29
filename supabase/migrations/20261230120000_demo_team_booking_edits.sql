begin;

create or replace function public.get_demo_team_booking_slots(
  p_email text,
  p_booking_id uuid,
  p_booking_date date
)
returns table (slot time without time zone)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  member_role text;
  member_barber_id uuid;
  selected_service_id uuid;
  selected_barber_id uuid;
  selected_starts_at timestamptz;
begin
  if p_booking_id is null or p_booking_date is null then
    raise exception using errcode = '22023', message = 'invalid_booking';
  end if;

  select member.role, member.barber_id,
         appointment.service_id, appointment.barber_id, appointment.starts_at
  into member_role, member_barber_id,
       selected_service_id, selected_barber_id, selected_starts_at
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  join public.demo_appointments as appointment on appointment.barbershop_id = shop.id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and appointment.id = p_booking_id
    and appointment.status = 'confirmed'
    and appointment.starts_at > pg_catalog.now()
  limit 1;

  if member_role is null then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  if member_role not in ('owner', 'manager', 'barber')
    or (member_role = 'barber' and member_barber_id is distinct from selected_barber_id)
  then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  return query
    select options.slot
    from (
      select available.slot
      from public.get_demo_availability_with_blocks(
        p_booking_date, selected_service_id, selected_barber_id
      ) as available
      union
      select (selected_starts_at at time zone 'America/Sao_Paulo')::time
      where (selected_starts_at at time zone 'America/Sao_Paulo')::date = p_booking_date
    ) as options
    order by options.slot;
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
  member_role text;
  member_barber_id uuid;
  demo_shop_id uuid;
  selected_booking_id uuid;
  selected_service_id uuid;
  selected_barber_id uuid;
  selected_service_duration integer;
  current_starts_at timestamptz;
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

  select member.role, member.barber_id, shop.id
  into member_role, member_barber_id, demo_shop_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if member_role is null or member_role not in ('owner', 'manager', 'barber') then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  perform shop.id
  from public.barbershops as shop
  where shop.id = demo_shop_id
    and shop.is_active
  for update;

  select appointment.id, appointment.service_id, appointment.barber_id,
         service.duration_minutes, appointment.starts_at
  into selected_booking_id, selected_service_id, selected_barber_id,
       selected_service_duration, current_starts_at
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
  )
  then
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

  return query
    update public.demo_appointments as appointment
    set customer_name = pg_catalog.btrim(p_customer_name),
        customer_phone = p_customer_phone,
        starts_at = requested_start,
        ends_at = requested_end
    where appointment.id = selected_booking_id
      and appointment.status = 'confirmed'
    returning appointment.id, appointment.starts_at, appointment.ends_at;
end;
$function$;

create or replace function public.refresh_demo_team_booking_confirmation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'confirmed'
    and new.whatsapp_consent
    and (
      new.customer_name is distinct from old.customer_name
      or new.customer_phone is distinct from old.customer_phone
    )
  then
    update public.demo_booking_notifications
    set status = 'pending',
        available_at = pg_catalog.now(),
        attempt_count = 0,
        claim_expires_at = null,
        failure_code = null,
        sent_at = null,
        updated_at = pg_catalog.now()
    where appointment_id = new.id
      and notification_type = 'confirmation'
      and status <> 'cancelled';
  end if;

  return new;
end;
$function$;

revoke all on function public.get_demo_team_booking_slots(text, uuid, date)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.update_demo_team_booking(text, uuid, date, time without time zone, text, text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.refresh_demo_team_booking_confirmation()
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_team_booking_slots(text, uuid, date)
  to digibarber_catalog_reader;
grant execute on function public.update_demo_team_booking(text, uuid, date, time without time zone, text, text)
  to digibarber_catalog_reader;

drop trigger if exists demo_appointments_refresh_team_booking_confirmation
  on public.demo_appointments;

create trigger demo_appointments_refresh_team_booking_confirmation
after update of customer_name, customer_phone
on public.demo_appointments
for each row
execute function public.refresh_demo_team_booking_confirmation();

commit;
