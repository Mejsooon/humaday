begin;
select plan(47);

-- A: Free with a connected app. B: Pro. C: marked for deletion.
insert into auth.users (id, email)
values ('00000000-0000-0000-0000-0000000bc001', 'mcp1@test.pl'),
       ('00000000-0000-0000-0000-0000000bc002', 'mcp2@test.pl'),
       ('00000000-0000-0000-0000-0000000bc003', 'mcp3@test.pl');
update public.profiles as p set age_confirmed_at = now() where p.user_id::text like '00000000-0000-0000-0000-0000000bc00%';
update public.profiles as p set plan = 'pro' where p.user_id = '00000000-0000-0000-0000-0000000bc002';
insert into auth.sessions (id, user_id, created_at, updated_at)
select ('00000000-0000-0000-0000-0000000bd00' || n.i)::uuid, ('00000000-0000-0000-0000-0000000bc00' || n.i)::uuid, now(), now()
from generate_series(1, 3) as n (i);
insert into public.mcp_connections (user_id, client_id, client_name, read_modules, change_modules, consent_version)
values ('00000000-0000-0000-0000-0000000bc001', '00000000-0000-0000-0000-0000000be001', 'Claude', '{calendar,sport}', '{calendar}', 1),
       ('00000000-0000-0000-0000-0000000bc003', '00000000-0000-0000-0000-0000000be001', 'Claude', '{calendar}', '{}', 1);
update public.profiles as p set deletion_requested_at = now() where p.user_id = '00000000-0000-0000-0000-0000000bc003';
insert into storage.objects (bucket_id, name) values ('page-icons', '00000000-0000-0000-0000-0000000bc001/i.png');

-- p_client: null = the person; p_session: whose session
create function pg_temp.sign_in(p_user text, p_client text, p_session text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_strip_nulls(jsonb_build_object(
    'sub', '00000000-0000-0000-0000-0000000bc00' || p_user, 'role', 'authenticated',
    'session_id', '00000000-0000-0000-0000-0000000bd00' || p_session,
    'client_id', '00000000-0000-0000-0000-0000000be00' || p_client))::text, true);
$$;
create function pg_temp.ask(p_user text, p_client text, p_session text, p_method text, p_secret text) returns void language plpgsql as $$
begin
  perform pg_temp.sign_in(p_user, p_client, p_session);
  perform set_config('request.method', p_method, true);
  perform set_config('request.path', '/blocks', true);
  perform set_config('request.headers', jsonb_strip_nulls(jsonb_build_object('accept', '*/*', 'x-mcp-secret', p_secret))::text, true);
  perform public.check_request();
end;
$$;
grant execute on function pg_temp.sign_in(text, text, text), pg_temp.ask(text, text, text, text, text) to authenticated;

-- ---------- The guard ----------
set local role authenticated;
select throws_ok($$select pg_temp.ask('1', '1', '1', 'GET', null)$$, 'PT403', 'app_refused', 'no secret in the database, none given: refused');
select throws_ok($$select pg_temp.ask('1', '1', '1', 'GET', 'right')$$, 'PT403', 'app_refused', 'no secret in the database: nobody gets in');
reset role;
select vault.create_secret('right', 'humaday_mcp_secret');
set local role authenticated;

select lives_ok($$select pg_temp.ask('1', '1', '1', 'GET', 'right')$$, 'our server reads');
select lives_ok($$select pg_temp.ask('1', '1', '1', 'POST', 'right')$$, 'our server saves');
select throws_ok($$select pg_temp.ask('1', '1', '1', 'GET', null)$$, 'PT403', 'app_refused', 'the app alone does not read');
select throws_ok($$select pg_temp.ask('1', '1', '1', 'POST', null)$$, 'PT403', 'app_refused', 'the app alone does not save');
select throws_ok($$select pg_temp.ask('1', '1', '1', 'GET', '')$$, 'PT403', 'app_refused', 'an empty secret');
select throws_ok($$select pg_temp.ask('1', '1', '1', 'GET', 'wrong')$$, 'PT403', 'app_refused', 'a wrong secret');
select throws_ok($$select pg_temp.ask('1', '2', '1', 'GET', 'right')$$, 'PT403', 'app_refused', 'an app without a consent');
select throws_ok($$select pg_temp.ask('2', '1', '2', 'GET', 'right')$$, 'PT403', 'app_refused', 'a consent of somebody else');
select throws_ok($$select pg_temp.ask('1', '1', '9', 'GET', 'right')$$, 'PT403', 'app_refused', 'an ended session');
select throws_ok($$select pg_temp.ask('1', '1', '2', 'GET', 'right')$$, 'PT403', 'app_refused', 'a session of somebody else');
select throws_ok($$select pg_temp.ask('3', '1', '3', 'GET', 'right')$$, 'PT403', 'app_refused', 'an account marked for deletion is not even read');
select lives_ok($$select pg_temp.ask('1', null, '1', 'POST', null)$$, 'the person needs no secret');
select lives_ok($$select pg_temp.ask('3', null, '3', 'GET', null)$$, 'the person reads an account marked for deletion');
select throws_ok($$select pg_temp.ask('3', null, '3', 'POST', null)$$, 'PT403', 'account_closed', 'and still saves nothing there');

-- ---------- Files ----------
select pg_temp.sign_in('1', null, '1');
select is((select count(*)::int from storage.objects as o where o.bucket_id = 'page-icons'), 1, 'the person sees the file');
select pg_temp.sign_in('1', '1', '1');
select is((select count(*)::int from storage.objects as o), 0, 'the app sees no file');
select throws_ok($$insert into storage.objects (bucket_id, name) values ('page-icons', '00000000-0000-0000-0000-0000000bc001/j.png')$$, '42501', null, 'the app uploads nothing');
update storage.objects set name = '00000000-0000-0000-0000-0000000bc001/k.png' where bucket_id = 'page-icons';
reset role;
select is((select max(o.name) from storage.objects as o where o.name like '00000000-0000-0000-0000-0000000bc001/%'), '00000000-0000-0000-0000-0000000bc001/i.png', 'the app changes no file');

-- ---------- Consents ----------
set local role authenticated;
select pg_temp.sign_in('1', '1', '1');
select throws_ok($$insert into public.mcp_connections (client_id, client_name, read_modules, change_modules, consent_version) values ('00000000-0000-0000-0000-0000000be003', 'X', '{money}', '{money}', 1)$$, '42501', null, 'an app gives no consent');
update public.mcp_connections set ended_at = now();
select is((select count(*)::int from public.mcp_connections as c where c.ended_at is null), 1, 'an app ends no consent, and sees only this account');

select pg_temp.sign_in('1', null, '1');
select throws_ok($$insert into public.mcp_connections (client_id, client_name, read_modules, change_modules, consent_version) values ('00000000-0000-0000-0000-0000000be001', 'Claude', '{money}', '{}', 1)$$, '23505', null, 'one open consent per app');
select throws_ok($$insert into public.mcp_connections (client_id, client_name, read_modules, change_modules, consent_version) values ('00000000-0000-0000-0000-0000000be003', 'X', '{vault}', '{}', 1)$$, '23514', null, 'the vault is not a module');
select throws_ok($$insert into public.mcp_connections (client_id, client_name, read_modules, change_modules, consent_version) values ('00000000-0000-0000-0000-0000000be003', 'X', '{calendar}', '{money}', 1)$$, '23514', null, 'only a module that is read can be changed');
select throws_ok($$insert into public.mcp_connections (client_id, client_name, read_modules, change_modules, consent_version) values ('00000000-0000-0000-0000-0000000be003', 'X', '{}', '{}', 1)$$, '23514', null, 'a consent to nothing');
select throws_ok($$insert into public.mcp_connections (user_id, client_id, client_name, read_modules, change_modules, consent_version) values ('00000000-0000-0000-0000-0000000bc002', '00000000-0000-0000-0000-0000000be003', 'X', '{calendar}', '{}', 1)$$, '42501', null, 'no consent for somebody else');
select throws_ok($$update public.mcp_connections set read_modules = '{money}'$$, '42501', null, 'a consent does not change, it ends');
select throws_ok($$delete from public.mcp_connections$$, '42501', null, 'the history of consents stays');
select lives_ok($$update public.mcp_connections set ended_at = '1970-01-01' where client_id = '00000000-0000-0000-0000-0000000be001'$$, 'the person disconnects');
select is((select max(c.ended_at) from public.mcp_connections as c), now(), 'the date of the end is not the one sent');
select throws_ok($$select pg_temp.ask('1', '1', '1', 'GET', 'right')$$, 'PT403', 'app_refused', 'after that the app is refused at once');
select pg_temp.sign_in('1', null, '1');
update public.mcp_connections set ended_at = null;
select is((select count(*)::int from public.mcp_connections as c where c.ended_at is null), 0, 'an ended consent does not come back');
select lives_ok($$insert into public.mcp_connections (client_id, client_name, read_modules, change_modules, consent_version) values ('00000000-0000-0000-0000-0000000be001', 'Claude', '{calendar}', '{}', 1)$$, 'the person connects again');

-- ---------- Limits ----------
select ok(not has_function_privilege('authenticated', 'public.use_mcp(uuid, text)', 'execute'), 'only the server counts');
select ok(not has_function_privilege('authenticated', 'public.return_mcp_change(uuid, date)', 'execute'), 'only the server gives a change back');
select ok(not has_table_privilege('authenticated', 'public.mcp_usage', 'insert, update, delete'), 'the counts are read-only');
reset role;

set local role service_role;
select is(public.use_mcp('00000000-0000-0000-0000-0000000bc003', 'read') ->> 'reason', 'closed', 'an account marked for deletion');
select throws_ok($$select public.use_mcp('00000000-0000-0000-0000-0000000bc001', 'other')$$, 'P0001', 'unknown_kind', 'an unknown kind');
select is((select count(*)::int from generate_series(1, 251) as n (i) where (public.use_mcp('00000000-0000-0000-0000-0000000bc001', 'change') ->> 'ok')::boolean), 250, 'Free: 250 changes a month');
select is(public.use_mcp('00000000-0000-0000-0000-0000000bc001', 'change') ->> 'reason', 'month', 'and the reason');
select is((public.use_mcp('00000000-0000-0000-0000-0000000bc001', 'read') ->> 'ok')::boolean, true, 'reading is not a change');
select public.return_mcp_change('00000000-0000-0000-0000-0000000bc001', (now() at time zone 'Europe/Warsaw')::date);
select is((public.use_mcp('00000000-0000-0000-0000-0000000bc001', 'change') ->> 'ok')::boolean, true, 'a change that did not happen comes back');
update public.mcp_usage as u set day = (date_trunc('month', now() at time zone 'Europe/Warsaw') - interval '1 day')::date where u.user_id = '00000000-0000-0000-0000-0000000bc001';
select is((public.use_mcp('00000000-0000-0000-0000-0000000bc001', 'change') ->> 'ok')::boolean, true, 'a new month starts from zero');
insert into public.mcp_usage (user_id, day, changes) values ('00000000-0000-0000-0000-0000000bc002', (now() at time zone 'Europe/Warsaw')::date, 499);
select is((public.use_mcp('00000000-0000-0000-0000-0000000bc002', 'change') ->> 'ok')::boolean, true, 'Pro: the 500th change of the day');
select is(public.use_mcp('00000000-0000-0000-0000-0000000bc002', 'change') ->> 'reason', 'day', 'Pro: no 501st');
reset role;

set local role authenticated;
select pg_temp.sign_in('1', null, '1');
select is((select count(distinct u.user_id)::int from public.mcp_usage as u), 1, 'the person sees only own counts');
reset role;

select * from finish();
rollback;
