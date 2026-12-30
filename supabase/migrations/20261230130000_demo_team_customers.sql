begin;

create or replace function public.get_demo_team_customers(
  p_email text,
  p_search text default ''
)
returns table (
  customer_phone text,
  customer_name text,
  appointment_count bigint,
  last_booking_at timestamptz,
  next_booking_at timestamptz
)
language sql
security definer
set search_path = ''
as $function$
  with member_context as (
    select member.role, member.barber_id, member.barbershop_id
    from public.demo_barbershop_team_members as member
    join public.barbershops as shop on shop.id = member.barbershop_id
    where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
      and member.is_active
      and shop.slug = 'barbearia-exemplo'
      and shop.is_active
    limit 1
  ), search_context as (
    select pg_catalog.btrim(coalesce(p_search, '')) as search_text,
           pg_catalog.regexp_replace(coalesce(p_search, ''), '[^0-9]', '', 'g') as search_digits
  ), matching_customers as (
    select distinct appointment.customer_phone
    from member_context as member
    join public.demo_appointments as appointment
      on appointment.barbershop_id = member.barbershop_id
    cross join search_context as search
    where (member.role in ('owner', 'manager') or appointment.barber_id = member.barber_id)
      and (
        search.search_text = ''
        or appointment.customer_name ilike '%' || search.search_text || '%'
        or (search.search_digits <> '' and appointment.customer_phone like '%' || search.search_digits || '%')
      )
  ), scoped_bookings as (
    select appointment.customer_phone,
           appointment.customer_name,
           appointment.starts_at,
           pg_catalog.row_number() over (
             partition by appointment.customer_phone
             order by appointment.starts_at desc, appointment.created_at desc, appointment.id desc
           ) as latest_rank,
           pg_catalog.count(*) over (partition by appointment.customer_phone) as appointment_count,
           pg_catalog.max(appointment.starts_at) filter (
             where appointment.starts_at <= pg_catalog.now()
           ) over (partition by appointment.customer_phone) as last_booking_at,
           pg_catalog.min(appointment.starts_at) filter (
             where appointment.status = 'confirmed'
               and appointment.starts_at > pg_catalog.now()
           ) over (partition by appointment.customer_phone) as next_booking_at
    from member_context as member
    join public.demo_appointments as appointment
      on appointment.barbershop_id = member.barbershop_id
    join matching_customers as matching
      on matching.customer_phone = appointment.customer_phone
    where member.role in ('owner', 'manager') or appointment.barber_id = member.barber_id
  )
  select scoped.customer_phone,
         scoped.customer_name,
         scoped.appointment_count,
         scoped.last_booking_at,
         scoped.next_booking_at
  from scoped_bookings as scoped
  where scoped.latest_rank = 1
  order by case when scoped.next_booking_at is null then 1 else 0 end,
           scoped.next_booking_at asc nulls last,
           scoped.last_booking_at desc nulls last,
           scoped.customer_name
  limit 100;
$function$;

create or replace function public.get_demo_team_customer_history(
  p_email text,
  p_customer_phone text
)
returns table (
  booking_id uuid,
  service_name text,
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
  member_role text;
  member_barber_id uuid;
  demo_shop_id uuid;
begin
  if p_customer_phone is null or p_customer_phone !~ '^[0-9]{10,13}$' then
    raise exception using errcode = '22023', message = 'invalid_customer';
  end if;

  select member.role, member.barber_id, member.barbershop_id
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

  return query
    select appointment.id,
           service.name,
           barber.name,
           appointment.starts_at,
           appointment.ends_at,
           appointment.status
    from public.demo_appointments as appointment
    join public.services as service on service.id = appointment.service_id
    join public.barbers as barber on barber.id = appointment.barber_id
    where appointment.barbershop_id = demo_shop_id
      and appointment.customer_phone = p_customer_phone
      and (member_role in ('owner', 'manager') or appointment.barber_id = member_barber_id)
    order by appointment.starts_at desc, appointment.created_at desc, appointment.id desc
    limit 100;
end;
$function$;

revoke all on function public.get_demo_team_customers(text, text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.get_demo_team_customer_history(text, text)
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_team_customers(text, text)
  to digibarber_catalog_reader;
grant execute on function public.get_demo_team_customer_history(text, text)
  to digibarber_catalog_reader;

commit;
