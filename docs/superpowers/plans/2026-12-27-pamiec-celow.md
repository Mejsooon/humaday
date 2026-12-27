# Pamięć celów asystenta: plan wdrożenia

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Asystent zna cele, powody i trudności osoby, radzi z ich pomocą i sam zaczyna rozmowę, gdy coś kilka razy nie wyjdzie.

**Architecture:** Cele to wiersze `assistant_memories` z rodzajem i polami celu. Sprawy do poruszenia liczy baza (`add_assistant_nudges`, pg_cron co 5 minut, okno od 18:00) i zapisuje w `assistant_nudges` razem z powiadomieniem. Rozmowa ma ten sam `id` co sprawa: pierwsze `GET /api/rozmowy/<id>` zakłada ją z wiadomością `pending`, a treść powstaje w `after()`. Obecny czat w webie i w telefonie sam na nią czeka.

**Tech Stack:** Next.js 16, React 19, Supabase (RLS, pg_cron, pgTAP), AI SDK 7, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-27-pamiec-celow-design.md`; teksty ekranów: `docs/design/mockups/CM{Settings,SettingsGoal,ChatNudge,ChatGoalBudget,Chat,PanelNotif,Habits,Projects}.dc.html`.

## Global Constraints

- Asystent zmienia plan tylko na prośbę albo po „Zastosuj”. Pamięta tylko słowa osoby (dosłowny cytat) albo to, co sama wybrała.
- Cel z obszaru, którego asystent nie może czytać, nie trafia do modelu. Bez zgody na dane o zdrowiu nie działa cała pamięć i nie da się dodać celu.
- Powód celu nigdy nie stoi w powiadomieniu. Hasła i numery kart odrzuca kod.
- Najwyżej 50 rzeczy, w tym 10 celów; tekst i powód do 160 znaków; jeden „Najważniejszy”, ustawia go tylko osoba.
- Telefon: pola typów z `contract.ts` tylko dokładane i nieobowiązkowe.
- Kod, testy i migracja po angielsku, teksty aplikacji po polsku, aliasy SQL z `AS`.
- `CONSENT_VERSION = 8`; ta sama liczba w `add_assistant_nudges`.

## Review Focus

- Dwa otwarcia tej samej sprawy naraz (strona i `GET`, telefon i web): jedna rozmowa, jeden koszt.
- Funkcja przerwana w połowie pierwszej wiadomości: następne otwarcie daje gotowe zdanie, a nie wieczne czekanie.
- „Cofnij” z telefonu po zapomnieniu najważniejszego celu, gdy inny jest już najważniejszy: nie zabiera mu miejsca.
- Usunięta rozmowa ze sprawy nie wraca po kliknięciu starego powiadomienia.
- Wycofana zgoda na zdrowie albo wyłączony moduł między powiadomieniem a kliknięciem: rozmowa nie używa tych danych.

---

### Task 1: Baza

**Files:** Create `supabase/migrations/20270124100000_assistant_goals.sql`, `supabase/tests/assistant_goals.test.sql`; modify `src/types/database.ts`, `src/app/api/eksport/route.ts` (`assistant_nudges`).

**Produces:**
- `assistant_memories`: `kind` (`plain|goal|difficulty|preference|mood`), `reason`, `is_main`, `area` (`sport|money|learn|projects|habits|travel|food`), `link_kind` (`template|account|course|project|habit|trip`), `link_id`, `target_amount`, `target_on`, `origin` (`chat|settings|habit|project|onboarding`), `confirmed_at`. Pola celu tylko przy `goal`. Wyzwalacz: nowy najważniejszy zdejmuje poprzedni.
- `assistant_nudges (id, user_id, topic, for_date, facts jsonb, opened_at, created_at)`: osoba czyta swoje i może zmienić tylko `opened_at`.
- `facts`: `{kind: missed|moved|deadline|budget, title, times?, reasons?, isHealth, goalId?, tripId?, days?}`.
- `add_assistant_nudges(p_now timestamptz, p_user uuid default null)`; `reserve_assistant_nudge(p_user uuid, p_conversation uuid) returns jsonb` (rodzaj `nudge`, 0,10 USD z góry, raz na rozmowę); `notification_settings.nudge_enabled default true`; rodzaj `nudge` w `notifications` i `push_log`.

- [ ] pgTAP: obce konto nic nie widzi; pola celu tylko przy celu; drugi najważniejszy zdejmuje pierwszy; stary zapis bez nowych kolumn działa; trzy niezrobione z rzędu dają jedno powiadomienie i sprawę, dwa nie; zrobione zeruje licznik; dzień drugi nie powtarza; trzecia sprawa w tygodniu czeka; stara zgoda, wyłączone powroty, przełącznik, moduł i zdrowie blokują; powód celu nie stoi w tekście; budżet i termin; rezerwacja raz na rozmowę.
- [ ] Migracja, typy, eksport, commit. pgTAP biegnie w CI.

### Task 2: Pamięć i cele na serwerze

**Files:** Create `memory/goals.ts` (typy, schemat, `looksSecret`, świeżość, liczby), `memory/goal-links.ts` (nazwy, terminy i salda powiązanych rzeczy, lista do okna), `memory/goal-actions.ts`; modify `memory/memory-store.ts`, `actions.ts`. Testy obok, `*.test.ts`.

**Produces:**
- `MemoryKind`, `GoalArea`, `LinkKind`, `GoalInput = {text; reason; area; linkKind; linkId; targetAmount; targetOn; isMain}`; `MemoryView` z tymi polami jako nieobowiązkowymi.
- `isStale(memory, today): boolean`, `isForModel(memory, sources, today): boolean`, `looksSecret(text): boolean`, `goalNumbers({amount, balance, on, today}): {missing, perMonth, daysLeft}`.
- `loadGoalLinks(supabase, userId, goals): Promise<Map<string, GoalLink>>`, `loadLinkOptions(supabase, userId): Promise<LinkOptions>`.
- Akcje: `saveGoal(id: string | null, input: GoalInput, origin?: "settings" | "habit" | "project"): Promise<ActionResult & {id?: string}>`, `saveOnboardingAnswers({topic, reason, hardest})`.

- [ ] Testy: progi 14/60/90/180 dni, cel z wyłączonego modułu odpada, karta i hasło odrzucone, a „10 km w 50 min” nie, 1900 zł do końca maja od 27.12 to 380 zł na miesiąc, jedenasty cel odrzucony, brak zgody na zdrowie odrzuca, „Cofnij” oddaje powód i nie zabiera miejsca najważniejszemu.
- [ ] Kod, testy zielone, commit.

### Task 3: Asystent

**Files:** Modify `simple/note-tools.ts`, `simple/instructions.ts`, `write-simple-answer.ts`, `load-conversations.ts` (`details.goals`), `access.ts`, `sources.ts`; create `memory/goal-tools.ts`. Testy: `simple/notes.test.ts`, `write-simple-answer.test.ts`.

**Produces:** `remember` z `kind`, `reason`, `area`, `target_on`, `target_amount`; `keep_memory {id, quote, reason?, target_on?, target_amount?}` (potwierdza albo uzupełnia); `check_goals {ids}`; `AnswerDetails.goals?: {id, text}[]` ułożone przez kod z wywołań `check_goals`.

- [ ] Testy: nagłówek ma cel z powodem i terminem, a nie ma celu z wyłączonego modułu ani starego samopoczucia; powód bez pokrycia w wiadomości odrzucony; `check_goals` zwraca liczby i wpisuje cele do `details.goals`; po szukaniu w sieci nic się nie zmienia; zgoda w wersji 7 jest nieaktualna.
- [ ] Kod, testy zielone, commit.

### Task 4: Sprawa i rozmowa, którą zaczyna asystent

**Files:** Create `nudges/start-nudge.ts`, `nudges/write-nudge.ts` + testy; modify `returns/write-return.ts` (wspólne `askModel`), `requests.ts`, `src/app/api/rozmowy/[id]/route.ts`, `src/app/(app)/rozmowy/[id]/page.tsx`, `src/features/notifications/{kinds,inbox,notifications-card}.ts*`, `src/app/api/cron/powiadomienia/route.ts`.

**Produces:** `startNudge(supabase, userId, id): Promise<(() => Promise<void>) | null>`: zakłada rozmowę i oddaje resztę pracy do `after()`; `null` = nic do zrobienia.

- [ ] Testy: drugie otwarcie nic nie zakłada; limit albo błąd modelu daje gotowe zdanie i pytanie; wyłączone powroty dają 404 bez rozmowy; usunięta rozmowa nie wraca; przerwana wiadomość dostaje gotowe zdanie.
- [ ] Kod, testy zielone, commit.

### Task 5: Ekrany

**Files:** Create `src/features/settings/assistant-goals.tsx`, `goal-dialog.tsx`, `src/features/assistant/memory/goals-row.tsx`, `reason-field.tsx`; modify `assistant-memory.tsx`, `assistant-tab.tsx`, `answer-message.tsx`, `habit-dialog.tsx`, `add-project-dialog.tsx`, strona ustawień. Kilka testów zachowania.

- [ ] Testy: „Zapomnij” i „Cofnij” celu oddaje wszystkie pola; „Zapisz” nieaktywne bez treści; bez zgody na zdrowie „Dodaj cel” nieaktywne i pole „Po co Ci to?” ukryte; nowy nawyk z powodem zapisuje cel powiązany z nawykiem, a „Cofnij” usuwa oba.
- [ ] Zrzuty 1440 i 1920 porównane z makietami, poprawki makiet i kanwy, commit.

### Task 6: Próby, przegląd i PR

- [ ] `eval/`: przypadki ze specu, do 1 USD razem; koszt pytania wpisany do specu.
- [ ] e2e: otwarcie sprawy z dzwonka na próbnym modelu.
- [ ] Niezależny przegląd całej gałęzi, poprawki, `pnpm -s test`, `typecheck`, `lint`, PR, zielone CI, dziennik, stan projektu, „Do decyzji”.
