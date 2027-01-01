begin;
select plan(16);

insert into auth.users (id, email)
values ('00000000-0000-0000-0000-0000000be101', 'sl1@test.pl'),
       ('00000000-0000-0000-0000-0000000be102', 'sl2@test.pl');

set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000be101","role":"authenticated"}';

-- The two forms of a night
select lives_ok(
  $$insert into public.sleep_logs (user_id, date, slept_at, woke_at)
    values ('00000000-0000-0000-0000-0000000be101', '2026-12-01', '23:00', '07:00')$$,
  'both hours, as the code before the column writes them');
select lives_ok(
  $$insert into public.sleep_logs (user_id, date, minutes)
    values ('00000000-0000-0000-0000-0000000be101', '2026-12-02', 420)$$,
  'only the length');

-- Anything else is refused
select throws_ok(
  $$insert into public.sleep_logs (user_id, date)
    values ('00000000-0000-0000-0000-0000000be101', '2026-12-03')$$,
  '23514', null, 'neither hours nor a length');
select throws_ok(
  $$insert into public.sleep_logs (user_id, date, slept_at)
    values ('00000000-0000-0000-0000-0000000be101', '2026-12-03', '23:00')$$,
  '23514', null, 'only the hour of falling asleep');
select throws_ok(
  $$insert into public.sleep_logs (user_id, date, woke_at, minutes)
    values ('00000000-0000-0000-0000-0000000be101', '2026-12-03', '07:00', 420)$$,
  '23514', null, 'one hour with a length');
select throws_ok(
  $$insert into public.sleep_logs (user_id, date, slept_at, woke_at, minutes)
    values ('00000000-0000-0000-0000-0000000be101', '2026-12-03', '23:00', '07:00', 480)$$,
  '23514', null, 'both hours with a length');
select throws_ok(
  $$insert into public.sleep_logs (user_id, date, slept_at, woke_at)
    values ('00000000-0000-0000-0000-0000000be101', '2026-12-03', '23:00', '23:00')$$,
  '23514', null, 'equal hours are still refused');
select throws_ok(
  $$insert into public.sleep_logs (user_id, date, minutes)
    values ('00000000-0000-0000-0000-0000000be101', '2026-12-03', 0)$$,
  '23514', null, 'a length of zero');
select throws_ok(
  $$insert into public.sleep_logs (user_id, date, minutes)
    values ('00000000-0000-0000-0000-0000000be101', '2026-12-03', 1441)$$,
  '23514', null, 'a length over a day');

-- A night changes its form in one write, and back (the undo of the assistant)
select lives_ok(
  $$update public.sleep_logs set slept_at = null, woke_at = null, minutes = 400
    where user_id = '00000000-0000-0000-0000-0000000be101' and date = '2026-12-01'$$,
  'hours are replaced by a length');
select lives_ok(
  $$update public.sleep_logs set slept_at = '23:00', woke_at = '07:00', minutes = null
    where user_id = '00000000-0000-0000-0000-0000000be101' and date = '2026-12-01'$$,
  'the hours come back');
select throws_ok(
  $$insert into public.sleep_logs (user_id, date, slept_at, woke_at)
    values ('00000000-0000-0000-0000-0000000be101', '2026-12-02', '23:00', '07:00')
    on conflict (user_id, date) do update set slept_at = excluded.slept_at, woke_at = excluded.woke_at$$,
  '23514', null, 'code that does not know the length cannot write hours next to it');
select is(
  (select array_agg(concat_ws('|', l.date, l.slept_at, l.woke_at, l.minutes) order by l.date) from public.sleep_logs as l),
  array['2026-12-01|23:00:00|07:00:00', '2026-12-02|420'],
  'both nights are as they were saved');

select is(
  (select e.value ->> 'minutes' from jsonb_array_elements(public.export_health_data() -> 'sleep_logs') as e(value)
    where e.value ->> 'date' = '2026-12-02'),
  '420', 'the health export has the length');

set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000be102","role":"authenticated"}';
select is((select count(*)::int from public.sleep_logs), 0, 'another person does not see the nights');
select throws_ok(
  $$insert into public.sleep_logs (user_id, date, minutes)
    values ('00000000-0000-0000-0000-0000000be101', '2026-12-04', 420)$$,
  '42501', null, 'and cannot add one for somebody else');

select * from finish();
rollback;
