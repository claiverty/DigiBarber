begin;

create table if not exists public.demo_schedule_blocks (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete cascade,
  barber_id uuid references public.barbers (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text not null check (reason in ('time_off', 'delay', 'meeting', 'maintenance', 'other')),
  note text not null default '' check (pg_catalog.char_length(note) <= 160),
  created_by_email text not null check (created_by_email = pg_catalog.lower(pg_catalog.btrim(created_by_email))),
  created_at timestamptz not null default pg_catalog.now(),
  check (ends_at > starts_at),
  check (ends_at - starts_at <= interval '14 days')
);

create index if not exists demo_schedule_blocks_window_idx
  on public.demo_schedule_blocks (barbershop_id, starts_at, ends_at);

alter table public.demo_schedule_blocks enable row level security;
revoke all on table public.demo_schedule_blocks
  from public, anon, authenticated, digibarber_catalog_reader;

create or replace function public.get_demo_team_blocks(
  p_email text,
  p_schedule_date date
)
returns table (
  block_id uuid,
  barber_id uuid,
  barber_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  reason text,
  note text
)
language sql
security definer
set search_path = ''
as $function$
  select block.id,
         block.barber_id,
         coalesce(barber.name, 'Todos os profissionais'),
         block.starts_at,
         block.ends_at,
         block.reason,
         block.note
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  join public.demo_schedule_blocks as block on block.barbershop_id = shop.id
  left join public.barbers as barber on barber.id = block.barber_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
    and block.starts_at < ((p_schedule_date + 1)::timestamp at time zone shop.timezone)
    and block.ends_at > (p_schedule_date::timestamp at time zone shop.timezone)
    and (
      member.role in ('owner', 'manager')
      or block.barber_id is null
      or block.barber_id = member.barber_id
    )
  order by block.starts_at, barber.name nulls first;
$function$;

create or replace function public.create_demo_team_block(
  p_email text,
  p_barber_id uuid,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_reason text,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  member_role text;
  member_barber_id uuid;
  demo_shop_id uuid;
  created_block_id uuid;
  normalized_note text := coalesce(pg_catalog.btrim(p_note), '');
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

  if member_role not in ('owner', 'manager', 'barber')
    or (member_role = 'barber' and (p_barber_id is null or member_barber_id is distinct from p_barber_id))
  then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  if p_barber_id is not null and not exists (
    select 1
    from public.barbers as barber
    where barber.id = p_barber_id
      and barber.barbershop_id = demo_shop_id
      and barber.is_active
  ) then
    raise exception using errcode = '22023', message = 'invalid_barber';
  end if;

  if p_starts_at is null
    or p_ends_at is null
    or p_starts_at <= pg_catalog.now()
    or p_starts_at > pg_catalog.now() + interval '60 days'
    or p_ends_at <= p_starts_at
    or p_ends_at - p_starts_at > interval '14 days'
    or p_reason is null
    or p_reason not in ('time_off', 'delay', 'meeting', 'maintenance', 'other')
    or pg_catalog.char_length(normalized_note) > 160
  then
    raise exception using errcode = '22023', message = 'invalid_schedule_block';
  end if;

  perform shop.id
  from public.barbershops as shop
  where shop.id = demo_shop_id
    and shop.is_active
  for update;

  if exists (
    select 1
    from public.demo_appointments as appointment
    where appointment.barbershop_id = demo_shop_id
      and appointment.status = 'confirmed'
      and (p_barber_id is null or appointment.barber_id = p_barber_id)
      and appointment.starts_at < p_ends_at
      and appointment.ends_at > p_starts_at
  ) then
    raise exception using errcode = 'P0001', message = 'block_conflicts_with_booking';
  end if;

  if exists (
    select 1
    from public.demo_schedule_blocks as block
    where block.barbershop_id = demo_shop_id
      and (p_barber_id is null or block.barber_id is null or block.barber_id = p_barber_id)
      and block.starts_at < p_ends_at
      and block.ends_at > p_starts_at
  ) then
    raise exception using errcode = 'P0001', message = 'block_overlap';
  end if;

  insert into public.demo_schedule_blocks (
    barbershop_id, barber_id, starts_at, ends_at, reason, note, created_by_email
  ) values (
    demo_shop_id, p_barber_id, p_starts_at, p_ends_at, p_reason, normalized_note,
    pg_catalog.lower(pg_catalog.btrim(p_email))
  )
  returning id into created_block_id;

  return created_block_id;
end;
$function$;

create or replace function public.delete_demo_team_block(
  p_email text,
  p_block_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  member_role text;
  member_barber_id uuid;
  demo_shop_id uuid;
  block_deleted boolean := false;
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

  if member_role not in ('owner', 'manager', 'barber') then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  perform shop.id
  from public.barbershops as shop
  where shop.id = demo_shop_id
    and shop.is_active
  for update;

  delete from public.demo_schedule_blocks as block
  where block.id = p_block_id
    and block.barbershop_id = demo_shop_id
    and (
      member_role in ('owner', 'manager')
      or block.barber_id = member_barber_id
    )
  returning true into block_deleted;

  return coalesce(block_deleted, false);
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
  order by available.slot;
$function$;

create or replace function public.prevent_demo_booking_during_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status <> 'confirmed' then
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

revoke all on function public.get_demo_team_blocks(text, date)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.create_demo_team_block(text, uuid, timestamptz, timestamptz, text, text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.delete_demo_team_block(text, uuid)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.get_demo_availability_with_blocks(date, uuid, uuid)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.prevent_demo_booking_during_block()
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_team_blocks(text, date)
  to digibarber_catalog_reader;
grant execute on function public.create_demo_team_block(text, uuid, timestamptz, timestamptz, text, text)
  to digibarber_catalog_reader;
grant execute on function public.delete_demo_team_block(text, uuid)
  to digibarber_catalog_reader;
grant execute on function public.get_demo_availability_with_blocks(date, uuid, uuid)
  to digibarber_catalog_reader;

drop trigger if exists demo_appointments_reject_schedule_blocks
  on public.demo_appointments;

create trigger demo_appointments_reject_schedule_blocks
before insert or update of barber_id, starts_at, ends_at, status
on public.demo_appointments
for each row
execute function public.prevent_demo_booking_during_block();

commit;
