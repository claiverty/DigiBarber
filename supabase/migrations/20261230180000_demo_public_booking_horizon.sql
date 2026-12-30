begin;

create or replace function public.get_demo_public_booking_horizon()
returns smallint
language sql
security definer
set search_path = ''
as $function$
  select policy.maximum_advance_days
  from public.barbershops as shop
  join public.demo_booking_policy as policy on policy.barbershop_id = shop.id
  where shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;
$function$;

revoke all on function public.get_demo_public_booking_horizon()
  from public, anon, authenticated, digibarber_catalog_reader;
grant execute on function public.get_demo_public_booking_horizon()
  to digibarber_catalog_reader;

commit;
