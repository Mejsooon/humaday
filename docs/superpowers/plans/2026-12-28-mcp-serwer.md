# MCP, pakiet 2: podłączanie i czytanie

**Cel:** Claude i ChatGPT czytają dane modułów, na które osoba się zgodziła. Do pakietu 5 wszystko jest za wyłącznikiem.

**Spec:** `docs/superpowers/specs/2026-12-27-mcp-design.md`.

Pakiet ma dwie części, bo ekran zgody wymaga makiety, którą najpierw ogląda Mejson.

## Część A: serwer (ten PR)

- [x] Wyłącznik: bez `MCP_ENABLED=1` i `MCP_SECRET` oba adresy odpowiadają 404. Tak samo pod innym adresem niż `NEXT_PUBLIC_SITE_URL`.
- [x] `src/features/mcp/connection.ts`: podpis przepustki, `client_id`, otwarta zgoda i zgoda na dane o zdrowiu. Odmowa to 401, żeby asystent zaproponował ponowne połączenie. Awaria bazy to 503, żeby nie zrywał połączenia bez powodu.
- [x] `src/features/mcp/server.ts`: `read` i `find_foods` na kodzie naszego asystenta. Nic nie zapisują. Każde wywołanie dolicza `use_mcp`.
- [x] `/api/mcp` i `/.well-known/oauth-protected-resource`, przepuszczone w `proxy.ts` jako dokładne adresy.
- [x] Klient bazy dla MCP jest tylko do odczytu (`read-only.ts`): sam odrzuca zapis, a ładowanie modułów pomija przy nim zakładanie i dopisywanie odnowień.
- [x] Przegląd bezpieczeństwa przez osobnego recenzenta i poprawki po nim.
- [x] Testy z prawdziwą biblioteką i prawdziwym podpisem, na udawanym Supabase.

## Część B: ekran zgody (następny PR)

- [x] Makieta na kanwie „Humaday Web Design” i jej kopia w `docs/design/mockups`: kto prosi, dokąd wróci, moduły do czytania i do zmian, nic nie zaznaczone, informacja o e-mailu. Opis modułów wymienia też to, czego nie ma w opisach asystenta: samopoczucie, pobudki i tagi snu, notatki i trudność treningów, notatki bloków i powód niezrobienia.
- [x] Zgoda Mejsona na makietę (28.12).
- [x] Ekran `/polacz`, lista dozwolonych adresów powrotu, zapis w `mcp_connections`.
- [x] „Authorization Path” `/polacz` w próbnym projekcie Supabase (28.12).
- [ ] „Authorization Path” `/polacz` na produkcji, przed startem.
- [x] Próba na osobnym projekcie Supabase (28.12): Claude odpowiada „co mam jutro”, a wyłączonego modułu nie widzi.

## Zasady

- Migracji nie ma. Na produkcji serwer logowania, `MCP_ENABLED` i sekret zostają nieustawione.
- Przepustka i sekret nie trafiają do logów ani do odpowiedzi.
