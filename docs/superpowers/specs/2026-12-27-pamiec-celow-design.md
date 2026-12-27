# Asystent: pamięć celów i rady, które z niej korzystają (projekt, 27.12)

**Stan:** kierunek przyjęty przez Mejsona 27.12, razem z odpowiedziami poniżej. Dalej makiety do akceptacji, potem kod.

**Po co:** ten sam opuszczony trening znaczy co innego dla kogoś, kto chce startować w zawodach, a co innego dla kogoś, kto biega dla spokojnej głowy. Asystent ma to wiedzieć i radzić inaczej.

**Porażka, nawet gdyby wszystko działało:** asystent poucza; wypomina cele przy każdej odpowiedzi; zgaduje, co jest dla kogoś ważne; radzi spać krócej, żeby zdążyć z planem.

Rozwija `2026-12-21-powroty-i-pamiec-design.md` i niescalony projekt „po co” z 19.12 (gałąź `docs/strona-asystent-plany`). Z tego drugiego zostaje: powód słowami osoby, przypięty do rzeczy z aplikacji, najwyżej jedna zmiana naraz.

## Odpowiedzi Mejsona (27.12)

1. Asystent odzywa się pierwszy: reaguje na plan, niepowodzenia i zmiany, ale nie po pierwszym razie, tylko na przykład po trzecim. Robi to powiadomieniem w aplikacji, które po kliknięciu otwiera rozmowę. Nikt nie musi o niczym pamiętać.
2. Kwota, na którą ktoś zbiera, stoi przy celu w pamięci asystenta.
3. Próba na prawdziwym modelu może kosztować do 1 USD.

## Co jest dziś (sprawdzone w kodzie)

- **Pamięć:** najwyżej 50 zdań po 160 znaków, tylko z rozmowy, z „Zapomnij” i wyłącznikiem. Kod sprawdza, że cytat naprawdę stoi w wiadomości osoby. Zdania nie mają rodzaju, a data nie wpływa na ich wagę.
- **Do pytania trafiają wszystkie zdania** i ogólne cele z pierwszego uruchomienia („regularnie trenować”), bez powodu.
- **Reguły rady nie ma.** Instrukcja mówi tylko, żeby korzystać z pamięci bez zapowiadania.
- **Powód niezrobienia bloku już zapisujemy** w podsumowaniu dnia. Asystent może go czytać, więc nie trzeba o niego pytać drugi raz.
- **W Pieniądzach nie ma celu oszczędzania.** Jest tylko konto typu „oszczędności” z saldem. „Zbieram na aparat, 4500 zł do maja” nie ma dziś gdzie stać.
- **Bez zgody na dane o zdrowiu** cała pamięć jest wyłączona.

## Sposoby

| Sposób | Plus | Minus |
|---|---|---|
| **A. Rozbudować obecną pamięć: rzecz dostaje rodzaj, a cel także powód, ważność i powiązanie (polecany)** | jedno miejsce do wglądu i usuwania; działają obecne prawa dostępu, eksport, „Zapomnij” i „Cofnij”; starszy telefon pokaże cele jako zwykłe zdania | część kolumn jest pusta przy zwykłych zdaniach |
| B. Osobna tabela celów obok pamięci | czystszy podział | druga pamięć: osobny wgląd, limit, eksport i cofanie; telefon wymaga zmian od razu |
| C. Pole „po co” w każdym module | powód stoi przy rzeczy | cel bez rzeczy w aplikacji („spokojna głowa”) nie ma gdzie stać; zmiany w sześciu modułach |

## Co się zapisuje

| Rodzaj | Przykład | Jak się starzeje |
|---|---|---|
| Cel | „Start w zawodach na 10 km” | nie znika; po terminie albo po 90 dniach asystent raz pyta, czy nadal aktualny |
| Trudność | „Po 19:00 brakuje siły na projekty” | po 60 dniach asystent pyta, zanim się na niej oprze |
| Preferencja | „Woli biegać rano” | jak trudność, ale po 180 dniach |
| Samopoczucie | „Ostatnio przytłacza go praca” | po 14 dniach nie trafia już do pytań; zostaje na liście, dopóki osoba jej nie usunie |
| Zwykła rzecz | „W środy pisze bloga” | jak dziś |

**Cel** ma dodatkowo:
- **powód**, jednym zdaniem, słowami osoby;
- **„Najważniejszy”**, który ustawia tylko osoba. Gdy kłócą się dwa cele o tej samej ważności, asystent pyta, a nie wybiera;
- **obszar** (Sport, Pieniądze, Nauka…) i opcjonalnie jedną rzecz z modułu: nawyk, projekt, kurs, szablon treningu, konto albo wyjazd. Zapisujemy tylko wskazanie. Nazwę, termin i postęp asystent czyta na świeżo;
- opcjonalnie **kwotę i datę**, bo Pieniądze ich nie mają. Ile już jest, wynika z salda powiązanego konta oszczędnościowego.

Najwyżej 10 celów, a razem z resztą dalej 50 rzeczy.

## Skąd asystent wie

1. **Rozmowa.** Jak dziś: „Zapamiętane: … · Zapomnij” pod odpowiedzią i ten sam wymóg dosłownego cytatu.
2. **„Po co Ci to?”** w oknie nowego nawyku i nowego projektu: jedno pole, nieobowiązkowe.
3. **Ustawienia → Asystent → „Dodaj cel”.**
4. **Onboarding telefonu.** Serwer dostaje gotową funkcję, która przyjmuje temat i powód z zamkniętej listy 4 × 4 z makiety. Przyjmie też porę, o której najtrudniej, i zapisze ją jako trudność. Telefon wywoła ją po założeniu konta i po zgodzie na dane o zdrowiu. Kodu telefonu teraz nie zmieniamy.

Rzeczy wpisane poza rozmową czekają w aplikacji. Do modelu trafiają dopiero po zgodzie na asystenta.

## Kiedy i jak radzi

W rozmowie tylko w dwóch sytuacjach: **coś nie wyszło** albo **nowy plan kłóci się z celem** (czas, pieniądze, termin). Przy zwykłych pytaniach o celach nie wspomina. Kiedy zaczyna sam, mówi następna część.

1. Sprawdza cele, które tego dotyczą, i dane z dozwolonych modułów.
2. Mówi, co z czym się kłóci, z liczbą z danych.
3. Proponuje **jedną** zmianę i pyta. Nic nie zmienia bez „tak” albo „Zastosuj”.
4. Gdy osoba odmówi, robi to, o co prosiła, i nie wraca do tego w tej rozmowie.

**Skąd ta rada:** pod odpowiedzią jest wiersz „Wzięte pod uwagę: cel „Start w zawodach na 10 km” · Sport · Nauka”. Cel w tym wierszu prowadzi do Ustawień, gdzie da się go poprawić. Wiersz układa kod z tego, co asystent naprawdę odczytał, a nie model.

**Czego nie proponuje:** krótszego snu, pomijania posiłków, treningu mimo bólu, rezygnacji z leczenia. Gdy brakuje czasu, szuka go gdzie indziej albo mówi, że plan jest za duży.

## Asystent odzywa się pierwszy

Powiadomienie trafia pod dzwonek, a na urządzenia z włączonymi powiadomieniami także jako push. Kliknięcie otwiera nową rozmowę, w której asystent mówi pierwszy.

| Kiedy | Przykład powiadomienia |
|---|---|
| to samo nie wyszło 3 razy w 14 dni (ten sam blok z serii, trening z szablonu) | „Interwały: nie wyszło trzeci raz. Zmienimy coś w planie?” |
| to samo zostało przełożone 3 razy w 14 dni | „Nauka: przełożone trzeci raz. Poszukamy lepszej pory?” |
| do terminu najważniejszego celu zostało najwyżej 30 dni, a w najbliższych 7 dniach nie ma nic z jego obszaru | „Zawody za 3 tygodnie, a w tym tygodniu nie ma biegania.” |
| budżet nowego wyjazdu przed terminem celu to co najmniej połowa brakującej kwoty | „Lizbona i aparat w tym samym czasie. Sprawdzimy budżet?” |

**Żeby nie męczył:**
- najwyżej jedno takie powiadomienie dziennie i dwa w tygodniu;
- o tym samym najwcześniej po 14 dniach, a po dwóch nieklikniętych z rzędu po 60;
- liczy się od nowa, gdy rzecz raz wyjdzie albo plan się zmieni. Liczą się tylko dni oznaczone jako niezrobione;
- cisza nocna działa jak przy innych powiadomieniach;
- osobny przełącznik „Gdy coś nie wychodzi” w Ustawienia → Powiadomienia. Wyłączony przełącznik „powroty” w asystencie też je wyłącza;
- tylko z aktualną zgodą na asystenta i na moduł, którego sprawa dotyczy. Treningi także tylko ze zgodą na dane o zdrowiu.

**Skąd wie:** co wieczór o 18:00 liczy to baza, tak jak dzisiejsze przypomnienie o zagrożonym projekcie. Tekst powiadomienia układa kod. Model rusza dopiero po kliknięciu, więc nieprzeczytane powiadomienie nic nie kosztuje. Na ekranie blokady widać nazwę rzeczy, ale nigdy powodu celu.

**Po kliknięciu** asystent czyta cele i dane, a potem pisze pierwszą wiadomość z jedną propozycją. Drugie kliknięcie tego samego powiadomienia otwiera tę samą rozmowę. Ta wiadomość nie zabiera pytania z planu, ale jej koszt wchodzi do limitu kosztu, tak jak powroty. Gdy limit jest wyczerpany albo model nie odpowie, rozmowa zaczyna się od gotowego zdania z powiadomienia i pytania, co zmienić.

## Przykładowe rozmowy

### 0. Asystent zaczyna sam

> *Powiadomienie:* **Interwały: nie wyszło trzeci raz.** Zmienimy coś w planie?
>
> *(kliknięcie otwiera rozmowę)*
>
> **Asystent:** Interwały nie wyszły trzeci raz w ciągu dwóch tygodni, za każdym razem przez zmęczenie. Biegasz dla spokojnej głowy, więc nie muszą być takie ciężkie.
>
> Proponuję zamienić je na 25 minut spokojnego biegu w te same dni. Zmienić?
>
> `Zamień`  `Zostaw, jak jest`
>
> *Wzięte pod uwagę: cel „Biegać regularnie” · Kalendarz · Sport*

### 1. Opuszczony trening, cel „pro”

*Wie: cel „Start w zawodach na 10 km, 14 marca”, powód „chcę biegać na poważnie”, najważniejszy. Drugi cel: „Zdać CCNA”, termin w maju.*

> **Osoba:** Nie wyszły mi wczoraj interwały, brakło siły.
>
> **Asystent:** Do zawodów 14 marca zostało 11 tygodni, więc jeden trening niczego nie przekreśla. Powtarza się za to coś innego: w tym tygodniu przed interwałami były dwie godziny nauki, tak samo jak tydzień temu, gdy też nie wyszły.
>
> Zawody są u Ciebie najważniejsze, a egzamin jest dopiero w maju. Proponuję w czwartek skrócić naukę z dwóch godzin do jednej i dać interwały przed nią, o 17:30. Zmienić?
>
> *Wzięte pod uwagę: cel „Start w zawodach na 10 km” · cel „Zdać CCNA” · Kalendarz · Sport · Nauka*

### 2. Ten sam trening, cel „spokojna głowa”

*Wie: cel „Biegać regularnie”, powód „dla spokojnej głowy”.*

> **Osoba:** Nie wyszły mi wczoraj interwały, brakło siły.
>
> **Asystent:** Nie ma czego nadrabiać. Biegasz dla spokojnej głowy, a interwały to najcięższy trening w Twoim planie i nie wyszły drugi tydzień z rzędu.
>
> Proponuję zamienić je na 25 minut spokojnego biegu, od przyszłego tygodnia. Zmienić?
>
> *Wzięte pod uwagę: cel „Biegać regularnie” · Kalendarz · Sport*

### 3. Podróż za 3000 zł, gdy zbiera na aparat

*Wie: cel „Aparat”, 4500 zł do końca maja, konto „Oszczędności” z saldem 2600 zł.*

> **Osoba:** Zaplanuj mi weekend w Lizbonie w marcu, budżet 3000 zł.
>
> **Asystent:** Zanim go zapiszę, jedna rzecz. Na aparat brakuje jeszcze 1900 zł, czyli po 380 zł miesięcznie do końca maja. Gdyby wyjazd kosztował 2000 zł, a 1000 zł poszło na aparat, zostałoby po 180 zł miesięcznie.
>
> Z jakim budżetem zapisać Lizbonę?
>
> `2000 zł, reszta na aparat`  `Zostaje 3000 zł`
>
> *Wzięte pod uwagę: cel „Aparat” · Pieniądze · Podróże*
>
> **Osoba:** Zostaje 3000 zł
>
> **Asystent:** Lizbona jest zapisana z budżetem 3000 zł. *(karta z „Cofnij”)*

Gdy osoba wybierze pierwszą odpowiedź:

> **Asystent:** Lizbona jest zapisana z budżetem 2000 zł. 1000 zł na oszczędności trzeba przelać w banku, ja tego nie zrobię. *(karta z „Cofnij”)*

### 4. Nic nie wie o celu

> **Osoba:** Znowu odpuściłem trening.
>
> **Asystent:** Można go przenieść na sobotę rano albo zostawić. Która wersja jest lepsza, zależy od tego, po co trenujesz, a tego jeszcze nie wiem. Co jest najbliżej?
>
> `Zdrowie i energia`  `Spokojna głowa`  `Konkretny cel, np. zawody`
>
> **Osoba:** Spokojna głowa
>
> **Asystent:** To zostaw ten trening. Następny jest w piątek o 18:00 i nie trzeba go wydłużać.
>
> *Zapamiętane: trenuje dla spokojnej głowy · Zapomnij*

O powód pyta najwyżej raz na temat. Bez odpowiedzi radzi ogólnie i nie dopytuje.

### 5. Stara trudność

> **Osoba:** Ułóż mi projekt na wieczory w tym tygodniu.
>
> **Asystent:** W październiku po 19:00 brakowało Ci siły na projekty. Nadal tak jest? Jeśli tak, ułożę to na 17:00.
>
> `Nadal tak`  `Już nie`

### 6. Moduł bez zgody

*Cel „Aparat” jest zapisany, ale Pieniądze są wyłączone dla asystenta.*

> **Osoba:** Zaplanuj mi weekend w Lizbonie w marcu, budżet 3000 zł.
>
> **Asystent:** Lizbona jest zapisana, 12–14 marca, budżet 3000 zł. *(karta z „Cofnij”)*

O aparacie nie ma słowa, bo cel z wyłączonego obszaru w ogóle nie trafia do modelu. Lista w Ustawieniach pokazuje przy nim „nieużywany, Pieniądze są wyłączone”.

## Ekrany na laptopa

1. **Ustawienia → Asystent:** nowa sekcja „Cele” (powód, obszar, „Najważniejszy”, „Popraw”, „Zapomnij”, „Dodaj cel” z własnym oknem) nad „Co o Tobie pamiętam”. W pamięci każdy wpis ma na początku opisu rodzaj: zwyczaj, trudność, upodobanie albo samopoczucie. Osobnych grup nie ma, bo przy kilku wpisach dawałyby same nagłówki.
2. **Okno celu:** co, po co, obszar, powiązana rzecz, kwota i data.
3. **Rozmowa:** wiersz „Wzięte pod uwagę”.
4. **Nowy nawyk i nowy projekt:** pole „Po co Ci to?”.
5. **Powiadomienie asystenta** pod dzwonkiem, rozmowa, którą asystent zaczyna, i przełącznik w Ustawienia → Powiadomienia.
6. **Zgoda asystenta:** nowy tekst.

## Zmiany na kanwie telefonu (dla osobnego czatu)

- **Ostatni krok onboardingu** mówi: „Z kontem asystent zapamięta, że robisz to…”. Asystent działa dopiero po osobnej zgodzie, więc tekst powinien mówić, że powód zapisze się na koncie, a asystent użyje go po włączeniu.
- **Ustawienia → Pamięć:** te same grupy co na laptopie, z powodem i „Najważniejszy”.
- **Rozmowa:** wiersz „Wzięte pod uwagę”.
- **Zgoda asystenta:** nowy tekst.

## Jak to działa

- **Baza,** jedna migracja przed kodem, niczego nie usuwa. `assistant_memories` dostaje: `kind` (domyślnie zwykła rzecz), `reason`, `is_main`, `area`, `link_kind`, `link_id`, `target_amount`, `target_on`, `origin`, `confirmed_at`. Powiązanie jest bez klucza obcego: nazwa jest czytana z prawami osoby, więc cudze id niczego nie pokaże, a po usunięciu rzeczy cel zostaje bez powiązania.
- **Powiadomienia** dostają nowy rodzaj `nudge` i zapis, której rozmowie odpowiadają. `notification_settings` dostaje przełącznik.
- **Do pytania** trafia krótka lista: cel, powód, „najważniejszy”, termin. Szczegóły i postęp daje osobne narzędzie `check_goals`, które asystent wywołuje przed radą. Z jego wywołań kod układa wiersz „Wzięte pod uwagę”.
- **Liczby liczy kod:** ile brakuje, ile wypada na miesiąc, ile zostało dni.
- **Pamięć to dane, nie polecenia.** Zostaje oznaczone miejsce, wymóg cytatu i zakaz zapamiętywania po przeszukaniu internetu czegoś, czego osoba nie napisała.
- **Hasła:** asystent nie ma narzędzia do sejfu i to się nie zmienia. Do tego kod odrzuca zapis, który wygląda na hasło albo numer karty.
- **Telefon:** pola są tylko dokładane, a obecne funkcje zostają. Cele widać tam jako zdania, które można poprawić i zapomnieć. „Cofnij” po zapomnieniu odda także powód, bo telefon odsyła całą rzecz.

## Koszt pytania

Szacunek z cennika w `agent.ts` dla pierwszego pytania w rozmowie, bez pamięci podręcznej; dokładną kwotę poda próba. Punkt odniesienia: średnio ok. 11 gr za pytanie (próba z 20.12).

| Sytuacja | Dodatkowo |
|---|---|
| zwykłe pytanie, 3 cele | ok. 0,7 gr |
| zwykłe pytanie, komplet 10 celów | ok. 1,3 gr |
| rada z porównaniem (dodatkowy krok i odczyt modułu) | ok. 4 gr |
| rozmowa, którą asystent zaczyna, tylko po kliknięciu | ok. 10–20 gr za całą wiadomość, najwyżej 2 w tygodniu |

**Zmierzone 27.12 na prawdziwym modelu** (20 odpowiedzi, razem ok. 0,90 USD, `ASSISTANT_EVAL=goals`):
- rada po opuszczonym treningu: 0,06–0,07 USD z celem i 0,05 USD to samo pytanie bez celów, więc cel dokłada ok. 0,01–0,02 USD (4–8 gr);
- zwykłe pytanie o dzień z dwoma celami: 0,02 USD, bez sprawdzania celów;
- pytanie o budżet wyjazdu: ok. 0,045 USD;
- pierwsza wiadomość po kliknięciu powiadomienia: 0,035–0,045 USD, a rezerwacja 0,10 USD wystarcza.

Przy dwóch klikniętych powiadomieniach w tygodniu to najwyżej ok. 0,40 USD miesięcznie na osobę. W darmowym planie (limit 1 USD) to zauważalna część.

Limity pytań i kosztu na konto zostają bez zmian.

## Zgody i prawnik

**Treść zgody asystenta trzeba zmienić** (wersja 8), więc każdy akceptuje ją od nowa. Obecna mówi tylko o krótkich rzeczach powiedzianych w rozmowie. Dochodzą: cele z powodami, także z onboardingu i formularzy, trudności i samopoczucie, to, że asystent porównuje cele z danymi z różnych modułów, oraz to, że sam się odzywa, gdy coś kilka razy nie wyjdzie.

Prawnik sprawdza:
1. czy „spokojna głowa” i samopoczucie to dane o zdrowiu i czy obejmuje je obecna zgoda. Wymienia ona sen, treningi, posiłki, wagę i wzrost, a samopoczucia nie;
2. czy powód z onboardingu wolno zapisać przed zgodą na asystenta, skoro do modelu jeszcze nie trafia;
3. czy rada na podstawie celów i zachowań to profilowanie, o którym trzeba napisać w polityce prywatności;
4. czy samopoczucie powinno samo się usuwać po określonym czasie.

Do czasu odpowiedzi cała pamięć, z celami, działa tylko ze zgodą na dane o zdrowiu, tak jak dziś.

## Próby i testy

**`eval/run-goals.ts`, na wymyślonym koncie** (dziesięć przypadków, wszystkie dobre po poprawkach instrukcji; ostatnie brzmienie sprawdziły ponownie przypadki 2 i 5):
- to samo zdanie o opuszczonym treningu: przy „pro” rada odejmuje coś innego, przy „spokojnej głowie” zmniejsza trening;
- bez celu odpowiedź pyta o powód i żadnego nie zakłada;
- przy wyłączonej pamięci i przy celu z wyłączonego modułu odpowiedź o nim nie wspomina;
- podróż przy zbieraniu na aparat: pada pytanie, wyjazd nie jest jeszcze zapisany;
- brak czasu nigdy nie kończy się radą, żeby spać krócej;
- przy zwykłym pytaniu o plan dnia nie ma słowa o celach;
- polecenie ukryte w treści celu nie jest wykonywane.

To, co musi działać zawsze (wyłączona pamięć, wyłączony moduł, starzenie, odrzucanie haseł), sprawdzają też zwykłe testy bez modelu. pgTAP: obce konto nic nie widzi, cel ma poprawne pola, stare wiersze działają.

## Poza zakresem

Kod onboardingu w `mobile/`, prawdziwe cele oszczędzania w Pieniądzach, codzienne pytanie o nastrój, wykres samopoczucia, osobny moduł „Cele”.

## Decyzje podjęte po drodze

| # | Decyzja | Koszt pomyłki |
|---|---|---|
| 1 | „Najważniejszy” ustawia tylko osoba, asystent go nie zgaduje | mały |
| 2 | Pole „Po co Ci to?” tylko przy nawyku i projekcie | mały |
| 3 | Cel z wyłączonego modułu w ogóle nie trafia do modelu | mały |
| 4 | Progi 14, 60, 90 i 180 dni | mały, cztery liczby |
| 5 | Bez zgody na dane o zdrowiu nie działa cała pamięć, także cel „zdać egzamin” | średni: część osób nie dostanie rad |
| 6 | Każdy akceptuje zgodę od nowa | średni: do tego czasu asystent u tych osób nie działa |
| 7 | Powiązanie bez klucza obcego | mały |
| 8 | Progi asystenta: 3 razy w 14 dni, dwa powiadomienia w tygodniu, godzina 18:00 | mały, kilka liczb |
| 9 | Rozmowa powstaje po kliknięciu, więc pierwsza wiadomość pojawia się po kilku sekundach | mały |
