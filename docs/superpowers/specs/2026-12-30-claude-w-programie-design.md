# Claude w programie na Windows

**Stan:** projekt z 30.12.2026, zaakceptowany przez Mejsona 30.12.2026. Wygląd: plansze `CMDesktopAI*` (PR 315).

## Cel

Osoba z planem Claude Pro albo wyższym pyta w programie Humaday o swój dzień i zmienia go w rozmowie, na własnym koncie Claude. Humaday nie płaci za AI i nie widzi hasła ani tokenów Claude.

## Jak to działa

1. Strona w oknie programu prosi program o odpowiedź.
2. Program uruchamia zainstalowany osobno, niezmieniony Claude Code, bez okna terminala.
3. Claude pyta o dane lokalny most w programie. Most działa na `127.0.0.1`, ma losowy port i jednorazowy token.
4. Most pyta serwer Humaday sesją zalogowaną w oknie. Serwer sprawdza zgodę, moduły i limit.
5. Odpowiedź pojawia się na ekranie w trakcie pisania i zapisuje się na koncie.

## Rozważone sposoby

| Sposób | Ocena |
|---|---|
| **Most i sesja okna, osobna trasa na serwerze** | Wybrany. Jedno logowanie i jedna zgoda, bez dodatkowego tokenu na dysku. |
| Most i osobne połączenie OAuth, jak w próbie | Mniej zmian na serwerze, ale program musiałby trzymać i odświeżać token do danych. |
| Łącznik „Humaday MCP” z claude.ai | Dawałby we Free także aplikację Claude i telefon, czyli funkcję z Pro. |

## Co sprawdzone przed kodem (30.12, Claude Code 2.1.335)

Na pustym, osobnym folderze ustawień; konto Mejsona nieruszone.

- `claude auth login` działa bez terminala: otwiera przeglądarkę i czeka. Dokończenia logowania nie sprawdzono.
- Bez logowania `claude auth status` zwraca kod 1, a pytanie kończy się błędem z `authentication_failed`.
- **Po wygaśnięciu sesji `auth status` nadal mówi „zalogowany”.** Dopiero pytanie zwraca `authentication_failed`. Sam status nie wystarczy, żeby pokazać „połączony”.

## Z czego korzystamy ponownie

- `src/features/mcp`: narzędzia, uprawnienia, zmiany, zgoda na dane o zdrowiu.
- `src/features/assistant`: zapis rozmów i wiadomości, karta zmiany, „Cofnij”, lista rozmów.
- Bez zmian zostają `/api/mcp`, limit 25 zmian miesięcznie i wyłączony asystent w webie.

## Część 1

**Program (`desktop/`)**
- Most i uruchamianie Claude według próby. Tylko narzędzia Humaday, bez plików, poleceń, stron i cudzych łączników.
- `preload` dostaje jeden obiekt `ai`: stan, logowanie, pytanie, zatrzymanie i zdarzenia. Nazwa AI jest parametrem z zamkniętej listy, więc ChatGPT i Gemini dojdą bez zmiany kształtu.
- Program przyjmuje wywołania tylko z głównej ramki `humaday.app`. Strona nie podaje ścieżek, argumentów ani adresów.
- Program nie usuwa ustawień logowania Claude Code, także klucza API użytkownika. Nie czyta plików z danymi logowania.

**Serwer**
- Trasa `/api/program/mcp`: sesja z ciasteczka, zgodne pochodzenie, własny nagłówek i JSON. Token połączonej aplikacji (z `client_id`) jest odrzucany.
- „Program” to wpis w `mcp_connections` ze stałym identyfikatorem. Zmiana modułów kończy wpis i dodaje nowy, więc historia zgód zostaje.
- Zmiana jest przypięta do rozmowy i wiadomości. Serwer sprawdza, że należą do tej samej osoby.
- Usunięcie i duża zmiana tylko się przygotowują. Wykonuje je przycisk na karcie. AI nie dostaje narzędzia `confirm`.
- Wyłącznik `DESKTOP_AI_ENABLED` z listą kont, jak `MCP_ENABLED`. Pusty oznacza wyłączone. Ekrany wymagają też programu, który ma `ai`.

**Baza (jedna migracja, niczego nie usuwa)**
- Osobny licznik programu: 500 zmian i 5000 odczytów dziennie. Nie zużywa 25 zmian z połączeń MCP.
- Potwierdzenie 18 lat na koncie. Odpowiedzi „16 albo 17” nie zapisujemy.
- Przy rozmowie nazwa AI, które w niej odpowiada.

**Ekrany**
- Łączenie z Asystenta: brak programu, logowanie, wiek, dane i zgoda, „połączony”.
- Asystent: pierwsza wiadomość, pisanie, odczyt, zmiana, usunięcie, lista rozmów.
- W części 1 „Program” widać na obecnej liście w Połączeniach, z „Rozłącz”.

## Część 2

„Zapytaj AI” na ekranach modułów, „Twoje AI” i „Dostęp do danych” w Ustawieniach, pełne ekrany kłopotów, krok „Twoje AI” w pierwszym uruchomieniu i usuwanie bloków dalszych niż 14 dni. W części 1 kłopoty mają prosty komunikat, żeby rozmowa nie wisiała.

## Decyzje do potwierdzenia

1. **Usuwa tylko przycisk.** Napisane „tak” nie wystarcza, więc polecenie ukryte w notatce niczego nie usunie.
2. **Pierwsza wiadomość jest stałym tekstem z makiety.** Pojawia się od razu i nie zużywa limitu.
3. **Rozmów nie zapisujemy na dysku.** Po ponownym uruchomieniu programu Claude dostaje ostatnie wiadomości z konta.
4. **Łączenie kończy się krótkim pytaniem próbnym,** bo sam status bywa nieprawdziwy. Zużywa odrobinę limitu.
5. **ChatGPT i Gemini są ukryte,** także w tekstach, które do nich odsyłają. Zgoda na dane wymienia trzy firmy. Makiety się nie zmieniają; ta różnica zniknie, gdy dojdą pozostałe AI.
6. **Krok w pierwszym uruchomieniu przechodzi do części 2,** bo przy włączonym jednym koncie nikt go teraz nie zobaczy.
7. **Rozmowy z dawnego asystenta zostają na koncie, ale nie widać ich na liście.** Mogą zawierać dane, na które nowa zgoda nie pozwala.

## Ryzyka

- Zasady Anthropic pozwalają osobie zalogować się w niezmienionym Claude Code, ale nie opisują programu, który uruchamia go lokalnie. Potwierdzić przed włączeniem dla wszystkich.
- Most nie chroni przed złośliwym programem działającym na tym samym koncie Windows.
- Zgodę na dane o zdrowiu sprawdza prawnik przed włączeniem dla wszystkich.

## Sprawdzanie i kolejność

- Testy: most (bez tokenu, zły token, obca strona), trasa (brak sesji, obce pochodzenie, wyłącznik), uprawnienia, licznik i pgTAP, rozmowa z udawanym Claude w e2e programu.
- Przegląd bezpieczeństwa i całej gałęzi przed oddaniem.
- Kolejność: zielone CI, migracja (Mejson), próba w programie z tej gałęzi, „scal do main”, wydanie programu na osobne słowo.
