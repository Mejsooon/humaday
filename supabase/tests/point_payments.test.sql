begin;
select plan(13);

-- A paid plan point: the payment follows the point to the trash and back, survives "undo" and never links to foreign rows.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test.pl'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.pl');
update public.profiles set plan = 'pro';
set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select public.ensure_money(date_trunc('month', current_date)::date);
create temp table t as
select (public.create_trip(jsonb_build_object('title', 'Lizbona', 'budget', 3000,
  'start_date', current_date + 10, 'end_date', current_date + 14)) ->> 'id')::uuid as id;
insert into public.trip_points (id, trip_id, day, title, cost)
select '00000000-0000-0000-0000-0000000000c1', t.id, 1, 'Pałac Pena', 190 from t;

create temp table empty_snapshot as select public.trip_snapshot(t.id) as v from t;
insert into public.money_transactions (id, kind, date, description, amount, category_id, account_id, trip_id, point_id)
select '00000000-0000-0000-0000-0000000000d1', 'expense', current_date, 'Pałac Pena', 205, c.id, s.default_account_id, t.id,
  '00000000-0000-0000-0000-0000000000c1'
from t, public.money_settings as s, public.money_categories as c where c.system_key = 'trip';
create temp table paid_snapshot as select public.trip_snapshot(t.id) as v from t;

select is((select s.v #>> '{payments,0,point_id}' from paid_snapshot as s), '00000000-0000-0000-0000-0000000000c1', 'the snapshot has the link');

set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select throws_ok($$select public.delete_trip_point('00000000-0000-0000-0000-0000000000c1', false)$$, 'P0002', 'point_not_found', 'nobody deletes a point of another person');
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select lives_ok($$select public.delete_trip_point('00000000-0000-0000-0000-0000000000c1', false)$$, 'a point goes to the trash with its payment');
select isnt((select m.deleted_at from public.money_transactions as m), null, 'the payment is deleted too');
update public.trip_points set deleted_at = null;
select is((select m.deleted_at from public.money_transactions as m), null, 'the payment comes back with the point');

select public.delete_trip_point('00000000-0000-0000-0000-0000000000c1', true);
select is((select m.deleted_at from public.money_transactions as m), null, 'a kept payment stays');
select is((select m.point_id from public.money_transactions as m), '00000000-0000-0000-0000-0000000000c1', 'and remembers its point');
select throws_ok($$select public.delete_trip_point('00000000-0000-0000-0000-0000000000c1', true)$$, 'P0002', 'point_not_found', 'a deleted point is not deleted twice');

select lives_ok($$select public.trip_restore(s.v) from paid_snapshot as s$$, 'undo passes');
select is((select m.point_id from public.money_transactions as m), '00000000-0000-0000-0000-0000000000c1', 'undo keeps the link');
select public.trip_restore(s.v) from empty_snapshot as s;
select isnt((select m.deleted_at from public.money_transactions as m), null, 'undoing the payment deletes it');

select throws_ok(
  $$select public.trip_restore(jsonb_set(s.v, '{payments,0,point_id}', '"00000000-0000-0000-0000-0000000000c9"')) from paid_snapshot as s$$,
  '22023', 'snapshot_invalid', 'a snapshot with an unknown point is refused');

select public.trip_restore(s.v) from paid_snapshot as s;
delete from public.trip_points;
select is((select (m.point_id is null and m.trip_id is not null)::text from public.money_transactions as m), 'true', 'a point deleted for good leaves the expense in the trip');

select * from finish();
rollback;
