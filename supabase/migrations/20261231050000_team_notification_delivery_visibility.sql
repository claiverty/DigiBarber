begin;

drop function if exists public.get_demo_team_schedule(text, date);

create function public.get_demo_team_schedule(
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
  status text,
  whatsapp_consent boolean,
  whatsapp_notifications jsonb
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
         appointment.status,
         appointment.whatsapp_consent,
         coalesce((
           select pg_catalog.jsonb_object_agg(
             notification.notification_type,
             pg_catalog.jsonb_build_object(
               'queueStatus', notification.status,
               'deliveryStatus', notification.delivery_status
             )
           )
           from public.demo_booking_notifications as notification
           where notification.appointment_id = appointment.id
         ), '{}'::jsonb)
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

revoke all on function public.get_demo_team_schedule(text, date)
  from public, anon, authenticated, digibarber_catalog_reader;
grant execute on function public.get_demo_team_schedule(text, date)
  to digibarber_catalog_reader;

commit;
