"use client";

// "Cele": what the person wants and why. Kept with the other memories, so forgetting and "Cofnij" work the same.
import * as React from "react";

import type { IsoDate } from "@/components/controls/calendar-math";
import { Button } from "@/components/ui/button";
import { forgetMemory } from "@/features/assistant/actions";
import type { ChatClock } from "@/features/assistant/conversation-groups";
import type { GoalLink, LinkOptions } from "@/features/assistant/memory/goal-links";
import { GOAL_AREAS, MAX_GOALS } from "@/features/assistant/memory/goals";
import { MAX_MEMORIES, type MemoryView } from "@/features/assistant/memory/memory-store";
import { MODULES, type ReadModule } from "@/features/assistant/sources";
import { useHealthConsent } from "@/features/health/health-gate";
import { plPlural } from "@/features/sport/model";
import { sourceOf, whyOff } from "./assistant-memory";
import { GoalDialog } from "./goal-dialog";
import { BTN_S, Foot, Pill, Row, RowError, Section } from "./section";
import { useMemoryChanges } from "./use-memory-changes";

type Clock = Pick<ChatClock, "timezone" | "today">;
// linked: by the id of the goal. options: only of the modules that the account has
export type GoalLinks = { linked: Record<string, GoalLink>; options: LinkOptions; weekStart: "mon" | "sun" };

const fullDate = (date: IsoDate) => date.split("-").reverse().join(".");
const money = (amount: number) => String(amount).replace(".", ",");
const ORIGINS = { settings: "wpisany w Ustawieniach", habit: "wpisany przy nawyku", project: "wpisany przy projekcie", onboarding: "z pierwszych pytań" };

function goalLine(goal: MemoryView, link: GoalLink | undefined, clock: Clock): string {
  const { area, targetAmount, targetOn, origin = "chat" } = goal;
  const label = area && GOAL_AREAS[area].linkLabel;
  const thing = link && label ? `„${link.name}”` : null;
  return [
    area && GOAL_AREAS[area].label,
    targetAmount ? (link?.balance !== undefined ? `${money(link.balance)} z ${money(targetAmount)} zł na koncie ${thing}` : `${money(targetAmount)} zł${thing ? ` na koncie ${thing}` : ""}`) : thing && `${label!.toLowerCase()} ${thing}`,
    targetOn && `do ${fullDate(targetOn)}`,
    origin === "chat" ? sourceOf(goal, clock) : ORIGINS[origin],
  ]
    .filter(Boolean)
    .join(" · ");
}

// total: of all the memories, which share one limit. allowed: null = there is no valid consent
export function AssistantGoals({ goals, links, total, isOn, allowed, clock }: { goals: MemoryView[]; links: GoalLinks; total: number; isOn: boolean; allowed: ReadModule[] | null; clock: Clock }) {
  const health = useHealthConsent();
  const { shown, live, error, forget, restore } = useMemoryChanges(goals);
  // null = a new one
  const [edited, setEdited] = React.useState<MemoryView | null | undefined>(undefined);
  // Next hides the left route with its state, and the dialog lies above it
  React.useLayoutEffect(() => () => setEdited(undefined), []);
  const isFull = live.length >= MAX_GOALS || total >= MAX_MEMORIES;

  return (
    <div id="cele" className="scroll-mt-6 border-t border-black/[.07] pt-5">
      <Section
        testId="assistant-goals-card"
        nr="08"
        title="Cele"
        description="Co chcesz osiągnąć i po co. Gdy coś nie wychodzi albo plan kłóci się z celem, asystent bierze to pod uwagę i proponuje jedną zmianę."
        meta={live.length > 0 ? `${plPlural(live.length, "cel", "cele", "celów")} z ${MAX_GOALS}` : "brak celów"}
      >
        {!isOn && <Row title="Asystent nie korzysta z celów" description={whyOff(shown.length > 0, allowed !== null, health)} />}
        <RowError>{error}</RowError>
        {[...shown].sort((a, b) => Number(b.memory.isMain ?? false) - Number(a.memory.isMain ?? false)).map((row) => {
          const { memory: goal, isForgotten } = row;
          const source = goal.area && GOAL_AREAS[goal.area].source;
          const isUnused = source && allowed && !allowed.some((key) => key === source);
          return (
            <Row
              key={goal.id}
              title={
                isForgotten ? (
                  <span className="whitespace-normal text-muted-foreground line-through">{goal.text}</span>
                ) : (
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-normal">
                    {goal.text}
                    {goal.isMain && (
                      <Pill tone="ok" dot>
                        najważniejszy
                      </Pill>
                    )}
                  </span>
                )
              }
              description={
                isForgotten ? (
                  "zapomniane · możesz cofnąć do wyjścia z Ustawień"
                ) : (
                  <span className="flex flex-col gap-0.5 whitespace-normal">
                    {goal.reason && <span className="text-[#3f3f46]">{`„${goal.reason}”`}</span>}
                    <span>{isUnused ? `nieużywany, bo asystent nie może czytać: ${MODULES[source].label}` : goalLine(goal, links.linked[goal.id], clock)}</span>
                  </span>
                )
              }
            >
              {!isForgotten && (
                <Button key="edit" variant="ghost" className="h-8 px-3 text-[13.5px]" aria-label={`Popraw: ${goal.text}`} onClick={() => setEdited(goal)}>
                  Popraw
                </Button>
              )}
              <Button key="forget" variant="outline" className={BTN_S} aria-label={`${isForgotten ? "Cofnij" : "Zapomnij"}: ${goal.text}`} onClick={() => (isForgotten ? restore([row]) : forget([row], () => forgetMemory(goal.id)))}>
                {isForgotten ? "Cofnij" : "Zapomnij"}
              </Button>
            </Row>
          );
        })}
        <Foot text={!health ? "Nowy cel dodasz po zgodzie na dane o zdrowiu" : isFull ? "Zapomnij coś, żeby dodać nowy cel" : "Najważniejszy wybierasz tylko Ty"}>
          <Button variant="outline" className={BTN_S} disabled={!health || isFull} onClick={() => setEdited(null)}>
            Dodaj cel
          </Button>
        </Foot>
      </Section>
      {edited !== undefined && <GoalDialog goal={edited ?? undefined} links={links} today={clock.today} onClose={() => setEdited(undefined)} />}
    </div>
  );
}
