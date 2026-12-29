begin;

create table if not exists public.demo_barbershop_team_members (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete cascade,
  email text not null check (email = pg_catalog.lower(pg_catalog.btrim(email))),
  role text not null check (role in ('owner', 'manager', 'barber')),
  barber_id uuid references public.barbers (id) on delete set null,
  is_active boolean not null default true,
  created_at timestamptz not null default pg_catalog.now(),
  unique (barbershop_id, email),
  check ((role = 'barber') = (barber_id is not null))
);

create index if not exists demo_barbershop_team_members_active_email_idx
  on public.demo_barbershop_team_members (email)
  where is_active;

alter table public.demo_barbershop_team_members enable row level security;
revoke all on table public.demo_barbershop_team_members
  from public, anon, authenticated, digibarber_catalog_reader;

create or replace function public.claim_demo_team_owner(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  demo_shop_id uuid;
begin
  if p_email is null or pg_catalog.length(pg_catalog.btrim(p_email)) > 254 then
    raise exception using errcode = '22023', message = 'invalid_team_email';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('digibarber-demo-team-owner'));

  if exists (
    select 1
    from public.demo_barbershop_team_members as member
    where member.role = 'owner'
  ) then
    return false;
  end if;

  select shop.id
  into demo_shop_id
  from public.barbershops as shop
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if demo_shop_id is null then
    return false;
  end if;

  insert into public.demo_barbershop_team_members (barbershop_id, email, role)
  values (demo_shop_id, pg_catalog.lower(pg_catalog.btrim(p_email)), 'owner')
  on conflict (barbershop_id, email) do nothing;

  return found;
end;
$function$;

create or replace function public.get_demo_team_member(p_email text)
returns table (role text, barber_id uuid)
language sql
security definer
set search_path = ''
as $function$
  select member.role, member.barber_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;
$function$;

create or replace function public.get_demo_team_schedule(
  p_email text,
  p_schedule_date date
)
returns table (
  booking_id uuid,
  customer_name text,
  customer_phone text,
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
  select appointment.id,
         appointment.customer_name,
         appointment.customer_phone,
         service.name,
         barber.id,
         barber.name,
         appointment.starts_at,
         appointment.ends_at,
         appointment.status
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  join public.demo_appointments as appointment on appointment.barbershop_id = shop.id
  join public.services as service on service.id = appointment.service_id
  join public.barbers as barber on barber.id = appointment.barber_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and appointment.starts_at >= (p_schedule_date::timestamp at time zone shop.timezone)
    and appointment.starts_at < ((p_schedule_date + 1)::timestamp at time zone shop.timezone)
    and (member.role in ('owner', 'manager') or member.barber_id = appointment.barber_id)
  order by appointment.starts_at, barber.sort_order, appointment.customer_name;
$function$;

create or replace function public.get_demo_team_staff(p_email text)
returns table (
  barber_id uuid,
  barber_name text,
  is_active boolean,
  weekday smallint,
  opens_at time without time zone,
  closes_at time without time zone
)
language sql
security definer
set search_path = ''
as $function$
  select barber.id,
         barber.name,
         barber.is_active,
         hours.weekday,
         hours.opens_at,
         hours.closes_at
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  join public.barbers as barber on barber.barbershop_id = shop.id
  left join public.barber_working_hours as hours on hours.barber_id = barber.id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and (member.role in ('owner', 'manager') or member.barber_id = barber.id)
  order by barber.sort_order, barber.name, hours.weekday, hours.opens_at;
$function$;

create or replace function public.replace_demo_barber_working_hours(
  p_email text,
  p_barber_id uuid,
  p_shifts jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  member_role text;
  member_barber_id uuid;
  selected_barber_id uuid;
  demo_shop_id uuid;
begin
  select member.role, member.barber_id, member.barbershop_id
  into member_role, member_barber_id, demo_shop_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if member_role is null then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  if member_role = 'barber' and member_barber_id is distinct from p_barber_id then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  if member_role not in ('owner', 'manager', 'barber') then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  select barber.id
  into selected_barber_id
  from public.barbers as barber
  where barber.id = p_barber_id
    and barber.barbershop_id = demo_shop_id;

  if selected_barber_id is null or p_shifts is null
    or pg_catalog.jsonb_typeof(p_shifts) is distinct from 'array'
    or pg_catalog.jsonb_array_length(p_shifts) > 14 then
    raise exception using errcode = '22023', message = 'invalid_working_hours';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_shifts) as item(value)
    where (item.value ->> 'weekday') !~ '^[1-7]$'
      or (item.value ->> 'opensAt') !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
      or (item.value ->> 'closesAt') !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
  ) then
    raise exception using errcode = '22023', message = 'invalid_working_hours';
  end if;

  if exists (
    with parsed as (
      select (item.value ->> 'weekday')::smallint as weekday,
             (item.value ->> 'opensAt')::time as opens_at,
             (item.value ->> 'closesAt')::time as closes_at
      from pg_catalog.jsonb_array_elements(p_shifts) as item(value)
    )
    select 1
    from parsed as first_shift
    join parsed as second_shift
      on first_shift.weekday = second_shift.weekday
     and (first_shift.opens_at, first_shift.closes_at)
       < (second_shift.opens_at, second_shift.closes_at)
    where first_shift.opens_at >= first_shift.closes_at
       or second_shift.opens_at >= second_shift.closes_at
       or (first_shift.opens_at < second_shift.closes_at
           and first_shift.closes_at > second_shift.opens_at)
  ) then
    raise exception using errcode = '22023', message = 'invalid_working_hours';
  end if;

  if exists (
    select (item.value ->> 'weekday')::smallint,
           (item.value ->> 'opensAt')::time
    from pg_catalog.jsonb_array_elements(p_shifts) as item(value)
    group by (item.value ->> 'weekday')::smallint,
             (item.value ->> 'opensAt')::time
    having pg_catalog.count(*) > 1
  ) then
    raise exception using errcode = '22023', message = 'invalid_working_hours';
  end if;

  if exists (
    select 1
    from pg_catalog.jsonb_array_elements(p_shifts) as item(value)
    where (item.value ->> 'opensAt')::time >= (item.value ->> 'closesAt')::time
  ) then
    raise exception using errcode = '22023', message = 'invalid_working_hours';
  end if;

  delete from public.barber_working_hours as hours
  where hours.barber_id = selected_barber_id;

  insert into public.barber_working_hours (barber_id, weekday, opens_at, closes_at)
  select selected_barber_id,
         (item.value ->> 'weekday')::smallint,
         (item.value ->> 'opensAt')::time,
         (item.value ->> 'closesAt')::time
  from pg_catalog.jsonb_array_elements(p_shifts) as item(value);

  return true;
end;
$function$;

create or replace function public.cancel_demo_team_booking(p_email text, p_booking_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  updated_booking_id uuid;
begin
  update public.demo_appointments as appointment
  set status = 'cancelled'
  from public.demo_barbershop_team_members as member,
       public.barbershops as shop
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.id = member.barbershop_id
    and shop.id = appointment.barbershop_id
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and appointment.id = p_booking_id
    and appointment.status = 'confirmed'
    and appointment.starts_at > pg_catalog.now()
    and (member.role in ('owner', 'manager') or member.barber_id = appointment.barber_id)
  returning appointment.id into updated_booking_id;

  return updated_booking_id is not null;
end;
$function$;

revoke all on function public.claim_demo_team_owner(text)
  from public, anon, authenticated;
revoke all on function public.get_demo_team_member(text)
  from public, anon, authenticated;
revoke all on function public.get_demo_team_schedule(text, date)
  from public, anon, authenticated;
revoke all on function public.get_demo_team_staff(text)
  from public, anon, authenticated;
revoke all on function public.replace_demo_barber_working_hours(text, uuid, jsonb)
  from public, anon, authenticated;
revoke all on function public.cancel_demo_team_booking(text, uuid)
  from public, anon, authenticated;

grant execute on function public.claim_demo_team_owner(text) to digibarber_catalog_reader;
grant execute on function public.get_demo_team_member(text) to digibarber_catalog_reader;
grant execute on function public.get_demo_team_schedule(text, date) to digibarber_catalog_reader;
grant execute on function public.get_demo_team_staff(text) to digibarber_catalog_reader;
grant execute on function public.replace_demo_barber_working_hours(text, uuid, jsonb)
  to digibarber_catalog_reader;
grant execute on function public.cancel_demo_team_booking(text, uuid)
  to digibarber_catalog_reader;

commit;
