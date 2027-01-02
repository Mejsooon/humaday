# Koszty wyjazdu: projekt

Stan: zaakceptowane przez Mejsona 2027-01-02. Plansze: strona „Koszty wyjazdu” na kanwie.

## Problem

AI układające objazd nie ma gdzie zapisać kosztu całej trasy. Paliwo i autostrady trafiają do planu dni jako punkty, a kaucja za auto do tytułu, więc budżet jej nie pokazuje. Przyczyny w aplikacji:

- „Inne wydatki” przyjmują tylko zapłacone kwoty, najpóźniej z dzisiejszą datą;
- rezerwacja „do zapłaty” wymaga terminu płatności;
- na kaucję nie ma pola.

## Rozwiązanie

1. **Zaplanowany wydatek wyjazdu:** nazwa i kwota, bez daty. Liczy się w „Zaplanowane, jeszcze niezapłacone” i w „Inne wydatki”.
   - „Zapłacone” z zaznaczonym „To już całość”: prawdziwa kwota zastępuje zaplanowaną.
   - Bez zaznaczenia: dopisuje jedną zapłatę, a reszta zostaje zaplanowana. Gdy zapłaty przekroczą plan, liczą się zapłaty.
2. **Rezerwacja bez terminu:** termin płatności jest opcjonalny. Bez niego nie ma przypomnienia w Kalendarzu.
3. **Kaucja zwrotna:** osobna kwota przy rezerwacji, poza ceną i budżetem. Widać ją na liście rezerwacji i w panelu budżetu.
4. **Opisy akcji dla AI** (tylko `app-actions/travel.ts`, bez instrukcji w `server.ts`): lot, auto i nocleg to rezerwacje; koszt całej trasy to zaplanowany wydatek; punkt planu to miejsce albo zajęcie; w tytułach bez cen, kaucji i „do kupienia”.

## Baza

- Nowa tabela `trip_expenses` (nazwa, kwota) z RLS oraz `expense_id` w `money_transactions`, tak jak dziś `point_id`. „To już całość” usuwa pozycję planu, a zapłaty zostają w „Innych wydatkach”; tak samo usunięcie planu.
- `trip_bookings.security_deposit`, puste = bez kaucji (dzięki temu stare zmiany AI dalej można cofnąć). Termin płatności może być pusty już dziś, bez zmiany w bazie.
- Objęte: zapis rezerwacji, `trip_snapshot`, eksport danych, cofanie zmian AI. Plan znika od razu, bez Kosza, jak rzecz do spakowania. `trip_restore` bez zmian, bo aplikacja go już nie używa.
- Migracja tylko dokłada, z testem pgTAP. Uruchamia ją Mejson przed scaleniem kodu.

## Poza zakresem

Waluty, podział kosztów między osoby, kategorie wydatków wyjazdu.
