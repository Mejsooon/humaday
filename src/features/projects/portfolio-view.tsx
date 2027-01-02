"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Pencil, Plus, Search } from "lucide-react";
import { toast } from "sonner";

import { useConfirm } from "@/components/controls";
import { KpiRow } from "@/components/kpi-row";
import { HEADING_BUTTON, PageHeading } from "@/components/page-heading";
import { SectionCard } from "@/components/section-card";
import { ModuleHeader } from "@/components/shell/module-header";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { viewRange, weekdayOf } from "@/features/calendar/view-range";
import { weekLabel } from "@/features/learn/model";
import { showLimit } from "@/features/plan/limits";
import { plPlural } from "@/features/sport/model";
import { SAVE_ERROR } from "@/features/sport/sport-dialog";
import { SEG, SEG_ITEM } from "@/features/sport/sport-filters";
import { formatClockTime } from "@/lib/time/timezones";
import { afterSaves } from "@/lib/saves";
import { cn } from "@/lib/utils";
import { foldText } from "@/features/pages/table-model";
import { AddProjectDialog } from "./add-project-dialog";
import { AreasDialog } from "./areas-dialog";
import { NO_ROOM, seriesLabel } from "./blocks-model";
import { deletionText, LeaveDialog } from "./leave-dialog";
import { condition, DAYS, dm, filterAreas, type Project, type ProjectsData, type ProjectStatus } from "./model";
import { portfolioKpis } from "./kpis";
import { AttentionPanel, DeadlinesPanel, type Slot } from "./portfolio-side";
import { planAttention, type SaveResult } from "./project-actions";
import { leaveQuestion, projectChange, type LeaveChoice } from "./project-change";
import { saveProject, useProjectsData } from "./project-saves";
import { COLUMNS, ProjectsBoard } from "./projects-board";
import { MENU, MENU_ITEM, ProjectsTable, type ProjectSort, type QuickChange } from "./projects-table";
import { Timeline } from "./timeline";

const ENTRANCE = "animate-[rh-rise_.6s_cubic-bezier(.16,1,.3,1)_both]";
const TABS: Record<ProjectStatus, { name: string; empty: string }> = {
  wip: { name: "Aktywne", empty: "Nie masz projektów w toku." },
  plan: { name: "Planowane", empty: "Nie masz planowanych projektów." },
  hold: { name: "Wstrzymane", empty: "Nic nie jest wstrzymane." },
  done: { name: "Zrobione", empty: "Nie masz jeszcze zrobionych projektów." },
};
const STATUSES = Object.keys(TABS) as ProjectStatus[];
const ORDER = { late: 0, risk: 1, ok: 2, all: 2, new: 3, none: 4, done: 5 };
const KEEP_ALL: LeaveChoice = { closeOpen: false, removeCalendar: false };

const blocksText = (n: number) => plPlural(n, "blok", "bloki", "bloków");

// `isVisible`: the screen shows the new status itself, so only what happened to the blocks in the Calendar is worth a
// message. "" = no message.
export function describeChange(p: Project, ch: QuickChange, d: ProjectsData, result: Pick<SaveResult, "notice">, isVisible: boolean): string {
  if (ch.kind === "delete") return "";
  const name = `„${p.title}”`;
  const { to } = ch;
  const openTasks = p.tasks.filter((t) => t.status !== "done").length;

  if (to === "wip") {
    const seriesNote = p.status === "done" || !p.plan ? "" : result.notice ? NO_ROOM : ` · bloki: ${seriesLabel(p.plan)}`;
    if (isVisible && !seriesNote) return "";
    if (p.status === "done") return `${name} wraca do W toku${openTasks ? ` · ${plPlural(openTasks, "zadanie znów otwarte", "zadania znów otwarte", "zadań znów otwartych")}` : ""}`;
    return `${p.status === "hold" ? "Wznowiono" : "Zaczynasz"} ${name}${seriesNote}`;
  }

  let outcome = "";
  if (projectChange(p, ch, d).change.blocks?.some((b) => b.op === "end")) {
    const calendarCount = p.future.filter((b) => b.origin === "calendar" || b.foreign).length;
    const removedCount = p.future.filter((b) => b.origin === "project" && !b.foreign).length + (ch.leave?.removeCalendar ? calendarCount : 0);
    const remaining = ch.leave?.removeCalendar ? 0 : calendarCount;
    const hasSeries = p.series !== null && !p.series.ended;
    if (removedCount || hasSeries) outcome += ` · usunięto ${[removedCount && blocksText(removedCount), hasSeries && "stały blok"].filter(Boolean).join(" i ")}`;
    if (remaining) outcome += ` · ${plPlural(remaining, "został", "zostały", "zostało").split(" ")[1]} ${blocksText(remaining)}`;
  }
  if (isVisible && !outcome) return "";
  if (to === "done") {
    const skipped = ch.leave?.closeOpen ? 0 : openTasks;
    const progress = p.tasks.length ? ` · ${p.tasks.length - skipped}/${p.tasks.length}` : "";
    return `Zakończono ${name}${progress}${skipped ? ` · pominięto ${skipped}` : ""}${outcome}`;
  }
  return `${to === "hold" && p.status === "wip" ? `Wstrzymano ${name}` : `${name} → ${COLUMNS[to].label}`}${outcome}`;
}

// `data`: with the changes still being saved applied on top. `question`: the question about open tasks and calendar
// blocks; a screen renders it in its own place.
export function useProjectSave(serverData: ProjectsData) {
  const router = useRouter();
  const data = useProjectsData(serverData);
  const { projects } = data;
  const [question, setQuestion] = useState<{ id: string; ch: QuickChange; target: "done" | "hold" | "plan" | "delete"; isVisible: boolean } | null>(null);
  const { confirm, confirmDialog } = useConfirm();
  const askedProject = question && projects.find((p) => p.id === question.id);
  const [planning, setPlanning] = useState(false);
  const inFlight = useRef(false);

  const change = (p: Project, ch: QuickChange, isVisible: boolean) => saveProject(p, ch, (result) => describeChange(p, ch, data, result, isVisible), router.refresh);

  return {
    data,
    pending: planning || projects.some((p) => p.saving),
    question: confirmDialog ?? (question && askedProject && (
      <LeaveDialog
        project={askedProject}
        mode={question.target}
        onCancel={() => setQuestion(null)}
        onConfirm={(leave) => {
          setQuestion(null);
          change(askedProject, { ...question.ch, leave }, question.isVisible);
        }}
      />
    )),
    // The only entry for changing the status and deleting. With a question nothing changes yet, so "Anuluj" leaves the
    // card in place.
    change: (p: Project, ch: QuickChange, isVisible = true) => {
      const target = ch.kind === "delete" ? "delete" : ch.to;
      const run = () => change(p, { ...ch, leave: KEEP_ALL }, isVisible);
      if (target !== "wip" && leaveQuestion(p, target)) setQuestion({ id: p.id, ch, target, isVisible });
      else if (target === "delete") confirm({ ...deletionText(p), confirmLabel: "Usuń projekt", onConfirm: run });
      else run();
    },
    // Not in the background: the server picks the tasks, so sending it again could plan further ones
    plan: async (p: Project, slots: Slot[]): Promise<boolean> => {
      if (inFlight.current) return false;
      inFlight.current = true;
      setPlanning(true);
      const result: SaveResult | null = await afterSaves(p.id, () => planAttention(p.id, slots)).catch(() => null);
      inFlight.current = false;
      setPlanning(false);
      if (!result?.ok) {
        if (!showLimit(result)) toast.error(result?.message ?? SAVE_ERROR);
        // The server refused, so the screen may be showing an outdated project
        if (result) router.refresh();
        return false;
      }
      const slotsText = slots.map((s) => `${DAYS[weekdayOf(s.date)]} ${dm(s.date)} ${formatClockTime(Math.floor(s.startMin / 60), s.startMin % 60, data.clock)}`);
      toast(
        `Dodano ${blocksText(slots.length)} „${p.title}”: ${slotsText.slice(0, 3).join(", ")}${slotsText.length > 3 ? ` i ${slotsText.length - 3} więcej` : ""}`,
      );
      return true;
    },
  };
}

export function PortfolioView({ data: serverData }: { data: ProjectsData }) {
  const { data, pending, question, change, plan } = useProjectSave(serverData);
  const { projects } = data;
  const [dialog, setDialog] = useState<"add" | "areas" | null>(null);

  const [selected, setSelected] = useState<string | null>(null);
  const [view, setView] = useState<"table" | "board">("table");
  const [tab, setTab] = useState<ProjectStatus>("wip");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<ProjectSort>("condition");

  // An area without projects disappears from the filter
  const area = projects.some((p) => p.areaId === selected) ? selected : null;
  const { top, rest } = filterAreas(data, area);
  const count = (id: string) => projects.filter((p) => p.areaId === id).length;

  const query = search.trim();
  const areaName = new Map(data.areas.map((a) => [a.id, a.name]));
  const inArea = projects.filter((p) => area === null || p.areaId === area);
  const rank = new Map(inArea.map((p) => [p.id, ORDER[condition(p, data.today).key]]));
  const byDue = (a: Project, b: Project) => (a.due ?? "9999").localeCompare(b.due ?? "9999");
  const byCondition = (a: Project, b: Project) => rank.get(a.id)! - rank.get(b.id)!;
  const matches = inArea
    .filter((p) => [p.title, p.repo, areaName.get(p.areaId) ?? ""].some((x) => foldText(x).includes(foldText(query))))
    .sort((a, b) => (sort === "condition" ? byCondition(a, b) || byDue(a, b) : byDue(a, b) || byCondition(a, b)));
  const rows = matches.filter((p) => p.status === tab);

  const week = weekLabel(viewRange("tydzien", data.today, data.weekStart).days.map((date) => ({ date })));
  const ofTotal = `z ${projects.length} ${projects.length === 1 ? "projektu" : "projektów"}`;
  const searchText = query ? ` · szukasz „${query}”` : "";

  return (
    <div className="flex min-w-0 flex-col">
      <ModuleHeader
        ask
        title="Projekty"
        webAction={
          <Button className="gap-1.5 shadow-none has-[>svg]:px-4" onClick={() => setDialog("add")}>
            <Plus aria-hidden="true" className="size-[15px]" />
            Dodaj projekt
          </Button>
        }
      />

      <div className="box-border flex w-full flex-col gap-6 px-8 pt-8 pb-14">
        <div className="mb-1">
          <PageHeading label={`01 · Projekty · portfel · tydz. ${week}`} title="Projekty" after="portfel" spaceBelow>
            <AttentionPanel data={data} pending={pending} onPlan={plan} />
            <DeadlinesPanel data={data} />
            <div className="flex min-w-0 items-center gap-1.5">
              <ToggleGroup type="single" aria-label="Obszar" value={area ?? "all"} onValueChange={(v) => v && setSelected(v === "all" ? null : v)} className={cn(SEG, "min-w-0")}>
                {[{ id: "all", name: "Wszystkie" }, ...top].map((a) => (
                  <ToggleGroupItem key={a.id} value={a.id} className={cn(SEG_ITEM, "min-w-0 shrink gap-1.5 text-sm")}>
                    <span className="truncate">{a.name}</span>
                    <span className="kk-12">{a.id === "all" ? projects.length : count(a.id)}</span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              {rest.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className={cn(HEADING_BUTTON, "gap-1.5")}>
                      Więcej
                      <ChevronDown aria-hidden="true" className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={6} className={cn(MENU, "w-[200px]")}>
                    {rest.map((a) => (
                      <DropdownMenuItem key={a.id} className={cn(MENU_ITEM, "justify-between")} onSelect={() => setSelected(a.id)}>
                        <span className="truncate">{a.name}</span>
                        <span className="font-mono text-xs font-normal text-[#52525b]">{count(a.id)}</span>
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              <Button variant="ghost" size="icon" aria-label="Edytuj obszary" title="Edytuj obszary" className="flex-none text-muted-foreground" onClick={() => setDialog("areas")}>
                <Pencil aria-hidden="true" className="size-3.5" />
              </Button>
            </div>
          </PageHeading>
        </div>

        <div className={cn("[animation-delay:40ms]", ENTRANCE)}>
          <KpiRow label="Odczyt portfela" items={portfolioKpis(data)} />
        </div>

        <SectionCard
          num="02"
          name="Projekty"
          meta={inArea.length}
          className={cn("@container/projects [animation-delay:80ms]", ENTRANCE)}
          side={
            <div className="flex min-w-0 items-center gap-2">
              <label className="flex h-10 w-[220px] min-w-0 items-center gap-1.5 rounded-md border border-black/10 bg-white px-2.5 text-muted-foreground shadow-xs focus-within:border-[#3f7350] focus-within:shadow-[0_0_0_3px_rgba(63,115,80,.15)]">
                <Search aria-hidden="true" className="size-3.5 flex-none" />
                <input
                  placeholder="Szukaj projektu"
                  aria-label="Szukaj projektu"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full min-w-0 border-0 bg-transparent px-0.5 text-[13px] text-[#18181b] outline-none placeholder:text-muted-foreground"
                />
              </label>
              <ToggleGroup type="single" aria-label="Widok projektów" value={view} onValueChange={(v) => v && setView(v as typeof view)} className={cn(SEG, "flex-none")}>
                <ToggleGroupItem value="table" className={SEG_ITEM}>
                  Tabela
                </ToggleGroupItem>
                <ToggleGroupItem value="board" className={SEG_ITEM}>
                  Tablica
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          }
        >
          {view === "board" ? (
            <ProjectsBoard data={data} projects={matches} onChange={change} onDrop={(p, to) => change(p, { kind: "status", to })} />
          ) : (
            <>
              <div className="flex items-center justify-between gap-3 border-b border-black/[.07] px-7 py-4">
                <Tabs value={tab} onValueChange={(v) => setTab(v as ProjectStatus)}>
                  <TabsList aria-label="Stan projektów" className="justify-start gap-0.5 rounded-[9px] bg-[#f0f0f2]">
                    {STATUSES.map((s) => (
                      <TabsTrigger
                        key={s}
                        value={s}
                        aria-controls="pj-list"
                        className="h-[34px] flex-none cursor-pointer rounded-[7px] border-0 px-3.5 py-0 text-[#52525b] data-[state=active]:shadow-[0_1px_2px_rgba(0,0,0,.08)]!"
                      >
                        {`${TABS[s].name} `}
                        <span className="ml-0.5 font-mono text-xs text-muted-foreground">{inArea.filter((p) => p.status === s).length}</span>
                      </TabsTrigger>
                    ))}
                  </TabsList>
                </Tabs>
                <span className="kk-12 truncate">
                  {"sortuj: "}
                  <b>{sort === "condition" ? "kondycja, potem termin" : "termin"}</b>
                </span>
              </div>
              <div id="pj-list" role="tabpanel" aria-label={TABS[tab].name}>
                {rows.length > 0 ? (
                  <ProjectsTable data={data} projects={rows} sort={sort} onSort={setSort} onChange={(p, ch) => change(p, ch, false)} />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 px-7 py-7 text-center">
                    <b>Nic tu nie ma</b>
                    <span className="text-[13px] leading-[18px] text-[#52525b]">{query ? `Brak projektów pasujących do „${query}”.` : TABS[tab].empty}</span>
                    {projects.length === 0 && (
                      <Button size="sm" variant="outline" className="mt-1 border-black/10 bg-white px-3.5" onClick={() => setDialog("add")}>
                        Dodaj projekt
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          <p className="m-0 border-t border-black/[.07] px-7 py-4 font-mono text-xs leading-5 text-muted-foreground">
            {view === "board"
              ? `${matches.length} ${ofTotal} · przeciągnij kartę, żeby zmienić stan${searchText}`
              : `${rows.length} ${ofTotal} · ${TABS[tab].name.toLowerCase()}${searchText} · klik w nazwę otwiera stronę projektu`}
          </p>
        </SectionCard>

        <div className={cn("[animation-delay:120ms]", ENTRANCE)}>
          <Timeline data={data} areaId={area} />
        </div>
      </div>

      {question}
      {dialog === "add" && (
        <AddProjectDialog
          data={data}
          areaId={area}
          onClose={() => setDialog(null)}
          onSaved={(p) => {
            // The new project has to be visible, also when the filter shows another area
            setTab(p.status);
            setSearch("");
            if (area !== p.areaId) setSelected(null);
          }}
        />
      )}
      {dialog === "areas" && <AreasDialog data={data} onClose={() => setDialog(null)} />}
    </div>
  );
}
