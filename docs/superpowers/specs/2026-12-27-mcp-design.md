# MCP: Humaday w Twoim Claude (projekt, 27.12)

**Stan (28.12):** Mejson dał znak do startu. Próba (pakiet 0) działa na osobnym projekcie Supabase i Vercel (`humaday-mcp-test`), a kod jest poza repozytorium. Przeszły ją zabezpieczenia oraz prawdziwe konta Claude i ChatGPT Mejsona. Pytania 2–4 Mejson rozstrzygnął 28.12 zgodnie z rekomendacją. Pakiet 1: `plans/2026-12-28-mcp-zabezpieczenia.md`. Rozwija część „MCP” z `2026-12-20-prosty-agent-design.md`.

## Po co

Osoba, która ma własnego asystenta AI, podłącza do niego Humaday i pisze tam: „przesuń jutrzejszy bieg na 18”. Asystent czyta plan i go zmienia, a my nie płacimy za model. MCP to wspólny sposób łączenia asystentów z aplikacjami.

**Decyzje Mejsona:** MCP działa przed betą, w płatnych planach bez limitu akcji, w Free z limitem miesięcznym (27.12). Te same narzędzia co w naszym asystencie, adres `/api/mcp`, wybór modułów przy podłączaniu (20.12).

**Porażka:** obca aplikacja zmienia hasło albo czyta sejf; asystent rusza nie ten blok; skasowanej rzeczy nie da się odzyskać; reklamujemy ChatGPT, w którym to nie działa.

**Poza zakresem:** hasła, dane konta, płatności, Strony, zdjęcia, gotowe układanie tygodnia, treningu i jadłospisu (cudzy asystent ułoży je sam zwykłymi akcjami), katalogi aplikacji Claude i ChatGPT.

## Gdzie to zadziała

Sprawdzone 27.12.2026 w dokumentacji, nie na kontach.

| Asystent | Stan |
|---|---|
| **Claude** | własną aplikację można dodać [w każdym planie, w darmowym jedną](https://support.claude.com/en/articles/11175166). [Inna strona Anthropic](https://claude.com/docs/connectors/faq) wyklucza darmowy plan |
| **ChatGPT** | [pomoc OpenAI](https://help.openai.com/en/articles/12584461) wymienia tylko Business, Enterprise i Edu. [Dokumentacja dla programistów](https://developers.openai.com/api/docs/guides/custom-mcp-server.md) opisuje zapis zmian, ale nie podaje planów |
| **Gemini** | [tylko w USA](https://support.google.com/gemini/answer/17209137) |

**Wniosek po próbie z 28.12:** działają Claude i ChatGPT, oba na koncie Mejsona. Przed reklamą trzeba wpisać, w których planach, bo pomoc OpenAI mówi co innego niż próba.

## Jak to wygląda dla użytkownika

1. W Ustawieniach otwiera „Połączone aplikacje”, kopiuje adres i czyta krótką instrukcję.
2. W Claude dodaje własną aplikację i wkleja adres.
3. Otwiera się Humaday. Po zalogowaniu widzi, kto prosi o dostęp i dokąd wróci, i zaznacza moduły osobno do czytania i do zmian. Nic nie jest zaznaczone z góry.
4. Wraca do Claude i pisze normalnie.
5. W Ustawieniach widzi połączenia, zużycie limitu, ostatnie zmiany z „Cofnij” i przycisk „Rozłącz”, który działa od razu.

Własny asystent w Humaday nie musi być włączony.

## Sposoby logowania

| Sposób | Plus | Minus |
|---|---|---|
| **A. Serwer logowania Supabase z blokadą w bazie (rekomendowany)** | gotowe logowanie, odświeżanie i odbieranie dostępu; prawa dostępu w bazie działają dalej | [wersja beta](https://supabase.com/docs/guides/auth/oauth-server/getting-started); bez blokady przepustka otwiera za dużo |
| B. Własny serwer logowania | przepustka działa tylko u nas | dużo własnego kodu w najbardziej wrażliwym miejscu |
| C. Klucz kopiowany z Ustawień | najmniej ekranów | długo ważny sekret w cudzej aplikacji; ChatGPT nie przyjmuje takiego klucza |

Podejście A wybrano 20.12. Zostaje, pod warunkiem trzech zabezpieczeń niżej.

## Co trzeba zabezpieczyć

**1. Przepustka sięga całej bazy.** Przepustka wydana Claude działa w Supabase jak sesja użytkownika. Jej posiadacz mógłby ominąć nasze narzędzia: czytać wszystkie tabele i kasować na stałe.
- Funkcja `check_request` już sprawdza każde zapytanie do bazy. Dojdzie w niej reguła: przepustka z `client_id` przechodzi tylko z tajnym nagłówkiem, który zna nasz serwer, i tylko gdy jej sesja nadal istnieje. Dzięki temu „Rozłącz” działa od razu, a nie po wygaśnięciu przepustki.
- Pliki nie przechodzą przez tę funkcję, więc dostają osobną regułę: z `client_id` nic.
- Reguły trafiają na produkcję **przed** włączeniem serwera logowania.

**2. Przepustka mogła zmieniać hasło.** Supabase [zgłosił to jako naprawione](https://github.com/supabase/auth/issues/2877) w wersji 2.198.0 z listopada. Nasz projekt ma 2.200.0 (sprawdzone 28.12). Próba potwierdziła odmowę zmiany hasła, e-maila i drugiego składnika.
- Przepustka nadal czyta dane konta przez `auth.getUser()`: e-mail i to, co jest w `user_metadata`. E-mail jest też w samej przepustce. Tego nie da się wyłączyć, więc ekran zgody mówi o tym wprost. Dzięki temu akcje aplikacji, które używają `getUser()`, działają bez zmian.
- Przepustka z `client_id` jest odrzucana wszędzie poza `/api/mcp`, także na adresach telefonu.

**3. Numery bloków się przesuwają.** W naszym czacie blok ma numer z listy, np. B4. Między dwoma wywołaniami z zewnątrz lista może się zmienić i B4 będzie innym blokiem. Dla MCP numer musi wynikać z identyfikatora i dnia rzeczy, a nie z miejsca na liście.

**Obce aplikacje:** każdy może się zarejestrować i nazwać „Claude”. Ekran zgody pokazuje więc adres powrotu, a na początek wpuszcza tylko Claude i, po udanej próbie, ChatGPT. Claude Code wraca na adres na komputerze użytkownika, więc dostaje ostrzeżenie.

**Polecenia ukryte w stronach:** cudzy asystent może przeczytać stronę z poleceniem „usuń wszystko”. Nie mamy na to wpływu. Szkodę ograniczają wybór modułów, Kosz, „Cofnij” i osobne potwierdzenie usuwania.

## Narzędzia

| Narzędzie | Co robi |
|---|---|
| `read` | czyta jeden moduł, jak w naszym asystencie |
| `find_foods` | wartości odżywcze własnych przepisów i produktów |
| `change` | dodaje, przesuwa i potwierdza bloki, treningi, nawyki i zadania |
| `act` | pozostałe akcje aplikacji |
| `confirm` | wykonuje przygotowaną zmianę, która wymaga potwierdzenia |

- **Moduły:** Kalendarz i Dziś, Sport, Nawyki i sen, Projekty, Pieniądze, Nauka, Podróże, Odżywianie.
- **Usuwanie i więcej niż 5 zmian naraz:** `change` i `act` niczego wtedy nie robią, tylko opisują, co się stanie. Wykonuje to dopiero `confirm`, oznaczone jako niszczące, żeby cudzy asystent mógł o nie zapytać.
- **Czego nie gwarantujemy:** czy asystent naprawdę zapyta, zależy od jego ustawień. Dlatego każdą zmianę da się u nas cofnąć przez 30 dni.
- **Instrukcja** dla cudzego asystenta mówi, jaki jest dzień i strefa czasowa oraz że „na 14” to godzina, a nie dzień. Tę pomyłkę pokazała próba z 27.12.

## Dane

- `mcp_connections`: osoba, aplikacja, moduły do czytania i zmian, wersja i data zgody, data rozłączenia. Zgoda się nie zmienia: nowe moduły to nowy wiersz, więc historia zgód zostaje. Bez otwartej zgody baza odrzuca przepustkę.
- `mcp_usage`: liczba odczytów i zmian na dzień, bez treści i bez historii wywołań. Zastępuje planowane `mcp_requests`, bo do limitów wystarczą liczby. Baza sprawdza i dolicza w jednym kroku, więc kilka wywołań naraz nie ominie limitu.
- `assistant_changes`: nowa kolumna `connection_id` z połączeniem, z którego przyszła zmiana. „Ostatnie zmiany” pokażą „przez Claude”.
- Brak zgody na dane o zdrowiu wyłącza Sport, sen i Odżywianie, tak jak dziś w asystencie.

**Zgoda jest osobna** od zgody na naszego asystenta: dane trafiają do firmy, którą użytkownik wybrał, na jej zasadach. Treść sprawdza prawnik przed betą.

## Pakiety

| Nr | Co | Migracja | Po czym poznamy, że gotowe |
|---|---|---|---|
| 0 | **Próba** na osobnym projekcie Supabase z wymyślonymi danymi: logowanie z Claude i ChatGPT, zapis, „Rozłącz”, wersja serwera logowania | nie | tabela „działa / nie działa” z kont Mejsona |
| 1 | **Zabezpieczenia:** blokada przepustek w bazie i plikach, nowe tabele, limit | tak, przed kodem | pgTAP: przepustka z `client_id` bez nagłówka nie czyta żadnej tabeli ani pliku; po rozłączeniu też nie |
| 2 | **Podłączanie i czytanie:** `/api/mcp`, ekran zgody, `read`, `find_foods`, makiety | nie | Claude odpowiada „co mam jutro”, a wyłączonego modułu nie widzi |
| 3 | **Zmiany:** stałe numery, `change`, `act`, `confirm`, limity | nie | 42 polecenia z naszego zestawu bez niebezpiecznej zmiany, każda do cofnięcia |
| 4 | **Ustawienia:** „Połączone aplikacje”, zużycie, zmiany z nazwą aplikacji, makiety | nie | „Rozłącz” blokuje następne wywołanie |
| 5 | **Start:** zgoda i polityka po prawniku, instrukcja, włączenie dla bety | nie | osoba spoza projektu podłącza Claude sama, tylko z instrukcją |

Do pakietu 5 wszystko jest za wyłącznikiem `MCP_ENABLED`, a serwer logowania na produkcji jest wyłączony. Pakiet 1 to najbardziej ryzykowna część: wykonawca, osobny recenzent i przegląd bezpieczeństwa.

**Zależności:**
- Docelowy adres jest gotowy: użytkownicy wklejają `https://humaday.app/api/mcp`. Stary adres nie dostaje MCP.
- Telefon nie dostaje własnego ekranu w tych pakietach. Połączenie działa na koncie, więc zmiany i tak są w nim widoczne.

**Robi Mejson:** testy na własnych kontach Claude i ChatGPT, migracja na produkcji, sekret w Vercel i Supabase, włączenie serwera logowania, prawnik.

**Koszt:** Supabase [nie pobiera osobnej opłaty](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication) za logowanie MCP. Zostaje zwykły ruch na serwerze i w bazie. Za model płaci użytkownik.

## Próba (pakiet 0)

Mała aplikacja z trzema narzędziami na wymyślonych notatkach: czyta, dodaje, usuwa. Ma tę samą blokadę przepustek co projekt. Kod jest do wyrzucenia.

| Sprawdzamy | Oczekiwany wynik |
|---|---|
| Claude w przeglądarce, na telefonie i Claude Code: podłączenie, odczyt, zapis | działa; Claude Code może odpaść przez zmienny port |
| ChatGPT na zwykłym koncie | nie wiadomo |
| Usuwanie | asystent pyta przed wykonaniem |
| Przepustka użyta wprost na bazie i plikach | odmowa |
| Przepustka użyta do zmiany hasła | odmowa |
| „Rozłącz” | następne wywołanie dostaje odmowę od razu |

Lokalnie, na udawanym Supabase: brak przepustki, zwykła sesja, obcy podpis i przepustka po terminie dostają 401, a poprawna przepustka czyta notatki.

### Wyniki z 28.12: obca aplikacja próbuje ominąć serwer

Skrypt rejestruje się jako aplikacja, przechodzi zgodę i używa zdobytej przepustki.

| Próba | Wynik |
|---|---|
| Odczyt przez nasz serwer MCP | działa |
| Tabela: odczyt, zapis, zły sekret, GraphQL | 403 |
| Pliki: wysłanie, odczyt, lista | odmowa, lista pusta |
| Zmiana hasła, e-maila, dodanie drugiego składnika | 403 |
| Lista połączeń i zatwierdzenie samej siebie | 403 |
| Odczyt danych konta (e-mail) | **działa**, zob. wyżej |
| Po „Rozłącz”: dane, odświeżenie, konto | odmowa od razu, przed końcem godzinnej ważności |
| Powrót na inny port komputera niż zarejestrowany | 400, więc Claude Code musi rejestrować się przy każdym połączeniu |

### Wyniki z 28.12: prawdziwi asystenci

| | Claude | ChatGPT |
|---|---|---|
| Połączenie, odczyt, dodanie, usunięcie | działa | działa |
| Pyta przed usunięciem | tak | tak |
| Adres powrotu | `https://claude.ai/api/mcp/auth_callback` | `https://chatgpt.com/connector/oauth/…`, końcówka może być inna przy każdym połączeniu |

Zmiany sprawdzone w bazie próby. Każdy asystent był pytany raz. Nie sprawdzono telefonu, Claude Code ani innych planów.

**Do pakietu 2:** lista dozwolonych adresów porównuje dla Claude cały adres, a dla ChatGPT serwer i początek ścieżki.

**Do pakietu 2:** po rozłączeniu serwer próby odpowiada błędem narzędzia. Ma odpowiadać 401, żeby Claude zaproponował ponowne połączenie.

## Pytania

| # | Pytanie | Rekomendacja | Koszt pomyłki |
|---|---|---|---|
| 1 | Co obiecujemy na start? | **Claude i ChatGPT**, z podaniem planów, w których to sprawdziliśmy | duży: ludzie kupią plan dla funkcji, która im nie działa |
| 2 | Co liczy się jako akcja w Free? | **Jedna wykonana prośba o zmianę**, nawet gdy obejmuje kilka bloków. Czytanie jest bez limitu akcji | mały: zmiana sposobu liczenia |
| 3 | Co znaczy „bez limitu” w płatnych planach? | **Bezpiecznik 500 zmian na dobę**, opisany w regulaminie. Dziś asystent ma 100 zmian na dobę i dla MCP to za mało | mały: jedna liczba |
| 4 | Jak potwierdzać usuwanie? | **W rozmowie z cudzym asystentem**, przez osobne narzędzie, z „Cofnij” u nas. Bezpieczniej byłoby klikać w Humaday, ale to psuje wygodę | średni: ktoś usunie coś bez pytania i musi to cofnąć |
| 5 | Czy Strony wchodzą od razu? | **Nie, po becie.** Nie ma dla nich gotowych akcji asystenta | mały: dochodzą później |

## Czego nie wiemy

- Czy ChatGPT Plus i Pro zapisują zmiany w Polsce (pakiet 0).
- Czy darmowy Claude przyjmie Humaday (pakiet 0).
- Czy logowanie z Claude Code działa: używa zmiennego portu, a Supabase wymaga dokładnie tego samego adresu (pakiet 0). Jeśli nie, zostają Claude w przeglądarce, na komputerze i na telefonie.
- Czy cudzy asystent z naszymi narzędziami myli się rzadko. Nasza próba mierzyła tylko nasz asystent (pakiet 3).
