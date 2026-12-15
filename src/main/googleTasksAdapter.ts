import { createHash } from "node:crypto";
import { z } from "zod";
import { googleApiErrorReason, type GoogleApiErrorReason } from "./googleApiErrorReason";
import type { GoogleInformationCache, TaskView } from "../shared/information";
import { GoogleAuthorizationError, type GoogleAuthorization } from "./googleConnectionService";
import type { ProviderAdapter, ProviderRefreshResult } from "./providerCoordinator";

const TASKS_API = "https://tasks.googleapis.com/tasks/v1";
const PAGE_SIZE = 100;
const SELECTED_LIST_LIMIT = 20;
const PER_LIST_LIMIT = 1_000;
const GLOBAL_LIMIT = 5_000;
const COMPLETED_RETENTION_MS = 90 * 86_400_000;

const taskListResponseSchema = z.object({
  items: z.array(z.object({ id: z.string().min(1), title: z.string().optional(), updated: z.string().datetime({ offset: true }).optional(), etag: z.string().optional() }).passthrough()).default([]),
  nextPageToken: z.string().min(1).optional()
}).passthrough();

const taskResponseSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  notes: z.string().optional(),
  due: z.string().datetime({ offset: true }).optional(),
  completed: z.string().datetime({ offset: true }).optional(),
  updated: z.string().datetime({ offset: true }).optional(),
  status: z.enum(["needsAction", "completed"]).optional(),
  deleted: z.boolean().optional(),
  hidden: z.boolean().optional(),
  parent: z.string().min(1).optional(),
  position: z.string().optional(),
  webViewLink: z.string().url().optional(),
  etag: z.string().optional(),
  assignmentInfo: z.unknown().optional()
}).passthrough();

const tasksResponseSchema = z.object({
  items: z.array(taskResponseSchema).default([]),
  nextPageToken: z.string().min(1).optional()
}).passthrough();

export interface GoogleTaskListRecord {
  readonly wallTouchId: string;
  readonly providerResourceId: string;
  readonly providerRevision: string | null;
  readonly title: string;
  readonly selected: boolean;
  readonly updatedAt: string;
}

export interface GoogleTaskRecord {
  readonly wallTouchId: string;
  readonly taskListWallTouchId: string;
  readonly providerResourceId: string;
  readonly providerRevision: string | null;
  readonly providerUrl: string | null;
  readonly title: string;
  readonly notes: string;
  readonly dueDate: string | null;
  readonly completed: boolean;
  readonly important: boolean;
  readonly position: number;
  readonly indent: number;
  readonly updatedAt: string;
}

export interface GoogleTaskListReplacement {
  readonly taskLists: readonly GoogleTaskListRecord[];
  readonly taskList: GoogleTaskListRecord;
  readonly tasks: readonly GoogleTaskRecord[];
  readonly syncedAt: string;
  /** Snapshot taken before refresh I/O, for merging edits acknowledged during the read. */
  readonly baselineTasks?: GoogleInformationCache["tasks"];
}

export interface GoogleTasksRepository {
  snapshot(): GoogleInformationCache;
  replaceTaskLists(input: { readonly taskLists: readonly GoogleTaskListRecord[]; readonly syncedAt?: string }): Promise<void>;
  replaceTaskList(input: GoogleTaskListReplacement): Promise<void>;
  applyTaskDelta(input: GoogleTaskDelta): Promise<void>;
  setTaskListSelection(taskListIds: readonly string[]): Promise<void>;
}

export interface GoogleTaskDelta {
  readonly taskListWallTouchId: string;
  readonly upserts: readonly GoogleTaskRecord[];
  readonly deletedTaskIds: readonly string[];
  readonly syncedAt: string;
}

export interface GoogleTaskInput {
  readonly taskListId: string;
  readonly title: string;
  readonly notes: string;
  readonly dueDate: string | null;
  readonly important: boolean;
}

export interface GoogleTaskPatch {
  readonly title?: string;
  readonly notes?: string;
  readonly dueDate?: string | null;
  readonly important?: boolean;
  /** Internal status patch used by completion; callers cannot change list, parent, or order. */
  readonly status?: "completed" | "needsAction";
}

export interface GoogleTasksAdapterOptions {
  readonly repository: GoogleTasksRepository;
  readonly authorization: (signal?: AbortSignal) => Promise<GoogleAuthorization>;
  readonly request: (input: string | URL, init?: RequestInit) => Promise<Response>;
  readonly now?: () => Date;
}

/** Google Tasks adapter. It stages each list before replacing its last-good local cache. */
export class GoogleTasksAdapter implements ProviderAdapter {
  readonly id = "tasks" as const;
  private readonly now: () => Date;

  constructor(private readonly options: GoogleTasksAdapterOptions) {
    this.now = options.now ?? (() => new Date());
  }

  async refresh(signal: AbortSignal): Promise<ProviderRefreshResult> {
    const cache = this.options.repository.snapshot();
    try {
      const authorization = await this.options.authorization(signal);
      const discovered = await this.loadTaskLists(authorization, signal);
      const taskLists = selectedTaskLists(discovered, cache, this.now().toISOString());
      const selected = taskLists.filter(({ selected }) => selected);
      // List discovery must survive an empty selection or a task endpoint outage.
      // Otherwise new lists never reach the chooser even though Google returned them.
      await this.options.repository.replaceTaskLists({
        taskLists,
        ...(selected.length === 0 ? { syncedAt: this.now().toISOString() } : {})
      });
      const staged = await Promise.all(selected.map(async (list) => ({
        list,
        tasks: await this.loadTasks(list, authorization, signal)
      })));
      const retained = retainTasks(staged, this.now());
      const syncedAt = this.now().toISOString();
      for (const candidate of retained.lists) {
        await this.options.repository.replaceTaskList({
          taskLists,
          taskList: candidate.list,
          tasks: candidate.tasks,
          baselineTasks: cache.tasks.filter(task => task.taskListId === candidate.list.wallTouchId),
          syncedAt
        });
      }
      return { state: "live", updatedAt: syncedAt, ...(retained.limited ? { reason: "result-limited" as const } : {}) };
    } catch (error) {
      return refreshFailure(error, cache.sync.tasks, this.now);
    }
  }

  async create(input: GoogleTaskInput): Promise<TaskView> {
    const cache = this.options.repository.snapshot();
    const list = requireList(cache, input.taskListId);
    const response = await this.call(this.tasksUrl(list.providerResourceId), await this.options.authorization(), {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(taskPayload(input))
    });
    const normalized = normalizeTask(taskResponseSchema.parse(await response.json()), toAdapterList(list), 0, 0, this.now().toISOString());
    await this.commitMutation(normalized);
    return viewFor(normalized, cache, list.title);
  }

  async update(itemId: string, patch: GoogleTaskPatch): Promise<TaskView> {
    const cache = this.options.repository.snapshot();
    const existing = requireTask(cache, itemId);
    const list = requireList(cache, existing.taskListId);
    const response = await this.call(this.taskUrl(list.providerResourceId, existing.providerResourceId), await this.options.authorization(), {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patchPayload(patch))
    });
    const normalized = {
      ...normalizeTask(taskResponseSchema.parse(await response.json()), toAdapterList(list), existing.position, existing.indent ?? 0, this.now().toISOString()),
      wallTouchId: existing.id
    };
    await this.commitMutation(normalized);
    return viewFor(normalized, cache, list.title);
  }

  async setCompleted(itemId: string, completed: boolean): Promise<TaskView> {
    return this.update(itemId, { ...statusPatch(completed) });
  }

  async delete(itemId: string): Promise<void> {
    const cache = this.options.repository.snapshot();
    const existing = requireTask(cache, itemId);
    const list = requireList(cache, existing.taskListId);
    await this.call(this.taskUrl(list.providerResourceId, existing.providerResourceId), await this.options.authorization(), { method: "DELETE" });
    await this.options.repository.applyTaskDelta({
      taskListWallTouchId: list.id,
      upserts: [],
      deletedTaskIds: [itemId],
      syncedAt: this.now().toISOString()
    });
  }

  private async loadTaskLists(authorization: GoogleAuthorization, signal: AbortSignal): Promise<GoogleTaskListRecord[]> {
    const lists: GoogleTaskListRecord[] = [];
    let pageToken: string | undefined;
    do {
      const url = new URL(`${TASKS_API}/users/@me/lists`);
      url.searchParams.set("maxResults", String(PAGE_SIZE));
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const response = await this.call(url, authorization, { signal });
      const page = taskListResponseSchema.parse(await response.json());
      lists.push(...page.items.map((item) => ({
        wallTouchId: wallTouchId("task-list", item.id), providerResourceId: item.id, providerRevision: item.etag ?? null,
        title: label(item.title ?? "Tasks"), selected: false, updatedAt: item.updated ?? this.now().toISOString()
      })));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return lists;
  }

  private async loadTasks(list: GoogleTaskListRecord, authorization: GoogleAuthorization, signal: AbortSignal): Promise<z.infer<typeof taskResponseSchema>[]> {
    const tasks: z.infer<typeof taskResponseSchema>[] = [];
    let pageToken: string | undefined;
    do {
      const url = this.tasksUrl(list.providerResourceId);
      url.searchParams.set("maxResults", String(PAGE_SIZE));
      url.searchParams.set("showAssigned", "false");
      url.searchParams.set("showCompleted", "true");
      url.searchParams.set("showHidden", "false");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const response = await this.call(url, authorization, { signal });
      const page = tasksResponseSchema.parse(await response.json());
      tasks.push(...page.items);
      pageToken = page.nextPageToken;
    } while (pageToken);
    return tasks;
  }

  private async commitMutation(task: GoogleTaskRecord): Promise<void> {
    await this.options.repository.applyTaskDelta({ taskListWallTouchId: task.taskListWallTouchId,
      upserts: [task], deletedTaskIds: [], syncedAt: this.now().toISOString() });
  }

  private tasksUrl(taskListProviderId: string): URL {
    return new URL(`${TASKS_API}/lists/${encodeURIComponent(taskListProviderId)}/tasks`);
  }

  private taskUrl(taskListProviderId: string, taskProviderId: string): URL {
    return new URL(`${this.tasksUrl(taskListProviderId).toString()}/${encodeURIComponent(taskProviderId)}`);
  }

  private async call(input: URL, authorization: GoogleAuthorization, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${authorization.accessToken}`);
    const response = await this.options.request(input, { ...init, headers });
    if (!response.ok) throw new TasksHttpError(response.status, retryAfterMs(response.headers.get("retry-after"), this.now), await googleApiErrorReason(response));
    return response;
  }
}

function selectedTaskLists(discovered: readonly GoogleTaskListRecord[], cache: GoogleInformationCache, fallbackUpdatedAt: string): GoogleTaskListRecord[] {
  const previousLists = new Map(cache.taskLists.map(list => [list.providerResourceId, list]));
  const defaultSelected = cache.taskLists.length === 0 && cache.sync.tasks === null;
  let selectedCount = 0;
  return discovered.slice(0, 128).map((list, index) => {
    const previous = previousLists.get(list.providerResourceId);
    const requested = previous?.selected ?? (defaultSelected && index === 0);
    const selected = requested && selectedCount < SELECTED_LIST_LIMIT;
    if (selected) selectedCount += 1;
    return { ...list, wallTouchId: previous?.id ?? list.wallTouchId, selected, updatedAt: list.updatedAt || fallbackUpdatedAt };
  });
}

function retainTasks(staged: readonly { list: GoogleTaskListRecord; tasks: readonly z.infer<typeof taskResponseSchema>[] }[], now: Date): { lists: { list: GoogleTaskListRecord; tasks: GoogleTaskRecord[] }[]; limited: boolean } {
  let limited = false;
  const normalized = staged.map(({ list, tasks }) => {
    const visible = tasks.filter((task) => !task.deleted && !task.hidden && task.assignmentInfo === undefined);
    const retained = sortAndRetain(visible, now, PER_LIST_LIMIT);
    limited ||= retained.limited;
    return { list, tasks: normalizeHierarchy(retained.tasks, list) };
  });
  const flattened = normalized.flatMap(({ list, tasks }) => tasks.map((task) => ({ list, task })));
  const selected = flattened.sort(compareRetained).slice(0, GLOBAL_LIMIT);
  if (selected.length < flattened.length) limited = true;
  const byList = new Map<string, GoogleTaskRecord[]>();
  for (const { list, task } of selected) byList.set(list.wallTouchId, [...(byList.get(list.wallTouchId) ?? []), task]);
  return { lists: normalized.map(({ list }) => ({ list, tasks: byList.get(list.wallTouchId) ?? [] })), limited };
}

function sortAndRetain(tasks: readonly z.infer<typeof taskResponseSchema>[], now: Date, limit: number): { tasks: z.infer<typeof taskResponseSchema>[]; limited: boolean } {
  const cutoff = now.getTime() - COMPLETED_RETENTION_MS;
  const incomplete = tasks.filter((task) => task.status !== "completed");
  const completed = tasks.filter((task) => task.status === "completed" && task.completed !== undefined && Date.parse(task.completed) >= cutoff);
  const ordered = [...incomplete, ...completed].sort((left, right) => Number(left.status === "completed") - Number(right.status === "completed") || (left.position ?? "").localeCompare(right.position ?? "") || left.id.localeCompare(right.id));
  return { tasks: ordered.slice(0, limit), limited: ordered.length < tasks.length };
}

function normalizeHierarchy(tasks: readonly z.infer<typeof taskResponseSchema>[], list: GoogleTaskListRecord): GoogleTaskRecord[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  return tasks.map((task, index) => normalizeTask(task, list, index, indentation(task, byId), list.updatedAt));
}

function indentation(task: z.infer<typeof taskResponseSchema>, byId: ReadonlyMap<string, z.infer<typeof taskResponseSchema>>): number {
  let indent = 0;
  let current = task;
  const seen = new Set<string>();
  while (current.parent && indent < 10 && !seen.has(current.parent)) {
    seen.add(current.parent);
    const parent = byId.get(current.parent);
    if (!parent) break;
    indent += 1;
    current = parent;
  }
  return indent;
}

function normalizeTask(raw: z.infer<typeof taskResponseSchema>, list: GoogleTaskListRecord, position: number, indent = 0, fallbackUpdatedAt = list.updatedAt): GoogleTaskRecord {
  return {
    wallTouchId: wallTouchId("task", `${list.providerResourceId}:${raw.id}`), taskListWallTouchId: list.wallTouchId,
    providerResourceId: raw.id, providerRevision: raw.etag ?? null, providerUrl: raw.webViewLink ?? null,
    title: label(raw.title ?? "Untitled task"), notes: notes(raw.notes ?? ""), dueDate: raw.due?.slice(0, 10) ?? null,
    completed: raw.status === "completed", important: false, position, indent, updatedAt: raw.updated ?? fallbackUpdatedAt
  };
}

function compareRetained(left: { task: GoogleTaskRecord }, right: { task: GoogleTaskRecord }): number {
  return Number(left.task.completed) - Number(right.task.completed) || left.task.position - right.task.position || left.task.wallTouchId.localeCompare(right.task.wallTouchId);
}

function taskPayload(input: GoogleTaskInput): Record<string, unknown> {
  return { title: input.title, notes: input.notes, due: dueValue(input.dueDate), ...(input.important ? { links: [{ type: "email", description: "Important" }] } : {}) };
}

function patchPayload(patch: GoogleTaskPatch): Record<string, unknown> {
  return {
    ...(patch.title === undefined ? {} : { title: patch.title }),
    ...(patch.notes === undefined ? {} : { notes: patch.notes }),
    ...(patch.dueDate === undefined ? {} : { due: dueValue(patch.dueDate) }),
    ...(patch.status === undefined ? {} : { status: patch.status })
  };
}

function statusPatch(completed: boolean): GoogleTaskPatch {
  return { status: completed ? "completed" : "needsAction" };
}

function dueValue(date: string | null): string | null { return date === null ? null : `${date}T00:00:00.000Z`; }

function requireList(cache: GoogleInformationCache, id: string): GoogleInformationCache["taskLists"][number] {
  const list = cache.taskLists.find((candidate) => candidate.id === id);
  if (!list) throw new Error("Task list not found");
  return list;
}

function requireTask(cache: GoogleInformationCache, id: string): GoogleInformationCache["tasks"][number] {
  const task = cache.tasks.find((candidate) => candidate.id === id);
  if (!task) throw new Error("Task not found");
  return task;
}

function toAdapterList(list: GoogleInformationCache["taskLists"][number]): GoogleTaskListRecord { return { wallTouchId: list.id, providerResourceId: list.providerResourceId, providerRevision: list.providerRevision, title: list.title, selected: list.selected, updatedAt: list.updatedAt }; }

function viewFor(task: GoogleTaskRecord, cache: GoogleInformationCache, labelOverride?: string): TaskView {
  return { id: task.wallTouchId, source: "google", taskListId: task.taskListWallTouchId, taskListLabel: labelOverride ?? cache.taskLists.find(({ id }) => id === task.taskListWallTouchId)?.title ?? "Google Tasks", title: task.title, notes: task.notes, dueDate: task.dueDate, completed: task.completed, important: task.important, canEdit: true, canDelete: true, canReorder: false, syncState: cache.sync.tasks === null ? "stale" : "live", indent: task.indent };
}

function refreshFailure(error: unknown, updatedAt: string | null, now: () => Date): ProviderRefreshResult {
  if (error instanceof GoogleAuthorizationError) return { state: "needs-action", updatedAt, reason: error.reason };
  if (error instanceof TasksHttpError) {
    if (error.status === 401) return { state: "needs-action", updatedAt, reason: "authorization-expired" };
    if (error.status === 403 && (error.reason === "api-not-enabled" || error.reason === "scope-required")) return { state: "needs-action", updatedAt, reason: error.reason };
    if (error.status === 429 || error.status === 503 || error.reason === "rate-limited") return { state: "stale", updatedAt, reason: "rate-limited", retryAfterMs: error.retryAfterMs };
    return { state: "stale", updatedAt, reason: "provider-unavailable" };
  }
  if (error instanceof DOMException && error.name === "AbortError") return { state: "stale", updatedAt, reason: "provider-unavailable" };
  void now;
  return { state: "offline", updatedAt, reason: "offline" };
}

function retryAfterMs(value: string | null, now: () => Date): number | null {
  if (!value) return null;
  if (/^\d+$/.test(value.trim())) return Math.min(Number(value.trim()) * 1_000, 15 * 60 * 1_000);
  const time = Date.parse(value);
  return Number.isFinite(time) ? Math.max(0, Math.min(time - now().getTime(), 15 * 60 * 1_000)) : null;
}

class TasksHttpError extends Error { constructor(readonly status: number, readonly retryAfterMs: number | null, readonly reason: GoogleApiErrorReason) { super(`Google Tasks HTTP ${status}`); } }
function wallTouchId(prefix: string, providerId: string): string { return `${prefix}_${createHash("sha256").update(providerId).digest("hex").slice(0, 32)}`; }
function label(value: string): string { return value.trim().slice(0, 160).trim() || "Untitled task"; }
function notes(value: string): string { return value.trim().slice(0, 2_000).trim(); }
