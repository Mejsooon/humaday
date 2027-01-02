# Noclegi na mapie i trasa bez przerw

Plansze: `CMTripTour`, `CMTripTourBed`, zmienione `CMTrip` i `CMTripStay` (strona kanwy „Noclegi na mapie”). Zaakceptowane przez Mejsona 2.01.

## Dziś

- Na mapie jest tylko jeden, główny nocleg wyjazdu. Noclegi z rezerwacji nie mają miejsca.
- Trasa dnia rusza z głównego noclegu albo znikąd i nie wraca do noclegu.

## Po zmianie

- Rezerwacja noclegu ma pole „Miejsce” (ta sama wyszukiwarka i mapa co przy punkcie planu). Przy głównym noclegu adres nadal zmienia się w „Edytuj wyjazd”.
- Każdy nocleg z miejscem ma czarną pinezkę. Widok dnia pokazuje nocleg poprzedni i dzisiejszy.
- Dzień zaczyna się w noclegu z poprzedniej nocy, a gdy nie ma go na mapie, w ostatnim miejscu, w którym trasa się skończyła (także sprzed pustych dni). Pierwszy dojazd mówi, skąd rusza: „start: …”.
- Dzień kończy się w noclegu na tę noc. Dojazd stoi nad „Zameldowaniem”, jeśli ono zamyka dzień, a w innym razie nad wierszem „Nocleg: …”. Gdy ostatni punkt jest w noclegu, wiersza nie ma.
- Własne miejsce rezerwacji wygrywa z noclegiem wyjazdu. Do 300 m od niego to ten sam dom znaleziony dwa razy. Nocleg wyjazdu zostaje na noce bez rezerwacji.
- Nocleg bez daty końca trwa do zameldowania w następnym.
- Godzina zameldowania nie przerywa trasy w środku dnia: to zwykle „od 15:00”, a nie godzina przyjazdu.
- AI podaje adres przy zapisie rezerwacji noclegu i dowiaduje się, gdy nie ma go na mapie, tak jak przy punktach.

## Baza (sama dodaje)

- `trip_bookings`: adres i współrzędne, `save_trip_booking` zapisuje je razem z resztą.
- Nowa tabela `trip_stay_legs`: trasa i sposób dojazdu do noclegu, osobno na każdy dzień (`spot` mówi, gdzie był wtedy nocleg, po zmianie miejsca wiersz się nie liczy), żeby nie pytać serwera tras przy każdym wejściu.
