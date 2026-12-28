-- The notification about something that has not worked out three times, without the assistant: it needs no consent to a model,
-- comes to every account that has not turned it off, and opens the place in the plan. The two kinds about goals are gone
-- together with the goals on the screen. No data is deleted.

-- At 18:00 of the person. At most one a day and two a week. The same topic waits 14 days, and 60 after two that were not read.
create or replace function public.add_assistant_nudges(p_now timestamptz, p_user uuid default null)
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
  v_block uuid;
  v_url text;
begin
  if p_user is null then
    delete from public.assistant_nudges as n where n.created_at < p_now - interval '90 days';
  end if;

  for u in
    select p.user_id, lt.local_ts, p.health_consent is not false as sport_on
    from public.profiles as p
    cross join lateral (
      select case when p.timezone in (select tzn.name from pg_catalog.pg_timezone_names as tzn)
        then p_now at time zone p.timezone end as local_ts
    ) as lt
    left join public.notification_settings as ns on ns.user_id = p.user_id
    where p.deletion_requested_at is null and (p_user is null or p.user_id = p_user)
      and coalesce(ns.nudge_enabled, true)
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
        select 1 as nr, 'block:' || b.id as topic, false as is_health, 'Kalendarz · zmień porę albo skróć blok' as body,
          left(b.title, 80) || ': nie wyszło ' || case count(*) when 3 then 'trzeci' when 4 then 'czwarty' when 5 then 'piąty' else 'kolejny' end || ' raz' as title,
          jsonb_build_object('kind', 'missed', 'title', b.title, 'times', count(*), 'blockId', b.id,
            'reasons', coalesce(jsonb_agg(distinct st.reason) filter (where st.reason is not null), '[]'::jsonb)) as facts
        from public.blocks as b
        join public.block_statuses as st on st.block_id = b.id
        where b.user_id = u.user_id and jsonb_typeof(b.recurrence) = 'object'
          and st.status = 'missed' and st.occurrence_date > v_day - 14 and st.occurrence_date <= v_day
          and (b.updated_at is null or st.decided_at > b.updated_at)
          and not exists (
            select 1 from public.block_statuses as d
            where d.block_id = b.id and d.status in ('done', 'partial') and d.occurrence_date > st.occurrence_date and d.occurrence_date <= v_day)
        group by b.id
        having count(*) >= 3
        union all
        -- The same training: of one template, or planned under the same name
        select 1, 'training:' || w.what, true, 'Sport · zmień porę albo skróć trening',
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
        select 2, 'block:' || b.id, false, 'Kalendarz · poszukaj lepszej pory',
          left(b.title, 80) || ': przełożone ' || case sum(st.moves) when 3 then 'trzeci' when 4 then 'czwarty' when 5 then 'piąty' else 'kolejny' end || ' raz',
          jsonb_build_object('kind', 'moved', 'title', b.title, 'times', sum(st.moves), 'blockId', b.id, 'reasons', '[]'::jsonb)
        from public.blocks as b
        join public.block_statuses as st on st.block_id = b.id
        where b.user_id = u.user_id and st.moves > 0 and st.moved_at > p_now - interval '14 days'
          and (b.updated_at is null or st.moved_at > b.updated_at)
          and not exists (
            select 1 from public.block_statuses as d
            where d.block_id = b.id and d.status in ('done', 'partial') and d.decided_at > st.moved_at)
        group by b.id
        having sum(st.moves) >= 3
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
        v_block := (c.facts ->> 'blockId')::uuid;
        v_url := case when v_block is null then '/sport' else '/kalendarz?widok=dzien&data=' || coalesce((
          select min(o.start_ts) from public.block_occurrences(u.user_id, v_day, v_day + 60) as o
          where o.block_id = v_block and o.start_ts > u.local_ts)::date, v_day) end;
        insert into public.notifications (user_id, kind, ref, for_date, title, body, url, created_at)
        values (u.user_id, 'nudge', v_id::text, v_day, c.title, c.body, v_url, p_now);
      end if;
    exception when others then
      raise warning 'add_assistant_nudges: account skipped (%)', sqlstate;
    end;
  end loop;
end;
$$;
revoke execute on function public.add_assistant_nudges(timestamptz, uuid) from public, anon, authenticated;

-- A notification is deleted after 30 days and the silence is counted over 60, so the reading is kept with the nudge.
-- The older ones, which open a conversation, are marked by the conversation itself.
-- shortcut: a click on a push does not mark the notification as read; add it when people miss notifications they did open.
create function public.mark_nudge_read()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.assistant_nudges as n set opened_at = new.read_at
  where n.id::text = new.ref and n.user_id = new.user_id and n.opened_at is null;
  return null;
end;
$$;
revoke execute on function public.mark_nudge_read() from public, anon, authenticated;

create trigger notifications_mark_nudge_read
after update of read_at on public.notifications
for each row
when (new.kind = 'nudge' and old.read_at is null and new.read_at is not null and new.url not like '/rozmowy/%')
execute function public.mark_nudge_read();
