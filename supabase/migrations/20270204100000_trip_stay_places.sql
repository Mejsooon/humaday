-- The place of a stay from a booking, and the way to the stay at the end of each day of a trip.
-- Only adds: the old code does not read any of it.
alter table public.trip_bookings
  -- Nullable: undo of an older AI change skips a new column only when it is null
  add column address text check (char_length(address) <= 200),
  add column lat double precision check (lat between -90 and 90),
  add column lon double precision check (lon between -180 and 180),
  add constraint trip_bookings_place_check check ((lat is null) = (lon is null));

-- A way to a plan point is a part of the point. The way to the stay has no point, so it is kept by the day.
create table public.trip_stay_legs (
  trip_id uuid not null,
  day int not null check (day between 1 and 31),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Where the stay was: with another place the row no longer counts
  spot text not null check (char_length(spot) <= 40),
  travel text check (travel in ('walk', 'car', 'straight')),
  route jsonb check (octet_length(route::text) <= 200000),
  primary key (trip_id, day),
  foreign key (trip_id, user_id) references public.trips (id, user_id) on delete cascade
);
create index trip_stay_legs_user_id_idx on public.trip_stay_legs (user_id);
alter table public.trip_stay_legs enable row level security;
create policy "trip_stay_legs_select_own" on public.trip_stay_legs
  for select to authenticated using (user_id = (select auth.uid()));
create policy "trip_stay_legs_insert_own" on public.trip_stay_legs
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "trip_stay_legs_update_own" on public.trip_stay_legs
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "trip_stay_legs_delete_own" on public.trip_stay_legs
  for delete to authenticated using (user_id = (select auth.uid()));
grant select, insert, update, delete on public.trip_stay_legs to authenticated;
grant all on public.trip_stay_legs to service_role;

-- trip_snapshot: body from 20270203100000_trip_costs.sql plus stay_legs
create or replace function public.trip_snapshot(p_id uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'trip', to_jsonb(t),
    'points', (select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at, p.id), '[]'::jsonb)
      from public.trip_points as p where p.trip_id = t.id),
    'bookings', (select coalesce(jsonb_agg(to_jsonb(b) order by b.created_at, b.id), '[]'::jsonb)
      from public.trip_bookings as b where b.trip_id = t.id),
    'items', (select coalesce(jsonb_agg(to_jsonb(i) order by i.position, i.id), '[]'::jsonb)
      from public.trip_items as i where i.trip_id = t.id),
    'expenses', (select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at, e.id), '[]'::jsonb)
      from public.trip_expenses as e where e.trip_id = t.id),
    'stay_legs', (select coalesce(jsonb_agg(to_jsonb(l) order by l.day), '[]'::jsonb)
      from public.trip_stay_legs as l where l.trip_id = t.id),
    'payments', (select coalesce(jsonb_agg(to_jsonb(m) order by m.date, m.created_at, m.id), '[]'::jsonb)
      from public.money_transactions as m where m.trip_id = t.id)
  )
  from public.trips as t where t.id = p_id;
$$;

-- save_trip_booking: body from 20270203100000_trip_costs.sql plus the place
create or replace function public.save_trip_booking(p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_booking public.trip_bookings%rowtype;
  v_in_money boolean;
  v_payments jsonb := case when jsonb_typeof(p -> 'payments') = 'array' then p -> 'payments' end;
  v_add jsonb := case when jsonb_typeof(p -> 'add') = 'array' then p -> 'add' else '[]'::jsonb end;
  v_new boolean;
  v_pay jsonb;
  v_amount numeric;
begin
  select b.* into v_booking from public.trip_bookings as b
  where b.id = (p ->> 'id')::uuid and b.user_id = auth.uid() for update;
  v_new := not found;
  if not v_new then
    if v_booking.deleted_at is not null or v_booking.trip_id <> (p ->> 'trip_id')::uuid then
      raise exception 'booking_not_found' using errcode = 'P0002';
    end if;
    v_booking := jsonb_populate_record(v_booking, p - array['id', 'user_id', 'trip_id', 'created_at', 'deleted_at']);
  elsif p ->> 'trip_id' is null then
    raise exception 'booking_not_found' using errcode = 'P0002';
  else
    v_booking := jsonb_populate_record(null::public.trip_bookings,
      '{"details": "", "code": "", "price": 0, "per": "group", "in_calendar": true, "address": ""}'::jsonb
      || jsonb_strip_nulls(p)
      || jsonb_build_object('id', coalesce((p ->> 'id')::uuid, gen_random_uuid()), 'user_id', auth.uid(), 'created_at', now(), 'deleted_at', null));
  end if;
  select t.in_money into v_in_money from public.trips as t
  where t.id = v_booking.trip_id and t.user_id = auth.uid() and t.deleted_at is null for update;
  if not found then
    raise exception 'trip_not_found' using errcode = 'P0002';
  end if;

  if v_new then
    insert into public.trip_bookings select v_booking.*;
  else
    update public.trip_bookings as b
    set kind = v_booking.kind, title = v_booking.title, details = v_booking.details, code = v_booking.code,
        price = v_booking.price, per = v_booking.per, date = v_booking.date, start_min = v_booking.start_min,
        end_min = v_booking.end_min, date2 = v_booking.date2, start2 = v_booking.start2, end2 = v_booking.end2,
        in_calendar = v_booking.in_calendar, due_date = v_booking.due_date,
        security_deposit = v_booking.security_deposit,
        address = v_booking.address, lat = v_booking.lat, lon = v_booking.lon
    where b.id = v_booking.id;
  end if;

  if v_payments is not null then
    update public.money_transactions as t set deleted_at = now()
    where t.booking_id = v_booking.id and t.deleted_at is null
      and not exists (
        select 1 from jsonb_array_elements(v_payments) as x (value) where (x.value ->> 'id')::uuid = t.id
      );
    for v_pay in select x.value from jsonb_array_elements(v_payments) as x (value) where x.value ->> 'id' is not null
    loop
      update public.money_transactions as t
      set date = coalesce((v_pay ->> 'date')::date, t.date), amount = coalesce((v_pay ->> 'amount')::numeric, t.amount),
          account_id = coalesce((v_pay ->> 'account_id')::uuid, t.account_id),
          description = coalesce(v_pay ->> 'description', t.description)
      where t.id = (v_pay ->> 'id')::uuid and t.booking_id = v_booking.id and t.deleted_at is null;
      if not found then
        raise exception 'payment_not_found' using errcode = 'P0002';
      end if;
    end loop;
    select v_add || coalesce(jsonb_agg(x.value), '[]'::jsonb) into v_add
    from jsonb_array_elements(v_payments) as x (value) where x.value ->> 'id' is null;
  end if;

  if jsonb_array_length(v_add) > 0 then
    -- One can pay before opening Money for the first time
    perform public.ensure_money(date_trunc('month', public.project_now())::date);
  end if;
  for v_pay in select x.value from jsonb_array_elements(v_add) as x (value)
  loop
    v_amount := coalesce((v_pay ->> 'amount')::numeric, (v_pay ->> 'up_to')::numeric - (
      select coalesce(sum(t.amount), 0) from public.money_transactions as t
      where t.booking_id = v_booking.id and t.deleted_at is null and t.amount > 0
    ));
    -- Another tab has already paid it
    continue when v_pay ? 'up_to' and v_amount <= 0;
    insert into public.money_transactions as t (
      id, kind, date, description, amount, category_id, account_id, trip_id, booking_id, outside
    )
    values (
      coalesce((v_pay ->> 'id')::uuid, gen_random_uuid()),
      'expense', (v_pay ->> 'date')::date, coalesce(v_pay ->> 'description', v_booking.title), v_amount,
      (select c.id from public.money_categories as c where c.user_id = auth.uid() and c.system_key = 'trip'),
      coalesce(
        (v_pay ->> 'account_id')::uuid,
        (select s.default_account_id from public.money_settings as s where s.user_id = auth.uid())
      ),
      v_booking.trip_id, v_booking.id, not v_in_money
    )
    on conflict (id) do update
    set date = excluded.date, amount = excluded.amount, account_id = excluded.account_id
    where t.booking_id = excluded.booking_id and t.deleted_at is null;
  end loop;

  -- Refunds up to the payments; checked at once, so the message comes back from this save
  if (
    select sum(t.amount) from public.money_transactions as t where t.booking_id = v_booking.id and t.deleted_at is null
  ) < 0 then
    raise exception 'refund_too_big' using errcode = '22023';
  end if;
  return v_booking.id;
end;
$$;
