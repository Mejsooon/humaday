-- A night can be saved with its length only ("I slept 7 hours"), without hours that nobody gave. Only loosens the rules:
-- every existing row already has both hours and no length, so nothing is rewritten or deleted.
-- No function needs a change: export_health_data() takes whole rows, and the others only delete them or name the table.
alter table public.sleep_logs
  alter column slept_at drop not null,
  alter column woke_at drop not null,
  add column minutes smallint,
  add constraint sleep_logs_hours_or_length check (
    (slept_at is not null and woke_at is not null and minutes is null)
    or (slept_at is null and woke_at is null and minutes is not null and minutes between 1 and 1440)
  );
