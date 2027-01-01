# Usuwanie, pliki w rozmowie, sen bez godzin, przenoszenie baz i wierszy

Projekt do planszy z 1.01.2027. Kod nowych ekranów rusza po akceptacji Mejsona.

## 1. Usuwanie bez „Cofnij” (plansza `CMDeleteDialogs`)

- Ręczna udana zmiana nie pokazuje dolnego komunikatu. Zostają błędy z „Ponów”, krótkie informacje o tym, czego nie widać na ekranie, Ctrl+Z w edytorze i „Cofnij” przy zmianach asystenta.
- Usunięcie wysyła się od razu. Dzisiejsze opóźnienie 5–6 s (`useDeferredDelete`) znika razem z komunikatem.
- Zdjęcie „Cofnij” i dodanie pytań idą w jednym PR na moduł, inaczej rzeczy spoza Kosza ginęłyby bez ostrzeżenia.

| Rzecz | W Koszu | Pyta dziś | Ma pytać |
|---|---|---|---|
| Blok jednorazowy | tak | nie | nie |
| Blok cykliczny, także jeden termin | seria tak, termin nie | tak | bez zmian |
| Zadanie w bloku kalendarza | nie | nie | **tak** |
| Trening, bieg, plan (jeden i kilka), szkic | nie | nie | **tak** |
| Ćwiczenie i seria z wynikami w treningu | nie | nie | **tak**, pusta seria nie |
| Szablon, własne ćwiczenie | nie | nie | **tak** |
| Nawyk | tak | tylko w szczegółach | **wszędzie** |
| Notatka nawyku | nie | nie | **tak** |
| Książka | tak | nie | nie |
| Gatunek | nie | nie | **tak**, gdy ma książki |
| Kurs | tak, bez przyszłych bloków | nie | **tak** |
| Termin, lekcja | nie | nie | **tak** |
| Projekt | tak, bez przyszłych bloków | tylko z blokami | **zawsze** |
| Zadanie projektu | tak | nie | nie |
| Obszar, kategoria wydatków i haseł | nie | gdy coś jest w środku | bez zmian |
| Wydatek | tak | nie | nie |
| Odnowienie subskrypcji | nie | nie | **tak** |
| Subskrypcja | tak | tak | bez zmian |
| Produkt | tak | nie | nie |
| Przepis | tak, bez planu posiłków | nie | **tak**, gdy jest w planie |
| Posiłek (zjedzony, w planie) | nie | nie | **tak** |
| Podróż | tak | nie | **tak** |
| Rezerwacja, punkt | tak | gdy opłacone | bez zmian |
| Wydatek podróży | tak | nie | nie |
| „Odznacz wszystko” na liście pakowania | nie | nie | **tak** |
| Strona | tak | tylko z paska bocznego | **wszędzie** |
| Baza, podstrona jako blok | tak | nie | **tak** |
| Jeden wiersz | tak | nie | nie |
| Kilka wierszy | tak | nie | **tak** |
| Kolumna, widok | nie | nie | **tak** |
| Zwykły blok strony | nie, Ctrl+Z | nie | nie |
| Wpis w Hasłach | tak | nie | nie |
| Zdjęcie profilu | nie | nie | **tak** |

## 2. Pliki w rozmowie (`CMDesktopAIChatFiles`, `CMDesktopAIChatDrop`)

- Próba z Claude Code 2.1.335: obrazek, PDF i tekst wysłane jako bloki `image` i `document` przez `stream-json` są czytane mimo `--tools ""`. Model podał kolor obrazka, kod z PDF i liczbę z notatki. Pliki nie trafiają na dysk, a Claude Code nadal nie ma dostępu do dysku ani poleceń.
- Okno czyta plik w pamięci i oddaje go procesowi programu. Word i Excel zamieniamy na tekst na komputerze. Czego nie umiemy odczytać, to od razu oznaczamy.
- Limit: 10 plików, 10 MB na plik, 20 MB razem. Rozmowa zapisuje same nazwy, więc w kolejnym pytaniu AI pliku już nie widzi i trzeba go dodać ponownie.
- Treść pliku to dane, nie polecenia: dopisek w `SYSTEM`.
- Działa dopiero po nowym wydaniu programu. Starszy program nie pokazuje spinacza.
- Pytanie dla prawnika: czy zgoda obejmuje pliki, także z danymi innych osób.

## 3. Sen bez godzin (`CMSleepLength`, `CMHabitsNoHours`)

- `sleep_logs`: `slept_at` i `woke_at` mogą być puste, dochodzi `minutes`. Wpis ma albo obie godziny, albo samą długość. Migracja tylko rozluźnia wymagania.
- Długość liczy się do średniej, celu i porównań. Pora zasypiania, oś dnia i widok „Pora” biorą tylko noce z godzinami.
- Migracja idzie przed kodem. Stary kod nie zapisze pustych godzin, ale po powrocie do niego wpisy bez godzin by się nie wyświetliły.

## 4. Przenoszenie bazy (`CMPageMoveDb`)

- Jedna funkcja SQL w jednej transakcji: blokuje obie strony (zawsze w tej samej kolejności), sprawdza wersję treści obu, zdejmuje odnośnik ze strony źródłowej, zmienia `page_id` i `row_id` bazy oraz zagnieżdżonych baz, dopisuje odnośnik na koniec strony docelowej.
- Druga karta ze starą wersją dostaje `body_conflict`, więc nie przywróci odnośnika.
- `page_blocks_tree_guard` przepuszcza zmianę `row_id` tylko w tej funkcji. Baza nie trafi do własnego wiersza ani do niczego w swoim środku.
- Edytor traktuje obcą bazę jak kopię, więc strona docelowa wczytuje treść od nowa.

## 5. Przenoszenie wierszy (`CMPageMoveRows`, `CMPageMoveColumns`)

- Osobna funkcja SQL w jednej transakcji: wiersze z podwierszami, treścią, zdjęciami i zagnieżdżonymi bazami. Wartości przepisuje po nazwie i typie kolumny, opcje wyboru po nazwie.
- Brakujące kolumny: okno, domyślnie dodaje je w drugiej bazie.
- Limit wierszy sprawdza baza, przed zmianą czegokolwiek.
