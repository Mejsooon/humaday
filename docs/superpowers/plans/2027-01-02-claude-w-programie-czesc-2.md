# Claude w programie, część 2: plan

Projekt: `specs/2026-12-30-claude-w-programie-design.md`. Plan i rekomendacje zaakceptowane przez Mejsona 2.01.2027.

**Cel:** AI w programie działa także poza zakładką Asystent, a dostęp do danych zmienia się w Ustawieniach.

## Zasady dla każdej paczki

- Wszystko za `DESKTOP_AI_ENABLED` (lista kont). Dla innych kont i w przeglądarce nic się nie zmienia.
- Tylko Claude. Teksty o ChatGPT i Gemini są ukryte, makiety zostają bez zmian.
- Wyłącznik, zgodę i uprawnienia sprawdza serwer przy każdym wywołaniu. AI nie zatwierdza niczego samo.
- Bez migracji i bez zmian w `desktop/src`. Gdyby jednak były potrzebne, najpierw pytanie do Mejsona.
- Każda paczka to osobny PR. Kanwa, `docs/design/mockups` i aplikacja pokazują to samo.

## Paczki

1. **Adres repozytorium i dalekie bloki.** Nowy adres czeka na kliknięcie, przez MCP jest odrzucany. Zmiany i usuwanie do 60 dni naprzód.
2. **Ustawienia → Połączenia.** „Twoje AI” (połącz, rozłącz z pytaniem) i „Dostęp do danych” (tabela z autozapisem). Zmiana modułów kończy wpis w `mcp_connections` i dodaje nowy, więc historia zgód zostaje. Pierwszy moduł ze zdrowiem wymaga osobnej zgody. Wiersz „Program” znika z listy połączonych aplikacji. Plansze: `CMDesktopAISettings`, `…One`, `…Disconnect`.
3. **„Zapytaj AI” w modułach, tylko w programie.** Ten sam tryb wskazywania co w przeglądarce, ale odpowiedź, karta zmiany i „Cofnij” są w dymku. Rozmowa jest zwykłą rozmową w Asystencie. Nazwa miejsca idzie do AI jako dane, nie polecenie. Bez połączenia dymek mówi „Najpierw połącz AI”. Plansze: `CMDesktopAIAsk`, `…AskAnswer`, `…AskChange` i nowa dla braku połączenia.
4. **Kłopoty i pierwsze uruchomienie.** Pasek „Brak internetu” nad polem rozmowy i czwarty krok „Twoje AI” z „Pomiń na razie”, tylko w programie i na kontach z listy. Plansze: `CMDesktopAI`, `CMDesktopAIChatOffline`.

Na koniec plansze dla tekstów z części 1, które ich nie mają (błędy łączenia, cztery podpowiedzi), przegląd bezpieczeństwa i przegląd całości.

## Na co uważać

- Rozłączenie albo zmiana modułów w trakcie odpowiedzi: odpowiedź nie czyta już danych bez zgody.
- Dwa szybkie kliknięcia w tabeli dostępu: wygrywa ostatni stan z ekranu, a nie ten, który zapisał się później.
- Dymek zamknięty w trakcie odpowiedzi: odpowiedź się zatrzymuje i nie zostaje na zawsze „w toku”.
- Nazwa wiersza, która wygląda jak polecenie: AI jej nie wykonuje, a usunięcie i tak czeka na kliknięcie.
- Zmiana modułu przy otwartym dymku: dymek się zamyka i nie pokazuje odpowiedzi przy innym miejscu.
