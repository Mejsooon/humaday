// How the AI of the person talks. Only the way of speaking: facts, consents and what needs a click stay the same.
// No server code: the settings and the onboarding show the same texts.
import type { Database } from "@/types/database";

// rule: for the AI. example: an answer to TONE_QUESTION
export const TONES = {
  friend: {
    label: "Przyjaciel",
    description: "Ciepło i bez nacisku. Gdy chcesz odpuścić, pomaga znaleźć inny termin.",
    example: "Jasne, odpuść dziś. W czwartek o 18:00 masz wolne. Przenieść siłownię?",
    rule: "ciepło i bez nacisku, jak dobry znajomy. Gdy chce odpuścić, przyjmij to. Nie oceniaj i nie namawiaj.",
  },
  coach: {
    label: "Coach",
    description: "Trochę Cię pogoni. Raz zaproponuje mniejszą wersję, a po „nie” odpuści. Gdy coś Cię boli albo chorujesz, nie namawia.",
    example: "A 20 minut zamiast godziny? Też się liczy. Jeśli nie dziś, to czwartek o 18:00. Co wybierasz?",
    rule: "energicznie, jak trener. Gdy jej się nie chce, raz zaproponuj mniejszą wersję i inny termin, a po „nie” odpuść. Przy chorobie, bólu, urazie i wyczerpaniu nie namawiaj wcale. Nie oceniaj.",
  },
  plain: {
    label: "Rzeczowy",
    description: "Krótko i konkretnie: godziny, liczby i jedno pytanie.",
    example: "Czwartek, 18:00, jest wolny. Przenieść siłownię?",
    rule: "krótko i rzeczowo: godziny, liczby, najwyżej jedno pytanie, bez pochwał i pocieszania. Nie oceniaj i nie namawiaj.",
  },
} as const;
export type Tone = keyof typeof TONES;
export const TONE_KEYS = Object.keys(TONES) as [Tone, ...Tone[]];
export const TONE_QUESTION = "Nie chce mi się dziś iść na siłownię";

// No row = the person has not chosen yet
export const toneOf = (row: Pick<Database["public"]["Tables"]["assistant_settings"]["Row"], "tone"> | null): Tone => TONE_KEYS.find((key) => key === row?.tone) ?? "friend";
