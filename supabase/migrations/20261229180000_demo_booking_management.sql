alter table public.demo_appointments
  add column if not exists management_token_hash bytea;

do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_constraint
    where conname = 'demo_appointments_management_token_hash_length'
      and conrelid = 'public.demo_appointments'::regclass
  ) then
    alter table public.demo_appointments
      add constraint demo_appointments_management_token_hash_length
      check (
        management_token_hash is null
        or pg_catalog.octet_length(management_token_hash) = 32
      );
  end if;
end
$$;

create unique index if not exists demo_appointments_management_token_hash_idx
  on public.demo_appointments (management_token_hash)
  where management_token_hash is not null;

drop function if exists public.create_demo_booking(
  uuid, date, time without time zone, text, text, boolean, uuid
);
drop function if exists public.create_demo_booking(
  uuid, date, time without time zone, text, text, boolean, uuid, bytea
);

create function public.create_demo_booking(
  p_service_id uuid,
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
  starts_at timestamptz,
  ends_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  demo_shop_id uuid;
  selected_service_name text;
  selected_duration integer;
  requested_start timestamptz;
  requested_end timestamptz;
  existing_booking public.demo_appointments%rowtype;
begin
  if p_idempotency_key is null
    or p_management_token_hash is null
    or pg_catalog.octet_length(p_management_token_hash) <> 32
  then
    raise exception using errcode = '22023', message = 'invalid_booking';
  end if;

  select shop.id
  into demo_shop_id
  from public.barbershops as shop
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and shop.timezone = 'America/Sao_Paulo'
  for update;

  if demo_shop_id is null then
    raise exception using errcode = 'P0001', message = 'catalog_unavailable';
  end if;

  select appointment.*
  into existing_booking
  from public.demo_appointments as appointment
  where appointment.idempotency_key = p_idempotency_key;

  if found then
    if existing_booking.management_token_hash is distinct from p_management_token_hash then
      raise exception using errcode = '22023', message = 'invalid_booking';
    end if;

    return query
      select existing_booking.id, existing_booking.service_id, service.name,
        existing_booking.starts_at, existing_booking.ends_at
      from public.services as service
      where service.id = existing_booking.service_id;
    return;
  end if;

  if p_customer_name is null
    or pg_catalog.char_length(pg_catalog.btrim(p_customer_name)) not between 2 and 80
    or p_customer_phone is null
    or p_customer_phone !~ '^\d{10,13}$'
    or p_whatsapp_consent is distinct from true
    or p_booking_date is null
    or p_start_time is null
  then
    raise exception using errcode = '22023', message = 'invalid_booking';
  end if;

  select service.name, service.duration_minutes
  into selected_service_name, selected_duration
  from public.services as service
  where service.id = p_service_id
    and service.barbershop_id = demo_shop_id
    and service.is_active;

  if selected_service_name is null then
    raise exception using errcode = '22023', message = 'invalid_service';
  end if;

  if pg_catalog.date_part('isodow', p_booking_date) not between 2 and 6
    or p_booking_date < (pg_catalog.now() at time zone 'America/Sao_Paulo')::date
    or p_booking_date > (pg_catalog.now() at time zone 'America/Sao_Paulo')::date + 60
    or p_start_time not in (
      time '09:30', time '10:00', time '10:30', time '11:00',
      time '13:30', time '14:00', time '15:00', time '16:30'
    )
  then
    raise exception using errcode = '22023', message = 'invalid_slot';
  end if;

  requested_start := (p_booking_date + p_start_time) at time zone 'America/Sao_Paulo';
  requested_end := requested_start + pg_catalog.make_interval(mins => selected_duration);

  if requested_start < pg_catalog.now() + interval '30 minutes'
    or requested_end > ((p_booking_date + time '19:00') at time zone 'America/Sao_Paulo')
  then
    raise exception using errcode = 'P0001', message = 'slot_unavailable';
  end if;

  if exists (
    select 1
    from public.demo_appointments as appointment
    where appointment.barbershop_id = demo_shop_id
      and appointment.status = 'confirmed'
      and appointment.starts_at < requested_end
      and appointment.ends_at > requested_start
  ) then
    raise exception using errcode = 'P0001', message = 'slot_unavailable';
  end if;

  return query
    insert into public.demo_appointments (
      idempotency_key,
      management_token_hash,
      barbershop_id,
      service_id,
      customer_name,
      customer_phone,
      whatsapp_consent,
      starts_at,
      ends_at
    )
    values (
      p_idempotency_key,
      p_management_token_hash,
      demo_shop_id,
      p_service_id,
      pg_catalog.btrim(p_customer_name),
      p_customer_phone,
      p_whatsapp_consent,
      requested_start,
      requested_end
    )
    returning id, p_service_id, selected_service_name, requested_start, requested_end;
end;
$function$;

create or replace function public.get_demo_booking(
  p_management_token_hash bytea
)
returns table (
  booking_id uuid,
  service_id uuid,
  service_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text
)
language sql
security definer
set search_path = ''
as $function$
  select appointment.id, appointment.service_id, service.name,
    appointment.starts_at, appointment.ends_at, appointment.status
  from public.demo_appointments as appointment
  join public.barbershops as shop
    on shop.id = appointment.barbershop_id
  join public.services as service
    on service.id = appointment.service_id
  where shop.slug = 'barbearia-exemplo'
    and appointment.management_token_hash = p_management_token_hash
    and pg_catalog.octet_length(p_management_token_hash) = 32;
$function$;

create or replace function public.cancel_demo_booking(
  p_management_token_hash bytea
)
returns table (
  booking_id uuid,
  service_id uuid,
  service_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  demo_shop_id uuid;
  selected_booking_id uuid;
  selected_service_id uuid;
  selected_service_name text;
begin
  if p_management_token_hash is null
    or pg_catalog.octet_length(p_management_token_hash) <> 32
  then
    raise exception using errcode = '22023', message = 'invalid_management_token';
  end if;

  select shop.id, appointment.id, appointment.service_id, service.name
  into demo_shop_id, selected_booking_id, selected_service_id, selected_service_name
  from public.barbershops as shop
  join public.demo_appointments as appointment
    on appointment.barbershop_id = shop.id
  join public.services as service
    on service.id = appointment.service_id
  where shop.slug = 'barbearia-exemplo'
    and appointment.management_token_hash = p_management_token_hash
    and appointment.status = 'confirmed'
    and appointment.starts_at > pg_catalog.now()
  for update of shop, appointment;

  if selected_booking_id is null then
    raise exception using errcode = 'P0001', message = 'booking_unavailable';
  end if;

  return query
    update public.demo_appointments as appointment
    set status = 'cancelled'
    where appointment.id = selected_booking_id
    returning appointment.id, selected_service_id, selected_service_name,
      appointment.starts_at, appointment.ends_at, appointment.status;
end;
$function$;

create or replace function public.reschedule_demo_booking(
  p_management_token_hash bytea,
  p_booking_date date,
  p_start_time time without time zone
)
returns table (
  booking_id uuid,
  service_id uuid,
  service_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  demo_shop_id uuid;
  selected_booking_id uuid;
  selected_service_id uuid;
  selected_service_name text;
  selected_duration integer;
  requested_start timestamptz;
  requested_end timestamptz;
begin
  if p_management_token_hash is null
    or pg_catalog.octet_length(p_management_token_hash) <> 32
    or p_booking_date is null
    or p_start_time is null
  then
    raise exception using errcode = '22023', message = 'invalid_booking';
  end if;

  select shop.id, appointment.id, appointment.service_id, service.name, service.duration_minutes
  into demo_shop_id, selected_booking_id, selected_service_id,
    selected_service_name, selected_duration
  from public.barbershops as shop
  join public.demo_appointments as appointment
    on appointment.barbershop_id = shop.id
  join public.services as service
    on service.id = appointment.service_id
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and shop.timezone = 'America/Sao_Paulo'
    and appointment.management_token_hash = p_management_token_hash
    and appointment.status = 'confirmed'
    and appointment.starts_at > pg_catalog.now()
    and service.is_active
  for update of shop, appointment;

  if selected_booking_id is null then
    raise exception using errcode = 'P0001', message = 'booking_unavailable';
  end if;

  if pg_catalog.date_part('isodow', p_booking_date) not between 2 and 6
    or p_booking_date < (pg_catalog.now() at time zone 'America/Sao_Paulo')::date
    or p_booking_date > (pg_catalog.now() at time zone 'America/Sao_Paulo')::date + 60
    or p_start_time not in (
      time '09:30', time '10:00', time '10:30', time '11:00',
      time '13:30', time '14:00', time '15:00', time '16:30'
    )
  then
    raise exception using errcode = '22023', message = 'invalid_slot';
  end if;

  requested_start := (p_booking_date + p_start_time) at time zone 'America/Sao_Paulo';
  requested_end := requested_start + pg_catalog.make_interval(mins => selected_duration);

  if requested_start < pg_catalog.now() + interval '30 minutes'
    or requested_end > ((p_booking_date + time '19:00') at time zone 'America/Sao_Paulo')
  then
    raise exception using errcode = 'P0001', message = 'slot_unavailable';
  end if;

  if exists (
    select 1
    from public.demo_appointments as appointment
    where appointment.barbershop_id = demo_shop_id
      and appointment.id <> selected_booking_id
      and appointment.status = 'confirmed'
      and appointment.starts_at < requested_end
      and appointment.ends_at > requested_start
  ) then
    raise exception using errcode = 'P0001', message = 'slot_unavailable';
  end if;

  return query
    update public.demo_appointments as appointment
    set starts_at = requested_start,
        ends_at = requested_end
    where appointment.id = selected_booking_id
      and appointment.status = 'confirmed'
    returning appointment.id, selected_service_id, selected_service_name,
      appointment.starts_at, appointment.ends_at, appointment.status;
end;
$function$;

revoke all on function public.create_demo_booking(
  uuid, date, time without time zone, text, text, boolean, uuid, bytea
) from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.get_demo_booking(bytea)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.cancel_demo_booking(bytea)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.reschedule_demo_booking(bytea, date, time without time zone)
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.create_demo_booking(
  uuid, date, time without time zone, text, text, boolean, uuid, bytea
) to digibarber_catalog_reader;
grant execute on function public.get_demo_booking(bytea)
  to digibarber_catalog_reader;
grant execute on function public.cancel_demo_booking(bytea)
  to digibarber_catalog_reader;
grant execute on function public.reschedule_demo_booking(
  bytea, date, time without time zone
) to digibarber_catalog_reader;
