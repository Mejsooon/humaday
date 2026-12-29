# Plan: Wydatki, Subskrypcje i budżet wyjazdu

Spec: `docs/superpowers/specs/2026-12-29-subskrypcje-i-budzet-wyjazdu-design.md`.

1. Migracja `20270127100000_point_payments.sql` z testem pgTAP i typami.
2. Obliczenia w `travel/model.ts` z testami (zwroty, nadpłata, zaliczka, zapłacone punkty, waluty).
3. Akcje i ekrany Podróży: „Zapłacone”, budżet, lista wyjazdów, karta na Dziś, okna bez wyboru konta.
4. Moduł Subskrypcje: mniejszy odczyt danych, widok, okno, adresy; usunięcie reszty Pieniędzy.
5. Reszta aplikacji: nazwy, powiadomienia, Kosz, wyszukiwarka, onboarding, asystent i MCP.
6. Wydatki: odczyt miesiąca, akcje wydatków i kategorii (bez wyboru konta), ekran, okna, adres `/wydatki`, przełącznik.
7. MCP: kilka wydatków z jednej wiadomości, kategorie, odczyt miesiąca.
8. Kosz zgodny z „Opróżnij kosz”, „Z planu” na karcie wyjazdu, nazwy w reszcie aplikacji.
9. Testy lokalne, zrzuty obok makiet, e2e w CI, dziennik, pull request.

Kolejność na produkcji: najpierw migracja (Mejson), potem scalenie.
