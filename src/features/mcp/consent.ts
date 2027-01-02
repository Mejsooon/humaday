import { offeredModules, type ReadModule } from "@/features/assistant/sources";
import type { AccountModule } from "@/features/modules/model";

// Grows with every change of the consent texts in connect-form.tsx, and when the screen lets an app see or do more than
// before. Connections with an older version stop working. Less data needs no new consent. "O Tobie" did not raise it: it is
// written down in a column of its own (about_person), false in every older connection, so nobody has to connect again.
export const MCP_CONSENT_VERSION = 4;

type Module = { label: string; text: string; health?: true };
const MODULES: Record<ReadModule, Module> = {
  calendar: { label: "Kalendarz i Dziś", text: "Bloki z notatkami, plan i wykonanie, powód niezrobienia, zadania" },
  projects: { label: "Projekty", text: "Zadania, kamienie, terminy i czas" },
  sport: { label: "Sport", text: "Biegi, siłownia z seriami, trudność i notatki, szablony, plan tygodnia", health: true },
  habits: { label: "Nawyki i sen", text: "Odhaczenia, serie i notatki, godziny snu, samopoczucie, pobudki i tagi", health: true },
  money: { label: "Wydatki", text: "Pojedyncze wydatki z kwotą, datą i kategorią oraz subskrypcje" },
  learn: { label: "Nauka", text: "Kursy z lekcjami, książki, terminy egzaminów" },
  travel: { label: "Podróże", text: "Wyjazdy, plan dni, pakowanie, wydatki i rezerwacje bez numerów i plików" },
  food: { label: "Odżywianie", text: "Posiłki, kalorie, makro i cel, waga, przepisy i produkty", health: true },
};

// An app gets health data only when the account already had that consent while the person was connecting it: only then did
// the screen ask about it. Given later, or given again, it needs a new connection.
export function healthForApp({ health_consent, health_consent_at }: { health_consent: boolean | null; health_consent_at: string | null }, connectedAt: string) {
  return health_consent_at !== null && Date.parse(health_consent_at) > Date.parse(connectedAt) ? false : health_consent;
}

export type ConnectModule = Module & { key: ReadModule; closed: boolean };

const isList = (value: unknown): value is string[] => Array.isArray(value) && value.length <= 8 && value.every((key) => typeof key === "string");

// What the person picked, checked against the modules open on the account now. null = something was not on the screen any
// more, for example a module turned off in another tab, or health data were picked without the consent to them.
export function pickModules(modules: ConnectModule[], input: { read: unknown; change: unknown; health: unknown }): { read: ReadModule[]; change: ReadModule[] } | null {
  const { read: wantedRead, change: wantedChange } = input;
  if (!isList(wantedRead) || !isList(wantedChange)) return null;
  const read = modules.filter(({ closed, key }) => !closed && wantedRead.includes(key)).map(({ key }) => key);
  const change = read.filter((key) => wantedChange.includes(key));
  if (read.length === 0 || new Set(wantedRead).size !== read.length || new Set(wantedChange).size !== change.length) return null;
  if (input.health !== true && modules.some(({ key, health }) => health && read.includes(key))) return null;
  return { read, change };
}

// The modules of this account. Without the consent to health data Sport and food are closed, and habits come without
// sleep: the same rules as readableWith.
export function connectModules(profile: { modules: string[]; health_consent: boolean | null }): ConnectModule[] {
  const noHealth = profile.health_consent === false;
  return offeredModules(profile.modules as AccountModule[]).map((key) => {
    if (noHealth && key === "habits") return { key, label: "Nawyki", text: "Odhaczenia, serie i notatki. Bez snu, bo nie ma zgody na dane o zdrowiu", closed: false };
    if (noHealth && MODULES[key].health) return { ...MODULES[key], key, text: "Najpierw zgoda na dane o zdrowiu: Ustawienia, zakładka Konto", closed: true };
    return { ...MODULES[key], key, closed: false };
  });
}
