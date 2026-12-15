import {
  defaultLocalInformationState,
  emptyGoogleInformationCache,
  type GoogleAccountSnapshot,
  type InformationDocumentV1
} from "../shared/information";
import { InformationService } from "./informationService";
import type { InformationStoreState } from "./informationStore";
import type { ConnectionStatus } from "./providerCoordinator";
import {
  GoogleConnectionFacadeService,
  type GoogleAccountConnectionPort,
  type GoogleCalendarSelectionPort,
  type GoogleProviderCoordinatorPort,
  type GoogleTaskListSelectionPort
} from "./googleConnectionFacade";

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

const connectedAccount: GoogleAccountSnapshot = {
  state: "connected",
  accountLabel: "owner@example.com",
  updatedAt: "2026-09-02T17:00:00.000Z"
};

function accountPort(account: GoogleAccountSnapshot = connectedAccount): GoogleAccountConnectionPort {
  return {
    snapshot: () => account,
    configureClientId: vi.fn(async () => account),
    connect: vi.fn(async () => account),
    cancel: vi.fn(async () => account),
    disconnect: vi.fn(async () => account)
  };
}

function coordinatorPort(): GoogleProviderCoordinatorPort {
  const health = {
    calendar: {
      state: "live",
      updatedAt: "2026-09-02T17:01:00.000Z"
    },
    tasks: {
      state: "offline",
      updatedAt: "2026-09-02T16:58:00.000Z",
      reason: "offline"
    }
  } as const;
  return {
    snapshot: () => health,
    refresh: vi.fn(async (connection: "calendar" | "tasks") => health[connection]),
    setStatus: vi.fn((_connection, status) => status)
  };
}

function calendarSelectionPort(ids: readonly string[] = ["calendar-family"]): GoogleCalendarSelectionPort {
  return {
    snapshot: () => ids,
    setCalendarSelection: vi.fn(async () => undefined)
  };
}

function taskListSelectionPort(ids: readonly string[] = ["tasks-inbox"]): GoogleTaskListSelectionPort {
  return {
    snapshot: () => ids,
    setTaskListSelection: vi.fn(async () => undefined)
  };
}

describe("GoogleConnectionFacadeService", () => {
  it("composes immutable account, independent provider health, and renderer-safe selections", () => {
    const facade = new GoogleConnectionFacadeService({
      accountService: accountPort(),
      coordinator: coordinatorPort(),
      informationService: { clearGoogleState: vi.fn(async () => undefined) },
      calendarSelection: calendarSelectionPort(),
      taskListSelection: taskListSelectionPort()
    });

    const snapshot = facade.snapshot();

    expect(snapshot).toEqual({
      account: connectedAccount,
      calendar: {
        state: "live",
        updatedAt: "2026-09-02T17:01:00.000Z"
      },
      tasks: {
        state: "offline",
        updatedAt: "2026-09-02T16:58:00.000Z",
        reason: "offline"
      },
      selectedCalendarIds: ["calendar-family"],
      selectedTaskListIds: ["tasks-inbox"]
    });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(() => {
      (snapshot.calendar as { state: string }).state = "error";
    }).toThrow();
    expect(facade.snapshot().calendar.state).toBe("live");
  });

  it("refreshes Calendar and Tasks concurrently after authorization and preserves independent results", async () => {
    let account = {
      state: "disconnected",
      accountLabel: null,
      updatedAt: null
    } as GoogleAccountSnapshot;
    const accountService = accountPort(account);
    accountService.snapshot = () => account;
    accountService.connect = vi.fn(async () => {
      account = connectedAccount;
      return account;
    });
    let calendarHealth: ConnectionStatus = { state: "disconnected", updatedAt: null };
    let tasksHealth: ConnectionStatus = { state: "disconnected", updatedAt: null };
    const calendarRefresh = deferred<ConnectionStatus>();
    const tasksRefresh = deferred<ConnectionStatus>();
    const coordinator: GoogleProviderCoordinatorPort = {
      snapshot: () => ({ calendar: calendarHealth, tasks: tasksHealth }),
      refresh: vi.fn(async (connection) => {
        const status = await (connection === "calendar" ? calendarRefresh.promise : tasksRefresh.promise);
        if (connection === "calendar") calendarHealth = status;
        else tasksHealth = status;
        return status;
      }),
      setStatus: vi.fn((_connection, status) => status)
    };
    const facade = new GoogleConnectionFacadeService({
      accountService,
      coordinator,
      informationService: { clearGoogleState: vi.fn(async () => undefined) },
      calendarSelection: calendarSelectionPort(),
      taskListSelection: taskListSelectionPort()
    });

    const connection = facade.connect();
    await Promise.resolve();
    await Promise.resolve();

    expect(coordinator.refresh).toHaveBeenCalledTimes(2);
    expect(coordinator.refresh).toHaveBeenCalledWith("calendar");
    expect(coordinator.refresh).toHaveBeenCalledWith("tasks");

    calendarRefresh.resolve({
      state: "live",
      updatedAt: "2026-09-02T17:02:00.000Z"
    });
    tasksRefresh.resolve({
      state: "needs-action",
      updatedAt: "2026-09-02T17:02:00.000Z",
      reason: "scope-required"
    });

    await expect(connection).resolves.toEqual(expect.objectContaining({
      account: connectedAccount,
      calendar: expect.objectContaining({ state: "live" }),
      tasks: expect.objectContaining({ state: "needs-action", reason: "scope-required" })
    }));
  });

  it("does not refresh providers when authorization does not connect the account", async () => {
    const needsAction: GoogleAccountSnapshot = {
      state: "needs-action",
      accountLabel: null,
      updatedAt: null,
      reason: "authorization-expired"
    };
    const accountService = accountPort(needsAction);
    accountService.connect = vi.fn(async () => needsAction);
    const coordinator = coordinatorPort();
    const facade = new GoogleConnectionFacadeService({
      accountService,
      coordinator,
      informationService: { clearGoogleState: vi.fn(async () => undefined) },
      calendarSelection: calendarSelectionPort(),
      taskListSelection: taskListSelectionPort()
    });

    await facade.connect();

    expect(coordinator.refresh).not.toHaveBeenCalled();
  });

  it("configures the Desktop client ID through the account service and returns the composed snapshot", async () => {
    let account: GoogleAccountSnapshot = {
      state: "unconfigured",
      accountLabel: null,
      updatedAt: null,
      reason: "oauth-client-required"
    };
    const accountService = accountPort(account);
    accountService.snapshot = () => account;
    accountService.configureClientId = vi.fn(async () => {
      account = { state: "disconnected", accountLabel: null, updatedAt: null };
      return account;
    });
    const facade = new GoogleConnectionFacadeService({
      accountService,
      coordinator: coordinatorPort(),
      informationService: { clearGoogleState: vi.fn(async () => undefined) },
      calendarSelection: calendarSelectionPort(),
      taskListSelection: taskListSelectionPort()
    });

    const snapshot = await facade.configureClientId("123-example.apps.googleusercontent.com");

    expect(accountService.configureClientId).toHaveBeenCalledWith("123-example.apps.googleusercontent.com");
    expect(snapshot.account.state).toBe("disconnected");
  });

  it("cancels an active authorization through the account service", async () => {
    let account: GoogleAccountSnapshot = {
      state: "connecting",
      accountLabel: null,
      updatedAt: null
    };
    const accountService = accountPort(account);
    accountService.snapshot = () => account;
    accountService.cancel = vi.fn(async () => {
      account = { state: "disconnected", accountLabel: null, updatedAt: null };
      return account;
    });
    const facade = new GoogleConnectionFacadeService({
      accountService,
      coordinator: coordinatorPort(),
      informationService: { clearGoogleState: vi.fn(async () => undefined) },
      calendarSelection: calendarSelectionPort(),
      taskListSelection: taskListSelectionPort()
    });

    const snapshot = await facade.cancel();

    expect(accountService.cancel).toHaveBeenCalledTimes(1);
    expect(snapshot.account.state).toBe("disconnected");
  });

  it("refreshes only the requested provider and returns its new health", async () => {
    let calendarHealth: ConnectionStatus = {
      state: "stale",
      updatedAt: "2026-09-02T16:00:00.000Z"
    };
    let tasksHealth: ConnectionStatus = {
      state: "offline",
      updatedAt: "2026-09-02T16:00:00.000Z",
      reason: "offline"
    };
    const coordinator: GoogleProviderCoordinatorPort = {
      snapshot: () => ({ calendar: calendarHealth, tasks: tasksHealth }),
      refresh: vi.fn(async (connection) => {
        const refreshed: ConnectionStatus = {
          state: "live",
          updatedAt: "2026-09-02T17:03:00.000Z"
        };
        if (connection === "calendar") calendarHealth = refreshed;
        else tasksHealth = refreshed;
        return refreshed;
      }),
      setStatus: vi.fn((_connection, status) => status)
    };
    const facade = new GoogleConnectionFacadeService({
      accountService: accountPort(),
      coordinator,
      informationService: { clearGoogleState: vi.fn(async () => undefined) },
      calendarSelection: calendarSelectionPort(),
      taskListSelection: taskListSelectionPort()
    });

    const snapshot = await facade.refresh("tasks");

    expect(coordinator.refresh).toHaveBeenCalledOnce();
    expect(coordinator.refresh).toHaveBeenCalledWith("tasks");
    expect(snapshot.calendar.state).toBe("stale");
    expect(snapshot.tasks).toEqual({
      state: "live",
      updatedAt: "2026-09-02T17:03:00.000Z"
    });
  });

  it("delegates opaque Calendar selection IDs and returns the persisted selection", async () => {
    let selectedIds: readonly string[] = ["calendar-family"];
    const selection: GoogleCalendarSelectionPort = {
      snapshot: () => selectedIds,
      setCalendarSelection: vi.fn(async (ids) => {
        selectedIds = [...ids];
      })
    };
    const facade = new GoogleConnectionFacadeService({
      accountService: accountPort(),
      coordinator: coordinatorPort(),
      informationService: { clearGoogleState: vi.fn(async () => undefined) },
      calendarSelection: selection,
      taskListSelection: taskListSelectionPort()
    });

    const snapshot = await facade.setCalendarSelection(["calendar-work"]);

    expect(selection.setCalendarSelection).toHaveBeenCalledWith(["calendar-work"]);
    expect(snapshot.selectedCalendarIds).toEqual(["calendar-work"]);
  });

  it("delegates up to twenty opaque task-list selection IDs and returns the persisted selection", async () => {
    let selectedIds: readonly string[] = [];
    const selection: GoogleTaskListSelectionPort = {
      snapshot: () => selectedIds,
      setTaskListSelection: vi.fn(async (ids) => {
        selectedIds = [...ids];
      })
    };
    const facade = new GoogleConnectionFacadeService({
      accountService: accountPort(),
      coordinator: coordinatorPort(),
      informationService: { clearGoogleState: vi.fn(async () => undefined) },
      calendarSelection: calendarSelectionPort(),
      taskListSelection: selection
    });
    const taskListIds = Array.from({ length: 20 }, (_, index) => `tasks-${index}`);

    const snapshot = await facade.setTaskListSelection(taskListIds);

    expect(selection.setTaskListSelection).toHaveBeenCalledWith(taskListIds);
    expect(snapshot.selectedTaskListIds).toEqual(taskListIds);
  });

  it("refreshes newly selected task lists after preserving the previous selection", async () => {
    let selectedIds: readonly string[] = ["tasks-inbox"];
    const synced: string[][] = [];
    const coordinator = coordinatorPort();
    coordinator.refresh = vi.fn(async () => {
      synced.push([...selectedIds]);
      return { state: "live" as const, updatedAt: "2026-09-02T17:03:00.000Z" };
    });
    const facade = new GoogleConnectionFacadeService({
      accountService: accountPort(), coordinator,
      informationService: { clearGoogleState: vi.fn(async () => undefined) },
      calendarSelection: calendarSelectionPort(),
      taskListSelection: {
        snapshot: () => selectedIds,
        setTaskListSelection: async ids => { selectedIds = [...ids]; }
      }
    });

    expect((await facade.setTaskListSelection(["tasks-inbox", "tasks-work"])).selectedTaskListIds)
      .toEqual(["tasks-inbox", "tasks-work"]);
    expect(synced).toEqual([["tasks-inbox", "tasks-work"]]);
    await facade.setTaskListSelection([]);
    expect(selectedIds).toEqual([]);
    expect(synced).toHaveLength(1);
  });

  it("disconnects tokens before clearing only Google data and both provider rows", async () => {
    const events: string[] = [];
    let account = connectedAccount;
    const accountService = accountPort(account);
    accountService.snapshot = () => account;
    accountService.disconnect = vi.fn(async () => {
      events.push("account.disconnect-after-revocation-failure");
      account = {
        state: "disconnected",
        accountLabel: null,
        updatedAt: "2026-09-02T17:04:00.000Z"
      };
      return account;
    });
    const timestamp = "2026-09-02T17:00:00.000Z";
    const document: InformationDocumentV1 = {
      version: 1,
      local: {
        ...structuredClone(defaultLocalInformationState),
        tasks: [{
          id: "local-task",
          source: "local",
          taskListId: "local-inbox",
          title: "Keep local task",
          notes: "",
          dueDate: null,
          completed: false,
          important: false,
          position: 0,
          createdAt: timestamp,
          updatedAt: timestamp
        }],
        reminders: [{
          id: "local-reminder",
          source: "local",
          title: "Keep local reminder",
          notes: "",
          dueAt: "2026-09-03T17:00:00.000Z",
          completed: false,
          checklistId: null,
          createdAt: timestamp,
          updatedAt: timestamp
        }]
      },
      google: {
        ...structuredClone(emptyGoogleInformationCache),
        calendars: [{
          id: "calendar-family",
          providerResourceId: "provider-calendar-family",
          providerRevision: null,
          title: "Family",
          selected: true,
          color: null,
          updatedAt: timestamp
        }],
        taskLists: [{
          id: "tasks-inbox",
          providerResourceId: "provider-tasks-inbox",
          providerRevision: null,
          title: "Tasks inbox",
          selected: true,
          updatedAt: timestamp
        }],
        sync: { calendar: timestamp, tasks: timestamp }
      }
    };
    const originalLocal = structuredClone(document.local);
    let informationState: InformationStoreState = {
      document,
      readOnly: false,
      recovery: "none"
    };
    const store = {
      load: vi.fn(async () => structuredClone(informationState)),
      snapshot: vi.fn(() => structuredClone(informationState)),
      transact: vi.fn(async (mutate: (current: InformationDocumentV1) => InformationDocumentV1) => {
        informationState = {
          ...informationState,
          document: mutate(informationState.document)
        };
        return structuredClone(informationState);
      })
    };
    const information = new InformationService({ store });
    await information.initialize();
    const informationService = {
      clearGoogleState: vi.fn(async () => {
        events.push("information.clearGoogleState");
        return information.clearGoogleState();
      })
    };
    let calendarHealth: ConnectionStatus = {
      state: "live",
      updatedAt: "2026-09-02T17:00:00.000Z"
    };
    let tasksHealth: ConnectionStatus = {
      state: "needs-action",
      updatedAt: "2026-09-02T17:00:00.000Z",
      reason: "scope-required"
    };
    const coordinator: GoogleProviderCoordinatorPort = {
      snapshot: () => ({ calendar: calendarHealth, tasks: tasksHealth }),
      refresh: vi.fn(async (connection) => connection === "calendar" ? calendarHealth : tasksHealth),
      setStatus: vi.fn((connection, status) => {
        events.push(`coordinator.${connection}.${status.state}`);
        if (connection === "calendar") calendarHealth = status;
        else tasksHealth = status;
        return status;
      })
    };
    const facade = new GoogleConnectionFacadeService({
      accountService,
      coordinator,
      informationService,
      calendarSelection: {
        snapshot: () => store.snapshot().document.google.calendars
          .filter(({ selected }) => selected)
          .map(({ id }) => id),
        setCalendarSelection: vi.fn(async () => undefined)
      },
      taskListSelection: {
        snapshot: () => store.snapshot().document.google.taskLists
          .filter(({ selected }) => selected)
          .map(({ id }) => id),
        setTaskListSelection: vi.fn(async () => undefined)
      }
    });

    const snapshot = await facade.disconnect();

    expect(events).toEqual([
      "account.disconnect-after-revocation-failure",
      "information.clearGoogleState",
      "coordinator.calendar.disconnected",
      "coordinator.tasks.disconnected"
    ]);
    expect(informationService.clearGoogleState).toHaveBeenCalledOnce();
    expect(store.transact).toHaveBeenCalledOnce();
    expect(store.snapshot().document.local).toEqual(originalLocal);
    expect(store.snapshot().document.google).toEqual(emptyGoogleInformationCache);
    expect(snapshot).toEqual({
      account: {
        state: "disconnected",
        accountLabel: null,
        updatedAt: "2026-09-02T17:04:00.000Z"
      },
      calendar: { state: "disconnected", updatedAt: null },
      tasks: { state: "disconnected", updatedAt: null },
      selectedCalendarIds: [],
      selectedTaskListIds: []
    });
  });
});
