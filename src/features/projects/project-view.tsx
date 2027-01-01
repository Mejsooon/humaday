"use client";

// The milestone filter is here, because both the milestone tiles and the toggle above the tasks change it
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus } from "lucide-react";

import { KpiRow } from "@/components/kpi-row";
import { HEADING_BUTTON, PageHeading } from "@/components/page-heading";
import { SectionCard } from "@/components/section-card";
import { ModuleHeader } from "@/components/shell/module-header";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { plPlural } from "@/features/sport/model";
import { SEG, SEG_ITEM } from "@/features/sport/sport-filters";
import { afterSaves } from "@/lib/saves";
import { cn } from "@/lib/utils";
import { blockLabel } from "./blocks-model";
import { EditProjectDialog } from "./edit-project-dialog";
import { Milestones } from "./milestones";
import { condition, currentMilestone, dm, milestoneLabel, milestoneState, type Project, type ProjectsData, type Task, type TaskStatus } from "./model";
import { useProjectSave } from "./portfolio-view";
import { projectKpis } from "./kpis";
import type { SaveResult } from "./project-actions";
import { inProject, insertAt, saveVersioned, type Described } from "./project-saves";
import { ProjectPanels } from "./project-side";
import { addTask, deleteTask, saveTask, setTaskStatus, type TaskInput } from "./task-actions";
import { TaskDialog } from "./task-dialog";
import { MORE_ID, checkId, TASK_STATUS, TasksBoard } from "./tasks-board";
import { TasksList } from "./tasks-list";

const ENTRANCE = "animate-[rh-rise_.6s_cubic-bezier(.16,1,.3,1)_both]";

// An imported repo may be any text, so only http(s) and something shaped like a domain is a link, but not "next.js"
const repoUrl = (r: string) =>
  /^https?:\/\/[^\s/]\S*$/i.test(r) ? r : /^([a-z0-9-]+\.)+[a-z]{2,}(\/\S*)?$/i.test(r) && !/^[^/]+\.(js|ts|py|md|json)$/i.test(r) ? `https://${r}` : null;

// null = deleted
const withTask = (p: Project, id: string, changed: Partial<Task> | null): Project => ({ ...p, tasks: p.tasks.flatMap((x) => (x.id !== id ? x : changed ? { ...x, ...changed } : [])) });
const withNewTask = (p: Project, t: Task, index: number): Project => (p.tasks.some((x) => x.id === t.id) ? p : { ...p, tasks: insertAt(p.tasks, index, t) });

// "Zakończ projekt" clicked in the toast after leaving the page: the project page completes it when it opens
let toFinish: { id: string; at: number } | null = null;
function rememberFinish(id: string) {
  toFinish = { id, at: Date.now() };
}

// A project from loadProjects(…, id) is the only one in the data. taskId: from `?zadanie=`, the dialog of that task
// opens right away
export function ProjectView({ data: serverData, taskId = null }: { data: ProjectsData; taskId?: string | null }) {
  const router = useRouter();
  const { data, question, change } = useProjectSave(serverData);
  // A project deleted in the portfolio a moment ago is missing here until the save ends
  const p = data.projects.find((x) => x.id === serverData.projects[0].id) ?? serverData.projects[0];
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  // A deleted milestone disappears from the filter too
  const milestone = p.milestones.find((m) => m.id === selected) ?? null;
  const tasks = p.tasks.filter((t) => !milestone || t.milestoneId === milestone.id);
  const [view, setView] = useState<"board" | "list">("board");
  // The task from when the dialog opened; null = new. openCount: every opening has fresh fields, a data refresh does
  // not touch them.
  const [dialog, setDialog] = useState<{ task: Task | null; openCount: number } | null>(null);
  const open = (task: Task | null) => setDialog((o) => ({ task, openCount: (o?.openCount ?? 0) + 1 }));
  const newTaskMilestone = (milestone ?? currentMilestone(p, data.today))?.id ?? null;

  // The button in the toast and the end of a dialog save come later than they were created
  const latest = useRef({ p, dialog, visible: false });
  useEffect(() => {
    latest.current = { p, dialog, visible: true };
  });
  useEffect(() => {
    const t = latest;
    return () => void (t.current.visible = false);
  }, []);

  function finish() {
    const { p: current, visible } = latest.current;
    if (visible) return void (current.status !== "done" && change(current, { kind: "status", to: "done" }));
    rememberFinish(p.id);
    router.push(`/projekty/${p.id}`);
  }
  // The page may have opened from memory, so the question waits for refreshed data
  const [refreshing, startRefresh] = useTransition();
  // Arrives together with the refreshed data. State, not a ref: in strict mode the effect runs twice on the old data.
  const [refreshed, setRefreshed] = useState<typeof toFinish>(null);
  useEffect(() => {
    const request = toFinish;
    if (request?.id !== p.id || refreshing) return;
    // An old click after which the page did not open must not finish the project
    if (refreshed !== request && Date.now() - request.at < 15_000)
      return startRefresh(() => {
        setRefreshed(request);
        router.refresh();
      });
    toFinish = null;
    if (refreshed === request && p.status !== "done") change(p, { kind: "status", to: "done" });
  });

  // After a column change the card is created anew, so the focus has to be returned to its checkbox, after the dialog
  // closes
  const focusTarget = useRef<{ id: string; keyboard: boolean } | null>(null);
  const followCard = (id: string) => (focusTarget.current = { id, keyboard: document.activeElement?.matches(":focus-visible") ?? false });
  useEffect(() => {
    if (!focusTarget.current || dialog) return;
    const { id, keyboard } = focusTarget.current;
    focusTarget.current = null;
    // After a mouse click the page does not scroll after the card
    (document.getElementById(checkId(id)) ?? document.getElementById(MORE_ID))?.focus({ preventScroll: !keyboard });
  });

  // A dialog from the address opens once per address; an unknown task does not open it
  const [handled, setHandled] = useState<string | null>(null);
  if (handled !== taskId) {
    setHandled(taskId);
    const task = p.tasks.find((t) => t.id === taskId);
    if (task) open(task);
  }

  function closeDialog(which: typeof dialog) {
    // The save ends, and another dialog is already in place of its own
    if (latest.current.dialog !== which) return;
    setDialog(null);
    if (taskId !== null) router.replace(`/projekty/${p.id}`, { scroll: false });
  }

  function describeStatus(t: Task, after: Project): Described {
    const a = condition(after, data.today);
    if (after.status === "wip" && a.open === 0)
      return [
        `Wszystkie zadania zrobione · ${a.done}/${a.total}`,
        { label: "Zakończ projekt", onClick: finish },
      ];
    const forecastText = ` · prognoza ${a.forecast ? dm(a.forecast) : "—"}`;
    const m = after.milestones.find((x) => x.id === t.milestoneId);
    const state = m && milestoneState(after, m, data.today);
    if (m && state?.label === "zrobiony" && milestoneState(p, m, data.today).label !== "zrobiony") return [`Kamień „${m.name}” zrobiony · ${state.done}/${state.total}${forecastText}`];
    return [`„${t.title}” → ${TASK_STATUS[t.status].label} · ${a.done}/${a.total}${forecastText}`];
  }

  function changeStatus(t: Task, status: TaskStatus, byMouse = false) {
    if (t.status === status) return;
    const previousFocus = focusTarget.current;
    if (!byMouse) followCard(t.id);
    const newFocus = focusTarget.current;
    const changed = { status, doneOn: status === "done" ? data.today : null };
    const description = describeStatus({ ...t, ...changed }, withTask(p, t.id, changed));
    void saveTaskChange(t, status, changed, () => setTaskStatus(t.id, status), description).then((ok) => {
      // A rejected repeat does not rerender anything, so only the next render would take the focus
      if (!ok && focusTarget.current === newFocus) focusTarget.current = previousFocus;
    });
  }

  function saveTaskChange(t: Task, what: string, changed: Partial<Task>, action: (version: string) => Promise<SaveResult>, description: Described) {
    const previous = Object.fromEntries(Object.keys(changed).map((k) => [k, t[k as keyof Task]]));
    return saveVersioned({
      thing: t,
      what,
      change: inProject(p.id, (x) => withTask(x, t.id, changed)),
      revert: inProject(p.id, (x) => withTask(x, t.id, previous)),
      action,
      describe: () => description,
      refresh: router.refresh,
    });
  }

  function removeTask(t: Task) {
    const index = p.tasks.findIndex((x) => x.id === t.id);
    void saveVersioned({
      thing: t,
      what: "delete",
      change: inProject(p.id, (x) => withTask(x, t.id, null)),
      revert: inProject(p.id, (x) => withNewTask(x, t, index)),
      action: () => deleteTask(t.id),
      describe: () => [`Usunięto zadanie „${t.title}”`],
      refresh: router.refresh,
    });
  }

  function addNewTask(i: TaskInput, suffix = "") {
    const { block, ...fields } = i;
    const t: Task = { ...fields, id: crypto.randomUUID(), doneOn: i.status === "done" ? data.today : null, updatedAt: "", block: null, future: [] };
    const description = `Dodano „${i.title}”${suffix} · ${plPlural(p.tasks.length + 1, "zadanie", "zadania", "zadań")}${block ? ` · blok ${blockLabel(block, data.today)}` : ""}`;
    void saveVersioned({
      thing: t,
      what: "add",
      creates: true,
      change: inProject(p.id, (x) => withNewTask(x, t, x.tasks.length)),
      revert: inProject(p.id, (x) => withTask(x, t.id, null)),
      // Its milestone may still be on its way with the project
      action: () => afterSaves(p.id, () => addTask(p.id, i, t.id)),
      describe: () => [description],
      refresh: router.refresh,
    });
  }

  // The block from when the dialog opened goes together with the new one, so that the server knows whether the dialog
  // touched it
  function saveDialog(t: Task, i: TaskInput) {
    const { block, ...fields } = i;
    const seen = t.block && { date: t.block.date, startMin: t.block.startMin, endMin: t.block.endMin };
    const changed = {
      ...fields,
      doneOn: i.status !== "done" ? null : t.status === "done" ? t.doneOn : data.today,
      // A new block shows with fresh data, because only the server knows its id
      block: block && t.block && { ...t.block, ...block },
    };
    if (i.status !== t.status) followCard(t.id);
    const [text, extra] = i.status === t.status ? [`Zapisano „${i.title}”`] : describeStatus({ ...t, ...changed }, withTask(p, t.id, changed));
    const blockText =
      block && (!seen || blockLabel(block, data.today) !== blockLabel(seen, data.today))
        ? ` · blok ${blockLabel(block, data.today)}`
        : t.block && !block
          ? // A block that is not the task's own stays, only the task leaves it
            t.block.own ? " · blok zdjęty z Kalendarza" : " · zadanie zdjęte z bloku"
          : "";
    void saveTaskChange(t, `dialog ${JSON.stringify(i)}`, changed, (version) => afterSaves(p.id, () => saveTask(t.id, i, { updatedAt: version, block: seen })), [text + blockText, extra]);
  }

  const actions = { onStatus: (t: Task, to: TaskStatus) => changeStatus(t, to), onOpen: open, onDelete: removeTask };

  const c = condition(p, data.today);
  const repoHref = repoUrl(p.repo);
  // The dialog keeps the project version from its opening, so during a save it would be outdated at once
  const edit = p.saving ? undefined : () => setEditing(true);

  return (
    <div className="flex min-w-0 flex-col">
      <ModuleHeader
        ask
        title={p.title}
        webParent="Projekty"
        webParentHref="/projekty"
        webAction={
          <Button className="gap-1.5 shadow-none has-[>svg]:px-4" onClick={() => open(null)}>
            <Plus aria-hidden="true" className="size-[15px]" />
            Dodaj zadanie
          </Button>
        }
      />

      <div className="box-border flex w-full flex-col gap-6 px-8 pt-8 pb-14">
        <div className="mb-1">
          <PageHeading
            label={
              <>
                {`01 · Projekty · ${data.areas.find((a) => a.id === p.areaId)?.name ?? "—"}`}
                {p.repo && " · "}
                {repoHref ? (
                  <a href={repoHref} target="_blank" rel="noopener noreferrer" className="rounded-sm text-inherit no-underline underline-offset-3 outline-none hover:text-[#18181b] hover:underline focus-visible:shadow-focus">
                    {p.repo}
                  </a>
                ) : (
                  <span>{p.repo}</span>
                )}
              </>
            }
            title={p.title}
            after="projekt"
            spaceBelow
          >
            <ProjectPanels data={data} project={p} onEdit={edit} />
            {c.key === "all" && (
              <Button className="px-4 shadow-none" onClick={() => change(p, { kind: "status", to: "done" })}>
                Zakończ projekt
              </Button>
            )}
            <Button variant="outline" aria-haspopup="dialog" disabled={!edit} className={HEADING_BUTTON} onClick={edit}>
              <Pencil aria-hidden="true" className="size-[15px]" />
              Edytuj
            </Button>
          </PageHeading>
        </div>

        <div className={cn("[animation-delay:40ms]", ENTRANCE)}>
          <KpiRow label="Odczyt projektu" items={projectKpis(p, data)} />
        </div>

        <Milestones data={data} project={p} selected={milestone?.id ?? null} onSelect={setSelected} onEdit={edit} />

        <SectionCard
          num="03"
          name="Zadania"
          meta={tasks.length}
          // Many milestones wrap under the title instead of being cut off
          className={cn("[animation-delay:120ms] [&>div:first-child]:flex-wrap", ENTRANCE)}
          side={
            <div className="flex min-w-0 items-center gap-2">
              {p.milestones.length > 0 && (
                <ToggleGroup type="single" aria-label="Filtr kamienia milowego" value={milestone?.id ?? "all"} onValueChange={(v) => v && setSelected(v === "all" ? null : v)} className={cn(SEG, "min-w-0")}>
                  {[{ id: "all", name: "Wszystkie", label: "Wszystkie" }, ...p.milestones.map((m) => ({ ...m, label: milestoneLabel(m, p.milestones) }))].map((m) => (
                    <ToggleGroupItem key={m.id} value={m.id} title={m.name} className={cn(SEG_ITEM, m.id !== "all" && "min-w-0 shrink")}>
                      <span className="truncate">{m.label}</span>
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              )}
              <ToggleGroup type="single" aria-label="Widok zadań" value={view} onValueChange={(v) => v && setView(v as typeof view)} className={cn(SEG, "flex-none")}>
                <ToggleGroupItem value="board" className={SEG_ITEM}>
                  Tablica
                </ToggleGroupItem>
                <ToggleGroupItem value="list" className={SEG_ITEM}>
                  Lista
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          }
        >
              {view === "board" ? (
                <TasksBoard
                  project={p}
                  tasks={tasks}
                  today={data.today}
                  {...actions}
                  onDrop={(t, to) => changeStatus(t, to, true)}
                  onAdd={(title, status) => {
                    const m = p.milestones.find((x) => x.id === newTaskMilestone);
                    addNewTask({ title, milestoneId: newTaskMilestone, status, priority: "mid", due: null, note: "", block: null }, m ? ` · ${milestoneLabel(m, p.milestones)}` : "");
                  }}
                />
              ) : (
                <TasksList project={p} milestone={milestone} today={data.today} {...actions} />
              )}
              <p className="m-0 border-t border-black/[.07] px-7 py-4 font-mono text-xs leading-5 text-muted-foreground">
                {`${milestone ? milestone.name : "wszystkie kamienie"} · ${tasks.filter((t) => t.status === "done").length}/${tasks.length} zrobione · ${
                  view === "board" ? "przeciągnij kartę albo użyj menu „…” → Przenieś do" : "odhacz zadanie albo zmień status w menu „…”"
                }`}
              </p>
        </SectionCard>
      </div>

      {question}
      {dialog && (
        <TaskDialog
          key={dialog.openCount}
          project={p}
          task={dialog.task}
          data={data}
          milestoneId={newTaskMilestone}
          onSave={(i) => (dialog.task ? saveDialog(dialog.task, i) : addNewTask(i))}
          onDelete={(t) => {
            closeDialog(dialog);
            removeTask(t);
          }}
          onClose={() => closeDialog(dialog)}
        />
      )}
      {editing && <EditProjectDialog project={p} data={data} onClose={() => setEditing(false)} />}
    </div>
  );
}
