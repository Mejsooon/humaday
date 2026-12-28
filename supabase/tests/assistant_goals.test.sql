begin;
select plan(40);

-- A has everything switched on; B is a foreign account. Both live in UTC, and "now" of the tests is 2026-12-10 18:01.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000d0a0a', 'goals-a@test.pl'),
  ('00000000-0000-0000-0000-0000000d0b0b', 'goals-b@test.pl');
update public.profiles as p set assistant_enabled = true, timezone = 'UTC', modules = array['pieniadze', 'podroze', 'nauka', 'projekty']
where p.user_id in ('00000000-0000-0000-0000-0000000d0a0a', '00000000-0000-0000-0000-0000000d0b0b');
insert into public.assistant_settings (user_id, consented_at, consent_version, read_modules)
select p.user_id, now(), 8, array['calendar', 'sport', 'money', 'travel', 'learn', 'projects'] from public.profiles as p
where p.user_id in ('00000000-0000-0000-0000-0000000d0a0a', '00000000-0000-0000-0000-0000000d0b0b');

create function pg_temp.a() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000d0a0a'::uuid $$;
create function pg_temp.b() returns uuid language sql as $$ select '00000000-0000-0000-0000-0000000d0b0b'::uuid $$;
-- Runs the evening of a day and tells the titles of all the notifications so far
create function pg_temp.evening(p_day date, p_time time default '18:01') returns text[] language plpgsql as $$
begin
  perform public.add_assistant_nudges((p_day + p_time) at time zone 'UTC', pg_temp.a());
  return (select coalesce(array_agg(n.title order by n.for_date), '{}') from public.notifications as n where n.user_id = pg_temp.a() and n.kind = 'nudge');
end $$;
create function pg_temp.forget() returns void language sql as $$
  delete from public.notifications as n where n.user_id = pg_temp.a() and n.kind = 'nudge';
  delete from public.assistant_nudges as n where n.user_id = pg_temp.a() $$;

-- ---------- Memory ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0a0a","role":"authenticated"}', true);

select lives_ok($$insert into public.assistant_memories (text) values ('Writes a blog')$$, 'the old way of writing still works');
select is((select m.kind || '/' || m.origin || '/' || m.is_main from public.assistant_memories as m), 'plain/chat/false', 'and gives a plain thing');
select lives_ok(
  $$insert into public.assistant_memories (id, text, kind, reason, is_main, area, target_on)
    values ('00000000-0000-0000-0000-0000000d0001', 'Race', 'goal', 'for a calm head', true, 'sport', '2026-12-30')$$, 'a goal with a reason');
select throws_ok($$insert into public.assistant_memories (text, reason) values ('x', 'y')$$, '23514', null, 'only a goal has a reason');
select throws_ok($$insert into public.assistant_memories (text, kind, link_kind) values ('x', 'goal', 'habit')$$, '23514', null, 'a link needs both parts');
select throws_ok($$insert into public.assistant_memories (text, kind, target_amount) values ('x', 'goal', 0)$$, '23514', null, 'an amount is above zero');
select throws_ok($$insert into public.assistant_memories (text, kind) values ('x', 'secret')$$, '23514', null, 'only the known kinds');
insert into public.assistant_memories (id, text, kind, is_main, area, target_amount, target_on)
values ('00000000-0000-0000-0000-0000000d0002', 'Camera', 'goal', true, 'money', 4500, '2027-05-31');
select is((select array_agg(m.text) from public.assistant_memories as m where m.is_main), array['Camera'], 'a new most important goal takes the place of the old one');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0b0b","role":"authenticated"}', true);
select is((select count(*)::int from public.assistant_memories), 0, 'a foreign account sees no goal');
insert into public.assistant_memories (text, kind, is_main) values ('B goal', 'goal', true);
reset role;
select is((select count(*)::int from public.assistant_memories as m where m.is_main), 2, 'and its most important goal does not touch the others');

-- ---------- Rights ----------
select ok(not has_function_privilege('authenticated', 'public.add_assistant_nudges(timestamptz, uuid)', 'execute'), 'a user does not run the evening');
select ok(not has_function_privilege('authenticated', 'public.reserve_assistant_nudge(uuid, uuid)', 'execute'), 'a user does not reserve the cost');
select ok(has_function_privilege('service_role', 'public.reserve_assistant_nudge(uuid, uuid)', 'execute'), 'the server does');
select ok(not has_table_privilege('authenticated', 'public.assistant_nudges', 'INSERT, DELETE') and not has_column_privilege('authenticated', 'public.assistant_nudges', 'facts', 'UPDATE'), 'a user cannot write what the assistant wants to say');
select is((select count(*)::int from cron.job as j where j.jobname = 'rhytm-assistant-nudges'), 1, 'the evening is scheduled');

-- ---------- Three times ----------
insert into public.blocks (id, user_id, title, start_local, duration_min, timezone, recurrence, updated_at)
values ('00000000-0000-0000-0000-0000000db001', pg_temp.a(), 'Nauka', '2026-11-02 19:00', 60, 'UTC', '{"freq":"daily"}', '2026-11-02');
insert into public.block_statuses (block_id, user_id, occurrence_date, status, reason, decided_at)
select '00000000-0000-0000-0000-0000000db001', pg_temp.a(), d.day, 'missed', 'tired', d.day + time '21:00'
from unnest(array[date '2026-12-07', date '2026-12-08']) as d (day);
select is(pg_temp.evening('2026-12-10'), '{}'::text[], 'twice is not enough');
insert into public.block_statuses (block_id, user_id, occurrence_date, status, decided_at)
values ('00000000-0000-0000-0000-0000000db001', pg_temp.a(), '2026-12-09', 'missed', '2026-12-09 21:00');
select is(pg_temp.evening('2026-12-10', '17:59'), '{}'::text[], 'not before 18:00');
select is(pg_temp.evening('2026-12-10'), array['Nauka: nie wyszło trzeci raz'], 'three times: one notification');
select is(pg_temp.evening('2026-12-10', '18:06'), array['Nauka: nie wyszło trzeci raz'], 'the next run of the same evening adds nothing');
select is(pg_temp.evening('2026-12-11'), array['Nauka: nie wyszło trzeci raz'], 'the same thing does not come back the next day');
select ok((select n.facts ->> 'times' = '3' and n.facts -> 'reasons' = '["tired"]' and not n.is_health and nt.url = '/kalendarz?widok=dzien&data=2026-12-10' and nt.body not like 'Asystent%'
  from public.assistant_nudges as n join public.notifications as nt on nt.ref = n.id::text where n.user_id = pg_temp.a()), 'the facts and the address of the next one in the plan');

-- A second topic, and then the limit of the week
insert into public.workout_templates (id, user_id, name, plan_since) values ('00000000-0000-0000-0000-0000000db0f1', pg_temp.a(), 'Interwały', '2026-12-01');
insert into public.sport_sessions (user_id, type, title, start_local, template_id, skipped_at)
select pg_temp.a(), 'gym', 'Interwały', d.day + time '17:00', '00000000-0000-0000-0000-0000000db0f1', d.day + time '20:00'
from unnest(array[date '2026-12-06', date '2026-12-08', date '2026-12-10']) as d (day);
select is(pg_temp.evening('2026-12-11'), array['Nauka: nie wyszło trzeci raz', 'Interwały: nie wyszło trzeci raz'], 'a training that did not work out three times');
select is((select nt.url from public.notifications as nt where nt.user_id = pg_temp.a() and nt.kind = 'nudge' and nt.title like 'Interwały%'), '/sport', 'it opens Sport');
insert into public.blocks (id, user_id, title, start_local, duration_min, timezone, updated_at)
values ('00000000-0000-0000-0000-0000000db002', pg_temp.a(), 'Projekt', '2026-12-20 10:00', 60, 'UTC', '2026-12-01');
insert into public.block_statuses (block_id, user_id, occurrence_date, moves, moved_at)
values ('00000000-0000-0000-0000-0000000db002', pg_temp.a(), '2026-12-20', 3, '2026-12-11 12:00');
select is(cardinality(pg_temp.evening('2026-12-12')), 2, 'a third one in the week waits');
select is((pg_temp.evening('2026-12-17'))[3], 'Projekt: przełożone trzeci raz', 'and comes in the next week');
select is((select nt.url from public.notifications as nt where nt.user_id = pg_temp.a() and nt.kind = 'nudge' and nt.title like 'Projekt%'), '/kalendarz?widok=dzien&data=2026-12-20', 'on the day where the block stands now');

-- Without the consent to health data the training disappears together with its row
update public.profiles as p set age_confirmed_at = now(), health_consent = false, health_consent_version = 1 where p.user_id = pg_temp.a();
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000d0a0a","role":"authenticated"}', true);
select is((select count(*)::int from public.assistant_nudges) * 10 + (select count(*)::int from public.notifications as n where n.kind = 'nudge'), 22, 'no health consent: the training is hidden');
reset role;
select pg_temp.forget();
select is(pg_temp.evening('2026-12-11'), array['Nauka: nie wyszło trzeci raz'], 'and is not made');
update public.profiles as p set health_consent = true, health_consent_version = 1 where p.user_id = pg_temp.a();

-- Switches
select pg_temp.forget();
update public.profiles as p set assistant_enabled = false where p.user_id = pg_temp.a();
delete from public.assistant_settings as s where s.user_id = pg_temp.a();
select is(pg_temp.evening('2026-12-10'), array['Nauka: nie wyszło trzeci raz'], 'it needs neither the assistant nor the consent to it');
-- Two in a row that nobody read wait longer than one that was read (without the training and the moved block, which would come instead)
delete from public.sport_sessions as s where s.user_id = pg_temp.a();
delete from public.block_statuses as s where s.block_id = '00000000-0000-0000-0000-0000000db002';
insert into public.assistant_nudges (id, user_id, topic, for_date, facts, is_health) values
  ('00000000-0000-0000-0000-0000000dc001', pg_temp.a(), 'block:00000000-0000-0000-0000-0000000db001', '2026-11-05', '{}', false);
update public.assistant_nudges as n set for_date = '2026-11-22' where n.user_id = pg_temp.a() and n.for_date = '2026-12-10';
select is(cardinality(pg_temp.evening('2026-12-10')), 1, 'two that were not read: silence');
update public.notifications as n set read_at = now() where n.user_id = pg_temp.a() and n.kind = 'nudge';
delete from public.notifications as n where n.user_id = pg_temp.a() and n.kind = 'nudge';
select is(cardinality(pg_temp.evening('2026-12-10')), 1, 'one of them was read, though its notification is gone: it comes again');
select pg_temp.forget();
insert into public.notification_settings (user_id, nudge_enabled) values (pg_temp.a(), false)
on conflict (user_id) do update set nudge_enabled = false;
select is(pg_temp.evening('2026-12-10'), '{}'::text[], 'the own switch is off');
update public.notification_settings as s set nudge_enabled = true where s.user_id = pg_temp.a();

-- It worked out again
insert into public.block_statuses (block_id, user_id, occurrence_date, status, decided_at)
values ('00000000-0000-0000-0000-0000000db001', pg_temp.a(), '2026-12-10', 'done', '2026-12-10 17:00');
select is(pg_temp.evening('2026-12-10'), '{}'::text[], 'done once: it counts from the beginning');

-- A changed plan counts from the beginning too
insert into public.sport_sessions (user_id, type, title, start_local, template_id, template_date, skipped_at)
select pg_temp.a(), 'gym', 'Interwały', d.day + time '17:00', '00000000-0000-0000-0000-0000000db0f1', d.day, timestamp '2026-12-10 12:00'
from unnest(array[date '2026-12-04', date '2026-12-06', date '2026-12-08']) as d (day);
update public.workout_templates as t set plan_since = '2026-12-10' where t.id = '00000000-0000-0000-0000-0000000db0f1';
select is(pg_temp.evening('2026-12-10'), '{}'::text[], 'the days before a new plan do not count');
delete from public.workout_templates as t where t.id = '00000000-0000-0000-0000-0000000db0f1';
select is(pg_temp.evening('2026-12-10'), '{}'::text[], 'nor do those of a deleted one');
delete from public.sport_sessions as s where s.user_id = pg_temp.a();
insert into public.block_statuses (block_id, user_id, occurrence_date, moves, moved_at)
values ('00000000-0000-0000-0000-0000000db002', pg_temp.a(), '2026-12-20', 3, '2026-12-09 12:00');
update public.blocks as b set updated_at = '2026-12-10 12:00' where b.id = '00000000-0000-0000-0000-0000000db002';
select is(pg_temp.evening('2026-12-10'), '{}'::text[], 'nor do the moves before a change of the block');
delete from public.block_statuses as s where s.block_id = '00000000-0000-0000-0000-0000000db002';

-- ---------- Goals ----------
insert into public.assistant_settings (user_id, consented_at, consent_version, read_modules)
values (pg_temp.a(), now(), 8, array['calendar', 'sport', 'money', 'travel', 'learn', 'projects']);
update public.profiles as p set assistant_enabled = true where p.user_id = pg_temp.a();
insert into public.trips (id, user_id, title, country, start_date, end_date, budget, created_at)
values ('00000000-0000-0000-0000-0000000db0a1', pg_temp.a(), 'Lizbona', 'PT', '2027-03-12', '2027-03-14', 3000, '2026-12-10 12:00');
select is(pg_temp.evening('2026-12-10'), '{}'::text[], 'goals are not on the screen any more, so nothing comes about them');

-- ---------- Cost ----------
insert into public.assistant_nudges (user_id, topic, for_date, facts, is_health) values (pg_temp.a(), 'block:test', '2026-12-10', '{}', false);
insert into public.assistant_conversations (id, user_id, title)
select n.id, n.user_id, 'Race' from public.assistant_nudges as n where n.user_id = pg_temp.a();
select is(
  (select array[public.reserve_assistant_nudge(pg_temp.a(), n.id) ->> 'ok', public.reserve_assistant_nudge(pg_temp.a(), n.id) ->> 'reason'] from public.assistant_nudges as n where n.user_id = pg_temp.a()),
  array['true', 'today'], 'one conversation is paid for once');
delete from public.assistant_conversations as c where c.user_id = pg_temp.a();
update public.assistant_nudges as n set opened_at = null where n.user_id = pg_temp.a();
select is((select public.reserve_assistant_nudge(pg_temp.a(), n.id) ->> 'reason' from public.assistant_nudges as n where n.user_id = pg_temp.a()), 'today', 'also after the conversation was deleted');
select ok(not has_column_privilege('authenticated', 'public.assistant_nudges', 'reserved_at', 'UPDATE'), 'and the user cannot take that back');

select * from finish();
rollback;
