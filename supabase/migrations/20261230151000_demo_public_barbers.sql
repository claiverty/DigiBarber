begin;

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

revoke all on function public.get_demo_public_barbers()
  from public, anon, authenticated, digibarber_catalog_reader;
grant execute on function public.get_demo_public_barbers()
  to digibarber_catalog_reader;

commit;
