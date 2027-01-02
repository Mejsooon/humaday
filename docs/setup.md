# Instrukcja uruchomienia Humaday (krok po kroku)

Ta instrukcja jest dla Ciebie, Mejson. Każdy krok mówi, gdzie kliknąć, co skopiować i gdzie to wkleić.
Produkcja działa pod `https://humaday.app` na Cloudflare, od 29.12.2026. Ten adres jest w Site URL, w `NEXT_PUBLIC_SITE_URL` i w `rhytm_app_url` w bazie. Baza Supabase stoi we Frankfurcie (`eu-central-1`).

Kolejność: 1 (lokalnie) możesz zrobić od razu. Kroki 2–6 to konta w zewnętrznych usługach, a 7–8 to przekazanie dostępu i sprawdzenie.

---

## 1. Lokalnie, bez żadnych kluczy

Do tego kroku nie potrzebujesz kont w internecie. Potrzebujesz Dockera (Supabase lokalnie działa w kontenerach).

1. Otwórz terminal w folderze projektu `rhytm_v2`.
2. Zainstaluj zależności: `pnpm i`
3. Uruchom lokalny Supabase: `supabase start` (pierwszy raz trwa kilka minut, bo pobiera obrazy).
4. Wypisz lokalne adresy i klucze: `supabase status`
5. Skopiuj plik z przykładem: `cp .env.example .env.local` (Windows PowerShell: `Copy-Item .env.example .env.local`).
6. Otwórz `.env.local` i uzupełnij:
   - `NEXT_PUBLIC_SUPABASE_URL` = wartość `API URL` z `supabase status` (zwykle `http://127.0.0.1:54321`),
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` = `Publishable key` (starsze CLI: `anon key`),
   - `SUPABASE_SECRET_KEY` = `Secret key` (starsze CLI: `service_role key`): potrzebny tylko testom e2e (zakładają konta testowe), sama aplikacja go nie używa,
   - klucze Turnstile zostaw testowe, które już są w pliku (`1x00000000000000000000AA`; tajny testowy jest w `supabase/config.toml`): zawsze przechodzą,
   - `NEXT_PUBLIC_SITE_URL` zostaw `http://localhost:3000`.
   - `RECOVERY_COOKIE_SECRET` = losowy sekret, wygeneruj: `openssl rand -base64 32` (bez niego reset hasła nie działa).
7. Uruchom aplikację: `pnpm dev` i wejdź na http://localhost:3000.
8. Maile (potwierdzenie konta, reset hasła) nie wychodzą do internetu. Otwórz skrzynkę testową Mailpit: http://127.0.0.1:54324 i kliknij link w mailu.
9. Testy e2e z logowaniem: `E2E_SUPABASE=1 pnpm test:e2e` (Windows PowerShell: `$env:E2E_SUPABASE=1; pnpm test:e2e`). Wymagają działającego lokalnego Supabase z punktu 3 i Mailpit. Bez `E2E_SUPABASE=1` uruchamia się tylko część bez sesji (pozostałe testy są pomijane).
10. Zatrzymanie lokalnego Supabase: `supabase stop`.

Logowanie przez Google nie działa lokalnie, dopóki nie zrobisz kroku 3 (to normalne).

---

## 2. Supabase (baza i konta użytkowników)

1. Wejdź na https://supabase.com/dashboard i zaloguj się.
2. Kliknij **New project**. Wybierz organizację, wpisz nazwę `Humaday`, wymyśl **Database password** (zapisz go w menedżerze haseł, nie w czacie).
3. W polu **Region** wybierz **Frankfurt (eu-central-1)**. Kliknij **Create new project** i poczekaj, aż projekt się utworzy.
4. Skopiuj dwie wartości (zapisz je w notatniku, wkleisz je w kroku 6):
   - **Project URL**: Project Settings (ikona zębatki, lewy dolny róg) → **Data API** (albo **API**) → pole _Project URL_,
   - **Publishable key**: Project Settings → **API Keys** → zakładka _Publishable and secret API keys_ → klucz `sb_publishable_...`.

   Na tej samej stronie jest też **Secret key** (`sb_secret_...`). Aplikacja go nie potrzebuje, więc nie kopiuj go nigdzie poza sekretami GitHuba (krok 6); jest tajny, patrz krok 7.

5. Adresy aplikacji: lewe menu **Authentication** → **URL Configuration**:
   - **Site URL**: `https://humaday.app`
   - **Redirect URLs** → **Add URL**, po jednym adresie (każdy dodaj osobno):
     - `https://humaday.app/auth/callback`
     - `https://humaday.app/auth/confirm`
     - `https://humaday.app/auth/desktop` (logowanie Google w aplikacji na komputer)
     - `http://localhost:3000/**`
   - Kliknij **Save changes**.
   - Wpis `http://localhost:3000/**` przydaje się tylko wtedy, gdy lokalna aplikacja łączy się z produkcyjnym Supabase. Jeśli pracujesz wyłącznie na lokalnym Supabase (krok 1), możesz go usunąć: linki z produkcyjnych maili nie będą wtedy mogły prowadzić na localhost.
6. Potwierdzanie e-maili: **Authentication** → **Sign In / Providers** (albo **Providers**) → **Email** → upewnij się, że **Enable Email provider**, **Confirm email**, **Secure email change** i **Require current password when updating** są włączone → **Save**.
7. Szablony maili: **Authentication** → **Emails** → zakładka **Templates**:
   - W każdym szablonie wpisz temat w polu _Subject_, a w polu _Message body_ skasuj całą treść i wklej zawartość pliku z `supabase/templates/`. Kliknij **Save**.

     | Szablon w Supabase | Subject | Plik |
     | --- | --- | --- |
     | Confirm sign up | `Potwierdź swój adres e-mail w Humaday` | `confirmation.html` |
     | Reset password | `Ustaw nowe hasło w Humaday` | `recovery.html` |
     | Change email address | `Potwierdź zmianę adresu e-mail w Humaday` | `email_change.html` |
     | Password changed (włącz) | `Hasło do Humaday zostało zmienione` | `password_changed_notification.html` |
     | Email address changed (włącz) | `Adres konta w Humaday został zmieniony` | `email_changed_notification.html` |

   - Nagłówek maili to obrazek `public/landscape/mail.png` z adresu aplikacji, więc szablony wklej dopiero po wdrożeniu kodu.
   - Linki w szablonach używają `{{ .SiteURL }}`, czyli adresu z punktu 5. Dlatego Site URL musi być ustawiony wcześniej.
8. Limity wysyłki maili: `email_sent = 100` w `supabase/config.toml` działa **tylko lokalnie** (testy e2e wysyłają dużo maili). Limity produkcji ustawiasz w Supabase → **Authentication** → **Rate Limits** (np. _Rate limit for sending emails_); plik `config.toml` ich nie zmienia.

---

## 3. Logowanie przez Google

1. Wejdź na https://console.cloud.google.com i zaloguj się kontem Google.
2. U góry kliknij listę projektów → **New project** → nazwa `Humaday` → **Create**. Upewnij się, że ten projekt jest wybrany.
3. Lewe menu (trzy kreski) → **APIs & Services** → **OAuth consent screen** (czasem **Google Auth Platform**) → **Get started**:
   - _App name_: `Humaday`, _User support email_: Twój e-mail,
   - _Audience_: **External**,
   - _Contact information_: Twój e-mail → zgódź się na zasady → **Create**.
4. **APIs & Services** → **Credentials** → **Create credentials** → **OAuth client ID**:
   - _Application type_: **Web application**, nazwa `Humaday web`,
   - **Authorized redirect URIs** → **Add URI**: wklej adres callback z Supabase. Znajdziesz go tak: Supabase → **Authentication** → **Sign In / Providers** → **Google** → pole **Callback URL (for OAuth)**, przycisk kopiowania. Wygląda jak `https://<id-projektu>.supabase.co/auth/v1/callback`,
   - **Create**.
5. Pojawi się okno z **Client ID** i **Client secret**. Skopiuj oba.
6. Wróć do Supabase → **Authentication** → **Sign In / Providers** → **Google**: włącz **Enable Sign in with Google**, wklej **Client ID** i **Client Secret** → **Save**.
7. Dopóki aplikacja Google jest w trybie _Testing_, logować się mogą tylko konta dodane w **OAuth consent screen** → **Audience** → **Test users**. Dodaj tam swój adres Gmail. Publikacja aplikacji (przycisk _Publish app_) to osobna sprawa na później.

---

## 4. Cloudflare Turnstile (ochrona przed botami)

1. Wejdź na https://dash.cloudflare.com (załóż darmowe konto, jeśli nie masz).
2. Lewe menu → **Turnstile** → **Add widget** (albo **Add site**).
3. Wypełnij:
   - _Widget name_: `Humaday`,
   - **Hostname**: dodaj `humaday.app` oraz `localhost` (każdy osobno). `localhost` jest potrzebny tylko, gdy lokalna aplikacja używa produkcyjnych kluczy Turnstile; jeśli lokalnie pracujesz wyłącznie z kluczami testowymi z `.env.example`, możesz go usunąć,
   - **Widget Mode**: **Managed**.
4. Kliknij **Create**.
5. Skopiuj **Site Key** (publiczny) i **Secret Key** (tajny, patrz krok 7). Site Key wkleisz w kroku 6.
6. W Supabase: **Authentication → Attack Protection → Enable CAPTCHA protection**, dostawca **Turnstile**, wklej Secret Key i zapisz. Bez tego aplikacja nie ma żadnej ochrony przed botami. Włączaj dopiero po wdrożeniu kodu, który przekazuje token (inaczej logowanie przestanie działać).

---

## 5. Resend (wysyłanie maili z produkcji)

Wbudowana poczta Supabase ma bardzo niski limit wysyłki, dlatego podłączamy Resend.

1. Wejdź na https://resend.com i załóż konto.
2. Lewe menu **API Keys** → **Create API Key** → nazwa `Humaday`, uprawnienie **Sending access** → **Add**. Skopiuj klucz `re_...` od razu (pokaże się tylko raz).
3. Domena `humaday.com` jest zweryfikowana w Resend → **Domains**, więc maile dochodzą do wszystkich. Przy nowej domenie: **Add Domain** i rekordy DNS u rejestratora (`humaday.com` ma je w Cloudflare).
4. W Supabase: **Authentication** → **Emails** → zakładka **SMTP Settings** → włącz **Enable custom SMTP** i wpisz:
   - _Sender email_: `konto@humaday.com`
   - _Sender name_: `Humaday`
   - _Host_: `smtp.resend.com`
   - _Port number_: `465`
   - _Username_: `resend`
   - _Password_: klucz API z Resend (`re_...`)
5. Kliknij **Save**.

---

## 6. Cloudflare (publikacja aplikacji)

1. Konto na https://dash.cloudflare.com z planem **Workers Paid** (kontenery nie działają na darmowym) i domeną `humaday.app`.
2. Na GitHubie, w ustawieniach repozytorium, w **Secrets and variables** → **Actions**: `CLOUDFLARE_API_TOKEN` i `CLOUDFLARE_ACCOUNT_ID`.
3. Tam samo w **Environments** → `cloudflare` (tylko gałąź `main`): `SUPABASE_SECRET_KEY`, `CRON_SECRET`, `MCP_SECRET`, `MCP_ENABLED`, `VAPID_PRIVATE_KEY`. Nieobowiązkowo `DESKTOP_AI_ENABLED`: identyfikatory kont po przecinku, które mają AI w programie na Windows, `1` = wszystkie, `0` = wyłączone. Tak samo działa `ABOUT_PERSON_ENABLED`: pytania o trudności i marzenia oraz pamięć dla AI, wyłączone do czasu odpowiedzi prawnika. Zmiana sekretu, także jego usunięcie, działa od następnego wdrożenia. Sekret ciasteczka resetu hasła i publiczny klucz powiadomień wyliczają się same.
4. Publiczne wartości (adresy, Publishable key, Site Key) są w `.github/workflows/deploy.yml`. Są wbudowywane w aplikację podczas budowania, więc ich zmiana wymaga nowego wdrożenia.
5. Wdrożenie rusza samo po zielonym CI na `main` (`deploy.yml`) i trwa około 5 minut. Ręcznie: **Actions** → **Deploy** → **Run workflow**. Ruch kieruje do aplikacji trasa `humaday.app/*` do Workera `humaday`.
6. Połącz bazę. W terminalu w folderze projektu:
   - `supabase login` (otworzy przeglądarkę),
   - `supabase link --project-ref <ref>`: `<ref>` to ciąg liter z adresu projektu w Supabase (`https://supabase.com/dashboard/project/<ref>`); poprosi o Database password z kroku 2,
   - `supabase db push --remote` (nowsze CLI bez `--remote` celuje w lokalną bazę): wgrywa tabele i zabezpieczenia (migracje) do bazy produkcyjnej.

### Nowa migracja (Etap 1: onboarding i profil)

**Przed** scaleniem Etapu 1 do `main` uruchom u siebie, w folderze projektu:

```
pnpm exec supabase db push --remote
```

Nowa wersja wdraża się sama po scaleniu, a nowy kod potrzebuje nowych kolumn i tabel. Migracje `20261117000001` i `20261117000002` muszą więc trafić do bazy w chmurze **przed** merge'em. Inaczej onboarding i Ustawienia będą pisać do kolumn, których w produkcji jeszcze nie ma.

Uwaga: migracja cofa istniejące konta z Etapu 0 na początek onboardingu (`onboarded_at = null`, krok 1), bo nie mają kategorii ani ustawień powiadomień. Po wdrożeniu każde z nich przejdzie kreator jeszcze raz.

---

### Nowa migracja (Etap 2: kalendarz i zadania)

**Przed** scaleniem Etapu 2 do `main` uruchom u siebie, w folderze projektu:

```
pnpm exec supabase db push --remote
```

Migracja `20261118000001_calendar.sql` dodaje tabele `blocks`, `block_exceptions` i `tasks` wraz z zabezpieczeniami oraz funkcje `move_category` i podziału serii. Nowa wersja wdraża się zaraz po scaleniu, a kalendarz czyta te tabele, więc migracja musi trafić do bazy w chmurze **przed** merge'em. Inaczej `/kalendarz` zwróci błąd zapytania do nieistniejących tabel.

### Nowa migracja (Etap 3: nawyki i sen)

**Przed** scaleniem Etapu 3 do `main` uruchom u siebie, w folderze projektu:

```
pnpm exec supabase db push --remote
```

Migracja `20261118120000_habits_sleep.sql` dodaje tabele `habits`, `habit_schedules`, `habit_checks`, `habit_notes` i `sleep_logs` wraz z zabezpieczeniami (RLS i uprawnienia). Nowa wersja wdraża się zaraz po scaleniu, a `/nawyki` i licznik pierwszych kroków na `/dzis` czytają te tabele, więc migracja musi trafić do bazy w chmurze **przed** merge'em. Inaczej `/nawyki` zwróci błąd zapytania do nieistniejących tabel, a `/dzis` nie pokaże błędu, tylko po cichu wyświetli zera w licznikach nawyków i snu.

### Nowa migracja (Etap 4: sport)

**Przed** scaleniem Etapu 4 do `main` uruchom u siebie, w folderze projektu:

```
pnpm exec supabase db push --remote
```

Migracja `20261119120000_sport.sql` dodaje tabele `sport_sessions`, `runs`, `exercises`, `gym_sets`, `workout_templates`, `workout_template_items` i `template_skips` wraz z zabezpieczeniami (RLS i uprawnienia) oraz usuwa nieużywaną kolumnę `profiles.weekly_goal_type`. Nowa wersja wdraża się zaraz po scaleniu, a `/sport`, `/kalendarz` (podgląd treningów) i licznik pierwszych kroków na `/dzis` czytają te tabele, więc migracja musi trafić do bazy w chmurze **przed** merge'em. Inaczej `/sport` i `/kalendarz` zwrócą błąd zapytania do nieistniejących tabel, a `/dzis` po cichu pokaże zero treningów.

---

## 7. Przekazanie dostępu Claude'owi: co wolno wkleić, czego nie

**Możesz wkleić w czacie** (są publiczne albo bezpieczne):

- Project URL Supabase, Publishable key (`sb_publishable_...`), Site Key Turnstile, adres `https://humaday.app`, Callback URL z Supabase.

**Nigdy nie wklejaj w czacie** (wpisz je tylko sam w GitHubie / Supabase / `.env.local`):

- **Secret key Supabase** (`sb_secret_...`) i Database password,
- **Secret Key Turnstile**,
- **`RECOVERY_COOKIE_SECRET`**,
- **API key Resend** (`re_...`) i **Client secret Google**,
- zawartość `.env.local` w całości.

Jeśli taki klucz przypadkiem trafi do czatu lub na GitHub, uznaj go za ujawniony: wygeneruj nowy w danej usłudze, wpisz go w sekretach GitHuba i uruchom wdrożenie jeszcze raz.

Plik `.env.local` jest ignorowany przez git i nie trafia do repozytorium. Nie zmieniaj tego.

---

## 8. Sprawdzenie na produkcji: co powinieneś zobaczyć

Otwórz `https://humaday.app` w oknie incognito.

- [ ] Strona główna przenosi Cię na **/logowanie** (ekran „Zaloguj się do Humaday”).
- [ ] **Rejestracja**: /rejestracja → imię, e-mail, hasło min. 10 znaków z literami i cyframi, zgoda na regulamin → „Utwórz konto” → ekran **„Sprawdź skrzynkę”**.
- [ ] W skrzynce jest mail „Potwierdź swój adres e-mail w Humaday”. Przycisk w mailu prowadzi na **„E-mail potwierdzony”**, a „Dalej” na tymczasowy ekran onboardingu, potem na **/dzis** z sidebarem (komputer) albo dolnym paskiem (telefon).
- [ ] **Wylogowanie**: u dołu sidebara kliknij swoje imię → „Wyloguj się” → wracasz na /logowanie.
- [ ] **Google**: na /logowanie „Zaloguj się przez Google” → wybór konta (musi być na liście Test users, krok 3.7) → lądujesz w aplikacji.
- [ ] **Reset hasła**: /logowanie → „Nie pamiętasz hasła?” → e-mail → „Sprawdź skrzynkę” → mail „Ustaw nowe hasło w Humaday” → link → „Ustaw nowe hasło” → „Zapisz i zaloguj się” → /dzis.
- [ ] Ten sam link z maila kliknięty drugi raz pokazuje **„Link wygasł”** i przycisk „Wyślij nowy link”.
- [ ] Zły adres, np. `/xyz`, pokazuje **„Tej strony nie ma”**.
- [ ] **/regulamin** i **/prywatnosc** otwierają się bez logowania (na razie z napisem „[TREŚĆ DO UZUPEŁNIENIA]”).

Jeśli coś się nie zgadza, wklej Claude'owi dokładny komunikat i adres strony (bez kluczy, patrz krok 7).
