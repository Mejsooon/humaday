# Wydatki i Subskrypcje zamiast Pieniędzy oraz budżet wyjazdu

Makiety zaakceptowane przez Mejsona 29.12 (strony „Wydatki” i „Podróże” na kanwie). Tego samego dnia Mejson poszerzył zakres: wracają wydatki z kategoriami.

## Po co

Z Pieniędzy zostają wydatki z kategoriami i Subskrypcje. Główny sposób zapisu: ktoś dyktuje Claude, co kupił i za ile, a w aplikacji przegląda to raz albo dwa razy w miesiącu. Konta, przychody, przelewy, korekty, limity i import wyciągu nie wracają. W Podróżach ma się zgadzać, ile zaplanowano, ile wydano i ile jeszcze można wydać albo zaplanować.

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

## Miesiąc w Wydatkach

- **Suma miesiąca** = zwykłe wydatki + odnowienia subskrypcji + zapłaty z wyjazdów. Każdy wydatek to jeden wiersz w bazie, więc liczy się raz.
- Liczą się zapłaty ze wszystkich wyjazdów, także kiedyś oznaczonych „poza Pieniędzmi”.
- Odnowienie i zapłata z wyjazdu mają plakietkę. Zmienia się je w Subskrypcjach i w Podróżach, tu tylko odnowienie można usunąć.
- Zwykłe wydatki porównuje się z tymi samymi dniami poprzedniego miesiąca, a zamknięty miesiąc z całym poprzednim.
- Kategorie „Subskrypcje” i „Podróże” wypełniają się same i nikt ich nie wybiera. Tych dwóch i „Inne” nie da się usunąć. Usunięcie innej przenosi jej wydatki do wskazanej.
- Konto wybiera kod (domyślne), bez pokazywania go na ekranie i w MCP.

## Dyktowanie w Claude (MCP)

- Jedna wiadomość to jedno wywołanie z kilkoma wydatkami, także z wczoraj. Gdy jeden jest błędny, nie zapisuje się żaden.
- Bez pasującej kategorii Claude pyta albo proponuje nową. Aplikacja odrzuca nieznaną kategorię i podaje listę dostępnych.
- Odczyt podaje sumę okresu i kategorii. Przychodów, przelewów, odnowień i zapłat z wyjazdów nie da się tą drogą zmienić.
- Wersja zgody na połączenie zostaje: wcześniejszy tekst obejmował więcej.

## Karta wyjazdu na Dziś

„Z planu” podpowiada niezapłacone punkty z dzisiaj. Wybrany opłaca punkt planu, więc ten sam wydatek nie liczy się dwa razy. Zmiana nazwy robi z niego zwykły wydatek.

## Rozważone podejścia

1. **Powiązana transakcja (wybrane):** ten sam mechanizm co rezerwacje, więc działają Kosz, „Cofnij” i eksport.
2. Kwota i data wprost przy punkcie planu: prostsza kolumna, ale „inne wydatki”, wydatki dnia i zostawienie zapłaty po usunięciu punktu trzeba by liczyć osobno.

## Adresy

`/wydatki` (z `?miesiac=RRRR-MM`) i `/subskrypcje` to dwa widoki jednego modułu. `/pieniadze` prowadzi do pierwszego, `/pieniadze/subskrypcje` do drugiego. Klucz modułu w bazie zostaje `pieniadze`.

## Reszta aplikacji

Pasek boczny, Dziś, Kalendarz, wyszukiwarka, powiadomienia, Ustawienia, Kosz, onboarding i zgoda na połączenie mówią o Wydatkach. MCP obsługuje wydatki, kategorie, subskrypcje i wydatki wyjazdu, a działania na kontach, przychodach, przelewach i limitach znikają. Kosz pokazuje każdy usunięty wydatek oprócz odnowień, a „Opróżnij kosz” usuwa dokładnie to, co widać. Kod kont, przelewów, limitów i importu wyciągu jest usunięty, zostaje w historii gita (ostatni commit z nim: `598938f1`).
