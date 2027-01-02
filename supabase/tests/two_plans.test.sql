begin;
select plan(13);

-- Two plans: Free without limits on modules and entries, Pro given by an administrator, no Ultra
insert into auth.users (id, email, raw_user_meta_data)
values ('00000000-0000-0000-0000-0000000201a1', 'a201@test.pl', '{"display_name":"A"}');
select is((select p.plan from public.profiles as p where p.user_id = '00000000-0000-0000-0000-0000000201a1'), 'free', 'a new account is on Free');
select throws_ok($$update public.profiles set plan = 'ultra' where user_id = '00000000-0000-0000-0000-0000000201a1'$$, '23514', null, 'Ultra is gone');
select is(public.assistant_limit('ultra', 'question'), 0, 'and has no requests');
select is(
  (select count(*)::int from pg_proc as p join pg_namespace as n on n.oid = p.pronamespace
    where n.nspname = 'public' and (p.prosrc ~ 'ultra|limit_free|check_plan_limit|habit_is_active')),
  0, 'no function knows Ultra or the old limits');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000201a1","role":"authenticated"}', true);
select throws_ok($$update public.profiles set plan = 'pro' where user_id = '00000000-0000-0000-0000-0000000201a1'$$, '42501', null, 'nobody gives themselves Pro');

-- One more than each old limit
select lives_ok(
  $$insert into public.habits (user_id, name) select '00000000-0000-0000-0000-0000000201a1', 'h' || n from generate_series(1, 11) as n$$, '11 habits');
select lives_ok(
  $$insert into public.workout_templates (user_id, name) select '00000000-0000-0000-0000-0000000201a1', 't' || n from generate_series(1, 4) as n$$, '4 workout templates');
select lives_ok(
  $$insert into public.learn_books (title, status) select 'b' || n, 'want' from generate_series(1, 11) as n$$, '11 books');
select lives_ok(
  $$insert into public.food_recipes (name, meal, time_min) select 'r' || n, 'lu', 10 from generate_series(1, 21) as n$$, '21 recipes');
select lives_ok(
  $$insert into public.trips (title, start_date, end_date, budget) select 'w' || n, current_date + 20, current_date + 22, 100 from generate_series(1, 4) as n$$, '4 trips');
select lives_ok(
  $$select public.create_page('p' || n, '', null, '[{"type":"table"}]'::jsonb) from generate_series(1, 4) as n$$, '4 databases');
select public.ensure_passwords_page();
select lives_ok(
  $$insert into public.page_rows (block_id)
    select b.id from public.page_blocks as b join public.pages as p on p.id = b.page_id cross join generate_series(1, 26) as n
    where p.template_key = 'passwords' and p.is_system and b.type = 'table'$$, '26 passwords');

reset role;
select set_config('request.jwt.claims', '', true);
select lives_ok($$delete from auth.users where id = '00000000-0000-0000-0000-0000000201a1'$$, 'the account can be deleted');

select * from finish();
rollback;
