"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { HEADING_PANEL_LINK, HeadingPanel, HeadingPanelButton } from "@/components/page-heading";
import { saveCalendarSettings } from "@/features/calendar/settings-actions";
import { updateField } from "@/features/pages/actions";
import { plPlural } from "@/features/sport/model";
import { SAVE_ERROR, SwitchRow } from "@/features/sport/sport-dialog";
import { monthNameOf } from "@/features/sport/stats-model";
import { useOptimisticState } from "@/lib/use-optimistic-state";
import { cn } from "@/lib/utils";
import { dayMonth, formatMoney, inDays, type MoneyData } from "./model";
import { setTodayRenewals } from "./subscription-actions";
import { SUB_KINDS, subscriptionFields, subsTotals, upcomingRenewals, type Subscription } from "./subscriptions";

const NUMBER = "text-right font-mono text-sm font-medium whitespace-nowrap";

// The heading of these blocks is wider than the shared 20 px, like their content
const PANEL = "w-[440px]";

// The blocks under the buttons beside the title of Subscriptions: "Najbliższe", "Kalendarz" and "Wniosek" (CMMoneySubs)
export function SubsPanels({
  data,
  onPause,
  onShowClouds,
}: {
  data: MoneyData;
  onPause: (s: Subscription) => void;
  onShowClouds: () => void;
}) {
  const money = (cents: number) => formatMoney(cents, data.currency);
  const [{ showRenewals: inCalendar, todayRenewals: onToday }, show] = useOptimisticState(data, (state, change: Partial<MoneyData>) => ({ ...state, ...change }));
  // Showing renewals can take two requests, so a quick second click waits for both
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  async function flip(change: Partial<MoneyData>, action: () => Promise<{ ok: true } | { ok: false; message: string }>, text?: string) {
    const settle = show(change);
    const saving = queue.current.then(() => action().catch(() => null));
    queue.current = saving;
    const result = await saving;
    settle(result?.ok === true);
    if (!result?.ok) toast.error(result?.message ?? SAVE_ERROR);
    else if (text) toast(text);
  }

  const upcoming = upcomingRenewals(data.subs.subs, data.today);
  const upcomingSum = money(upcoming.reduce((a, o) => a + (o.sub.price ?? 0), 0));

  // Without a price it is unknown which cloud is cheaper; yearly ones are converted to a month
  const clouds = data.subs.subs
    .filter((s) => s.active && s.price !== null && s.kind.label === "Chmura")
    .map((sub) => ({ sub, monthly: subsTotals([sub]).monthly }));
  const cheapestFirst = [...clouds].sort((a, b) => a.monthly - b.monthly);
  const cheapest = cheapestFirst[0]?.sub;
  const dearest = cheapestFirst.at(-1);
  const insightReady = clouds.length >= 2;
  // "Wstrzymaj" leaves one cloud: the button that had focus becomes disabled, so focus stays beside it
  const wasReady = useRef(insightReady);
  useEffect(() => {
    if (wasReady.current && !insightReady && document.activeElement === document.body)
      document.querySelector<HTMLElement>("[data-heading-buttons]")?.focus();
    wasReady.current = insightReady;
  }, [insightReady]);

  return (
    <>
      <HeadingPanel
        label="Najbliższe"
        count={upcoming.length}
        emptyReason={upcoming.length > 0 ? undefined : "Brak odnowień w ciągu 30 dni"}
        title={<b>Najbliższe 30 dni</b>}
        side={<span className="kk-12 tracking-normal whitespace-nowrap">{`razem ${upcomingSum}`}</span>}
        className={PANEL}
        ask={{ detail: upcoming.map(({ sub, date }) => `${sub.name} ${dayMonth(date)} ${money(sub.price ?? 0)}`).join(", ") }}
      >
        <ol className="m-0 flex max-h-[min(600px,70vh)] list-none flex-col gap-1.5 overflow-y-auto px-4 pt-3 pb-[18px]">
          {upcoming.map(({ sub, date, days }) => (
            <li key={`${sub.rowId} ${date}`} className="grid h-14 grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-2.5 rounded-md px-2 hover:bg-[#fafafa]">
              <span
                className={cn(
                  "flex flex-col items-center rounded-[3px] border border-black/[.07] py-1 font-mono leading-none",
                  days <= 7 && "border-[#ecd77d] bg-[#fffbea]",
                )}
              >
                <small className="text-xs tracking-[.04em] text-muted-foreground uppercase">{monthNameOf(date).slice(0, 3)}</small>
                <b className="mt-0.5 text-[15px] font-medium">{Number(date.slice(8))}</b>
              </span>
              <span className="flex min-w-0 flex-col">
                <b className="truncate text-sm leading-5 font-medium" title={sub.name}>
                  {sub.name}
                </b>
                <span className="truncate text-[13px] leading-[18px] text-[#52525b]">{`${inDays(days)}${sub.cycle === "year" ? " · roczna" : ""}`}</span>
              </span>
              <b className={NUMBER}>{money(sub.price ?? 0)}</b>
            </li>
          ))}
        </ol>
      </HeadingPanel>

      <HeadingPanel
        label="Kalendarz"
        title={<b>Kalendarz</b>}
        side={
          <Link href="/kalendarz" className={cn(HEADING_PANEL_LINK, "font-sans text-[13px] tracking-normal normal-case")}>
            Podgląd w kalendarzu
          </Link>
        }
        className={PANEL}
        ask={{ detail: `odnowienia w kalendarzu: ${inCalendar ? "tak" : "nie"}, odnowienia na Dziś: ${onToday ? "tak" : "nie"}` }}
      >
        <div className="px-4 pt-3 pb-[18px] [&_label]:rounded-md [&_label]:border-0 [&_label]:p-3">
          <SwitchRow
            label="Odnowienia w kalendarzu"
            hint={inCalendar ? "w dniu płatności" : "ukryte, lista zostaje tutaj"}
            checked={inCalendar}
            onChange={(v) =>
              void flip(
                { showRenewals: v },
                async () => {
                  // A field hidden by the old column menu hides renewals and switches off notifications despite the
                  // profile setting
                  const field = subscriptionFields(data.subs.fields).renewalField;
                  if (v && field?.config.show_in_calendar === false) {
                    const fieldResult = await updateField(field.id, { config: { ...field.config, show_in_calendar: true } });
                    if (!fieldResult.ok) return fieldResult;
                  }
                  return saveCalendarSettings({ showRenewals: v });
                },
                v ? "Odnowienia wróciły do kalendarza" : "Odnowienia ukryte w kalendarzu",
              )
            }
          />
          <SwitchRow
            label="Odnowienia na ekranie Dziś"
            hint="w przycisku „Odnowienia” dzień przed płatnością i w jej dniu"
            checked={onToday}
            onChange={(v) => void flip({ todayRenewals: v }, () => setTodayRenewals(v))}
          />
        </div>
      </HeadingPanel>

      <HeadingPanel
        label="Wniosek"
        emptyReason={clouds.length >= 2 && cheapest && dearest ? undefined : "Pojawi się, gdy będziesz mieć co najmniej dwie aktywne chmury z ceną"}
        title={
          <>
            <b>Wniosek</b> · {clouds.length === 2 ? "dwie chmury" : plPlural(clouds.length, "chmura", "chmury", "chmur")}
          </>
        }
        className={PANEL}
        ask={{ detail: clouds.map(({ sub, monthly }) => `${sub.name} ${money(monthly)} miesięcznie`).join(", ") }}
      >
        {cheapest && dearest && (
          <>
            <ul className="m-0 list-none px-6 pt-3">
              {clouds.map(({ sub, monthly }) => (
                <li key={sub.rowId} className="grid h-[38px] grid-cols-[118px_minmax(0,1fr)_minmax(72px,auto)] items-center gap-3 text-sm">
                  <span className="truncate" title={sub.name}>
                    {sub.name}
                  </span>
                  <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-black/[.06]">
                    <i className="block h-full rounded-full" style={{ width: `${(monthly / Math.max(1, dearest.monthly)) * 100}%`, background: SUB_KINDS.Chmura.dot }} />
                  </span>
                  <b className={NUMBER}>{money(monthly)}</b>
                </li>
              ))}
            </ul>
            <p className="mx-6 mt-3 mb-0 text-sm leading-5 break-words text-[#3f3f46]">
              {`${clouds.length === 2 ? "Dwie chmury" : "Te chmury"} kosztują razem ${money(subsTotals(clouds.map((c) => c.sub)).monthly)} miesięcznie. ${dearest.sub.name} pewnie wystarczy, ${cheapest.name} możesz wstrzymać${
                cheapest.next ? ` przed odnowieniem ${dayMonth(cheapest.next)}` : ""
              }.`}
            </p>
            <div className="flex flex-wrap items-center gap-2 px-6 pt-5 pb-6">
              <HeadingPanelButton size="sm" className="max-w-full" onClick={() => onPause(cheapest)}>
                <span className="truncate">{`Wstrzymaj ${cheapest.name}`}</span>
              </HeadingPanelButton>
              <HeadingPanelButton size="sm" variant="ghost" onClick={onShowClouds}>
                Pokaż w tabeli
              </HeadingPanelButton>
            </div>
          </>
        )}
      </HeadingPanel>
    </>
  );
}
