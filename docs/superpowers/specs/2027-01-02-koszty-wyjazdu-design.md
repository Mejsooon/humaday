# Koszty wyjazdu: projekt

Stan: czeka na ocenę Mejsona. Plansze: strona „Koszty wyjazdu · do oceny 2.01” na kanwie. Kodu nie ma.

## Problem

AI układające objazd nie ma gdzie zapisać kosztu całej trasy. Paliwo i autostrady trafiają do planu dni jako punkty, a kaucja za auto do tytułu, więc budżet jej nie pokazuje. Przyczyny w aplikacji:

- „Inne wydatki” przyjmują tylko zapłacone kwoty, najpóźniej z dzisiejszą datą;
- rezerwacja „do zapłaty” wymaga terminu płatności;
- na kaucję nie ma pola.

## Propozycja

1. **Zaplanowany wydatek wyjazdu:** nazwa i kwota, bez daty. Liczy się w „Zaplanowane, jeszcze niezapłacone” i w „Inne wydatki”.
   - „Zapłacone” z zaznaczonym „To już całość”: prawdziwa kwota zastępuje zaplanowaną.
   - Bez zaznaczenia: dopisuje jedną zapłatę, a reszta zostaje zaplanowana. Gdy zapłaty przekroczą plan, liczą się zapłaty.
2. **Rezerwacja bez terminu:** termin płatności jest opcjonalny. Bez niego nie ma przypomnienia w Kalendarzu.
3. **Kaucja zwrotna:** osobna kwota przy rezerwacji, poza ceną i budżetem. Widać ją na liście rezerwacji i w panelu budżetu.
4. **Opisy akcji dla AI** (tylko `app-actions/travel.ts`, bez instrukcji w `server.ts`): lot, auto i nocleg to rezerwacje; koszt całej trasy to zaplanowany wydatek; punkt planu to miejsce albo zajęcie; w tytułach bez cen, kaucji i „do kupienia”.

## Baza

- Nowa tabela `trip_expenses` (nazwa, kwota, zamknięty) z RLS oraz `expense_id` w `money_transactions`, tak jak dziś `point_id`.
- `trip_bookings.security_deposit`, domyślnie 0. Termin płatności może być pusty już dziś, bez zmiany w bazie.
- Do objęcia: zapis rezerwacji, kopia i cofanie wyjazdu (`trip_restore`), Kosz, eksport danych, cofanie zmian AI.
- Migracja tylko dokłada, z testem pgTAP. Uruchamia ją Mejson przed scaleniem kodu.

## Poza zakresem

Waluty, podział kosztów między osoby, kategorie wydatków wyjazdu.
