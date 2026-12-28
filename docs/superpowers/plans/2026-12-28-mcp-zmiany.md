# MCP, pakiet 3: zmiany

**Cel:** podłączony asystent dodaje, przesuwa i usuwa rzeczy w modułach, w których osoba pozwoliła na zmiany. Każdą zmianę da się cofnąć przez 30 dni. Wszystko za wyłącznikiem `MCP_ENABLED`.

**Spec:** `docs/superpowers/specs/2026-12-27-mcp-design.md`. Migracji nie ma: tabele i limity doszły w pakiecie 1.

## Jak to działa

| Krok | Co się dzieje |
|---|---|
| `read` | pokazuje dane, a pod nimi rzeczy do zmiany ze stałymi numerami i pola akcji, tylko dla modułów z „Zmienia” |
| `change`, `act` | sprawdzają prośbę na kliencie, który nie umie zapisywać |
| do 5 zmian bez usuwania | zapis od razu |
| usunięcie albo więcej niż 5 zmian | nic się nie dzieje, powstaje opis i numer zmiany |
| `confirm` | wykonuje przygotowaną zmianę po tym numerze |

- **Ten sam kod co w Rozmowach:** `simpleTools` planuje, `runApply` zapisuje, sprawdza wynik i cofa po błędzie. MCP dokłada tylko dostęp, limit i potwierdzenie.
- **Stałe numery:** `B1a2b3c4d_20261229` to początek identyfikatora bloku i dzień wystąpienia. Gdy dwie rzeczy miałyby ten sam numer, żadna nie jest na liście.
- **Przygotowana zmiana** to otwarty wiersz `assistant_changes` z `connection_id`. Działa godzinę i tylko w tym samym połączeniu. Niewykonane kasuje nocne sprzątanie, które już jest.
- **Limit** liczy wykonane prośby (`use_mcp`). Prośba, która niczego nie zmieniła, wraca (`return_mcp_change`). Każde wywołanie liczy się też jako odczyt, więc pętla samych przygotowań trafia na bezpiecznik 5000 na dobę.
- **Klient bazy:** akcje aplikacji same proszą o klienta. W czasie zapisu z MCP dostają klienta tego połączenia (`runAsApp`), bo bez sekretu baza by je odrzuciła.

## Zadania

- [x] Stałe numery w `targets.ts`, bez zmiany numerów w Rozmowach.
- [x] `runAsApp` i klient do zapisu w `Connection`, razem z modułami do zmian.
- [x] `takeChange` i `returnChange` w `usage.ts`.
- [x] Narzędzia `change`, `act`, `confirm` w `src/features/mcp/changes.ts`, instrukcja zależna od pozwoleń.
- [x] Zmiany z MCP nie zjadają limitu 100 zmian asystenta. „Cofnij” działa dla nich także bez włączonego asystenta.
- [x] Testy: zapis i cofnięcie, usuwanie dopiero po `confirm`, cudzy i stary numer, moduł bez pozwolenia, limity, zwrot po nieudanej zmianie, sekret w każdym zapytaniu.
- [x] Próba na prawdziwej aplikacji z oficjalnym klientem MCP.
- [x] Przegląd bezpieczeństwa przez osobnego recenzenta.
- [ ] 42 polecenia z prawdziwym modelem. Kosztuje, więc dopiero po zgodzie Mejsona.

## Poza pakietem

Ekran z „Cofnij” i nazwą aplikacji przy zmianie, „Przywróć” dla zmian z MCP (pakiet 4). Hasła, konto, płatności, Strony, zdjęcia, gotowe układanie tygodnia, treningu i jadłospisu.
