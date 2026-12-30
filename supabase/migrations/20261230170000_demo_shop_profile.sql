begin;

alter table public.barbershops
  add column if not exists public_address text not null default '',
  add column if not exists public_phone text not null default '',
  add column if not exists booking_instructions text not null default '';

alter table public.barbershops
  add constraint barbershops_public_address_length
    check (pg_catalog.char_length(public_address) <= 180),
  add constraint barbershops_public_phone_format
    check (public_phone = '' or public_phone ~ '^[0-9]{10,15}$'),
  add constraint barbershops_booking_instructions_length
    check (pg_catalog.char_length(booking_instructions) <= 280);

create or replace function public.get_demo_shop_profile(p_email text)
returns table (
  shop_name text,
  city text,
  neighborhood text,
  public_address text,
  public_phone text,
  booking_instructions text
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
    select shop.name,
           shop.city,
           shop.neighborhood,
           shop.public_address,
           shop.public_phone,
           shop.booking_instructions
    from public.barbershops as shop
    where shop.id = demo_shop_id;
end;
$function$;

create or replace function public.save_demo_shop_profile(
  p_email text,
  p_name text,
  p_city text,
  p_neighborhood text,
  p_public_address text,
  p_public_phone text,
  p_booking_instructions text
)
returns table (
  shop_name text,
  city text,
  neighborhood text,
  public_address text,
  public_phone text,
  booking_instructions text
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  demo_shop_id uuid;
  normalized_name text;
  normalized_city text;
  normalized_neighborhood text;
  normalized_address text;
  normalized_phone text;
  normalized_instructions text;
begin
  normalized_name := pg_catalog.btrim(coalesce(p_name, ''));
  normalized_city := nullif(pg_catalog.btrim(coalesce(p_city, '')), '');
  normalized_neighborhood := nullif(pg_catalog.btrim(coalesce(p_neighborhood, '')), '');
  normalized_address := pg_catalog.btrim(coalesce(p_public_address, ''));
  normalized_phone := pg_catalog.regexp_replace(coalesce(p_public_phone, ''), '[^0-9]', '', 'g');
  normalized_instructions := pg_catalog.btrim(coalesce(p_booking_instructions, ''));

  if pg_catalog.char_length(normalized_name) not between 2 and 80
    or normalized_name ~ '[[:cntrl:]]'
    or (normalized_city is not null and (pg_catalog.char_length(normalized_city) > 80 or normalized_city ~ '[[:cntrl:]]'))
    or (normalized_neighborhood is not null and (pg_catalog.char_length(normalized_neighborhood) > 80 or normalized_neighborhood ~ '[[:cntrl:]]'))
    or pg_catalog.char_length(normalized_address) > 180
    or normalized_address ~ '[[:cntrl:]]'
    or (normalized_phone <> '' and pg_catalog.char_length(normalized_phone) not between 10 and 15)
    or pg_catalog.char_length(normalized_instructions) > 280
    or normalized_instructions ~ '[[:cntrl:]]'
  then
    raise exception using errcode = '22023', message = 'invalid_demo_shop_profile';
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
    update public.barbershops as shop
    set name = normalized_name,
        city = normalized_city,
        neighborhood = normalized_neighborhood,
        public_address = normalized_address,
        public_phone = normalized_phone,
        booking_instructions = normalized_instructions
    where shop.id = demo_shop_id
    returning shop.name,
              shop.city,
              shop.neighborhood,
              shop.public_address,
              shop.public_phone,
              shop.booking_instructions;
end;
$function$;

revoke all on function public.get_demo_shop_profile(text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.save_demo_shop_profile(text, text, text, text, text, text, text)
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_shop_profile(text)
  to digibarber_catalog_reader;
grant execute on function public.save_demo_shop_profile(text, text, text, text, text, text, text)
  to digibarber_catalog_reader;

commit;
