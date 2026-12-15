import { randomUUID as nodeRandomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  emptyGoogleInformationCache,
  informationMutationRequestSchema,
  type CalendarDetailRequest,
  type CalendarDetailSnapshot,
  type InformationDocumentV1,
  type InformationMutationRequest,
  type InformationMutationResult,
  type InformationTodayProjection,
  type LocalInformationState,
  type TasksDetailRequest,
  type TasksDetailSnapshot
} from "../shared/information";
import type { InformationStoreState } from "./informationStore";
import {
  projectCalendarDetail,
  projectInformationToday,
  projectTasksDetail
} from "./informationProjection";
import type {
  GoogleCalendarDelta,
  GoogleCalendarEventInput,
  GoogleCalendarEventPatch,
  GoogleCalendarReplacement,
  GoogleCalendarRangeReplacement,
  GoogleCalendarRepository
} from "./googleCalendarAdapter";
import type {
  GoogleTaskInput,
  GoogleTaskDelta,
  GoogleTaskListRecord,
  GoogleTaskListReplacement,
  GoogleTaskPatch,
  GoogleTasksRepository
} from "./googleTasksAdapter";

export interface InformationStorePort {
  load(): Promise<InformationStoreState>;
  snapshot(): InformationStoreState;
  transact(mutate: (current: InformationDocumentV1) => InformationDocumentV1): Promise<InformationStoreState>;
}

export interface InformationServiceOptions {
  readonly store: InformationStorePort;
  readonly now?: () => Date;
  readonly randomUUID?: () => string;
  readonly locale?: string;
  readonly timeZone?: string;
}

/** Injected after the adapter is constructed to keep provider I/O out of the renderer-facing service. */
export interface GoogleTaskMutationPort {
  create(input: GoogleTaskInput): Promise<unknown>;
  update(itemId: string, patch: GoogleTaskPatch): Promise<unknown>;
  setCompleted(itemId: string, completed: boolean): Promise<unknown>;
  delete(itemId: string): Promise<void>;
}
export interface GoogleCalendarMutationPort {
  refreshMonth?(month: string, signal: AbortSignal): Promise<{ limited: boolean }>;
  create(input: GoogleCalendarEventInput): Promise<unknown>;
  update(itemId: string, patch: GoogleCalendarEventPatch): Promise<unknown>;
  delete(itemId: string): Promise<void>;
}

type MutationRejection = Extract<InformationMutationResult, { status: "rejected" }>;
type GoogleTaskMutationRequest = Extract<InformationMutationRequest,
  { kind: "task.create" | "task.update" | "task.complete" | "task.delete" }>;
type GoogleCalendarMutationRequest = Extract<InformationMutationRequest,
  { kind: "calendar-event.create" | "calendar-event.update" | "calendar-event.delete" }>;
type MutationApplication =
  | { status: "committed"; result: Extract<InformationMutationResult, { status: "committed" }>; document: InformationDocumentV1 }
  | { status: "rejected"; result: MutationRejection };

export class InformationService implements GoogleCalendarRepository, GoogleTasksRepository {
  private readonly store: InformationStorePort;
  private readonly now: () => Date;
  private readonly randomUUID: () => string;
  private readonly locale: string;
  private readonly timeZone: string;
  private readonly listeners = new Set<(projection: InformationTodayProjection) => void>();
  private queue: Promise<void> = Promise.resolve();
  private state: InformationStoreState | null = null;
  private googleTaskMutator: GoogleTaskMutationPort | null = null;
  private googleCalendarMutator: GoogleCalendarMutationPort | null = null;
  private readonly monthLoads = new Map<string, Promise<void>>();
  private readonly monthStatus = new Map<string, { rangeLimited?: boolean; refreshError?: string }>();

  constructor(options: InformationServiceOptions) {
    this.store = options.store;
    this.now = options.now ?? (() => new Date());
    this.randomUUID = options.randomUUID ?? nodeRandomUUID;
    this.locale = options.locale ?? Intl.DateTimeFormat().resolvedOptions().locale;
    this.timeZone = options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  initialize(): Promise<InformationStoreState> {
    return this.serialize(async () => {
      this.state = freezeState(await this.store.load());
      return freezeState(this.state);
    });
  }

  calendarSnapshot(request: CalendarDetailRequest): CalendarDetailSnapshot {
    return projectCalendarDetail(
      this.currentState().document,
      request,
      this.now(),
      this.locale,
      this.timeZone
    );
  }

  async loadCalendarSnapshot(request: CalendarDetailRequest): Promise<CalendarDetailSnapshot> {
    const month = request.month ?? this.now().toISOString().slice(0, 7);
    if (request.mode === "month" && request.offset === 0 && request.refresh !== false && this.googleCalendarMutator?.refreshMonth) {
      let pending = this.monthLoads.get(month);
      if (!pending) {
        pending = (async () => {
          try {
            const result = await this.googleCalendarMutator!.refreshMonth!(month, AbortSignal.timeout(30_000));
            this.monthStatus.set(month, { rangeLimited: result.limited });
          } catch {
            this.monthStatus.set(month, { refreshError: "This month could not refresh. Showing only previously cached events; dates may be incomplete." });
          }
        })().finally(() => this.monthLoads.delete(month));
        this.monthLoads.set(month, pending);
      }
      await pending;
    }
    return { ...this.calendarSnapshot(request), ...(request.mode === "month" ? this.monthStatus.get(month) : {}) };
  }

  replaceCalendarRange(input: GoogleCalendarRangeReplacement): Promise<void> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      if (this.currentState().readOnly) throw new Error("Information store is read-only during recovery");
      this.state = freezeState(await this.store.transact(current => {
        const selected = new Set(input.calendarIds);
        const upserts = input.events.map(({ wallTouchId, calendarWallTouchId, ...event }) => ({ ...event, id: wallTouchId, calendarId: calendarWallTouchId }));
        const ids = new Set(upserts.map(event => event.id));
        const retained = current.google.events.filter(event => !ids.has(event.id) && (!input.complete || !selected.has(event.calendarId) || Date.parse(event.endAt) <= Date.parse(input.startAt) || Date.parse(event.startAt) >= Date.parse(input.endAt)));
        // A partial month is an upsert only. Unreturned cached events are never deleted.
        return { ...current, google: { ...current.google, events: [...retained, ...upserts] } };
      }));
      this.emit();
    });
  }

  tasksSnapshot(request: TasksDetailRequest): TasksDetailSnapshot {
    return projectTasksDetail(
      this.currentState().document,
      request,
      this.now(),
      this.locale,
      this.timeZone
    );
  }

  /** Returns a main-process-only stored provider destination for an opaque WallTouch id. */
  providerItemDestination(itemId: string): string | null {
    const document = this.currentState().document;
    return document.google.events.find((event) => event.id === itemId)?.providerUrl
      ?? document.google.tasks.find((task) => task.id === itemId)?.providerUrl
      ?? null;
  }

  mutate(request: InformationMutationRequest): Promise<InformationMutationResult> {
    const parsed = informationMutationRequestSchema.safeParse(request);
    const googleTask = parsed.success && isGoogleTaskMutation(parsed.data) ? parsed.data : null;
    const googleCalendar = parsed.success && isGoogleCalendarMutation(parsed.data) ? parsed.data : null;
    if (googleCalendar) return this.mutateGoogleCalendar(googleCalendar);
    if (googleTask && (googleTask.kind === "task.create"
      ? this.currentState().document.google.taskLists.some(({ id }) => id === googleTask.taskListId)
      : taskOwnership(this.currentState().document, googleTask.taskId) === "google")) {
      return this.mutateGoogleTask(googleTask);
    }
    return this.serialize(async () => {
      const parsed = informationMutationRequestSchema.safeParse(request);
      if (!parsed.success) return rejected("invalid-request");
      await this.ensureInitialized();
      if (this.currentState().readOnly) return rejected("read-only");

      const application = applyMutation(
        this.currentState().document,
        parsed.data,
        this.now().toISOString(),
        this.randomUUID
      );
      if (application.status === "rejected") return application.result;

      this.state = freezeState(await this.store.transact(() => application.document));
      this.emit();
      return application.result;
    });
  }

  clearGoogleState(): Promise<InformationStoreState> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      this.state = freezeState(await this.store.transact((current) => ({
        ...current,
        google: emptyGoogleInformationCache
      })));
      this.emit();
      return freezeState(this.state);
    });
  }

  snapshot(): InformationDocumentV1["google"] {
    return structuredClone(this.currentState().document.google);
  }

  setGoogleTaskMutator(mutator: GoogleTaskMutationPort | null): void {
    this.googleTaskMutator = mutator;
  }
  setGoogleCalendarMutator(mutator: GoogleCalendarMutationPort | null): void {
    this.googleCalendarMutator = mutator;
  }

  replaceTaskLists(input: { readonly taskLists: readonly GoogleTaskListRecord[]; readonly syncedAt?: string }): Promise<void> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      if (this.currentState().readOnly) throw new Error("Information store is read-only during recovery");
      this.state = freezeState(await this.store.transact(current => ({
        ...current,
        google: {
          ...current.google,
          taskLists: mergeTaskListChoices(current.google.taskLists, input.taskLists),
          sync: { ...current.google.sync, ...(input.syncedAt === undefined ? {} : { tasks: input.syncedAt }) }
        }
      })));
      this.emit();
    });
  }

  replaceTaskList(input: GoogleTaskListReplacement): Promise<void> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      if (this.currentState().readOnly) throw new Error("Information store is read-only during recovery");
      this.state = freezeState(await this.store.transact((current) => {
        const taskLists = mergeTaskListChoices(current.google.taskLists, input.taskLists);
        const retained = current.google.tasks.filter(({ taskListId }) => taskListId !== input.taskList.wallTouchId);
        const tasks = input.tasks.map((task) => ({
          id: task.wallTouchId,
          taskListId: task.taskListWallTouchId,
          providerResourceId: task.providerResourceId,
          providerRevision: task.providerRevision,
          providerUrl: task.providerUrl,
          title: task.title,
          notes: task.notes,
          dueDate: task.dueDate,
          completed: task.completed,
          important: task.important,
          position: task.position,
          indent: task.indent,
          updatedAt: task.updatedAt
        }));
        // The provider read may have started before a user edit was acknowledged.
        // Merge inside this transaction so no queued write can slip between comparison and commit.
        const merged = new Map(tasks.map(task => [task.id, task]));
        if (input.baselineTasks) {
          const baseline = new Map(input.baselineTasks.filter(task => task.taskListId === input.taskList.wallTouchId).map(task => [task.id, task]));
          const currentTasks = current.google.tasks.filter(task => task.taskListId === input.taskList.wallTouchId);
          const currentIds = new Set(currentTasks.map(task => task.id));
          for (const id of baseline.keys()) if (!currentIds.has(id)) merged.delete(id);
          for (const task of currentTasks) {
            if (!isDeepStrictEqual(task, baseline.get(task.id))) merged.set(task.id, { ...task, indent: task.indent ?? 0 });
          }
        }
        return {
          ...current,
          google: {
            ...current.google,
            taskLists,
            tasks: [...retained, ...merged.values()],
            sync: { ...current.google.sync, tasks: input.syncedAt }
          }
        };
      }));
      this.emit();
    });
  }

  applyTaskDelta(input: GoogleTaskDelta): Promise<void> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      if (this.currentState().readOnly) throw new Error("Information store is read-only during recovery");
      this.state = freezeState(await this.store.transact((current) => {
        if (!current.google.taskLists.some(list => list.id === input.taskListWallTouchId)) throw new Error("Task list no longer exists");
        if (input.upserts.some(task => task.taskListWallTouchId !== input.taskListWallTouchId)) throw new Error("Task list mismatch");
        const deleted = new Set(input.deletedTaskIds);
        const upserts = new Map(input.upserts.map(task => [task.wallTouchId, {
          id: task.wallTouchId, taskListId: task.taskListWallTouchId, providerResourceId: task.providerResourceId,
          providerRevision: task.providerRevision, providerUrl: task.providerUrl, title: task.title, notes: task.notes,
          dueDate: task.dueDate, completed: task.completed, important: task.important,
          position: task.position, indent: task.indent, updatedAt: task.updatedAt
        }]));
        const retained = current.google.tasks.filter(task => task.taskListId !== input.taskListWallTouchId
          || (!deleted.has(task.id) && !upserts.has(task.id)));
        return { ...current, google: { ...current.google, tasks: [...retained, ...upserts.values()],
          sync: { ...current.google.sync, tasks: input.syncedAt } } };
      }));
      this.emit();
    });
  }

  setTaskListSelection(taskListIds: readonly string[]): Promise<void> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      if (this.currentState().readOnly) throw new Error("Information store is read-only during recovery");
      const requested = new Set(taskListIds.slice(0, 20));
      this.state = freezeState(await this.store.transact((current) => ({
        ...current,
        google: {
          ...current.google,
          taskLists: current.google.taskLists.map((list) => ({ ...list, selected: requested.has(list.id) }))
        }
      })));
      this.emit();
    });
  }

  replaceCalendar(input: GoogleCalendarReplacement): Promise<void> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      if (this.currentState().readOnly) throw new Error("Information store is read-only during recovery");
      this.state = freezeState(await this.store.transact((current) => {
        const previouslySelected = new Set(current.google.calendars
          .filter(({ selected }) => selected).map(({ providerResourceId }) => providerResourceId));
        const calendars = input.calendars.map((calendar) => ({
          id: calendar.wallTouchId,
          providerResourceId: calendar.providerResourceId,
          providerRevision: calendar.providerRevision,
          title: calendar.title,
          selected: previouslySelected.size === 0 ? calendar.selected : previouslySelected.has(calendar.providerResourceId),
          color: calendar.color,
          canWrite: calendar.canWrite,
          updatedAt: calendar.updatedAt
        }));
        const selectedIds = new Set(calendars.filter(({ selected }) => selected).map(({ id }) => id));
        const incomingIds = new Set(input.events.map(event => event.wallTouchId));
        const retained = current.google.events.filter(event => !incomingIds.has(event.id) && (!selectedIds.has(event.calendarId) || Boolean(input.range && (Date.parse(event.endAt) <= Date.parse(input.range.startAt) || Date.parse(event.startAt) >= Date.parse(input.range.endAt)))));
        const events = input.events.map((event) => ({
          id: event.wallTouchId,
          calendarId: event.calendarWallTouchId,
          providerResourceId: event.providerResourceId,
          providerRevision: event.providerRevision,
          providerUrl: event.providerUrl,
          title: event.title,
          notes: event.notes,
          startAt: event.startAt,
          endAt: event.endAt,
          allDay: event.allDay,
          location: event.location,
          selfResponseStatus: event.selfResponseStatus,
          canEdit: event.canEdit,
          canDelete: event.canDelete,
          canMove: event.canMove,
          updatedAt: event.updatedAt
        }));
        return {
          ...current,
          google: {
            ...current.google,
            calendars,
            events: [...retained, ...events],
            sync: { ...current.google.sync, calendar: input.syncedAt, calendarSyncToken: input.nextSyncToken }
          }
        };
      }));
      this.emit();
    });
  }

  applyCalendarDelta(input: GoogleCalendarDelta): Promise<void> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      if (this.currentState().readOnly) throw new Error("Information store is read-only during recovery");
      this.state = freezeState(await this.store.transact((current) => {
        const deleted = new Set(input.deletedProviderResourceIds);
        const upserts = new Map(input.upserts.map((event) => [event.wallTouchId, {
          id: event.wallTouchId,
          calendarId: event.calendarWallTouchId,
          providerResourceId: event.providerResourceId,
          providerRevision: event.providerRevision,
          providerUrl: event.providerUrl,
          title: event.title,
          notes: event.notes,
          startAt: event.startAt,
          endAt: event.endAt,
          allDay: event.allDay,
          location: event.location,
          selfResponseStatus: event.selfResponseStatus,
          canEdit: event.canEdit,
          canDelete: event.canDelete,
          canMove: event.canMove,
          updatedAt: event.updatedAt
        }]));
        const preserved = current.google.events.filter((event) => !deleted.has(event.providerResourceId) && !upserts.has(event.id));
        return {
          ...current,
          google: {
            ...current.google,
            events: [...preserved, ...upserts.values()],
            sync: { ...current.google.sync, calendar: input.syncedAt, calendarSyncToken: input.nextSyncToken }
          }
        };
      }));
      this.emit();
    });
  }

  setCalendarSelection(calendarIds: readonly string[]): Promise<void> {
    return this.serialize(async () => {
      await this.ensureInitialized();
      if (this.currentState().readOnly) throw new Error("Information store is read-only during recovery");
      const requested = new Set(calendarIds);
      this.state = freezeState(await this.store.transact((current) => ({
        ...current,
        google: {
          ...current.google,
          calendars: current.google.calendars.map((calendar) => ({ ...calendar, selected: requested.has(calendar.id) }))
        }
      })));
      this.emit();
    });
  }

  projectToday(): InformationTodayProjection {
    return projectInformationToday(
      this.currentState().document,
      this.now(),
      this.locale,
      this.timeZone
    );
  }

  subscribe(listener: (projection: InformationTodayProjection) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private currentState(): InformationStoreState {
    this.state ??= freezeState(this.store.snapshot());
    return this.state;
  }

  private async ensureInitialized(): Promise<void> {
    if (this.state !== null) return;
    this.state = freezeState(await this.store.load());
  }

  private async mutateGoogleTask(request: GoogleTaskMutationRequest): Promise<InformationMutationResult> {
    await this.ensureInitialized();
    if (this.currentState().readOnly) return rejected("read-only");
    const mutator = this.googleTaskMutator;
    if (!mutator) return rejected("provider-unavailable");
    try {
      if (request.kind === "task.create") {
        if (!this.currentState().document.google.taskLists.some(({ id }) => id === request.taskListId)) return rejected("not-found");
        await mutator.create({ taskListId: request.taskListId, title: request.title, notes: request.notes, dueDate: request.dueDate, important: request.important });
      } else if (request.kind === "task.update") {
        if (!this.currentState().document.google.tasks.some(({ id }) => id === request.taskId)) return rejected("not-found");
        await mutator.update(request.taskId, { title: request.title, notes: request.notes, dueDate: request.dueDate, important: request.important });
      } else if (request.kind === "task.complete") {
        if (!this.currentState().document.google.tasks.some(({ id }) => id === request.taskId)) return rejected("not-found");
        await mutator.setCompleted(request.taskId, request.completed);
      } else if (request.kind === "task.delete") {
        if (!this.currentState().document.google.tasks.some(({ id }) => id === request.taskId)) return rejected("not-found");
        await mutator.delete(request.taskId);
      } else {
        return rejected("invalid-request");
      }
      return { status: "committed" };
    } catch {
      return rejected("provider-unavailable");
    }
  }

  private async mutateGoogleCalendar(request: GoogleCalendarMutationRequest): Promise<InformationMutationResult> {
    await this.ensureInitialized();
    if (this.currentState().readOnly) return rejected("read-only");
    const document = this.currentState().document;
    const mutator = this.googleCalendarMutator;
    if (!mutator) return rejected("provider-unavailable");
    try {
      if (request.kind === "calendar-event.create") {
        const calendar = document.google.calendars.find(({ id }) => id === request.calendarId);
        if (!calendar) return rejected("not-found");
        if (calendar.canWrite !== true) return rejected("conflict");
        await mutator.create(request);
      } else {
        const event = document.google.events.find(({ id }) => id === request.eventId);
        if (!event) return rejected("not-found");
        if (request.kind === "calendar-event.delete") {
          if (!event.canDelete) return rejected("conflict");
          await mutator.delete(request.eventId);
        } else {
          if (!event.canEdit) return rejected("conflict");
          if (request.calendarId !== event.calendarId) {
            const destination = document.google.calendars.find(({ id }) => id === request.calendarId);
            if (!destination) return rejected("not-found");
            if (!event.canMove || destination.canWrite !== true) return rejected("conflict");
          }
          await mutator.update(request.eventId, request);
        }
      }
      return { status: "committed" };
    } catch {
      return rejected("provider-unavailable");
    }
  }

  private emit(): void {
    const projection = this.projectToday();
    for (const listener of this.listeners) {
      try {
        listener(projection);
      } catch {
        // One observer cannot prevent the committed projection reaching the others.
      }
    }
  }

  private serialize<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation, operation);
    this.queue = result.then(() => undefined, () => undefined);
    return result;
  }
}

function mergeTaskListChoices(
  current: InformationDocumentV1["google"]["taskLists"],
  discovered: readonly GoogleTaskListRecord[]
): InformationDocumentV1["google"]["taskLists"] {
  const previous = new Map(current.map(list => [list.providerResourceId, list]));
  return discovered.map(list => ({
    id: previous.get(list.providerResourceId)?.id ?? list.wallTouchId,
    providerResourceId: list.providerResourceId,
    providerRevision: list.providerRevision,
    title: list.title,
    selected: previous.get(list.providerResourceId)?.selected ?? list.selected,
    updatedAt: list.updatedAt
  }));
}

function applyMutation(
  document: InformationDocumentV1,
  request: InformationMutationRequest,
  timestamp: string,
  randomUUID: () => string
): MutationApplication {
  switch (request.kind) {
    case "task.create": {
      const localList = document.local.taskLists.find(({ id }) => id === request.taskListId);
      const googleList = document.google.taskLists.find(({ id }) => id === request.taskListId);
      if (request.source === "google") {
        return localList ? rejectedApplication("source-mismatch") : rejectedApplication(googleList ? "provider-unavailable" : "not-found");
      }
      if (googleList) return rejectedApplication("source-mismatch");
      if (!localList) return rejectedApplication("not-found");
      const position = nextPosition(document.local.tasks.filter(({ taskListId }) => taskListId === request.taskListId));
      const task: LocalInformationState["tasks"][number] = {
        id: uniqueId(document, randomUUID),
        source: "local",
        taskListId: request.taskListId,
        title: request.title,
        notes: request.notes,
        dueDate: request.dueDate,
        completed: false,
        important: request.important,
        position,
        createdAt: timestamp,
        updatedAt: timestamp
      };
      return committed(withLocal(document, {
        ...document.local,
        tasks: [...document.local.tasks, task]
      }));
    }
    case "task.update": {
      const ownership = taskOwnership(document, request.taskId);
      const ownershipRejection = rejectTaskOwnership(request.source, ownership);
      if (ownershipRejection) return rejectedApplication(ownershipRejection);
      if (request.source === "google") return rejectedApplication("provider-unavailable");
      return committed(withLocal(document, {
        ...document.local,
        tasks: document.local.tasks.map((task) => task.id === request.taskId ? {
          ...task,
          title: request.title,
          notes: request.notes,
          dueDate: request.dueDate,
          important: request.important,
          updatedAt: timestamp
        } : task)
      }));
    }
    case "task.complete": {
      const ownership = taskOwnership(document, request.taskId);
      const ownershipRejection = rejectTaskOwnership(request.source, ownership);
      if (ownershipRejection) return rejectedApplication(ownershipRejection);
      if (request.source === "google") return rejectedApplication("provider-unavailable");
      return committed(withLocal(document, {
        ...document.local,
        tasks: document.local.tasks.map((task) => task.id === request.taskId ? {
          ...task,
          completed: request.completed,
          updatedAt: timestamp
        } : task)
      }));
    }
    case "task.reorder-local": {
      const localList = document.local.taskLists.some(({ id }) => id === request.taskListId);
      if (!localList) {
        return rejectedApplication(document.google.taskLists.some(({ id }) => id === request.taskListId)
          ? "source-mismatch"
          : "not-found");
      }
      const ownTasks = document.local.tasks.filter(({ taskListId }) => taskListId === request.taskListId);
      const requestedIds = new Set(request.taskIds);
      if (requestedIds.size !== request.taskIds.length) return rejectedApplication("conflict");
      if (request.taskIds.some((id) => document.google.tasks.some((task) => task.id === id))) {
        return rejectedApplication("source-mismatch");
      }
      if (ownTasks.length !== request.taskIds.length || ownTasks.some(({ id }) => !requestedIds.has(id))) {
        return rejectedApplication("conflict");
      }
      const positions = new Map(request.taskIds.map((id, index) => [id, index]));
      return committed(withLocal(document, {
        ...document.local,
        tasks: document.local.tasks.map((task) => positions.has(task.id) ? {
          ...task,
          position: positions.get(task.id)!,
          updatedAt: timestamp
        } : task)
      }));
    }
    case "task.delete": {
      const ownership = taskOwnership(document, request.taskId);
      const ownershipRejection = rejectTaskOwnership(request.source, ownership);
      if (ownershipRejection) return rejectedApplication(ownershipRejection);
      if (request.source === "google") return rejectedApplication("provider-unavailable");
      return committed(withLocal(document, {
        ...document.local,
        tasks: document.local.tasks.filter(({ id }) => id !== request.taskId)
      }));
    }
    case "reminder.create": {
      const associationError = checklistAssociationError(document, request.checklistId);
      if (associationError) return rejectedApplication(associationError);
      const reminder: LocalInformationState["reminders"][number] = {
        id: uniqueId(document, randomUUID),
        source: "local",
        title: request.title,
        notes: request.notes,
        dueAt: request.dueAt,
        completed: false,
        checklistId: request.checklistId,
        createdAt: timestamp,
        updatedAt: timestamp
      };
      return committed(withLocal(document, {
        ...document.local,
        reminders: [...document.local.reminders, reminder]
      }));
    }
    case "reminder.update": {
      if (!document.local.reminders.some(({ id }) => id === request.reminderId)) return rejectedApplication("not-found");
      const associationError = checklistAssociationError(document, request.checklistId);
      if (associationError) return rejectedApplication(associationError);
      return committed(withLocal(document, {
        ...document.local,
        reminders: document.local.reminders.map((reminder) => reminder.id === request.reminderId ? {
          ...reminder,
          title: request.title,
          notes: request.notes,
          dueAt: request.dueAt,
          checklistId: request.checklistId,
          updatedAt: timestamp
        } : reminder)
      }));
    }
    case "reminder.complete": {
      if (!document.local.reminders.some(({ id }) => id === request.reminderId)) return rejectedApplication("not-found");
      return committed(withLocal(document, {
        ...document.local,
        reminders: document.local.reminders.map((reminder) => reminder.id === request.reminderId ? {
          ...reminder,
          completed: true,
          updatedAt: timestamp
        } : reminder)
      }));
    }
    case "reminder.delete": {
      if (!document.local.reminders.some(({ id }) => id === request.reminderId)) return rejectedApplication("not-found");
      return committed(withLocal(document, {
        ...document.local,
        reminders: document.local.reminders.filter(({ id }) => id !== request.reminderId)
      }));
    }
    case "checklist.create": {
      const checklist: LocalInformationState["checklists"][number] = {
        id: uniqueId(document, randomUUID),
        source: "local",
        title: request.title,
        notes: request.notes,
        createdAt: timestamp,
        updatedAt: timestamp
      };
      return committed(withLocal(document, {
        ...document.local,
        checklists: [...document.local.checklists, checklist]
      }));
    }
    case "checklist.update": {
      if (!document.local.checklists.some(({ id }) => id === request.checklistId)) return rejectedApplication("not-found");
      return committed(withLocal(document, {
        ...document.local,
        checklists: document.local.checklists.map((checklist) => checklist.id === request.checklistId ? {
          ...checklist,
          title: request.title,
          notes: request.notes,
          updatedAt: timestamp
        } : checklist)
      }));
    }
    case "checklist.delete": {
      if (!document.local.checklists.some(({ id }) => id === request.checklistId)) return rejectedApplication("not-found");
      return committed(withLocal(document, {
        ...document.local,
        checklists: document.local.checklists.filter(({ id }) => id !== request.checklistId),
        checklistItems: document.local.checklistItems.filter(({ checklistId }) => checklistId !== request.checklistId),
        reminders: document.local.reminders.map((reminder) => reminder.checklistId === request.checklistId ? {
          ...reminder,
          checklistId: null,
          updatedAt: timestamp
        } : reminder)
      }));
    }
    case "checklist-item.create": {
      if (!document.local.checklists.some(({ id }) => id === request.checklistId)) return rejectedApplication("not-found");
      const position = nextPosition(document.local.checklistItems.filter(({ checklistId }) => checklistId === request.checklistId));
      const item: LocalInformationState["checklistItems"][number] = {
        id: uniqueId(document, randomUUID),
        source: "local",
        checklistId: request.checklistId,
        title: request.title,
        completed: false,
        position,
        createdAt: timestamp,
        updatedAt: timestamp
      };
      return committed(withLocal(document, {
        ...document.local,
        checklistItems: [...document.local.checklistItems, item]
      }));
    }
    case "checklist-item.update": {
      if (!document.local.checklistItems.some(({ id }) => id === request.checklistItemId)) return rejectedApplication("not-found");
      return committed(withLocal(document, {
        ...document.local,
        checklistItems: document.local.checklistItems.map((item) => item.id === request.checklistItemId ? {
          ...item,
          title: request.title,
          updatedAt: timestamp
        } : item)
      }));
    }
    case "checklist-item.complete": {
      if (!document.local.checklistItems.some(({ id }) => id === request.checklistItemId)) return rejectedApplication("not-found");
      return committed(withLocal(document, {
        ...document.local,
        checklistItems: document.local.checklistItems.map((item) => item.id === request.checklistItemId ? {
          ...item,
          completed: request.completed,
          updatedAt: timestamp
        } : item)
      }));
    }
    case "checklist-item.reorder": {
      if (!document.local.checklists.some(({ id }) => id === request.checklistId)) return rejectedApplication("not-found");
      const ownItems = document.local.checklistItems.filter(({ checklistId }) => checklistId === request.checklistId);
      const requestedIds = new Set(request.checklistItemIds);
      if (requestedIds.size !== request.checklistItemIds.length
        || ownItems.length !== request.checklistItemIds.length
        || ownItems.some(({ id }) => !requestedIds.has(id))) {
        return rejectedApplication("conflict");
      }
      const positions = new Map(request.checklistItemIds.map((id, index) => [id, index]));
      return committed(withLocal(document, {
        ...document.local,
        checklistItems: document.local.checklistItems.map((item) => positions.has(item.id) ? {
          ...item,
          position: positions.get(item.id)!,
          updatedAt: timestamp
        } : item)
      }));
    }
    case "checklist-item.delete": {
      if (!document.local.checklistItems.some(({ id }) => id === request.checklistItemId)) return rejectedApplication("not-found");
      return committed(withLocal(document, {
        ...document.local,
        checklistItems: document.local.checklistItems.filter(({ id }) => id !== request.checklistItemId)
      }));
    }
    case "calendar-event.create":
      return document.google.calendars.some(({ id }) => id === request.calendarId)
        ? rejectedApplication("provider-unavailable")
        : rejectedApplication("not-found");
    case "calendar-event.update":
    case "calendar-event.delete":
      return document.google.events.some(({ id }) => id === request.eventId)
        ? rejectedApplication("provider-unavailable")
        : rejectedApplication("not-found");
  }
}

function withLocal(document: InformationDocumentV1, local: LocalInformationState): InformationDocumentV1 {
  return { ...document, local };
}

function committed(document: InformationDocumentV1): MutationApplication {
  return { status: "committed", result: { status: "committed" }, document };
}

function rejected(reason: MutationRejection["reason"]): MutationRejection {
  return { status: "rejected", reason };
}

function rejectedApplication(reason: MutationRejection["reason"]): MutationApplication {
  return { status: "rejected", result: rejected(reason) };
}

function taskOwnership(document: InformationDocumentV1, taskId: string): "local" | "google" | null {
  if (document.local.tasks.some(({ id }) => id === taskId)) return "local";
  if (document.google.tasks.some(({ id }) => id === taskId)) return "google";
  return null;
}

function rejectTaskOwnership(
  requestedSource: "local" | "google",
  actualSource: "local" | "google" | null
): MutationRejection["reason"] | null {
  if (actualSource === null) return "not-found";
  if (actualSource !== requestedSource) return "source-mismatch";
  return null;
}

function isGoogleTaskMutation(request: InformationMutationRequest): request is GoogleTaskMutationRequest {
  return request.source === "google" && (request.kind === "task.create"
    || request.kind === "task.update"
    || request.kind === "task.complete"
    || request.kind === "task.delete");
}
function isGoogleCalendarMutation(request: InformationMutationRequest): request is GoogleCalendarMutationRequest {
  return request.source === "google" && (request.kind === "calendar-event.create"
    || request.kind === "calendar-event.update" || request.kind === "calendar-event.delete");
}

function checklistAssociationError(
  document: InformationDocumentV1,
  checklistId: string | null
): MutationRejection["reason"] | null {
  if (checklistId === null) return null;
  return document.local.checklists.some(({ id }) => id === checklistId) ? null : "not-found";
}

function nextPosition(records: ReadonlyArray<{ position: number }>): number {
  return records.reduce((maximum, { position }) => Math.max(maximum, position), -1) + 1;
}

function uniqueId(document: InformationDocumentV1, randomUUID: () => string): string {
  const existing = new Set([
    ...document.local.taskLists.map(({ id }) => id),
    ...document.local.tasks.map(({ id }) => id),
    ...document.local.reminders.map(({ id }) => id),
    ...document.local.checklists.map(({ id }) => id),
    ...document.local.checklistItems.map(({ id }) => id),
    ...document.google.calendars.map(({ id }) => id),
    ...document.google.taskLists.map(({ id }) => id),
    ...document.google.events.map(({ id }) => id),
    ...document.google.tasks.map(({ id }) => id)
  ]);
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const id = randomUUID();
    if (!existing.has(id)) return id;
  }
  throw new Error("Unable to generate a unique information identifier");
}

function freezeState(state: InformationStoreState): InformationStoreState {
  return deepFreeze(structuredClone(state));
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
