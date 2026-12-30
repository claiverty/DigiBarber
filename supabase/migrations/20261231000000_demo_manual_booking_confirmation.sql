begin;

alter table public.demo_booking_policy
  add column if not exists require_manual_confirmation boolean not null default false;

alter table public.demo_appointments
  drop constraint if exists demo_appointments_status_check;
alter table public.demo_appointments
  add constraint demo_appointments_status_check
  check (status in ('pending', 'confirmed', 'cancelled'));

drop index if exists public.demo_appointments_active_schedule_idx;
create index demo_appointments_active_schedule_idx
  on public.demo_appointments (barbershop_id, starts_at, ends_at)
  where status in ('pending', 'confirmed');

drop function if exists public.get_demo_booking_policy(text);
create function public.get_demo_booking_policy(p_email text)
returns table (
  minimum_notice_minutes integer,
  maximum_advance_days smallint,
  cancellation_cutoff_minutes integer,
  reschedule_cutoff_minutes integer,
  customer_data_retention_days smallint,
  require_manual_confirmation boolean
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
           policy.customer_data_retention_days,
           policy.require_manual_confirmation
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
  p_customer_data_retention_days smallint,
  p_require_manual_confirmation boolean
)
returns table (
  minimum_notice_minutes integer,
  maximum_advance_days smallint,
  cancellation_cutoff_minutes integer,
  reschedule_cutoff_minutes integer,
  customer_data_retention_days smallint,
  require_manual_confirmation boolean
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
    or p_require_manual_confirmation is null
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
        require_manual_confirmation = p_require_manual_confirmation,
        updated_at = pg_catalog.now()
    where policy.barbershop_id = demo_shop_id
    returning policy.minimum_notice_minutes,
              policy.maximum_advance_days,
              policy.cancellation_cutoff_minutes,
              policy.reschedule_cutoff_minutes,
              policy.customer_data_retention_days,
              policy.require_manual_confirmation;
end;
$function$;

create or replace function public.get_demo_availability_with_blocks(
  p_booking_date date,
  p_service_id uuid,
  p_barber_id uuid
)
returns table (slot time without time zone)
language sql
security definer
set search_path = ''
as $function$
  select available.slot
  from public.get_demo_availability(p_booking_date, p_service_id, p_barber_id) as available
  join public.services as service on service.id = p_service_id
  join public.barbers as barber on barber.id = p_barber_id and barber.is_active
  join public.barbershops as shop on shop.id = barber.barbershop_id and shop.is_active
  where not exists (
    select 1
    from public.demo_schedule_blocks as block
    where block.barbershop_id = shop.id
      and (block.barber_id is null or block.barber_id = barber.id)
      and block.starts_at < (
        ((p_booking_date + available.slot) at time zone shop.timezone)
        + pg_catalog.make_interval(mins => service.duration_minutes)
      )
      and block.ends_at > ((p_booking_date + available.slot) at time zone shop.timezone)
  )
    and not exists (
      select 1
      from public.demo_appointments as appointment
      where appointment.barber_id = barber.id
        and appointment.status = 'pending'
        and appointment.starts_at < (
          ((p_booking_date + available.slot) at time zone shop.timezone)
          + pg_catalog.make_interval(mins => service.duration_minutes)
        )
        and appointment.ends_at > ((p_booking_date + available.slot) at time zone shop.timezone)
    )
  order by available.slot;
$function$;

create or replace function public.prevent_demo_booking_overlap()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status not in ('pending', 'confirmed') then
    return new;
  end if;

  perform shop.id
  from public.barbershops as shop
  where shop.id = new.barbershop_id
    and shop.is_active
  for update;

  if exists (
    select 1
    from public.demo_appointments as appointment
    where appointment.barber_id = new.barber_id
      and appointment.id is distinct from new.id
      and appointment.status in ('pending', 'confirmed')
      and appointment.starts_at < new.ends_at
      and appointment.ends_at > new.starts_at
  ) then
    raise exception using errcode = 'P0001', message = 'slot_unavailable';
  end if;

  return new;
end;
$function$;

drop trigger if exists demo_appointments_prevent_overlap on public.demo_appointments;
create trigger demo_appointments_prevent_overlap
before insert or update of barber_id, starts_at, ends_at, status
on public.demo_appointments
for each row
execute function public.prevent_demo_booking_overlap();

create or replace function public.prevent_demo_booking_during_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status not in ('pending', 'confirmed') then
    return new;
  end if;

  perform shop.id
  from public.barbershops as shop
  where shop.id = new.barbershop_id
    and shop.is_active
  for update;

  if exists (
    select 1
    from public.demo_schedule_blocks as block
    where block.barbershop_id = new.barbershop_id
      and (block.barber_id is null or block.barber_id = new.barber_id)
      and block.starts_at < new.ends_at
      and block.ends_at > new.starts_at
  ) then
    raise exception using errcode = 'P0001', message = 'slot_unavailable';
  end if;

  return new;
end;
$function$;

create or replace function public.prevent_demo_block_over_pending_booking()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  perform shop.id
  from public.barbershops as shop
  where shop.id = new.barbershop_id
    and shop.is_active
  for update;

  if exists (
    select 1
    from public.demo_appointments as appointment
    where appointment.barbershop_id = new.barbershop_id
      and appointment.status = 'pending'
      and (new.barber_id is null or new.barber_id = appointment.barber_id)
      and appointment.starts_at < new.ends_at
      and appointment.ends_at > new.starts_at
  ) then
    raise exception using errcode = 'P0001', message = 'block_overlap';
  end if;

  return new;
end;
$function$;

drop trigger if exists demo_schedule_blocks_reject_pending_bookings on public.demo_schedule_blocks;
create trigger demo_schedule_blocks_reject_pending_bookings
before insert or update of barber_id, starts_at, ends_at
on public.demo_schedule_blocks
for each row
execute function public.prevent_demo_block_over_pending_booking();

create or replace function public.create_demo_booking_with_policy(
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
  ends_at timestamptz,
  status text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  demo_shop_id uuid;
  manual_confirmation boolean;
  selected_booking_id uuid;
  selected_service_id uuid;
  selected_starts_at timestamptz;
  selected_ends_at timestamptz;
  selected_status text;
begin
  select shop.id
  into demo_shop_id
  from public.barbershops as shop
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if demo_shop_id is null then
    raise exception using errcode = 'P0001', message = 'catalog_unavailable';
  end if;

  perform shop.id
  from public.barbershops as shop
  where shop.id = demo_shop_id and shop.is_active
  for update;

  select policy.require_manual_confirmation
  into manual_confirmation
  from public.demo_booking_policy as policy
  where policy.barbershop_id = demo_shop_id
  for share;

  select appointment.id, appointment.service_id, appointment.starts_at,
         appointment.ends_at, appointment.status
  into selected_booking_id, selected_service_id, selected_starts_at,
       selected_ends_at, selected_status
  from public.demo_appointments as appointment
  where appointment.idempotency_key = p_idempotency_key;

  if selected_booking_id is null then
    select created.booking_id, created.service_id, created.starts_at, created.ends_at
    into selected_booking_id, selected_service_id, selected_starts_at, selected_ends_at
    from public.create_demo_booking(
      p_service_id, p_barber_id, p_booking_date, p_start_time, p_customer_name,
      p_customer_phone, p_whatsapp_consent, p_idempotency_key, p_management_token_hash
    ) as created;

    if selected_booking_id is null then
      return;
    end if;

    if manual_confirmation then
      update public.demo_appointments as appointment
      set status = 'pending'
      where appointment.id = selected_booking_id
        and appointment.status = 'confirmed'
      returning appointment.status into selected_status;
    else
      selected_status := 'confirmed';
    end if;
  end if;

  return query
    select appointment.id, appointment.service_id, service.name,
           appointment.barber_id, barber.name, appointment.starts_at,
           appointment.ends_at, appointment.status
    from public.demo_appointments as appointment
    join public.services as service on service.id = appointment.service_id
    join public.barbers as barber on barber.id = appointment.barber_id
    where appointment.id = selected_booking_id;
end;
$function$;

create or replace function public.cancel_demo_booking_with_pending(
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
  demo_shop_id uuid;
  selected_booking_id uuid;
  selected_service_id uuid;
  selected_service_name text;
  selected_barber_id uuid;
  selected_barber_name text;
  selected_starts_at timestamptz;
  selected_ends_at timestamptz;
begin
  select shop.id
  into demo_shop_id
  from public.barbershops as shop
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1
  for update;

  if demo_shop_id is null then
    return;
  end if;

  select appointment.id, appointment.service_id, service.name,
         appointment.barber_id, barber.name, appointment.starts_at, appointment.ends_at
  into selected_booking_id, selected_service_id, selected_service_name,
       selected_barber_id, selected_barber_name, selected_starts_at, selected_ends_at
  from public.demo_appointments as appointment
  join public.barbershops as shop on shop.id = appointment.barbershop_id
  join public.services as service on service.id = appointment.service_id
  join public.barbers as barber on barber.id = appointment.barber_id
  where shop.slug = 'barbearia-exemplo'
    and shop.id = demo_shop_id
    and shop.is_active
    and appointment.management_token_hash = p_management_token_hash
    and appointment.status = 'pending'
    and appointment.starts_at > pg_catalog.now()
  for update of appointment;

  if selected_booking_id is not null then
    update public.demo_appointments as appointment
    set status = 'cancelled'
    where appointment.id = selected_booking_id
      and appointment.status = 'pending';
    return query select selected_booking_id, selected_service_id, selected_service_name,
        selected_barber_id, selected_barber_name, selected_starts_at, selected_ends_at,
        'cancelled'::text;
    return;
  end if;

  return query
    select * from public.cancel_demo_booking_with_policy(p_management_token_hash);
end;
$function$;

create or replace function public.cancel_demo_team_booking_with_pending(
  p_email text,
  p_booking_id uuid
)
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

  perform shop.id
  from public.barbershops as shop
  where shop.id = demo_shop_id
    and shop.is_active
  for update;

  update public.demo_appointments as appointment
  set status = 'cancelled'
  where appointment.barbershop_id = demo_shop_id
    and appointment.id = p_booking_id
    and appointment.status in ('pending', 'confirmed')
    and appointment.starts_at > pg_catalog.now()
    and (member_role in ('owner', 'manager') or member_barber_id = appointment.barber_id)
  returning appointment.id, appointment.starts_at
  into cancelled_booking_id, previous_starts_at;

  if cancelled_booking_id is null then
    return false;
  end if;

  insert into public.demo_team_booking_audit (
    barbershop_id, actor_member_id, booking_id, action, previous_starts_at
  ) values (
    demo_shop_id, actor_member_id, cancelled_booking_id, 'cancelled', previous_starts_at
  );

  return true;
end;
$function$;

create or replace function public.confirm_demo_team_booking(
  p_email text,
  p_booking_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_member_id uuid;
  demo_shop_id uuid;
  confirmed_booking_id uuid;
  booking_starts_at timestamptz;
begin
  select member.id, member.barbershop_id
  into actor_member_id, demo_shop_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and member.role in ('owner', 'manager')
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if actor_member_id is null then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  perform shop.id
  from public.barbershops as shop
  where shop.id = demo_shop_id
    and shop.is_active
  for update;

  update public.demo_appointments as appointment
  set status = 'confirmed'
  where appointment.barbershop_id = demo_shop_id
    and appointment.id = p_booking_id
    and appointment.status = 'pending'
    and appointment.starts_at > pg_catalog.now()
  returning appointment.id, appointment.starts_at
  into confirmed_booking_id, booking_starts_at;

  if confirmed_booking_id is null then
    return false;
  end if;

  insert into public.demo_team_booking_audit (
    barbershop_id, actor_member_id, booking_id, action, starts_at
  ) values (
    demo_shop_id, actor_member_id, confirmed_booking_id, 'confirmed', booking_starts_at
  );

  return true;
end;
$function$;

alter table public.demo_team_booking_audit
  drop constraint if exists demo_team_booking_audit_action_check;
alter table public.demo_team_booking_audit
  add constraint demo_team_booking_audit_action_check
  check (action in ('created', 'updated', 'cancelled', 'confirmed', 'customer_data_deleted'));

revoke all on function public.get_demo_booking_policy(text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.save_demo_booking_policy(text, integer, smallint, integer, integer, smallint, boolean)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.create_demo_booking_with_policy(uuid, uuid, date, time, text, text, boolean, uuid, bytea)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.cancel_demo_booking_with_pending(bytea)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.cancel_demo_team_booking_with_pending(text, uuid)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.confirm_demo_team_booking(text, uuid)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.prevent_demo_booking_overlap()
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.prevent_demo_block_over_pending_booking()
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_booking_policy(text)
  to digibarber_catalog_reader;
grant execute on function public.save_demo_booking_policy(text, integer, smallint, integer, integer, smallint, boolean)
  to digibarber_catalog_reader;
grant execute on function public.create_demo_booking_with_policy(uuid, uuid, date, time, text, text, boolean, uuid, bytea)
  to digibarber_catalog_reader;
grant execute on function public.cancel_demo_booking_with_pending(bytea)
  to digibarber_catalog_reader;
grant execute on function public.cancel_demo_team_booking_with_pending(text, uuid)
  to digibarber_catalog_reader;
grant execute on function public.confirm_demo_team_booking(text, uuid)
  to digibarber_catalog_reader;

commit;
