import { assertTrustedSender, type TrustedRendererIdResolver } from "./security/ipcTrust";
import {
  informationChannels,
  registerInformationIpc,
  type InformationIpcOperations
} from "./informationIpc";

const trustedIds: TrustedRendererIdResolver = () => ({ shellId: 11, dockId: 22 });
const timestamp = "2026-09-02T16:00:00.000Z";

const calendarSnapshot = {
  generatedAt: timestamp,
  events: [],
  calendars: [{ id: "calendar-local", title: "Family", selected: true, source: "local" as const }],
  total: 0
};

const tasksSnapshot = {
  generatedAt: timestamp,
  tasks: [],
  reminders: [],
  taskLists: [{
    id: "local-inbox",
    source: "local" as const,
    title: "Inbox",
    selected: true,
    canEdit: true,
    canDelete: false,
    syncState: "local" as const
  }],
  checklists: [],
  checklistItems: [],
  total: 0
};

const googleSnapshot = {
  account: {
    state: "disconnected" as const,
    accountLabel: null,
    updatedAt: null
  },
  calendar: {
    state: "needs-action" as const,
    updatedAt: null,
    reason: "oauth-client-required" as const
  },
  tasks: {
    state: "needs-action" as const,
    updatedAt: null,
    reason: "oauth-client-required" as const
  },
  selectedCalendarIds: [],
  selectedTaskListIds: []
};

const cases = [
  {
    channel: "information:calendar:get",
    payload: { mode: "upcoming", offset: 0, limit: 25 },
    operation: "getCalendarDetail",
    expectedArguments: [{ mode: "upcoming", offset: 0, limit: 25 }],
    result: calendarSnapshot
  },
  {
    channel: "information:tasks:get",
    payload: { mode: "tasks", offset: 0, limit: 25 },
    operation: "getTasksDetail",
    expectedArguments: [{ mode: "tasks", offset: 0, limit: 25 }],
    result: tasksSnapshot
  },
  {
    channel: "information:mutate",
    payload: { kind: "task.complete", source: "local", taskId: "task-1", completed: true },
    operation: "applyInformationMutation",
    expectedArguments: [{ kind: "task.complete", source: "local", taskId: "task-1", completed: true }],
    result: { status: "committed" as const }
  },
  {
    channel: "google:get",
    payload: {},
    operation: "getGoogleConnection",
    expectedArguments: [],
    result: googleSnapshot
  },
  {
    channel: "google:client-id:configure",
    payload: { clientId: " 123-abc.apps.googleusercontent.com " },
    operation: "configureGoogleClientId",
    expectedArguments: ["123-abc.apps.googleusercontent.com"],
    result: googleSnapshot
  },
  {
    channel: "google:credentials:import",
    payload: {},
    operation: "importGoogleCredentials",
    expectedArguments: [],
    result: { status: "configured" as const, connection: googleSnapshot }
  },
  {
    channel: "google:setup:open",
    payload: { page: "calendar-api" },
    operation: "openGoogleSetupPage",
    expectedArguments: ["calendar-api"],
    result: undefined
  },
  {
    channel: "google:connect",
    payload: {},
    operation: "connectGoogle",
    expectedArguments: [],
    result: googleSnapshot
  },
  {
    channel: "google:connect:cancel",
    payload: {},
    operation: "cancelGoogleConnect",
    expectedArguments: [],
    result: googleSnapshot
  },
  {
    channel: "google:refresh",
    payload: { connection: "calendar" },
    operation: "refreshGoogle",
    expectedArguments: ["calendar"],
    result: googleSnapshot
  },
  {
    channel: "google:disconnect",
    payload: {},
    operation: "disconnectGoogle",
    expectedArguments: [],
    result: googleSnapshot
  },
  {
    channel: "google:calendar-selection:set",
    payload: { calendarIds: ["calendar-local"] },
    operation: "setGoogleCalendarSelection",
    expectedArguments: [["calendar-local"]],
    result: googleSnapshot
  },
  {
    channel: "google:task-list-selection:set",
    payload: { taskListIds: ["list-local"] },
    operation: "setGoogleTaskListSelection",
    expectedArguments: [["list-local"]],
    result: googleSnapshot
  },
  {
    channel: "information:provider-item:open",
    payload: { itemId: "event-local" },
    operation: "openInformationProviderItem",
    expectedArguments: ["event-local"],
    result: undefined
  }
] as const;

describe("semantic information IPC", () => {
  it("freezes the exact shell-only channel inventory", () => {
    expect(informationChannels).toEqual([
      "information:calendar:get",
      "information:tasks:get",
      "information:mutate",
      "google:get",
      "google:client-id:configure",
      "google:credentials:import",
      "google:setup:open",
      "google:connect",
      "google:connect:cancel",
      "google:refresh",
      "google:disconnect",
      "google:calendar-selection:set",
      "google:task-list-selection:set",
      "information:provider-item:open"
    ]);
  });

  it("rejects dock and untrusted senders, parses one envelope, and dispatches semantic arguments", async () => {
    const harness = createHarness();
    const operations = createOperations();
    registerInformationIpc({
      ipcMain: harness.ipcMain,
      trust: (event, channel) => assertTrustedSender(event.sender.id, channel, trustedIds),
      operations
    });

    expect(harness.channels()).toEqual(informationChannels);
    for (const entry of cases) {
      await expect(harness.dispatch(entry.channel, 22, entry.payload)).rejects.toThrow("Untrusted IPC sender");
      await expect(harness.dispatch(entry.channel, 99, entry.payload)).rejects.toThrow("Untrusted IPC sender");
      await expect(harness.dispatch(entry.channel, 11)).rejects.toThrow("exactly one payload envelope");
      await expect(harness.dispatch(entry.channel, 11, entry.payload, {})).rejects.toThrow("exactly one payload envelope");
      await expect(harness.dispatch(entry.channel, 11, entry.payload)).resolves.toEqual(entry.result);
      expect(operations[entry.operation]).toHaveBeenLastCalledWith(...entry.expectedArguments);
    }
  });

  it("rejects extra fields and every generic launch, provider-secret, path, and HTTP capability", async () => {
    const harness = createHarness();
    registerInformationIpc({
      ipcMain: harness.ipcMain,
      trust: (event, channel) => assertTrustedSender(event.sender.id, channel, trustedIds),
      operations: createOperations()
    });

    for (const entry of cases) {
      for (const extra of [
        { unexpected: true },
        { url: "https://attacker.example/" },
        { providerResourceId: "provider-secret" },
        { accessToken: "token-secret" },
        { path: "C:/Windows/System32/calc.exe" },
        { method: "POST", headers: { authorization: "Bearer secret" } }
      ]) {
        await expect(harness.dispatch(entry.channel, 11, { ...entry.payload, ...extra })).rejects.toThrow();
      }
    }
  });

  it("parses every operation result before returning it to the renderer", async () => {
    for (const entry of cases) {
      const harness = createHarness();
      const operations = createOperations();
      operations[entry.operation] = vi.fn().mockResolvedValue({ ...entry.result, unexpected: true }) as never;
      registerInformationIpc({
        ipcMain: harness.ipcMain,
        trust: (event, channel) => assertTrustedSender(event.sender.id, channel, trustedIds),
        operations
      });

      await expect(harness.dispatch(entry.channel, 11, entry.payload)).rejects.toThrow();
    }
  });

  it("registers and disposes idempotently without leaking duplicate handlers", () => {
    const harness = createHarness();
    const dependencies = {
      ipcMain: harness.ipcMain,
      trust: (event: { sender: { id: number } }, channel: (typeof informationChannels)[number]) =>
        assertTrustedSender(event.sender.id, channel, trustedIds),
      operations: createOperations()
    };

    const dispose = registerInformationIpc(dependencies);
    const duplicateDispose = registerInformationIpc(dependencies);
    expect(duplicateDispose).toBe(dispose);
    expect(harness.handle).toHaveBeenCalledTimes(informationChannels.length);

    dispose();
    dispose();
    duplicateDispose();
    expect(harness.removeHandler).toHaveBeenCalledTimes(informationChannels.length);
    expect(harness.channels()).toEqual([]);
  });
});

type RegisteredHandler = (event: { sender: { id: number } }, ...rawArguments: unknown[]) => unknown;

function createHarness() {
  const handlers = new Map<string, RegisteredHandler>();
  const handle = vi.fn((channel: string, handler: RegisteredHandler) => {
    if (handlers.has(channel)) throw new Error(`Duplicate handler: ${channel}`);
    handlers.set(channel, handler);
  });
  const removeHandler = vi.fn((channel: string) => {
    handlers.delete(channel);
  });
  const ipcMain = { handle, removeHandler } as unknown as Parameters<typeof registerInformationIpc>[0]["ipcMain"];

  return {
    ipcMain,
    handle,
    removeHandler,
    channels: () => [...handlers.keys()],
    dispatch: async (channel: (typeof informationChannels)[number], senderId: number, ...rawArguments: unknown[]) => {
      const handler = handlers.get(channel);
      if (!handler) throw new Error(`Missing registered handler: ${channel}`);
      return await handler({ sender: { id: senderId } }, ...rawArguments);
    }
  };
}

function createOperations(): InformationIpcOperations {
  return {
    getCalendarDetail: vi.fn().mockResolvedValue(calendarSnapshot),
    getTasksDetail: vi.fn().mockResolvedValue(tasksSnapshot),
    applyInformationMutation: vi.fn().mockResolvedValue({ status: "committed" }),
    getGoogleConnection: vi.fn().mockResolvedValue(googleSnapshot),
    configureGoogleClientId: vi.fn().mockResolvedValue(googleSnapshot),
    importGoogleCredentials: vi.fn().mockResolvedValue({ status: "configured", connection: googleSnapshot }),
    openGoogleSetupPage: vi.fn().mockResolvedValue(undefined),
    connectGoogle: vi.fn().mockResolvedValue(googleSnapshot),
    cancelGoogleConnect: vi.fn().mockResolvedValue(googleSnapshot),
    refreshGoogle: vi.fn().mockResolvedValue(googleSnapshot),
    disconnectGoogle: vi.fn().mockResolvedValue(googleSnapshot),
    setGoogleCalendarSelection: vi.fn().mockResolvedValue(googleSnapshot),
    setGoogleTaskListSelection: vi.fn().mockResolvedValue(googleSnapshot),
    openInformationProviderItem: vi.fn().mockResolvedValue(undefined)
  };
}
