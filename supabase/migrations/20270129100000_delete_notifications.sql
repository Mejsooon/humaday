-- "Delete all" in the notification list. A deleted row stays as an empty marker until the 30-day cleanup:
-- (kind, ref, for_date) is what stops cron from adding the same reminder again.
-- Existing data is not touched.

alter table public.notifications add column deleted_at timestamptz;

create policy "notifications_not_deleted" on public.notifications
  as restrictive for select to authenticated
  using (deleted_at is null);

-- p_until: the newest entry the person saw, so one that came in the meantime stays
create function public.delete_notifications(p_until timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- Marked as sent, so cron neither pushes an empty text nor counts them in the summary after the quiet night.
  -- read_at stays as it was: reading a nudge means the person opened it.
  insert into public.push_log (user_id, kind, ref, for_date)
  select nt.user_id, nt.kind, nt.ref, nt.for_date
  from public.notifications as nt
  where nt.user_id = v_user
    and nt.deleted_at is null
    and nt.created_at <= p_until
    and nt.created_at > now() - interval '2 days'
  on conflict (kind, ref, for_date) do nothing;

  update public.notifications as nt
  set deleted_at = now(), title = '', body = '', url = ''
  where nt.user_id = v_user
    and nt.deleted_at is null
    and nt.created_at <= p_until;
end;
$$;
revoke execute on function public.delete_notifications(timestamptz) from public, anon;
grant execute on function public.delete_notifications(timestamptz) to authenticated;
