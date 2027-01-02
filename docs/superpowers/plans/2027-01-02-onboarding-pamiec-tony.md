# Onboarding, pamięć i tony: cztery pull requesty

Projekt: `specs/2027-01-02-onboarding-pamiec-osobowosci-design.md`. Każde scalenie i migracja po zgodzie Mejsona.

| PR | Co wchodzi | Warunek |
|---|---|---|
| 1. Baza i pamięć | migracja `20270202100000`, narzędzie `about_person`, wyłącznik `ABOUT_PERSON_ENABLED` | migracja na produkcji **przed** scaleniem |
| 2. Ustawienia → Asystent | ton (wybór i instrukcja dla AI), lista „Co o Tobie wiem” | próba trzech tonów na prawdziwym AI, konto demo |
| 3. Onboarding | nowe pytania, ton, podsumowanie, zapis po „Zapisz”, osobne „O Tobie” w zgodzie | plansze ocenione 2.01 |
| 4. Karta „Zapamiętać?” | dopisywanie po kliknięciu, pierwsza rozmowa | |

## Zasady

- **Wyłącznik.** `ABOUT_PERSON_ENABLED` ma format `MCP_ENABLED`. Dopóki jest pusty, pytań o trudności, marzenia i wartości nie ma w onboardingu, a AI nie dostaje pamięci. Włącza go Mejson po odpowiedzi prawnika. Ton od niego nie zależy.
- **Zgoda.** Osobna kolumna `mcp_connections.about_person`, na start `false`. Stare połączenia nie dostają pamięci. Wersje `MCP_CONSENT_VERSION` i `PROGRAM_CONSENT_VERSION` nie rosną (zmiana z 2.01): stare połączenia i tak mają `false`, a podniesienie wersji kazałoby wszystkim łączyć AI od nowa. Zmiana modułów zakłada nowy wiersz, więc musi przepisać tę zgodę.
- **Zdrowie.** AI bez żadnego modułu ze zdrowiem dostaje tylko odpowiedzi z onboardingu, bez samopoczucia i bez celów z zamkniętych modułów. Cel o śnie ma własny obszar `sleep`.
- **Dlaczego narzędzie, a nie instrukcja.** Claude Code ucina instrukcje serwera po około 2 tysiącach znaków, a nasza ma już ponad 3. Pamięć na końcu by nie dotarła. Narzędzie czyta ją na bieżąco, więc „Zapomnij” działa od następnego odczytu. Z tego samego powodu ton w PR 2 musi stać na początku instrukcji.

## Po części 2, do pamiętania w części 3

- „Najlepsza pora” i „Nie ruszać” z planszy `CMAssistantAbout` nie mają jeszcze własnego rodzaju w bazie. Dziś `preference` pokazuje się jako „Ważne dla Ciebie”. Gdy onboarding zacznie je zapisywać, trzeba je rozróżnić.
- Onboarding bierze nazwy, opisy i przykłady tonów z `src/features/assistant/memory/tones.ts`, a zapisuje przez `saveTone`.
- Zmiana modułów tworzy nowy wiersz w `mcp_connections`, więc zgoda „O Tobie” musi się na niego przenieść.
