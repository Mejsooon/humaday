# Przeniesienie produkcji z Vercela na Cloudflare

**Stan:** przełączone 29.12 ok. 13:30. `humaday.app` działa z Cloudflare, Vercel czeka jako powrót (najwcześniej do 12.01.2027).

**Cel:** `humaday.app` działa z kontenera na Cloudflare, z tą samą bazą, bez utraty danych i z powrotem na Vercel w kilka minut.

**Dlaczego:** hosting na betę, z powodów opisanych w planie próby: [2026-12-28-cloudflare-proba.md](2026-12-28-cloudflare-proba.md).

## Co się nie zmienia

- Baza, konta, pliki i logowanie Google zostają w Supabase. Danych nie kopiujemy.
- Adres `humaday.app`, więc działają: program na komputer 0.7.0, Claude, linki w e-mailach, Turnstile i powiadomienia.
- `rhytm_app_url` w Vault: wskazuje już `https://humaday.app` (sprawdzone 29.12).

## Warunki przed przełączeniem

Dla szybkości Claude, zdjęcie, mapę, import, eksport i e-maile sprawdzamy od razu w próbie generalnej (etap 3), na prawdziwej bazie. **Dokumenty i pamięć to warunek bety, nie przełączenia:** do bety w aplikacji jest tylko Mejson.

- [ ] **Claude na próbie:** połączenie, odczyt, zmiana i „Rozłącz”.
- [ ] **Reszta ekranów na próbie:** zdjęcie, mapa, import CSV, eksport.
- [ ] **E-maile:** rejestracja i reset hasła na próbie, na adresie, na który próbna baza umie wysłać.
- [ ] **Pamięć i restart:** wykres w panelu Cloudflare po co najmniej dobie działania.
- [ ] **Dokumenty:** polityka i lista podmiotów opisują nowy hosting i są potwierdzone.

## Etapy

### 1. Kod (Claude)

- [x] Osobny Worker `humaday` obok `humaday-trial`, wdrażany przez `.github/workflows/deploy.yml` z `main` po zielonym CI.
- [x] Sekrety w środowisku `cloudflare` na GitHubie, dostępnym tylko dla `main`.
- [x] Kontener nie zasypia: Worker zagląda do niego co 5 minut. To także podnosi go po awarii i przyspiesza wejście nowej wersji.
- [x] `RECOVERY_COOKIE_SECRET` jest wyliczany z klucza Supabase, więc jest stały i nie trzeba go wpisywać. Wymiana klucza kończy tylko trwające resety hasła.
- [x] Klucz publiczny powiadomień jest wyliczany z prywatnego. Musi być taki sam jak na Vercelu, inaczej urządzenia przestaną dostawać powiadomienia.
- [x] Alarm: `.github/workflows/uptime.yml` co kwadrans sprawdza stronę i bazę, a GitHub wysyła e-mail o nieudanym przebiegu.
- [x] Wydatki w Cloudflare: alert e-mail przy 10 USD dla całego konta oraz twarde limity po 10 USD na Workers i Durable Objects. **Po dojściu do limitu aplikacja przestaje działać** do jego podniesienia albo nowego okresu. Kontenera limit nie obejmuje, ale działa tylko jeden, więc jego koszt jest z góry ograniczony.

### 2. Sekrety (Mejson)

Vercel nie pokaże zapisanych sekretów. **Nic nie trafia do czatu.** Polecenie: `gh secret set NAZWA --env cloudflare --repo Mejsooon/humaday`.

| Sekret | Skąd |
|---|---|
| `SUPABASE_SECRET_KEY` | Supabase, najlepiej nowy klucz tylko dla Cloudflare |
| `CRON_SECRET` | Vault, `rhytm_cron_secret` |
| `MCP_SECRET` | Vault, `humaday_mcp_secret` |
| `VAPID_PRIVATE_KEY` | własna kopia Mejsona |

`MCP_ENABLED` (identyfikator konta Mejsona) wpisuje Claude. Klucze asystenta nie są potrzebne: używa ich tylko stary telefon, który zostaje na Vercelu.

### 3. Próba generalna (Claude i Mejson)

- [ ] Kontener produkcyjny na adresie `proba.humaday.app`, z prawdziwą bazą. Ruch trafia do niego tak samo, jak trafi po przełączeniu.
- [ ] Mejson loguje się, sprawdza „Dziś” i dodaje jeden wpis. Linki w e-mailach prowadzą wtedy jeszcze na `humaday.app`.
- [ ] Ćwiczymy powrót na tym samym adresie i mierzymy, ile trwa.

### 4. Przełączenie (ok. pół godziny, wieczorem)

Domena jest już w Cloudflare, ale jej rekordy kierują wprost na Vercel.

1. Wstrzymać scalanie i migracje. Na Vercelu i Cloudflare działa ten sam commit.
2. Zapisać obecne rekordy DNS `humaday.app` i `www`.
3. Dodać do Workera trasę `humaday.app/*`. Bez pośrednika Cloudflare jeszcze nic nie robi.
4. Włączyć w rekordzie `humaday.app` pośrednika (pomarańczowa chmurka). **Od tej chwili ruch idzie do kontenera.** Rekord dalej wskazuje na Vercel.
5. `www.humaday.app` zostaje na Vercelu, który odsyła na `humaday.app`. Reguła w Cloudflare dopiero przed wyłączeniem Vercela (etap 6).
6. Sprawdzić: logowanie hasłem i Google, „Dziś”, zapis, zdjęcie, reset hasła, powiadomienie, Claude, program na komputer.

### 5. Powrót na Vercel

**Usunąć trasę `humaday.app/*` i wyłączyć pośrednika.** Rekord przez cały czas wskazuje na Vercel, a baza jest ta sama, więc nic się nie gubi.

Wracamy od razu, gdy nie działa logowanie, zapis albo co najmniej dwa wejścia z rzędu kończą się błędem. Vercel przez dwa tygodnie dostaje te same wdrożenia.

### 6. Po dwóch spokojnych tygodniach

- [ ] Trasa zamieniona na Custom Domain, [zalecane, gdy aplikacja działa w całości w Workerze](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
- [x] `www` przekierowuje reguła w Cloudflare. Rekord i trasa `proba.humaday.app` usunięte (29.12).
- [x] Vercel wyłączony (29.12, po wstrzymaniu telefonu), **ale dopiero gdy telefon przejdzie na `humaday.app`.** Aplikacja w `mobile/` i programy starsze niż 0.7.0 mają na stałe wpisany `rhytm-v2.vercel.app`.
- [x] Stary klucz Supabase z Vercela unieważniony (29.12).

**Przed pierwszą osobą w becie** stary adres ma już nie obsługiwać aplikacji, także przed upływem dwóch tygodni.

## Ryzyka

| Ryzyko | Co robimy |
|---|---|
| Nowa wersja wchodzi po ok. 5 minutach, a jedno wejście czeka ok. 8 s | migracje muszą pasować do starego i nowego kodu; to samo dotyczy zmian w akcjach serwera |
| Jeden kontener dla wszystkich: awaria dotyczy każdego | wstaje sam przy następnym wejściu; drugi kontener dopiero przy większej liczbie osób niż ok. 20 |
| Tryb `durable_object` jest w publicznej becie | ten sam obraz działa na zwykłym serwerze, a powrót na Vercel trwa kilka minut |
| Każde scalenie wdraża aplikację, także sama zmiana dokumentów | przed betą nie przeszkadza; potem pominąć wdrożenia bez zmian w kodzie |
| Pośrednik przed domeną może zakłócić certyfikat Vercela, gdy trwa to długo | powrót ćwiczymy w etapie 3, a po dwóch tygodniach i tak usuwamy Vercel |

## Koszt

Ok. 12 USD miesięcznie plus podatek i procesor. Przez czas pracy równoległej dochodzi Vercel. Supabase bez zmian.

## Decyzje

- **Przenosimy (Mejson, 29.12).** Klucz powiadomień jest zachowany.
- **Telefon przechodzi na `humaday.app` przed betą,** w osobnym czacie telefonu (propozycja).
