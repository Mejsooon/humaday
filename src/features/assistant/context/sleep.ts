import type { HabitsPageData } from "@/features/habits/load-habits";
import { nightDates, nightLog, sleepStats, sleepSummary } from "@/features/habits/sleep";
import { trainingInsight, type TrainingInsight } from "@/features/habits/training-insight";
import type { SportData } from "@/features/sport/load-sport";
import { nightsText } from "@/features/travel/list-model";
import { clean, hours, listed, PERIOD_DAYS, sourceContext, time, type SourceContext } from "./facts";

const MIN_NIGHTS = 10;
// "06:30" → "6:30"
const clockText = (t: string) => t.replace(/^0/, "");

const lacking = (what: string, have: number, missing: number) => (missing > 0 ? [`${what}: ${have}, brakuje ${missing}`] : []);
function trainingText(after: string, i: TrainingInsight): string {
  const counts = `${nightsText(i.withN)} ${after}, ${nightsText(i.withoutN)} po dniu bez biegu i siłowni`;
  if (i.state === "collecting")
    return `Sen ${after}: za mało danych (${counts}). ${[...lacking("Zapisane noce z 30 dni", i.nights, i.missing.nights), ...lacking(`Noce ${after}`, i.withN, i.missing.with), ...lacking("Noce po dniu bez biegu i siłowni", i.withoutN, i.missing.without)].join("; ")}.`;
  const diff = Math.abs(i.diffMin);
  const result = i.outcome === "same" ? `Różnica ${diff} min jest za mała, żeby coś z niej wynikało` : `Sen ${after} jest średnio o ${diff} min ${i.outcome === "longer" ? "dłuższy" : "krótszy"}`;
  return `Sen ${after}: średnio ${hours(i.withMin)}, po dniu bez biegu i siłowni ${hours(i.withoutMin)} (${counts}). ${result}.`;
}

// How the night felt, tags and wake-ups stay out: the consent names hours and notes. sport: null = not allowed here
export function sleepContext(d: HabitsPageData, sport: Pick<SportData, "items"> | null = null): SourceContext {
  const days = PERIOD_DAYS;
  const { avg, metGoal, nights, timedNights, avgSleptAt } = sleepSummary(d.sleepLogs, d.today, days, d.sleepGoalMin);
  const saved = sleepStats(d.sleepLogs, d.today, days, d.sleepGoalMin).bars.flatMap((b) => (b.minutes === null ? [] : [{ date: b.date, minutes: b.minutes, log: nightLog(d.sleepLogs, b.date)! }]));
  const training = sport && trainingInsight(sport.items, d.sleepLogs, d.today);
  const byLength = [...saved].sort((a, b) => a.minutes - b.minutes);
  // Several nights can be equally short or long
  const extreme = (one: string, many: string, minutes: number) => {
    const equal = saved.filter((n) => n.minutes === minutes).map((n) => nightDates(n.date));
    return `${equal.length > 1 ? many : one}: ${listed(equal, 7)}, ${hours(minutes)}${equal.length > 1 ? " każda" : ""}.`;
  };

  const bedtime = avgSleptAt === null ? "godzin zaśnięcia brak" : `średnia pora zaśnięcia ${time(avgSleptAt)}${timedNights < nights ? ` (noce z godzinami: ${timedNights} z ${nights})` : ""}`;

  return sourceContext("sleep", nightsText(nights), [
    ...(nights < MIN_NIGHTS ? [`Za mało danych do wniosku: ${nights} z ${MIN_NIGHTS} nocy.`] : []),
    ...(avg !== null
      ? [
          `Ostatnie ${days} nocy: zapisane ${nights}, średnia długość snu ${hours(avg)}, ${bedtime}.`,
          `Cel snu to ${hours(d.sleepGoalMin)}. Poniżej celu: ${nights - metGoal} z ${nights} nocy.`,
          `${extreme("Najkrótsza noc", "Najkrótsze noce", byLength[0].minutes)} ${extreme("Najdłuższa noc", "Najdłuższe noce", byLength.at(-1)!.minutes)}`,
        ]
      : []),
    ...(training
      ? [trainingText("po biegu", training.run), trainingText("po siłowni", training.gym), "Sen po treningu porównała aplikacja z ostatnich 30 dni. To średnia, a nie dowód, że trening jest przyczyną."]
      : []),
    ...saved.reverse().map(({ date, minutes, log }) => {
      const note = log.note?.trim() ? ` Notatka: „${clean(log.note, 200)}”.` : "";
      const length = log.sleptAt === null ? `${hours(minutes)} (bez godzin)` : `${clockText(log.sleptAt)}–${clockText(log.wokeAt)}, ${hours(minutes)}`;
      return `Noc ${nightDates(date)}: ${length}.${note}`;
    }),
  ]);
}
