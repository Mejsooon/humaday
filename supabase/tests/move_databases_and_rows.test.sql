begin;
select plan(82);

-- Ids: a… pages, b… databases, f… columns, e… rows, d… document blocks; the end is the number.
-- A: page a1 with database b1 (row e1 with child e2 and a trashed child e9, row e3) and b4; inside e1 database b2,
-- inside its row e4 database b3, inside e1 the subpage a4 too. Page a2 is the target, a3 is in the trash.
-- B tries to touch it. C is on Free.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test.pl'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.pl'),
  ('00000000-0000-0000-0000-00000000000c', 'c@test.pl');
update public.profiles set plan = 'pro' where user_id <> '00000000-0000-0000-0000-00000000000c';

create function pg_temp.i(p_kind text, p_nr int) returns uuid language sql immutable as $$
  select (p_kind || '0000000-0000-0000-0000-' || lpad(p_nr::text, 12, '0'))::uuid $$;
create function pg_temp.login(p_who text) returns void language sql as $$
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000' || p_who || '","role":"authenticated"}', true) $$;
create function pg_temp.db_block(p_nr int, p_children jsonb default '[]') returns jsonb language sql immutable as $$
  select jsonb_build_object('id', pg_temp.i('d', p_nr), 'type', 'database', 'props', jsonb_build_object('ref', pg_temp.i('b', p_nr), 'from', ''), 'children', p_children) $$;
create function pg_temp.text_block(p_id text, p_children jsonb default '[]') returns jsonb language sql immutable as $$
  select jsonb_build_object('id', p_id, 'type', 'paragraph', 'props', '{}'::jsonb, 'content', '[]'::jsonb, 'children', p_children) $$;
-- Types and refs of a document in order, children in brackets
create function pg_temp.shape(p_doc jsonb) returns text language plpgsql as $$
declare v_result text := ''; v_block jsonb;
begin
  for v_block in select e.value from jsonb_array_elements(p_doc) with ordinality as e (value, nr) order by e.nr loop
    v_result := v_result || ' ' || case when v_block ->> 'type' = 'database' then 'b' || right(v_block #>> '{props,ref}', 1) else v_block ->> 'id' end;
    if v_block -> 'children' <> '[]'::jsonb then v_result := v_result || '(' || pg_temp.shape(v_block -> 'children') || ')'; end if;
  end loop;
  return btrim(v_result);
end $$;
create function pg_temp.page_shape(p_nr int) returns text language sql as $$
  select pg_temp.shape(p.body) from public.pages as p where p.id = pg_temp.i('a', p_nr) $$;
create function pg_temp.version(p_nr int) returns int language sql as $$
  select p.body_version from public.pages as p where p.id = pg_temp.i('a', p_nr) $$;
-- Where every database and subpage stands: 'b2>a1/e1' = database 2 on page 1 in row 1
create function pg_temp.places() returns text language sql as $$
  select string_agg(x.place, ' ' order by x.place) from (
    select 'b' || right(b.id::text, 1) || '>a' || right(b.page_id::text, 1) || coalesce('/e' || right(b.row_id::text, 1), '') || case when b.deleted_at is null then '' else '!' end as place
    from public.page_blocks as b
    union all
    select 'a' || right(p.id::text, 1) || '>a' || right(p.parent_id::text, 1) || coalesce('/e' || right(p.row_id::text, 1), '')
    from public.pages as p where p.parent_id is not null
  ) as x $$;
-- Everything of this user as one text, to prove that a refusal changed nothing
create function pg_temp.everything() returns text language sql as $$
  select md5(concat(
    (select string_agg(p::text, '|' order by p.id) from public.pages as p),
    (select string_agg(b::text, '|' order by b.id) from public.page_blocks as b),
    (select string_agg(f::text, '|' order by f.id) from public.page_fields as f),
    (select string_agg(r::text, '|' order by r.id) from public.page_rows as r)
  )) $$;

-- ---------- Permissions ----------
select ok((select bool_and(has_function_privilege('authenticated', n.f, 'execute') and not has_function_privilege('anon', n.f, 'execute')) from unnest(array[
  'public.move_page_database(uuid, uuid, int, int)', 'public.move_rows_to_database(uuid, uuid, uuid[], jsonb, boolean)',
  'public.page_doc_without(jsonb, uuid)', 'public.page_place_above(uuid, uuid)', 'public.page_rows_contents_follow(uuid[], uuid)']) as n (f)),
  'authenticated runs the functions, anon does not');
select ok((select not bool_or(p.prosecdef) from pg_proc as p where p.pronamespace = 'public'::regnamespace and p.proname in (
  'move_page_database', 'move_rows_to_database', 'page_doc_without', 'page_place_above', 'page_rows_contents_follow')), 'they work with the rights of the user');
select ok((select not bool_or(has_function_privilege('authenticated', n.f, 'execute')) from unnest(array[
  'public.page_blocks_tree_guard()', 'public.page_blocks_plan_limit()']) as n (f)), 'triggers stay out of reach');

-- ---------- Data ----------
set local role authenticated;
select pg_temp.login('a');
insert into public.pages (id, title, position) values
  (pg_temp.i('a', 1), 'Source', 0), (pg_temp.i('a', 2), 'Target', 1), (pg_temp.i('a', 3), 'In trash', 2), (pg_temp.i('a', 5), 'Before documents', 3);
update public.pages set deleted_at = now() where id = pg_temp.i('a', 3);
select public.create_page_database(pg_temp.i('b', 1), pg_temp.i('a', 1), null, '{"title":"Shopping","fresh":false,"settings":{"views":[{"id":"v1"},{"id":"v2"}]}}',
  '[{"id":"f0000000-0000-0000-0000-000000000001","name":"Name","type":"text","is_title":true},
    {"id":"f0000000-0000-0000-0000-000000000002","name":"Price","type":"number"}]',
  '[{"id":"e0000000-0000-0000-0000-000000000001","values":{"f0000000-0000-0000-0000-000000000001":"Renovation"}},
    {"id":"e0000000-0000-0000-0000-000000000002","parent_id":"e0000000-0000-0000-0000-000000000001","values":{"f0000000-0000-0000-0000-000000000002":7}},
    {"id":"e0000000-0000-0000-0000-000000000003","values":{"f0000000-0000-0000-0000-000000000001":"Bike"}}]');
select public.create_page_database(pg_temp.i('b', 2), pg_temp.i('a', 1), pg_temp.i('e', 1), '{"title":"Invoices"}',
  '[{"id":"f0000000-0000-0000-0000-000000000003","name":"Name","type":"text","is_title":true}]', '[{"id":"e0000000-0000-0000-0000-000000000004","values":{}}]');
select public.create_page_database(pg_temp.i('b', 3), pg_temp.i('a', 1), pg_temp.i('e', 4), '{"title":"Items"}',
  '[{"id":"f0000000-0000-0000-0000-000000000004","name":"Name","type":"text","is_title":true}]', '[{"id":"e0000000-0000-0000-0000-000000000005","values":{}}]');
select public.create_page_database(pg_temp.i('b', 4), pg_temp.i('a', 1), null, '{"title":"Other"}',
  '[{"id":"f0000000-0000-0000-0000-000000000005","name":"Name","type":"text","is_title":true}]', '[]');
-- A database deleted from the same row goes along, and so does the subpage
select public.create_page_database(pg_temp.i('b', 6), pg_temp.i('a', 1), pg_temp.i('e', 1), '{"title":"Deleted"}',
  '[{"id":"f0000000-0000-0000-0000-000000000006","name":"Name","type":"text","is_title":true}]', '[]');
update public.page_blocks set deleted_at = now() where id = pg_temp.i('b', 6);
insert into public.pages (id, title, parent_id, row_id) values (pg_temp.i('a', 4), 'In a row', pg_temp.i('a', 1), pg_temp.i('e', 1));
update public.pages set body = jsonb_build_array(pg_temp.text_block('x', jsonb_build_array(pg_temp.db_block(1, jsonb_build_array(pg_temp.text_block('y'))))), pg_temp.db_block(4), pg_temp.text_block('z')), body_version = 5
where id = pg_temp.i('a', 1);
update public.pages set body = jsonb_build_array(pg_temp.text_block('t')), body_version = 2 where id = pg_temp.i('a', 2);
update public.page_rows set body = jsonb_build_array(
  pg_temp.db_block(2), jsonb_build_object('id', 'image', 'type', 'image', 'props', jsonb_build_object('url', 'img:00000000-0000-0000-0000-00000000000a/00000000-0000-0000-0000-000000000001.png'), 'children', '[]'::jsonb)
), body_version = 3, icon = 'emoji:🔨' where id = pg_temp.i('e', 1);
select is(pg_temp.page_shape(1), 'x(b1(y)) b4 z', 'the starting document');
select is(pg_temp.places(), 'a4>a1/e1 b1>a1 b2>a1/e1 b3>a1/e4 b4>a1 b6>a1/e1!', 'the starting places');
select set_config('test.before', pg_temp.everything(), true);

-- ---------- Refusals: a database ----------
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 2), 4, 2)$$, 'P0001', 'body_conflict', 'an older version of the source');
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 2), 5, 1)$$, 'P0001', 'body_conflict', 'an older version of the target');
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 2), null, 2)$$, 'P0001', 'body_conflict', 'no version');
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 1), 5, 5)$$, 'P0001', 'same_place', 'the same page');
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 3), 5, 0)$$, 'P0002', 'target_missing', 'a page in the trash');
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 9), 5, 0)$$, 'P0002', 'target_missing', 'no such page');
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 4), 5, 0)$$, 'P0001', 'target_inside', 'a subpage inside its own row');
select throws_ok($$select public.move_page_database(pg_temp.i('b', 6), pg_temp.i('a', 2), 3, 2)$$, 'P0002', null, 'a database in the trash');
select throws_ok($$update public.page_blocks set row_id = null where id = pg_temp.i('b', 2)$$, 'P0001', 'Bazy nie można przenieść do innego wiersza', 'a direct update still cannot take a database out of a row');
select throws_ok($$update public.page_blocks set row_id = pg_temp.i('e', 3) where id = pg_temp.i('b', 2)$$, 'P0001', null, 'nor put it in another one');
select pg_temp.login('b');
insert into public.pages (id, title) values (pg_temp.i('a', 8), 'Of B');
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 8), 5, 0)$$, 'P0002', null, 'B does not take a database of A');
select pg_temp.login('a');
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 8), 5, 0)$$, 'P0002', 'target_missing', 'A does not put one on a page of B');
select is(pg_temp.everything(), current_setting('test.before'), 'after the refusals everything is as before');

-- The app saves at most 2000 blocks and 1 MB
update public.pages set body = (select jsonb_agg(pg_temp.text_block('t' || n.nr)) from generate_series(1, 2000) as n (nr)) where id = pg_temp.i('a', 2);
select set_config('test.before', pg_temp.everything(), true);
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 2), 5, 2)$$, '23514', 'target_full', 'a full target page');
select is(pg_temp.everything(), current_setting('test.before'), 'and the source keeps its block');
update public.pages set body = jsonb_build_array(pg_temp.text_block(repeat('ą', 499950))) where id = pg_temp.i('a', 2);
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 2), 5, 2)$$, '23514', 'target_full', 'or one with very long text');
update public.pages set body = jsonb_build_array(pg_temp.text_block('t')) where id = pg_temp.i('a', 2);

-- ---------- A database to another page ----------
select set_config('test.rows', (select string_agg(r.id::text || r.values::text || r.body::text || r.icon || coalesce(r.parent_id::text, ''), '|' order by r.id) from public.page_rows as r), true);
select set_config('test.result', public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 2), 5, 2)::text, true);
select is(pg_temp.page_shape(1), 'x(y) b4 z', 'the block is gone, what was nested in it stays');
select is(pg_temp.page_shape(2), 't b1', 'and stands at the end of the target');
select is(current_setting('test.result')::jsonb, jsonb_build_object('version', 6, 'target_version', 3, 'block', (select p.body -> -1 from public.pages as p where p.id = pg_temp.i('a', 2))),
  'the result has both new versions and the added block');
select results_eq($$select pg_temp.version(1), pg_temp.version(2)$$, $$values (6, 3)$$, 'both versions grow');
select is(pg_temp.places(), 'a4>a2/e1 b1>a2 b2>a2/e1 b3>a2/e4 b4>a1 b6>a2/e1!', 'nested databases and the subpage go along, from the trash too');
select is((select string_agg(r.id::text || r.values::text || r.body::text || r.icon || coalesce(r.parent_id::text, ''), '|' order by r.id) from public.page_rows as r), current_setting('test.rows'), 'rows, content, images and icons are untouched');
select is((select b.content from public.page_blocks as b where b.id = pg_temp.i('b', 1)), '{"title":"Shopping","fresh":false,"settings":{"views":[{"id":"v1"},{"id":"v2"}]}}'::jsonb, 'the views too');
select is((select count(*)::int from public.page_fields as f where f.block_id = pg_temp.i('b', 1)), 2, 'and the columns');
select throws_ok($$update public.page_blocks set row_id = null where id = pg_temp.i('b', 2)$$, 'P0001', null, 'after the move the guard is closed again');

-- A tab that still has the old content
select throws_ok($$select public.save_page_body(pg_temp.i('a', 1), jsonb_build_array(pg_temp.db_block(1)), 5, '{}', array[pg_temp.i('b', 1)])$$, 'P0001', 'body_conflict', 'an old tab of the source cannot write the block back');
select throws_ok($$select public.save_page_body(pg_temp.i('a', 2), jsonb_build_array(pg_temp.text_block('t')), 2, '{}', '{}')$$, 'P0001', 'body_conflict', 'an old tab of the target cannot drop it');
select lives_ok($$select public.save_page_body(pg_temp.i('a', 1), (select p.body from public.pages as p where p.id = pg_temp.i('a', 1)), 6, array[pg_temp.i('b', 1)], '{}')$$, 'a save that says the block left');
select lives_ok($$select public.save_page_body(pg_temp.i('a', 1), (select p.body from public.pages as p where p.id = pg_temp.i('a', 1)), 6, '{}', array[pg_temp.i('b', 1)])$$, 'or that it came back');
select is((select b.page_id::text || coalesce(b.deleted_at::text, '') from public.page_blocks as b where b.id = pg_temp.i('b', 1)), pg_temp.i('a', 2)::text, 'does not touch a database of another page');
select throws_ok($$select public.move_page_database(pg_temp.i('b', 1), pg_temp.i('a', 2), 6, 3)$$, 'P0001', null, 'the same move sent twice changes nothing');

-- Out of a row, to the same page
select set_config('test.result', public.move_page_database(pg_temp.i('b', 2), pg_temp.i('a', 2), 3, 3)::text, true);
select is(pg_temp.places(), 'a4>a2/e1 b1>a2 b2>a2 b3>a2/e4 b4>a1 b6>a2/e1!', 'the database left the row');
select is(pg_temp.page_shape(2), 't b1 b2', 'the page has its block');
select results_eq($$select pg_temp.shape(r.body), r.body_version from public.page_rows as r where r.id = pg_temp.i('e', 1)$$, $$values ('image'::text, 4)$$, 'the row does not, and its image stays');
select is(current_setting('test.result')::jsonb - 'block', '{"version":4,"target_version":4}'::jsonb, 'the result has the versions of the row and of the page');

-- Pages from before documents keep null and still get a new version
update public.pages set body = null, body_version = 0 where id = pg_temp.i('a', 1);
select lives_ok($$select public.move_page_database(pg_temp.i('b', 4), pg_temp.i('a', 5), 0, 0)$$, 'between two pages without a document');
select results_eq($$select p.body, p.body_version from public.pages as p where p.id in (pg_temp.i('a', 1), pg_temp.i('a', 5))$$, $$values (null::jsonb, 1), (null::jsonb, 1)$$, 'null stays null');
update public.pages set body = (select jsonb_agg(pg_temp.text_block('t' || n.nr)) from generate_series(1, 1999) as n (nr)) where id = pg_temp.i('a', 1);
select lives_ok($$select public.move_page_database(pg_temp.i('b', 4), pg_temp.i('a', 1), 1, 1)$$, 'the last block that fits');
select public.move_page_database(pg_temp.i('b', 4), pg_temp.i('a', 5), 2, 2);

-- Deleting the page that lost it does not take it along
update public.pages set deleted_at = now() where id = pg_temp.i('a', 1);
select is(pg_temp.places(), 'a4>a2/e1 b1>a2 b2>a2 b3>a2/e4 b4>a5 b6>a2/e1!', 'the trash of the old page does not reach the moved databases');

-- ---------- Free plan ----------
select pg_temp.login('c');
insert into public.pages (id, title) values (pg_temp.i('c', 1), 'c1'), (pg_temp.i('c', 2), 'c2');
select public.create_page_database(pg_temp.i('c', n.nr), pg_temp.i('c', 1), null, '{}', '[]', '[]') from generate_series(11, 13) as n (nr);
select throws_ok($$select public.create_page_database(pg_temp.i('c', 14), pg_temp.i('c', 2), null, '{}', '[]', '[]')$$, 'P0001', 'limit_free:pages', 'the fourth database is over the limit');
select lives_ok($$select public.move_page_database(pg_temp.i('c', 11), pg_temp.i('c', 2), 0, 0)$$, 'with three databases one can still be moved');
select throws_ok($$insert into public.page_blocks (page_id, type) values (pg_temp.i('c', 2), 'table')$$, 'P0001', 'limit_free:pages', 'the limit itself stays');

-- ---------- Rows to another database ----------
select pg_temp.login('a');
insert into public.pages (id, title) values (pg_temp.i('a', 6), 'Rows'), (pg_temp.i('a', 7), 'Bought');
select public.create_page_database(pg_temp.i('b', 7), pg_temp.i('a', 6), null, '{"title":"From"}',
  '[{"id":"f0000000-0000-0000-0000-000000000010","name":"Thing","type":"text","is_title":true},
    {"id":"f0000000-0000-0000-0000-000000000011","name":" price","type":"number"},
    {"id":"f0000000-0000-0000-0000-000000000012","name":"Status","type":"status","config":{"options":[{"id":"o1","label":"New"},{"id":"o2","label":"Bought","color":"#111"},{"id":"o3","label":"Unused"}]}},
    {"id":"f0000000-0000-0000-0000-000000000013","name":"Shop","type":"select","config":{"options":[{"id":"s1","label":"Ikea"}]}},
    {"id":"f0000000-0000-0000-0000-000000000014","name":"Date","type":"date"},
    {"id":"f0000000-0000-0000-0000-000000000015","name":"Empty","type":"text"},
    {"id":"f0000000-0000-0000-0000-000000000016","name":"Renewal","type":"renewal","config":{"cycle_field_id":"f0000000-0000-0000-0000-000000000017","active_field_id":"f0000000-0000-0000-0000-000000000015"}},
    {"id":"f0000000-0000-0000-0000-000000000017","name":"Cost","type":"recurring"}]',
  '[{"id":"e0000000-0000-0000-0000-000000000011","values":{"f0000000-0000-0000-0000-000000000010":"Lamp","f0000000-0000-0000-0000-000000000011":5,"f0000000-0000-0000-0000-000000000012":"o1","f0000000-0000-0000-0000-000000000013":"s1"}},
    {"id":"e0000000-0000-0000-0000-000000000012","parent_id":"e0000000-0000-0000-0000-000000000011","values":{"f0000000-0000-0000-0000-000000000012":"o2","f0000000-0000-0000-0000-000000000013":"s1"}},
    {"id":"e0000000-0000-0000-0000-000000000013","values":{"f0000000-0000-0000-0000-000000000010":"Rug","f0000000-0000-0000-0000-000000000014":"2027-01-02"}},
    {"id":"e0000000-0000-0000-0000-000000000014","values":{"f0000000-0000-0000-0000-000000000010":"Desk"}},
    {"id":"e0000000-0000-0000-0000-000000000015","parent_id":"e0000000-0000-0000-0000-000000000014","values":{"f0000000-0000-0000-0000-000000000010":"Leg"}},
    {"id":"e0000000-0000-0000-0000-000000000016","values":{"f0000000-0000-0000-0000-000000000016":"2027-02-01","f0000000-0000-0000-0000-000000000017":{"amount":9,"cycle":"year"}}}]');
select public.create_page_database(pg_temp.i('b', 8), pg_temp.i('a', 7), null, '{"title":"To","fresh":true}',
  '[{"id":"f0000000-0000-0000-0000-000000000020","name":"Name","type":"text","is_title":true},
    {"id":"f0000000-0000-0000-0000-000000000021","name":"Price","type":"number"},
    {"id":"f0000000-0000-0000-0000-000000000022","name":"status","type":"status","config":{"options":[{"id":"x1","label":"new "},{"id":"o2","label":"Waiting"}],"default_option":"x1"}},
    {"id":"f0000000-0000-0000-0000-000000000023","name":"Date","type":"text"}]',
  '[{"id":"e0000000-0000-0000-0000-000000000020","values":{"f0000000-0000-0000-0000-000000000020":"Old"}}]');
select public.create_page_database(pg_temp.i('b', 9), pg_temp.i('a', 6), pg_temp.i('e', 11), '{"title":"Nested"}',
  '[{"id":"f0000000-0000-0000-0000-000000000030","name":"Name","type":"text","is_title":true}]', '[]');
-- A subrow in the trash has data as well
insert into public.page_rows (id, block_id, parent_id, values, position, deleted_at) values
  (pg_temp.i('e', 17), pg_temp.i('b', 7), pg_temp.i('e', 11), '{"f0000000-0000-0000-0000-000000000013":"s1"}', 9, now());
update public.page_rows set body = jsonb_build_array(pg_temp.db_block(9)), body_version = 2, icon = 'emoji:💡', remind = true where id = pg_temp.i('e', 11);
create function pg_temp.move(p_ids int[], p_missing jsonb default null, p_add boolean default true) returns jsonb language sql as $$
  select public.move_rows_to_database(pg_temp.i('b', 7), pg_temp.i('b', 8), (select array_agg(pg_temp.i('e', x.nr)) from unnest(p_ids) as x (nr)), p_missing, p_add) $$;
create function pg_temp.named(p_row int) returns jsonb language sql as $$
  select jsonb_object_agg(btrim(f.name), coalesce((select o.value -> 'label' from jsonb_array_elements(f.config -> 'options') as o where o.value -> 'id' = r.values -> f.id::text), r.values -> f.id::text))
  from public.page_rows as r join public.page_fields as f on f.block_id = r.block_id and r.values ? f.id::text where r.id = pg_temp.i('e', p_row) $$;
select set_config('test.before', pg_temp.everything(), true);

select is(pg_temp.move(array[11, 13]), '{"missing":[{"id":"f0000000-0000-0000-0000-000000000013","name":"Shop","type":"select","rows":3},{"id":"f0000000-0000-0000-0000-000000000014","name":"Date","type":"date","rows":1}]}'::jsonb,
  'the first try says what has no place: another type counts too, and so do subrows from the trash');
select is(pg_temp.move(array[11, 13], '[{"id":"f0000000-0000-0000-0000-000000000013","name":"Shop","type":"select","rows":1}]', false) -> 'missing' -> 0 ->> 'rows', '3', 'agreeing to lose less than there is now asks again');
select throws_ok($$select pg_temp.move(array[11, 99])$$, 'P0002', 'row_missing', 'a row that is gone');
select throws_ok($$select pg_temp.move('{}')$$, 'P0002', 'row_missing', 'no rows');
select throws_ok($$select pg_temp.move(array[17])$$, 'P0002', 'row_missing', 'a row from the trash');
select throws_ok($$select public.move_rows_to_database(pg_temp.i('b', 7), pg_temp.i('b', 7), array[pg_temp.i('e', 11)])$$, 'P0001', 'same_place', 'the same database');
select throws_ok($$select public.move_rows_to_database(pg_temp.i('b', 7), pg_temp.i('b', 9), array[pg_temp.i('e', 11)])$$, 'P0001', 'target_inside', 'a database inside the moved row');
select throws_ok($$select public.move_rows_to_database(pg_temp.i('b', 7), pg_temp.i('b', 6), array[pg_temp.i('e', 11)])$$, 'P0002', 'target_missing', 'a database in the trash');
select pg_temp.login('b');
select throws_ok($$select pg_temp.move(array[11])$$, 'P0002', 'target_missing', 'B does not move rows of A');
select pg_temp.login('a');
select is(pg_temp.everything(), current_setting('test.before'), 'after the questions and refusals everything is as before');

-- A failure after the columns were added
update public.page_fields set config = jsonb_build_object('options', (select jsonb_agg(jsonb_build_object('id', 'n' || n.nr, 'label', 'n' || n.nr)) from generate_series(1, 100) as n (nr))) where id = pg_temp.i('f', 22);
select set_config('test.before', pg_temp.everything(), true);
select throws_ok($$select pg_temp.move(array[11, 13], '[]')$$, 'P0001', 'options_limit', 'no room for a new option');
select is(pg_temp.everything(), current_setting('test.before'), 'leaves no added column');
update public.page_fields set config = '{"options":[{"id":"x1","label":"new "},{"id":"o2","label":"Waiting"}],"default_option":"x1"}' where id = pg_temp.i('f', 22);

select is(pg_temp.move(array[11, 13], '[]'), '{"moved":4}'::jsonb, 'with the columns added the rows go, subrows included');
select is(pg_temp.named(11), '{"Name":"Lamp","Price":5,"status":"new ","Shop":"Ikea"}'::jsonb, 'title, number and an option matched by name');
select is(pg_temp.named(12), '{"status":"Bought","Shop":"Ikea"}'::jsonb, 'a missing option was added');
select is(pg_temp.named(13), '{"Name":"Rug","Date 2":"2027-01-02"}'::jsonb, 'the same name with another type gets its own column');
select is((select jsonb_agg(o.value ->> 'label') from public.page_fields as f, jsonb_array_elements(f.config -> 'options') as o where f.id = pg_temp.i('f', 22)), '["new ","Waiting","Bought"]'::jsonb, 'only the used option');
select is((select count(distinct o.value ->> 'id')::int from public.page_fields as f, jsonb_array_elements(f.config -> 'options') as o where f.id = pg_temp.i('f', 22)), 3, 'an id already taken in the target is not repeated');
select is((select string_agg(right(r.id::text, 2) || coalesce('<' || right(r.parent_id::text, 2), ''), ' ' order by r.position) from public.page_rows as r where r.block_id = pg_temp.i('b', 8)), '20 11 12<11 17<11 13', 'at the end, in order, under their row');
select results_eq($$select r.body, r.body_version, r.icon, r.remind from public.page_rows as r where r.id = pg_temp.i('e', 11)$$, $$values (jsonb_build_array(pg_temp.db_block(9)), 2, 'emoji:💡'::text, true)$$, 'content, icon and reminder stay');
select is((select b.page_id from public.page_blocks as b where b.id = pg_temp.i('b', 9)), pg_temp.i('a', 7), 'a database inside goes to the page of the target');
select is((select b.content -> 'fresh' from public.page_blocks as b where b.id = pg_temp.i('b', 8)), 'false'::jsonb, 'the target no longer shows its start screen');

-- A child alone, a renewal date with the columns it points at, and data given up on purpose
select is(pg_temp.move(array[15]), '{"moved":1}'::jsonb, 'a child without its parent');
select is((select r.parent_id from public.page_rows as r where r.id = pg_temp.i('e', 15)), null, 'becomes a plain row');
select is(pg_temp.move(array[16], '[]') ->> 'moved', '1', 'old column types');
select is((select f.config from public.page_fields as f where f.block_id = pg_temp.i('b', 8) and f.type = 'renewal'),
  (select jsonb_build_object('cycle_field_id', f.id) from public.page_fields as f where f.block_id = pg_temp.i('b', 8) and f.type = 'recurring'), 'the renewal points at the copied column');
update public.page_rows set values = values || '{"f0000000-0000-0000-0000-000000000015":"Note"}' where id = pg_temp.i('e', 14);
select is(pg_temp.move(array[14], pg_temp.move(array[14]) -> 'missing', false) ->> 'moved', '1', 'agreeing to lose exactly this');
select is(pg_temp.named(14), '{"Name":"Desk"}'::jsonb, 'moves the rest');

-- Deeper levels exist only through the trash: row 22 had a trashed child 23 before it went under 21, and so did 25
insert into public.page_rows (id, block_id, parent_id, position, deleted_at) values
  (pg_temp.i('e', 21), pg_temp.i('b', 7), null, 21, null), (pg_temp.i('e', 22), pg_temp.i('b', 7), null, 22, null),
  (pg_temp.i('e', 23), pg_temp.i('b', 7), pg_temp.i('e', 22), 23, now()),
  (pg_temp.i('e', 24), pg_temp.i('b', 7), null, 24, null), (pg_temp.i('e', 25), pg_temp.i('b', 7), null, 25, null),
  (pg_temp.i('e', 26), pg_temp.i('b', 7), pg_temp.i('e', 25), 26, now());
update public.page_rows set parent_id = pg_temp.i('e', 21) where id = pg_temp.i('e', 22);
update public.page_rows set parent_id = pg_temp.i('e', 24) where id = pg_temp.i('e', 25);
update public.page_rows set deleted_at = null where id = pg_temp.i('e', 26);
create function pg_temp.tree(p_from int, p_to int) returns text language sql as $$
  select string_agg(right(r.block_id::text, 1) || ':' || right(r.id::text, 2) || coalesce('<' || right(r.parent_id::text, 2), '') || case when r.deleted_at is null then '' else '!' end, ' ' order by r.position)
  from public.page_rows as r where r.id between pg_temp.i('e', p_from) and pg_temp.i('e', p_to) $$;
select is(pg_temp.move(array[21]), '{"moved":3}'::jsonb, 'a trashed grandchild goes along');
select is(pg_temp.tree(21, 23), '8:21 8:22<21 8:23<22!', 'under its own row');
update public.page_rows set deleted_at = null where id = pg_temp.i('e', 23);
select is(pg_temp.tree(21, 23), '8:21 8:22<21 8:23<21', 'and can be restored there');
select is(pg_temp.move(array[24]), '{"moved":3}'::jsonb, 'one restored before the move');
select is(pg_temp.tree(24, 26), '8:24 8:25<24 8:26<24', 'goes as an ordinary subrow');

-- x1 is an option of the target only: here it is left over from a deleted option
insert into public.page_rows (id, block_id, values, position) values
  (pg_temp.i('e', 27), pg_temp.i('b', 7), '{"f0000000-0000-0000-0000-000000000010":"Shelf","f0000000-0000-0000-0000-000000000012":"x1","f0000000-0000-0000-0000-000000000013":"gone"}', 27);
select is(pg_temp.move(array[27]), '{"moved":1}'::jsonb, 'a row with leftover option ids');
select is(pg_temp.named(27), '{"Name":"Shelf"}'::jsonb, 'does not turn them into options of the target');

select * from finish();
rollback;
