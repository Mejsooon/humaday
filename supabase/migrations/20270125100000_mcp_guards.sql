-- Apps connected through MCP (Claude, ChatGPT): what their tokens may reach, the connections and the limits.
-- A token of such an app is a full session of the user, so without this it could read every table with no help of our
-- server. Removes nothing and runs BEFORE the code and before the OAuth server is turned on.
--
-- The secret lives in Vault as 'humaday_mcp_secret' and in Vercel as MCP_SECRET. Without it no app gets in.

-- ---------- Connections ----------

-- One row is one consent. A change of the modules ends the row and adds another, so the history of consents stays.
create table public.mcp_connections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- auth.oauth_clients (id). Without a foreign key: the history outlives the registration of the app.
  client_id uuid not null,
  client_name text not null check (char_length(client_name) between 1 and 60),
  read_modules text[] not null check (
    read_modules <@ array['calendar', 'projects', 'sport', 'habits', 'money', 'learn', 'travel', 'food']
    and cardinality(read_modules) between 1 and 8
  ),
  change_modules text[] not null check (change_modules <@ read_modules and cardinality(change_modules) <= 8),
  consent_version smallint not null check (consent_version > 0),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (id, user_id)
);
create index mcp_connections_user_id_idx on public.mcp_connections (user_id);
create unique index mcp_connections_open_idx on public.mcp_connections (user_id, client_id) where ended_at is null;
create trigger mcp_connections_row_limit before insert on public.mcp_connections
  for each row execute function public.row_limit('500');

-- Only the person gives and ends a consent: an app could otherwise widen its own
alter table public.mcp_connections enable row level security;
create policy "mcp_connections_select_own" on public.mcp_connections
  for select to authenticated using (user_id = (select auth.uid()));
create policy "mcp_connections_insert_own" on public.mcp_connections
  for insert to authenticated
  with check (user_id = (select auth.uid()) and (select auth.jwt() ->> 'client_id') is null);
create policy "mcp_connections_end_own" on public.mcp_connections
  for update to authenticated
  using (user_id = (select auth.uid()) and ended_at is null and (select auth.jwt() ->> 'client_id') is null)
  with check (user_id = (select auth.uid()) and ended_at is not null);
revoke all on public.mcp_connections from anon, authenticated;
grant select on public.mcp_connections to authenticated;
grant insert (client_id, client_name, read_modules, change_modules, consent_version) on public.mcp_connections to authenticated;
grant update (ended_at) on public.mcp_connections to authenticated;
grant all on public.mcp_connections to service_role;

-- The date in the history of consents is ours, not the one sent
create function public.stamp_mcp_connection_end()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.ended_at := now();
  return new;
end;
$$;
revoke execute on function public.stamp_mcp_connection_end() from public, anon, authenticated;
create trigger mcp_connections_stamp_end before update of ended_at on public.mcp_connections
  for each row execute function public.stamp_mcp_connection_end();

-- Which app made a change; null = the assistant in Rozmowy
alter table public.assistant_changes
  add column connection_id uuid,
  add foreign key (connection_id, user_id)
    references public.mcp_connections (id, user_id) on delete set null (connection_id);
create index assistant_changes_connection_id_idx on public.assistant_changes (connection_id);

-- ---------- Tokens of apps ----------

-- As in 20270123100000_account_state.sql, with the first part added
create or replace function public.check_request()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_method text := current_setting('request.method', true);
  -- The gateway cuts /rest/v1 off; a path left with it must not lock anyone out of confirming the age
  v_path text := regexp_replace(coalesce(current_setting('request.path', true), ''), '^/?(rest/v1/)?', '/');
  v_client text := auth.jwt() ->> 'client_id';
  v_given text;
  v_secret text;
begin
  -- A token of a connected app: only through our server, only while the person keeps the connection, also for reading
  if v_client is not null then
    v_given := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-mcp-secret';
    select ds.decrypted_secret into v_secret from vault.decrypted_secrets as ds where ds.name = 'humaday_mcp_secret';
    -- Digests, so that the time of comparing tells nothing about the secret
    if coalesce(v_secret, '') = '' or v_given is null
      or extensions.digest(v_given, 'sha256') <> extensions.digest(v_secret, 'sha256')
      or not public.account_open()
      or not exists (
        select 1 from auth.sessions as s
        where s.id::text = auth.jwt() ->> 'session_id' and s.user_id = auth.uid()
      )
      or not exists (
        select 1 from public.mcp_connections as c
        where c.user_id = auth.uid() and c.client_id::text = v_client and c.ended_at is null
      )
    then
      raise sqlstate 'PT403' using message = 'app_refused';
    end if;
    return;
  end if;

  -- PostgREST opens a read-only transaction for these
  if v_method in ('GET', 'HEAD', 'OPTIONS') or auth.uid() is null or public.account_open() then
    return;
  end if;
  if (v_method, v_path) in (
    -- Confirming the age, restoring the account and forgetting its photo (columns: guard_closed_profile)
    ('PATCH', '/profiles'),
    -- Signing out
    ('DELETE', '/push_subscriptions'),
    -- Reads only
    ('POST', '/rpc/export_health_data')
  ) then
    return;
  end if;
  raise sqlstate 'PT403' using message = 'account_closed';
end;
$$;

-- Files do not go through PostgREST, and no tool for apps needs them
create policy "app_tokens_no_files" on storage.objects
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'client_id') is null)
  with check ((select auth.jwt() ->> 'client_id') is null);

-- ---------- Limits ----------

-- Counts only, without what was asked. Days are those of Warsaw, as the months of assistant_used().
create table public.mcp_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  reads integer not null default 0 check (reads >= 0),
  changes integer not null default 0 check (changes >= 0),
  primary key (user_id, day)
);
alter table public.mcp_usage enable row level security;
create policy "mcp_usage_select_own" on public.mcp_usage
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.mcp_usage from anon, authenticated;
grant select on public.mcp_usage to authenticated;
grant all on public.mcp_usage to service_role;

-- Takes one read or one request for a change before it runs. p_user comes from the server after it checks the token.
-- 25 changes a month on Free; the numbers for a day stop an app that runs in a loop.
create function public.use_mcp(p_user uuid, p_kind text)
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
  if p_kind = 'change' and v_plan not in ('pro', 'ultra') then
    v_max := 25;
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

-- A request that changed nothing does not count. p_day is the day that use_mcp() gave.
create function public.return_mcp_change(p_user uuid, p_day date)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.mcp_usage as u set changes = greatest(u.changes - 1, 0) where u.user_id = p_user and u.day = p_day;
$$;
revoke execute on function public.return_mcp_change(uuid, date) from public, anon, authenticated;
grant execute on function public.return_mcp_change(uuid, date) to service_role;
