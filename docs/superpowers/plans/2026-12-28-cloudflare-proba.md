# Próba hostingu na Cloudflare Containers

**Cel:** sprawdzić, czy aplikacja działa na Cloudflare tak samo jak na Vercelu, ile pamięci potrzebuje i ile kosztuje. Produkcja zostaje na Vercelu.

**Dlaczego:** porównujemy hostingi przed betą, z danymi szczególnych kategorii wprost opisanymi w [umowie powierzenia](https://www.cloudflare.com/cloudflare-customer-dpa/).

**Decyzja Mejsona (28.12):** robimy próbę. O przeniesieniu produkcji zdecyduje po wyniku.

## Jak to działa

Ruch wchodzi do małego Workera, a ten przekazuje go do jednego kontenera ze zwykłym `next start`. Kontener działa tylko w UE, bo Worker bierze go z [jurysdykcji `eu`](https://developers.cloudflare.com/containers/concepts/placement/). Miejsca przechowywania samego obrazu to nie obejmuje, ale obraz nie zawiera danych ludzi ani sekretów. Baza zostaje w Supabase: do próby służy projekt próbny, nigdy produkcyjny.

Lokalnie nie ma Dockera, więc obraz buduje i wysyła GitHub Actions, uruchamiane ręcznie. Repozytorium jest publiczne, dlatego klucze są tylko w sekretach GitHuba i Cloudflare.

## Co polega dziś na Vercelu

| Miejsce | Co trzeba zrobić |
|---|---|
| `src/lib/auth/attempt-limit.ts`, nagłówek `x-real-ip` | Worker ustawia go z `CF-Connecting-IP` i nadpisuje to, co przysłał gość. Bez tego limit prób da się obejść albo znika |
| `x-forwarded-host` i `x-forwarded-proto` (`auth/account.ts`, Server Actions) | Worker nadpisuje je prawdziwym adresem |
| `NEXT_PUBLIC_*` | trafiają do kodu podczas budowania, więc obraz próbny i produkcyjny to dwa różne obrazy |
| `maxDuration` (`/api/mcp` 170 s, telefon 60 s) | poza Vercelem nie działa; sprawdzić, czy długie odpowiedzi nie są ucinane |
| Zadania w tle: `pg_cron` woła adres z Vault (`rhytm_app_url`) | działają bez zmian; przy przeniesieniu zmienia się tylko adres |
| `sharp` (zdjęcia i ikony) | w obrazie dla Linuksa; sprawdzić dodanie zdjęcia |
| Vercel sam odsyła z `http` na `https` i dodaje `Strict-Transport-Security` | naprawione: robią to Worker i `next.config.ts` |
| `/auth/confirm` i `/auth/callback` budowały pełny adres z adresu serwera | naprawione: odsyłają do samej ścieżki. Bez tego reset hasła i zmiana e-maila kończyły się na `http://0.0.0.0:3000` |

## Koszt

- **Próba:** 5 USD za płatny plan Workers na miesiąc. Zawiera 25 godzin pracy kontenera z 1 GB pamięci, więc kilka godzin prób się w nim mieści.
- **Potem, 1 GB bez przerwy:** 5 + ok. 6,3 (pamięć) + ok. 0,7 (dysk) = **ok. 12 USD miesięcznie**, plus procesor ponad 375 minut i podatek. Z usypianiem mniej.
- Źródło: [cennik](https://developers.cloudflare.com/containers/platform/pricing/) z 28.12.2026.

## Kroki

### 1. Kod, bez konta Cloudflare (Claude)

- [x] Gałąź `feat/cloudflare-trial`: `Dockerfile`, Worker w `cloudflare/`, pomiar w `.github/workflows/container.yml`. Wdrażanie dojdzie w kroku 2, bo potrzebuje adresu z konta.
- [x] Test Workera: podrobione `x-real-ip` i `x-forwarded-host` od gościa są nadpisane.
- [x] GitHub buduje obraz i puszcza na nim wszystkie testy e2e z limitem 1 GB.

| Pomiar (28.12, trzy równoległe części testów) | Wynik |
|---|---|
| Pamięć po starcie | 73 MB |
| Najwięcej podczas testów e2e | 301 MB |
| Start na 1/4 procesora | 2,7–4,3 s |
| Pierwsza strona po starcie | 1,1–2,1 s, następne 0,1–0,6 s |
| Rozmiar obrazu | 361 MB |

**1 GB wystarcza z zapasem.** To pomiar na maszynie GitHuba i po kilku minutach pracy: czas na Cloudflare i pamięć po dłuższym działaniu pokaże krok 3.

Pułapki: biblioteka `@cloudflare/containers` i domyślny tryb kontenerów są wycofywane, dlatego Worker używa `ctx.container` i trybu `durable_object` (publiczna beta). `wrangler dev` nie zna jurysdykcji, więc tylko tam działa zmienna `LOCAL`.

### 2. Konto (Mejson)

- [x] Płatny plan Workers, 5 USD.
- [x] Token API `humaday-trial` tylko do tego wdrożenia, w sekretach GitHuba. Ważny do 28.01.2027, bez dostępu do domen i DNS.
- [x] Sekrety projektu próbnego w GitHubie: `TRIAL_SUPABASE_SECRET_KEY` i `TRIAL_MCP_SECRET` (ten sam, co `humaday_mcp_secret` w Vault projektu próbnego).
- [x] W Supabase projektu próbnego: Site URL na `https://humaday-trial.humaday.workers.dev`.

Wdrożenie: `gh workflow run container.yml --ref <gałąź> -f deploy=true`. Pierwsze, jeszcze bez tych sekretów, przeszło 29.12.

### 3. Próba na adresie testowym

- [x] Logowanie, dodanie bloku i treningu (Mejson, 29.12). W logach bazy próbnej bez błędów.
- [ ] Zdjęcie profilowe, mapa, import CSV, eksport.
- [ ] Połączenie z Claude: odczyt, zmiana, „Rozłącz”.
- [ ] Rejestracja i reset hasła: próbna baza może nie wysłać e-maila na zwykły adres.
- [ ] Limit prób z dwóch różnych adresów IP.
- [ ] Pamięć po dłuższym działaniu na Cloudflare.

| Pomiar na Cloudflare (29.12) | Wynik |
|---|---|
| Strona logowania z Polski | 0,16 s, tak jak na Vercelu |
| Podmiana wersji | nowa przejmuje ruch ok. 5 minut po wdrożeniu |
| Przerwa przy podmianie | jedno wejście z 301 czekało 8,4 s, żadne nie skończyło się błędem |
| Uśpienie | po 11,5 minuty bez ruchu kontener jeszcze działał |

- **Podmiana:** przez te 5 minut stary kod działa z nową bazą, więc migracje muszą pasować do obu wersji.
- **Uśpienie:** 10 minut liczy się dopiero, gdy Durable Object opuści pamięć, a `monitor()` [może go trzymać do 15 minut](https://developers.cloudflare.com/containers/examples/status-hooks/). Kontener zasypia więc po ok. 25 minutach. Czasu startu na Cloudflare po uśpieniu nie zmierzono; podmiana wersji sugeruje kilka sekund.

## Kiedy uznajemy próbę za udaną

1. Wszystko z kroku 3 działa bez zmian w ekranach.
2. Zwykłe wejście nie jest wyraźnie wolniejsze niż na Vercelu.
3. Starcza 1 GB pamięci albo Mejson akceptuje wyższy koszt.

Jeśli się nie uda, ten sam obraz można sprawdzić w Google Cloud Run albo na zwykłym serwerze. Ich umowy trzeba sprawdzić osobno.

## Czego próba nie rozstrzyga

- **Ruch w UE.** Kontener jest w UE, ale Worker przed nim może działać gdzie indziej. Gwarancja dla całego ruchu jest [tylko w planie Enterprise](https://developers.cloudflare.com/data-localization/regional-services/). Trzeba to uwzględnić w dokumentach.
- **Przeniesienie produkcji.** Osobny plan: domena, sekrety, zmiana `rhytm_app_url`, powrót na Vercel w razie kłopotów.
- **Telefon.** Ma jeszcze wbudowanego asystenta, który korzysta z Vercel AI Gateway.
