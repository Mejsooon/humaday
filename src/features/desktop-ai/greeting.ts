import type { HARD } from "@/features/onboarding/model";

// The conversation that the greeting starts
export const FIRST_TITLE = "Pierwsza rozmowa";

// text: with one question; answers: ready replies to it. isAboutPerson: made of what the person said at the start
export type Greeting = { text: string; answers: string[]; isAboutPerson: boolean };

// The ready answers of the first question in onboarding, said back. Own words cannot be changed that way, so they are quoted.
const SAID_BACK: Record<(typeof HARD)[number], string> = {
  "Brakuje mi czasu": "brakuje Ci czasu",
  "Biorę na siebie za dużo": "bierzesz na siebie za dużo",
  "Odkładam na później": "odkładasz na później",
  "Nie wiem, od czego zacząć": "nie wiesz, od czego zacząć",
  "Szybko tracę zapał": "szybko tracisz zapał",
  "Rozprasza mnie telefon": "rozprasza Cię telefon",
  "Trudno mi odmawiać": "trudno Ci odmawiać",
  "Nie wiem, czego chcę": "nie wiesz, czego chcesz",
};
const quoted = (text: string) => `„${text.replace(/[„”"]/g, "").replace(/\.$/, "")}”`;
const hardOf = (text: string) => (Object.hasOwn(SAID_BACK, text) ? SAID_BACK[text as keyof typeof SAID_BACK] : `trudne jest dla Ciebie ${quoted(text)}`);

export function greetingFor(name: string | null, { hard, dream }: { hard?: string; dream?: string } = {}): Greeting {
  const hello = `Cześć${name ? `, ${name}` : ""}.`;
  const known = { isAboutPerson: true };
  if (hard && dream) return { ...known, text: `${hello} Mówisz, że ${hardOf(hard)}, a Twoje marzenie to ${quoted(dream)}. Co mogłoby jutro wypaść z planu, żeby zrobić na nie trochę miejsca?`, answers: ["Pokaż, co mam jutro", "Wszystko jest ważne", "Wolę pogadać o marzeniu"] };
  if (hard) return { ...known, text: `${hello} Mówisz, że ${hardOf(hard)}. Gdzie najbardziej Ci to przeszkadza?`, answers: ["W pracy albo nauce", "W domu", "Gdy chcę odpocząć"] };
  if (dream) return { ...known, text: `${hello} Twoje marzenie to ${quoted(dream)}. Co mogłoby być pierwszym małym krokiem?`, answers: ["Nie wiem, od czego zacząć", "Pokaż, kiedy mam czas", "Wolę zacząć od planu dnia"] };
  return { text: `${hello} Co ostatnio najbardziej Cię męczy?`, answers: ["Brak czasu", "Brak energii", "Nie wiem, co dalej", "Nic, chcę tylko planować"], isAboutPerson: false };
}
