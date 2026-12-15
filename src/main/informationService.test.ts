import {
  defaultLocalInformationState,
  emptyGoogleInformationCache,
  informationDocumentV1Schema,
  type InformationDocumentV1
} from "../shared/information";
import type { InformationStoreState } from "./informationStore";
import { InformationService, type InformationStorePort } from "./informationService";
import { GoogleTasksAdapter } from "./googleTasksAdapter";

const NOW = new Date("2026-09-02T16:00:00.000Z");
const NOW_ISO = NOW.toISOString();

function initialDocument(overrides: Partial<InformationDocumentV1> = {}): InformationDocumentV1 {
  return informationDocumentV1Schema.parse({
    version: 1,
    local: defaultLocalInformationState,
    google: emptyGoogleInformationCache,
    ...overrides
  });
}

class MemoryInformationStore implements InformationStorePort {
  state: InformationStoreState;
  writes = 0;
  beforeCommit: (() => Promise<void>) | null = null;

  constructor(document = initialDocument(), readOnly = false) {
    this.state = { document: structuredClone(document), readOnly, recovery: readOnly ? "safe-empty" : "none" };
  }

  async load(): Promise<InformationStoreState> {
    return structuredClone(this.state);
  }

  snapshot(): InformationStoreState {
    return structuredClone(this.state);
  }

  async transact(mutate: (current: InformationDocumentV1) => InformationDocumentV1): Promise<InformationStoreState> {
    if (this.state.readOnly) throw new Error("Information store is read-only during recovery");
    const candidate = informationDocumentV1Schema.parse(mutate(structuredClone(this.state.document)));
    await this.beforeCommit?.();
    this.writes += 1;
    this.state = { document: structuredClone(candidate), readOnly: false, recovery: "none" };
    return structuredClone(this.state);
  }
}

function serviceFor(store = new MemoryInformationStore(), ids: string[] = []): InformationService {
  let nextId = 0;
  return new InformationService({
    store,
    now: () => new Date(NOW),
    randomUUID: () => ids[nextId++] ?? `generated-${nextId}`,
    locale: "en-US",
    timeZone: "America/Los_Angeles"
  });
}

async function createTask(service: InformationService, title: string): Promise<string> {
  expect(await service.mutate({
    kind: "task.create",
    source: "local",
    taskListId: "local-inbox",
    title,
    notes: "",
    dueDate: "2026-09-03",
    important: false
  })).toEqual({ status: "committed" });
  const found = service.tasksSnapshot({ mode: "tasks", offset: 0, limit: 100 }).tasks.find((task) => task.title === title);
  expect(found).toBeDefined();
  return found!.id;
}

describe("InformationService local tasks", () => {
  it("creates, updates, completes, reopens, and deletes a task while immediately reprojecting Today", async () => {
    const service = serviceFor(new MemoryInformationStore(), ["task-id"]);
    await service.initialize();

    const taskId = await createTask(service, "Replace air filter");
    expect(service.projectToday().tasks[0]).toMatchObject({
      id: taskId,
      title: "Replace air filter",
      dueDate: "2026-09-03",
      source: "local"
    });

    expect(await service.mutate({
      kind: "task.update",
      source: "local",
      taskId,
      title: "Replace furnace filter",
      notes: "Garage shelf",
      dueDate: "2026-09-04",
      important: true
    })).toEqual({ status: "committed" });
    expect(service.tasksSnapshot({ mode: "tasks", offset: 0, limit: 100 }).tasks[0]).toMatchObject({
      title: "Replace furnace filter",
      notes: "Garage shelf",
      dueDate: "2026-09-04",
      important: true
    });

    expect(await service.mutate({ kind: "task.complete", source: "local", taskId, completed: true }))
      .toEqual({ status: "committed" });
    expect(service.projectToday().tasks).toEqual([]);
    expect(await service.mutate({ kind: "task.complete", source: "local", taskId, completed: false }))
      .toEqual({ status: "committed" });
    expect(service.projectToday().tasks.map(({ id }) => id)).toEqual([taskId]);

    expect(await service.mutate({ kind: "task.delete", source: "local", taskId }))
      .toEqual({ status: "committed" });
    expect(service.tasksSnapshot({ mode: "tasks", offset: 0, limit: 100 }).tasks).toEqual([]);
  });

  it("reorders only a complete local list and rejects cross-source ownership", async () => {
    const googleTask = {
      id: "google-task",
      taskListId: "google-list",
      providerResourceId: "provider-task",
      providerRevision: "revision-task",
      providerUrl: null,
      title: "Cloud task",
      notes: "",
      dueDate: null,
      completed: false,
      important: false,
      position: 0,
      updatedAt: NOW_ISO
    };
    const document = initialDocument({
      google: {
        ...emptyGoogleInformationCache,
        taskLists: [{
          id: "google-list",
          providerResourceId: "provider-list",
          providerRevision: "revision-list",
          title: "Google Tasks",
          selected: true,
          updatedAt: NOW_ISO
        }],
        tasks: [googleTask],
        sync: { calendar: null, tasks: NOW_ISO }
      }
    });
    const service = serviceFor(new MemoryInformationStore(document), ["task-a", "task-b", "task-c"]);
    await service.initialize();
    const taskA = await createTask(service, "A");
    const taskB = await createTask(service, "B");
    const taskC = await createTask(service, "C");

    expect(await service.mutate({
      kind: "task.reorder-local",
      source: "local",
      taskListId: "local-inbox",
      taskIds: [taskC, taskA, taskB]
    })).toEqual({ status: "committed" });
    expect(service.tasksSnapshot({ mode: "tasks", offset: 0, limit: 100 }).tasks
      .filter(({ source }) => source === "local").map(({ id }) => id)).toEqual([taskC, taskA, taskB]);

    expect(await service.mutate({
      kind: "task.update",
      source: "local",
      taskId: "google-task",
      title: "Wrong owner",
      notes: "",
      dueDate: null,
      important: false
    })).toEqual({ status: "rejected", reason: "source-mismatch" });
    expect(await service.mutate({
      kind: "task.complete",
      source: "google",
      taskId: taskA,
      completed: true
    })).toEqual({ status: "rejected", reason: "source-mismatch" });
    expect(await service.mutate({
      kind: "task.create",
      source: "google",
      taskListId: "local-inbox",
      title: "Wrong list",
      notes: "",
      dueDate: null,
      important: false
    })).toEqual({ status: "rejected", reason: "source-mismatch" });
  });
});

describe("InformationService Google Tasks cache", () => {
  it("discovers task lists on later pages while preserving an intentionally empty selection", async () => {
    const service = serviceFor(new MemoryInformationStore(initialDocument({ google: {
      ...emptyGoogleInformationCache,
      taskLists: [{ id: "list-inbox", providerResourceId: "inbox", providerRevision: null, title: "Inbox", selected: false, updatedAt: NOW_ISO }]
    } })));
    await service.initialize();
    const requests: string[] = [];
    const adapter = new GoogleTasksAdapter({ repository: service, now: () => new Date(NOW),
      authorization: async () => ({ accessToken: "test-token", expiresAt: "2026-09-02T17:00:00.000Z", grantedScopes: [] }),
      request: async (input) => {
        const url = new URL(input);
        requests.push(url.pathname);
        if (!url.pathname.endsWith("users/@me/lists")) throw new Error("Deselected lists must not load tasks");
        return new Response(JSON.stringify(url.searchParams.has("pageToken")
          ? { items: [{ id: "work", title: "Work (PUNCH)" }] }
          : { items: [{ id: "inbox", title: "Inbox" }], nextPageToken: "next-lists" }));
      }
    });

    expect(await adapter.refresh(new AbortController().signal)).toMatchObject({ state: "live" });
    expect(requests).toEqual(["/tasks/v1/users/@me/lists", "/tasks/v1/users/@me/lists"]);
    expect(service.tasksSnapshot({ mode: "lists", offset: 0, limit: 1 }).taskLists.filter(list => list.source === "google"))
      .toEqual([expect.objectContaining({ id: "list-inbox", title: "Inbox", selected: false }),
        expect.objectContaining({ title: "Work (PUNCH)", selected: false })]);
  });

  it("keeps newly discovered list choices when loading a selected list temporarily fails", async () => {
    const service = serviceFor(new MemoryInformationStore(initialDocument({ google: {
      ...emptyGoogleInformationCache,
      taskLists: [{ id: "list-inbox", providerResourceId: "inbox", providerRevision: null, title: "Inbox", selected: true, updatedAt: NOW_ISO }]
    } })));
    await service.initialize();
    const adapter = new GoogleTasksAdapter({ repository: service, now: () => new Date(NOW),
      authorization: async () => ({ accessToken: "test-token", expiresAt: "2026-09-02T17:00:00.000Z", grantedScopes: [] }),
      request: async (input) => new URL(input).pathname.endsWith("users/@me/lists")
        ? new Response(JSON.stringify({ items: [{ id: "inbox", title: "Inbox" }, { id: "work", title: "Work (PUNCH)" }] }))
        : new Response("{}", { status: 503 })
    });

    expect(await adapter.refresh(new AbortController().signal)).toMatchObject({ state: "stale" });
    expect(service.snapshot().taskLists).toEqual([
      expect.objectContaining({ id: "list-inbox", title: "Inbox", selected: true }),
      expect.objectContaining({ title: "Work (PUNCH)", selected: false })
    ]);
  });

  it("preserves deselection made while a task-list refresh is in flight", async () => {
    const service = serviceFor();
    await service.initialize();
    let finishTasks!: (response: Response) => void;
    const pendingTasks = new Promise<Response>(resolve => { finishTasks = resolve; });
    let started!: () => void;
    const startedTasks = new Promise<void>(resolve => { started = resolve; });
    let delay = false;
    const adapter = new GoogleTasksAdapter({ repository: service, now: () => new Date(NOW),
      authorization: async () => ({ accessToken: "test-token", expiresAt: "2026-09-02T17:00:00.000Z", grantedScopes: [] }),
      request: async (input) => {
        if (new URL(input).pathname.endsWith("users/@me/lists")) return new Response(JSON.stringify({ items: [{ id: "inbox", title: "Inbox" }] }));
        if (delay) { started(); return pendingTasks; }
        return new Response(JSON.stringify({ items: [] }));
      }
    });
    await adapter.refresh(new AbortController().signal);
    delay = true;
    const refreshing = adapter.refresh(new AbortController().signal);
    await startedTasks;
    await service.setTaskListSelection([]);
    finishTasks(new Response(JSON.stringify({ items: [] })));
    await refreshing;

    expect(service.snapshot().taskLists[0]?.selected).toBe(false);
  });

  it.each(["complete", "delete", "create"] as const)("retains a concurrent Google task %s when an older edit finishes", async (operation) => {
    const store = new MemoryInformationStore(initialDocument({ google: {
      ...emptyGoogleInformationCache,
      taskLists: [{ id: "list-inbox", providerResourceId: "inbox", providerRevision: null, title: "Inbox", selected: true, updatedAt: NOW_ISO }],
      tasks: ["a", "b"].map((id, position) => ({ id: `task-${id}`, taskListId: "list-inbox", providerResourceId: id,
        providerRevision: null, providerUrl: null, title: `Task ${id}`, notes: "", dueDate: null,
        completed: false, important: false, position, updatedAt: NOW_ISO }))
    } }));
    const service = serviceFor(store);
    await service.initialize();
    let finishEdit!: (response: Response) => void;
    const pendingEdit = new Promise<Response>(resolve => { finishEdit = resolve; });
    let markEditStarted!: () => void;
    const editStarted = new Promise<void>(resolve => { markEditStarted = resolve; });
    const adapter = new GoogleTasksAdapter({ repository: service, now: () => new Date(NOW),
      authorization: async () => ({ accessToken: "test-token", expiresAt: "2026-09-02T17:00:00.000Z", grantedScopes: ["https://www.googleapis.com/auth/tasks"] }),
      request: async (input, init) => {
        if (String(input).endsWith("/a")) { markEditStarted(); return pendingEdit; }
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        return new Response(JSON.stringify(operation === "create" ? { id: "c", title: "New task" }
          : { id: "b", title: "Task b", status: "completed" }), { headers: { "content-type": "application/json" } });
      }
    });
    const editing = adapter.update("task-a", { title: "Edited a" });
    await editStarted;
    if (operation === "complete") await adapter.setCompleted("task-b", true);
    else if (operation === "delete") await adapter.delete("task-b");
    else await adapter.create({ taskListId: "list-inbox", title: "New task", notes: "", dueDate: null, important: false });
    finishEdit(new Response(JSON.stringify({ id: "a", title: "Edited a" }), { headers: { "content-type": "application/json" } }));
    await editing;
    const reopened = serviceFor(store);
    await reopened.initialize();
    const tasks = reopened.snapshot().tasks;
    expect(tasks.find(task => task.providerResourceId === "a")?.title).toBe("Edited a");
    if (operation === "complete") expect(tasks.find(task => task.providerResourceId === "b")?.completed).toBe(true);
    else if (operation === "delete") expect(tasks.some(task => task.providerResourceId === "b")).toBe(false);
    else expect(tasks.find(task => task.providerResourceId === "c")?.title).toBe("New task");
  });

  it.each(["complete", "delete", "create"] as const)("keeps a task %s when an older background refresh finishes while accepting other provider changes", async (operation) => {
    const service = serviceFor();
    await service.initialize();
    let refreshStarted!: () => void;
    const started = new Promise<void>(resolve => { refreshStarted = resolve; });
    let finishRefresh!: (response: Response) => void;
    const delayed = new Promise<Response>(resolve => { finishRefresh = resolve; });
    let delayRefresh = false;
    const response = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    const adapter = new GoogleTasksAdapter({ repository: service, now: () => new Date(NOW),
      authorization: async () => ({ accessToken: "test-token", expiresAt: "2026-09-02T17:00:00.000Z", grantedScopes: ["https://www.googleapis.com/auth/tasks"] }),
      request: async (input, init) => {
        if (String(input).includes("users/@me/lists")) return response({ items: [{ id: "inbox", title: "Inbox" }] });
        if (init?.method === "PATCH") return response({ id: "a", title: "Task a", status: "completed" });
        if (init?.method === "DELETE") return new Response(null, { status: 204 });
        if (init?.method === "POST") return response({ id: "c", title: "New task" });
        if (delayRefresh) { refreshStarted(); return delayed; }
        return response({ items: [{ id: "a", title: "Task a", status: "needsAction" }, { id: "b", title: "Task b" }] });
      }
    });
    await adapter.refresh(new AbortController().signal);
    const taskId = service.snapshot().tasks.find(task => task.providerResourceId === "a")!.id;
    delayRefresh = true;
    const refreshing = adapter.refresh(new AbortController().signal);
    await started;
    if (operation === "complete") await adapter.setCompleted(taskId, true);
    else if (operation === "delete") await adapter.delete(taskId);
    else await adapter.create({ taskListId: service.snapshot().taskLists[0]!.id, title: "New task", notes: "", dueDate: null, important: false });
    finishRefresh(response({ items: [{ id: "a", title: "Task a", status: "needsAction" }, { id: "b", title: "Edited on phone" }] }));
    await refreshing;
    const tasks = service.snapshot().tasks;
    expect(tasks.find(task => task.providerResourceId === "b")?.title).toBe("Edited on phone");
    if (operation === "complete") expect(tasks.find(task => task.id === taskId)?.completed).toBe(true);
    else if (operation === "delete") expect(tasks.some(task => task.id === taskId)).toBe(false);
    else expect(tasks.find(task => task.providerResourceId === "c")?.title).toBe("New task");
  });

  it("replaces only the completed Google list and leaves local records untouched", async () => {
    const store = new MemoryInformationStore(initialDocument({
      local: {
        ...defaultLocalInformationState,
        tasks: [{ id: "local-task", source: "local", taskListId: "local-inbox", title: "Keep local", notes: "", dueDate: null, completed: false, important: false, position: 0, createdAt: NOW_ISO, updatedAt: NOW_ISO }]
      }
    }));
    const service = serviceFor(store);
    await service.initialize();

    await service.replaceTaskList({
      taskLists: [{ wallTouchId: "google-list", providerResourceId: "provider-list", providerRevision: null, title: "Google tasks", selected: true, updatedAt: NOW_ISO }],
      taskList: { wallTouchId: "google-list", providerResourceId: "provider-list", providerRevision: null, title: "Google tasks", selected: true, updatedAt: NOW_ISO },
      tasks: [{ wallTouchId: "google-task", taskListWallTouchId: "google-list", providerResourceId: "provider-task", providerRevision: null, providerUrl: null, title: "Imported", notes: "", dueDate: "2026-09-03", completed: false, important: false, position: 0, indent: 1, updatedAt: NOW_ISO }],
      syncedAt: NOW_ISO
    });

    expect(service.tasksSnapshot({ mode: "tasks", offset: 0, limit: 100 }).tasks).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "local-task", source: "local" }),
      expect.objectContaining({ id: "google-task", source: "google", dueDate: "2026-09-03", indent: 1 })
    ]));
  });
});

describe("InformationService reminders and checklists", () => {
  it("supports reminder and checklist CRUD, item completion/reorder, and atomic association cleanup", async () => {
    const store = new MemoryInformationStore();
    const service = serviceFor(store, ["checklist", "item-a", "item-b", "item-c", "reminder"]);
    await service.initialize();

    expect(await service.mutate({
      kind: "checklist.create", source: "local", title: "Groceries", notes: "Weekly"
    })).toEqual({ status: "committed" });
    expect(await service.mutate({
      kind: "checklist.update", source: "local", checklistId: "checklist", title: "Market", notes: "Saturday"
    })).toEqual({ status: "committed" });
    for (const title of ["Apples", "Bread", "Coffee"]) {
      expect(await service.mutate({
        kind: "checklist-item.create", source: "local", checklistId: "checklist", title
      })).toEqual({ status: "committed" });
    }
    expect(await service.mutate({
      kind: "checklist-item.update", source: "local", checklistItemId: "item-a", title: "Green apples"
    })).toEqual({ status: "committed" });
    expect(await service.mutate({
      kind: "checklist-item.complete", source: "local", checklistItemId: "item-b", completed: true
    })).toEqual({ status: "committed" });
    expect(await service.mutate({
      kind: "checklist-item.reorder",
      source: "local",
      checklistId: "checklist",
      checklistItemIds: ["item-c", "item-a", "item-b"]
    })).toEqual({ status: "committed" });
    expect(await service.mutate({
      kind: "checklist-item.delete", source: "local", checklistItemId: "item-c"
    })).toEqual({ status: "committed" });

    expect(await service.mutate({
      kind: "reminder.create",
      source: "local",
      title: "Go to market",
      notes: "",
      dueAt: "2026-09-02T18:00:00.000Z",
      checklistId: "checklist"
    })).toEqual({ status: "committed" });
    expect(await service.mutate({
      kind: "reminder.update",
      source: "local",
      reminderId: "reminder",
      title: "Leave for market",
      notes: "Bring bags",
      dueAt: "2026-09-02T17:30:00.000Z",
      checklistId: "checklist"
    })).toEqual({ status: "committed" });
    expect(await service.mutate({ kind: "reminder.complete", source: "local", reminderId: "reminder" }))
      .toEqual({ status: "committed" });
    expect(service.projectToday().reminders).toEqual([]);

    const lists = service.tasksSnapshot({ mode: "lists", offset: 0, limit: 100 });
    expect(lists.checklists[0]).toMatchObject({ id: "checklist", title: "Market", itemCount: 2, completedItemCount: 1 });
    expect(lists.checklistItems.map(({ id, title, completed }) => ({ id, title, completed }))).toEqual([
      { id: "item-a", title: "Green apples", completed: false },
      { id: "item-b", title: "Bread", completed: true }
    ]);

    const writesBeforeDelete = store.writes;
    expect(await service.mutate({ kind: "checklist.delete", source: "local", checklistId: "checklist" }))
      .toEqual({ status: "committed" });
    expect(store.writes).toBe(writesBeforeDelete + 1);
    expect(store.state.document.local.checklists).toEqual([]);
    expect(store.state.document.local.checklistItems).toEqual([]);
    expect(store.state.document.local.reminders[0]).toMatchObject({ id: "reminder", checklistId: null, completed: true });

    expect(await service.mutate({ kind: "reminder.delete", source: "local", reminderId: "reminder" }))
      .toEqual({ status: "committed" });
    expect(service.tasksSnapshot({ mode: "reminders", offset: 0, limit: 100 }).reminders).toEqual([]);
  });
});

describe("InformationService commit boundary and recovery", () => {
  it("publishes only after persistence resolves, exactly once, and isolates observers", async () => {
    let releaseWrite!: () => void;
    const writeGate = new Promise<void>((resolve) => { releaseWrite = resolve; });
    const store = new MemoryInformationStore();
    store.beforeCommit = () => writeGate;
    const service = serviceFor(store, ["task"]);
    await service.initialize();
    const observed: string[][] = [];
    service.subscribe((projection) => {
      expect(Object.isFrozen(projection)).toBe(true);
      throw new Error("observer failure");
    });
    service.subscribe((projection) => {
      observed.push(projection.tasks.map(({ id }) => id));
    });

    const pending = service.mutate({
      kind: "task.create",
      source: "local",
      taskListId: "local-inbox",
      title: "Commit first",
      notes: "",
      dueDate: "2026-09-03",
      important: false
    });
    await Promise.resolve();
    expect(observed).toEqual([]);
    expect(service.projectToday().tasks).toEqual([]);

    releaseWrite();
    await expect(pending).resolves.toEqual({ status: "committed" });
    expect(observed).toEqual([["task"]]);
  });

  it("clears Google cache and sync metadata in one transaction while preserving local state", async () => {
    const local = {
      ...defaultLocalInformationState,
      tasks: [{
        id: "local-task",
        source: "local" as const,
        taskListId: "local-inbox",
        title: "Keep me",
        notes: "",
        dueDate: null,
        completed: false,
        important: false,
        position: 0,
        createdAt: NOW_ISO,
        updatedAt: NOW_ISO
      }]
    };
    const google = {
      ...emptyGoogleInformationCache,
      calendars: [{
        id: "google-calendar",
        providerResourceId: "provider-calendar",
        providerRevision: null,
        title: "Calendar",
        selected: true,
        color: null,
        updatedAt: NOW_ISO
      }],
      sync: { calendar: NOW_ISO, tasks: NOW_ISO }
    };
    const store = new MemoryInformationStore(initialDocument({ local, google }));
    const service = serviceFor(store);
    await service.initialize();
    const emissions: string[][] = [];
    service.subscribe((projection) => emissions.push(projection.tasks.map(({ id }) => id)));

    const cleared = await service.clearGoogleState();

    expect(store.writes).toBe(1);
    expect(cleared.document.local).toEqual(local);
    expect(cleared.document.google).toEqual(emptyGoogleInformationCache);
    expect(emissions).toEqual([["local-task"]]);
  });

  it("serves immutable recovery snapshots and rejects mutations without writing when read-only", async () => {
    const store = new MemoryInformationStore(initialDocument(), true);
    const service = serviceFor(store);
    const loaded = await service.initialize();

    expect(loaded).toMatchObject({ readOnly: true, recovery: "safe-empty" });
    expect(Object.isFrozen(service.projectToday())).toBe(true);
    expect(await service.mutate({
      kind: "task.create",
      source: "local",
      taskListId: "local-inbox",
      title: "Cannot write",
      notes: "",
      dueDate: null,
      important: false
    })).toEqual({ status: "rejected", reason: "read-only" });
    expect(store.writes).toBe(0);
  });

  it("rejects malformed runtime input before selecting or writing a mutation", async () => {
    const store = new MemoryInformationStore();
    const service = serviceFor(store);
    await service.initialize();

    expect(await service.mutate({
      kind: "task.create",
      source: "local",
      taskListId: "local-inbox",
      title: "",
      notes: "",
      dueDate: "not-a-date",
      important: false
    } as never)).toEqual({ status: "rejected", reason: "invalid-request" });
    expect(store.writes).toBe(0);
  });
});

describe("InformationService Google Calendar repository port", () => {
  it("loads one month once, exposes later pages, and preserves other cached periods", async () => {
    const service = serviceFor();
    await service.initialize();
    const original = { wallTouchId: "outside", calendarWallTouchId: "calendar-home", providerResourceId: "outside", providerRevision: null, providerUrl: null, title: "Outside month", notes: "", startAt: "2026-09-03T18:00:00.000Z", endAt: "2026-09-03T19:00:00.000Z", allDay: false, location: null, selfResponseStatus: "accepted" as const, canEdit: true, canDelete: true, canMove: true, updatedAt: NOW_ISO };
    await service.replaceCalendar({ calendars: [{ wallTouchId: "calendar-home", providerResourceId: "primary", providerRevision: null, title: "Home", selected: true, color: null, canWrite: true, updatedAt: NOW_ISO }], events: [original], nextSyncToken: "keep-sync", syncedAt: NOW_ISO });
    const refreshMonth = vi.fn(async () => {
      await service.replaceCalendarRange({ calendarIds: ["calendar-home"], startAt: "2024-01-01T00:00:00.000Z", endAt: "2024-02-01T00:00:00.000Z", complete: true, events: Array.from({ length: 140 }, (_, index) => ({ ...original, wallTouchId: `january-${index}`, providerResourceId: `january-${index}`, startAt: "2024-01-15T18:00:00.000Z", endAt: "2024-01-15T19:00:00.000Z" })) });
      return { limited: false };
    });
    service.setGoogleCalendarMutator({ create: vi.fn(), update: vi.fn(), delete: vi.fn(), refreshMonth });
    const first = await service.loadCalendarSnapshot({ mode: "month", month: "2024-01", offset: 0, limit: 100 });
    const second = await service.loadCalendarSnapshot({ mode: "month", month: "2024-01", offset: 100, limit: 100, refresh: false });
    expect(first.events).toHaveLength(100);
    expect(first.total).toBe(140);
    expect(second.events).toHaveLength(40);
    expect(refreshMonth).toHaveBeenCalledTimes(1);
    expect(service.snapshot().events.some(event => event.id === "outside")).toBe(true);
    expect(service.snapshot().sync.calendarSyncToken).toBe("keep-sync");
    refreshMonth.mockRejectedValueOnce(new Error("offline"));
    const cached = await service.loadCalendarSnapshot({ mode: "month", month: "2024-01", offset: 0, limit: 100 });
    expect(cached.total).toBe(140);
    expect(cached.refreshError).toContain("previously cached");
    await service.replaceCalendar({ calendars: [{ wallTouchId: "calendar-home", providerResourceId: "primary", providerRevision: null, title: "Home", selected: true, color: null, canWrite: true, updatedAt: NOW_ISO }], events: [], nextSyncToken: "next-sync", syncedAt: NOW_ISO, range: { startAt: "2026-08-03T00:00:00.000Z", endAt: "2027-09-03T00:00:00.000Z" } });
    expect(service.snapshot().events).toHaveLength(140);
  });
  it("routes writable Google calendar mutations through the adapter without serializing its repository write", async () => {
    const store = new MemoryInformationStore();
    const service = serviceFor(store);
    await service.initialize();
    await service.replaceCalendar({
      calendars: [{ wallTouchId: "calendar-home", providerResourceId: "primary", providerRevision: null, title: "Home", selected: true, color: null, canWrite: true, updatedAt: NOW_ISO }],
      events: [{ wallTouchId: "event-lunch", calendarWallTouchId: "calendar-home", providerResourceId: "provider-lunch", providerRevision: null, providerUrl: null, title: "Lunch", notes: "", startAt: "2026-09-03T18:00:00.000Z", endAt: "2026-09-03T19:00:00.000Z", allDay: false, location: null, selfResponseStatus: "accepted", canEdit: true, canDelete: true, canMove: true, updatedAt: NOW_ISO }],
      nextSyncToken: null,
      syncedAt: NOW_ISO
    });
    const mutator = {
      create: vi.fn(async () => undefined),
      update: vi.fn(async () => undefined),
      delete: vi.fn(async () => service.applyCalendarDelta({
        upserts: [], deletedProviderResourceIds: ["provider-lunch"], nextSyncToken: null, syncedAt: NOW_ISO
      }))
    };
    service.setGoogleCalendarMutator(mutator);

    await expect(service.mutate({ kind: "calendar-event.delete", source: "google", eventId: "event-lunch" })).resolves.toEqual({ status: "committed" });
    expect(mutator.delete).toHaveBeenCalledWith("event-lunch");
    expect(service.snapshot().events).toEqual([]);
  });

  it("atomically replaces selected calendar data, applies deletions, and persists selection without exposing provider metadata", async () => {
    const store = new MemoryInformationStore();
    const service = serviceFor(store);
    await service.initialize();

    await service.replaceCalendar({
      calendars: [{ wallTouchId: "calendar-home", providerResourceId: "primary", providerRevision: "cal-v1", title: "Home", selected: true, color: null, canWrite: true, updatedAt: NOW_ISO }],
      events: [{ wallTouchId: "event-lunch", calendarWallTouchId: "calendar-home", providerResourceId: "provider-lunch", providerRevision: "event-v1", providerUrl: null, title: "Lunch", notes: "", startAt: "2026-09-03T18:00:00.000Z", endAt: "2026-09-03T19:00:00.000Z", allDay: false, location: null, selfResponseStatus: "accepted", canEdit: true, canDelete: true, canMove: true, updatedAt: NOW_ISO }],
      nextSyncToken: "sync-1",
      syncedAt: NOW_ISO
    });
    expect(store.writes).toBe(1);
    expect(service.snapshot().sync).toMatchObject({ calendar: NOW_ISO, calendarSyncToken: "sync-1" });
    expect(service.calendarSnapshot({ mode: "upcoming", offset: 0, limit: 100 }).events).toEqual([
      expect.objectContaining({ id: "event-lunch", title: "Lunch" })
    ]);

    await service.applyCalendarDelta({ upserts: [], deletedProviderResourceIds: ["provider-lunch"], nextSyncToken: "sync-2", syncedAt: NOW_ISO });
    await service.setCalendarSelection([]);
    expect(store.writes).toBe(3);
    expect(service.snapshot().events).toEqual([]);
    expect(service.snapshot().calendars[0]).toMatchObject({ id: "calendar-home", selected: false });
  });
});
