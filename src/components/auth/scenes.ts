import { SCENE_COLORS, type AssistantTarget } from "@/components/brand/assistant/assistant-scene";

export type AuthScene = {
  title: string;
  text: string;
  note?: string;
  assistant: AssistantTarget;
};

const { yellow, blue, red, purple, peach, green, grey, dusk, night } = SCENE_COLORS;
// From night to day: one color for every met condition
const DAYBREAK = [night, dusk, purple, peach, yellow];

const count = (met: boolean[]) => met.filter(Boolean).length;

// `left` and `total` in seconds: it gets lighter as the lock counts down
export function loginScene({
  error = false,
  left = 0,
  total = 300,
  joy = false,
}: { error?: boolean; left?: number; total?: number; joy?: boolean } = {}): AuthScene {
  if (left > 0) {
    return {
      title: "Chwila przerwy",
      text: "Robi się jaśniej razem z odliczaniem. Potem spróbujesz jeszcze raz.",
      assistant: { color: DAYBREAK[Math.max(0, Math.min(3, Math.floor((1 - left / total) * 4)))], pose: "sleep" },
    };
  }
  return {
    title: "Twój dzień już czeka",
    text: "Plan, trening, sen i pieniądze są tam, gdzie były.",
    assistant: error ? { color: red, pose: "sad", wrong: true } : { color: yellow, passwordColor: purple, joy },
  };
}

// Four conditions: e-mail, password length, letter with digit, terms
export const registerScene = (met: boolean[]): AuthScene => ({
  title: "Zacznij nowy dzień",
  text: "Z każdym wypełnionym polem robi się jaśniej.",
  assistant: { color: DAYBREAK[count(met)], pose: count(met) ? "watch" : "sleep", nod: count(met) },
});

export function codeScene({ code, error = null, expired = false }: { code: string; error?: "short" | "bad" | null; expired?: boolean }): AuthScene {
  if (expired) {
    return {
      title: "Ten kod już nie działa",
      text: "Kody wygasają po godzinie. Nowy kod unieważni ten ze starej wiadomości.",
      note: "Kliknij „Wyślij nowy kod”. Przyjdzie na ten sam adres.",
      assistant: { color: night, pose: "sleep" },
    };
  }
  return {
    title: "Jeszcze sześć cyfr",
    text: "Przepisz kod z e-maila albo wklej cały naraz.",
    note: "Kod działa godzinę i tylko raz. Nie podawaj go nikomu, nawet nam.",
    assistant: error ? { color: red, pose: "sad", wrong: true } : { color: code.length > 3 ? yellow : code ? peach : purple, nod: code.length },
  };
}

export const resetScene = (sent: boolean): AuthScene =>
  sent
    ? {
        title: "Mail już leci",
        text: "Kliknij przycisk w wiadomości. Nie widzisz jej? Zajrzyj do spamu albo do zakładki Oferty.",
        note: "Link działa godzinę i tylko raz. Jeśli to nie Ty, zignoruj wiadomość.",
        assistant: { color: blue, pose: "letter" },
      }
    : {
        title: "Zdarza się każdemu",
        text: "Reset hasła do konta nie dotyka danych ani sejfu.",
        note: "Ten sam komunikat widzi każdy, więc nikt nie sprawdzi, czy masz u nas konto.",
        assistant: { color: blue, pose: "think" },
      };

// Four conditions: three requirements and the repeated password
export const newPasswordScene = (met: boolean[]): AuthScene => ({
  title: "Ostatni krok",
  text: "Po zmianie hasła wylogujemy pozostałe urządzenia.",
  note: "Sejf z hasłami zostaje bez zmian. Otworzysz go jak dotąd, swoim hasłem głównym.",
  assistant: { color: [purple, purple, peach, peach, yellow][count(met)], nod: count(met) },
});

export const linkScene = (): AuthScene => ({
  title: "Jeszcze jedno kliknięcie",
  text: "Potwierdź, że to Ty otwierasz ten link.",
  note: "Link działa godzinę i tylko raz.",
  assistant: { color: yellow },
});

export const confirmedScene = (): AuthScene => ({
  title: "Dzień dobry",
  text: "Konto działa. Zostały 2 minuty konfiguracji: moduły i pierwsze bloki na dziś.",
  assistant: { color: yellow, pose: "happy" },
});

// Two boxes: the age and the voluntary consent
export const startScene = (age = false, health = false): AuthScene => ({
  title: "Twoje dane, Twoja decyzja",
  text: "Zgodę na dane o zdrowiu zmienisz w Ustawieniach, kiedy chcesz.",
  assistant: { color: green, nod: count([age, health]) },
});

// Letting Claude or ChatGPT in: a nod for every module
export const connectScene = (app: string, chosen: number, connected = false): AuthScene => ({
  title: "Twoje dane, Twoja decyzja",
  text: `${app} rozłączysz w Ustawieniach, kiedy chcesz.`,
  assistant: { color: connected ? yellow : blue, nod: chosen },
});

export const notConnectedScene = (): AuthScene => ({
  title: "Nic nie udostępniono",
  text: "Twoje dane zostały w Humaday.",
  assistant: { color: blue, pose: "covered" },
});

export const expiredScene = (resent: boolean): AuthScene =>
  resent
    ? {
        title: "Nowy link już leci",
        text: "Otwórz wiadomość i kliknij przycisk. Link działa godzinę.",
        assistant: { color: blue, pose: "letter" },
      }
    : {
        title: "Ten link już nie działa",
        text: "Linki są ważne godzinę i działają tylko raz.",
        assistant: { color: night, pose: "sleep" },
      };

// `date` = "25.12"; null after a read error
export const deletionScene = (date: string | null): AuthScene => ({
  title: "Masz 30 dni na zmianę decyzji",
  text: date ? `Do ${date} wszystko jest na miejscu. Potem danych nie da się odzyskać.` : "Do tego czasu wszystko jest na miejscu. Potem danych nie da się odzyskać.",
  note: date ? `Konto, wszystkie strony i sejf. Eksport danych zrób przed ${date}.` : "Konto, wszystkie strony i sejf. Eksport danych zrób wcześniej.",
  assistant: { color: grey, pose: "sad" },
});

export const restoredScene = (): AuthScene => ({
  title: "Witaj z powrotem",
  text: "Strony, treningi, nawyki i sejf są na miejscu. Nic nie trzeba importować.",
  assistant: { color: yellow, pose: "happy" },
});

// The browser tab after signing in with Google in the desktop app
export const desktopScene = (ok: boolean): AuthScene =>
  ok
    ? {
        title: "Już prawie",
        text: "Twój dzień czeka w aplikacji.",
        assistant: { color: green, pose: "happy" },
      }
    : {
        title: "Spróbujmy jeszcze raz",
        text: "Twoje dane są na miejscu, nic się nie zmieniło.",
        assistant: { color: red, pose: "sad" },
      };

// Scene before the page reports its form state; the server HTML has the same text
export function defaultScene(path: string): AuthScene {
  switch (path) {
    case "/rejestracja":
      return registerScene([]);
    case "/reset-hasla":
      return resetScene(false);
    case "/nowe-haslo":
      return newPasswordScene([]);
    case "/potwierdz":
      return linkScene();
    case "/potwierdzono":
      return confirmedScene();
    case "/auth/desktop":
      return desktopScene(true);
    case "/zanim-zaczniesz":
      return startScene();
    case "/polacz":
      return connectScene("Aplikację", 0);
    case "/link-wygasl":
      return expiredScene(false);
    case "/konto-usuniete":
      return deletionScene(null);
    default:
      return loginScene();
  }
}
