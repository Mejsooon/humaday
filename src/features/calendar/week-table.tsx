"use client";

import type { Ref } from "react";

import { SectionCard } from "@/components/section-card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { hoursText, type WeekCell, type WeekHours } from "./week-hours";

const TH = "h-10 px-1.5 text-center text-sm font-medium text-[#18181b] first:w-[200px] first:pl-6 first:text-left last:w-[150px] last:pr-6";

export function WeekTable({
  table,
  notes,
  ref,
}: {
  table: WeekHours;
  // What the hours leave out, such as "bez treningów"
  notes: string[];
  ref?: Ref<HTMLElement>;
}) {
  const empty = table.rows.length === 0;
  const future = table.days[0].state === "plan";
  const lastDay = table.days[6].day;
  const range = `${Number(table.days[0].day.slice(8))}–${Number(lastDay.slice(8))}.${lastDay.slice(5, 7)}`;
  const cellView = (c: WeekCell, state: "past" | "today" | "plan", isSum = false) => {
    if (c.plan === 0 && c.done === 0) return { v: "·", cls: "text-muted-foreground" };
    if (state === "plan") return { v: hoursText(c.plan), cls: "text-muted-foreground" };
    return { v: c.done >= c.plan ? hoursText(c.done) : `${hoursText(c.done)}/${hoursText(c.plan)}`, cls: isSum ? "font-semibold" : "" };
  };
  const row = (key: string, name: React.ReactNode, cells: WeekCell[], sum: WeekCell, isTotal = false) => (
    <TableRow key={key} className={cn("hover:bg-black/[.02]", isTotal && "border-t border-black/[.12]")}>
      <TableCell className={cn("truncate py-2 pr-1.5 pl-6 text-sm", isTotal && "pt-1.5")}>{name}</TableCell>
      {cells.map((c, i) => {
        const view = cellView(c, table.days[i].state, isTotal);
        return (
          <TableCell key={table.days[i].day} className={cn("px-1.5 py-2 text-center", isTotal && "pt-1.5")}>
            <span
              className={cn(
                "grid h-9 place-items-center rounded-[4px] font-mono text-[15px] text-[#18181b] tabular-nums",
                view.cls,
                table.days[i].state === "today" && "bg-[#f1f1ee] font-semibold",
              )}
            >
              {view.v}
            </span>
          </TableCell>
        );
      })}
      <TableCell className={cn("py-2 pr-6 pl-1.5 text-right font-mono text-[15px] whitespace-nowrap tabular-nums", isTotal && "pt-1.5")}>
        {future ? (
          hoursText(sum.plan)
        ) : (
          <>
            {hoursText(sum.done)}
            <em className="text-muted-foreground not-italic"> / {hoursText(sum.plan)}</em>
          </>
        )}
      </TableCell>
    </TableRow>
  );

  return (
    <SectionCard
      ref={ref}
      className="flex-none scroll-mb-4"
      name="Tydzień"
      meta={["godziny w blokach", range, ...notes].join(" · ")}
      side={
        !empty && (
          <span className="kk-13 flex-none">
            {!future && (
              <>
                zrobione <b>{hoursText(table.total.sum.done)} h</b> /{" "}
              </>
            )}
            plan <b>{hoursText(table.total.sum.plan)} h</b>
          </span>
        )
      }
    >
      {empty ? (
        <p className="m-0 p-6 text-sm text-[#52525b]">W tym tygodniu nie ma bloków.</p>
      ) : (
        <div className="pb-2.5">
          <Table className="table-fixed">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className={TH}>Kategoria</TableHead>
                {table.days.map((d) => (
                  <TableHead key={d.day} className={TH}>
                    {d.label}
                  </TableHead>
                ))}
                <TableHead className={cn(TH, "text-right")}>Σ</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {table.rows.map((r) =>
                row(
                  r.key,
                  <>
                    <i
                      aria-hidden="true"
                      className="mr-2 inline-block size-[9px] rounded-[3px]"
                      style={{ background: r.color }}
                    />
                    {r.name}
                  </>,
                  r.cells,
                  r.sum,
                ),
              )}
              {row("total", <><i aria-hidden="true" className="mr-2 inline-block size-[9px] rounded-[3px] bg-[#18181b]" />Razem</>, table.total.cells, table.total.sum, true)}
            </TableBody>
          </Table>
        </div>
      )}
    </SectionCard>
  );
}
