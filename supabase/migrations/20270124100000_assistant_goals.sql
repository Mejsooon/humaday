-- Goals in the memory of the assistant and conversations that it starts by itself (spec 2026-12-27).
-- Deletes nothing and runs BEFORE the code: the old code writes no new column, and the defaults fit its rows. Until the code
-- with consent version 8 is out nobody has that consent, so no new notification is made.

-- 1. Memory: a thing gets a kind, and a goal also a reason and what it is about --------------------------------------------

alter table public.assistant_memories
  add column kind text not null default 'plain' constraint assistant_memories_kind_check
    check (kind in ('plain', 'goal', 'difficulty', 'preference', 'mood')),
  add column reason text constraint assistant_memories_reason_check check (char_length(reason) between 1 and 160),
  add column is_main boolean not null default false,
  add column area text constraint assistant_memories_area_check
    check (area in ('sport', 'money', 'learn', 'projects', 'habits', 'travel', 'food')),
  -- No foreign key: names are read with the rights of the person, so a foreign id shows nothing
  add column link_kind text constraint assistant_memories_link_kind_check
    check (link_kind in ('template', 'account', 'course', 'project', 'habit', 'trip')),
  add column link_id uuid,
  add column target_amount numeric(12, 2) constraint assistant_memories_amount_check check (target_amount > 0),
  add column target_on date,
  add column origin text not null default 'chat' constraint assistant_memories_origin_check
    check (origin in ('chat', 'settings', 'habit', 'project', 'onboarding')),
  -- When the person last said that it is still true
  add column confirmed_at timestamptz,
  add constraint assistant_memories_link_check check ((link_kind is null) = (link_id is null)),
  add constraint assistant_memories_goal_check check (
    kind = 'goal'
    or (reason is null and not is_main and area is null and link_kind is null and target_amount is null and target_on is null)
  );

create unique index assistant_memories_one_main_idx on public.assistant_memories (user_id) where is_main;

-- A new most important goal takes the place of the one before
create function public.keep_one_main_goal()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.assistant_memories as m set is_main = false
  where m.user_id = new.user_id and m.is_main and m.id <> new.id;
  return new;
end;
$$;
revoke execute on function public.keep_one_main_goal() from public, anon, authenticated;
create trigger assistant_memories_one_main
  before insert or update of is_main on public.assistant_memories
  for each row when (new.is_main) execute function public.keep_one_main_goal();

-- 2. What the assistant wants to talk about ---------------------------------------------------------------------------------

-- The conversation gets the id of its row, so opening the notification twice opens the same one
create table public.assistant_nudges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- For example "block:<id>": the same thing does not come back soon
  topic text not null,
  for_date date not null,
  -- Names and numbers for the first message
  facts jsonb not null,
  is_health boolean not null,
  opened_at timestamptz,
  -- Paid for. Only the server writes it, so deleting the conversation does not make room for a second one.
  reserved_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index assistant_nudges_day_idx on public.assistant_nudges (user_id, for_date);

alter table public.assistant_nudges enable row level security;
create policy "assistant_nudges_select_own" on public.assistant_nudges
  for select to authenticated
  using (user_id = (select auth.uid()) and (not is_health or (select public.health_data_allowed())));
create policy "assistant_nudges_update_own" on public.assistant_nudges
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.assistant_nudges from anon, authenticated;
grant select on public.assistant_nudges to authenticated;
grant update (opened_at) on public.assistant_nudges to authenticated;
grant all on public.assistant_nudges to service_role;

-- 3. The notification -------------------------------------------------------------------------------------------------------

alter table public.notification_settings add column nudge_enabled boolean not null default true;

alter table public.notifications
  drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in (
    'habit', 'block', 'renewal', 'sport', 'renewed', 'record', 'streak',
    'today', 'summary', 'ask', 'week', 'limit', 'risk', 'meal', 'flight', 'checkin', 'payment', 'bedtime', 'nudge'
  ));
alter table public.push_log
  drop constraint push_log_kind_check,
  add constraint push_log_kind_check check (kind in (
    'habit', 'block', 'renewal', 'sport', 'renewed', 'record', 'streak',
    'today', 'summary', 'ask', 'week', 'limit', 'risk', 'meal', 'flight', 'checkin', 'payment', 'bedtime', 'night', 'nudge'
  ));

-- A notification about a training is hidden together with its row above
drop policy "notifications_health_consent" on public.notifications;
create policy "notifications_health_consent" on public.notifications
  as restrictive for select to authenticated
  using (
    (kind not in ('sport', 'meal', 'bedtime', 'record', 'week') or (select public.health_data_allowed()))
    and (kind <> 'nudge' or ref in (select n.id::text from public.assistant_nudges as n))
  );

do $$
declare
  c_old constant text := 'delete from public.notifications as n';
  v_def text := pg_get_functiondef('public.purge_withdrawn_health()'::regprocedure);
begin
  if position(c_old in v_def) = 0 then
    raise exception 'purge_withdrawn_health: the notifications were not found';
  end if;
  execute replace(v_def, c_old, 'delete from public.notifications as nn
      where nn.user_id = v_id and nn.kind = ''nudge''
        and nn.ref in (select g.id::text from public.assistant_nudges as g where g.user_id = v_id and g.is_health);
      delete from public.assistant_nudges as g where g.user_id = v_id and g.is_health;
      ' || c_old);
end;
$$;

-- At 18:00 of the person: one thing that has not worked out three times, or a goal that the plan forgets. No model here, it
-- starts with the click. At most one a day and two a week. The same topic waits 14 days, and 60 after two that were not opened.
create function public.add_assistant_nudges(p_now timestamptz, p_user uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  u record;
  c record;
  v_day date;
  v_id uuid;
begin
  if p_user is null then
    delete from public.assistant_nudges as n where n.created_at < p_now - interval '90 days';
  end if;

  for u in
    select p.user_id, lt.local_ts,
      'calendar' = any (s.read_modules) as calendar_on,
      'sport' = any (s.read_modules) and p.health_consent is not false as sport_on,
      'learn' = any (s.read_modules) and 'nauka' = any (p.modules) as learn_on,
      'projects' = any (s.read_modules) and 'projekty' = any (p.modules) as projects_on,
      'money' = any (s.read_modules) and 'pieniadze' = any (p.modules)
        and 'travel' = any (s.read_modules) and 'podroze' = any (p.modules) as budget_on,
      s.memory_on and p.health_consent is not false as memory_on
    from public.profiles as p
    join public.assistant_settings as s on s.user_id = p.user_id
    cross join lateral (
      select case when p.timezone in (select tzn.name from pg_catalog.pg_timezone_names as tzn)
        then p_now at time zone p.timezone end as local_ts
    ) as lt
    left join public.notification_settings as ns on ns.user_id = p.user_id
    where p.deletion_requested_at is null and p.assistant_enabled and (p_user is null or p.user_id = p_user)
      -- CONSENT_VERSION in the app: the first text that tells about these notifications
      and s.consented_at is not null and s.consent_version >= 8
      and s.returns_on and coalesce(ns.nudge_enabled, true)
      and lt.local_ts::time >= time '18:00' and lt.local_ts::time < time '18:15'
  loop
    -- An error of one account does not stop the others
    begin
      v_day := u.local_ts::date;
      continue when exists (select 1 from public.assistant_nudges as n where n.user_id = u.user_id and n.for_date = v_day)
        or (select count(*) from public.assistant_nudges as n where n.user_id = u.user_id and n.for_date > v_day - 7) >= 2;

      select x.* into c
      from (
        -- The same block of a series, marked as not done since it was last done or changed
        select 1 as nr, 'block:' || b.id as topic, false as is_health, 'Asystent · zmienimy coś w planie?' as body,
          left(b.title, 80) || ': nie wyszło ' || case count(*) when 3 then 'trzeci' when 4 then 'czwarty' when 5 then 'piąty' else 'kolejny' end || ' raz' as title,
          jsonb_build_object('kind', 'missed', 'title', b.title, 'times', count(*), 'blockId', b.id,
            'reasons', coalesce(jsonb_agg(distinct st.reason) filter (where st.reason is not null), '[]'::jsonb)) as facts
        from public.blocks as b
        join public.block_statuses as st on st.block_id = b.id
        where u.calendar_on and b.user_id = u.user_id and jsonb_typeof(b.recurrence) = 'object'
          and st.status = 'missed' and st.occurrence_date > v_day - 14 and st.occurrence_date <= v_day
          and (b.updated_at is null or st.decided_at > b.updated_at)
          and not exists (
            select 1 from public.block_statuses as d
            where d.block_id = b.id and d.status in ('done', 'partial') and d.occurrence_date > st.occurrence_date and d.occurrence_date <= v_day)
        group by b.id
        having count(*) >= 3
        union all
        -- The same training: of one template, or planned under the same name
        select 1, 'training:' || w.what, true, 'Asystent · zmienimy coś w planie?',
          left(max(w.title), 80) || ': nie wyszło ' || case count(*) when 3 then 'trzeci' when 4 then 'czwarty' when 5 then 'piąty' else 'kolejny' end || ' raz',
          jsonb_build_object('kind', 'missed', 'title', max(w.title), 'times', count(*),
            'reasons', coalesce(jsonb_agg(distinct w.skip_reason) filter (where w.skip_reason is not null), '[]'::jsonb))
        from (
          select coalesce(ss.template_id::text, md5(ss.type || ':' || lower(btrim(ss.title)))) as what,
            ss.title, ss.skip_reason, ss.skipped_at, ss.start_local
          from public.sport_sessions as ss
          left join public.workout_templates as wt on wt.id = ss.template_id
          where u.sport_on and ss.user_id = u.user_id and ss.start_local::date > v_day - 14 and ss.start_local::date <= v_day
            -- A changed plan starts from the beginning, and a deleted one (only its date is left) does not count
            and (ss.start_local::date >= wt.plan_since or (ss.template_id is null and ss.template_date is null))
        ) as w
        where w.skipped_at is not null and not exists (
          select 1 from public.sport_sessions as d
          where d.user_id = u.user_id and d.completed and d.start_local > w.start_local and d.start_local::date <= v_day
            and coalesce(d.template_id::text, md5(d.type || ':' || lower(btrim(d.title)))) = w.what)
        group by w.what
        having count(*) >= 3
        union all
        -- shortcut: a day moved many times over a longer time counts whole; keep a log of moves when that is too much
        select 2, 'block:' || b.id, false, 'Asystent · poszukamy lepszej pory?',
          left(b.title, 80) || ': przełożone ' || case sum(st.moves) when 3 then 'trzeci' when 4 then 'czwarty' when 5 then 'piąty' else 'kolejny' end || ' raz',
          jsonb_build_object('kind', 'moved', 'title', b.title, 'times', sum(st.moves), 'blockId', b.id, 'reasons', '[]'::jsonb)
        from public.blocks as b
        join public.block_statuses as st on st.block_id = b.id
        where u.calendar_on and b.user_id = u.user_id and st.moves > 0 and st.moved_at > p_now - interval '14 days'
          and (b.updated_at is null or st.moved_at > b.updated_at)
          and not exists (
            select 1 from public.block_statuses as d
            where d.block_id = b.id and d.status in ('done', 'partial') and d.decided_at > st.moved_at)
        group by b.id
        having sum(st.moves) >= 3
        union all
        -- A new trip that takes at least half of what a goal still needs. One that the assistant has added was talked over.
        (select 3, 'trip:' || t.id, false, 'Asystent · sprawdzimy budżet?',
          '„' || left(t.title, 60) || '” i „' || left(m.text, 60) || '” w tym samym czasie',
          jsonb_build_object('kind', 'budget', 'title', t.title, 'tripId', t.id, 'goalId', m.id)
        from public.trips as t
        join public.assistant_memories as m on m.user_id = t.user_id and m.kind = 'goal' and m.area = 'money'
          and m.target_amount is not null and m.target_on >= t.start_date
        cross join lateral (
          select m.target_amount - greatest(0, coalesce((
            -- As in money_balances, which knows only the person who is signed in
            select a.start_amount + coalesce((
              select sum(case when tr.kind = 'transfer' and tr.to_account_id = a.id then tr.amount
                when tr.kind in ('expense', 'transfer') then -tr.amount else tr.amount end)
              from public.money_transactions as tr
              where a.id in (tr.account_id, tr.to_account_id) and tr.deleted_at is null and not tr.outside and tr.date <= v_day
                and (tr.date > a.start_date or (tr.date = a.start_date and tr.import_id is null and tr.created_at > a.start_set_at))
            ), 0)
            from public.money_accounts as a
            where m.link_kind = 'account' and a.id = m.link_id and a.user_id = u.user_id and a.deleted_at is null and a.start_date <= v_day
          ), 0)) as missing
        ) as g
        where u.budget_on and u.memory_on and t.user_id = u.user_id and t.deleted_at is null and t.start_date > v_day
          and t.created_at > p_now - interval '3 days' and t.created_at <= p_now
          and g.missing > 0 and t.budget >= g.missing / 2
          and not exists (
            select 1 from public.assistant_changes as ch
            where ch.user_id = u.user_id and ch.created_at > p_now - interval '4 days' and position(t.id::text in ch.undo::text) > 0)
        order by m.is_main desc, m.target_on
        limit 1)
        union all
        -- The most important goal is near and the next 7 days have nothing for it. Only areas that have a plan of days.
        select 4, 'goal:' || m.id, m.area = 'sport',
          'Asystent · termin za ' || public.pl_count(m.target_on - v_day, 'dzień', 'dni', 'dni') || ', a na 7 dni nic w planie',
          left(m.text, 80), jsonb_build_object('kind', 'deadline', 'title', m.text, 'goalId', m.id, 'days', m.target_on - v_day)
        from public.assistant_memories as m
        where u.memory_on and m.user_id = u.user_id and m.is_main and m.target_on > v_day and m.target_on <= v_day + 30
          and case m.area
            when 'sport' then u.sport_on
              and not exists (select 1 from public.workout_templates as wt where wt.user_id = u.user_id and cardinality(wt.weekdays) > 0)
              and not exists (
                select 1 from public.sport_sessions as ss
                where ss.user_id = u.user_id and ss.skipped_at is null and not ss.draft and ss.start_local::date > v_day and ss.start_local::date <= v_day + 7)
            when 'learn' then u.learn_on and not exists (
              select 1 from public.block_occurrences(u.user_id, v_day + 1, v_day + 7) as o
              join public.learn_course_blocks as lb on lb.block_id = o.block_id)
            when 'projects' then u.projects_on and not exists (
              select 1 from public.block_occurrences(u.user_id, v_day + 1, v_day + 7) as o
              join public.project_blocks as pb on pb.block_id = o.block_id)
            else false end
      ) as x
      where not exists (
          select 1 from public.assistant_nudges as n
          where n.user_id = u.user_id and n.topic = x.topic and n.for_date > v_day - 14)
        and not (
          exists (select 1 from public.assistant_nudges as n where n.user_id = u.user_id and n.topic = x.topic and n.for_date > v_day - 60)
          and (
            select count(*) = 2 and bool_and(l.opened_at is null)
            from (
              select n.opened_at from public.assistant_nudges as n
              where n.user_id = u.user_id and n.topic = x.topic order by n.for_date desc limit 2
            ) as l))
      order by x.nr, x.topic
      limit 1;
      continue when not found;

      insert into public.assistant_nudges (user_id, topic, for_date, facts, is_health, created_at)
      values (u.user_id, c.topic, v_day, c.facts, c.is_health, p_now)
      on conflict do nothing
      returning id into v_id;
      if v_id is not null then
        insert into public.notifications (user_id, kind, ref, for_date, title, body, url, created_at)
        values (u.user_id, 'nudge', v_id::text, v_day, c.title, c.body, '/rozmowy/' || v_id, p_now);
      end if;
    exception when others then
      raise warning 'add_assistant_nudges: account skipped (%)', sqlstate;
    end;
  end loop;
end;
$$;
revoke execute on function public.add_assistant_nudges(timestamptz, uuid) from public, anon, authenticated;

-- dispatch_notifications sends what is new in the last 15 minutes
select cron.schedule('rhytm-assistant-nudges', '*/5 * * * *', 'select public.add_assistant_nudges(now())');

-- 4. The cost of the first message ------------------------------------------------------------------------------------------

alter table public.assistant_requests drop constraint assistant_requests_kind_check;
alter table public.assistant_requests
  add constraint assistant_requests_kind_check check (kind in ('question', 'deep', 'plan', 'return', 'voice', 'nudge'));

-- Once for a conversation, and it uses up no question. Books 0.10 USD at once like a return; the real cost replaces it later.
-- p_user comes from the server after it checks the session. A foreign conversation breaks the composite key (23503).
create function public.reserve_assistant_nudge(p_user uuid, p_conversation uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan text;
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('assistant:' || p_user::text, 0));

  select p.plan into v_plan from public.profiles as p
  where p.user_id = p_user and p.assistant_enabled and p.deletion_requested_at is null;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'disabled');
  end if;
  if not exists (select 1 from public.assistant_nudges as n where n.id = p_conversation and n.user_id = p_user and n.reserved_at is null) then
    return jsonb_build_object('ok', false, 'reason', 'today');
  end if;
  if public.assistant_spent(p_user) >= public.assistant_cost_limit(v_plan) then
    return jsonb_build_object('ok', false, 'reason', 'cost');
  end if;

  update public.assistant_nudges as n set reserved_at = now() where n.id = p_conversation;
  insert into public.assistant_requests (user_id, conversation_id, kind, status, cost_usd, finished_at)
  values (p_user, p_conversation, 'nudge', 'done', 0.10, now())
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;
revoke execute on function public.reserve_assistant_nudge(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reserve_assistant_nudge(uuid, uuid) to service_role;

-- 5. The export after a withdrawn consent -------------------------------------------------------------------------------------

create or replace function public.export_health_data()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_table text;
  v_rows jsonb;
  v_result jsonb := '{}';
begin
  if v_user is null then
    raise exception 'not_authenticated';
  end if;
  -- The tables with a "<table>_health_consent" policy, and the nudges, of which a policy hides those about training
  foreach v_table in array array[
    'sleep_logs', 'workout_templates', 'workout_template_items', 'template_skips', 'sport_sessions', 'runs', 'activities',
    'gym_sets', 'food_goals', 'food_entries', 'assistant_nudges'
  ] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]'') from public.%I as t where t.user_id = $1', v_table)
      into v_rows using v_user;
    v_result := v_result || jsonb_build_object(v_table, v_rows);
  end loop;
  return v_result;
end;
$$;
