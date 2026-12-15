import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ShellApi } from "../shared/contracts";
import { createProvisioningState } from "../shared/provisioning";

const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn<(channel: string, ...args: unknown[]) => Promise<unknown>>(async () => ({ status: "launched" as const })),
  send: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}));

vi.mock("electron", () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: {
    invoke: electron.invoke,
    send: electron.send,
    on: electron.on,
    removeListener: electron.removeListener
  }
}));

describe("shell preload", () => {
  it("validates TV sharing requests and responses across the four fixed commands", async () => {
    await import("./shell");
    const api = (electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi).tvRemote!.sharing!;
    electron.invoke.mockResolvedValueOnce([{ id: "window:55:0", name: "Video", kind: "window" }])
      .mockResolvedValueOnce({ state: "idle" }).mockResolvedValueOnce({ state: "sharing", sourceName: "Video" }).mockResolvedValueOnce({ state: "idle" });
    await api.listSources(); await api.getStatus(); await api.start({ sourceId: "window:55:0", fit: "contain" }); await api.stop();
    expect(electron.invoke.mock.calls).toEqual([["tv:share:sources", {}], ["tv:share:status", {}], ["tv:share:start", { sourceId: "window:55:0", fit: "contain" }], ["tv:share:stop", {}]]);
    await expect(api.start({ sourceId: "window:55:0", fit: "stretch" as never })).rejects.toThrow();
    expect(electron.invoke).toHaveBeenCalledTimes(4);
    electron.invoke.mockResolvedValueOnce({ state: "unknown" });
    await expect(api.getStatus()).rejects.toThrow();
  });
  it("exposes fixed TV commands and validates keys before IPC", async () => {
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;
    await api.tvRemote!.mirrorDisplay();
    await api.tvRemote!.sendTvKey("KEY_VOLUP");
    expect(electron.invoke.mock.calls).toEqual([["tv:mirror", {}], ["tv:key", { key: "KEY_VOLUP" }]]);
    await expect(api.tvRemote!.sendTvKey("KEY_FACTORY" as never)).rejects.toThrow();
    expect(electron.invoke).toHaveBeenCalledTimes(2);
  });
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("exposes a payload-free semantic ChatGPT desktop launch", async () => {
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.launchChatGptDesktop()).resolves.toEqual({ status: "launched" });
    expect(electron.invoke).toHaveBeenCalledExactlyOnceWith("applications:launch-chatgpt");
    expect(electron.invoke.mock.calls[0]).toHaveLength(1);
  });

  it("uses the provisioning runtime's strict envelope convention", async () => {
    electron.invoke
      .mockResolvedValueOnce(provisioningSnapshot())
      .mockResolvedValueOnce(provisioningSnapshot())
      .mockResolvedValueOnce(provisioningSnapshot())
      .mockResolvedValueOnce(provisioningSnapshot())
      .mockResolvedValueOnce(provisioningSnapshot())
      .mockResolvedValueOnce(provisioningSnapshot())
      .mockResolvedValueOnce([{ id: 42, displayLabel: "Boston, Massachusetts" }])
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ status: "canceled" });
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.getProvisioning()).resolves.toMatchObject({ ready: true });
    await expect(api.runProvisioningStep("weather", { weatherQuery: "Boston" })).resolves.toMatchObject({ ready: true });
    await expect(api.repairProvisioning()).resolves.toMatchObject({ ready: true });
    await expect(api.launchProvisioningProvider("photos")).resolves.toMatchObject({ ready: true });
    await expect(api.confirmProvisioningProvider("photos", true)).resolves.toMatchObject({ ready: true });
    await expect(api.retryProvisioningStep("weather")).resolves.toMatchObject({ ready: true });
    await expect(api.searchWeatherLocations("Boston")).resolves.toEqual([{ id: 42, displayLabel: "Boston, Massachusetts" }]);
    await expect(api.openProvisioningSettings("display")).resolves.toBeUndefined();
    await expect(api.exportProvisioningReport()).resolves.toEqual({ status: "canceled" });

    expect(electron.invoke.mock.calls).toEqual([
      ["provisioning:get"],
      ["provisioning:run-step", { id: "weather", input: { weatherQuery: "Boston" } }],
      ["provisioning:repair"],
      ["provisioning:launch-provider", { id: "photos" }],
      ["provisioning:confirm-provider", { id: "photos", confirmed: true }],
      ["provisioning:retry-step", { id: "weather" }],
      ["provisioning:search-weather", { query: "Boston" }],
      ["provisioning:open-settings", { page: "display" }],
      ["provisioning:export-report"]
    ]);
  });

  it("exposes cooking wake control as a fixed semantic command", async () => {
    electron.invoke.mockResolvedValueOnce({ active: true });
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.setCookingWakeLock(true)).resolves.toEqual({ active: true });
    expect(electron.invoke).toHaveBeenCalledExactlyOnceWith("cooking:set-wake-lock", { active: true });
  });

  it("keeps recipe transfer paths main-owned behind payload-free semantic commands", async () => {
    electron.invoke
      .mockResolvedValueOnce({ status: "saved", filename: "WallTouch-recipes-2026-09-01.json", recipeCount: 2 })
      .mockResolvedValueOnce({ status: "restored", filename: "family-recipes.json", recipeCount: 3 });
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.exportRecipes()).resolves.toMatchObject({ status: "saved", recipeCount: 2 });
    await expect(api.restoreRecipes()).resolves.toMatchObject({ status: "restored", recipeCount: 3 });
    expect(electron.invoke.mock.calls).toEqual([
      ["recipes:export", {}],
      ["recipes:restore", {}]
    ]);
  });

  it("rejects malformed provisioning snapshots before exposing them to the renderer", async () => {
    electron.invoke.mockResolvedValue({ ready: true });
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.getProvisioning()).rejects.toThrow();
  });

  it("exposes only validated embedded-local geometry and validated lifecycle status", async () => {
    electron.invoke.mockResolvedValue(undefined);
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;
    const viewport = { moduleId: "trafficLab" as const, bounds: { x: 0, y: 80, width: 700, height: 800 }, dockTop: 900 };
    await expect(api.setEmbeddedLocalViewport(viewport)).resolves.toBeUndefined();
    expect(electron.invoke).toHaveBeenCalledWith("embedded-local-app:viewport", viewport);
    await expect(api.setEmbeddedLocalViewport({ ...viewport, url: "http://127.0.0.1:47831/" } as never)).rejects.toThrow();

    const callback = vi.fn();
    const unsubscribe = api.onEmbeddedLocalAppStatus(callback);
    const listener = electron.on.mock.calls.find(([channel]) => channel === "embedded-local-app:status")?.[1] as (_event: unknown, value: unknown) => void;
    listener({}, { moduleId: "trafficLab", state: "ready" });
    expect(callback).toHaveBeenCalledWith({ moduleId: "trafficLab", state: "ready" });
    expect(() => listener({}, { moduleId: "trafficLab", state: "error", secret: "stack" })).toThrow();
    unsubscribe();
    expect(electron.removeListener).toHaveBeenCalledWith("embedded-local-app:status", listener);
  });

  it("exposes recipe images only as parsed local capability results", async () => {
    const assetUrl = `walltouch-media://recipe/${"c".repeat(64)}`;
    electron.invoke.mockResolvedValueOnce({ status: "ready", assetUrl });
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.getRecipeImage("weeknight-lemon-chicken")).resolves.toEqual({ status: "ready", assetUrl });
    expect(electron.invoke).toHaveBeenCalledExactlyOnceWith("recipes:image:get", { recipeId: "weeknight-lemon-chicken" });

    electron.invoke.mockResolvedValueOnce({ status: "ready", assetUrl: "https://images.example/a.jpg", apiKey: "secret" });
    await expect(api.getRecipeImage("weeknight-lemon-chicken")).rejects.toThrow();
  });

  it("uses strict recipe-image settings envelopes and never accepts a key in returned settings", async () => {
    electron.invoke
      .mockResolvedValueOnce({ configured: false, source: "none" })
      .mockResolvedValueOnce({ configured: true, source: "saved" })
      .mockResolvedValueOnce({ configured: true, source: "environment" })
      .mockResolvedValueOnce(undefined);
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;
    await expect(api.getRecipeImageSettings()).resolves.toEqual({ configured: false, source: "none" });
    await expect(api.configureRecipeImageKey(" private-key ")).resolves.toEqual({ configured: true, source: "saved" });
    await expect(api.configureRecipeImageKey(null)).resolves.toEqual({ configured: true, source: "environment" });
    await expect(api.openRecipeImageSetup()).resolves.toBeUndefined();
    expect(electron.invoke.mock.calls).toEqual([
      ["recipes:image:settings:get", {}],
      ["recipes:image:key:configure", { key: "private-key" }],
      ["recipes:image:key:configure", { key: null }],
      ["recipes:image:setup:open", {}]
    ]);
    electron.invoke.mockResolvedValueOnce({ configured: true, source: "saved", key: "private-key" });
    await expect(api.getRecipeImageSettings()).rejects.toThrow();
  });

  it("maps the semantic information API to strict fixed-channel envelopes", async () => {
    electron.invoke
      .mockResolvedValueOnce(calendarSnapshot())
      .mockResolvedValueOnce(tasksSnapshot())
      .mockResolvedValueOnce({ status: "committed" })
      .mockResolvedValueOnce(googleSnapshot())
      .mockResolvedValueOnce(googleSnapshot())
      .mockResolvedValueOnce({ status: "configured", connection: googleSnapshot() })
      .mockResolvedValueOnce(googleSnapshot())
      .mockResolvedValueOnce(googleSnapshot())
      .mockResolvedValueOnce(googleSnapshot())
      .mockResolvedValueOnce(googleSnapshot())
      .mockResolvedValueOnce(googleSnapshot())
      .mockResolvedValueOnce(googleSnapshot())
      .mockResolvedValueOnce(undefined);
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.getCalendarDetail({ mode: "upcoming", offset: 0, limit: 25 })).resolves.toEqual(calendarSnapshot());
    await expect(api.getTasksDetail({ mode: "tasks", offset: 0, limit: 25 })).resolves.toEqual(tasksSnapshot());
    await expect(api.applyInformationMutation({
      kind: "task.complete", source: "local", taskId: "task-1", completed: true
    })).resolves.toEqual({ status: "committed" });
    await expect(api.getGoogleConnection()).resolves.toEqual(googleSnapshot());
    await expect(api.configureGoogleClientId(null)).resolves.toEqual(googleSnapshot());
    await expect(api.importGoogleCredentials()).resolves.toEqual({ status: "configured", connection: googleSnapshot() });
    await expect(api.connectGoogle()).resolves.toEqual(googleSnapshot());
    await expect(api.cancelGoogleConnect()).resolves.toEqual(googleSnapshot());
    await expect(api.refreshGoogle("calendar")).resolves.toEqual(googleSnapshot());
    await expect(api.disconnectGoogle()).resolves.toEqual(googleSnapshot());
    await expect(api.setGoogleCalendarSelection(["calendar-1"])).resolves.toEqual(googleSnapshot());
    await expect(api.setGoogleTaskListSelection(["list-1"])).resolves.toEqual(googleSnapshot());
    await expect(api.openInformationProviderItem("event-1")).resolves.toBeUndefined();

    expect(electron.invoke.mock.calls).toEqual([
      ["information:calendar:get", { mode: "upcoming", offset: 0, limit: 25 }],
      ["information:tasks:get", { mode: "tasks", offset: 0, limit: 25 }],
      ["information:mutate", { kind: "task.complete", source: "local", taskId: "task-1", completed: true }],
      ["google:get", {}],
      ["google:client-id:configure", { clientId: null }],
      ["google:credentials:import", {}],
      ["google:connect", {}],
      ["google:connect:cancel", {}],
      ["google:refresh", { connection: "calendar" }],
      ["google:disconnect", {}],
      ["google:calendar-selection:set", { calendarIds: ["calendar-1"] }],
      ["google:task-list-selection:set", { taskListIds: ["list-1"] }],
      ["information:provider-item:open", { itemId: "event-1" }]
    ]);
  });

  it("rejects malformed information requests before invoking main", async () => {
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.getCalendarDetail({ mode: "upcoming", offset: 0, limit: 25, url: "https://attacker.example" } as never)).rejects.toThrow();
    await expect(api.applyInformationMutation({
      kind: "task.complete", source: "local", taskId: "task-1", completed: true, accessToken: "secret"
    } as never)).rejects.toThrow();
    await expect(api.configureGoogleClientId("https://accounts.google.com")).rejects.toThrow();
    await expect(api.openGoogleSetupPage("https://example.invalid" as never)).rejects.toThrow();
    await expect(api.refreshGoogle("contacts" as never)).rejects.toThrow();
    await expect(api.setGoogleCalendarSelection(["provider/id"])).rejects.toThrow();
    await expect(api.openInformationProviderItem("https://calendar.google.com/calendar/event")).rejects.toThrow();
    expect(electron.invoke).not.toHaveBeenCalled();
  });

  it("opens Google setup through a fixed page envelope, not a renderer URL", async () => {
    electron.invoke.mockResolvedValue(undefined);
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;
    await api.openGoogleSetupPage("audience");
    expect(electron.invoke).toHaveBeenCalledExactlyOnceWith("google:setup:open", { page: "audience" });
  });

  it("rejects malformed information results before exposing them to the renderer", async () => {
    electron.invoke
      .mockResolvedValueOnce({ ...calendarSnapshot(), providerResourceId: "secret" })
      .mockResolvedValueOnce({ status: "committed", providerRevision: "secret" })
      .mockResolvedValueOnce({ ...googleSnapshot(), accessToken: "secret" })
      .mockResolvedValueOnce({ status: "opened" });
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.getCalendarDetail({ mode: "upcoming", offset: 0, limit: 25 })).rejects.toThrow();
    await expect(api.applyInformationMutation({
      kind: "task.complete", source: "local", taskId: "task-1", completed: true
    })).rejects.toThrow();
    await expect(api.getGoogleConnection()).rejects.toThrow();
    await expect(api.openInformationProviderItem("event-1")).rejects.toThrow();
  });

  it("maps the exact six Hue methods to strict semantic envelopes and parsed snapshots", async () => {
    electron.invoke.mockResolvedValue(hueSnapshot());
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.getHueConnection()).resolves.toEqual(hueSnapshot());
    await expect(api.discoverHueBridges()).resolves.toEqual(hueSnapshot());
    await expect(api.discoverHueBridges({ manualAddress: "192.168.1.20" })).resolves.toEqual(hueSnapshot());
    await expect(api.pairHueBridge({ bridgeId: "bridge-1" })).resolves.toEqual(hueSnapshot());
    await expect(api.disconnectHue()).resolves.toEqual(hueSnapshot());
    await expect(api.refreshHue()).resolves.toEqual(hueSnapshot());
    await expect(api.sendHueCommand({ kind: "set-light", lightId: "light-1", on: true })).resolves.toEqual(hueSnapshot());

    expect(electron.invoke.mock.calls).toEqual([
      ["hue:get", {}],
      ["hue:discover", {}],
      ["hue:discover", { manualAddress: "192.168.1.20" }],
      ["hue:pair", { bridgeId: "bridge-1" }],
      ["hue:disconnect", {}],
      ["hue:refresh", {}],
      ["hue:command", { command: { kind: "set-light", lightId: "light-1", on: true } }]
    ]);
  });

  it("rejects malformed Hue requests and snapshots at the preload boundary", async () => {
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.discoverHueBridges({ manualAddress: "https://bridge.example" } as never)).rejects.toThrow();
    await expect(api.pairHueBridge({ bridgeId: "bridge-1", url: "https://attacker.example" } as never)).rejects.toThrow();
    await expect(api.sendHueCommand({ kind: "set-light", lightId: "light-1", path: "/clip/v2/resource" } as never)).rejects.toThrow();
    expect(electron.invoke).not.toHaveBeenCalled();

    electron.invoke.mockResolvedValueOnce({ ...hueSnapshot(), applicationKey: "secret" });
    await expect(api.getHueConnection()).rejects.toThrow();
  });

  it("maps the exact Spotify surface to strict semantic envelopes and parsed snapshots", async () => {
    electron.invoke.mockResolvedValue(spotifySnapshot());
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;
    const clientId = "0123456789abcdef0123456789abcdef";
    const search = { query: "Kind of Blue", types: ["album" as const, "track" as const], limit: 10, offset: 0 };

    await expect(api.getSpotifyConnection()).resolves.toEqual(spotifySnapshot());
    await expect(api.configureSpotifyClient(clientId)).resolves.toEqual(spotifySnapshot());
    await expect(api.connectSpotify()).resolves.toEqual(spotifySnapshot());
    await expect(api.cancelSpotifyConnect()).resolves.toEqual(spotifySnapshot());
    await expect(api.disconnectSpotify()).resolves.toEqual(spotifySnapshot());
    await expect(api.refreshSpotify()).resolves.toEqual(spotifySnapshot());
    await expect(api.sendSpotifyCommand({ kind: "pause" })).resolves.toEqual(spotifySnapshot());
    await expect(api.searchSpotify(search)).resolves.toEqual(spotifySnapshot());
    await expect(api.loadSpotifyPlaylists()).resolves.toEqual(spotifySnapshot());
    electron.invoke.mockResolvedValueOnce(undefined);
    await expect(api.setSpotifySurface("media")).resolves.toBeUndefined();
    electron.invoke.mockResolvedValueOnce(undefined);
    await expect(api.openSpotifyDeveloperDashboard()).resolves.toBeUndefined();
    electron.invoke.mockResolvedValueOnce(undefined);
    await expect(api.openSpotifyContent?.("spotify:track:4uLU6hMCjMI75M1A2tKUQC")).resolves.toBeUndefined();

    expect(electron.invoke.mock.calls).toEqual([
      ["spotify:get", {}],
      ["spotify:client-id:configure", { clientId }],
      ["spotify:connect", {}],
      ["spotify:connect:cancel", {}],
      ["spotify:disconnect", {}],
      ["spotify:refresh", {}],
      ["spotify:command", { command: { kind: "pause" } }],
      ["spotify:search", search],
      ["spotify:playlists", { offset: 0 }],
      ["spotify:surface:set", { surface: "media" }],
      ["spotify:setup:open", {}]
      ,["spotify:content:open", { uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" }]
    ]);
  });

  it("rejects Spotify transport data and secret-bearing snapshots at the preload boundary", async () => {
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.configureSpotifyClient("https://accounts.spotify.com" as never)).rejects.toThrow();
    await expect(api.sendSpotifyCommand({ kind: "play", uris: ["https://attacker.example/track"] } as never)).rejects.toThrow();
    await expect(api.searchSpotify({ query: "Miles", types: ["track", "track"], limit: 10, offset: 0 })).rejects.toThrow();
    await expect(api.setSpotifySurface("https://attacker.example" as never)).rejects.toThrow();
    await expect(api.openSpotifyContent?.("https://evil.test/track" as never)).rejects.toThrow();
    for (const offset of [-1, 0.5, 100001]) await expect(api.loadSpotifyPlaylists(offset)).rejects.toThrow();
    expect(electron.invoke).not.toHaveBeenCalled();

    electron.invoke.mockResolvedValueOnce({ ...spotifySnapshot(), accessToken: "secret" });
    await expect(api.getSpotifyConnection()).rejects.toThrow();
  });

  it("forwards explicit Spotify library offsets", async () => {
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;
    electron.invoke.mockResolvedValueOnce(spotifySnapshot());
    await api.loadSpotifyPlaylists(24);
    expect(electron.invoke).toHaveBeenCalledWith("spotify:playlists", { offset: 24 });
  });

  it("maps the exact read-only Robinhood surface to empty semantic envelopes", async () => {
    const robinhood = {
      state: "needs-action" as const,
      accountLabel: null,
      updatedAt: null,
      reason: "authorization-required" as const
    };
    electron.invoke.mockResolvedValue(robinhood);
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;

    await expect(api.getRobinhoodConnection()).resolves.toEqual(robinhood);
    await expect(api.connectRobinhood()).resolves.toEqual(robinhood);
    await expect(api.refreshRobinhood()).resolves.toEqual(robinhood);
    await expect(api.disconnectRobinhood()).resolves.toEqual(robinhood);
    expect(electron.invoke.mock.calls).toEqual([
      ["robinhood:get", {}],
      ["robinhood:connect", {}],
      ["robinhood:refresh", {}],
      ["robinhood:disconnect", {}]
    ]);
  });

  it("maps Board commands to strict path-free envelopes and validates every result", async () => {
    const board = boardSnapshot();
    const scene = { version: 1 as const, sceneId: "scene-1", elements: [], appState: {}, imageFileIds: [], updatedAt: "2026-09-02T12:00:00.000Z" };
    electron.invoke
      .mockResolvedValueOnce(board)
      .mockResolvedValueOnce({ status: "committed", snapshot: board })
      .mockResolvedValueOnce({ status: "loaded", scene })
      .mockResolvedValueOnce({ status: "saved", snapshot: board })
      .mockResolvedValueOnce({ status: "flushed", snapshot: board })
      .mockResolvedValueOnce({ status: "flushed", snapshot: board })
      .mockResolvedValueOnce({ status: "canceled" })
      .mockResolvedValueOnce({ status: "saved", format: "png", filename: "Board.png" });
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;
    const mutation = { kind: "page.rename" as const, pageId: "page-1", title: "Kitchen", updatedAt: "2026-09-02T12:00:00.000Z" };
    const bytes = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);

    await expect(api.getBoard()).resolves.toEqual(board);
    await expect(api.mutateBoard(mutation)).resolves.toMatchObject({ status: "committed" });
    await expect(api.getBoardScene("scene-1")).resolves.toEqual({ status: "loaded", scene });
    await expect(api.saveBoardScene(scene)).resolves.toMatchObject({ status: "saved" });
    await expect(api.flushBoard()).resolves.toMatchObject({ status: "flushed" });
    await expect(api.retryBoard()).resolves.toMatchObject({ status: "flushed" });
    await expect(api.exportBoardBundle(board.document)).resolves.toEqual({ status: "canceled" });
    await expect(api.exportBoardImage("png", bytes)).resolves.toMatchObject({ status: "saved", format: "png" });

    expect(electron.invoke.mock.calls).toEqual([
      ["board:get", {}],
      ["board:mutate", mutation],
      ["board:scene:get", { sceneId: "scene-1" }],
      ["board:scene:save", { scene }],
      ["board:flush", {}],
      ["board:retry", {}],
      ["board:export-bundle", { document: board.document }],
      ["board:export-image", { format: "png", bytes }]
    ]);
  });

  it("sanitizes Board snapshot events and removes the exact listener", async () => {
    await import("./shell");
    const api = electron.exposeInMainWorld.mock.calls[0]?.[1] as ShellApi;
    const callback = vi.fn();
    const unsubscribe = api.onBoardSnapshot(callback);
    const listener = electron.on.mock.calls.find(([channel]) => channel === "board:snapshot")?.[1] as (_event: unknown, value: unknown) => void;
    const board = boardSnapshot();

    listener({ secret: "discard" }, board);
    expect(callback).toHaveBeenCalledExactlyOnceWith(board);
    expect(() => listener({}, { ...board, providerPayload: { token: "secret" } })).toThrow();
    unsubscribe();
    expect(electron.removeListener).toHaveBeenCalledWith("board:snapshot", listener);
  });
});

function boardSnapshot() {
  return {
    document: {
      version: 1 as const,
      pages: [{ id: "page-1", title: "Board", createdAt: "2026-09-02T12:00:00.000Z", updatedAt: "2026-09-02T12:00:00.000Z" }],
      items: []
    },
    dirty: false,
    recovery: "none" as const,
    resolvedItems: []
  };
}

function provisioningSnapshot() {
  return { ...createProvisioningState("0.4.0", "2026-08-31T12:00:00.000Z"), resumeStepId: null, ready: true };
}

function calendarSnapshot() {
  return {
    generatedAt: "2026-09-02T16:00:00.000Z",
    events: [],
    calendars: [{ id: "calendar-1", title: "Family", selected: true, source: "local" as const }],
    total: 0
  };
}

function tasksSnapshot() {
  return {
    generatedAt: "2026-09-02T16:00:00.000Z",
    tasks: [],
    reminders: [],
    taskLists: [],
    checklists: [],
    checklistItems: [],
    total: 0
  };
}

function googleSnapshot() {
  return {
    account: { state: "disconnected" as const, accountLabel: null, updatedAt: null },
    calendar: { state: "needs-action" as const, updatedAt: null, reason: "oauth-client-required" as const },
    tasks: { state: "needs-action" as const, updatedAt: null, reason: "oauth-client-required" as const },
    selectedCalendarIds: [],
    selectedTaskListIds: []
  };
}

function hueSnapshot() {
  return {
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
}

function spotifySnapshot() {
  return {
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
}
