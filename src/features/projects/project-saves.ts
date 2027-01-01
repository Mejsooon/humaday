// Saves of projects, their tasks and areas: a change shows at once and the save runs in the background
import { toast } from "sonner";

import { SAVE_ERROR } from "@/features/pages/messages";
import type { ActionResult } from "@/lib/action-result";
import { afterSaves, save, savedToast, useSaves } from "@/lib/saves";
import type { Json } from "@/types/database";
import { deleteArea, saveArea, undoDeleteArea } from "./area-actions";
import type { Area, Project, ProjectsData } from "./model";
import { changeProject, undoProject, type SaveResult } from "./project-actions";
import { afterChange, type ProjectChange } from "./project-change";

const SCOPE = "projects";
type Change = (d: ProjectsData) => ProjectsData;
export type Described = [text: string, extra?: { label: string; onClick: () => void }];

export const useProjectsData = (server: ProjectsData) => useSaves(SCOPE, server, server);

export const insertAt = <T,>(list: T[], index: number, item: T) => [...list.slice(0, index), item, ...list.slice(index)];

export const inProject =
  (id: string, change: (p: Project) => Project | null): Change =>
  (d) => ({ ...d, projects: d.projects.flatMap((p) => (p.id === id ? (change(p) ?? []) : p)) });

// Which version of a project or task our own save turned into which. The screen may still have the older one, and the
// server refuses a save made on any version but the newest.
const versions = new Map<string, string>();
function newest(id: string, version: string) {
  for (let next = versions.get(`${id} ${version}`); next !== undefined; next = versions.get(`${id} ${version}`)) version = next;
  return version;
}
function follow(id: string, from: string, to: string) {
  if (from === to) return;
  // Undo brings an older version back, and it must not lead to the undone one
  versions.delete(`${id} ${to}`);
  versions.set(`${id} ${from}`, to);
}
// The area whose removal moves this project: that changes the version of the project
const movedBy = new Map<string, string>();
export const clearVersions = () => {
  versions.clear();
  movedBy.clear();
};

async function sendVersioned(id: string, seen: string, action: (version: string) => Promise<SaveResult>) {
  const area = movedBy.get(id);
  if (area) await afterSaves(area, async () => ({ ok: true }));
  const from = newest(id, seen);
  const result = await action(from);
  if (result.ok && result.updatedAt) follow(id, from, result.updatedAt);
  return { ...result, from };
}

const saveUndo = (id: string, change: Change, send: () => Promise<ActionResult>) => void save({ scope: SCOPE, key: id, change, send });

function offerUndo(id: string, { undo, updatedAt, from }: SaveResult & { from?: string }, revert: Change, [text, extra]: Described) {
  const undoIt =
    undo === undefined
      ? undefined
      : () =>
          saveUndo(id, revert, async () => {
            const result = await undoProject(undo);
            if (result.ok && updatedAt && from) follow(id, updatedAt, from);
            return result;
          });
  if (extra) toast(text, { action: extra, cancel: undoIt && { label: "Cofnij", onClick: undoIt } });
  else savedToast(text, undoIt);
}

// What is being saved now, by the id of its project or task
const running = new Map<string, string>();

// `thing`: a project or a task. `refresh`: for when the screen may be outdated. false = not saved by the first try.
export function saveVersioned({
  thing: { id, updatedAt },
  what,
  creates,
  change,
  revert,
  action,
  describe,
  refresh,
}: {
  thing: { id: string; updatedAt: string };
  what: string;
  creates?: boolean;
  change: Change;
  revert: Change;
  action: (version: string) => Promise<SaveResult>;
  describe: (result: SaveResult) => Described;
  refresh: () => void;
}): Promise<boolean> {
  // A second click on the same thing, e.g. in a closing menu
  if (running.get(id) === what) return Promise.resolve(false);
  running.set(id, what);
  const saving = save({
    scope: SCOPE,
    key: id,
    creates,
    change,
    send: async () => {
      const result = await sendVersioned(id, updatedAt, action);
      if (!result.ok && result.message !== SAVE_ERROR) refresh();
      return result;
    },
    onSaved: (result) => {
      // Nothing was left to save, so the server did not send fresh data
      if (result.undo === undefined) refresh();
      offerUndo(id, result, revert, describe(result));
    },
  });
  void saving.then(() => running.get(id) === what && running.delete(id));
  return saving;
}

const sendChange = (id: string, ch: ProjectChange, ...acceptLost: [number?]) => (version: string) => {
  const send = () => changeProject(id, ch, version, ...acceptLost);
  // The area may have been added a moment ago
  return ch.kind === "edit" ? afterSaves(ch.values.areaId, send) : send();
};

// Tasks changed in the meantime stay, unless the change itself closed them
function putBack(data: ProjectsData, before: Project, ch: ProjectChange): Change {
  const index = data.projects.findIndex((p) => p.id === before.id);
  return (d) => {
    const now = d.projects.find((p) => p.id === before.id);
    const restored: Project = { ...before, saving: true, ...(now && !ch.leave?.closeOpen && { tasks: now.tasks }) };
    return now ? inProject(before.id, () => restored)(d) : { ...d, projects: insertAt(d.projects, index, restored) };
  };
}

export function saveProject(data: ProjectsData, p: Project, ch: ProjectChange, describe: (result: SaveResult) => string, refresh: () => void) {
  const send = sendChange(p.id, ch);
  void saveVersioned({
    thing: p,
    what: JSON.stringify(ch),
    change: (d) =>
      inProject(p.id, (x) => {
        const after = afterChange(x, ch, d);
        return after && { ...after, saving: true };
      })(d),
    revert: putBack(data, p, ch),
    action: async (version) => {
      const result = await send(version);
      // The question about tasks from outside the project belongs to the edit dialog
      return !result.ok && "confirmLost" in result && result.confirmLost ? { ...result, message: `${result.message} Zmień to w „Edytuj”.` } : result;
    },
    describe: (result) => [describe(result)],
    refresh,
  });
}

// For an edit the server may answer with a question (`confirmLost`): the dialog waits for the answer
export async function saveProjectNow(data: ProjectsData, p: Project, ch: ProjectChange, describe: (result: SaveResult) => string, acceptLost: number): Promise<SaveResult> {
  const result = await afterSaves(p.id, () => sendVersioned(p.id, p.updatedAt, sendChange(p.id, ch, acceptLost)));
  if (result.ok) offerUndo(p.id, result, putBack(data, p, ch), [describe(result)]);
  return result;
}

export const undoNewProject = (id: string, send: () => Promise<ActionResult>) => saveUndo(id, inProject(id, () => null), send);
export const undoPlan = (id: string, undo: Json) => saveUndo(id, (d) => d, () => undoProject(undo));

const nameArea =
  ({ id, name }: Area): Change =>
  (d) => ({ ...d, areas: d.areas.map((a) => (a.id === id ? { ...a, name } : a)) });
const withoutArea =
  (id: string): Change =>
  (d) => ({ ...d, areas: d.areas.filter((a) => a.id !== id) });

// Returns the id, known before the save. Without `text` there is no message about success.
export function saveNewArea(name: string, text?: string): string {
  const id = crypto.randomUUID();
  void save({
    scope: SCOPE,
    key: id,
    creates: true,
    change: (d: ProjectsData) => (d.areas.some((a) => a.id === id) ? d : { ...d, areas: [...d.areas, { id, name }] }),
    send: () => saveArea({ id: null, name }, id),
    onSaved: () => text && savedToast(text, () => saveUndo(id, withoutArea(id), () => deleteArea(id, null))),
  });
  return id;
}

export function renameArea(before: Area, name: string, text: string) {
  const { id } = before;
  void save({
    scope: SCOPE,
    key: id,
    change: nameArea({ id, name }),
    send: () => saveArea({ id, name }),
    onSaved: () => savedToast(text, () => saveUndo(id, nameArea(before), () => saveArea({ id, name: before.name }))),
  });
}

export function removeArea(data: ProjectsData, area: Area, to: Area | null, text: string) {
  const { id } = area;
  const index = data.areas.findIndex((a) => a.id === id);
  const moved = new Set(data.projects.filter((p) => p.areaId === id).map((p) => p.id));
  const move = (d: ProjectsData, areaId: string) => d.projects.map((p) => (moved.has(p.id) ? { ...p, areaId } : p));
  const remove = () => deleteArea(id, to?.id ?? null);
  moved.forEach((projectId) => movedBy.set(projectId, id));
  void save({
    scope: SCOPE,
    key: id,
    change: (d: ProjectsData) => ({ ...withoutArea(id)(d), projects: to ? move(d, to.id) : d.projects }),
    send: () => (to ? afterSaves(to.id, remove) : remove()),
    onSaved: (result) => {
      const undo = "undo" in result ? result.undo : undefined;
      if (undo === undefined) return savedToast(text);
      // Moving a project to another area changes its version
      const { projects = [] } = undo as { projects?: { id: string; old_at: string; new_at: string }[] };
      projects.forEach((p) => follow(p.id, p.old_at, p.new_at));
      savedToast(text, () =>
        saveUndo(
          id,
          (d) => (d.areas.some((a) => a.id === id) ? d : { ...d, areas: insertAt(d.areas, index, area), projects: move(d, id) }),
          async () => {
            const restored = await undoDeleteArea(undo);
            if (restored.ok) projects.forEach((p) => follow(p.id, p.new_at, p.old_at));
            return restored;
          },
        ),
      );
    },
  });
}
