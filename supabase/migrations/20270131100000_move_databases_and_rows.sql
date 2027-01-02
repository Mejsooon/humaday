-- Moving a database to another page and rows to another database (docs/superpowers/specs/2027-01-01-lista-mejsona-design.md,
-- sections 4 and 5). Ids stay, so row content, images, links and open tabs keep pointing at the same things.
-- Runs BEFORE the code is deployed. It removes nothing, and the code from before it works on it unchanged.

-- page_blocks_tree_guard: the body from 20261229100000_strony_dokument.sql, except that move_page_database may take a
-- database out of a row. The setting names that one database, lasts until the end of the function and cannot be set
-- through the API, which runs only functions of this schema.
create or replace function public.page_blocks_tree_guard()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_row_deleted timestamptz;
  v_block_deleted timestamptz;
  v_block_id uuid;
  v_row_values jsonb;
  v_block_title text;
begin
  if tg_op = 'UPDATE' and new.row_id is distinct from old.row_id
    and (new.row_id is not null or current_setting('rhytm.moving_database', true) is distinct from new.id::text) then
    raise exception 'Bazy nie można przenieść do innego wiersza';
  end if;
  if new.row_id is null or (tg_op = 'UPDATE' and new.page_id = old.page_id and new.user_id = old.user_id
    and (old.deleted_at is null or new.deleted_at is not null)) then
    return new;
  end if;

  select r.deleted_at, r.values, b.id, b.deleted_at, b.content ->> 'title'
  into v_row_deleted, v_row_values, v_block_id, v_block_deleted, v_block_title
  from public.page_rows as r
  join public.page_blocks as b on b.id = r.block_id
  where r.id = new.row_id and r.user_id = new.user_id and b.page_id = new.page_id
  for share;
  if not found then
    raise exception 'Nie znaleziono wiersza bazy' using errcode = 'P0002';
  end if;

  if new.deleted_at is null and (v_row_deleted is not null or v_block_deleted is not null) then
    if pg_trigger_depth() > 1 then
      return null;
    end if;
    raise exception 'parent_in_trash' using detail = coalesce(case
      when v_block_deleted is not null then v_block_title
      else (select v_row_values ->> f.id::text from public.page_fields as f where f.block_id = v_block_id and f.is_title limit 1)
    end, '');
  end if;
  return new;
end;
$$;

-- page_blocks_plan_limit: the body from 20261229100000_strony_dokument.sql, except that a live database moved from a page
-- that already counts does not take another place in the limit
create or replace function public.page_blocks_plan_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.deleted_at is null
    and (tg_op = 'INSERT' or old.deleted_at is not null or new.page_id <> old.page_id)
    and coalesce(current_setting('rhytm.module_create', true), '') <> 'on'
    and exists (
      select 1 from public.pages as p
      where p.id = new.page_id and p.deleted_at is null and not p.is_system
        and coalesce(p.template_key, '') not in ('books', 'projects', 'websites')
    )
    and not (tg_op = 'UPDATE' and old.deleted_at is null and new.user_id = old.user_id and exists (
      select 1 from public.pages as p
      where p.id = old.page_id and p.deleted_at is null and not p.is_system
        and coalesce(p.template_key, '') not in ('books', 'projects', 'websites')
    )) then
    perform public.check_plan_limit(new.user_id, 'pages');
  end if;
  return new;
end;
$$;

-- The document without blocks of this database, at any depth; blocks nested in a removed one take its place
create function public.page_doc_without(p_doc jsonb, p_id uuid)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_block jsonb;
  v_children jsonb;
  v_result jsonb := '[]'::jsonb;
begin
  -- null (a page from before documents) stays null, and parts without the block are copied as they are
  if p_doc is null or position(p_id::text in p_doc::text) = 0 then
    return p_doc;
  end if;
  for v_block in select e.value from jsonb_array_elements(p_doc) with ordinality as e (value, nr) order by e.nr loop
    v_children := case when jsonb_typeof(v_block -> 'children') = 'array' then public.page_doc_without(v_block -> 'children', p_id) end;
    if v_block ->> 'type' = 'database' and v_block #>> '{props,ref}' = p_id::text then
      v_result := v_result || coalesce(v_children, '[]'::jsonb);
    else
      v_result := v_result || jsonb_build_array(
        case when v_children is null then v_block else jsonb_set(v_block, '{children}', v_children) end
      );
    end if;
  end loop;
  return v_result;
end;
$$;

-- Every row and database that a place (a page, or a row on it) lies inside, up to the top page
create function public.page_place_above(p_page_id uuid, p_row_id uuid)
returns table (row_id uuid, block_id uuid)
language sql
stable
security invoker
set search_path = ''
as $$
  with recursive above as (
    select p_page_id as page_id, p_row_id as row_id, null::uuid as block_id
    union
    select x.page_id, x.row_id, x.block_id
    from above as a
    cross join lateral (
      select b.page_id, b.row_id, b.id as block_id
      from public.page_rows as r join public.page_blocks as b on b.id = r.block_id
      where r.id = a.row_id
      union all
      select p.parent_id, p.row_id, null::uuid
      from public.pages as p
      where a.row_id is null and p.id = a.page_id and p.parent_id is not null
    ) as x
  )
  select a.row_id, a.block_id from above as a
$$;

-- Databases and subpages inside these rows, at every level and from the trash too, go to the page the rows are on now.
-- Level by level, because the guards look for a row whose database is already on the new page.
create function public.page_rows_contents_follow(p_rows uuid[], p_page_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_rows uuid[] := p_rows;
  v_blocks uuid[];
begin
  while cardinality(v_rows) > 0 loop
    update public.pages as p set parent_id = p_page_id
    where p.row_id = any (v_rows) and p.user_id = auth.uid() and p.parent_id is distinct from p_page_id;
    select coalesce(array_agg(b.id), '{}') into v_blocks
    from public.page_blocks as b where b.row_id = any (v_rows) and b.user_id = auth.uid();
    update public.page_blocks as b set page_id = p_page_id
    where b.id = any (v_blocks) and b.page_id <> p_page_id;
    select coalesce(array_agg(r.id), '{}') into v_rows
    from public.page_rows as r where r.block_id = any (v_blocks) and r.user_id = auth.uid();
  end loop;
end;
$$;

-- p_version: of the document the database is in now (a page, or a row when it lies in one). p_target_version: of the
-- target page. Both grow, so a tab with the older content gets body_conflict instead of writing the block back.
-- Returns {version, target_version, block}: the new version of the document it left and of the target page, and the block
-- added there, for a tab that has the target open.
create function public.move_page_database(p_id uuid, p_page_id uuid, p_version int, p_target_version int)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_block public.page_blocks;
  v_target public.pages;
  v_source public.pages;
  v_row public.page_rows;
  v_version int;
  v_new_block jsonb := jsonb_build_object(
    'id', gen_random_uuid(), 'type', 'database', 'props', jsonb_build_object('ref', p_id, 'from', ''), 'children', '[]'::jsonb
  );
begin
  select * into v_block from public.page_blocks as b where b.id = p_id and b.user_id = auth.uid();
  if not found then
    raise exception 'Nie znaleziono bazy' using errcode = 'P0002';
  end if;
  -- Always pages by id, then the row, then the database: the order in which content saves take them
  perform 1 from public.pages as p
  where p.id in (v_block.page_id, p_page_id) and p.user_id = auth.uid()
  order by p.id for update;
  if v_block.row_id is not null then
    select * into v_row from public.page_rows as r where r.id = v_block.row_id and r.user_id = auth.uid() for update;
  end if;
  -- Read again: another move may have finished while this one waited
  perform 1 from public.page_blocks as b
  where b.id = p_id and b.page_id = v_block.page_id and b.row_id is not distinct from v_block.row_id and b.deleted_at is null
  for update;
  if not found then
    raise exception 'Nie znaleziono bazy' using errcode = 'P0002';
  end if;
  select * into v_source from public.pages as p where p.id = v_block.page_id and p.user_id = auth.uid();
  select * into v_target from public.pages as p where p.id = p_page_id and p.user_id = auth.uid();
  if v_target.id is null or v_target.deleted_at is not null or v_target.is_system then
    raise exception 'target_missing' using errcode = 'P0002';
  end if;
  if v_source.id is null or v_source.deleted_at is not null or v_source.is_system or v_row.deleted_at is not null then
    raise exception 'Nie znaleziono bazy' using errcode = 'P0002';
  end if;
  if v_block.row_id is null and v_block.page_id = p_page_id then
    raise exception 'same_place';
  end if;
  if exists (select 1 from public.page_place_above(p_page_id, null) as a where a.block_id = p_id) then
    raise exception 'target_inside';
  end if;
  if p_target_version is distinct from v_target.body_version
    or p_version is distinct from (case when v_block.row_id is null then v_source.body_version else v_row.body_version end) then
    raise exception 'body_conflict';
  end if;
  -- The limits of the app (MAX_DOC_BLOCKS, MAX_PAGE_BYTES), lower than the ones of the table: above them the target could
  -- no longer be saved
  if jsonb_array_length(v_target.body || v_new_block) > 2000 or octet_length((v_target.body || v_new_block)::text) > 1000000 then
    raise exception 'target_full' using errcode = '23514';
  end if;

  if v_block.row_id is null then
    update public.pages as p
    set body = public.page_doc_without(p.body, p_id), body_version = p.body_version + 1
    where p.id = v_block.page_id
    returning p.body_version into v_version;
  else
    update public.page_rows as r
    set body = public.page_doc_without(r.body, p_id), body_version = r.body_version + 1
    where r.id = v_block.row_id
    returning r.body_version into v_version;
  end if;
  -- null stays null: reading such a page adds its databases at the end
  update public.pages as p
  set body = public.page_doc_without(p.body, p_id) || jsonb_build_array(v_new_block), body_version = p.body_version + 1
  where p.id = p_page_id;

  perform set_config('rhytm.moving_database', p_id::text, true);
  update public.page_blocks as b
  set page_id = p_page_id, row_id = null,
    position = (select coalesce(max(x.position), -1) + 1 from public.page_blocks as x where x.page_id = p_page_id)
  where b.id = p_id;
  perform set_config('rhytm.moving_database', '', true);
  perform public.page_rows_contents_follow(
    (select array_agg(r.id) from public.page_rows as r where r.block_id = p_id and r.user_id = auth.uid()), p_page_id
  );
  return jsonb_build_object('version', v_version, 'target_version', p_target_version + 1, 'block', v_new_block);
end;
$$;

-- Rows with their subrows go to the end of another database. Columns match by name and type, the title goes to the
-- title, options match by name and missing ones are added.
-- p_missing null = the first try: when some data has no column there, nothing changes and the result is
-- {missing: [{id, name, type, rows}]}. p_add true adds those columns; p_add false drops their data, but only when the
-- list still equals p_missing, the one the person saw. Otherwise the current list comes back and nothing changes.
create function public.move_rows_to_database(p_from uuid, p_to uuid, p_ids uuid[], p_missing jsonb default null, p_add boolean default true)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_to public.page_blocks;
  v_all uuid[];
  v_tree uuid[];
  v_map jsonb;
  v_missing jsonb;
  v_field record;
  v_option record;
  v_new_id uuid;
  v_name text;
  v_options jsonb;
  v_chosen jsonb;
  v_option_map jsonb := '{}'::jsonb;
  v_position int;
begin
  if p_from = p_to then
    raise exception 'same_place';
  end if;
  -- Pages first, as in move_page_database: two moves at once wait instead of blocking each other
  perform 1 from public.pages as p
  where p.user_id = auth.uid() and p.id in (select b.page_id from public.page_blocks as b where b.id in (p_from, p_to))
  order by p.id for update;
  perform 1 from public.page_blocks as b
  where b.id in (p_from, p_to) and b.user_id = auth.uid()
  order by b.id for update;
  if (
    select count(*) from public.page_blocks as b join public.pages as p on p.id = b.page_id
    where b.id in (p_from, p_to) and b.user_id = auth.uid() and b.deleted_at is null and p.deleted_at is null and not p.is_system
  ) < 2 then
    raise exception 'target_missing' using errcode = 'P0002';
  end if;
  select * into v_to from public.page_blocks as b where b.id = p_to;
  perform 1 from public.page_fields as f where f.block_id in (p_from, p_to) order by f.id for update;

  perform 1 from public.page_rows as r
  where r.id = any (p_ids) and r.block_id = p_from and r.user_id = auth.uid() and r.deleted_at is null
  order by r.id for update;
  if coalesce(cardinality(p_ids), 0) = 0 or (
    select count(*) from public.page_rows as r
    where r.id = any (p_ids) and r.block_id = p_from and r.user_id = auth.uid() and r.deleted_at is null
  ) < (select count(distinct x.id) from unnest(p_ids) as x (id)) then
    raise exception 'row_missing' using errcode = 'P0002';
  end if;
  -- Subrows at every level and from the trash too: they return under their row. Read again after locking, because one may
  -- have been added meanwhile.
  v_all := p_ids;
  loop
    with recursive tree as (
      select r.id from public.page_rows as r where r.id = any (p_ids)
      union
      select r.id from tree as t join public.page_rows as r on r.parent_id = t.id
    )
    select array_agg(t.id) into v_tree from tree as t;
    exit when v_tree <@ v_all;
    v_all := v_tree;
    perform 1 from public.page_rows as r where r.id = any (v_all) order by r.id for update;
  end loop;
  v_all := v_tree;
  if exists (select 1 from public.page_place_above(v_to.page_id, v_to.row_id) as a where a.row_id = any (v_all)) then
    raise exception 'target_inside';
  end if;

  -- Columns with the same name and type pair up in order
  select coalesce(jsonb_object_agg(s.id, t.id), '{}'::jsonb) into v_map
  from (
    select f.id, f.is_title, case when f.is_title then '' else f.type || ':' || lower(btrim(f.name)) end as key,
      row_number() over (partition by f.is_title, f.type, lower(btrim(f.name)) order by f.position, f.id) as nr
    from public.page_fields as f where f.block_id = p_from
  ) as s
  join (
    select f.id, f.is_title, case when f.is_title then '' else f.type || ':' || lower(btrim(f.name)) end as key,
      row_number() over (partition by f.is_title, f.type, lower(btrim(f.name)) order by f.position, f.id) as nr
    from public.page_fields as f where f.block_id = p_to
  ) as t on t.is_title = s.is_title and t.key = s.key and t.nr = s.nr;

  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'type', m.type, 'rows', m.rows) order by m.position, m.id), '[]'::jsonb)
  into v_missing
  from (
    select f.id, f.name, f.type, f.position, count(*) as rows
    from public.page_fields as f
    join public.page_rows as r on r.id = any (v_all)
      and coalesce(r.values -> f.id::text, 'null'::jsonb) not in ('null'::jsonb, '""'::jsonb, 'false'::jsonb)
    where f.block_id = p_from and not v_map ? f.id::text
    group by f.id
  ) as m;
  if v_missing <> '[]'::jsonb and (p_missing is null or (not p_add and p_missing <> v_missing)) then
    return jsonb_build_object('missing', v_missing);
  end if;

  if p_add then
    for v_field in
      select f.* from public.page_fields as f
      join jsonb_array_elements(v_missing) as m on (m.value ->> 'id')::uuid = f.id
      order by f.position, f.id
    loop
      -- The same name with another type may already be there
      v_name := v_field.name;
      for v_position in 2..1000 loop
        exit when not exists (
          select 1 from public.page_fields as f where f.block_id = p_to and lower(btrim(f.name)) = lower(btrim(v_name))
        );
        v_name := left(v_field.name, 55) || ' ' || v_position;
      end loop;
      v_new_id := gen_random_uuid();
      insert into public.page_fields (id, block_id, name, type, config, position)
      values (v_new_id, p_to, v_name, v_field.type, v_field.config,
        (select coalesce(max(f.position), -1) + 1 from public.page_fields as f where f.block_id = p_to));
      v_map := v_map || jsonb_build_object(v_field.id, v_new_id);
    end loop;
    -- An old renewal date points at other columns of its database
    update public.page_fields as f
    set config = (f.config - 'cycle_field_id' - 'active_field_id') || jsonb_strip_nulls(jsonb_build_object(
      'cycle_field_id', v_map -> (f.config ->> 'cycle_field_id'), 'active_field_id', v_map -> (f.config ->> 'active_field_id')
    ))
    where f.block_id = p_to and f.config ?| array['cycle_field_id', 'active_field_id']
      and f.id::text in (select v_map ->> (m.value ->> 'id') from jsonb_array_elements(v_missing) as m);
  end if;

  -- Options used in the moved rows, for columns that were already there
  for v_field in
    select f.id, f.config, (v_map ->> f.id::text)::uuid as target_id
    from public.page_fields as f
    where f.block_id = p_from and f.type in ('select', 'status') and not f.is_title and v_map ? f.id::text
      and not exists (select 1 from jsonb_array_elements(v_missing) as m where m.value ->> 'id' = f.id::text)
  loop
    select coalesce(f.config -> 'options', '[]'::jsonb) into v_options from public.page_fields as f where f.id = v_field.target_id;
    for v_option in
      select e.value, e.value ->> 'id' as id
      from jsonb_array_elements(coalesce(v_field.config -> 'options', '[]'::jsonb)) with ordinality as e (value, nr)
      where exists (select 1 from public.page_rows as r where r.id = any (v_all) and r.values ->> v_field.id::text = e.value ->> 'id')
      order by e.nr
    loop
      select e.value into v_chosen from jsonb_array_elements(v_options) with ordinality as e (value, nr)
      where lower(btrim(e.value ->> 'label')) = lower(btrim(v_option.value ->> 'label'))
      order by e.nr limit 1;
      if not found then
        if jsonb_array_length(v_options) >= 100 then
          raise exception 'options_limit';
        end if;
        v_chosen := v_option.value;
        if exists (select 1 from jsonb_array_elements(v_options) as e where e.value ->> 'id' = v_option.id) then
          v_chosen := v_chosen || jsonb_build_object('id', gen_random_uuid());
        end if;
        v_options := v_options || jsonb_build_array(v_chosen);
      end if;
      v_option_map := jsonb_set(v_option_map, array[v_field.id::text],
        coalesce(v_option_map -> v_field.id::text, '{}'::jsonb) || jsonb_build_object(v_option.id, v_chosen -> 'id'));
    end loop;
    update public.page_fields as f set config = f.config || jsonb_build_object('options', v_options)
    where f.id = v_field.target_id and coalesce(f.config -> 'options', '[]'::jsonb) <> v_options;
  end loop;

  -- A value that is no option of its column (the option was deleted) stays behind: in the target its id could mean
  -- something else.
  -- One statement: the key (parent_id, block_id) is checked at its end, when a row and its subrows are all there
  select coalesce(max(r.position), -1) into v_position from public.page_rows as r where r.block_id = p_to;
  with recursive tree as (
    select r.id, r.position, r.id as root_id, r.position as root_position, 0 as depth
    from public.page_rows as r where r.id = any (v_all) and (r.parent_id is null or r.parent_id <> all (v_all))
    union all
    select r.id, r.position, t.root_id, t.root_position, t.depth + 1
    from tree as t join public.page_rows as r on r.parent_id = t.id
  )
  update public.page_rows as r
  set block_id = p_to,
    parent_id = case when r.parent_id = any (v_all) then r.parent_id end,
    position = v_position + n.nr::int,
    values = (r.values - (select array_agg(f.id::text) from public.page_fields as f where f.block_id = p_from))
      || coalesce((
        select jsonb_object_agg(v_map ->> k.key, coalesce(v_option_map -> k.key -> (k.value #>> '{}'), k.value))
        from jsonb_each(r.values) as k join public.page_fields as f on f.id::text = k.key and f.block_id = p_from
        where v_map ? k.key
          and (f.is_title or f.type not in ('select', 'status') or f.config -> 'options' @> jsonb_build_array(jsonb_build_object('id', k.value)))
      ), '{}'::jsonb)
  from (
    select t.id, row_number() over (order by t.root_position, t.root_id, t.depth, t.position, t.id) as nr from tree as t
  ) as n
  where r.id = n.id;
  perform public.page_rows_contents_follow(v_all, v_to.page_id);

  -- A database that still shows its start screen would hide the rows
  update public.page_blocks as b set content = b.content || '{"fresh": false}'::jsonb
  where b.id = p_to and b.content -> 'fresh' = 'true'::jsonb;
  return jsonb_build_object('moved', cardinality(v_all));
end;
$$;

revoke execute on function public.page_blocks_tree_guard() from public, anon, authenticated;
revoke execute on function public.page_blocks_plan_limit() from public, anon, authenticated;
revoke execute on function public.page_doc_without(jsonb, uuid) from public, anon;
revoke execute on function public.page_place_above(uuid, uuid) from public, anon;
revoke execute on function public.page_rows_contents_follow(uuid[], uuid) from public, anon;
revoke execute on function public.move_page_database(uuid, uuid, int, int) from public, anon;
revoke execute on function public.move_rows_to_database(uuid, uuid, uuid[], jsonb, boolean) from public, anon;
grant execute on function public.page_doc_without(jsonb, uuid) to authenticated;
grant execute on function public.page_place_above(uuid, uuid) to authenticated;
grant execute on function public.page_rows_contents_follow(uuid[], uuid) to authenticated;
grant execute on function public.move_page_database(uuid, uuid, int, int) to authenticated;
grant execute on function public.move_rows_to_database(uuid, uuid, uuid[], jsonb, boolean) to authenticated;
