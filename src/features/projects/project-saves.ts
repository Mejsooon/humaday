// Saves of projects, their tasks and areas: a change shows at once and the save runs in the background
import { toast } from "sonner";

import { SAVE_ERROR } from "@/features/pages/messages";
import { afterSaves, save, useSaves } from "@/lib/saves";
import { deleteArea, saveArea } from "./area-actions";
import type { Area, Project, ProjectsData } from "./model";
import { changeProject, type SaveResult } from "./project-actions";
import { afterChange, type ProjectChange } from "./project-change";

const SCOPE = "projects";
type Change = (d: ProjectsData) => ProjectsData;
export type Described = [text: string, extra?: { label: string; onClick: () => void }];

export const useProjectsData = (server: ProjectsData) => useSaves(SCOPE, server, server);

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
  if (from !== to) versions.set(`${id} ${from}`, to);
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
  return result;
}

function announce(described: Described | null | undefined) {
  if (described?.[0]) toast(described[0], { action: described[1] });
}

// What is being saved now, by the id of its project or task
const running = new Map<string, string>();

// `thing`: a project or a task. `refresh`: for when the screen may be outdated. false = not saved by the first try.
export function saveVersioned({
  thing: { id, updatedAt },
  what,
  creates,
  deletes,
  change,
  action,
  describe,
  refresh,
}: {
  thing: { id: string; updatedAt: string };
  what: string;
  creates?: boolean;
  deletes?: boolean;
  change: Change;
  action: (version: string) => Promise<SaveResult>;
  describe?: (result: SaveResult) => Described | null;
  refresh: () => void;
}): Promise<boolean> {
  // A second click on the same thing, e.g. in a closing menu
  if (running.get(id) === what) return Promise.resolve(false);
  running.set(id, what);
  const saving = save({
    scope: SCOPE,
    key: id,
    creates,
    deletes,
    change,
    send: async () => {
      const result = await sendVersioned(id, updatedAt, action);
      if (!result.ok && result.message !== SAVE_ERROR) refresh();
      return result;
    },
    onSaved: (result) => {
      // Nothing was left to save, so the server did not send fresh data
      if (result.undo === undefined) refresh();
      announce(describe?.(result));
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

// `describe` returns "" when there is nothing to say
export function saveProject(p: Project, ch: ProjectChange, describe: (result: SaveResult) => string, refresh: () => void) {
  const send = sendChange(p.id, ch);
  void saveVersioned({
    thing: p,
    what: JSON.stringify(ch),
    deletes: ch.kind === "delete",
    change: (d) =>
      inProject(p.id, (x) => {
        const after = afterChange(x, ch, d);
        return after && { ...after, saving: true };
      })(d),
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
export async function saveProjectNow(p: Project, ch: ProjectChange, describe: (result: SaveResult) => string, acceptLost: number): Promise<SaveResult> {
  const result = await afterSaves(p.id, () => sendVersioned(p.id, p.updatedAt, sendChange(p.id, ch, acceptLost)));
  if (result.ok) announce([describe(result)]);
  return result;
}

// Returns the id, known before the save
export function saveNewArea(name: string): string {
  const id = crypto.randomUUID();
  void save({
    scope: SCOPE,
    key: id,
    creates: true,
    change: (d: ProjectsData) => (d.areas.some((a) => a.id === id) ? d : { ...d, areas: [...d.areas, { id, name }] }),
    send: () => saveArea({ id: null, name }, id),
  });
  return id;
}

export function renameArea(area: Area) {
  void save({
    scope: SCOPE,
    key: area.id,
    change: (d: ProjectsData) => ({ ...d, areas: d.areas.map((a) => (a.id === area.id ? { ...a, name: area.name } : a)) }),
    send: () => saveArea(area),
  });
}

export function removeArea(data: ProjectsData, id: string, to: Area | null) {
  const moved = new Set(data.projects.filter((p) => p.areaId === id).map((p) => p.id));
  const remove = () => deleteArea(id, to?.id ?? null);
  moved.forEach((projectId) => movedBy.set(projectId, id));
  void save({
    scope: SCOPE,
    key: id,
    deletes: true,
    change: (d: ProjectsData) => ({
      ...d,
      areas: d.areas.filter((a) => a.id !== id),
      projects: to ? d.projects.map((p) => (moved.has(p.id) ? { ...p, areaId: to.id } : p)) : d.projects,
    }),
    send: () => (to ? afterSaves(to.id, remove) : remove()),
    onSaved: (result) => {
      // Moving a project to another area changes its version
      const { projects = [] } = (("undo" in result && result.undo) || {}) as { projects?: { id: string; old_at: string; new_at: string }[] };
      projects.forEach((p) => follow(p.id, p.old_at, p.new_at));
    },
  });
}
