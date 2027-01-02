begin;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000ab001', 'about-a@test.pl'),
  ('00000000-0000-0000-0000-0000000ab002', 'about-b@test.pl');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ab002","role":"authenticated"}', true);
insert into public.assistant_memories (text, kind, origin) values ('B secret', 'difficulty', 'onboarding');
insert into public.assistant_settings (tone) values ('plain');

-- ---------- Tone ----------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ab001","role":"authenticated"}', true);
select lives_ok($$insert into public.assistant_settings (tone) values ('coach')$$, 'a tone is saved without any consent');
select is((select s.tone || '/' || (s.consented_at is null) from public.assistant_settings as s), 'coach/true', 'and it gives none; the tone of B is not seen');
select is((select count(*)::int from public.assistant_consents), 0, 'nor does it look like a withdrawal');
select throws_ok($$update public.assistant_settings set tone = 'lawyer'$$, '23514', null, 'only the three tones');
update public.assistant_settings set tone = 'friend';
select is((select s.tone from public.assistant_settings as s where s.user_id <> auth.uid()), null, 'the row of B stays out of reach');
update public.assistant_settings set consented_at = now(), consent_version = 1, read_modules = '{calendar}';
select is((select count(*)::int from public.assistant_consents), 1, 'a consent given later is logged');
update public.assistant_settings set consented_at = null, read_modules = '{}';
select is((select count(*)::int from public.assistant_consents as c where c.consented_at is null), 1, 'and so is its withdrawal');

-- ---------- Memory ----------
select lives_ok(
  $$insert into public.assistant_memories (text, kind, origin) values ('Plan falls apart in the afternoon', 'difficulty', 'onboarding')$$,
  'an answer from the start is saved without the consent to health data');
select lives_ok($$insert into public.assistant_memories (text, kind, area, origin) values ('Sleep longer', 'goal', 'sleep', 'onboarding')$$, 'sleep is an area of a goal');
select throws_ok($$insert into public.assistant_memories (text, kind, area) values ('x', 'goal', 'health')$$, '23514', null, 'an unknown area is not');
select is((select count(*)::int from public.assistant_memories as m where m.text = 'B secret'), 0, 'the answers of B are not seen');

insert into public.assistant_conversations (id, title) values ('00000000-0000-0000-0000-0000000ad001', 'Talk');
select lives_ok(
  $$insert into public.assistant_messages (conversation_id, role, text, sources) values ('00000000-0000-0000-0000-0000000ad001', 'assistant', 'x', '{calendar,about_person}')$$,
  'an answer can be marked as made of the memory');
select throws_ok(
  $$insert into public.assistant_messages (conversation_id, role, text, sources) values ('00000000-0000-0000-0000-0000000ad001', 'assistant', 'x', '{passwords}')$$,
  '23514', null, 'and still with no unknown source');

-- ---------- Consent of an app ----------
insert into public.mcp_connections (client_id, client_name, read_modules, change_modules, consent_version)
values ('00000000-0000-0000-0000-0000000ac001', 'Old', '{calendar}', '{}', 4);
select is((select c.about_person from public.mcp_connections as c where c.client_name = 'Old'), false, 'a connection made the old way does not get what the person said');
select lives_ok(
  $$insert into public.mcp_connections (client_id, client_name, read_modules, change_modules, consent_version, about_person)
    values ('00000000-0000-0000-0000-0000000ac002', 'New', '{calendar}', '{}', 5, true)$$, 'the person can give it');
select throws_ok($$update public.mcp_connections set about_person = true$$, '42501', null, 'but an open consent cannot be widened');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000ab001","role":"authenticated","client_id":"00000000-0000-0000-0000-0000000ac001"}', true);
select throws_ok(
  $$insert into public.mcp_connections (client_id, client_name, read_modules, change_modules, consent_version, about_person)
    values ('00000000-0000-0000-0000-0000000ac003', 'App', '{calendar}', '{}', 5, true)$$, '42501', null, 'and an app does not give it to itself');
reset role;

select * from finish();
rollback;
