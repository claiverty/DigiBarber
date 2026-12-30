begin;

create table if not exists public.barbershop_ai_provider_settings (
  barbershop_id uuid primary key references public.barbershops (id) on delete cascade,
  provider text not null check (provider in ('openai', 'anthropic', 'google', 'openrouter', 'deepseek', 'xai', 'mistral', 'groq', 'compatible')),
  model text not null check (pg_catalog.length(model) between 1 and 200),
  base_url text,
  encrypted_api_key text,
  encryption_iv text,
  encryption_tag text,
  updated_by_email text not null check (updated_by_email = pg_catalog.lower(pg_catalog.btrim(updated_by_email))),
  updated_at timestamptz not null default pg_catalog.now(),
  check (
    (encrypted_api_key is null and encryption_iv is null and encryption_tag is null)
    or (encrypted_api_key is not null and encryption_iv is not null and encryption_tag is not null)
  ),
  check (provider <> 'compatible' or base_url is not null)
);

alter table public.barbershop_ai_provider_settings enable row level security;
revoke all on table public.barbershop_ai_provider_settings
  from public, anon, authenticated, digibarber_catalog_reader;

create or replace function public.get_demo_barbershop_ai_provider_settings(p_email text)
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
language plpgsql
security definer
set search_path = ''
as $function$
declare
  owner_shop_id uuid;
begin
  select member.barbershop_id
  into owner_shop_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.role = 'owner'
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if owner_shop_id is null then
    raise exception using errcode = '42501', message = 'barbershop_ai_settings_owner_required';
  end if;

  return query
  select owner_shop_id,
         settings.provider,
         settings.model,
         settings.base_url,
         settings.encrypted_api_key,
         settings.encryption_iv,
         settings.encryption_tag,
         settings.updated_at
  from (select 1) as singleton
  left join public.barbershop_ai_provider_settings as settings
    on settings.barbershop_id = owner_shop_id;
end;
$function$;

create or replace function public.save_demo_barbershop_ai_provider_settings(
  p_email text,
  p_provider text,
  p_model text,
  p_base_url text,
  p_encrypted_api_key text,
  p_encryption_iv text,
  p_encryption_tag text,
  p_keep_existing_key boolean
)
returns table (
  barbershop_id uuid,
  provider text,
  model text,
  base_url text,
  has_api_key boolean,
  updated_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  owner_shop_id uuid;
  normalized_email text := pg_catalog.lower(pg_catalog.btrim(p_email));
begin
  select member.barbershop_id
  into owner_shop_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = normalized_email
    and member.role = 'owner'
    and member.is_active
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if owner_shop_id is null then
    raise exception using errcode = '42501', message = 'barbershop_ai_settings_owner_required';
  end if;

  if p_provider is null
    or p_provider not in ('openai', 'anthropic', 'google', 'openrouter', 'deepseek', 'xai', 'mistral', 'groq', 'compatible')
    or p_model is null
    or pg_catalog.length(pg_catalog.btrim(p_model)) < 1
    or pg_catalog.length(pg_catalog.btrim(p_model)) > 200
    or (p_provider = 'compatible' and p_base_url is null)
  then
    raise exception using errcode = '22023', message = 'invalid_barbershop_ai_settings';
  end if;

  insert into public.barbershop_ai_provider_settings as current_settings (
    barbershop_id,
    provider,
    model,
    base_url,
    encrypted_api_key,
    encryption_iv,
    encryption_tag,
    updated_by_email,
    updated_at
  ) values (
    owner_shop_id,
    p_provider,
    pg_catalog.btrim(p_model),
    nullif(pg_catalog.btrim(p_base_url), ''),
    p_encrypted_api_key,
    p_encryption_iv,
    p_encryption_tag,
    normalized_email,
    pg_catalog.now()
  )
  on conflict (barbershop_id) do update
  set provider = excluded.provider,
      model = excluded.model,
      base_url = excluded.base_url,
      encrypted_api_key = case when p_keep_existing_key then current_settings.encrypted_api_key else excluded.encrypted_api_key end,
      encryption_iv = case when p_keep_existing_key then current_settings.encryption_iv else excluded.encryption_iv end,
      encryption_tag = case when p_keep_existing_key then current_settings.encryption_tag else excluded.encryption_tag end,
      updated_by_email = excluded.updated_by_email,
      updated_at = pg_catalog.now();

  return query
  select settings.barbershop_id,
         settings.provider,
         settings.model,
         settings.base_url,
         settings.encrypted_api_key is not null,
         settings.updated_at
  from public.barbershop_ai_provider_settings as settings
  where settings.barbershop_id = owner_shop_id;
end;
$function$;

revoke all on function public.get_demo_barbershop_ai_provider_settings(text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.save_demo_barbershop_ai_provider_settings(text, text, text, text, text, text, text, boolean)
  from public, anon, authenticated, digibarber_catalog_reader;
grant execute on function public.get_demo_barbershop_ai_provider_settings(text)
  to digibarber_catalog_reader;
grant execute on function public.save_demo_barbershop_ai_provider_settings(text, text, text, text, text, text, text, boolean)
  to digibarber_catalog_reader;

commit;
