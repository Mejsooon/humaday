# Web bez wbudowanego asystenta

Decyzja Mejsona z 28.12, makieta zaakceptowana tego samego dnia. Pytania zadaje się w Claude przez połączenie MCP, a plan zostaje w Humaday.

## Co się zmienia

- **„Zapytaj”** zostaje w górnym pasku. Dymek ma pytanie do poprawienia, trzy podpowiedzi, „Kopiuj pytanie” i „Otwórz w Claude”. Link to `https://claude.ai/new?q=` z pytaniem, nazwą i numerem rzeczy. Szczegółów z ekranu nie wysyłamy, Claude czyta je przez połączenie.
- Po otwarciu dymek pokazuje „Pytanie czeka w Claude”. Po powrocie na kartę plan się odświeża.
- Bez połączenia dymek prowadzi do Ustawień → Połączenia. Na kontach bez MCP przełącznika „Zapytaj” nie ma.
- **Znika z webu:** Rozmowy (pasek, szukanie, adresy), karta powrotu na Dziś, zakładka „Asystent”, cele na ekranie i plan Ultra.
- **Plany:** Free i Pro. Czytanie bez limitu, zmiany 25 w miesiącu w Free i bez limitu w Pro.
- **„Nie wyszło trzeci raz”** zostaje. Liczy je baza, bez modelu i bez zgody na asystenta. Kliknięcie otwiera Sport albo dzień w Kalendarzu.

## Jak

- `ASSISTANT_IN_APP=1` włącza stary asystent w webie (`src/features/assistant/in-app.ts`). Na produkcji zmiennej nie ma. Kod i zapisane dane zostają, bo korzysta z nich MCP i telefon.
- e2e ustawia tę zmienną, więc testy starego asystenta dalej pilnują wspólnego kodu.
- Migracja `20270126100000_plan_nudges.sql` podmienia tylko funkcję w bazie, danych nie usuwa. Idzie **po** wdrożeniu kodu.

## Poza zakresem

Telefon (nadal ma asystenta), dokumenty prawne, usuwanie kodu i danych asystenta.
