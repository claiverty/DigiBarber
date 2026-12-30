begin;

create table if not exists public.demo_booking_policy (
  barbershop_id uuid primary key references public.barbershops (id) on delete cascade,
  minimum_notice_minutes integer not null default 30
    check (minimum_notice_minutes between 30 and 10080),
  maximum_advance_days smallint not null default 60
    check (maximum_advance_days between 1 and 60),
  cancellation_cutoff_minutes integer not null default 0
    check (cancellation_cutoff_minutes between 0 and 10080),
  reschedule_cutoff_minutes integer not null default 0
    check (reschedule_cutoff_minutes between 0 and 10080),
  updated_at timestamptz not null default pg_catalog.now()
);

alter table public.demo_booking_policy enable row level security;
revoke all on table public.demo_booking_policy
  from public, anon, authenticated, digibarber_catalog_reader;

insert into public.demo_booking_policy (barbershop_id)
select shop.id
from public.barbershops as shop
where shop.slug = 'barbearia-exemplo'
on conflict (barbershop_id) do nothing;

create or replace function public.get_demo_booking_policy(p_email text)
returns table (
  minimum_notice_minutes integer,
  maximum_advance_days smallint,
  cancellation_cutoff_minutes integer,
  reschedule_cutoff_minutes integer
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  demo_shop_id uuid;
begin
  select member.barbershop_id
  into demo_shop_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and member.role in ('owner', 'manager')
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if demo_shop_id is null then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  return query
    select policy.minimum_notice_minutes,
           policy.maximum_advance_days,
           policy.cancellation_cutoff_minutes,
           policy.reschedule_cutoff_minutes
    from public.demo_booking_policy as policy
    where policy.barbershop_id = demo_shop_id;
end;
$function$;

create or replace function public.save_demo_booking_policy(
  p_email text,
  p_minimum_notice_minutes integer,
  p_maximum_advance_days smallint,
  p_cancellation_cutoff_minutes integer,
  p_reschedule_cutoff_minutes integer
)
returns table (
  minimum_notice_minutes integer,
  maximum_advance_days smallint,
  cancellation_cutoff_minutes integer,
  reschedule_cutoff_minutes integer
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  demo_shop_id uuid;
begin
  if p_minimum_notice_minutes not between 30 and 10080
    or p_maximum_advance_days not between 1 and 60
    or p_cancellation_cutoff_minutes not between 0 and 10080
    or p_reschedule_cutoff_minutes not between 0 and 10080
  then
    raise exception using errcode = '22023', message = 'invalid_demo_booking_policy';
  end if;

  select member.barbershop_id
  into demo_shop_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and member.role in ('owner', 'manager')
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if demo_shop_id is null then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  return query
    update public.demo_booking_policy as policy
    set minimum_notice_minutes = p_minimum_notice_minutes,
        maximum_advance_days = p_maximum_advance_days,
        cancellation_cutoff_minutes = p_cancellation_cutoff_minutes,
        reschedule_cutoff_minutes = p_reschedule_cutoff_minutes,
        updated_at = pg_catalog.now()
    where policy.barbershop_id = demo_shop_id
    returning policy.minimum_notice_minutes,
              policy.maximum_advance_days,
              policy.cancellation_cutoff_minutes,
              policy.reschedule_cutoff_minutes;
end;
$function$;

create or replace function public.get_demo_availability(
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
  join public.demo_booking_policy as policy on policy.barbershop_id = shop.id
  join public.services as service on service.barbershop_id = shop.id
  join public.barbers as barber on barber.barbershop_id = shop.id
  join public.barber_services as assignment
    on assignment.barber_id = barber.id and assignment.service_id = service.id
  join public.barber_working_hours as hours on hours.barber_id = barber.id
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
    and p_booking_date <= (pg_catalog.now() at time zone shop.timezone)::date + policy.maximum_advance_days
    and candidate.local_start + pg_catalog.make_interval(mins => service.duration_minutes)
      <= p_booking_date + hours.closes_at
    and (candidate.local_start at time zone shop.timezone)
      >= pg_catalog.now() + pg_catalog.make_interval(mins => policy.minimum_notice_minutes)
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

create or replace function public.enforce_demo_booking_policy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  shop_timezone text;
  minimum_notice integer;
  maximum_advance smallint;
begin
  if tg_op = 'UPDATE' then
    if old.status is not distinct from new.status
      and old.starts_at is not distinct from new.starts_at
    then
      return new;
    end if;
  end if;

  if new.status <> 'confirmed' then
    return new;
  end if;

  select shop.timezone, policy.minimum_notice_minutes, policy.maximum_advance_days
  into shop_timezone, minimum_notice, maximum_advance
  from public.barbershops as shop
  join public.demo_booking_policy as policy on policy.barbershop_id = shop.id
  where shop.id = new.barbershop_id
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active;

  if shop_timezone is null then
    raise exception using errcode = 'P0001', message = 'booking_policy_unavailable';
  end if;

  if new.starts_at < pg_catalog.now() + pg_catalog.make_interval(mins => minimum_notice) then
    raise exception using errcode = 'P0001', message = 'booking_notice_too_short';
  end if;

  if (new.starts_at at time zone shop_timezone)::date
      > (pg_catalog.now() at time zone shop_timezone)::date + maximum_advance
  then
    raise exception using errcode = 'P0001', message = 'booking_horizon_exceeded';
  end if;

  return new;
end;
$function$;

revoke all on function public.enforce_demo_booking_policy()
  from public, anon, authenticated, digibarber_catalog_reader;

drop trigger if exists demo_appointments_enforce_booking_policy
  on public.demo_appointments;
create trigger demo_appointments_enforce_booking_policy
before insert or update of status, starts_at
on public.demo_appointments
for each row
execute function public.enforce_demo_booking_policy();

create or replace function public.cancel_demo_booking_with_policy(
  p_management_token_hash bytea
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
  selected_start timestamptz;
  cutoff_minutes integer;
begin
  if p_management_token_hash is null
    or pg_catalog.octet_length(p_management_token_hash) <> 32
  then
    raise exception using errcode = '22023', message = 'invalid_management_token';
  end if;

  select appointment.starts_at, policy.cancellation_cutoff_minutes
  into selected_start, cutoff_minutes
  from public.barbershops as shop
  join public.demo_appointments as appointment on appointment.barbershop_id = shop.id
  join public.demo_booking_policy as policy on policy.barbershop_id = shop.id
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and appointment.management_token_hash = p_management_token_hash
    and appointment.status = 'confirmed'
    and appointment.starts_at > pg_catalog.now()
  for update of appointment;

  if selected_start is null then
    raise exception using errcode = 'P0001', message = 'booking_unavailable';
  end if;

  if cutoff_minutes > 0
    and selected_start < pg_catalog.now() + pg_catalog.make_interval(mins => cutoff_minutes)
  then
    raise exception using errcode = 'P0001', message = 'cancellation_deadline_passed';
  end if;

  return query
    select booking.booking_id, booking.service_id, booking.service_name,
           booking.barber_id, booking.barber_name, booking.starts_at,
           booking.ends_at, booking.status
    from public.cancel_demo_booking(p_management_token_hash) as booking;
end;
$function$;

create or replace function public.reschedule_demo_booking_with_policy(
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
  selected_start timestamptz;
  cutoff_minutes integer;
begin
  if p_management_token_hash is null
    or pg_catalog.octet_length(p_management_token_hash) <> 32
    or p_booking_date is null
    or p_start_time is null
  then
    raise exception using errcode = '22023', message = 'invalid_booking';
  end if;

  select appointment.starts_at, policy.reschedule_cutoff_minutes
  into selected_start, cutoff_minutes
  from public.barbershops as shop
  join public.demo_appointments as appointment on appointment.barbershop_id = shop.id
  join public.demo_booking_policy as policy on policy.barbershop_id = shop.id
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and appointment.management_token_hash = p_management_token_hash
    and appointment.status = 'confirmed'
    and appointment.starts_at > pg_catalog.now()
  for update of appointment;

  if selected_start is null then
    raise exception using errcode = 'P0001', message = 'booking_unavailable';
  end if;

  if cutoff_minutes > 0
    and selected_start < pg_catalog.now() + pg_catalog.make_interval(mins => cutoff_minutes)
  then
    raise exception using errcode = 'P0001', message = 'reschedule_deadline_passed';
  end if;

  return query
    select booking.booking_id, booking.service_id, booking.service_name,
           booking.barber_id, booking.barber_name, booking.starts_at,
           booking.ends_at, booking.status
    from public.reschedule_demo_booking(
      p_management_token_hash,
      p_booking_date,
      p_start_time
    ) as booking;
end;
$function$;

revoke all on function public.get_demo_booking_policy(text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.save_demo_booking_policy(text, integer, smallint, integer, integer)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.cancel_demo_booking(bytea)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.reschedule_demo_booking(bytea, date, time without time zone)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.cancel_demo_booking_with_policy(bytea)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.reschedule_demo_booking_with_policy(bytea, date, time without time zone)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.get_demo_availability(date, uuid, uuid)
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_booking_policy(text)
  to digibarber_catalog_reader;
grant execute on function public.save_demo_booking_policy(text, integer, smallint, integer, integer)
  to digibarber_catalog_reader;
grant execute on function public.cancel_demo_booking_with_policy(bytea)
  to digibarber_catalog_reader;
grant execute on function public.reschedule_demo_booking_with_policy(bytea, date, time without time zone)
  to digibarber_catalog_reader;
grant execute on function public.get_demo_availability(date, uuid, uuid)
  to digibarber_catalog_reader;

commit;
