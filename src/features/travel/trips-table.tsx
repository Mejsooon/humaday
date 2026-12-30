"use client";

import type { CSSProperties } from "react";
import Link from "next/link";
import { Ellipsis } from "lucide-react";

import { SectionCard } from "@/components/section-card";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LINK } from "@/features/learn/courses-side";
import { MENU, MENU_ITEM } from "@/features/projects/projects-table";
import { plPlural } from "@/features/sport/model";
import { cn } from "@/lib/utils";
import { amountText, nightsText, termText, tileDays, yearMonths, type SplitTrips } from "./list-model";
import { dayText, rangeLong, tripMoney, whenText, type TripSummary } from "./model";
import { ENTRANCE, FOOT } from "./trip-ui";

export type TripTab = "up" | "past" | "all";

const TH =
  "h-12 border-b border-black/[.07] bg-[#fafafa] px-4 text-left font-mono text-xs font-medium tracking-[.07em] whitespace-nowrap text-muted-foreground uppercase first:pl-7 last:pr-5";
const TD = "h-[84px] border-t border-black/[.07] px-4 py-0 group-first/row:border-t-0 first:pl-7 last:pr-4 last:pl-0";
const barWidth = (value: number, budget: number) => `${Math.max(0, Math.min(100, (value / budget) * 100))}%`;
const VALUE = "block truncate text-sm leading-5 tabular-nums";
const CAPTION = "block truncate text-[13px] leading-[18px] text-muted-foreground";

export function TripsTable({
  split,
  today,
  currency,
  tab,
  onTab,
  selected,
  onPick,
  onSelect,
  onDelete,
  onAdd,
}: {
  split: SplitTrips;
  today: string;
  currency: string;
  tab: TripTab;
  onTab: (t: TripTab) => void;
  selected: string | null;
  // Selects the trip and shows the tab it is in
  onPick: (t: TripSummary) => void;
  onSelect: (t: TripSummary) => void;
  onDelete: (t: TripSummary) => void;
  onAdd: () => void;
}) {
  const { all, up, past } = split;
  const rows = tab === "up" ? up : tab === "past" ? [...past].reverse() : all;

  return (
    <SectionCard
      num="04"
      name="Wyjazdy"
      meta={rows.length}
      side={
        <Tabs value={tab} onValueChange={(v) => onTab(v as TripTab)}>
          <TabsList aria-label="Które wyjazdy" className="justify-start gap-0.5 rounded-[9px] bg-[#f0f0f2]">
            {(
              [
                ["up", "Nadchodzące", up.length],
                ["past", "Minione", past.length],
                ["all", "Wszystkie", all.length],
              ] as const
            ).map(([k, label, n]) => (
              <TabsTrigger
                key={k}
                value={k}
                aria-controls="tr-list"
                className="h-[34px] flex-none cursor-pointer rounded-[7px] border-0 px-3.5 py-0 text-[#52525b] data-[state=active]:shadow-[0_1px_2px_rgba(0,0,0,.08)]!"
              >
                {`${label} `}
                <span className="ml-0.5 font-mono text-xs text-muted-foreground">{n}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      }
      className={cn(ENTRANCE, "[animation-delay:120ms]")}
    >
      <div role="group" aria-label="Wyjazdy w miesiącach" className="grid grid-cols-12 gap-1 border-b border-black/[.07] px-7 pt-6 pb-7 min-[1440px]:gap-1.5">
        {yearMonths(all, today).map((m) => (
          <div
            key={m.label}
            className={cn("flex min-h-[108px] min-w-0 flex-col gap-2 rounded-[8px] border border-black/[.07] px-1 pt-3 pb-1.5 min-[1440px]:px-1.5", m.state === "past" && "bg-[#fafaf8]", m.state === "now" && "border-[#cfe3d5] bg-[#eef5f0]")}
          >
            <span className={cn("px-0.5 font-mono text-xs leading-4 whitespace-nowrap uppercase", m.state === "past" ? "text-muted-foreground" : m.state === "now" ? "font-medium text-[#2f5239]" : "text-[#52525b]")}>{m.label}</span>
            {m.state === "now" && <span className="px-0.5 text-xs leading-4 whitespace-nowrap text-[#2f5239]">{`dziś ${dayText(today).split(" ")[1]}`}</span>}
            {m.trips.map((t) => {
              const label = `Wybierz wyjazd: ${t.trip.title}, ${termText(t)}`;
              return (
                <button
                  key={t.trip.id}
                  type="button"
                  aria-pressed={selected === t.trip.id}
                  aria-label={label}
                  title={label}
                  onClick={() => onPick(t)}
                  style={{ background: t.trip.color }}
                  className="flex w-full min-w-0 cursor-pointer flex-col rounded-[6px] border-0 px-[5px] py-[9px] text-left text-white outline-none min-[1440px]:px-[7px] hover:brightness-[.94] focus-visible:shadow-[0_0_0_2px_#fff,0_0_0_4px_#18181b] aria-pressed:shadow-[0_0_0_2px_#fff,0_0_0_4px_#18181b]"
                >
                  <b className="max-w-full truncate text-[13px] leading-[17px] font-semibold">{t.trip.title}</b>
                  <small className="max-w-full truncate text-xs leading-4">{tileDays(t)}</small>
                </button>
              );
            })}
          </div>
        ))}
      </div>

      <div id="tr-list" role="tabpanel" aria-label="Wyjazdy" className="overflow-x-auto">
        {rows.length > 0 ? (
          <table className="w-full min-w-[960px] table-fixed border-collapse text-sm">
            <thead>
              <tr>
                <th scope="col" className={TH}>
                  Wyjazd
                </th>
                <th scope="col" className={cn(TH, "w-[200px] min-[1440px]:w-[230px] min-[1600px]:w-[18%]")}>
                  Termin
                </th>
                <th scope="col" className={cn(TH, "w-[140px] min-[1600px]:w-[12%]")}>
                  Do wyjazdu
                </th>
                <th scope="col" className={cn(TH, "w-[250px] min-[1440px]:w-[300px] min-[1600px]:w-[26%]")}>
                  Budżet
                </th>
                <th scope="col" className={cn(TH, "w-[150px] text-right min-[1440px]:w-[170px] min-[1600px]:w-[14%]")}>
                  Do opłacenia
                </th>
                <th scope="col" className={cn(TH, "w-[68px] pl-0")}>
                  <span className="sr-only">Menu</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const { trip, money } = t;
                const isSelected = selected === trip.id;
                const isPast = t.state === "past";
                const left = tripMoney(Math.abs(money.left), currency);
                return (
                  // A click on the row selects the trip on the map; the keyboard uses the months above and the markers
                  <tr
                    key={trip.id}
                    onClick={() => onSelect(t)}
                    style={{ "--tc": trip.color } as CSSProperties}
                    className={cn("group/row cursor-pointer", isSelected ? "bg-[#f7f7f5]" : "hover:bg-[#fcfcfb]")}
                  >
                    <td className={cn(TD, isSelected && "shadow-[inset_3px_0_0_var(--tc)]")}>
                      <div className="flex min-w-0 items-center gap-3.5">
                        <span className={cn("grid size-10 flex-none place-items-center rounded-[6px] bg-(--tc) font-mono text-xs font-semibold tracking-[.04em] text-white", isPast && "opacity-85")}>{t.code}</span>
                        <span className="flex min-w-0 flex-col">
                          <Link
                            href={`/podroze/${trip.id}`}
                            title={`Otwórz wyjazd: ${trip.title}`}
                            onClick={(e) => e.stopPropagation()}
                            className="truncate rounded-sm text-[15px] leading-[22px] font-semibold text-[#18181b] no-underline underline-offset-3 outline-none hover:underline focus-visible:shadow-focus"
                          >
                            {trip.title}
                          </Link>
                          <small className={CAPTION}>{trip.country || "—"}</small>
                        </span>
                      </div>
                    </td>
                    <td className={TD}>
                      <span title={rangeLong(trip.start, trip.end)} className={VALUE}>{rangeLong(trip.start, trip.end)}</span>
                      <small className={CAPTION}>{`${nightsText(t.nights)} · ${plPlural(trip.people, "osoba", "osoby", "osób")}`}</small>
                    </td>
                    <td className={TD}>
                      <span className={cn(VALUE, isPast ? "text-muted-foreground" : "font-semibold")}>{isPast ? `${plPlural(-t.daysTo - t.nights, "dzień", "dni", "dni")} temu` : whenText(trip, today)}</span>
                    </td>
                    <td className={TD}>
                      <span className="mb-2 flex items-baseline justify-between gap-3">
                        <span className={VALUE}>{`${amountText(money.total)} z ${tripMoney(trip.budget, currency)}`}</span>
                        <small className={cn(CAPTION, "flex-none", money.left < 0 && "text-[#b42318]")}>{money.left < 0 ? `ponad o ${left}` : `${isPast ? "zostało" : "wolne"} ${left}`}</small>
                      </span>
                      <span aria-hidden="true" className="relative block h-2 overflow-hidden rounded-full bg-black/[.06]">
                        <i className="absolute inset-y-0 left-0 rounded-full bg-(--tc) opacity-35" style={{ width: barWidth(money.total, trip.budget) }} />
                        <i className="absolute inset-y-0 left-0 rounded-full bg-(--tc)" style={{ width: barWidth(money.paid, trip.budget) }} />
                      </span>
                    </td>
                    <td className={cn(TD, "text-right")}>
                      <span className={cn(VALUE, money.due ? "font-semibold" : "text-muted-foreground")}>{!t.bookings.length ? "Brak rezerwacji" : money.due ? tripMoney(money.due, currency) : "Opłacone"}</span>
                    </td>
                    <td className={TD} onClick={(e) => e.stopPropagation()}>
                      <span className="flex justify-end">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button data-remove={trip.id} variant="ghost" size="icon" aria-label={`Więcej: ${trip.title}`} className="rounded-md text-[#18181b]">
                              <Ellipsis aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" sideOffset={6} className={cn(MENU, "w-[200px]")}>
                            <DropdownMenuItem asChild className={MENU_ITEM}>
                              <Link href={`/podroze/${trip.id}`}>Otwórz wyjazd</Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem asChild className={MENU_ITEM}>
                              <Link href={`/kalendarz?widok=tydzien&data=${trip.start}`}>Pokaż w Kalendarzu</Link>
                            </DropdownMenuItem>
                            <DropdownMenuItem className={cn(MENU_ITEM, "text-[#b42318] focus:text-[#b42318]")} onSelect={() => onDelete(t)}>
                              Usuń wyjazd
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <p className="m-0 px-7 py-11 text-center text-[13px] leading-5 text-muted-foreground">Brak wyjazdów w tym widoku.</p>
        )}
      </div>
      <p className={FOOT}>
        {`${plPlural(rows.length, "wyjazd", "wyjazdy", "wyjazdów")} · ${nightsText(rows.reduce((a, t) => a + t.nights, 0))} · budżet ${tripMoney(rows.reduce((a, t) => a + t.trip.budget, 0), currency)}`}
        <button type="button" className={cn(LINK, "ml-auto")} onClick={onAdd}>
          Nowy wyjazd →
        </button>
      </p>
    </SectionCard>
  );
}
