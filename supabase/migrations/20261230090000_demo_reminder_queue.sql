begin;

create table if not exists public.demo_booking_reminders (
  id uuid primary key default gen_random_uuid(),
  appointment_id uuid not null unique
    references public.demo_appointments (id) on delete cascade,
  reminder_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'cancelled', 'failed')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  claim_expires_at timestamptz,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  sent_at timestamptz
);

create index if not exists demo_booking_reminders_due_idx
  on public.demo_booking_reminders (reminder_at, id)
  where status = 'pending';

alter table public.demo_booking_reminders enable row level security;
revoke all on table public.demo_booking_reminders
  from public, anon, authenticated, digibarber_catalog_reader;

create or replace function public.sync_demo_booking_reminder()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'confirmed'
    and new.whatsapp_consent
    and new.starts_at > pg_catalog.now() + interval '1 hour'
  then
    insert into public.demo_booking_reminders (
      appointment_id,
      reminder_at,
      status,
      attempt_count,
      claim_expires_at,
      sent_at,
      updated_at
    )
    values (
      new.id,
      new.starts_at - interval '1 hour',
      'pending',
      0,
      null,
      null,
      pg_catalog.now()
    )
    on conflict (appointment_id) do update
      set reminder_at = excluded.reminder_at,
          status = 'pending',
          attempt_count = 0,
          claim_expires_at = null,
          sent_at = null,
          updated_at = pg_catalog.now();
  else
    update public.demo_booking_reminders
    set status = 'cancelled',
        claim_expires_at = null,
        updated_at = pg_catalog.now()
    where appointment_id = new.id
      and status in ('pending', 'processing');
  end if;

  return new;
end;
$function$;

revoke all on function public.sync_demo_booking_reminder()
  from public, anon, authenticated, digibarber_catalog_reader;

drop trigger if exists demo_appointments_sync_reminder
  on public.demo_appointments;

create trigger demo_appointments_sync_reminder
after insert or update of starts_at, status, whatsapp_consent
on public.demo_appointments
for each row
execute function public.sync_demo_booking_reminder();

insert into public.demo_booking_reminders (appointment_id, reminder_at)
select appointment.id, appointment.starts_at - interval '1 hour'
from public.demo_appointments as appointment
where appointment.status = 'confirmed'
  and appointment.whatsapp_consent
  and appointment.starts_at > pg_catalog.now() + interval '1 hour'
on conflict (appointment_id) do nothing;

commit;
