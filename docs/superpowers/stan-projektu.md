# Stan projektu rhytm (aktualizuj na koniec każdego etapu)

Ostatnia aktualizacja: 2027-01-02 (plany przed betą na `main`; Claude w programie: część 1 w wydaniu 0.9.0, część 2 na `main`; makiety trzech AI w programie; wcześniej Wydatki i Subskrypcje zamiast Pieniędzy, wyjście z Vercela, telefon wstrzymany). Skrócony 23.12: pełna historia etapów jest w dziennikach i w gicie (`git show 8658ab86:docs/superpowers/stan-projektu.md`).

## Gdzie jesteśmy

**Web jest zbudowany i na produkcji:** Dziś, Kalendarz, Sport, Nawyki i sen, Pieniądze, Nauka, Projekty, Odżywianie, Podróże, Hasła, Strony, asystent (etapy 1–6), konto, onboarding, Ustawienia i Kosz. Mejson potwierdził 23.12, że funkcje działają, także mapa, zdjęcia i głosówki.

- **Baza:** wszystkie migracje do `20270201100000_two_plans` są na produkcji (sprawdzone 2.01.2027). Nie cofać aplikacji do starszych wersji: nie znają nowszych danych.
- **Makiety:** kanwa „Humaday Web Design”, jej kopia i aplikacja są zgodne. Świadome uproszczenia: `makiety-porownanie-2026-12-23.md`.
- **Bezpieczeństwo:** poprawki po przeglądzie, CSP bez nonce, zgoda na dane o zdrowiu i wiek 16+ są w `main` (PR 193–200).
- **Aplikacja na Windows:** pakiety 1–5 z sześciu są w `main` (PR 206–211): okno, instalator bez podpisu, logowanie Google przez przeglądarkę, ikona przy zegarze, skróty, start z systemem, powiadomienia systemowe, widok 80%, wydania z tagu i aktualizacje w tle. Wszystkie pięć Mejson sprawdził (23–24.12), także aktualizację z 0.5.0 na 0.5.1. Wydania: GitHub Releases. Projekt: `specs/2026-12-23-aplikacja-desktopowa-design.md`.
- **Nowa marka** „Humaday” jest w webie na produkcji (PR 264). Nazwa: `src/lib/brand.ts`, logo: `src/components/brand/logo-paths.ts`, ikony: `node scripts/brand/render.mjs`. Program na komputer ma ją w `main` (PR 268), pierwsze wydanie z nią to 0.6.0: nazwa, ikony, identyfikator `app.humaday.desktop` z dawnym `guid` instalatora, więc aktualizacja zastępuje 0.5.1. Osobne etapy: telefon, adresy i domeny, baza. Web działa na `humaday.app` od 27.12. Program od 0.7.0 otwiera `humaday.app`; starsze wersje otwierają `rhytm-v2.vercel.app` i przestaną działać, gdy Mejson usunie projekt na Vercelu.
- **Asystent wyłączony w webie** (PR 291–293, scalone 28.12): „Zapytaj” otwiera Claude, projekt w `specs/2026-12-28-bez-asystenta-design.md`. Migracja `20270126100000_plan_nudges` jest na produkcji. Opis wbudowanego asystenta (`ASSISTANT_IN_APP=1`, dziś tylko w testach):
  - **Asystent** działa tylko na kontach z `profiles.assistant_enabled`. Od 27.12 zna cele i ich powody, bierze je pod uwagę w radach i sam zaczyna rozmowę z powiadomienia (PR 271). W Rozmowach można wybrać model (PR 277): Sonnet 5.6 (domyślny, klucz Anthropic) albo GPT-6.1 Terra (Vercel AI Gateway); Mejson potwierdził 28.12, że Sonnet 5.6 działa na produkcji. Zgoda ma wersję 9, prawnik jej jeszcze nie widział. Ekrany telefonu do tego robi osobny czat; serwer ma dla nich `saveOnboardingAnswers`.

## W toku

- **Mapa podróży przy objazdach** (gałąź `feat/travel-tour-map`, bez migracji): miejsca szukane w całym kraju, AI dowiaduje się, czego nie ma na mapie. Po wdrożeniu do uzupełnienia miejsca w zapisanym wyjeździe Mejsona, za jego zgodą. Szczegóły: dziennik z 2.01.
- **Koszty wyjazdu** (gałąź `feat/trip-costs`, zawiera też poprawkę mapy; migracja `20270203100000_trip_costs.sql` **przed** scaleniem): zaplanowane wydatki całej trasy, kaucja poza budżetem, rezerwacja bez terminu płatności, opisy akcji dla AI. Specyfikacja: `specs/2027-01-02-koszty-wyjazdu-design.md`.
- **Onboarding, pamięć dla AI i osobowości asystenta** (projekt i plansze na `main`, PR 360): projekt `specs/2027-01-02-onboarding-pamiec-osobowosci-design.md` i 28 plansz na stronie „Onboarding i pamięć · zaakceptowane 2.01”. Mejson zaakceptował 28 plansz 2.01, dwie plansze zgody na pamięć czekają na ocenę. Kod w czterech częściach (`plans/2027-01-02-onboarding-pamiec-tony.md`). Część 1, baza i pamięć, jest na `main` od 2.01 (PR 364, migracja `20270202100000` na produkcji), za wyłącznikiem `ABOUT_PERSON_ENABLED`. Część 2, Ustawienia → Asystent, jest na gałęzi `feat/assistant-settings-tone`: ton rozmowy dla każdego, lista „Co AI o Tobie wie” za tym samym wyłącznikiem. Onboardingu i karty „Zapamiętać?” jeszcze nie ma, plansze świadomie je wyprzedzają.
- **Lista Mejsona z 1.01** (projekt: `specs/2027-01-01-lista-mejsona-design.md`, plansze zaakceptowane 1.01, PR 344). Na `main`: PR 342, 343, 345, 346, 348–351. Na `main` także PR 352: malowany asystent przy logowaniu, rejestracji i onboardingu. Program na Windows z tym wszystkim: wydanie 0.9.0 (tag `v0.9.0`). Próba zdań z prawdziwym Claude zrobiona 2.01: dane i cofanie działają, język odpowiedzi poprawił PR 354. Cała lista jest zamknięta.
- **Zapis w tle** (scalony 1.01, PR 332, 333, 335 i 338): zmiany widać od razu, a zapis nie blokuje zakładek. Wspólna kolejka: `src/lib/saves.ts`. Bez migracji. Do sprawdzenia przez Mejsona na produkcji i w programie. Projekt: `specs/2026-12-31-zapis-w-tle-design.md`.
- **Claude w programie, część 1** (PR 317): na `main` i na produkcji od 30.12, w programie na Windows od wydania 0.9.0. Łączenie z Claude Code i rozmowa w Asystencie. Za wyłącznikiem `DESKTOP_AI_ENABLED` (lista kont), migracja `20270128100000_desktop_ai` jest na produkcji. Projekt: `specs/2026-12-30-claude-w-programie-design.md`.
- **Claude w programie, część 2** (na `main` od 2.01, plan: `plans/2027-01-02-claude-w-programie-czesc-2.md`): cztery paczki, każda w osobnym PR. 1: adres repozytorium tylko po kliknięciu i usuwanie bloków do 60 dni naprzód (gałąź `feat/ai-repo-link`). 2: „Twoje AI” i „Dostęp do danych” w Ustawieniach. 3: „Zapytaj AI” w modułach. 4: brak internetu i krok w pierwszym uruchomieniu. Bez migracji. Wszystkie cztery są na `main` od 2.01 (PR 356–359), nowe wydanie programu nie jest potrzebne. Zostaje próba z prawdziwym Claude.
- **Plany przed betą** (na `main` od 2.01.2027, PR 361): dwa plany zamiast trzech, Free bez limitów modułów i wpisów, Pro 19 zł albo 190 zł za rok, Claude i ChatGPT we Free do 250 zmian miesięcznie dla wszystkich w becie (decyzja Mejsona z 2.01.2027). Migracja `20270201100000_two_plans` jest na produkcji. Po wdrożeniu Claude i ChatGPT trzeba połączyć jeszcze raz (zgoda w wersji 4). Płatności i jedno urządzenie we Free: osobno.
- Makiety nowego cennika (scalone, PR 314, zaakceptowane 29.12, na kanwie): Pro 19 zł, 190 zł za rok, Free bez limitów, bez planu Ultra, „Połączenia” w Pro, a na Macu też we Free do 250 zmian miesięcznie, dopóki nie ma programu na Maca. Pytania otwarte dla kodu: czy po powrocie do Pro zapytać ponownie o dostęp do danych o zdrowiu; czy zmiany zrobione w Pro w tym samym miesiącu liczą się do 250; po czym rozpoznajemy osobę z Makiem (np. po systemie urządzenia aktywnego na koncie) i co się dzieje z połączeniem i licznikiem, gdy przejdzie na Windows. Pokazują stan po uruchomieniu płatności. Do tego czasu aplikacja wygląda jak plansze `…Beta`.
- Jedno urządzenie we Free: makiety zaakceptowane 29.12 (18 plansz na kanwie i w `docs/design/mockups`). Kod nie jest zaczęty. Mac we Free: zob. makiety nowego cennika.
- Tabela tygodnia (scalona, PR 311): godziny w blokach są pod siatką tygodnia w Kalendarzu, a nie na „Dziś”. Bez migracji.
- Wydatki (scalone): moduł Pieniądze staje się Wydatkami z kategoriami (`/wydatki`) i Subskrypcjami (`/subskrypcje`), bez kont, przychodów i limitów. Claude zapisuje wydatki z podyktowanej wiadomości. Budżet wyjazdu liczy się jedną regułą i ma „Zapłacone” przy punkcie planu. Na `main` i na stronie od 29.12 (PR 308), migracja `20270127100000_point_payments` na produkcji. Tego samego dnia jasne przyciski zamiast czarnych (PR 309). Do sprawdzenia: głosówka z wydatkami w prawdziwej rozmowie z Claude; przycisk w mailach jest jeszcze czarny. Projekt: `specs/2026-12-29-subskrypcje-i-budzet-wyjazdu-design.md`.
- Makiety AI w programie: „Zapytaj AI” w programie na komputer, przez ChatGPT, Claude albo Gemini z konta użytkownika. Wersja z dwoma AI scalona i zaakceptowana 29.12, wersja z Gemini zaakceptowana 30.12 i scalona (PR 315). Gemini nie rusza bez zaznaczenia, że telemetria jest wyłączona, a pytanie o wiek jest przed Claude i Gemini. 38 plansz na kanwie, na stronie „AI w programie”, i w `docs/design/mockups`. Stare plansze asystenta (30) usunięte. Zgoda na dane jest jedna dla wszystkich AI w programie; przed wydaniem sprawdzi ją prawnik. Kod: zob. „Claude w programie”. Próba techniczna udała się 30.12; niesprawdzone zostało pierwsze logowanie na czystym komputerze. ChatGPT czeka na zgodę OpenAI.
- Makiety „Dziś”, Kalendarza i Sportu z większymi odstępami (wariant A, zaakceptowane 30.12, na kanwie, PR 318) oraz pozostałych działów. Kod przeniesiony w trzech paczkach, każda scalana po zielonym CI (zgoda Mejsona z 30.12). Paczka 1 (na `main`, PR 320): części wspólne, Dziś, Kalendarz, Nawyki i sen, Sport. Paczka 2 (na `main`, PR 321): Wydatki, Odżywianie, Nauka. Paczka 3 (na `main`, PR 322): Projekty, Podróże, Hasła, Ustawienia, Kosz. Strony zostają bez zmian (decyzja Mejsona z 30.12).
- Wygląd z 31.12 (na produkcji, PR 324–327): grafitowy główny przycisk, nowe czarne logo (słońce z dwoma kręgami), nagłówki w Public Sans jak na stronie. Kanwa ma to samo. Ikona zainstalowanej aplikacji bez zmian; program na komputer dostaje koralową z malowanym ludzikiem z następnym wydaniem (gałąź `feat/koralowa-ikona-programu`). Ekran braku sieci w programie dostanie to z następnym wydaniem.
- Ekran zgód `/polacz` (na produkcji od 31.12, PR 329, bez migracji): „Odczyt” i „Modyfikacja”, większe odstępy, szczegóły rozwijane, zgoda w wersji 3. Claude trzeba połączyć jeszcze raz.
- „Co AI może zobaczyć?” w programie w tym samym układzie: na produkcji od 31.12 (PR 336). Zgoda w wersji 2, więc dane w programie trzeba wybrać jeszcze raz. Bez migracji.
- `docs/strona-asystent-plany` (PR 144): dzienniki strony, filmów i rolek z innych rozmów. Nie zamykać ani nie usuwać, bo tych wpisów nie ma w `main`. Scalenie wymaga połączenia dzienników z 19 i 21–23.12.
- `docs/makiety-dzis-2212`: makiety telefonu i ich dziennik, osobna rozmowa.

## Dalej

Kolejność z decyzji Mejsona (`CLAUDE.md`, „Kierunek”):
1. **Aplikacja na Windows i macOS** w Electronie, zbudowana z tego webu. Wersja na macOS jest na `main`, budowana i testowana w CI, bez publicznego wydania i bez próby na prawdziwym Macu. Dalej druga część pakietu 6: podpis, notaryzacja i aktualizacje na macOS, gdy będzie konto Apple.
2. **Telefon wstrzymany** (decyzja Mejsona z 29.12). Kod jest usunięty; ostatni commit z nim to `594f5bc6`, projekt `specs/2026-12-24-aplikacja-mobilna-design.md`, makiety na kanwach. W bazie zostały nieużywane funkcje telefonu, np. `save_phone_device`.

**MCP** (przed betą, decyzja Mejsona z 27.12): projekt w `specs/2026-12-27-mcp-design.md`, próba (pakiet 0) się udała, pakiet 1 (blokady i limity w bazie, PR 279) jest w `main`. Serwer logowania i sekret zostają wyłączone do startu MCP. Serwer do czytania (pakiet 2A, `plans/2026-12-28-mcp-serwer.md`) i ekran zgody `/polacz` (2B) są w `main` od 28.12 (PR 280, 281, 282), za wyłącznikiem `MCP_ENABLED`. Próba czytania z prawdziwym Claude się udała. Pakiet 3 (zmiany, `plans/2026-12-28-mcp-zmiany.md`) jest scalony (PR 284), sprawdzony z prawdziwym Claude na próbnym projekcie, na produkcji wyłączony. Pakiet 4 (zakładka „Połączenia”: „Rozłącz”, limit, „Cofnij”) jest scalony 28.12 (PR 286, razem z makietą z PR 285), za tym samym wyłącznikiem. Próba na prawdziwej bazie pominięta 28.12, do zrobienia przed włączeniem MCP. Dalej pakiet 5 (start): plan w `plans/2026-12-28-mcp-start.md` przyjęty 28.12: najpierw produkcja tylko z kontem Mejsona (lista kont w `MCP_ENABLED`, PR 288, scalony 28.12; sekret i OAuth Server ustawione na produkcji, Claude działa na koncie Mejsona od 28.12, „Cofnij” i „Rozłącz” na produkcji bez śladu próby), wszyscy dopiero po prawniku. Osobne zgody (dane o zdrowiu, wyraźna zgoda asystenta) są w webie w `main` (PR 291); telefon jeszcze ich nie ma.

**Hosting:** od 29.12 `humaday.app` działa na Cloudflare (Worker `humaday`, wdrażany z `main` po zielonym CI przez `.github/workflows/deploy.yml`). Nowa wersja wchodzi po ok. 5 minutach, więc migracje muszą pasować do starego i nowego kodu. Kod nie zależy już od Vercela. Powrót do poprzedniej wersji: Actions → Deploy → starszy przebieg → „Re-run all jobs”. `www` przekierowuje reguła w Cloudflare, rekordy główne mają adresy zastępcze, bo ruch przejmuje trasa Workera. Projekty na Vercelu są usunięte 29.12. Próbne środowisko też. **Token Cloudflare do wdrożeń wygasa 28.01.2027.** Lista na później: ostatni wpis dziennika z 29.12.

Nie zaczęte: płatności i moduł „Filmy i seriale” (makiety na gałęzi `feat/northwind-etap-8-filmy`; rusza tylko na sygnał Mejsona).

## Czeka na Mejsona

- Konto Apple Developer (99 USD rocznie) przed betą i ktoś z Makiem na godzinny test.
- Logowanie dwuetapowe na GitHubie: niepotwierdzone, czy włączone.
- „Do decyzji” z nowych układów w dziennikach 21 i 22.12. Koszt pomyłki jest prawie wszędzie mały. Wyboru wymaga jeszcze wybór istniejącego bloku w oknie zadania (Projekty).
- „Require current password when updating” w Supabase (`docs/setup.md`, krok 2.6): niepotwierdzone, czy włączone.
- Polityka prywatności i regulamin w aplikacji to zaślepki. Ich treść i treść zgody na dane o zdrowiu sprawdza prawnik.
- Zgoda na usunięcie nieużywanych kolumn (`odlozone.md`, „Osobne decyzje”).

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
