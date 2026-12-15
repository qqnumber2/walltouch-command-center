import { assertTrustedSender, type TrustedRendererIdResolver } from "./security/ipcTrust";
import { hueChannels, registerHueIpc, type HueIpcOperations } from "./hueIpc";

const trustedIds: TrustedRendererIdResolver = () => ({ shellId: 11, dockId: 22 });
const runtimeSnapshot = {
  connection: {
    state: "connected" as const,
    bridge: { id: "bridge-1", name: "Kitchen Bridge", address: "192.168.1.20", port: 443 },
    candidates: [],
    linkButtonDeadline: null,
    message: null,
    updatedAt: "2026-09-02T18:00:00.000Z"
  },
  smartHome: {
    bridges: [{ id: "bridge-1", name: "Kitchen Bridge", reachable: true }],
    rooms: [],
    zones: [],
    lights: [],
    scenes: [],
    recentCommands: []
  }
};

const cases = [
  { channel: "hue:get", payload: {}, operation: "getHueConnection", expectedArguments: [] },
  { channel: "hue:discover", payload: {}, operation: "discoverHueBridges", expectedArguments: [{}] },
  {
    channel: "hue:discover",
    payload: { manualAddress: "192.168.1.20" },
    operation: "discoverHueBridges",
    expectedArguments: [{ manualAddress: "192.168.1.20" }]
  },
  { channel: "hue:pair", payload: { bridgeId: "bridge-1" }, operation: "pairHueBridge", expectedArguments: [{ bridgeId: "bridge-1" }] },
  { channel: "hue:disconnect", payload: {}, operation: "disconnectHue", expectedArguments: [] },
  { channel: "hue:refresh", payload: {}, operation: "refreshHue", expectedArguments: [] },
  {
    channel: "hue:command",
    payload: { command: { kind: "set-light", lightId: "light-1", brightnessPercent: 72 } },
    operation: "sendHueCommand",
    expectedArguments: [{ kind: "set-light", lightId: "light-1", brightnessPercent: 72 }]
  }
] as const;

describe("semantic Hue IPC", () => {
  it("freezes the exact shell-only channel inventory", () => {
    expect(hueChannels).toEqual([
      "hue:get",
      "hue:discover",
      "hue:pair",
      "hue:disconnect",
      "hue:refresh",
      "hue:command"
    ]);
  });

  it("trusts before parsing, requires one envelope, and dispatches semantic operations", async () => {
    const harness = createHarness();
    const operations = createOperations();
    registerHueIpc({
      ipcMain: harness.ipcMain,
      trust: (event, channel) => assertTrustedSender(event.sender.id, channel, trustedIds),
      operations
    });

    expect(harness.channels()).toEqual(hueChannels);
    for (const entry of cases) {
      await expect(harness.dispatch(entry.channel, 22, { malformed: true })).rejects.toThrow("Untrusted IPC sender");
      await expect(harness.dispatch(entry.channel, 99, entry.payload)).rejects.toThrow("Untrusted IPC sender");
      await expect(harness.dispatch(entry.channel, 11)).rejects.toThrow("exactly one payload envelope");
      await expect(harness.dispatch(entry.channel, 11, entry.payload, {})).rejects.toThrow("exactly one payload envelope");
      await expect(harness.dispatch(entry.channel, 11, entry.payload)).resolves.toEqual(runtimeSnapshot);
      expect(operations[entry.operation]).toHaveBeenLastCalledWith(...entry.expectedArguments);
    }
  });

  it("rejects malformed and generic transport-shaped payloads", async () => {
    const harness = createHarness();
    registerHueIpc({
      ipcMain: harness.ipcMain,
      trust: (event, channel) => assertTrustedSender(event.sender.id, channel, trustedIds),
      operations: createOperations()
    });

    for (const entry of cases) {
      for (const extra of [
        { url: "https://attacker.example/" },
        { host: "attacker.example" },
        { path: "/clip/v2/resource" },
        { method: "PUT" },
        { fetch: true },
        { resource: { type: "light" } },
        { applicationKey: "secret" }
      ]) {
        await expect(harness.dispatch(entry.channel, 11, { ...entry.payload, ...extra })).rejects.toThrow();
      }
    }
    await expect(harness.dispatch("hue:command", 11, {
      command: { kind: "set-light", lightId: "light-1" }
    })).rejects.toThrow();
  });

  it("parses service snapshots before returning them to the renderer", async () => {
    const harness = createHarness();
    const operations = createOperations();
    operations.getHueConnection = vi.fn().mockResolvedValue({ ...runtimeSnapshot, applicationKey: "secret" });
    registerHueIpc({
      ipcMain: harness.ipcMain,
      trust: (event, channel) => assertTrustedSender(event.sender.id, channel, trustedIds),
      operations
    });

    await expect(harness.dispatch("hue:get", 11, {})).rejects.toThrow();
  });

  it("registers and disposes idempotently", () => {
    const harness = createHarness();
    const dependencies = {
      ipcMain: harness.ipcMain,
      trust: (event: { sender: { id: number } }, channel: (typeof hueChannels)[number]) =>
        assertTrustedSender(event.sender.id, channel, trustedIds),
      operations: createOperations()
    };

    const dispose = registerHueIpc(dependencies);
    const duplicateDispose = registerHueIpc(dependencies);
    expect(duplicateDispose).toBe(dispose);
    expect(harness.handle).toHaveBeenCalledTimes(hueChannels.length);

    dispose();
    dispose();
    duplicateDispose();
    expect(harness.removeHandler).toHaveBeenCalledTimes(hueChannels.length);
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
  const removeHandler = vi.fn((channel: string) => handlers.delete(channel));
  const ipcMain = { handle, removeHandler } as unknown as Parameters<typeof registerHueIpc>[0]["ipcMain"];
  return {
    ipcMain,
    handle,
    removeHandler,
    channels: () => [...handlers.keys()],
    dispatch: async (channel: (typeof hueChannels)[number], senderId: number, ...rawArguments: unknown[]) => {
      const handler = handlers.get(channel);
      if (!handler) throw new Error(`Missing registered handler: ${channel}`);
      return await handler({ sender: { id: senderId } }, ...rawArguments);
    }
  };
}

function createOperations(): HueIpcOperations {
  return {
    getHueConnection: vi.fn().mockResolvedValue(runtimeSnapshot),
    discoverHueBridges: vi.fn().mockResolvedValue(runtimeSnapshot),
    pairHueBridge: vi.fn().mockResolvedValue(runtimeSnapshot),
    disconnectHue: vi.fn().mockResolvedValue(runtimeSnapshot),
    refreshHue: vi.fn().mockResolvedValue(runtimeSnapshot),
    sendHueCommand: vi.fn().mockResolvedValue(runtimeSnapshot)
  };
}
