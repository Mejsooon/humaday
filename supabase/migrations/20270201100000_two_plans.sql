-- Two plans, Free and Pro (decided on 2026-12-29). Free has no limits on modules and entries, Ultra is gone, and the connected
-- apps make up to 250 changes a month on Free during the beta.
-- Accounts on Ultra move to Pro; no entries are changed or deleted. It runs BEFORE the code: the old code works on this
-- database, while the new code does not know the plan 'ultra'.

-- ---------- Ultra ----------

update public.profiles as p set plan = 'pro' where p.plan = 'ultra';
alter table public.profiles drop constraint profiles_plan_check;
alter table public.profiles add constraint profiles_plan_check check (plan in ('free', 'pro'));

-- Requests per month. An unknown plan or kind gets 0.
create or replace function public.assistant_limit(p_plan text, p_kind text)
returns integer
language sql
immutable
set search_path = ''
as $$
  select coalesce(case p_kind
    when 'question' then case p_plan when 'free' then 10 when 'pro' then 100 end
    when 'deep' then case p_plan when 'free' then 0 when 'pro' then 30 end
    when 'plan' then case p_plan when 'free' then 1 when 'pro' then 8 end
  end, 0);
$$;
revoke execute on function public.assistant_limit(text, text) from public, anon, authenticated;

-- USD per month. An unknown plan gets 0.
create or replace function public.assistant_cost_limit(p_plan text)
returns numeric
language sql
immutable
set search_path = ''
as $$
  select coalesce(case p_plan when 'free' then 1 when 'pro' then 5 end, 0)::numeric;
$$;
revoke execute on function public.assistant_cost_limit(text) from public, anon, authenticated;

-- ---------- No limits on modules and entries ----------

drop trigger food_recipes_plan_limit on public.food_recipes;
drop trigger food_recipes_plan_limit_back on public.food_recipes;
drop trigger learn_books_plan_limit on public.learn_books;
drop trigger learn_books_plan_limit_back on public.learn_books;
drop trigger learn_courses_plan_limit on public.learn_courses;
drop trigger learn_courses_plan_limit_back on public.learn_courses;
drop trigger projects_plan_limit on public.projects;
drop trigger projects_plan_limit_back on public.projects;
drop trigger trips_plan_limit on public.trips;
drop trigger page_rows_plan_limit on public.page_rows;
drop trigger page_blocks_plan_limit on public.page_blocks;
drop trigger pages_plan_limit on public.pages;
drop trigger workout_templates_plan_limit on public.workout_templates;
drop trigger habits_plan_limit on public.habits;
drop trigger habit_schedules_plan_limit on public.habit_schedules;
drop trigger profiles_modules_limit on public.profiles;

drop function public.module_plan_limit();
drop function public.trips_plan_limit();
drop function public.page_rows_plan_limit();
drop function public.page_blocks_plan_limit();
drop function public.pages_plan_limit();
drop function public.workout_templates_plan_limit();
drop function public.habits_plan_limit();
drop function public.habit_schedules_plan_limit();
drop function public.profile_modules_limit();
drop function public.check_plan_limit(uuid, text, int);
drop function public.habit_is_active(uuid, date);

-- The two rules below are not limits; they only lived in the functions dropped above.

-- A version of a habit keeps its habit and its date
create function public.habit_schedule_key_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'habit_schedule_key' using errcode = '42501';
end;
$$;
revoke execute on function public.habit_schedule_key_guard() from public, anon, authenticated;
create trigger habit_schedules_key_guard before update on public.habit_schedules
  for each row when ((new.habit_id, new.valid_from) is distinct from (old.habit_id, old.valid_from))
  execute function public.habit_schedule_key_guard();

-- Modules without repeats and in a fixed order; the check of the column rejects an unknown one
create function public.order_profile_modules()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  c_all constant text[] := array['pieniadze', 'nauka', 'projekty', 'podroze', 'odzywianie'];
begin
  if new.modules <@ c_all then
    new.modules := array(
      select m.name from unnest(c_all) with ordinality as m (name, nr)
      where m.name = any (new.modules)
      order by m.nr
    );
  end if;
  return new;
end;
$$;
revoke execute on function public.order_profile_modules() from public, anon, authenticated;
create trigger profiles_order_modules before update of modules on public.profiles
  for each row execute function public.order_profile_modules();

-- ---------- Changes by the connected apps ----------

-- The body from 20270125100000_mcp_guards.sql with 250 changes a month on Free (25 before) and without Ultra
create or replace function public.use_mcp(p_user uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Warsaw')::date;
  v_plan text;
  v_max integer;
  v_used integer;
begin
  if p_kind is null or p_kind not in ('read', 'change') then
    raise exception 'unknown_kind';
  end if;
  -- One at a time per account: parallel requests cannot pass the limit
  perform pg_advisory_xact_lock(hashtextextended('mcp:' || p_user::text, 0));

  select p.plan into v_plan from public.profiles as p
  where p.user_id = p_user and p.deletion_requested_at is null and p.age_confirmed_at is not null;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;

  v_max := case p_kind when 'read' then 5000 else 500 end;
  select case p_kind when 'read' then u.reads else u.changes end into v_used
  from public.mcp_usage as u where u.user_id = p_user and u.day = v_today;
  if coalesce(v_used, 0) >= v_max then
    return jsonb_build_object('ok', false, 'reason', 'day', 'used', v_used, 'max', v_max);
  end if;

  -- An unknown plan is limited like Free
  if p_kind = 'change' and v_plan <> 'pro' then
    v_max := 250;
    select coalesce(sum(u.changes), 0)::integer into v_used from public.mcp_usage as u
    where u.user_id = p_user and u.day >= date_trunc('month', v_today)::date;
    if v_used >= v_max then
      return jsonb_build_object('ok', false, 'reason', 'month', 'used', v_used, 'max', v_max);
    end if;
  end if;

  insert into public.mcp_usage as u (user_id, day, reads, changes)
  values (p_user, v_today, (p_kind = 'read')::integer, (p_kind = 'change')::integer)
  on conflict (user_id, day) do update set reads = u.reads + excluded.reads, changes = u.changes + excluded.changes;
  return jsonb_build_object('ok', true, 'day', v_today);
end;
$$;
revoke execute on function public.use_mcp(uuid, text) from public, anon, authenticated;
grant execute on function public.use_mcp(uuid, text) to service_role;
