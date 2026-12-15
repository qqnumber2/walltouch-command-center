import { assertTrustedSender, type TrustedRendererIdResolver } from "./security/ipcTrust";
import { spotifyChannels, registerSpotifyIpc, type SpotifyIpcOperations } from "./spotifyIpc";

const trustedIds: TrustedRendererIdResolver = () => ({ shellId: 11, dockId: 22 });
const runtimeSnapshot = {
  connection: {
    state: "unconfigured" as const,
    clientIdConfigured: false,
    account: null,
    authorizationExpiresAt: null,
    message: null,
    updatedAt: null
  },
  media: {
    currentItem: null,
    playbackState: "stopped" as const,
    progressSeconds: 0,
    volumePercent: 0,
    queuePreview: [],
    selectedDevice: null,
    savedContent: [],
    devices: [],
    shuffle: false,
    repeat: "off" as const,
    restrictions: [],
    confirmedAt: "2026-09-02T18:00:00.000Z",
    stale: true
  },
  devices: [],
  playlists: [],
  search: null,
  commands: []
};

const clientId = "0123456789abcdef0123456789abcdef";
const search = { query: "Miles Davis", types: ["track" as const], limit: 10, offset: 0 };
const contentUri = "spotify:track:4uLU6hMCjMI75M1A2tKUQC";
const cases = [
  { channel: "spotify:setup:open", payload: {}, operation: "openSpotifyDeveloperDashboard", expectedArguments: [] },
  { channel: "spotify:content:open", payload: { uri: contentUri }, operation: "openSpotifyContent", expectedArguments: [contentUri] },
  { channel: "spotify:get", payload: {}, operation: "getSpotifyConnection", expectedArguments: [] },
  { channel: "spotify:client-id:configure", payload: { clientId }, operation: "configureSpotifyClient", expectedArguments: [clientId] },
  { channel: "spotify:connect", payload: {}, operation: "connectSpotify", expectedArguments: [] },
  { channel: "spotify:connect:cancel", payload: {}, operation: "cancelSpotifyConnect", expectedArguments: [] },
  { channel: "spotify:disconnect", payload: {}, operation: "disconnectSpotify", expectedArguments: [] },
  { channel: "spotify:refresh", payload: {}, operation: "refreshSpotify", expectedArguments: [] },
  { channel: "spotify:command", payload: { command: { kind: "pause" as const } }, operation: "sendSpotifyCommand", expectedArguments: [{ kind: "pause" }] },
  { channel: "spotify:search", payload: search, operation: "searchSpotify", expectedArguments: [search] },
  { channel: "spotify:playlists", payload: {}, operation: "loadSpotifyPlaylists", expectedArguments: [0] },
  { channel: "spotify:playlists", payload: { offset: 24 }, operation: "loadSpotifyPlaylists", expectedArguments: [24] },
  { channel: "spotify:collection", payload: { uri: "spotify:playlist:0123456789ABCDEFGHIJKL", offset: 0 }, operation: "browseSpotifyCollection", expectedArguments: [{ uri: "spotify:playlist:0123456789ABCDEFGHIJKL", offset: 0 }] },
  { channel: "spotify:surface:set", payload: { surface: "media" as const }, operation: "setSpotifySurface", expectedArguments: ["media"] }
] as const;

describe("semantic Spotify IPC", () => {
  it("freezes the exact shell-only channel inventory", () => {
    expect(spotifyChannels).toEqual([
      "spotify:setup:open",
      "spotify:content:open",
      "spotify:get",
      "spotify:client-id:configure",
      "spotify:connect",
      "spotify:connect:cancel",
      "spotify:disconnect",
      "spotify:refresh",
      "spotify:command",
      "spotify:search",
      "spotify:playlists",
      "spotify:collection",
      "spotify:surface:set"
    ]);
  });

  it("trusts before parsing, requires one envelope, and dispatches semantic operations", async () => {
    const harness = createHarness();
    const operations = createOperations();
    registerSpotifyIpc({
      ipcMain: harness.ipcMain,
      trust: (event, channel) => assertTrustedSender(event.sender.id, channel, trustedIds),
      operations
    });

    expect(harness.channels()).toEqual(spotifyChannels);
    for (const entry of cases) {
      await expect(harness.dispatch(entry.channel, 22, { malformed: true })).rejects.toThrow("Untrusted IPC sender");
      await expect(harness.dispatch(entry.channel, 99, entry.payload)).rejects.toThrow("Untrusted IPC sender");
      await expect(harness.dispatch(entry.channel, 11)).rejects.toThrow("exactly one payload envelope");
      await expect(harness.dispatch(entry.channel, 11, entry.payload, {})).rejects.toThrow("exactly one payload envelope");
      await expect(harness.dispatch(entry.channel, 11, entry.payload)).resolves.toEqual(
        entry.channel === "spotify:surface:set" || entry.channel === "spotify:setup:open" || entry.channel === "spotify:content:open" ? undefined : runtimeSnapshot
      );
      expect(operations[entry.operation]).toHaveBeenLastCalledWith(...entry.expectedArguments);
    }
  });

  it("rejects malformed and transport-shaped payloads", async () => {
    const harness = createHarness();
    registerSpotifyIpc({
      ipcMain: harness.ipcMain,
      trust: (event, channel) => assertTrustedSender(event.sender.id, channel, trustedIds),
      operations: createOperations()
    });

    for (const entry of cases) {
      for (const extra of [
        { url: "https://api.spotify.com/v1/me" },
        { token: "secret" },
        { clientSecret: "secret" },
        { host: "attacker.example" },
        { path: "/v1/me" },
        { method: "GET" },
        { fetch: true }
      ]) {
        await expect(harness.dispatch(entry.channel, 11, { ...entry.payload, ...extra })).rejects.toThrow();
      }
    }
    await expect(harness.dispatch("spotify:command", 11, { command: { kind: "play", uris: ["https://attacker.example/track"] } })).rejects.toThrow();
    for (const uri of ["https://evil.test/a", "spotify:track:../../evil", "spotify:track:4uLU6hMCjMI75M1A2tKUQC?x=1", "spotify:unknown:4uLU6hMCjMI75M1A2tKUQC"]) {
      await expect(harness.dispatch("spotify:content:open", 11, { uri })).rejects.toThrow();
    }
    await expect(harness.dispatch("spotify:search", 11, { ...search, types: ["track", "track"] })).rejects.toThrow();
    for (const offset of [-1, 0.5, 100001, "24", null]) await expect(harness.dispatch("spotify:playlists", 11, { offset })).rejects.toThrow();
  });

  it("parses service snapshots before returning them to the renderer", async () => {
    const harness = createHarness();
    const operations = createOperations();
    operations.getSpotifyConnection = vi.fn().mockResolvedValue({ ...runtimeSnapshot, accessToken: "secret" });
    registerSpotifyIpc({
      ipcMain: harness.ipcMain,
      trust: (event, channel) => assertTrustedSender(event.sender.id, channel, trustedIds),
      operations
    });

    await expect(harness.dispatch("spotify:get", 11, {})).rejects.toThrow();
  });

  it("registers and disposes idempotently", () => {
    const harness = createHarness();
    const dependencies = {
      ipcMain: harness.ipcMain,
      trust: (event: { sender: { id: number } }, channel: (typeof spotifyChannels)[number]) =>
        assertTrustedSender(event.sender.id, channel, trustedIds),
      operations: createOperations()
    };

    const dispose = registerSpotifyIpc(dependencies);
    const duplicateDispose = registerSpotifyIpc(dependencies);
    expect(duplicateDispose).toBe(dispose);
    expect(harness.handle).toHaveBeenCalledTimes(spotifyChannels.length);

    dispose();
    dispose();
    duplicateDispose();
    expect(harness.removeHandler).toHaveBeenCalledTimes(spotifyChannels.length);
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
  const ipcMain = { handle, removeHandler } as unknown as Parameters<typeof registerSpotifyIpc>[0]["ipcMain"];
  return {
    ipcMain,
    handle,
    removeHandler,
    channels: () => [...handlers.keys()],
    dispatch: async (channel: (typeof spotifyChannels)[number], senderId: number, ...rawArguments: unknown[]) => {
      const handler = handlers.get(channel);
      if (!handler) throw new Error(`Missing registered handler: ${channel}`);
      return await handler({ sender: { id: senderId } }, ...rawArguments);
    }
  };
}

function createOperations(): SpotifyIpcOperations {
  return {
    openSpotifyDeveloperDashboard: vi.fn().mockResolvedValue(undefined),
    openSpotifyContent: vi.fn().mockResolvedValue(undefined),
    getSpotifyConnection: vi.fn().mockResolvedValue(runtimeSnapshot),
    configureSpotifyClient: vi.fn().mockResolvedValue(runtimeSnapshot),
    connectSpotify: vi.fn().mockResolvedValue(runtimeSnapshot),
    cancelSpotifyConnect: vi.fn().mockResolvedValue(runtimeSnapshot),
    disconnectSpotify: vi.fn().mockResolvedValue(runtimeSnapshot),
    refreshSpotify: vi.fn().mockResolvedValue(runtimeSnapshot),
    sendSpotifyCommand: vi.fn().mockResolvedValue(runtimeSnapshot),
    searchSpotify: vi.fn().mockResolvedValue(runtimeSnapshot),
    loadSpotifyPlaylists: vi.fn().mockResolvedValue(runtimeSnapshot),
    browseSpotifyCollection: vi.fn().mockResolvedValue(runtimeSnapshot),
    setSpotifySurface: vi.fn().mockResolvedValue(undefined)
  };
}

