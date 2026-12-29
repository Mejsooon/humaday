-- A paid plan point: its payment is an ordinary trip expense linked to the point, as with bookings. Only adds a nullable
-- column; the old code does not read it.
alter table public.trip_points add unique (id, user_id);
alter table public.money_transactions
  add column point_id uuid,
  add foreign key (point_id, user_id) references public.trip_points (id, user_id) on delete set null (point_id);
create index money_transactions_point_id_idx on public.money_transactions (point_id) where point_id is not null;

-- trip_restore: body from 20261226100000_podroze.sql plus point_id
create or replace function public.trip_restore(p_snapshot jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := (p_snapshot #>> '{trip,id}')::uuid;
begin
  perform 1 from public.trips as t where t.id = v_id and t.user_id = auth.uid() for update;
  if not found then
    raise exception 'trip_not_found' using errcode = 'P0002';
  end if;
  -- Only rows of this trip, and payments only of its bookings and points
  if exists (
      select 1
      from jsonb_array_elements(
        (p_snapshot -> 'points') || (p_snapshot -> 'bookings') || (p_snapshot -> 'items') || (p_snapshot -> 'payments')
      ) as r (value)
      where (r.value ->> 'trip_id')::uuid is distinct from v_id or (r.value ->> 'user_id')::uuid is distinct from auth.uid()
    )
    or exists (
      select 1 from jsonb_array_elements(p_snapshot -> 'payments') as m (value)
      where m.value ->> 'booking_id' is not null
        and not exists (
          select 1 from jsonb_array_elements(p_snapshot -> 'bookings') as b (value)
          where b.value ->> 'id' = m.value ->> 'booking_id'
        )
    )
    or exists (
      select 1 from jsonb_array_elements(p_snapshot -> 'payments') as m (value)
      where m.value ->> 'point_id' is not null
        and not exists (
          select 1 from jsonb_array_elements(p_snapshot -> 'points') as x (value)
          where x.value ->> 'id' = m.value ->> 'point_id'
        )
    ) then
    raise exception 'snapshot_invalid' using errcode = '22023';
  end if;

  update public.trips as t
  set title = o.title, country = o.country, route = o.route, lat = o.lat, lon = o.lon, tz = o.tz,
      start_date = o.start_date, end_date = o.end_date, people = o.people, budget = o.budget,
      stay = o.stay, stay_address = o.stay_address, stay_lat = o.stay_lat, stay_lon = o.stay_lon,
      template = o.template, color = o.color, in_calendar = o.in_calendar, in_money = o.in_money,
      keep = o.keep, restored = o.restored, packing_seen = o.packing_seen, deleted_at = o.deleted_at
  from jsonb_populate_record(null::public.trips, p_snapshot -> 'trip') as o
  where t.id = v_id;

  update public.money_transactions as t set deleted_at = now()
  where t.trip_id = v_id and t.deleted_at is null
    and not exists (
      select 1 from jsonb_array_elements(p_snapshot -> 'payments') as m (value) where (m.value ->> 'id')::uuid = t.id
    );

  delete from public.trip_points as p where p.trip_id = v_id;
  insert into public.trip_points
  select o.* from jsonb_populate_recordset(null::public.trip_points, p_snapshot -> 'points') as o;
  delete from public.trip_items as i where i.trip_id = v_id;
  insert into public.trip_items
  select o.* from jsonb_populate_recordset(null::public.trip_items, p_snapshot -> 'items') as o;
  -- Deleting unlinks payments from bookings and points; they get them back below
  delete from public.trip_bookings as b where b.trip_id = v_id;
  insert into public.trip_bookings
  select o.* from jsonb_populate_recordset(null::public.trip_bookings, p_snapshot -> 'bookings') as o;

  update public.money_transactions as t
  set kind = o.kind, date = o.date, description = o.description, amount = o.amount, category_id = o.category_id,
      income_other = o.income_other, account_id = o.account_id, to_account_id = o.to_account_id,
      booking_id = o.booking_id, point_id = o.point_id, outside = o.outside, deleted_at = o.deleted_at
  from jsonb_populate_recordset(null::public.money_transactions, p_snapshot -> 'payments') as o
  where t.id = o.id and t.trip_id = v_id;
end;
$$;

-- A point to the trash. Its payment stays and, without a live point, is one of the other expenses (point_id stays, so it
-- is the point's again after a restore); p_keep false = it goes with the point and comes back with it.
create function public.delete_trip_point(p_id uuid, p_keep boolean)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.trip_points as p set deleted_at = now()
  where p.id = p_id and p.user_id = auth.uid() and p.deleted_at is null;
  if not found then
    raise exception 'point_not_found' using errcode = 'P0002';
  end if;
  if p_keep is false then
    update public.money_transactions as t set deleted_at = now() where t.point_id = p_id and t.deleted_at is null;
  end if;
end;
$$;
revoke execute on function public.delete_trip_point(uuid, boolean) from public, anon;
grant execute on function public.delete_trip_point(uuid, boolean) to authenticated;

create function public.trip_point_back()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.money_transactions as t set deleted_at = null
  where t.point_id = new.id and t.deleted_at = old.deleted_at;
  return null;
end;
$$;
create trigger trip_point_back after update of deleted_at on public.trip_points
  for each row when (old.deleted_at is not null and new.deleted_at is null)
  execute function public.trip_point_back();
revoke execute on function public.trip_point_back() from public, anon, authenticated;
