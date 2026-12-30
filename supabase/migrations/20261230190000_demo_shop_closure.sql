begin;

alter table public.demo_schedule_blocks
  drop constraint if exists demo_schedule_blocks_reason_check;

alter table public.demo_schedule_blocks
  add constraint demo_schedule_blocks_reason_check
    check (reason in ('time_off', 'delay', 'meeting', 'maintenance', 'other', 'shop_closure'));

create or replace function public.create_demo_shop_closure(
  p_email text,
  p_starts_at timestamptz,
  p_ends_at timestamptz,
  p_note text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  created_block_id uuid;
begin
  created_block_id := public.create_demo_team_block(
    p_email,
    null::uuid,
    p_starts_at,
    p_ends_at,
    'other',
    p_note
  );

  update public.demo_schedule_blocks as block
  set reason = 'shop_closure'
  where block.id = created_block_id;

  return created_block_id;
end;
$function$;

revoke all on function public.create_demo_shop_closure(text, timestamptz, timestamptz, text)
  from public, anon, authenticated, digibarber_catalog_reader;
grant execute on function public.create_demo_shop_closure(text, timestamptz, timestamptz, text)
  to digibarber_catalog_reader;

commit;
