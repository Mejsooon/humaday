# Onboarding, pamięć dla AI i osobowości asystenta

Data: 2.01.2027. Stan: **plansze zaakceptowane przez Mejsona 2.01, bez kodu.**

## Po co

Mejson: onboarding ma być bardziej rozbudowany, „żeby agent po takim onboardingu wiedział już, z czym boryka się użytkownik, co jest dla niego trudne, jakie ma marzenia, na czym mu zależy”. Odpowiedzi mają trafiać do pamięci, z której korzysta każde podłączone AI. Asystent ma przestać odpowiadać nijako.

Dobry wynik: pierwsza odpowiedź AI odnosi się do tego, co ta osoba powiedziała, a ona sama wie, co AI o niej wie, i może to usunąć.

**Nie robimy:** testu osobowości, diagnoz, zbierania notatek po cichu, nacisku i serii, telefonu, wbudowanego asystenta w przeglądarce.

## Decyzje Mejsona (2.01)

1. Onboarding ma być dłuższy i pytać o człowieka.
2. AI może dopisać coś do pamięci tylko po kliknięciu „Zapamiętaj”.
3. Trzy osobowości: Przyjaciel, Coach, Rzeczowy.
4. O ton pytamy każdego, także w przeglądarce.

## Podejścia

| Podejście | Plus | Minus |
|---|---|---|
| Krótki: trzy kroki, pytania dopiero w rozmowie | szybki start | AI zaczyna od zera, a bez AI odpowiedzi nie ma wcale. Odrzucone przez Mejsona |
| **Rozbudowany: krótkie ekrany, jedno pytanie na ekran (wybrane)** | odpowiedzi ma każdy, da się pominąć i poprawić | dziewięć ekranów zamiast trzech |
| Rozmowa z AI zamiast formularza | najbardziej naturalny | wymaga połączonego AI przed startem, nie działa w przeglądarce |

## Przebieg

| Pasek | Ekran | Co zapisuje | Można pominąć |
|---|---|---|---|
| Cele | Co chcesz ogarnąć? (imię, 8 celów, bez zmian) | `profiles.goals`, pamięć `goal` | nie |
| O Tobie 1/4 | Co Ci najczęściej staje na drodze? | `difficulty` | tak |
| O Tobie 2/4 | O czym marzysz? i po co | `goal` z `reason` | tak |
| O Tobie 3/4 | Na czym Ci najbardziej zależy? (do trzech) | `preference` | tak |
| O Tobie 4/4 | Kiedy najlepiej Ci się działa? Czego nie ruszać w planie? | `preference` | tak |
| Twój dzień | oś dnia jak dziś; „Mój projekt” proponowany w dobrej porze | bloki | tak |
| Nawyk | jak dziś | nawyk | tak |
| Asystent | Jak AI ma z Tobą rozmawiać? | ton | nie, zaznaczony Przyjaciel |
| Asystent | Tyle o Tobie wiem: popraw albo usuń | dopiero tu zapis odpowiedzi | nie |
| Twoje AI | bez zmian, tylko w programie | | tak |

- Odpowiedzi osobiste zapisują się dopiero po „Zapisz”. Przerwany onboarding niczego o człowieku nie zostawia.
- W trakcie pytań nie pokazujemy rosnącej listy notatek: widok notatek onieśmiela. Obok siedzi asystent i jednym zdaniem mówi, co zrobi z odpowiedzią.
- „Pierwsze kroki” na Dziś zostają. Osoby, które mają już konto, nie przechodzą onboardingu drugi raz: to samo uzupełnią w Ustawieniach.

## Pamięć

- **Jedna dla każdego AI.** Istniejąca tabela `assistant_memories`, źródło `onboarding`. Limity bez zmian: 50 rzeczy, 160 znaków, 10 celów.
- **Skąd:** tylko odpowiedzi i własne słowa tej osoby. Nigdy z nazw bloków, notatek, plików ani stron. Serwer sprawdza, że proponowane zdanie jest w jej wiadomości (`quote.ts`), a do AI trafia ona jako dane, nie polecenia (`memoryLines`).
- **Dopisywanie przez AI:** w programie pod odpowiedzią pojawia się karta „Zapamiętać?”. Bez kliknięcia nic się nie zapisuje, a odmowa nie wraca w tej samej rozmowie. Aplikacje Claude i ChatGPT w tej wersji tylko czytają pamięć: nie mamy tam własnego przycisku.
- **Gdzie widać:** Ustawienia → Asystent. Każda rzecz ma źródło i datę oraz „Popraw” i „Zapomnij”. Całość można wyłączyć albo wyczyścić. Eksport i usunięcie konta obejmują pamięć jak dotąd.
- **Starzenie:** bez zmian. O rzecz starszą niż termin AI najpierw pyta.

## Osobowości

Zmienia się tylko sposób mówienia. Fakty, uprawnienia, potwierdzanie usunięć i ostrożność są takie same.

| | „Nie chce mi się dziś iść na siłownię” |
|---|---|
| Przyjaciel | Jasne, odpuść dziś. W czwartek o 18:00 masz wolne. Przenieść siłownię? |
| Coach | A 20 minut zamiast godziny? Też się liczy. Jeśli nie dziś, to czwartek o 18:00. Co wybierasz? |
| Rzeczowy | Czwartek, 18:00, jest wolny. Przenieść siłownię? |

- **Coach** proponuje mniejszą wersję raz. Po „nie” odpuszcza. Przy chorobie, bólu, urazie i wyczerpaniu nie namawia wcale.
- Dzisiejsze „Nie oceniaj i nie namawiaj” z instrukcji serwera zostaje dla Przyjaciela i Rzeczowego. Coach dostaje jeden opisany wyżej wyjątek.
- Prawnik i biznesmen odpadają: sugerują poradę specjalisty. Ich zwięzłość ma Rzeczowy.

## Jak to trafia do AI

- **Program:** ton dokleja serwer na początku `instructionsFor` (`src/features/mcp/server.ts`), a pamięć AI czyta narzędziem `about_person` (zmiana przy budowie: długie instrukcje są ucinane). Ton działa od następnej rozmowy, zmiana pamięci od następnego odczytu. Nowe wydanie programu nie jest do tego potrzebne. Karta „Zapamiętać?” i pierwsza rozmowa są częścią strony; przed kodem trzeba sprawdzić, czy most programu przepuści tę kartę.
- **Aplikacje Claude i ChatGPT:** te same instrukcje z serwera, ale aplikacja może je stosować słabiej. Mówimy o tym wprost i nie obiecujemy takiego samego tonu.
- **Pierwsza rozmowa** nawiązuje do jednej odpowiedzi i zadaje jedno pytanie. Gdy ktoś wszystko pominął, zostaje pytanie zatwierdzone 29.12.
- **Bez AI i w przeglądarce:** odpowiedzi i tak pomagają ułożyć pierwszy dzień. Ekran tonu mówi, że usłyszysz go po połączeniu AI.

## Prywatność

- Żadne AI nie widzi pamięci, dopóki człowiek nie połączy go i nie zgodzi się na dostęp. W „Co AI może zobaczyć?” dochodzi „O Tobie” w osobnej ramce, domyślnie niezaznaczone i bez modyfikacji (plansze `CMOnboardingNewAccess*`). „Zaznacz cały odczyt” tego nie obejmuje (decyzja Mejsona z 2.01). Zgoda jest w osobnej kolumnie `about_person`, w starych połączeniach `false`, więc wersje zgody nie rosną i nikt nie musi łączyć AI od nowa.
- Gotowe odpowiedzi nie dotyczą zdrowia. Cele „trening”, „sen” i „jedzenie” są dostępne tylko ze zgodą na dane o zdrowiu, a AI dostaje je tylko z dostępem do danego modułu.
- Przy polach na własne słowa prosimy, żeby nie pisać o chorobach, lekach i diagnozach. Nie skanujemy treści pod tym kątem.
- Dzisiejsza pamięć działa tylko ze zgodą na dane o zdrowiu. Tu musi działać też bez niej, więc ten warunek trzeba rozdzielić.

**Do prawnika:**
1. Czy odpowiedzi o trudnościach, marzeniach i wartościach mieszczą się w umowie, czy potrzebują osobnej zgody?
2. Czy prośba o niewpisywanie danych o zdrowiu wystarcza, gdy ktoś i tak je wpisze?
3. Czy wartości i marzenia mogą ujawnić poglądy albo wyznanie i co wtedy z przekazaniem ich dostawcy AI?
4. Czy „Coach” wymaga zastrzeżenia, że to nie jest porada zdrowotna?

## Kod po akceptacji (kolejność)

1. Migracja: jedno pole na ton w `assistant_settings` i zapis pamięci bez zgody na zdrowie, z testem pgTAP.
2. Pamięć i ton w `instructionsFor`, testy zachowań trzech tonów, potem próba z prawdziwym AI.
3. Ustawienia → Asystent.
4. Ekrany onboardingu.
5. Karta „Zapamiętać?” i pierwsza rozmowa, w porozumieniu z pracą nad Claude w programie.

Testy zachowania: nic o człowieku nie zapisuje się przed „Zapisz”; „Zapomnij” usuwa rzecz z następnej rozmowy; bez dostępu AI nie dostaje pamięci; tekst polecenia wpisany do pamięci pozostaje danymi; Coach nie namawia drugi raz.

## Plansze

Strona „Onboarding i pamięć · zaakceptowane 2.01” na kanwie „Humaday Web Design”, kopia w `docs/design/mockups`. **Świadomie wyprzedzają kod.** Obecne plansze onboardingu i „Twoje AI” opisują dzisiejszą aplikację; nowe je zastąpią razem z kodem.

## Przyjęte razem z planszami (2.01)

| Rzecz | Przyjąłem | Koszt pomyłki |
|---|---|---|
| Długość: dziewięć ekranów | tak, sześć z nich można pominąć | średni: część osób odpadnie. Ekran łatwo wyciąć |
| Nawyk zostaje | tak | mały |
| Domyślny ton | Przyjaciel | mały |
| Pamięć w „Co AI może zobaczyć?” odznaczona na start | tak | średni: kto nie zaznaczy, dostanie AI bez pamięci |
| Zakładka Ustawienia → Asystent wraca | tak, dla każdego | mały |
