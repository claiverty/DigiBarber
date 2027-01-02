begin;

create or replace function public.current_barbershop_slug()
returns text
language sql
stable
set search_path = ''
as $function$
  select coalesce(nullif(pg_catalog.current_setting('digibarber.barbershop_slug', true), ''), 'barbearia-exemplo');
$function$;

create or replace function public.get_team_barbershops(p_email text)
returns table (
  shop_slug text,
  shop_name text,
  role text,
  barber_id uuid,
  is_demo boolean
)
language sql
security definer
set search_path = ''
as $function$
  select shop.slug,
         shop.name,
         member.role,
         member.barber_id,
         shop.slug = 'barbearia-exemplo'
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and shop.is_active
  order by member.created_at, shop.name;
$function$;

create or replace function public.create_barbershop_for_owner(
  p_email text,
  p_name text,
  p_city text,
  p_slug text
)
returns table (shop_slug text, shop_name text)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  normalized_email text := pg_catalog.lower(pg_catalog.btrim(p_email));
  normalized_name text := pg_catalog.btrim(coalesce(p_name, ''));
  normalized_city text := nullif(pg_catalog.btrim(coalesce(p_city, '')), '');
  normalized_slug text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_slug, '')));
  created_shop_id uuid;
begin
  if normalized_email is null
    or normalized_email = ''
    or pg_catalog.length(normalized_email) > 254
    or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or pg_catalog.length(normalized_name) not between 2 and 80
    or normalized_name ~ '[[:cntrl:]]'
    or (normalized_city is not null and (pg_catalog.length(normalized_city) > 80 or normalized_city ~ '[[:cntrl:]]'))
    or pg_catalog.length(normalized_slug) not between 3 and 48
    or normalized_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
    or normalized_slug in ('admin', 'api', 'app', 'barbearia', 'demo', 'equipe', 'login', 'www')
  then
    raise exception using errcode = '22023', message = 'invalid_barbershop';
  end if;

  insert into public.barbershops (slug, name, city, timezone, is_active)
  values (normalized_slug, normalized_name, normalized_city, 'America/Sao_Paulo', true)
  on conflict (slug) do nothing
  returning id into created_shop_id;

  if created_shop_id is null then
    raise exception using errcode = 'P0001', message = 'barbershop_slug_taken';
  end if;

  insert into public.demo_barbershop_team_members (barbershop_id, email, role)
  values (created_shop_id, normalized_email, 'owner');

  insert into public.demo_booking_policy (barbershop_id)
  values (created_shop_id);

  return query
    select normalized_slug, normalized_name;
end;
$function$;

create or replace function public.get_public_barbershop_ai_provider_settings()
returns table (
  barbershop_id uuid,
  provider text,
  model text,
  base_url text,
  encrypted_api_key text,
  encryption_iv text,
  encryption_tag text,
  updated_at timestamptz
)
language sql
security definer
set search_path = ''
as $function$
  select shop.id,
         settings.provider,
         settings.model,
         settings.base_url,
         settings.encrypted_api_key,
         settings.encryption_iv,
         settings.encryption_tag,
         settings.updated_at
  from public.barbershops as shop
  left join public.barbershop_ai_provider_settings as settings on settings.barbershop_id = shop.id
  where shop.slug = public.current_barbershop_slug()
    and shop.is_active
  limit 1;
$function$;

revoke all on function public.get_team_barbershops(text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.create_barbershop_for_owner(text, text, text, text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.get_public_barbershop_ai_provider_settings()
  from public, anon, authenticated, digibarber_catalog_reader;
grant execute on function public.get_team_barbershops(text)
  to digibarber_catalog_reader;
grant execute on function public.create_barbershop_for_owner(text, text, text, text)
  to digibarber_catalog_reader;
grant execute on function public.get_public_barbershop_ai_provider_settings()
  to digibarber_catalog_reader;

do $migration$
declare
  stored_function record;
  rewritten_definition text;
begin
  for stored_function in
    select p.oid, pg_catalog.pg_get_functiondef(p.oid) as definition
    from pg_catalog.pg_proc as p
    join pg_catalog.pg_namespace as namespace on namespace.oid = p.pronamespace
    where namespace.nspname = 'public'
      and p.prokind = 'f'
      and p.proname <> 'get_team_barbershops'
      and pg_catalog.pg_get_functiondef(p.oid) like '%shop.slug = ''barbearia-exemplo''%'
  loop
    rewritten_definition := pg_catalog.replace(
      stored_function.definition,
      'shop.slug = ''barbearia-exemplo''',
      'shop.slug = public.current_barbershop_slug()'
    );
    execute rewritten_definition;
  end loop;
end;
$migration$;

commit;
