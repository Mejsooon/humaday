# MCP, pakiet 1: zabezpieczenia

**Cel:** przepustka podłączonej aplikacji działa tylko przez nasz serwer, tylko przy otwartej zgodzie i tylko w granicach limitu.

**Spec:** `docs/superpowers/specs/2026-12-27-mcp-design.md`.

## Zasady

- Domyślnie odmowa: brak sekretu, zgody albo sesji zamyka dostęp, także do czytania.
- Migracja działa ze starym kodem i niczego nie usuwa. Idzie na produkcję przed kodem i przed włączeniem serwera logowania.
- Sekretu nie ma w repozytorium.
- Limity: Free 25 zmian w miesiącu, każdy plan 500 zmian na dobę. Czytanie nie liczy się do limitu planu, ale ma techniczny bezpiecznik 5000 na dobę.

## Zadania

- [x] Migracja `20270125100000_mcp_guards.sql`: `mcp_connections`, `mcp_usage`, `connection_id`, `check_request`, pliki, `use_mcp`, `return_mcp_change`.
- [x] pgTAP `supabase/tests/mcp_guards.test.sql`.
- [x] Adresy telefonu odrzucają przepustkę aplikacji (`isAppToken`).
- [x] Eksport danych ma nowe tabele.
- [x] Blokada sprawdzona na prawdziwym Supabase (projekt próby).
- [x] Przegląd bezpieczeństwa przez osobnego recenzenta: przepustka w ciasteczku (`cookieFetch`) i data rozłączenia nadawana przez bazę.
- [ ] Zielone CI, migracja na produkcji (Mejson), scalenie.

## Kolejność na produkcji

1. Zielone CI.
2. Mejson uruchamia migrację.
3. Scalenie kodu. Przy odwrotnej kolejności plik eksportu byłby niepełny, bo nowych tabel jeszcze by nie było.
4. Sekret w Vault i w Vercelu oraz serwer logowania dopiero przed startem MCP. Do tego czasu każda przepustka aplikacji jest odrzucana.
