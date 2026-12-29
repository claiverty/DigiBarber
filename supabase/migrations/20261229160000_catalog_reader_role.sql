-- Create a login role for the local API. Set its password separately in the
-- Supabase Dashboard and keep the matching DATABASE_URL in the ignored .env.
do $$
begin
  if not exists (
    select 1
    from pg_catalog.pg_roles
    where rolname = 'digibarber_catalog_reader'
  ) then
    create role digibarber_catalog_reader login;
  end if;
end
$$;

grant connect on database postgres to digibarber_catalog_reader;
grant usage on schema public to digibarber_catalog_reader;

revoke all on table public.barbershops, public.services
  from public, anon, authenticated, digibarber_catalog_reader;
grant select on table public.barbershops, public.services
  to digibarber_catalog_reader;

drop policy if exists "Public can read active barbershops" on public.barbershops;
drop policy if exists "Public can read active services" on public.services;
drop policy if exists "Catalog reader can read active barbershops" on public.barbershops;
drop policy if exists "Catalog reader can read active services" on public.services;

create policy "Catalog reader can read active barbershops"
  on public.barbershops
  for select
  to digibarber_catalog_reader
  using (is_active);

create policy "Catalog reader can read active services"
  on public.services
  for select
  to digibarber_catalog_reader
  using (
    is_active
    and exists (
      select 1
      from public.barbershops
      where barbershops.id = services.barbershop_id
        and barbershops.is_active
    )
  );
