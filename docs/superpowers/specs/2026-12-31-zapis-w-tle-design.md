# Zapis w tle

Prośba Mejsona z 31.12: zmiany widać od razu, zapis idzie w tle i nie blokuje zakładek. Plan zatwierdzony tego samego dnia.

## Przyczyna (pomiar w CI, konta testowe)

`startTransition(async () => { await zapis })` trzyma wszystkie inne przejścia Reacta, także przejście routera, aż zapis się skończy. Czekanie sumuje się przy kilku zapisach. Kolejka akcji w Next sama nie blokuje, bo nawigacja ją wyprzedza.

Czas do zmiany adresu, każdy zapis wstrzymany o 4 s:

| Przypadek | Przed |
|---|---|
| bez zapisu | 28–30 ms |
| Dziś, po 3 odhaczeniach | 27 ms |
| Odżywianie, po 1 zapisie | 4424 ms |
| Odżywianie, po 2 zapisach | 8487 ms |
| Przepisy, po „ulubione” | 4269 ms |

Sam zapis w bazie trwa ok. 0,1 s. Resztę zajmuje ponowne rysowanie strony i paska w tej samej odpowiedzi (przy 1/4 procesora 370–980 ms) oraz ok. 25 zapytań o zakładki po każdym zapisie.

## Pakiety

1. **Odblokowanie zakładek:** `useOptimisticState` (`src/lib/use-optimistic-state.ts`) zamiast `useOptimistic` z asynchronicznym `startTransition`: Odżywianie, Przepisy, Projekty, Sport, Podróże, Subskrypcje, menu modułów.
2. **Kalendarz, Dziś i szybkie dodawanie:** okno zamyka się od razu, numer nowej rzeczy z przeglądarki, „Ponów”, ostrzeżenie przy zamykaniu okna.
3. **Mniej pracy serwera:** mniej zapytań po kolei i odświeżanie tylko tego, co się zmieniło.
4. **Pozostałe moduły** w ten sam sposób.

## Zasady

- Zmiana zostaje na ekranie do następnych danych z serwera, a przy błędzie znika z komunikatem.
- Limity, walidacja, RLS i sprawdzanie konta zostają na serwerze.
- Na serwer nadal czekają: logowanie, zgody, uprawnienia AI, usunięcie konta, opróżnianie Kosza. Usuwanie wpisu w Hasłach zostaje bez zmian, bo nie warto ryzykować utraty haseł.
- W kodzie zapisu nie używać `startTransition(async …)`.

## Po wykonaniu

- Kolejka z pakietu 2 przeszła do `src/lib/saves.ts` i służy wszystkim modułom. `calendar/block-saves.ts` to cienka warstwa dla bloków.
- Akcje odświeżają ekran przez `refreshApp()`, a nie `revalidatePath`. Ekran woła `router.refresh()` tylko po błędzie.
- Bez migracji na serwer nadal czekają: nowy projekt, kurs, przepis, subskrypcja i wyjazd.
