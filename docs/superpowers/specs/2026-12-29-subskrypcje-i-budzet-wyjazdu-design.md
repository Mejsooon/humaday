# Subskrypcje zamiast Pieniędzy i budżet wyjazdu

Makiety zaakceptowane przez Mejsona 29.12 (sekcje „Subskrypcje” i „Podróże” na kanwie).

## Po co

Z Pieniędzy zostają same Subskrypcje. W Podróżach ma się zgadzać, ile zaplanowano, ile wydano i ile jeszcze można wydać albo zaplanować.

## Obliczenia wyjazdu

- **Wydane** = zapłaty za rezerwacje minus zwroty + zapłacone punkty planu + inne wydatki.
- **Zaplanowane** = reszta do zapłaty za rezerwacje + szacunki niezapłaconych punktów planu.
- **Wolne** = budżet − wydane − zaplanowane. Poniżej zera: „Ponad budżet”.
- **Możesz jeszcze wydać** = budżet − wydane.
- Punkt planu liczy się raz: szacunek, a po zapłacie prawdziwa kwota.
- Nadpłata za rezerwację jest wydana, dopóki nie wróci zwrotem.
- Jedna waluta, ta z konta. Liczby są w groszach, więc waluta nie zmienia obliczeń.

## Dane

- Nowa kolumna `money_transactions.point_id` (pusta dla starych wierszy). Zapłata punktu to zwykły wydatek wyjazdu z tym powiązaniem, tak jak przy rezerwacji.
- Po usunięciu punktu zapłata zostaje jako „inny wydatek” albo idzie z nim do Kosza i z nim wraca.
- Tabele kont, kategorii, limitów i transakcji zostają bez zmian. Konto wybiera baza (domyślne). Odnowienia zapisują się dalej, bo z nich jest „Już zapłacone”.
- `trips.in_money` zostaje w bazie, aplikacja go nie zmienia.

## Rozważone podejścia

1. **Powiązana transakcja (wybrane):** ten sam mechanizm co rezerwacje, więc działają Kosz, „Cofnij” i eksport.
2. Kwota i data wprost przy punkcie planu: prostsza kolumna, ale „inne wydatki”, wydatki dnia i zostawienie zapłaty po usunięciu punktu trzeba by liczyć osobno.

## Adresy

`/subskrypcje` to moduł. `/pieniadze` i `/pieniadze/subskrypcje` na niego przekierowują. Klucz modułu w bazie zostaje `pieniadze`.

## Reszta aplikacji

Pasek boczny, Dziś, Kalendarz, wyszukiwarka, powiadomienia, Ustawienia, Kosz, onboarding i zgoda na połączenie mówią o Subskrypcjach. MCP obsługuje subskrypcje i wydatki wyjazdu, a działania na transakcjach, kontach, kategoriach i limitach znikają. Kod ekranów miesiąca, kont, kategorii i importu wyciągu jest usunięty, zostaje w historii gita (ostatni commit z nim: `598938f1`).
