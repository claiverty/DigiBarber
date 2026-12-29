begin;

create table if not exists public.barbers (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete cascade,
  name text not null check (pg_catalog.char_length(pg_catalog.btrim(name)) between 2 and 80),
  sort_order smallint not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default pg_catalog.now(),
  unique (barbershop_id, name)
);

create index if not exists barbers_active_catalog_idx
  on public.barbers (barbershop_id, sort_order, name)
  where is_active;

alter table public.barbers enable row level security;
revoke all on table public.barbers from public, anon, authenticated, digibarber_catalog_reader;
grant select on table public.barbers to digibarber_catalog_reader;

drop policy if exists "Catalog reader can read active barbers" on public.barbers;
create policy "Catalog reader can read active barbers"
  on public.barbers
  for select
  to digibarber_catalog_reader
  using (
    is_active
    and exists (
      select 1
      from public.barbershops as shop
      where shop.id = barbers.barbershop_id
        and shop.is_active
    )
  );

create table if not exists public.barber_working_hours (
  id uuid primary key default gen_random_uuid(),
  barber_id uuid not null references public.barbers (id) on delete cascade,
  weekday smallint not null check (weekday between 1 and 7),
  opens_at time without time zone not null,
  closes_at time without time zone not null,
  created_at timestamptz not null default pg_catalog.now(),
  check (closes_at > opens_at),
  unique (barber_id, weekday, opens_at)
);

create index if not exists barber_working_hours_lookup_idx
  on public.barber_working_hours (barber_id, weekday, opens_at);

alter table public.barber_working_hours enable row level security;
revoke all on table public.barber_working_hours
  from public, anon, authenticated, digibarber_catalog_reader;

insert into public.barbers (barbershop_id, name, sort_order, is_active)
select shop.id, staff.name, staff.sort_order, true
from public.barbershops as shop
cross join (values ('Lucas', 1), ('André', 2)) as staff(name, sort_order)
where shop.slug = 'barbearia-exemplo'
on conflict (barbershop_id, name) do nothing;

insert into public.barber_working_hours (barber_id, weekday, opens_at, closes_at)
select barber.id, weekday.value, shift.opens_at, shift.closes_at
from public.barbers as barber
join public.barbershops as shop on shop.id = barber.barbershop_id
cross join (values (2::smallint), (3::smallint), (4::smallint), (5::smallint), (6::smallint)) as weekday(value)
cross join (values
  (time '09:30', time '12:00'),
  (time '13:30', time '19:00')
) as shift(opens_at, closes_at)
where shop.slug = 'barbearia-exemplo'
on conflict (barber_id, weekday, opens_at) do nothing;

alter table public.demo_appointments
  add column if not exists barber_id uuid references public.barbers (id);

update public.demo_appointments as appointment
set barber_id = (
  select barber.id
  from public.barbers as barber
  where barber.barbershop_id = appointment.barbershop_id
  order by barber.sort_order, barber.name
  limit 1
)
where appointment.barber_id is null;

alter table public.demo_appointments
  alter column barber_id set not null;

create index if not exists demo_appointments_active_barber_schedule_idx
  on public.demo_appointments (barber_id, starts_at, ends_at)
  where status = 'confirmed';

drop function if exists public.get_demo_availability(date, uuid);
drop function if exists public.get_demo_availability(date, uuid, uuid);
drop function if exists public.create_demo_booking(
  uuid, date, time without time zone, text, text, boolean, uuid, bytea
);
drop function if exists public.create_demo_booking(
  uuid, uuid, date, time without time zone, text, text, boolean, uuid, bytea
);
drop function if exists public.get_demo_booking(bytea);
drop function if exists public.cancel_demo_booking(bytea);
drop function if exists public.reschedule_demo_booking(bytea, date, time without time zone);

create function public.get_demo_availability(
  p_booking_date date,
  p_service_id uuid,
  p_barber_id uuid
)
returns table (slot time without time zone)
language sql
security definer
set search_path = ''
as $function$
  select candidate.local_start::time
  from public.barbershops as shop
  join public.services as service
    on service.barbershop_id = shop.id
  join public.barbers as barber
    on barber.barbershop_id = shop.id
  join public.barber_working_hours as hours
    on hours.barber_id = barber.id
  cross join lateral pg_catalog.generate_series(
    p_booking_date + hours.opens_at,
    p_booking_date + hours.closes_at - interval '30 minutes',
    interval '30 minutes'
  ) as candidate(local_start)
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and shop.timezone = 'America/Sao_Paulo'
    and service.id = p_service_id
    and service.is_active
    and barber.id = p_barber_id
    and barber.is_active
    and hours.weekday = pg_catalog.date_part('isodow', p_booking_date)::smallint
    and p_booking_date >= (pg_catalog.now() at time zone shop.timezone)::date
    and p_booking_date <= (pg_catalog.now() at time zone shop.timezone)::date + 60
    and candidate.local_start + pg_catalog.make_interval(mins => service.duration_minutes)
      <= p_booking_date + hours.closes_at
    and (candidate.local_start at time zone shop.timezone) >= pg_catalog.now() + interval '30 minutes'
    and not exists (
      select 1
      from public.demo_appointments as appointment
      where appointment.barber_id = barber.id
        and appointment.status = 'confirmed'
        and appointment.starts_at
          < ((candidate.local_start at time zone shop.timezone)
            + pg_catalog.make_interval(mins => service.duration_minutes))
        and appointment.ends_at > (candidate.local_start at time zone shop.timezone)
    )
  order by candidate.local_start;
$function$;

create function public.create_demo_booking(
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
  demo_shop_id uuid;
  selected_service_name text;
  selected_service_duration integer;
  selected_barber_name text;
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
        existing_booking.barber_id, barber.name, existing_booking.starts_at, existing_booking.ends_at
      from public.services as service
      join public.barbers as barber on barber.id = existing_booking.barber_id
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
  into selected_service_name, selected_service_duration
  from public.services as service
  where service.id = p_service_id
    and service.barbershop_id = demo_shop_id
    and service.is_active;

  if selected_service_name is null then
    raise exception using errcode = '22023', message = 'invalid_service';
  end if;

  select barber.name
  into selected_barber_name
  from public.barbers as barber
  where barber.id = p_barber_id
    and barber.barbershop_id = demo_shop_id
    and barber.is_active;

  if selected_barber_name is null then
    raise exception using errcode = '22023', message = 'invalid_barber';
  end if;

  if p_booking_date < (pg_catalog.now() at time zone 'America/Sao_Paulo')::date
    or p_booking_date > (pg_catalog.now() at time zone 'America/Sao_Paulo')::date + 60
  then
    raise exception using errcode = '22023', message = 'invalid_slot';
  end if;

  requested_start := (p_booking_date + p_start_time) at time zone 'America/Sao_Paulo';
  requested_end := requested_start + pg_catalog.make_interval(mins => selected_service_duration);

  if requested_start < pg_catalog.now() + interval '30 minutes'
    or not exists (
      select 1
      from public.barber_working_hours as hours
      where hours.barber_id = p_barber_id
        and hours.weekday = pg_catalog.date_part('isodow', p_booking_date)::smallint
        and p_start_time >= hours.opens_at
        and pg_catalog.mod(
          pg_catalog.date_part('epoch', p_start_time - hours.opens_at)::integer,
          1800
        ) = 0
        and requested_end <= ((p_booking_date + hours.closes_at) at time zone 'America/Sao_Paulo')
    )
  then
    raise exception using errcode = 'P0001', message = 'slot_unavailable';
  end if;

  if exists (
    select 1
    from public.demo_appointments as appointment
    where appointment.barber_id = p_barber_id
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
      barber_id,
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
      p_barber_id,
      pg_catalog.btrim(p_customer_name),
      p_customer_phone,
      p_whatsapp_consent,
      requested_start,
      requested_end
    )
    returning id, p_service_id, selected_service_name, p_barber_id, selected_barber_name,
      requested_start, requested_end;
end;
$function$;

create function public.get_demo_booking(p_management_token_hash bytea)
returns table (
  booking_id uuid,
  service_id uuid,
  service_name text,
  barber_id uuid,
  barber_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text
)
language sql
security definer
set search_path = ''
as $function$
  select appointment.id, appointment.service_id, service.name,
    appointment.barber_id, barber.name, appointment.starts_at, appointment.ends_at,
    appointment.status
  from public.demo_appointments as appointment
  join public.barbershops as shop on shop.id = appointment.barbershop_id
  join public.services as service on service.id = appointment.service_id
  join public.barbers as barber on barber.id = appointment.barber_id
  where shop.slug = 'barbearia-exemplo'
    and appointment.management_token_hash = p_management_token_hash
    and pg_catalog.octet_length(p_management_token_hash) = 32;
$function$;

create function public.cancel_demo_booking(p_management_token_hash bytea)
returns table (
  booking_id uuid,
  service_id uuid,
  service_name text,
  barber_id uuid,
  barber_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  selected_booking_id uuid;
  selected_service_id uuid;
  selected_service_name text;
  selected_barber_id uuid;
  selected_barber_name text;
begin
  if p_management_token_hash is null
    or pg_catalog.octet_length(p_management_token_hash) <> 32
  then
    raise exception using errcode = '22023', message = 'invalid_management_token';
  end if;

  select appointment.id, appointment.service_id, service.name,
    appointment.barber_id, barber.name
  into selected_booking_id, selected_service_id, selected_service_name,
    selected_barber_id, selected_barber_name
  from public.barbershops as shop
  join public.demo_appointments as appointment on appointment.barbershop_id = shop.id
  join public.services as service on service.id = appointment.service_id
  join public.barbers as barber on barber.id = appointment.barber_id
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
      selected_barber_id, selected_barber_name, appointment.starts_at,
      appointment.ends_at, appointment.status;
end;
$function$;

create function public.reschedule_demo_booking(
  p_management_token_hash bytea,
  p_booking_date date,
  p_start_time time without time zone
)
returns table (
  booking_id uuid,
  service_id uuid,
  service_name text,
  barber_id uuid,
  barber_name text,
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
  selected_barber_id uuid;
  selected_barber_name text;
  selected_service_duration integer;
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

  select shop.id, appointment.id, appointment.service_id, service.name,
    appointment.barber_id, barber.name, service.duration_minutes
  into demo_shop_id, selected_booking_id, selected_service_id, selected_service_name,
    selected_barber_id, selected_barber_name, selected_service_duration
  from public.barbershops as shop
  join public.demo_appointments as appointment on appointment.barbershop_id = shop.id
  join public.services as service on service.id = appointment.service_id
  join public.barbers as barber on barber.id = appointment.barber_id
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and shop.timezone = 'America/Sao_Paulo'
    and appointment.management_token_hash = p_management_token_hash
    and appointment.status = 'confirmed'
    and appointment.starts_at > pg_catalog.now()
    and service.is_active
    and barber.is_active
  for update of shop, appointment;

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

  if requested_start < pg_catalog.now() + interval '30 minutes'
    or not exists (
      select 1
      from public.barber_working_hours as hours
      where hours.barber_id = selected_barber_id
        and hours.weekday = pg_catalog.date_part('isodow', p_booking_date)::smallint
        and p_start_time >= hours.opens_at
        and requested_end <= ((p_booking_date + hours.closes_at) at time zone 'America/Sao_Paulo')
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
      selected_barber_id, selected_barber_name, appointment.starts_at,
      appointment.ends_at, appointment.status;
end;
$function$;

revoke all on function public.get_demo_availability(date, uuid, uuid)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.create_demo_booking(
  uuid, uuid, date, time without time zone, text, text, boolean, uuid, bytea
) from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.get_demo_booking(bytea)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.cancel_demo_booking(bytea)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.reschedule_demo_booking(bytea, date, time without time zone)
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_availability(date, uuid, uuid)
  to digibarber_catalog_reader;
grant execute on function public.create_demo_booking(
  uuid, uuid, date, time without time zone, text, text, boolean, uuid, bytea
) to digibarber_catalog_reader;
grant execute on function public.get_demo_booking(bytea)
  to digibarber_catalog_reader;
grant execute on function public.cancel_demo_booking(bytea)
  to digibarber_catalog_reader;
grant execute on function public.reschedule_demo_booking(bytea, date, time without time zone)
  to digibarber_catalog_reader;

commit;
