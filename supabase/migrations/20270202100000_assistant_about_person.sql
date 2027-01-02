-- What the person says about themselves at the start, and how the AI talks to them (spec 2027-01-02). Removes nothing and
-- runs BEFORE the code: the defaults fit the old rows, and the old code writes none of the new columns.

-- How the AI talks. It changes neither the facts nor what needs a click.
alter table public.assistant_settings
  add column tone text not null default 'friend' constraint assistant_settings_tone_check
    check (tone in ('friend', 'coach', 'plain'));

-- Settings can now be saved before any consent, by somebody who only picks a tone. Such a row is no withdrawal, so it does
-- not belong in the log of consents.
drop trigger assistant_settings_log_insert on public.assistant_settings;
create trigger assistant_settings_log_insert
  after insert on public.assistant_settings
  for each row when (new.consented_at is not null) execute function public.log_assistant_consent();

-- Sleep apart from habits: a goal about it needs the consent to health data, one about habits does not
alter table public.assistant_memories
  drop constraint assistant_memories_area_check,
  add constraint assistant_memories_area_check
    check (area in ('sport', 'money', 'learn', 'projects', 'habits', 'travel', 'food', 'sleep'));

-- A consent of its own, "O Tobie". It is not one of read_modules, because nothing in it can be changed without a click.
alter table public.mcp_connections add column about_person boolean not null default false;
grant insert (about_person) on public.mcp_connections to authenticated;

-- The mark of an answer that was made of the memory, so that it goes away together with the consent
alter table public.assistant_messages
  drop constraint assistant_messages_sources_check,
  add constraint assistant_messages_sources_check check (
    sources <@ array['calendar', 'projects', 'sport', 'sleep', 'habits', 'money', 'learn', 'travel', 'food', 'about_person']
    and cardinality(sources) <= 10
  );
