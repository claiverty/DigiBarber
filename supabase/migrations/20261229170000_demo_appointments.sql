create table if not exists public.demo_appointments (
  id uuid primary key default gen_random_uuid(),
  idempotency_key uuid not null unique,
  barbershop_id uuid not null references public.barbershops (id) on delete cascade,
  service_id uuid not null references public.services (id),
  customer_name text not null check (char_length(customer_name) between 2 and 80),
  customer_phone text not null check (customer_phone ~ '^\d{10,13}$'),
  whatsapp_consent boolean not null check (whatsapp_consent),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  created_at timestamptz not null default now(),
  constraint demo_appointments_positive_duration check (ends_at > starts_at)
);

create index if not exists demo_appointments_active_schedule_idx
  on public.demo_appointments (barbershop_id, starts_at, ends_at)
  where status = 'confirmed';

alter table public.demo_appointments enable row level security;
revoke all on table public.demo_appointments
  from public, anon, authenticated, digibarber_catalog_reader;

create or replace function public.get_demo_availability(
  p_booking_date date,
  p_service_id uuid
)
returns table (slot time without time zone)
language sql
security definer
set search_path = ''
as $function$
  select candidate.slot
  from pg_catalog.unnest(array[
    time '09:30', time '10:00', time '10:30', time '11:00',
    time '13:30', time '14:00', time '15:00', time '16:30'
  ]) as candidate(slot)
  where p_booking_date is not null
    and p_service_id is not null
    and pg_catalog.date_part('isodow', p_booking_date) between 2 and 6
    and exists (
      select 1
      from public.barbershops as shop
      join public.services as service
        on service.barbershop_id = shop.id
      where shop.slug = 'barbearia-exemplo'
        and shop.is_active
        and shop.timezone = 'America/Sao_Paulo'
        and service.id = p_service_id
        and service.is_active
        and p_booking_date >= (pg_catalog.now() at time zone shop.timezone)::date
        and p_booking_date <= (pg_catalog.now() at time zone shop.timezone)::date + 60
        and (p_booking_date + candidate.slot) at time zone shop.timezone
          >= pg_catalog.now() + interval '30 minutes'
        and (((p_booking_date + candidate.slot) at time zone shop.timezone)
          + pg_catalog.make_interval(mins => service.duration_minutes))
          <= ((p_booking_date + time '19:00') at time zone shop.timezone)
        and not exists (
          select 1
          from public.demo_appointments as appointment
          where appointment.barbershop_id = shop.id
            and appointment.status = 'confirmed'
            and appointment.starts_at
              < (((p_booking_date + candidate.slot) at time zone shop.timezone)
                + pg_catalog.make_interval(mins => service.duration_minutes))
            and appointment.ends_at
              > ((p_booking_date + candidate.slot) at time zone shop.timezone)
        )
    )
  order by candidate.slot;
$function$;

create or replace function public.create_demo_booking(
  p_service_id uuid,
  p_booking_date date,
  p_start_time time without time zone,
  p_customer_name text,
  p_customer_phone text,
  p_whatsapp_consent boolean,
  p_idempotency_key uuid
)
returns table (
  booking_id uuid,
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
  if p_idempotency_key is null then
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
    return query
      select existing_booking.id, service.name,
        existing_booking.starts_at, existing_booking.ends_at
      from public.services as service
      where service.id = existing_booking.service_id;
    return;
  end if;

  if p_customer_name is null
    or char_length(pg_catalog.btrim(p_customer_name)) not between 2 and 80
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
      demo_shop_id,
      p_service_id,
      pg_catalog.btrim(p_customer_name),
      p_customer_phone,
      p_whatsapp_consent,
      requested_start,
      requested_end
    )
    returning id, selected_service_name, requested_start, requested_end;
end;
$function$;

revoke all on function public.get_demo_availability(date, uuid)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.create_demo_booking(uuid, date, time, text, text, boolean, uuid)
  from public, anon, authenticated, digibarber_catalog_reader;
grant execute on function public.get_demo_availability(date, uuid)
  to digibarber_catalog_reader;
grant execute on function public.create_demo_booking(uuid, date, time, text, text, boolean, uuid)
  to digibarber_catalog_reader;
