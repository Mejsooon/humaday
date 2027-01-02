begin;
select plan(12);

-- Planned costs of a trip: parts paid towards them, deleting the plan, and the refundable deposit of a booking.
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
insert into public.trip_expenses (id, trip_id, name, amount)
select '00000000-0000-0000-0000-0000000000e1', t.id, 'Paliwo', 260 from t;
insert into public.money_transactions (id, kind, date, description, amount, category_id, account_id, trip_id, expense_id)
select '00000000-0000-0000-0000-0000000000d1', 'expense', current_date, 'Paliwo', 85, c.id, s.default_account_id, t.id,
  '00000000-0000-0000-0000-0000000000e1'
from t, public.money_settings as s, public.money_categories as c where c.system_key = 'trip';

select is((select public.trip_snapshot(t.id) #>> '{expenses,0,name}' from t), 'Paliwo', 'the snapshot has the planned expense');
select is((select public.trip_snapshot(t.id) #>> '{payments,0,expense_id}' from t), '00000000-0000-0000-0000-0000000000e1', 'the snapshot has the link');
select throws_ok($$insert into public.trip_expenses (trip_id, name, amount) select t.id, 'Paliwo', 0 from t$$, '23514', null, 'an expense without an amount is refused');

-- Another person
grant select on t to authenticated;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-00000000000b", "role": "authenticated"}';
select is((select count(*) from public.trip_expenses), 0::bigint, 'nobody reads the expenses of another person');
select throws_ok($$insert into public.trip_expenses (trip_id, name, amount) select t.id, 'Obcy', 10 from t$$, '23503', null, 'nobody adds to the trip of another person');
delete from public.trip_expenses;
set local request.jwt.claims to '{"sub": "00000000-0000-0000-0000-00000000000a", "role": "authenticated"}';
select is((select count(*) from public.trip_expenses), 1::bigint, 'nobody deletes the expense of another person');

delete from public.trip_expenses;
select is((select (m.expense_id is null and m.trip_id is not null and m.deleted_at is null)::text from public.money_transactions as m), 'true', 'without the plan its payment stays an expense of the trip');

-- The refundable deposit
select lives_ok($$select public.save_trip_booking(jsonb_build_object('id', '00000000-0000-0000-0000-0000000000b1', 'trip_id', t.id,
  'kind', 'other', 'title', 'Auto', 'price', 420, 'security_deposit', 3000)) from t$$, 'a booking with a deposit and no due date');
select is((select b.security_deposit from public.trip_bookings as b), 3000::numeric, 'the deposit is saved');
select public.save_trip_booking(jsonb_build_object('id', '00000000-0000-0000-0000-0000000000b1', 'trip_id', t.id, 'title', 'Auto na 3 dni')) from t;
select is((select b.security_deposit from public.trip_bookings as b), 3000::numeric, 'a save that does not mention the deposit keeps it');
select public.save_trip_booking(jsonb_build_object('id', '00000000-0000-0000-0000-0000000000b1', 'trip_id', t.id, 'security_deposit', null)) from t;
select is((select b.security_deposit from public.trip_bookings as b), null::numeric, 'the deposit can be taken off');
select is((select count(*) from public.money_transactions as m where m.booking_id is not null), 0::bigint, 'the deposit is never a payment');

select * from finish();
rollback;
