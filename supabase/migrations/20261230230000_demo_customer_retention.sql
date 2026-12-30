begin;

alter table public.demo_booking_policy
  add column if not exists customer_data_retention_days smallint
  check (customer_data_retention_days is null or customer_data_retention_days between 1 and 3650);

create index if not exists demo_team_booking_audit_booking_idx
  on public.demo_team_booking_audit (barbershop_id, booking_id)
  where booking_id is not null;

drop function if exists public.get_demo_booking_policy(text);

create function public.get_demo_booking_policy(p_email text)
returns table (
  minimum_notice_minutes integer,
  maximum_advance_days smallint,
  cancellation_cutoff_minutes integer,
  reschedule_cutoff_minutes integer,
  customer_data_retention_days smallint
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
           policy.reschedule_cutoff_minutes,
           policy.customer_data_retention_days
    from public.demo_booking_policy as policy
    where policy.barbershop_id = demo_shop_id;
end;
$function$;

create or replace function public.save_demo_booking_policy(
  p_email text,
  p_minimum_notice_minutes integer,
  p_maximum_advance_days smallint,
  p_cancellation_cutoff_minutes integer,
  p_reschedule_cutoff_minutes integer,
  p_customer_data_retention_days smallint
)
returns table (
  minimum_notice_minutes integer,
  maximum_advance_days smallint,
  cancellation_cutoff_minutes integer,
  reschedule_cutoff_minutes integer,
  customer_data_retention_days smallint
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
    or (p_customer_data_retention_days is not null
      and p_customer_data_retention_days not between 1 and 3650)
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
        customer_data_retention_days = p_customer_data_retention_days,
        updated_at = pg_catalog.now()
    where policy.barbershop_id = demo_shop_id
    returning policy.minimum_notice_minutes,
              policy.maximum_advance_days,
              policy.cancellation_cutoff_minutes,
              policy.reschedule_cutoff_minutes,
              policy.customer_data_retention_days;
end;
$function$;

create or replace function public.purge_expired_demo_customer_data()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  demo_shop_id uuid;
  retention_days smallint;
  delete_before timestamptz;
  deleted_bookings integer := 0;
begin
  if not pg_catalog.pg_try_advisory_xact_lock(
    pg_catalog.hashtext('digibarber-demo-customer-retention')::bigint
  ) then
    return 0;
  end if;

  select shop.id, policy.customer_data_retention_days
  into demo_shop_id, retention_days
  from public.barbershops as shop
  join public.demo_booking_policy as policy on policy.barbershop_id = shop.id
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1
  for update of policy;

  if demo_shop_id is null or retention_days is null then
    return 0;
  end if;

  delete_before := pg_catalog.now() - pg_catalog.make_interval(days => retention_days);

  delete from public.demo_team_booking_audit as event
  where event.barbershop_id = demo_shop_id
    and event.booking_id in (
      select appointment.id
      from public.demo_appointments as appointment
      where appointment.barbershop_id = demo_shop_id
        and appointment.ends_at < delete_before
    );

  delete from public.demo_appointments as appointment
  where appointment.barbershop_id = demo_shop_id
    and appointment.ends_at < delete_before;

  get diagnostics deleted_bookings = row_count;
  return deleted_bookings;
end;
$function$;

revoke all on function public.get_demo_booking_policy(text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.save_demo_booking_policy(text, integer, smallint, integer, integer, smallint)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.purge_expired_demo_customer_data()
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_booking_policy(text)
  to digibarber_catalog_reader;
grant execute on function public.save_demo_booking_policy(text, integer, smallint, integer, integer, smallint)
  to digibarber_catalog_reader;
grant execute on function public.purge_expired_demo_customer_data()
  to digibarber_catalog_reader;

commit;
