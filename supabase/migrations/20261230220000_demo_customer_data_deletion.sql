begin;

alter table public.demo_team_booking_audit
  drop constraint if exists demo_team_booking_audit_action_check;

alter table public.demo_team_booking_audit
  add constraint demo_team_booking_audit_action_check
  check (action in ('created', 'updated', 'cancelled', 'customer_data_deleted'));

create or replace function public.delete_demo_team_customer_data(
  p_email text,
  p_customer_phone text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  actor_member_id uuid;
  member_role text;
  demo_shop_id uuid;
  deleted_bookings integer := 0;
begin
  if p_customer_phone is null or p_customer_phone !~ '^[0-9]{10,13}$' then
    raise exception using errcode = '22023', message = 'invalid_customer';
  end if;

  select member.id, member.role, member.barbershop_id
  into actor_member_id, member_role, demo_shop_id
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

  if not exists (
    select 1
    from public.demo_appointments as appointment
    where appointment.barbershop_id = demo_shop_id
      and appointment.customer_phone = p_customer_phone
  ) then
    return 0;
  end if;

  delete from public.demo_team_booking_audit as event
  where event.barbershop_id = demo_shop_id
    and event.booking_id in (
      select appointment.id
      from public.demo_appointments as appointment
      where appointment.barbershop_id = demo_shop_id
        and appointment.customer_phone = p_customer_phone
    );

  delete from public.demo_appointments as appointment
  where appointment.barbershop_id = demo_shop_id
    and appointment.customer_phone = p_customer_phone;

  get diagnostics deleted_bookings = row_count;

  insert into public.demo_team_booking_audit (
    barbershop_id,
    actor_member_id,
    action
  ) values (
    demo_shop_id,
    actor_member_id,
    'customer_data_deleted'
  );

  return deleted_bookings;
end;
$function$;

revoke all on function public.delete_demo_team_customer_data(text, text)
  from public, anon, authenticated, digibarber_catalog_reader;
grant execute on function public.delete_demo_team_customer_data(text, text)
  to digibarber_catalog_reader;

commit;
