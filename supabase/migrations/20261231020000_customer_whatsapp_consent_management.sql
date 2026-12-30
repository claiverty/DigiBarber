begin;

create function public.get_demo_booking_with_consent(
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
  status text,
  whatsapp_consent boolean
)
language sql
stable
security definer
set search_path = ''
as $function$
  select appointment.id, appointment.service_id, service.name,
    appointment.barber_id, barber.name, appointment.starts_at, appointment.ends_at,
    appointment.status, appointment.whatsapp_consent
  from public.demo_appointments as appointment
  join public.barbershops as shop on shop.id = appointment.barbershop_id
  join public.services as service on service.id = appointment.service_id
  join public.barbers as barber on barber.id = appointment.barber_id
  where shop.slug = 'barbearia-exemplo'
    and appointment.management_token_hash = p_management_token_hash
    and pg_catalog.octet_length(p_management_token_hash) = 32;
$function$;

create function public.update_demo_booking_whatsapp_consent(
  p_management_token_hash bytea,
  p_whatsapp_consent boolean
)
returns table (
  booking_id uuid,
  service_id uuid,
  service_name text,
  barber_id uuid,
  barber_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text,
  whatsapp_consent boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_management_token_hash is null
    or pg_catalog.octet_length(p_management_token_hash) <> 32
    or p_whatsapp_consent is null
  then
    raise exception using errcode = '22023', message = 'invalid_booking';
  end if;

  return query
  update public.demo_appointments as appointment
  set whatsapp_consent = p_whatsapp_consent
  from public.barbershops as shop,
       public.services as service,
       public.barbers as barber
  where shop.id = appointment.barbershop_id
    and service.id = appointment.service_id
    and barber.id = appointment.barber_id
    and shop.slug = 'barbearia-exemplo'
    and appointment.management_token_hash = p_management_token_hash
    and appointment.status in ('pending', 'confirmed')
    and appointment.starts_at > pg_catalog.now()
  returning appointment.id, appointment.service_id, service.name,
    appointment.barber_id, barber.name, appointment.starts_at, appointment.ends_at,
    appointment.status, appointment.whatsapp_consent;
end;
$function$;

revoke all on function public.get_demo_booking_with_consent(bytea)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.update_demo_booking_whatsapp_consent(bytea, boolean)
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_booking_with_consent(bytea)
  to digibarber_catalog_reader;
grant execute on function public.update_demo_booking_whatsapp_consent(bytea, boolean)
  to digibarber_catalog_reader;

commit;
