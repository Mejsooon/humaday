"use client";

import { useState } from "react";

import { HeadingPanel, HeadingPanelButton } from "@/components/page-heading";
import { Button } from "@/components/ui/button";
import { plPlural } from "@/features/sport/model";
import { formatClockTime } from "@/lib/time/timezones";
import { cn } from "@/lib/utils";
import { insightBars, MIN_GROUP, MIN_NIGHTS, type SleepInsight } from "./insight";
import type { Habit } from "./model";
import { inText } from "./overview-model";
import { formatDuration } from "./text";
import type { trainingInsight, TrainingInsight } from "./training-insight";

const nightsText = (n: number) => plPlural(n, "noc", "noce", "nocy");

const KINDS = {
  run: { name: "Bieganie", after: "Po bieganiu", because: "przez bieganie" },
  gym: { name: "Siłownia", after: "Po siłowni", because: "przez siłownię" },
};

function trainingSentence(kind: keyof typeof KINDS, t: TrainingInsight): string {
  const { name, after, because } = KINDS[kind];
  if (t.state === "ready") {
    const nights = `${after} (${nightsText(t.withN)}) śpisz średnio`;
    const without = `po dniach bez treningu (${nightsText(t.withoutN)})`;
    return t.outcome === "same"
      ? `${nights} prawie tyle samo co ${without}.`
      : `${nights} o ${inText(Math.abs(t.diffMin))} ${t.outcome === "longer" ? "dłużej" : "krócej"} niż ${without}. To średnia, nie dowód, że to ${because}.`;
  }
  if (t.missing.nights > 0) return `${name}: na razie ${nightsText(t.nights)} z wpisem snu. Porównamy od ${MIN_NIGHTS}.`;
  if (t.missing.with > 0) return `${name}: na razie ${nightsText(t.withN)} po treningu. Porównamy od ${MIN_GROUP}.`;
  return `${name}: na razie ${nightsText(t.withoutN)} po dniach bez treningu. Porównamy od ${MIN_GROUP}.`;
}

export function InsightPanel({
  insight,
  training,
  goalMin,
  remindAt,
  clock,
  pending,
  onRemind,
}: {
  insight: SleepInsight;
  training: ReturnType<typeof trainingInsight>;
  goalMin: number;
  // 30 minutes before bedtime
  remindAt: string;
  clock: "24" | "12";
  // The habit from the insight is planned today and still unchecked
  pending: boolean;
  onRemind: (habit: Habit) => void;
}) {
  // A kind without any night after it says nothing
  const kinds = (["run", "gym"] as const).filter((kind) => training[kind].withN > 0);
  const isTrainingReady = kinds.some((kind) => training[kind].state === "ready");
  const trainingTitle = (
    <>
      <b>Trening a sen</b> · {nightsText(training.run.nights)} z 30 dni
    </>
  );
  const trainingContent = kinds.length > 0 && <TrainingContent kinds={kinds} training={training} goalMin={goalMin} />;
  const trainingDetail = kinds.map((kind) => trainingSentence(kind, training[kind])).join(" ");
  if (insight.state !== "ready" && isTrainingReady)
    return (
      <HeadingPanel label="Wniosek" className="w-[440px]" title={trainingTitle} ask={{ detail: trainingDetail }}>
        {trainingContent}
      </HeadingPanel>
    );
  if (insight.state !== "ready") {
    const reason =
      insight.state === "none"
        ? "Brak wyraźnego związku między nawykami a długością snu"
        : `Pojawi się po ${MIN_NIGHTS} nocach z wpisem snu${insight.nights > 0 ? `. Masz już ${insight.nights}` : ""}`;
    return (
      <HeadingPanel label="Wniosek" emptyReason={reason} title={<b>Wniosek</b>}>
        {null}
      </HeadingPanel>
    );
  }
  const { habit, nights, diffMin } = insight;
  const sentence = `W noce z odhaczonym „${habit.name}” śpisz średnio o ${inText(diffMin)} dłużej.${pending ? " Dziś jeszcze nieodhaczony." : ""}`;
  return (
    <HeadingPanel
      label="Wniosek"
      className="w-[440px]"
      title={
        <>
          <b>Wniosek</b> · {nightsText(nights)}
        </>
      }
      ask={{ detail: `${sentence} ${trainingDetail}`.trim() }}
    >
      <InsightContent insight={insight} sentence={sentence} goalMin={goalMin} remindAt={remindAt} clock={clock} onRemind={onRemind} />
      {trainingContent && (
        <>
          <div className="flex min-h-14 items-center border-y border-black/[.07] px-6 py-2">
            <span className="kk-12">:: {trainingTitle}</span>
          </div>
          {trainingContent}
        </>
      )}
    </HeadingPanel>
  );
}

function Bar({ label, min, width, color }: { label: string; min: number; width: number; color: string }) {
  return (
    <div className="grid h-8 grid-cols-[120px_minmax(0,1fr)_60px] items-center gap-2 text-[13px] text-[#3f3f46]">
      <span className="truncate" title={label}>
        {label}
      </span>
      <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-[#e4ece6]">
        <i className={cn("block h-full rounded-full", color)} style={{ width: `${width}%` }} />
      </span>
      <b className="text-right font-mono text-[13px] font-medium whitespace-nowrap text-[#18181b] tabular-nums">{`${formatDuration(min)} h`}</b>
    </div>
  );
}
const MORE = "bg-[#3f7350]";
const LESS = "bg-[#c2410c]";

function TrainingContent({ kinds, training, goalMin }: { kinds: (keyof typeof KINDS)[]; training: ReturnType<typeof trainingInsight>; goalMin: number }) {
  return (
    <div className="flex flex-col gap-4 px-6 pt-[22px] pb-6">
      {kinds.map((kind) => {
        const t = training[kind];
        const text = trainingSentence(kind, t);
        if (t.state !== "ready")
          return (
            <p key={kind} className="m-0 border-t border-black/[.07] pt-4 text-sm leading-5 text-[#3f3f46] first:border-0 first:pt-0">
              {text}
            </p>
          );
        const widths = insightBars(goalMin, t.withMin, t.withoutMin);
        return (
          <div key={kind} className="flex flex-col gap-4">
            <Bar label={KINDS[kind].after} min={t.withMin} width={widths.with} color={t.outcome === "shorter" ? LESS : MORE} />
            <Bar label="Bez treningu" min={t.withoutMin} width={widths.without} color={t.outcome === "longer" ? LESS : MORE} />
            <p className="m-0 text-sm leading-5 text-[#3f3f46]">{text}</p>
          </div>
        );
      })}
    </div>
  );
}

function InsightContent({
  insight,
  sentence,
  goalMin,
  remindAt,
  clock,
  onRemind,
}: Pick<Parameters<typeof InsightPanel>[0], "goalMin" | "remindAt" | "clock" | "onRemind"> & {
  insight: Extract<SleepInsight, { state: "ready" }>;
  sentence: string;
}) {
  const [isWhyOpen, setIsWhyOpen] = useState(false);
  const { habit, withMin, withoutMin, withN, withoutN } = insight;
  const widths = insightBars(goalMin, withMin, withoutMin);
  return (
    <div className="flex flex-col gap-4 px-6 pt-[22px] pb-6">
      <Bar label={`Z „${habit.name}”`} min={withMin} width={widths.with} color={MORE} />
      <Bar label="Bez tego nawyku" min={withoutMin} width={widths.without} color={LESS} />
      <p className="m-0 text-sm leading-5 break-words text-[#3f3f46]">{sentence}</p>
      <div className="flex flex-wrap gap-2">
        {habit.remindAt !== remindAt && (
          <HeadingPanelButton className="px-3.5 shadow-none" onClick={() => onRemind(habit)}>
            {`Przypomnij o ${formatClockTime(Number(remindAt.slice(0, 2)), Number(remindAt.slice(3, 5)), clock)}`}
          </HeadingPanelButton>
        )}
        <Button variant="ghost" aria-expanded={isWhyOpen} className="px-3.5 hover:bg-black/[.04]" onClick={() => setIsWhyOpen(!isWhyOpen)}>
          Skąd to wiem?
        </Button>
      </div>
      {isWhyOpen && (
        <p className="m-0 border-t border-black/[.07] pt-4 text-sm leading-5 text-[#3f3f46]">
          {`${nightsText(withN + withoutN)} z ostatniego miesiąca: ${withN} z odhaczonym nawykiem (średnio ${formatDuration(withMin)} h) i ${withoutN} bez niego (${formatDuration(withoutMin)} h). Liczymy noce z wpisem snu, a nawyk liczy się, gdy był odhaczony tego wieczoru.`}
        </p>
      )}
    </div>
  );
}
