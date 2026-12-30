-- The conversation with the person's own AI in the desktop app. Its consent is a row of mcp_connections with a fixed
-- client_id, PROGRAM_CLIENT_ID in src/features/desktop-ai/consent.ts. Removes nothing and runs BEFORE the code.

-- ---------- Age ----------

alter table public.profiles add column adult_confirmed_at timestamptz;

create function public.stamp_adult_confirmation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- The database sets the date, and it cannot be taken back
  new.adult_confirmed_at := case
    when old.adult_confirmed_at is not null then old.adult_confirmed_at
    when new.adult_confirmed_at is not null then now()
  end;
  return new;
end;
$$;
revoke execute on function public.stamp_adult_confirmation() from public, anon, authenticated;
create trigger profiles_adult_stamp before update of adult_confirmed_at on public.profiles
  for each row execute function public.stamp_adult_confirmation();

-- ---------- Conversations ----------

-- Who answers in it; null = the assistant of the app
alter table public.assistant_conversations
  add column ai text check (ai in ('chatgpt', 'claude', 'gemini'));

-- ---------- Limits ----------

-- Apart from reads and changes, so that the 25 changes a month of connected apps stay as they were
alter table public.mcp_usage
  add column desktop_reads integer not null default 0 check (desktop_reads >= 0),
  add column desktop_changes integer not null default 0 check (desktop_changes >= 0);

-- Takes one read or one request for a change before it runs. p_user and p_connection come from the
-- server after it checks the session. A consent given again is another row: a request that began with the old one stops.
create function public.use_desktop_ai(p_user uuid, p_connection uuid, p_message uuid, p_kind text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Europe/Warsaw')::date;
  v_max integer;
  v_used integer;
begin
  if p_kind is null or p_kind not in ('read', 'change') then
    raise exception 'unknown_kind';
  end if;
  -- One at a time per account, together with use_mcp(): parallel requests cannot pass the limit
  perform pg_advisory_xact_lock(hashtextextended('mcp:' || p_user::text, 0));

  if not exists (
    select 1 from public.profiles as p
    join public.mcp_connections as c on c.user_id = p.user_id
    where p.user_id = p_user and p.deletion_requested_at is null
      and p.age_confirmed_at is not null and p.adult_confirmed_at is not null
      and c.id = p_connection and c.client_id = '5f0d3c1e-8a47-4b6e-9d21-7c3be5a80f14' and c.ended_at is null
  ) then
    return jsonb_build_object('ok', false, 'reason', 'closed');
  end if;

  -- The lock makes stopping the answer wait, so nothing is counted for one that has just ended
  perform 1 from public.assistant_messages as m
  join public.assistant_conversations as v on v.id = m.conversation_id and v.user_id = m.user_id
  where m.id = p_message and m.user_id = p_user and m.role = 'assistant' and m.status = 'pending'
    and m.created_at > now() - interval '10 minutes' and v.ai is not null
  for share of m;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'ended');
  end if;

  v_max := case p_kind when 'read' then 5000 else 500 end;
  select case p_kind when 'read' then u.desktop_reads else u.desktop_changes end into v_used
  from public.mcp_usage as u where u.user_id = p_user and u.day = v_today;
  if coalesce(v_used, 0) >= v_max then
    return jsonb_build_object('ok', false, 'reason', 'day', 'used', v_used, 'max', v_max);
  end if;

  insert into public.mcp_usage as u (user_id, day, desktop_reads, desktop_changes)
  values (p_user, v_today, (p_kind = 'read')::integer, (p_kind = 'change')::integer)
  on conflict (user_id, day) do update
    set desktop_reads = u.desktop_reads + excluded.desktop_reads, desktop_changes = u.desktop_changes + excluded.desktop_changes;
  return jsonb_build_object('ok', true, 'day', v_today);
end;
$$;
revoke execute on function public.use_desktop_ai(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.use_desktop_ai(uuid, uuid, uuid, text) to service_role;

-- A request that changed nothing does not count. p_day is the day that use_desktop_ai() gave.
create function public.return_desktop_change(p_user uuid, p_day date)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.mcp_usage as u set desktop_changes = greatest(u.desktop_changes - 1, 0)
  where u.user_id = p_user and u.day = p_day;
$$;
revoke execute on function public.return_desktop_change(uuid, date) from public, anon, authenticated;
grant execute on function public.return_desktop_change(uuid, date) to service_role;

-- Saves with the answer that it was given this source. In one statement, because an AI reads several modules at once.
-- p_count: for example '23 bloki'; null = seen only on the way. False = the answer has ended.
create function public.note_desktop_read(p_user uuid, p_message uuid, p_source text, p_count text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.assistant_messages as m
  set sources = case when p_source = any (m.sources) then m.sources else array_append(m.sources, p_source) end,
    details = case
      when p_count is null or exists (
        select 1 from jsonb_array_elements(coalesce(m.details -> 'counts', '[]'::jsonb)) as c (pair)
        where c.pair ->> 0 = p_source and (c.pair ->> 1 <> '' or p_count = '')
      ) then m.details
      else jsonb_set(
        m.details, '{counts}',
        coalesce(m.details -> 'counts', '[]'::jsonb) || jsonb_build_array(jsonb_build_array(p_source, p_count))
      )
    end
  where m.id = p_message and m.user_id = p_user and m.role = 'assistant' and m.status = 'pending'
    and exists (
      select 1 from public.assistant_conversations as v
      where v.id = m.conversation_id and v.user_id = m.user_id and v.ai is not null
    );
  return found;
end;
$$;
revoke execute on function public.note_desktop_read(uuid, uuid, text, text) from public, anon, authenticated;
grant execute on function public.note_desktop_read(uuid, uuid, text, text) to service_role;
