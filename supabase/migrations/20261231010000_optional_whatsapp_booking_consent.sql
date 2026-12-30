begin;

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
  if p_whatsapp_consent is null then
    raise exception using errcode = '22023', message = 'invalid_booking';
  end if;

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
      p_customer_phone, true, p_idempotency_key, p_management_token_hash
    ) as created;

    if selected_booking_id is null then
      return;
    end if;

    update public.demo_appointments as appointment
    set status = case when manual_confirmation then 'pending' else 'confirmed' end,
        whatsapp_consent = p_whatsapp_consent
    where appointment.id = selected_booking_id
    returning appointment.status into selected_status;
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

create or replace function public.create_demo_team_booking_with_consent(
  p_email text,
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
  ends_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  created_booking_id uuid;
  created_service_id uuid;
  created_service_name text;
  created_barber_id uuid;
  created_barber_name text;
  created_starts_at timestamptz;
  created_ends_at timestamptz;
begin
  if p_whatsapp_consent is null then
    raise exception using errcode = '22023', message = 'invalid_booking';
  end if;

  select created.booking_id, created.service_id, created.service_name,
         created.barber_id, created.barber_name, created.starts_at, created.ends_at
  into created_booking_id, created_service_id, created_service_name,
       created_barber_id, created_barber_name, created_starts_at, created_ends_at
  from public.create_demo_team_booking(
    p_email, p_service_id, p_barber_id, p_booking_date, p_start_time,
    p_customer_name, p_customer_phone, true, p_idempotency_key, p_management_token_hash
  ) as created;

  if created_booking_id is null then
    return;
  end if;

  update public.demo_appointments as appointment
  set whatsapp_consent = p_whatsapp_consent
  where appointment.id = created_booking_id;

  return query
    select created_booking_id, created_service_id, created_service_name,
           created_barber_id, created_barber_name, created_starts_at, created_ends_at;
end;
$function$;

revoke all on function public.create_demo_booking_with_policy(uuid, uuid, date, time, text, text, boolean, uuid, bytea)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.create_demo_team_booking_with_consent(text, uuid, uuid, date, time, text, text, boolean, uuid, bytea)
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.create_demo_booking_with_policy(uuid, uuid, date, time, text, text, boolean, uuid, bytea)
  to digibarber_catalog_reader;
grant execute on function public.create_demo_team_booking_with_consent(text, uuid, uuid, date, time, text, text, boolean, uuid, bytea)
  to digibarber_catalog_reader;

commit;
