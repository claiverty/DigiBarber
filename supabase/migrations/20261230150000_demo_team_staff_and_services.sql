begin;

create table if not exists public.barber_services (
  barber_id uuid not null references public.barbers (id) on delete cascade,
  service_id uuid not null references public.services (id) on delete cascade,
  created_at timestamptz not null default pg_catalog.now(),
  primary key (barber_id, service_id)
);

create index if not exists barber_services_service_id_idx
  on public.barber_services (service_id, barber_id);

alter table public.barber_services enable row level security;
revoke all on table public.barber_services
  from public, anon, authenticated, digibarber_catalog_reader;

insert into public.barber_services (barber_id, service_id)
select barber.id, service.id
from public.barbers as barber
join public.services as service on service.barbershop_id = barber.barbershop_id
join public.barbershops as shop on shop.id = barber.barbershop_id
where shop.slug = 'barbearia-exemplo'
  and barber.is_active
  and service.is_active
on conflict (barber_id, service_id) do nothing;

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

create or replace function public.enforce_demo_barber_service_assignment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'UPDATE'
    and new.service_id is not distinct from old.service_id
    and new.barber_id is not distinct from old.barber_id
    and new.starts_at is not distinct from old.starts_at then
    return new;
  end if;

  if not exists (
    select 1
    from public.barber_services as assignment
    join public.services as service
      on service.id = assignment.service_id
     and service.barbershop_id = new.barbershop_id
     and service.is_active
    join public.barbers as barber
      on barber.id = assignment.barber_id
     and barber.barbershop_id = new.barbershop_id
     and barber.is_active
    where assignment.barber_id = new.barber_id
      and assignment.service_id = new.service_id
  ) then
    raise exception using errcode = 'P0001', message = 'service_unavailable_for_barber';
  end if;

  return new;
end;
$function$;

revoke all on function public.enforce_demo_barber_service_assignment()
  from public, anon, authenticated, digibarber_catalog_reader;

drop trigger if exists demo_appointments_require_barber_service
  on public.demo_appointments;
create trigger demo_appointments_require_barber_service
before insert or update of service_id, barber_id, starts_at
on public.demo_appointments
for each row
execute function public.enforce_demo_barber_service_assignment();

create or replace function public.get_demo_public_barbers()
returns table (
  barber_id uuid,
  barber_name text,
  service_ids uuid[]
)
language sql
security definer
set search_path = ''
as $function$
  select barber.id,
         barber.name,
         pg_catalog.array_agg(assignment.service_id order by assignment.service_id)
  from public.barbershops as shop
  join public.barbers as barber on barber.barbershop_id = shop.id
  join public.barber_services as assignment on assignment.barber_id = barber.id
  join public.services as service
    on service.id = assignment.service_id
   and service.barbershop_id = shop.id
   and service.is_active
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and barber.is_active
  group by barber.id
  order by barber.sort_order, barber.name;
$function$;

create or replace function public.get_demo_team_staff_management(p_email text)
returns table (
  barber_id uuid,
  barber_name text,
  is_active boolean,
  login_email text,
  panel_access_active boolean,
  service_ids uuid[]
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
    select barber.id,
           barber.name,
           barber.is_active,
           access.email,
           coalesce(access.is_active, false),
           coalesce(
             pg_catalog.array_agg(assignment.service_id order by assignment.service_id)
               filter (where service.is_active),
             array[]::uuid[]
           )
    from public.barbers as barber
    left join lateral (
      select team_member.email, team_member.is_active
      from public.demo_barbershop_team_members as team_member
      where team_member.barbershop_id = demo_shop_id
        and team_member.role = 'barber'
        and team_member.barber_id = barber.id
      order by team_member.created_at desc
      limit 1
    ) as access on true
    left join public.barber_services as assignment on assignment.barber_id = barber.id
    left join public.services as service
      on service.id = assignment.service_id and service.barbershop_id = demo_shop_id
    where barber.barbershop_id = demo_shop_id
    group by barber.id, access.email, access.is_active
    order by barber.sort_order, barber.name;
end;
$function$;

create or replace function public.save_demo_team_staff(
  p_email text,
  p_barber_id uuid,
  p_name text,
  p_login_email text,
  p_is_active boolean,
  p_service_ids uuid[]
)
returns table (
  barber_id uuid,
  barber_name text,
  is_active boolean,
  login_email text,
  panel_access_active boolean,
  service_ids uuid[]
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  demo_shop_id uuid;
  selected_barber_id uuid;
  normalized_email text;
  active_service_count integer;
begin
  normalized_email := nullif(pg_catalog.lower(pg_catalog.btrim(coalesce(p_login_email, ''))), '');

  if p_name is null
    or pg_catalog.char_length(pg_catalog.btrim(p_name)) not between 2 and 80
    or p_name ~ '[[:cntrl:]]'
    or p_is_active is null
    or p_service_ids is null
    or pg_catalog.cardinality(p_service_ids) > 100
    or (normalized_email is not null and (
      pg_catalog.char_length(normalized_email) > 254
      or normalized_email ~ '[[:cntrl:]]'
      or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    ))
  then
    raise exception using errcode = '22023', message = 'invalid_team_staff';
  end if;

  if pg_catalog.cardinality(p_service_ids) <> (
    select pg_catalog.count(distinct requested.service_id)
    from pg_catalog.unnest(p_service_ids) as requested(service_id)
  ) then
    raise exception using errcode = '22023', message = 'invalid_team_staff';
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

  perform shop.id
  from public.barbershops as shop
  where shop.id = demo_shop_id and shop.is_active
  for update;

  select pg_catalog.count(distinct service.id)::integer
  into active_service_count
  from public.services as service
  where service.barbershop_id = demo_shop_id
    and service.is_active
    and service.id = any(p_service_ids);

  if active_service_count <> pg_catalog.cardinality(p_service_ids)
    or (p_is_active and active_service_count = 0)
  then
    raise exception using errcode = '22023', message = 'invalid_team_staff';
  end if;

  if p_barber_id is null then
    if (select pg_catalog.count(*) from public.barbers as barber
        where barber.barbershop_id = demo_shop_id) >= 50 then
      raise exception using errcode = 'P0001', message = 'team_staff_limit';
    end if;

    insert into public.barbers as barber_row (
      barbershop_id, name, sort_order, is_active
    )
    values (
      demo_shop_id,
      pg_catalog.btrim(p_name),
      coalesce((
        select pg_catalog.max(barber.sort_order) + 1
        from public.barbers as barber
        where barber.barbershop_id = demo_shop_id
      ), 0)::smallint,
      p_is_active
    )
    returning barber_row.id into selected_barber_id;
  else
    update public.barbers as barber
    set name = pg_catalog.btrim(p_name),
        is_active = p_is_active
    where barber.id = p_barber_id
      and barber.barbershop_id = demo_shop_id
    returning barber.id into selected_barber_id;

    if selected_barber_id is null then
      raise exception using errcode = 'P0002', message = 'team_staff_not_found';
    end if;
  end if;

  if normalized_email is not null and exists (
    select 1
    from public.demo_barbershop_team_members as team_member
    where team_member.barbershop_id = demo_shop_id
      and team_member.email = normalized_email
      and (team_member.role <> 'barber' or team_member.barber_id is distinct from selected_barber_id)
  ) then
    raise exception using errcode = '23505', message = 'team_email_already_assigned';
  end if;

  delete from public.demo_barbershop_team_members as team_member
  where team_member.barbershop_id = demo_shop_id
    and team_member.role = 'barber'
    and team_member.barber_id = selected_barber_id
    and (normalized_email is null or team_member.email <> normalized_email);

  if normalized_email is not null then
    insert into public.demo_barbershop_team_members (
      barbershop_id, email, role, barber_id, is_active
    )
    values (demo_shop_id, normalized_email, 'barber', selected_barber_id, p_is_active)
    on conflict (barbershop_id, email) do update
      set role = 'barber',
          barber_id = excluded.barber_id,
          is_active = excluded.is_active;
  end if;

  delete from public.barber_services as assignment
  using public.services as service
  where assignment.barber_id = selected_barber_id
    and service.id = assignment.service_id
    and service.barbershop_id = demo_shop_id
    and service.is_active;

  insert into public.barber_services (barber_id, service_id)
  select selected_barber_id, service.id
  from public.services as service
  where service.barbershop_id = demo_shop_id
    and service.is_active
    and service.id = any(p_service_ids)
  on conflict (barber_id, service_id) do nothing;

  return query
    select barber.id,
           barber.name,
           barber.is_active,
           access.email,
           coalesce(access.is_active, false),
           coalesce(
             pg_catalog.array_agg(assignment.service_id order by assignment.service_id)
               filter (where service.is_active),
             array[]::uuid[]
           )
    from public.barbers as barber
    left join lateral (
      select team_member.email, team_member.is_active
      from public.demo_barbershop_team_members as team_member
      where team_member.barbershop_id = demo_shop_id
        and team_member.role = 'barber'
        and team_member.barber_id = selected_barber_id
      order by team_member.created_at desc
      limit 1
    ) as access on true
    left join public.barber_services as assignment on assignment.barber_id = barber.id
    left join public.services as service
      on service.id = assignment.service_id and service.barbershop_id = demo_shop_id
    where barber.id = selected_barber_id
    group by barber.id, access.email, access.is_active;
end;
$function$;

revoke all on function public.get_demo_availability(date, uuid, uuid)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.get_demo_team_staff_management(text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.save_demo_team_staff(text, uuid, text, text, boolean, uuid[])
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.get_demo_public_barbers()
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_availability(date, uuid, uuid)
  to digibarber_catalog_reader;
grant execute on function public.get_demo_team_staff_management(text)
  to digibarber_catalog_reader;
grant execute on function public.save_demo_team_staff(text, uuid, text, text, boolean, uuid[])
  to digibarber_catalog_reader;
grant execute on function public.get_demo_public_barbers()
  to digibarber_catalog_reader;

commit;
