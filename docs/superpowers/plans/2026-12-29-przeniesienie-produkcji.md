# Przeniesienie produkcji z Vercela na Cloudflare

**Stan:** plan. O przeniesieniu decyduje Mejson osobno. Do tego czasu produkcja działa na Vercelu.

**Cel:** `humaday.app` działa z kontenera na Cloudflare, z tą samą bazą, bez utraty danych i z powrotem na Vercel w kilka minut.

**Dlaczego:** hosting na betę, z powodów opisanych w planie próby: [2026-12-28-cloudflare-proba.md](2026-12-28-cloudflare-proba.md).

## Co się nie zmienia

- Baza, konta, pliki i logowanie Google zostają w Supabase. Danych nie kopiujemy.
- Adres `humaday.app`, więc działają: program na komputer 0.7.0, Claude, linki w e-mailach, Turnstile i powiadomienia.
- `rhytm_app_url` w Vault: wskazuje już `https://humaday.app` (sprawdzone 29.12).

## Warunki przed przełączeniem

Bez nich nie przełączamy.

- [ ] **Claude na próbie:** połączenie, odczyt, zmiana i „Rozłącz”.
- [ ] **Reszta ekranów na próbie:** zdjęcie, mapa, import CSV, eksport.
- [ ] **E-maile:** rejestracja i reset hasła na próbie, na adresie, na który próbna baza umie wysłać.
- [ ] **Pamięć i restart:** wykres w panelu Cloudflare po co najmniej dobie działania.
- [ ] **Dokumenty:** polityka i lista podmiotów opisują nowy hosting i są potwierdzone.

## Etapy

### 1. Kod (Claude, osobny PR)

- [ ] Osobny Worker `humaday` obok `humaday-trial`. Próba zostaje do sprawdzania zmian.
- [ ] Produkcyjny kontener nie zasypia. Zadanie `rhytm-powiadomienia` działa co minutę, ale woła aplikację tylko wtedy, gdy ma co wysłać, więc nie można na nim polegać. Baza czeka na odpowiedź najwyżej 10 s, a start kontenera może zająć ok. 8 s.
- [ ] Wdrożenie z `main` dopiero po zielonym CI. Sekrety w środowisku `production` na GitHubie, dostępnym tylko dla `main`.
- [ ] Stały `RECOVERY_COOKIE_SECRET`, nie losowany przy wdrożeniu.
- [ ] Powiadomienie, gdy aplikacja przestaje odpowiadać. Dziś daje to Vercel.
- [ ] Limit wydatków w Cloudflare.

### 2. Sekrety (Mejson)

Vercel nie pokaże zapisanych sekretów, więc trzeba je wziąć skądinąd. **Nic nie trafia do czatu.**

| Sekret | Skąd |
|---|---|
| `SUPABASE_SECRET_KEY` | Supabase, najlepiej nowy klucz tylko dla Cloudflare |
| `CRON_SECRET` | Vault, `rhytm_cron_secret` |
| `MCP_SECRET` | Vault, `humaday_mcp_secret` |
| `MCP_ENABLED` | Vercel (widoczny): identyfikator konta Mejsona |
| `RECOVERY_COOKIE_SECRET` | nowy, losowy; kończy resety hasła będące w toku |
| `VAPID_PRIVATE_KEY` | **tylko z własnej kopii.** Bez niej potrzebna jest nowa para kluczy i każde urządzenie musi włączyć powiadomienia od nowa |
| `VAPID_SUBJECT`, klucze publiczne | Vercel (widoczne), Supabase i Turnstile |

Klucze asystenta (`ANTHROPIC_API_KEY`, `AI_GATEWAY_API_KEY`) nie są potrzebne: używa ich już tylko stary telefon, który zostaje na Vercelu.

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
5. `www.humaday.app` odsyła na `humaday.app` regułą w Cloudflare.
6. Sprawdzić: logowanie hasłem i Google, „Dziś”, zapis, zdjęcie, reset hasła, powiadomienie, Claude, program na komputer.

### 5. Powrót na Vercel

**Usunąć trasę `humaday.app/*` i wyłączyć pośrednika.** Rekord przez cały czas wskazuje na Vercel, a baza jest ta sama, więc nic się nie gubi.

Wracamy od razu, gdy nie działa logowanie, zapis albo co najmniej dwa wejścia z rzędu kończą się błędem. Vercel przez dwa tygodnie dostaje te same wdrożenia.

### 6. Po dwóch spokojnych tygodniach

- [ ] Trasa zamieniona na Custom Domain, [zalecane, gdy aplikacja działa w całości w Workerze](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/).
- [ ] Vercel wyłączony, **ale dopiero gdy telefon przejdzie na `humaday.app`.** Aplikacja w `mobile/` i programy starsze niż 0.7.0 mają na stałe wpisany `rhytm-v2.vercel.app`.
- [ ] Stary klucz Supabase z Vercela unieważniony.

**Przed pierwszą osobą w becie** stary adres ma już nie obsługiwać aplikacji, także przed upływem dwóch tygodni.

## Ryzyka

| Ryzyko | Co robimy |
|---|---|
| Nowa wersja wchodzi po ok. 5 minutach, a jedno wejście czeka ok. 8 s | migracje muszą pasować do starego i nowego kodu; to samo dotyczy zmian w akcjach serwera |
| Jeden kontener dla wszystkich: awaria dotyczy każdego | wstaje sam przy następnym wejściu; drugi kontener dopiero przy większej liczbie osób niż ok. 20 |
| Tryb `durable_object` jest w publicznej becie | ten sam obraz działa na zwykłym serwerze, a powrót na Vercel trwa kilka minut |
| Pośrednik przed domeną może zakłócić certyfikat Vercela, gdy trwa to długo | powrót ćwiczymy w etapie 3, a po dwóch tygodniach i tak usuwamy Vercel |

## Koszt

Ok. 12 USD miesięcznie plus podatek i procesor. Przez czas pracy równoległej dochodzi Vercel. Supabase bez zmian.

## Do decyzji Mejsona

1. **Czy przenosimy?** Rekomendacja: tak, po spełnieniu warunków. Pomyłka kosztuje powrót na Vercel, czyli kilka minut.
2. **Czy jest kopia klucza prywatnego VAPID?** Bez niej trzeba od nowa włączyć powiadomienia. Dziś to tylko urządzenia Mejsona, po starcie bety byłby to kłopot wszystkich.
3. **Kiedy telefon przechodzi na `humaday.app`?** Rekomendacja: przed betą, w osobnym czacie telefonu.
