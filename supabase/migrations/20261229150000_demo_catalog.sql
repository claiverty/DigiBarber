create table if not exists public.barbershops (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  city text,
  neighborhood text,
  timezone text not null default 'America/Sao_Paulo',
  is_active boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.services (
  id uuid primary key default gen_random_uuid(),
  barbershop_id uuid not null references public.barbershops (id) on delete cascade,
  name text not null,
  duration_minutes integer not null check (duration_minutes between 5 and 480),
  price_cents integer not null check (price_cents >= 0),
  sort_order smallint not null default 0,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  unique (barbershop_id, name)
);

create index if not exists services_public_catalog_idx
  on public.services (barbershop_id, sort_order)
  where is_active;

alter table public.barbershops enable row level security;
alter table public.services enable row level security;

drop policy if exists "Public can read active barbershops" on public.barbershops;
create policy "Public can read active barbershops"
  on public.barbershops
  for select
  to anon
  using (is_active);

drop policy if exists "Public can read active services" on public.services;
create policy "Public can read active services"
  on public.services
  for select
  to anon
  using (
    is_active
    and exists (
      select 1
      from public.barbershops
      where barbershops.id = services.barbershop_id
        and barbershops.is_active
    )
  );

revoke all on table public.barbershops from anon, authenticated;
revoke all on table public.services from anon, authenticated;
grant select on table public.barbershops to anon;
grant select on table public.services to anon;

insert into public.barbershops (slug, name, city, neighborhood, timezone, is_active)
values (
  'barbearia-exemplo',
  'Barbearia Exemplo',
  'Brasília',
  'Asa Norte',
  'America/Sao_Paulo',
  true
)
on conflict (slug) do update
  set name = excluded.name,
      city = excluded.city,
      neighborhood = excluded.neighborhood,
      timezone = excluded.timezone,
      is_active = excluded.is_active;

insert into public.services (barbershop_id, name, duration_minutes, price_cents, sort_order, is_active)
select barbershops.id, service.name, service.duration_minutes, service.price_cents, service.sort_order, true
from public.barbershops
cross join (
  values
    ('Corte tradicional', 30, 4500, 1),
    ('Corte + barba', 60, 7500, 2),
    ('Barba', 30, 3500, 3)
) as service(name, duration_minutes, price_cents, sort_order)
where barbershops.slug = 'barbearia-exemplo'
on conflict (barbershop_id, name) do update
  set duration_minutes = excluded.duration_minutes,
      price_cents = excluded.price_cents,
      sort_order = excluded.sort_order,
      is_active = excluded.is_active;
