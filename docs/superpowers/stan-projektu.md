# Stan projektu rhytm (aktualizuj na koniec każdego etapu)

Ostatnia aktualizacja: 2026-12-28 (wybór modelu w Rozmowach, PR 277). Skrócony 23.12: pełna historia etapów jest w dziennikach i w gicie (`git show 8658ab86:docs/superpowers/stan-projektu.md`).

## Gdzie jesteśmy

**Web jest zbudowany i na produkcji:** Dziś, Kalendarz, Sport, Nawyki i sen, Pieniądze, Nauka, Projekty, Odżywianie, Podróże, Hasła, Strony, asystent (etapy 1–6), konto, onboarding, Ustawienia i Kosz. Mejson potwierdził 23.12, że funkcje działają, także mapa, zdjęcia i głosówki.

- **Baza:** wszystkie migracje do `20270126100000_plan_nudges` są na produkcji (sprawdzone 28.12). Nie cofać aplikacji do starszych wersji: nie znają nowszych danych.
- **Makiety:** kanwa „Humaday Web Design”, jej kopia i aplikacja są zgodne. Świadome uproszczenia: `makiety-porownanie-2026-12-23.md`.
- **Bezpieczeństwo:** poprawki po przeglądzie, CSP bez nonce, zgoda na dane o zdrowiu i wiek 16+ są w `main` (PR 193–200).
- **Aplikacja na Windows:** pakiety 1–5 z sześciu są w `main` (PR 206–211): okno, instalator bez podpisu, logowanie Google przez przeglądarkę, ikona przy zegarze, skróty, start z systemem, powiadomienia systemowe, widok 80%, wydania z tagu i aktualizacje w tle. Wszystkie pięć Mejson sprawdził (23–24.12), także aktualizację z 0.5.0 na 0.5.1. Wydania: GitHub Releases. Projekt: `specs/2026-12-23-aplikacja-desktopowa-design.md`.
- **Nowa marka** „Humaday” jest w webie na produkcji (PR 264). Nazwa: `src/lib/brand.ts`, logo: `src/components/brand/logo-paths.ts`, ikony: `node scripts/brand/render.mjs`. Program na komputer ma ją w `main` (PR 268), pierwsze wydanie z nią to 0.6.0: nazwa, ikony, identyfikator `app.humaday.desktop` z dawnym `guid` instalatora, więc aktualizacja zastępuje 0.5.1. Osobne etapy: telefon, adresy i domeny, baza. Web działa na `humaday.app` od 27.12; stary adres `rhytm-v2.vercel.app` musi działać dalej, bo używają go telefon i program do wersji 0.6.0. Program od 0.7.0 otwiera `humaday.app`.
- **Asystent wyłączony w webie** (PR 291–293, scalone 28.12): „Zapytaj” otwiera Claude, projekt w `specs/2026-12-28-bez-asystenta-design.md`. Migracja `20270126100000_plan_nudges` jest na produkcji. Telefon nadal ma asystenta. Opis wbudowanego asystenta (telefon i `ASSISTANT_IN_APP=1`):
  - **Asystent** działa tylko na kontach z `profiles.assistant_enabled`. Od 27.12 zna cele i ich powody, bierze je pod uwagę w radach i sam zaczyna rozmowę z powiadomienia (PR 271). W Rozmowach można wybrać model (PR 277): Sonnet 5.6 (domyślny, klucz Anthropic) albo GPT-6.1 Terra (Vercel AI Gateway); Mejson potwierdził 28.12, że Sonnet 5.6 działa na produkcji. Zgoda ma wersję 9, prawnik jej jeszcze nie widział. Ekrany telefonu do tego robi osobny czat; serwer ma dla nich `saveOnboardingAnswers`.

## W toku

- `docs/strona-asystent-plany` (PR 144): dzienniki strony, filmów i rolek z innych rozmów. Nie zamykać ani nie usuwać, bo tych wpisów nie ma w `main`. Scalenie wymaga połączenia dzienników z 19 i 21–23.12.
- `docs/makiety-dzis-2212`: makiety telefonu i ich dziennik, osobna rozmowa.

## Dalej

Kolejność z decyzji Mejsona (`CLAUDE.md`, „Kierunek”):
1. **Aplikacja na Windows i macOS** w Electronie, zbudowana z tego webu. Wersja na macOS jest na `main`, budowana i testowana w CI, bez publicznego wydania i bez próby na prawdziwym Macu. Dalej druga część pakietu 6: podpis, notaryzacja i aktualizacje na macOS, gdy będzie konto Apple.
2. **Telefon** (iOS i Android, Expo): projekt w `specs/2026-12-24-aplikacja-mobilna-design.md`, zatwierdzony 24.12 razem z makietami. Pakiet 1 z 33 (szkielet) jest w `main` (PR 213 i 215), działa na iPhonie w Expo Go i na Androidzie z pliku APK. Pakiet 2 (połączenie z serwerem) jest w `main` (PR 216). Pakiet 3 (logowanie, rejestracja, wiek i zgoda, konto do usunięcia) jest w `main` (PR 218). Pakiety 4 (dane bez internetu), 5 (ekran „Dziś”) i 6 (dodawanie i podsumowanie dnia) są w `main` (PR 219–221). Pakiet 7 (kalendarz) jest w `main` (PR 222). Pakiet 8 (formularz, powtarzanie i przeciąganie bloków) jest w `main` (PR 223). Pakiet 9 (nawyki) jest w `main` (PR 224). Pakiet 10 (sen) jest w `main` (PR 225). Pakiet 11 (start: cele, oś dnia, nawyk) jest w `main` (PR 226). Pakiety 12 (powiadomienia), 13 (moduły i szukanie) i 14 (ustawienia i konto) są w `main` (PR 227–230), migracje przeszły 24.12. Powiadomienia na Androidzie czekają na Firebase, a na iPhonie na płatne konto Apple. Mejson potwierdził 24.12, że aplikacja działa na iPhonie. Pakiet 15 (kosz i pomoc) jest w `main` (PR 231). Pakiet 16 (Sport: tydzień, historia, plan, bieg i inne sporty) jest w `main` (PR 232). Pakiet 17 (trening na siłowni) jest w `main` (PR 233). Pakiet 18 (szablony, ćwiczenia, statystyki biegu) jest w `main` (PR 234). Pakiet 19 (pieniądze: miesiąc i transakcje) jest w `main` (PR 235). Pakiet 20 (subskrypcje, konta, kategorie) jest w `main` (PR 236). Pakiet 20b (import z CSV) jest w `main` (PR 237). Pakiet 21 (nauka) jest w `main` (PR 238). Pakiet 22 (projekty) jest w `main` (PR 239). Pakiet 23 (odżywianie: dzień, plan, zakupy) jest w `main` (PR 240). Pakiet 24 (przepisy i produkty) jest w `main` (PR 241). Pakiet 25 (podróże bez map) jest w `main` (PR 242). Pakiet 25b (mapy) jest w `main` (PR 243). Pakiet 26a (strony: lista, strona, bazy danych, wiersze) jest w `main` (PR 244). Pakiet 26b (kolumny, CSV, nowe bazy, ikony) jest w `main` (PR 245). Pakiet 27 (edytor stron) jest w `main` (PR 246). Pakiet 28 (asystent i jego ustawienia) jest w `main` (PR 247). Pakiet 29 (głosówki, ułożone plany, powroty) jest w `main` (PR 248). Pakiet 30 (logowanie Google i Apple) jest w `main` (PR 249); Apple czeka na konto Apple Developer. Pakiet 31 (hasła): próba szyfrowania jest w `main` (PR 250) i przeszła na wirtualnym iPhonie; Android niesprawdzony. Ekrany Haseł i ustawienia sejfu są w `main` (PR 256); w Expo Go sejf się nie otwiera, potrzebna pełna wersja aplikacji. Zostają pakiety 32 (plan i płatności, najpierw projekt) i 33 (sklepy).

**MCP** (przed betą, decyzja Mejsona z 27.12): projekt w `specs/2026-12-27-mcp-design.md`, próba (pakiet 0) się udała, pakiet 1 (blokady i limity w bazie, PR 279) jest w `main`. Serwer logowania i sekret zostają wyłączone do startu MCP. Serwer do czytania (pakiet 2A, `plans/2026-12-28-mcp-serwer.md`) i ekran zgody `/polacz` (2B) są w `main` od 28.12 (PR 280, 281, 282), za wyłącznikiem `MCP_ENABLED`. Próba czytania z prawdziwym Claude się udała. Pakiet 3 (zmiany, `plans/2026-12-28-mcp-zmiany.md`) jest scalony (PR 284), sprawdzony z prawdziwym Claude na próbnym projekcie, na produkcji wyłączony. Pakiet 4 (zakładka „Połączenia”: „Rozłącz”, limit, „Cofnij”) jest scalony 28.12 (PR 286, razem z makietą z PR 285), za tym samym wyłącznikiem. Próba na prawdziwej bazie pominięta 28.12, do zrobienia przed włączeniem MCP. Dalej pakiet 5 (start): plan w `plans/2026-12-28-mcp-start.md` przyjęty 28.12: najpierw produkcja tylko z kontem Mejsona (lista kont w `MCP_ENABLED`, PR 288, scalony 28.12; sekret i OAuth Server ustawione na produkcji, Claude działa na koncie Mejsona od 28.12, „Cofnij” i „Rozłącz” na produkcji bez śladu próby), wszyscy dopiero po prawniku. Osobne zgody (dane o zdrowiu, wyraźna zgoda asystenta) są w webie w `main` (PR 291); telefon jeszcze ich nie ma.

**Hosting:** próba na Cloudflare Containers działa na `humaday-trial.humaday.workers.dev` (kod na `main`, plan w `plans/2026-12-28-cloudflare-proba.md`; zostały Claude, zdjęcie, mapa, import, eksport i e-maile). Plan przeniesienia produkcji: `plans/2026-12-29-przeniesienie-produkcji.md`, decyzja Mejsona z 29.12: przenosimy. Kod wdrażania na gałęzi `feat/cloudflare-production`, dalej sekrety i próba generalna. Do przełączenia produkcja jest na Vercelu.

Nie zaczęte: płatności i moduł „Filmy i seriale” (makiety na gałęzi `feat/northwind-etap-8-filmy`; rusza tylko na sygnał Mejsona).

## Czeka na Mejsona

- Konto Apple Developer (99 USD rocznie) przed betą i ktoś z Makiem na godzinny test.
- Logowanie dwuetapowe na GitHubie: niepotwierdzone, czy włączone.
- „Do decyzji” z nowych układów w dziennikach 21 i 22.12. Koszt pomyłki jest prawie wszędzie mały. Dwa punkty wymagają wyboru: wybór istniejącego bloku w oknie zadania (Projekty) i liczba pytań w opisie planu Ultra.
- „Require current password when updating” w Supabase (`docs/setup.md`, krok 2.6): niepotwierdzone, czy włączone.
- Polityka prywatności i regulamin w aplikacji to zaślepki. Ich treść i treść zgody na dane o zdrowiu sprawdza prawnik.
- Zgoda na usunięcie nieużywanych kolumn (`odlozone.md`, „Osobne decyzje”).
- Import wyciągu z prawdziwego pliku z banku: niepotwierdzony.

## Wskazówki do pracy

- **Kopie robocze:** pracować w `git worktree` od `origin/main`. Główny folder stoi na `main` i aktualizuje się tylko na prośbę Mejsona. Gdy `git worktree remove` pada na „Filename too long”, kopię usuwa PowerShell `Remove-Item -LiteralPath "\\?\C:\…" -Recurse -Force`, potem `git worktree prune`.
- **Ekrany** są na całą szerokość okna, nawet gdy makieta ma `max-width` (Mejson, 12.12). Sprawdzać 1440 i 1920 px.
- **Makiety:** czytać też skrypt i style animacji, nie tylko zrzut. Test wczytania musi czytać konsolę, bo błąd składni w skrypcie makiety nie zatrzymuje strony.
- **Wygląd bez logowania:** tymczasowa strona `src/app/dev/…` z danymi przykładowymi, usuwana przed commitem. `pnpm dev` potrafi serwować stary HTML; pomaga restart.
- **shadcn:** CLI 4.24.1 dopisuje fałszywą paczkę `cn` i potrafi nadpisać `globals.css` oraz pliki `ui/*`; takie zmiany cofać. Własne zmiany w kodzie dostawcy mają znacznik `// rhytm:`.
- **`cacheComponents`** trzyma opuszczony ekran w `<Activity>`, więc stan zostaje po wyjściu. To, co ma zniknąć, czyścić w sprzątaniu `useLayoutEffect`.
- **Części wspólne ekranów:** `dziennik/2026-12-21.md`, wpis „Aplikacja: nowy układ Dziś i części wspólne”.
- **Testy ekranów** puszczać jako jeden przebieg; dwie części naraz przekraczają limity czasu.

## Ważne miejsca w kodzie

- **Moduły:** `src/features/<moduł>/`, z akcjami serwera w `actions.ts`.
- **Strony:** `src/features/pages/`, tabela w `table/`, edytor bloków w `editor/`.
- **Asystent:** `src/features/assistant/`, zmiany z „Cofnij” w `changes/`.
- **Aplikacja na komputer:** `desktop/`, z własną instalacją (`pnpm install` w tym folderze). `pnpm start` otwiera okno, `pnpm test` testuje, `pnpm dist` robi instalator w `desktop/release/`.
- **Powłoka:** `src/components/shell/`. **Kontrolki:** `src/components/ui/`, starsze w `src/components/controls/`.
- **Testy:** e2e w `e2e/`, pgTAP w `supabase/tests/`, zrzuty w `e2e/visual.spec.ts`.
