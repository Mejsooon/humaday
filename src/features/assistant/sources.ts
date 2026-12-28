import type { IsoDate } from "@/components/controls/calendar-math";
import type { AccountModule } from "@/features/modules/model";
import { monthNameOf } from "@/features/sport/stats-model";
import { APP_NAME } from "@/lib/brand";
import type { AddressForm } from "./instructions";

export type ReadModule = "calendar" | "projects" | "sport" | "habits" | "money" | "learn" | "travel" | "food";

// What one consent covers. account: the module must also be on the account; null = every account has it.
export const MODULES: Record<ReadModule, { label: string; description: string; account: AccountModule | null }> = {
  calendar: { label: "Kalendarz i Dziś", description: "Bloki, plan i wykonanie, zadania w blokach", account: null },
  projects: { label: "Projekty", description: "Zadania, kamienie, terminy i czas", account: "projekty" },
  sport: { label: "Sport", description: "Biegi, treningi siłowe z seriami, szablony, plan tygodnia. To dane o zdrowiu", account: null },
  habits: { label: "Nawyki i sen", description: "Odhaczenia, serie, godziny snu i notatki snu. To dane o zdrowiu", account: null },
  money: { label: "Pieniądze", description: "Pojedyncze wpisy, konta, limity i subskrypcje, bez numerów kont", account: "pieniadze" },
  learn: { label: "Nauka", description: "Kursy z lekcjami, książki, terminy egzaminów", account: "nauka" },
  travel: { label: "Podróże", description: "Wyjazdy, plan dni, pakowanie, wydatki i rezerwacje, bez numerów i plików rezerwacji", account: "podroze" },
  food: { label: "Odżywianie", description: "Posiłki, kalorie, makro i cel, waga, przepisy i produkty. To dane o zdrowiu", account: "odzywianie" },
};

// Each needs its own agreement before the assistant reads it. Habits always, also on an account that keeps no sleep: the
// consent to health data can come later.
const HEALTH_MODULES: readonly ReadModule[] = ["sport", "habits", "food"];
export const healthModules = (modules: readonly ReadModule[]) => HEALTH_MODULES.filter((key) => modules.includes(key));

export type ChangeModule = "calendar" | "sport" | "habits" | "projects" | "food" | "money" | "learn" | "travel";

// What the assistant may be allowed to change
export const CHANGES: Record<ChangeModule, string> = {
  calendar: "Dodaje, zmienia i usuwa bloki, zadania w nich i kategorie",
  sport: "Planuje i wpisuje biegi, treningi i aktywności, zmienia szablony, usuwa",
  habits: "Dodaje, zmienia i usuwa nawyki, odhacza je, zapisuje sen",
  projects: "Dodaje, zmienia i usuwa projekty, kamienie i zadania",
  food: "Dodaje jadłospis, wpisuje posiłki, zmienia przepisy, produkty i cel, usuwa",
  money: "Dodaje, zmienia i usuwa wpisy, kategorie, konta, limity i subskrypcje. Niczego nie płaci",
  learn: "Dodaje, zmienia i usuwa kursy, lekcje, książki i terminy",
  travel: "Dodaje, zmienia i usuwa wyjazdy, plan, pakowanie, rezerwacje i wydatki",
};

// The modules of a list that can also be changed
export const changeableModules = (modules: readonly ReadModule[]) => (Object.keys(CHANGES) as ChangeModule[]).filter((key) => modules.includes(key));

// Part of the consent: a change needs a new CONSENT_VERSION
export const DESTINATION_PARTS = [
  { title: "Pytania", text: "Pytanie z rozmową, potrzebny do niego wycinek danych i cele wybrane na koncie trafiają do firmy, której model wybierzesz w rozmowie, także na serwery w Stanach Zjednoczonych. Model Sonnet prowadzi Anthropic. Usuwa dane zwykle w ciągu 30 dni, a dłużej trzyma tylko wtedy, gdy wymaga tego prawo albo sprawdzenie nadużyć. Ten model odpowiada, gdy nic nie wybierzesz, i gdy asystent odzywa się sam. Model Terra prowadzi OpenAI, a dane idą tam przez firmę Vercel. Według ich zasad nie są używane do uczenia modeli ani przechowywane, poza tym, co trzeba zatrzymać z mocy prawa albo do sprawdzenia nadużyć. Nigdy nie trafia tam całe konto ani hasła." },
  { title: "Pamięć", text: "Asystent zapisuje też to, co sam o sobie powiesz albo wpiszesz: cele i powody, trudności, upodobania i samopoczucie, także o śnie i zdrowiu. Dodaje je do kolejnych pytań i porównuje z danymi, na które pozwalasz, więc też trafiają do firmy, której model odpowiada." },
  { title: "Powroty", text: "Sam wraca do ustaleń, raz w miesiącu przegląda jeden słaby nawyk i wysyła powiadomienie, gdy coś kilka razy nie wyjdzie albo plan kłóci się z celem. Czyta przy tym tylko dane, na które pozwalasz. Wszystko to wyłączysz w Ustawieniach." },
  { title: "Głosówki", text: "Głosówka trafia przez firmę Vercel do firmy Microsoft, także na serwery poza Unią Europejską, i wraca jako tekst. Według ich zasad nagranie nie jest przechowywane ani używane do uczenia modeli. Z nagrania zapisujemy tylko tekst, który wyślesz, i jego długość." },
] as const;
export const DATA_DESTINATION = DESTINATION_PARTS.map(({ text }) => text).join(" ");

// What the person agrees to, word for word. A change needs a new CONSENT_VERSION too.
// where: the side of the box on which the modules are chosen.
export const dataAgreement = (where: "wyżej" | "niżej") => `Zgadzam się, żeby ${APP_NAME} przekazywał moje pytania, wybrane ${where} dane i to, co o sobie napiszę, także o zdrowiu, firmie, której model odpowiada (Anthropic albo OpenAI), a nagrania głosówek firmie Microsoft.`;
export const healthAgreement = (modules: readonly ReadModule[]) => `Zgadzam się też na przekazywanie firmie, której model odpowiada, moich danych o zdrowiu z modułów: ${modules.map((key) => MODULES[key].label).join(", ")}.`;

export const NO_DATA_AGREEMENT = "Bez tej zgody asystent nie może odpowiadać.";

// What is new in the text since the version before, for people who have agreed to that one
export const NEWS_PARTS = [
  "Nowe w zgodzie: pytamy o nią wprost, a o dane o zdrowiu ze Sportu, Nawyków i snu oraz Odżywiania osobno. Dane trafiają tam, gdzie wcześniej.",
  "Wcześniej doszło: w rozmowie możesz wybrać model Terra firmy OpenAI zamiast modelu Sonnet firmy Anthropic. Wtedy pytania, pamięć i potrzebne dane trafiają do OpenAI przez firmę Vercel, także do Stanów Zjednoczonych, a zapytania do internetu do wyszukiwarki firmy Parallel.",
  "Wcześniej doszło: asystent zapisuje Twoje cele z powodami, trudności i samopoczucie, także wpisane poza rozmową, i porównuje je z danymi, na które pozwalasz. Sam wysyła powiadomienie, gdy coś kilka razy nie wyjdzie albo plan kłóci się z celem. Wyłączysz to w Ustawieniach.",
  "Wcześniej doszło: w Rozmowach można nagrać głosówkę. Trafia przez firmę Vercel do firmy Microsoft, także na serwery poza Unią Europejską, i wraca jako tekst. Według ich zasad nagranie nie jest przechowywane.",
  "Wcześniej doszło: asystent zapisuje krótkie rzeczy, które sam o sobie powiesz, także o śnie i zdrowiu, gdy powiesz to wprost. Sam wraca do ustaleń i raz w miesiącu przegląda jeden słaby nawyk, czytając tylko dane, na które pozwalasz. Każde z tych trzech wyłączysz w Ustawieniach.",
  "Wcześniej doszło: asystent może zrobić w module wszystko to, co Ty. Usunięcie zawsze czeka na Twoje kliknięcie, a zmiany można cofać, dopóki nic do nich nie dojdzie. W Pieniądzach widzi pojedyncze wpisy, a w Podróżach także wydatki i rezerwacje bez ich numerów.",
  "Wcześniej doszło: zapytania do wyszukiwarki układa asystent, który widzi Twoje dane. Doszły też szukanie w internecie, waga, przepisy i produkty w Odżywianiu oraz cele wybrane na koncie.",
];
export const CONSENT_NEWS = NEWS_PARTS.join(" ");

// Part of the consent too
export const WEB_SEARCH = {
  label: "Szukaj w internecie",
  description: "Asystent sam układa krótkie zapytanie, które przy modelu Sonnet trafia do wyszukiwarki używanej przez Anthropic, a przy modelu Terra przez firmę Vercel do wyszukiwarki firmy Parallel. Ma nie wpisywać w nie niczego osobistego, ale może się pomylić. Każde zapytanie widać w krokach odpowiedzi.",
};

// Which grammatical forms the assistant uses when it writes to this person
export const ADDRESS_FORMS: { value: AddressForm; label: string }[] = [
  { value: "neutral", label: "Bez form męskich i żeńskich" },
  { value: "m", label: "On: zrobiłeś" },
  { value: "f", label: "Ona: zrobiłaś" },
];

// What the account can let the assistant read
export const offeredModules = (accountModules: readonly AccountModule[]) =>
  (Object.keys(MODULES) as ReadModule[]).filter((key) => {
    const { account } = MODULES[key];
    return account === null || accountModules.includes(account);
  });

// The keys match the checks in the assistant migration (a test compares them). "month" = the name of the current month;
// short: the name in citations.
export const SOURCES = {
  calendar: { module: "calendar", short: "Kalendarz", period: "14 dni", description: "bloki: plan i wykonanie", color: "#3f3f46" },
  projects: { module: "projects", short: "Projekty", period: null, description: "terminy, zadania, bloki z 14 dni", color: "#3f7350" },
  sport: { module: "sport", short: "Sport", period: "month", description: "biegi, siłownia, plan tygodnia", color: "#c2410c" },
  sleep: { module: "habits", short: "Sen", period: "14 nocy", description: "godziny, pora zaśnięcia, notatki", color: "#6d4bb3" },
  habits: { module: "habits", short: "Nawyki", period: "30 dni", description: "odhaczenia i serie", color: "#0e7490" },
  money: { module: "money", short: "Pieniądze", period: "month", description: "wydatki według kategorii, limity", color: "#a16207" },
  learn: { module: "learn", short: "Nauka", period: null, description: "kursy, książki, terminy", color: "#2643a8" },
  travel: { module: "travel", short: "Podróże", period: null, description: "wyjazdy i plan dni", color: "#be185d" },
  food: { module: "food", short: "Odżywianie", period: "tydzień", description: "posiłki, makro, cel kcal", color: "#4d7c0f" },
} as const satisfies Record<string, { module: ReadModule; short: string; period: string | null; description: string; color: string }>;

export type SourceKey = keyof typeof SOURCES;

export function sourceLabel(source: SourceKey, today: IsoDate): string {
  const { short, period } = SOURCES[source];
  if (period === null) return short;
  return `${short} · ${period === "month" ? monthNameOf(today) : period}`;
}

// Texts straight from the database: an unknown module allows nothing
export function allowedSources(readModules: readonly string[], accountModules: readonly string[]): SourceKey[] {
  return (Object.keys(SOURCES) as SourceKey[]).filter((key) => {
    const { module } = SOURCES[key];
    const { account } = MODULES[module];
    return readModules.includes(module) && (account === null || accountModules.includes(account));
  });
}
