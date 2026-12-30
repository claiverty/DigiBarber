begin;

alter table public.services
  add column if not exists description text not null default '';

alter table public.services
  add constraint services_description_length
    check (pg_catalog.char_length(description) <= 280);

update public.services as service
set description = case service.name
  when 'Corte tradicional' then 'Corte na tesoura ou máquina, finalizado do seu jeito.'
  when 'Corte + barba' then 'Corte completo e acabamento de barba.'
  when 'Barba' then 'Desenho, alinhamento e acabamento com toalha quente.'
end
where service.description = ''
  and service.name in ('Corte tradicional', 'Corte + barba', 'Barba')
  and exists (
    select 1
    from public.barbershops as shop
    where shop.id = service.barbershop_id
      and shop.slug = 'barbearia-exemplo'
  );

create or replace function public.get_demo_team_service_catalog(p_email text)
returns table (
  service_id uuid,
  service_name text,
  description text,
  duration_minutes integer,
  price_cents integer,
  sort_order smallint,
  is_active boolean
)
language sql
security definer
set search_path = ''
as $function$
  select service.id,
         service.name,
         service.description,
         service.duration_minutes,
         service.price_cents,
         service.sort_order,
         service.is_active
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  join public.services as service on service.barbershop_id = shop.id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and member.role in ('owner', 'manager')
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  order by service.sort_order, service.name
  limit 100;
$function$;

create or replace function public.save_demo_team_service_catalog(
  p_email text,
  p_service_id uuid,
  p_name text,
  p_description text,
  p_duration_minutes integer,
  p_price_cents integer,
  p_is_active boolean
)
returns table (
  service_id uuid,
  service_name text,
  description text,
  duration_minutes integer,
  price_cents integer,
  sort_order smallint,
  is_active boolean
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  member_role text;
  demo_shop_id uuid;
  normalized_description text := pg_catalog.btrim(coalesce(p_description, ''));
begin
  if p_name is null
    or pg_catalog.char_length(pg_catalog.btrim(p_name)) not between 2 and 80
    or p_name ~ '[[:cntrl:]]'
    or pg_catalog.char_length(normalized_description) > 280
    or normalized_description ~ '[[:cntrl:]]'
    or p_duration_minutes is null
    or p_duration_minutes not between 5 and 480
    or p_price_cents is null
    or p_price_cents not between 0 and 99999999
    or p_is_active is null then
    raise exception using errcode = '22023', message = 'invalid_service';
  end if;

  select member.role, member.barbershop_id
  into member_role, demo_shop_id
  from public.demo_barbershop_team_members as member
  join public.barbershops as shop on shop.id = member.barbershop_id
  where member.email = pg_catalog.lower(pg_catalog.btrim(p_email))
    and member.is_active
    and member.role in ('owner', 'manager')
    and shop.slug = 'barbearia-exemplo'
    and shop.is_active
  limit 1;

  if member_role is null then
    raise exception using errcode = '42501', message = 'team_access_required';
  end if;

  if p_service_id is null then
    return query
      insert into public.services as service_row (
        barbershop_id,
        name,
        description,
        duration_minutes,
        price_cents,
        sort_order,
        is_active
      )
      values (
        demo_shop_id,
        pg_catalog.btrim(p_name),
        normalized_description,
        p_duration_minutes,
        p_price_cents,
        coalesce((
          select pg_catalog.max(service.sort_order) + 1
          from public.services as service
          where service.barbershop_id = demo_shop_id
        ), 0)::smallint,
        p_is_active
      )
      returning service_row.id,
                service_row.name,
                service_row.description,
                service_row.duration_minutes,
                service_row.price_cents,
                service_row.sort_order,
                service_row.is_active;
  else
    return query
      update public.services as service
      set name = pg_catalog.btrim(p_name),
          description = normalized_description,
          duration_minutes = p_duration_minutes,
          price_cents = p_price_cents,
          is_active = p_is_active
      where service.id = p_service_id
        and service.barbershop_id = demo_shop_id
      returning service.id,
                service.name,
                service.description,
                service.duration_minutes,
                service.price_cents,
                service.sort_order,
                service.is_active;

    if not found then
      raise exception using errcode = 'P0002', message = 'team_service_not_found';
    end if;
  end if;
end;
$function$;

revoke all on function public.get_demo_team_service_catalog(text)
  from public, anon, authenticated, digibarber_catalog_reader;
revoke all on function public.save_demo_team_service_catalog(text, uuid, text, text, integer, integer, boolean)
  from public, anon, authenticated, digibarber_catalog_reader;

grant execute on function public.get_demo_team_service_catalog(text)
  to digibarber_catalog_reader;
grant execute on function public.save_demo_team_service_catalog(text, uuid, text, text, integer, integer, boolean)
  to digibarber_catalog_reader;

commit;
