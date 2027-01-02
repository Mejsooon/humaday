begin;
select plan(50);

-- A: everything given. B: no confirmed age of 18. C: marked for deletion later.
insert into auth.users (id, email)
values ('00000000-0000-0000-0000-0000000da001', 'desk1@test.pl'),
       ('00000000-0000-0000-0000-0000000da002', 'desk2@test.pl'),
       ('00000000-0000-0000-0000-0000000da003', 'desk3@test.pl');
update public.profiles as p set age_confirmed_at = now() where p.user_id::text like '00000000-0000-0000-0000-0000000da00%';
insert into public.mcp_connections (id, user_id, client_id, client_name, read_modules, change_modules, consent_version)
select ('00000000-0000-0000-0000-0000000dd00' || n.i)::uuid, ('00000000-0000-0000-0000-0000000da00' || n.i)::uuid, '5f0d3c1e-8a47-4b6e-9d21-7c3be5a80f14', 'Program', '{calendar,sport}', '{calendar}', 1
from generate_series(1, 3) as n (i);
insert into public.assistant_conversations (id, user_id, title, ai)
values ('00000000-0000-0000-0000-0000000db001', '00000000-0000-0000-0000-0000000da001', 'A', 'claude'),
       ('00000000-0000-0000-0000-0000000db002', '00000000-0000-0000-0000-0000000da001', 'Old assistant', null),
       ('00000000-0000-0000-0000-0000000db003', '00000000-0000-0000-0000-0000000da003', 'C', 'claude'),
       ('00000000-0000-0000-0000-0000000db004', '00000000-0000-0000-0000-0000000da002', 'B', 'claude');
insert into public.assistant_messages (id, conversation_id, user_id, role, status, created_at)
values ('00000000-0000-0000-0000-0000000dc001', '00000000-0000-0000-0000-0000000db001', '00000000-0000-0000-0000-0000000da001', 'assistant', 'pending', now()),
       ('00000000-0000-0000-0000-0000000dc002', '00000000-0000-0000-0000-0000000db001', '00000000-0000-0000-0000-0000000da001', 'assistant', 'stopped', now()),
       ('00000000-0000-0000-0000-0000000dc003', '00000000-0000-0000-0000-0000000db001', '00000000-0000-0000-0000-0000000da001', 'assistant', 'pending', now() - interval '11 minutes'),
       ('00000000-0000-0000-0000-0000000dc004', '00000000-0000-0000-0000-0000000db002', '00000000-0000-0000-0000-0000000da001', 'assistant', 'pending', now()),
       ('00000000-0000-0000-0000-0000000dc005', '00000000-0000-0000-0000-0000000db003', '00000000-0000-0000-0000-0000000da003', 'assistant', 'pending', now()),
       ('00000000-0000-0000-0000-0000000dc006', '00000000-0000-0000-0000-0000000db001', '00000000-0000-0000-0000-0000000da001', 'user', 'pending', now()),
       ('00000000-0000-0000-0000-0000000dc007', '00000000-0000-0000-0000-0000000db004', '00000000-0000-0000-0000-0000000da002', 'assistant', 'pending', now());

-- p_connection: without it the one of the same person
create function pg_temp.take(p_user text, p_message text, p_kind text, p_connection text default null) returns jsonb language sql as $$
  select public.use_desktop_ai(('00000000-0000-0000-0000-0000000da00' || p_user)::uuid, ('00000000-0000-0000-0000-0000000dd00' || coalesce(p_connection, p_user))::uuid, ('00000000-0000-0000-0000-0000000dc00' || p_message)::uuid, p_kind);
$$;
create function pg_temp.note(p_user text, p_message text, p_source text, p_count text) returns boolean language sql as $$
  select public.note_desktop_read(('00000000-0000-0000-0000-0000000da00' || p_user)::uuid, ('00000000-0000-0000-0000-0000000dc00' || p_message)::uuid, p_source, p_count);
$$;

-- ---------- Who may call ----------
select ok(not has_function_privilege('authenticated', 'public.use_desktop_ai(uuid, uuid, uuid, text)', 'execute'), 'a person does not count');
select ok(not has_function_privilege('anon', 'public.use_desktop_ai(uuid, uuid, uuid, text)', 'execute'), 'nor a guest');
select ok(has_function_privilege('service_role', 'public.use_desktop_ai(uuid, uuid, uuid, text)', 'execute'), 'the server counts');
select ok(not has_function_privilege('authenticated', 'public.note_desktop_read(uuid, uuid, text, text)', 'execute'), 'a person does not note');
select ok(not has_function_privilege('anon', 'public.note_desktop_read(uuid, uuid, text, text)', 'execute'), 'nor a guest');
select ok(has_function_privilege('service_role', 'public.note_desktop_read(uuid, uuid, text, text)', 'execute'), 'the server notes');
select ok(not has_function_privilege('authenticated', 'public.return_desktop_change(uuid, date)', 'execute'), 'a person gives nothing back');
select ok(not has_function_privilege('anon', 'public.return_desktop_change(uuid, date)', 'execute'), 'nor a guest');
select ok(has_function_privilege('service_role', 'public.return_desktop_change(uuid, date)', 'execute'), 'the server gives back');
select ok(not has_table_privilege('authenticated', 'public.mcp_usage', 'INSERT, UPDATE, DELETE'), 'a person does not write the counters');

-- ---------- Age ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000da001","role":"authenticated"}', true);
update public.profiles set adult_confirmed_at = '2000-01-01' where user_id = '00000000-0000-0000-0000-0000000da001';
select is((select p.adult_confirmed_at from public.profiles as p where p.user_id = '00000000-0000-0000-0000-0000000da001'), now(), 'the database sets the date');
update public.profiles set adult_confirmed_at = null where user_id = '00000000-0000-0000-0000-0000000da001';
select is((select p.adult_confirmed_at from public.profiles as p where p.user_id = '00000000-0000-0000-0000-0000000da001'), now(), 'and it cannot be taken back');
update public.profiles set clock = '12' where user_id = '00000000-0000-0000-0000-0000000da001';
select is((select p.adult_confirmed_at from public.profiles as p where p.user_id = '00000000-0000-0000-0000-0000000da001'), now(), 'another change leaves it');
select is((select p.adult_confirmed_at from public.profiles as p where p.user_id = '00000000-0000-0000-0000-0000000da002'), null, 'nobody else is visible');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select p.adult_confirmed_at from public.profiles as p where p.user_id = '00000000-0000-0000-0000-0000000da002'), null, 'nobody is an adult by default');
update public.profiles as p set adult_confirmed_at = now() where p.user_id = '00000000-0000-0000-0000-0000000da003';

select throws_ok(
  $$insert into public.assistant_conversations (user_id, title, ai) values ('00000000-0000-0000-0000-0000000da001', 'X', 'other')$$,
  '23514', null, 'only the three AIs');

-- ---------- Which answer ----------
select ok((pg_temp.take('1', '1', 'read') ->> 'ok')::boolean, 'an answer that is being written');
select is(pg_temp.take('1', '1', 'read') ->> 'day', (now() at time zone 'Europe/Warsaw')::date::text, 'the day comes back');
select is(pg_temp.take('1', '2', 'read'), '{"ok": false, "reason": "ended"}', 'a stopped one opens nothing');
select is(pg_temp.take('1', '3', 'read'), '{"ok": false, "reason": "ended"}', 'nor one older than 10 minutes');
select is(pg_temp.take('1', '4', 'read'), '{"ok": false, "reason": "ended"}', 'nor one of the old assistant');
select is(pg_temp.take('1', '5', 'change'), '{"ok": false, "reason": "ended"}', 'nor one of somebody else');
select is(pg_temp.take('1', '6', 'read'), '{"ok": false, "reason": "ended"}', 'nor a question');
select is(pg_temp.take('1', '9', 'read'), '{"ok": false, "reason": "ended"}', 'nor one that does not exist');
select throws_ok($$select pg_temp.take('1', '1', 'other')$$, 'P0001', 'unknown_kind', 'an unknown kind');

-- ---------- Which account ----------
select is(pg_temp.take('2', '7', 'read'), '{"ok": false, "reason": "closed"}', 'without the age of 18');
select ok((pg_temp.take('3', '5', 'read') ->> 'ok')::boolean, 'another account of an adult');
update public.profiles as p set deletion_requested_at = now() where p.user_id = '00000000-0000-0000-0000-0000000da003';
select is(pg_temp.take('3', '5', 'read'), '{"ok": false, "reason": "closed"}', 'an account marked for deletion');
select is(pg_temp.take('1', '1', 'read', '3'), '{"ok": false, "reason": "closed"}', 'the consent of somebody else');

-- ---------- Counters ----------
select ok((pg_temp.take('1', '1', 'change') ->> 'ok')::boolean, 'a change');
select results_eq(
  $$select u.reads, u.changes, u.desktop_reads, u.desktop_changes from public.mcp_usage as u where u.user_id = '00000000-0000-0000-0000-0000000da001'$$,
  $$values (0, 0, 2, 1)$$, 'only allowed calls count, apart from those of connected apps');
select public.return_desktop_change('00000000-0000-0000-0000-0000000da001', (now() at time zone 'Europe/Warsaw')::date);
select public.return_desktop_change('00000000-0000-0000-0000-0000000da001', (now() at time zone 'Europe/Warsaw')::date);
select is((select u.desktop_changes from public.mcp_usage as u where u.user_id = '00000000-0000-0000-0000-0000000da001'), 0, 'a change given back, never below zero');
update public.mcp_usage as u set desktop_reads = 4999, desktop_changes = 499 where u.user_id = '00000000-0000-0000-0000-0000000da001';
select ok((pg_temp.take('1', '1', 'read') ->> 'ok')::boolean, 'read 5000');
select is(pg_temp.take('1', '1', 'read') ->> 'reason', 'day', 'read 5001');
select ok((pg_temp.take('1', '1', 'change') ->> 'ok')::boolean, 'change 500, also on Free');
select is(pg_temp.take('1', '1', 'change') ->> 'reason', 'day', 'change 501');
select ok((public.use_mcp('00000000-0000-0000-0000-0000000da001', 'change') ->> 'ok')::boolean, 'the 250 changes of connected apps are untouched');
update public.mcp_usage as u set changes = 250, desktop_reads = 0, desktop_changes = 0 where u.user_id = '00000000-0000-0000-0000-0000000da001';
select is(public.use_mcp('00000000-0000-0000-0000-0000000da001', 'change') ->> 'reason', 'month', 'and still end at 250');
select ok((pg_temp.take('1', '1', 'change') ->> 'ok')::boolean, 'which does not stop the desktop app');

-- ---------- What the answer was given ----------
select ok(pg_temp.note('1', '1', 'calendar', '23 bloki'), 'a source is noted');
select ok(pg_temp.note('1', '1', 'calendar', '5 bloków'), 'again');
select ok(pg_temp.note('1', '1', 'sleep', null), 'one of a change');
select ok(pg_temp.note('1', '1', 'sport', ''), 'one given together with another');
select ok(pg_temp.note('1', '1', 'sport', '2 treningi'), 'and then read');
select results_eq(
  $$select m.sources, m.details -> 'counts' from public.assistant_messages as m where m.id = '00000000-0000-0000-0000-0000000dc001'$$,
  $$values (array['calendar', 'sleep', 'sport'], '[["calendar", "23 bloki"], ["sport", ""], ["sport", "2 treningi"]]'::jsonb)$$, 'each source once, and the count that comes later');
select ok(not pg_temp.note('1', '2', 'calendar', null), 'not with an answer that has ended');
select ok(not pg_temp.note('3', '1', 'calendar', null), 'nor with one of somebody else');

-- ---------- After the consent ----------
update public.mcp_connections as c set ended_at = now() where c.user_id = '00000000-0000-0000-0000-0000000da001';
select is(pg_temp.take('1', '1', 'read'), '{"ok": false, "reason": "closed"}', 'a withdrawn consent closes everything at once');
insert into public.mcp_connections (id, user_id, client_id, client_name, read_modules, change_modules, consent_version)
values ('00000000-0000-0000-0000-0000000dd009', '00000000-0000-0000-0000-0000000da001', '5f0d3c1e-8a47-4b6e-9d21-7c3be5a80f14', 'Program', '{calendar}', '{}', 1);
select is(pg_temp.take('1', '1', 'read'), '{"ok": false, "reason": "closed"}', 'a new consent does not open the old one');
select ok((public.use_mcp('00000000-0000-0000-0000-0000000da001', 'read') ->> 'ok')::boolean, 'connected apps go on');

select * from finish();
rollback;
