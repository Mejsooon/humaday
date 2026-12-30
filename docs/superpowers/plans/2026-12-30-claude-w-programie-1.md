# Claude w programie, część 1: plan

> **Dla wykonawców:** superpowers:subagent-driven-development. Zadania 2, 3 i 4 idą równolegle na rozłącznych plikach, każde z osobnym recenzentem. Commity robi prowadzący.

**Cel:** w programie na Windows można połączyć swojego Claude, zapytać o plan oraz dodać, cofnąć i usunąć blok.

**Budowa:** strona zapisuje pytanie na serwerze, program pyta zainstalowany Claude Code, a Claude czyta i zmienia dane przez lokalny most i `/api/program/mcp`. Narzędzia pochodzą z `src/features/mcp`, rozmowa z `src/features/assistant`.

**Projekt:** `docs/superpowers/specs/2026-12-30-claude-w-programie-design.md` (zaakceptowany 30.12). **Wygląd:** `CMDesktopAI`, `CMDesktopAIChat`.

## Zasady dla każdego zadania

- Funkcja jest wyłączona bez `DESKTOP_AI_ENABLED` (format jak `MCP_ENABLED`). Wtedy trasy odpowiadają 404, a web wygląda jak dotąd.
- Ekrany widać tylko w programie na Windows od wersji 0.8.0 (user agent) i dla włączonego konta.
- Program nie czyta plików z logowaniem Claude i nie usuwa zmiennych środowiskowych z logowaniem. Usuwa tylko `CLAUDECODE` i `CLAUDE_CODE_ENTRYPOINT`.
- Tokeny, pytania i dane nie trafiają do logów.
- `/api/mcp`, limit 25 zmian i działające dziś `preload` zostają bez zmian zachowania.
- Kod po angielsku, teksty po polsku. Bez testów wyglądu.

## Na co uważać (każdy punkt ma test w swoim zadaniu)

1. Odpowiedź zatrzymana w trakcie zmiany: narzędzia przestają działać, a karta zrobionej zmiany nie ginie (2, 4).
2. Zgoda cofnięta w trakcie rozmowy: następne wywołanie i historia nie zawierają danych tego modułu (2).
3. Wygasła sesja Claude przy `loggedIn: true`: ekran mówi „wylogowany” (3).
4. Przeładowanie strony w trakcie odpowiedzi: proces Claude się kończy, a pytanie zostaje (3).
5. Konto zmienione w oknie: rozmowa i most nie działają dla poprzedniej osoby (2).

## Zadanie 1: wspólne typy

**Plik:** `src/lib/desktop.ts`. Tak samo w `desktop/src/ai/types.ts`.

```ts
export type AiKey = "chatgpt" | "claude" | "gemini";
export type AiTrouble = "missing" | "signed-out" | "limit" | "offline" | "failed";
export type AiState = AiTrouble | "ready";
export type AiTurn = { role: "user" | "assistant"; text: string };
export type AiQuestion = { ai: AiKey; messageId: string; text: string; history: AiTurn[] };
// text: what was written before the end
export type AiEnd = { ok: true; text: string } | { ok: false; reason: AiTrouble | "stopped"; text: string };
export type AiEvent = { messageId: string } & ({ t: "delta" | "replace"; text: string } | { t: "step"; tool: string; module?: string });
export type AiBridge = {
  check(ai: AiKey): Promise<AiState>;   // asks a short question, because the status alone can be wrong
  signIn(ai: AiKey): Promise<AiState>;  // opens the browser, waits, then checks. Again = starts over
  ask(question: AiQuestion): Promise<AiEnd>;
  stop(): Promise<void>;
  onEvent(listener: (event: AiEvent) => void): () => void;
};
```

## Zadanie 2: baza i serwer

**Migracja** `supabase/migrations/20270128100000_desktop_ai.sql`, test `supabase/tests/desktop_ai.test.sql`, typy w `src/types/database.ts`:
- `profiles.adult_confirmed_at timestamptz`; wyzwalacz wpisuje `now()` i nie pozwala cofnąć.
- `assistant_conversations.ai text` z `chatgpt`, `claude`, `gemini`; null = dawny asystent.
- `mcp_usage.desktop_reads`, `mcp_usage.desktop_changes`, `integer not null default 0`.
- `use_desktop_ai(p_user uuid, p_message uuid, p_kind text) returns jsonb`: tylko `service_role`; blokada jak w `use_mcp`. Zwraca `{ok:true, day}` albo `{ok:false, reason}`: `closed` (konto, wiek, brak otwartego połączenia programu), `ended` (wiadomość nie jest `pending`, nie należy do osoby, jej rozmowa nie ma `ai` albo ma ponad 10 minut), `day` (5000 odczytów, 500 zmian).
- `note_desktop_read(p_user uuid, p_message uuid, p_source text, p_count text) returns boolean`: atomowo dopisuje źródło do `sources` i parę do `details.counts`, bez powtórek źródła. `false`, gdy wiadomość nie jest `pending`.
- `return_desktop_change(p_user uuid, p_day date)`.

**Serwer** `src/features/desktop-ai/`:
- `switch.ts`: `isDesktopAiFor(userId)`; wspólny odczyt listy kont z `mcp/switch.ts`.
- `consent.ts`: `PROGRAM_CLIENT_ID` (stałe uuid), `PROGRAM_NAME = "Program"`, `PROGRAM_CONSENT_VERSION = 1`.
- `connection.ts`: `readProgram(request)` zwraca `{ connection, account }` albo `Response` z odmową. Sprawdza: wyłącznik, host i `Origin` równe `siteOrigin()`, nagłówek `x-humaday-program: 1`, sesję z ciasteczka bez `client_id`, wpis „Program”, wiek. Klient do czytania jest tylko do odczytu, jak w `mcp/connection.ts`.
- `mcp/server.ts` i `mcp/changes.ts`: `addTools(server, connection, rules?)`. Reguły programu: własny licznik, zapis źródeł, karta przypięta do rozmowy i wiadomości, brak `confirm`. Bez reguł wszystko działa jak dotąd.
- `connect-action.ts`: `connectProgram({ read, change, health, adult }): Promise<ActionResult>`, z tą samą kontrolą modułów co `approveConnection`.
- `load-desktop-ai.ts`: `loadDesktopAi(supabase, userId)` dla ekranów: `null`, gdy niedostępne, inaczej `{ connected, isAdult, name, read, change, modules, conversations, clock }`.
- Połączenia w Ustawieniach pokazują wpis „Program” i rozłączają go bez wywołania OAuth.

**Trasy** (wszystkie przez `readProgram`, `no-store`):
- `POST /api/program/mcp`, nagłówek `x-humaday-message`.
- `POST /api/program/rozmowy`: `{ kind: "new", ai, text, conversationId?, greeted? } | { kind: "again", conversationId }` → `{ conversationId, title, userMessageId, messageId, history }`. `greeted` zapisuje najpierw powitanie. Drugie pytanie w trakcie odpowiedzi → 409 `busy`.
- `POST /api/program/rozmowy/odpowiedz`: `{ messageId, text, status: "done" | "error" }` → `{ message, changes }`.
- `GET /api/program/rozmowy` i `GET /api/program/rozmowy/[id]`: tylko rozmowy z `ai`.

**Testy:** wyłącznik, brak sesji, obcy `Origin`, brak nagłówka, token z `client_id`, brak wieku, zakończona wiadomość, brak narzędzia `confirm`, usunięcie tylko przygotowane, cofnięta zgoda usuwa odpowiedzi z historii, `/api/mcp` bez zmian. pgTAP: limity, `ended`, uprawnienia funkcji, wiek nie do cofnięcia, limit 25 nietknięty.

## Zadanie 3: program

**Pliki:** `desktop/src/ai/{types,bridge,claude,run}.ts`, `preload.cts`, `main.ts`, wersja 0.8.0, `desktop/e2e/ai.spec.ts` z udawanym Claude.
- `bridge.ts`: `startBridge({ forward })` według próby: `127.0.0.1`, losowy port, token na jedno pytanie, 401 przy złym tokenie, hoście albo dowolnym `Origin`, tylko `POST /mcp`, do 1 MB.
- `claude.ts`: szukanie programu tylko w znanych, bezwzględnych miejscach; argumenty z próby i `--include-partial-messages`; `--setting-sources ""`, bo `--safe-mode` wyłącza także most (sprawdzone 30.12). Token mostu idzie przez zmienną środowiskową. Obce narzędzie na liście startowej kończy proces.
- Jeden proces na pytanie, historia w treści. Zatrzymanie, przejście na inną stronę i zamknięcie programu kończą proces i most.
- Most dodaje ciasteczka okna, `Origin`, `x-humaday-program` i `x-humaday-message`.
- `preload`: obiekt `ai` tylko na Windows. `main.ts` sprawdza typ i długość każdej wartości.

**Testy:** most; pytanie z odczytem; wygasła sesja; limit; brak programu; stop; przeładowanie; obce narzędzie; złe wartości ze strony.

## Zadanie 4: ekrany

**Pliki:** `src/features/desktop-ai/screens/*`, strony `/asystent`, `/asystent/[id]`, `/asystent/polacz` (pełny ekran), pasek boczny, małe zmiany w `chat-core.ts`.
- `chat-core.ts`: adres domowy z hosta; `host.stop?()` kończy odpowiedź wcześniej; zdarzenie `done` może mieć `changes`; nowe kody kłopotów. Dawny asystent działa jak dotąd.
- `program-host.ts`: zapis pytania → `ai.ask` → zapis odpowiedzi, jako strumień dla `createChat`. Zatrzymana odpowiedź zapisuje się z „…”.
- Łączenie: `check` → wiek → brak programu / logowanie → dane → „połączony”. Wiek i zgoda pomijane, gdy już są.
- Rozmowa: powitanie i cztery odpowiedzi przy pustej liście, pisanie, źródła, karty, usuwanie rozmowy, prosty komunikat kłopotu z przyciskiem.
- Tylko Claude: teksty nie odsyłają do ChatGPT ani Gemini. Zgoda na zdrowie wymienia trzy firmy.

**Testy:** wiek poniżej 18 zatrzymuje; bez zgody na zdrowie nie połączy; odpowiedź i karta po `done`; stop zapisuje część; wylogowanie prowadzi do logowania; usunięcie wymaga przycisku.

## Zadanie 5: całość

- `e2e/asystent-w-programie.spec.ts`: udawany most w przeglądarce, prawdziwy serwer i baza: połączenie, dodanie bloku przez `/api/program/mcp`, „Cofnij”, usunięcie przyciskiem, zapis rozmowy.
- `DESKTOP_AI_ENABLED` w `.env.example`, `deploy.yml` (nieobowiązkowy), `container.yml`, `docs/setup.md`.
- Próba w prawdziwym programie z prawdziwym Claude. Zrzuty porównane z makietami.
- Przegląd bezpieczeństwa i całej gałęzi, dziennik, `stan-projektu.md`, PRD, PR.
