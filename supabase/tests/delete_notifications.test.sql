begin;
select plan(11);

-- A deletes the list, B is another account
insert into auth.users (id, email, raw_user_meta_data)
values ('00000000-0000-0000-0000-0000000008a1', 'a81@test.pl', '{"display_name":"A"}'),
       ('00000000-0000-0000-0000-0000000008b1', 'b81@test.pl', '{"display_name":"B"}');
update public.profiles as p set timezone = 'Europe/Warsaw'
where p.user_id in ('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000008b1');
insert into public.notification_settings (user_id, habits_enabled, quiet_enabled, quiet_from, quiet_to)
values ('00000000-0000-0000-0000-0000000008a1', true, false, '23:00', '07:00')
on conflict (user_id) do update set habits_enabled = true, quiet_enabled = false;
insert into public.habits (id, user_id, name, remind_at)
values ('81000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a1', 'Woda', '20:00');
insert into public.habit_schedules (habit_id, user_id, valid_from, schedule_type, weekdays, times_per_week)
values ('81000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-0000000008a1', '2026-11-01', 'daily', '{}', null);

-- Wednesday 2026-12-02, 20:00 in Warsaw
create temp table first_run as select * from public.claim_due_notifications('2026-12-02 19:00:00+00');
insert into public.notifications (user_id, kind, ref, for_date, title, body, url, created_at)
values ('00000000-0000-0000-0000-0000000008a1', 'record', 'a81:seen', current_date, 'Seen', 'b', '/sport', now() - interval '5 minutes'),
       ('00000000-0000-0000-0000-0000000008a1', 'record', 'a81:newer', current_date, 'Newer', 'b', '/sport', now() - interval '1 minute'),
       ('00000000-0000-0000-0000-0000000008b1', 'streak', 'b81:other', current_date, 'Other', 'b', '/nawyki', now() - interval '5 minutes');

set local role anon;
select throws_ok($$select public.delete_notifications(now())$$, '42501', null, 'a guest cannot delete');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000008a1","role":"authenticated"}', true);
select throws_ok($$delete from public.notifications$$, '42501', null, 'no direct delete');
select throws_ok($$update public.notifications set deleted_at = now()$$, '42501', null, 'no direct change of deleted_at');
select lives_ok($$select public.delete_notifications(now() - interval '2 minutes')$$, 'A deletes what was on the list');
-- Records need the health consent, so the owner role below looks at them
select is((select count(*) from public.notifications as n where n.kind = 'habit'), 0::bigint, 'deleted entries are not readable');
reset role;

select is((select count(*) from public.notifications as n where n.ref = 'a81:newer' and n.deleted_at is null and n.title = 'Newer'),
  1::bigint, 'an entry newer than the list stays');
select is((select count(*) from public.notifications as n where n.ref = 'b81:other' and n.deleted_at is null and n.title = 'Other'),
  1::bigint, 'the other account keeps its entries');
select is((select count(*) from public.notifications as n
  where n.user_id = '00000000-0000-0000-0000-0000000008a1' and n.deleted_at is not null and n.title || n.body || n.url = '' and n.read_at is null),
  2::bigint, 'the marker keeps no text and does not count as read');
select is((select count(*) from public.push_log as pl where pl.ref = 'a81:seen'), 1::bigint, 'a fresh entry will not be pushed');

create temp table second_run as select * from public.claim_due_notifications('2026-12-02 19:01:00+00');
select is((select count(*) from public.notifications as n where n.ref = '81000000-0000-0000-0000-00000000000a'),
  1::bigint, 'cron does not add a deleted reminder again');
select is((select count(*) from public.notifications as n
  where n.user_id = '00000000-0000-0000-0000-0000000008a1' and n.deleted_at is null), 1::bigint, 'and does not bring it back');

select * from finish();
rollback;
