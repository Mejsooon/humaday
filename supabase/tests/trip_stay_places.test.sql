begin;
select plan(10);

-- The place of a stay from a booking and the way to the stay, kept by the day
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test.pl'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.pl');
update public.profiles set plan = 'pro';
set local role authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';

select public.ensure_money(date_trunc('month', current_date)::date);
create temp table t as
select (public.create_trip(jsonb_build_object('title', 'Portugalia', 'budget', 3000,
  'start_date', current_date + 10, 'end_date', current_date + 14)) ->> 'id')::uuid as id;

select lives_ok($$select public.save_trip_booking(jsonb_build_object('id', '00000000-0000-0000-0000-0000000000b1', 'trip_id', t.id,
  'kind', 'stay', 'title', 'Hostel w Porto', 'address', 'Rua das Flores 1, Porto', 'lat', 41.14, 'lon', -8.61)) from t$$, 'a stay with a place');
select is((select concat_ws('|', b.address, b.lat, b.lon) from public.trip_bookings as b), 'Rua das Flores 1, Porto|41.14|-8.61', 'the place is saved');
select public.save_trip_booking(jsonb_build_object('id', '00000000-0000-0000-0000-0000000000b1', 'trip_id', t.id, 'title', 'Hostel')) from t;
select is((select b.lat from public.trip_bookings as b), 41.14::double precision, 'a save that does not mention the place keeps it');
select public.save_trip_booking(jsonb_build_object('id', '00000000-0000-0000-0000-0000000000b1', 'trip_id', t.id, 'address', '', 'lat', null, 'lon', null)) from t;
select is((select b.address || coalesce(b.lat::text, 'none') from public.trip_bookings as b), 'none', 'the place can be taken off');
select lives_ok($$select public.save_trip_booking(jsonb_build_object('id', '00000000-0000-0000-0000-0000000000b2', 'trip_id', t.id, 'kind', 'ticket', 'title', 'Bilet')) from t$$, 'a booking without a place');
select throws_ok($$update public.trip_bookings set lat = 41$$, '23514', null, 'half of a position is refused');

insert into public.trip_stay_legs (trip_id, day, spot, travel) select t.id, 2, '41.14000,-8.61000', 'car' from t;
select is((select public.trip_snapshot(t.id) #>> '{stay_legs,0,travel}' from t), 'car', 'the snapshot has the way to the stay');

-- Another person
grant select on t to authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*) from public.trip_stay_legs), 0::bigint, 'nobody reads the ways of another person');
select throws_ok($$insert into public.trip_stay_legs (trip_id, day, spot) select t.id, 3, 'x' from t$$, '23503', null, 'nobody adds to the trip of another person');
delete from public.trip_stay_legs;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*) from public.trip_stay_legs), 1::bigint, 'nobody deletes the way of another person');

select * from finish();
rollback;
