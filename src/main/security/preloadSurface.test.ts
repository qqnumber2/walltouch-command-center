import { defaultSettings, type RecipeInput, type WallTouchDockSnapshot, type WallTouchSnapshot } from "../../shared/contracts";
import { createProvisioningState } from "../../shared/provisioning";

const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn((channel: string): Promise<unknown> => Promise.resolve(channel === "display:get-metrics"
    ? { displayId: 7, scaleFactor: 1.25, workArea: { x: 0, y: 0, width: 1440, height: 2520 }, layoutVersion: 0 }
    : undefined)),
  send: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}));

const homeLayout = {
  version: 1 as const,
  columns: 4 as const,
  rows: 12 as const,
  activeItems: [
    { moduleId: "today" as const, x: 0, y: 0, width: 4 as const, height: 3 as const, visible: true },
    { moduleId: "news" as const, x: 0, y: 3, width: 4 as const, height: 3 as const, visible: true },
    { moduleId: "photos" as const, x: 0, y: 6, width: 2 as const, height: 3 as const, visible: true },
    { moduleId: "recipes" as const, x: 2, y: 6, width: 2 as const, height: 3 as const, visible: true }
  ],
  tombstones: []
};

const homeLayoutGetResult = {
  status: "ok" as const,
  state: { layout: homeLayout, layoutVersion: 4, undoAvailableUntilMs: null, recovery: "none" as const }
};

vi.mock("electron", () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: {
    invoke: electron.invoke,
    send: electron.send,
    on: electron.on,
    removeListener: electron.removeListener
  }
}));

describe("preload API surface", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    electron.invoke.mockImplementation((channel: string) => Promise.resolve(channel === "display:get-metrics"
      ? { displayId: 7, scaleFactor: 1.25, workArea: { x: 0, y: 0, width: 1440, height: 2520 }, layoutVersion: 0 }
      : (channel === "app:get-snapshot" || channel === "weather:refresh") ? validSnapshot()
        : channel === "dock:get-snapshot" ? validDockSnapshot()
        : channel.startsWith("home-layout:") ? homeLayoutGetResult
          : channel.startsWith("provisioning:")
            ? channel === "provisioning:search-weather" ? [{ id: 42, displayLabel: "Boston, Massachusetts" }]
              : channel === "provisioning:open-settings" ? undefined
                : channel === "provisioning:export-report" ? { status: "canceled" }
                  : validProvisioningSnapshot()
            : channel === "applications:launch-chatgpt" ? { status: "launched" }
              : channel === "information:calendar:get" ? validCalendarDetailSnapshot()
                : channel === "information:tasks:get" ? validTasksDetailSnapshot()
                  : channel === "information:mutate" ? { status: "committed" }
                    : channel === "google:credentials:import" ? { status: "canceled" }
                      : channel === "google:setup:open" ? undefined
                      : channel.startsWith("google:") ? validGoogleConnectionSnapshot()
                        : channel.startsWith("hue:") ? validHueRuntimeSnapshot()
                          : channel === "board:get" ? validSnapshot().board
                            : channel === "board:mutate" ? { status: "committed", snapshot: validSnapshot().board }
                              : channel === "board:scene:get" ? { status: "rejected", reason: "not-found", sceneId: "scene-1" }
                                : channel === "board:scene:save" ? { status: "saved", snapshot: validSnapshot().board }
                                  : channel === "board:flush" || channel === "board:retry" ? { status: "flushed", snapshot: validSnapshot().board }
                                    : channel === "board:export-bundle" ? { status: "canceled" }
                                      : channel === "board:export-image" ? { status: "saved", format: "png", filename: "Board.png" }
                          : channel === "spotify:surface:set" ? undefined
                            : channel === "spotify:setup:open" || channel === "spotify:content:open" ? undefined
                            : channel.startsWith("spotify:") ? validSpotifyRuntimeSnapshot()
                      : channel === "information:provider-item:open" ? undefined
              : channel === "recipes:export" ? { status: "canceled" }
                : channel === "recipes:image:settings:get" ? { configured: false, source: "none" }
                : channel === "recipes:image:key:configure" ? { configured: true, source: "saved" }
                : channel === "recipes:restore" ? { status: "canceled" }
              : channel === "cooking:set-wake-lock" ? { active: true }
              : undefined));
  });

  it("exposes only the exact shell and build surfaces", async () => {
    const shell = await loadSurface("../../preload/shell", "wallTouch");
    expect(Object.keys(shell).sort()).toEqual([
      "acknowledgeProviderTransition",
      "activity",
      "getAskAi",
      "jarvisChat",
      "onJarvisChatState",
      "alexaRoutines",
      "onVoiceState",
      "voice",
      "sendAskAi",
      "configureAskAiKey",
      "openAskAiSetup",
      "getHomeWidgets",
      "saveHomeWidgets",
      "onEmbeddedLocalAppStatus",
      "setEmbeddedLocalViewport",
      "choosePhotoFolder",
      "deleteRecipe",
      "confirmProvisioningProvider",
      "exportProvisioningReport",
      "exportRecipes",
      "applyInformationMutation",
      "cancelGoogleConnect",
      "cancelSpotifyConnect",
      "configureGoogleClientId",
      "configureSpotifyClient",
      "connectGoogle",
      "connectRobinhood",
      "connectSpotify",
      "disconnectGoogle",
      "disconnectHue",
      "disconnectRobinhood",
      "disconnectSpotify",
      "discoverHueBridges",
      "exportBoardBundle",
      "exportBoardImage",
      "getCalendarDetail",
      "getBoard",
      "getBoardScene",
      "getDisplayMetrics",
      "getGoogleConnection",
      "getHueConnection",
      "getHomeLayout",
      "getNews",
      "getProvisioning",
      "getRecipeImage",
      "getRecipeImageSettings",
      "configureRecipeImageKey",
      "openRecipeImageSetup",
      "getRobinhoodConnection",
      "getSnapshot",
      "getSpotifyConnection",
      "getScreenBrightness",
      "setScreenBrightness",
      "getTasksDetail",
      "importGoogleCredentials",
      "launchApplication",
      "addWebsiteApplication",
      "pickDesktopApplication",
      "removeCustomApplication",
      "launchChatGptDesktop",
      "launchProvisioningProvider",
      "listPhotos",
      "listRecipes",
      "loadSpotifyPlaylists",
      "browseSpotifyCollection",
      "navigate",
      "onDisplayMetrics",
      "onBoardSnapshot",
      "onCloseCancelled",
      "onCloseRequested",
      "onInteractionCancellation",
      "onNavigate",
      "onProviderTransitionPrepare",
      "onSnapshot",
      "onWakeGeneration",
      "openNewsItem",
      "openRecipeSource",
      "openProvisioningSettings",
      "openInformationProviderItem",
      "openGoogleSetupPage",
      "openSpotifyDeveloperDashboard",
      "openSpotifyContent",
      "pairHueBridge",
      "refreshNews",
      "refreshWeather",
      "refreshGoogle",
      "refreshHue",
      "refreshRobinhood",
      "refreshSpotify",
      "repairProvisioning",
      "restoreRecipes",
      "resetHomeLayout",
      "requestAudioFeedback",
      "respondToCloseRequest",
      "retryProvisioningStep",
      "retryBoard",
      "retryService",
      "runProvisioningStep",
      "saveRecipe",
      "saveRecipeFeedback",
      "saveBoardScene",
      "searchSpotify",
      "searchWeatherLocations",
      "sendHueCommand",
      "sendSpotifyCommand",
      "tvRemote",
      "setCookingWakeLock",
      "setGoogleCalendarSelection",
      "setGoogleTaskListSelection",
      "setSpotifySurface",
      "previewHomeLayout",
      "commitHomeLayout",
      "undoHomeLayout",
      "updateSettings"
      ,"flushBoard"
      ,"mutateBoard"
    ].sort());
    expect(shell).not.toHaveProperty("invoke");
    expect(shell).not.toHaveProperty("send");
    expect(shell).not.toHaveProperty("on");
    expect(shell).not.toHaveProperty("ipcRenderer");
    expect(shell).not.toHaveProperty("process");
    expect(shell).not.toHaveProperty("require");
    expect(shell).not.toHaveProperty("Buffer");

    const build = exposedValue("wallTouchBuild");
    expect(Object.keys(build).sort()).toEqual([
      "commonSourceInputHash",
      "dirtyPatchHash",
      "fullBuildInputHash",
      "gitCommit",
      "profile"
    ]);
  });

  it("maps every shell command to one fixed channel and strict object envelope", async () => {
    const shell = await loadSurface("../../preload/shell", "wallTouch");
    const recipe: RecipeInput = {
      title: "Soup",
      description: "Simple",
      minutes: 30,
      servings: 4,
      ingredients: ["Water"],
      steps: ["Heat it"],
      sourceUrl: ""
    };

    void shell.getSnapshot();
    void shell.getDisplayMetrics();
    void shell.navigate("recipes");
    void shell.updateSettings({ colorScheme: "night" });
    void shell.choosePhotoFolder();
    void shell.listPhotos();
    void shell.getNews();
    void shell.refreshNews();
    void shell.refreshWeather?.();
    void shell.openNewsItem("0123456789abcdefabcd");
    void shell.listRecipes();
    void shell.getRecipeImageSettings();
    void shell.configureRecipeImageKey("private-key");
    void shell.openRecipeImageSetup();
    void shell.openRecipeSource("weeknight-lemon-chicken");
    void shell.saveRecipe(recipe);
    void shell.saveRecipeFeedback("test-recipe", { rating: 4, notes: "Less salt" });
    void shell.deleteRecipe("weeknight-lemon-chicken");
    void shell.exportRecipes();
    void shell.restoreRecipes();
    void shell.setCookingWakeLock(true);
    void shell.getHomeLayout();
    void shell.previewHomeLayout(homeLayout);
    void shell.commitHomeLayout(homeLayout, 4);
    void shell.undoHomeLayout(4);
    void shell.resetHomeLayout();
    void shell.requestAudioFeedback("commit");
    void shell.acknowledgeProviderTransition(7);
    void shell.retryService("audioHost");
    void shell.getProvisioning();
    void shell.runProvisioningStep("weather", { weatherQuery: "Boston" });
    void shell.repairProvisioning();
    void shell.launchProvisioningProvider("photos");
    void shell.confirmProvisioningProvider("photos", true);
    void shell.retryProvisioningStep("weather");
    void shell.searchWeatherLocations("Boston");
    void shell.openProvisioningSettings("display");
    void shell.exportProvisioningReport();
    void shell.launchChatGptDesktop();
    void shell.launchApplication("google-calendar-web");
    void shell.getCalendarDetail({ mode: "upcoming", offset: 0, limit: 25 });
    void shell.getTasksDetail({ mode: "tasks", offset: 0, limit: 25 });
    void shell.applyInformationMutation({ kind: "task.complete", source: "local", taskId: "task-1", completed: true });
    void shell.getGoogleConnection();
    void shell.configureGoogleClientId(null);
    void shell.importGoogleCredentials();
    void shell.openGoogleSetupPage("audience");
    void shell.connectGoogle();
    void shell.cancelGoogleConnect();
    void shell.refreshGoogle("tasks");
    void shell.disconnectGoogle();
    void shell.setGoogleCalendarSelection(["calendar-1"]);
    void shell.setGoogleTaskListSelection(["list-1"]);
    void shell.openInformationProviderItem("event-1");
    void shell.getHueConnection();
    void shell.discoverHueBridges({ manualAddress: "192.168.1.20" });
    void shell.pairHueBridge({ bridgeId: "bridge-1" });
    void shell.disconnectHue();
    void shell.refreshHue();
    void shell.sendHueCommand({ kind: "set-group", groupId: "room-1", brightnessPercent: 60 });
    void shell.getSpotifyConnection();
    void shell.openSpotifyDeveloperDashboard();
    void shell.openSpotifyContent?.("spotify:track:4uLU6hMCjMI75M1A2tKUQC");
    void shell.configureSpotifyClient("0123456789abcdef0123456789abcdef");
    void shell.connectSpotify();
    void shell.cancelSpotifyConnect();
    void shell.disconnectSpotify();
    void shell.refreshSpotify();
    void shell.sendSpotifyCommand({ kind: "pause" });
    void shell.searchSpotify({ query: "Miles Davis", types: ["track"], limit: 10, offset: 0 });
    void shell.loadSpotifyPlaylists();
    void shell.setSpotifySurface("media");
    void shell.getBoard();
    void shell.mutateBoard({ kind: "page.rename", pageId: "page-1", title: "Kitchen", updatedAt: "2026-09-02T12:00:00.000Z" });
    void shell.getBoardScene("scene-1");
    void shell.saveBoardScene({ version: 1, sceneId: "scene-1", elements: [], appState: {}, imageFileIds: [], updatedAt: "2026-09-02T12:00:00.000Z" });
    void shell.flushBoard();
    void shell.retryBoard();
    void shell.exportBoardBundle();
    void shell.exportBoardImage("png", Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]));
    shell.activity();

    expect(electron.invoke.mock.calls).toEqual([
      ["app:get-snapshot", {}],
      ["display:get-metrics", {}],
      ["app:navigate", { moduleId: "recipes" }],
      ["settings:update", { patch: { colorScheme: "night" } }],
      ["photos:choose-folder", {}],
      ["photos:list", {}],
      ["news:get", {}],
      ["news:refresh", {}],
      ["weather:refresh", {}],
      ["news:open-item", { newsItemId: "0123456789abcdefabcd" }],
      ["recipes:list", {}],
      ["recipes:image:settings:get", {}],
      ["recipes:image:key:configure", { key: "private-key" }],
      ["recipes:image:setup:open", {}],
      ["recipes:open-source", { recipeId: "weeknight-lemon-chicken" }],
      ["recipes:save", { recipe }],
      ["recipes:feedback:save", { recipeId: "test-recipe", feedback: { rating: 4, notes: "Less salt" } }],
      ["recipes:delete", { recipeId: "weeknight-lemon-chicken" }],
      ["recipes:export", {}],
      ["recipes:restore", {}],
      ["cooking:set-wake-lock", { active: true }],
      ["home-layout:get", {}],
      ["home-layout:preview", { layout: homeLayout }],
      ["home-layout:commit", { layout: homeLayout, expectedLayoutVersion: 4 }],
      ["home-layout:undo", { expectedLayoutVersion: 4 }],
      ["home-layout:reset", {}],
      ["audio:semantic", { event: "commit" }],
      ["transition:acknowledge", { generation: 7 }],
      ["service:retry", { service: "audioHost" }],
      ["provisioning:get"],
      ["provisioning:run-step", { id: "weather", input: { weatherQuery: "Boston" } }],
      ["provisioning:repair"],
      ["provisioning:launch-provider", { id: "photos" }],
      ["provisioning:confirm-provider", { id: "photos", confirmed: true }],
      ["provisioning:retry-step", { id: "weather" }],
      ["provisioning:search-weather", { query: "Boston" }],
      ["provisioning:open-settings", { page: "display" }],
      ["provisioning:export-report"],
      ["applications:launch-chatgpt"],
      ["applications:catalog:launch", { applicationId: "google-calendar-web" }],
      ["information:calendar:get", { mode: "upcoming", offset: 0, limit: 25 }],
      ["information:tasks:get", { mode: "tasks", offset: 0, limit: 25 }],
      ["information:mutate", { kind: "task.complete", source: "local", taskId: "task-1", completed: true }],
      ["google:get", {}],
      ["google:client-id:configure", { clientId: null }],
      ["google:credentials:import", {}],
      ["google:setup:open", { page: "audience" }],
      ["google:connect", {}],
      ["google:connect:cancel", {}],
      ["google:refresh", { connection: "tasks" }],
      ["google:disconnect", {}],
      ["google:calendar-selection:set", { calendarIds: ["calendar-1"] }],
      ["google:task-list-selection:set", { taskListIds: ["list-1"] }],
      ["information:provider-item:open", { itemId: "event-1" }],
      ["hue:get", {}],
      ["hue:discover", { manualAddress: "192.168.1.20" }],
      ["hue:pair", { bridgeId: "bridge-1" }],
      ["hue:disconnect", {}],
      ["hue:refresh", {}],
      ["hue:command", { command: { kind: "set-group", groupId: "room-1", brightnessPercent: 60 } }],
      ["spotify:get", {}],
      ["spotify:setup:open", {}],
      ["spotify:content:open", { uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" }],
      ["spotify:client-id:configure", { clientId: "0123456789abcdef0123456789abcdef" }],
      ["spotify:connect", {}],
      ["spotify:connect:cancel", {}],
      ["spotify:disconnect", {}],
      ["spotify:refresh", {}],
      ["spotify:command", { command: { kind: "pause" } }],
      ["spotify:search", { query: "Miles Davis", types: ["track"], limit: 10, offset: 0 }],
      ["spotify:playlists", { offset: 0 }],
      ["spotify:surface:set", { surface: "media" }]
      ,["board:get", {}]
      ,["board:mutate", { kind: "page.rename", pageId: "page-1", title: "Kitchen", updatedAt: "2026-09-02T12:00:00.000Z" }]
      ,["board:scene:get", { sceneId: "scene-1" }]
      ,["board:scene:save", { scene: { version: 1, sceneId: "scene-1", elements: [], appState: {}, imageFileIds: [], updatedAt: "2026-09-02T12:00:00.000Z" } }]
      ,["board:flush", {}]
      ,["board:retry", {}]
      ,["board:export-bundle", {}]
      ,["board:export-image", { format: "png", bytes: Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]) }]
    ]);
    expect(electron.send.mock.calls).toEqual([["app:activity", {}]]);
  });

  it("sanitizes shell subscriptions and removes their exact listeners", async () => {
    const shell = await loadSurface("../../preload/shell", "wallTouch");
    const navigate = vi.fn();
    const snapshot = vi.fn();
    const metrics = vi.fn();
    const cancellation = vi.fn();
    const wake = vi.fn();
    const transition = vi.fn();
    const board = vi.fn();

    const unsubscribeNavigate = shell.onNavigate(navigate) as () => void;
    const unsubscribeSnapshot = shell.onSnapshot(snapshot) as () => void;
    const unsubscribeMetrics = shell.onDisplayMetrics(metrics) as () => void;
    const unsubscribeCancellation = shell.onInteractionCancellation(cancellation) as () => void;
    const unsubscribeWake = shell.onWakeGeneration(wake) as () => void;
    const unsubscribeTransition = shell.onProviderTransitionPrepare(transition) as () => void;
    const unsubscribeBoard = shell.onBoardSnapshot(board) as () => void;

    const navigateListener = listenerFor("shell:navigate");
    const snapshotListener = listenerFor("app:snapshot");
    const metricsListener = listenerFor("display:metrics");
    const cancellationListener = listenerFor("interaction:cancel");
    const wakeListener = listenerFor("interaction:wake-generation");
    const transitionListener = listenerFor("transition:prepare");
    const boardListener = listenerFor("board:snapshot");
    const fakeEvent = { sender: { id: 999 }, secret: "must not cross" };
    const appSnapshot = validSnapshot();
    navigateListener(fakeEvent, "recipes");
    snapshotListener(fakeEvent, appSnapshot);
    const displayMetrics = { displayId: 7, scaleFactor: 1.25, workArea: { x: 0, y: 0, width: 1440, height: 2520 }, layoutVersion: 0 };
    metricsListener(fakeEvent, displayMetrics);
    cancellationListener(fakeEvent, { reason: "lock" });
    wakeListener(fakeEvent, { generation: 2, mode: "consume-next" });
    transitionListener(fakeEvent, { generation: 3, kind: "provider-launch", moduleId: "chatgpt", private: true });
    boardListener(fakeEvent, appSnapshot.board);

    expect(navigate).toHaveBeenCalledWith("recipes");
    expect(snapshot).toHaveBeenCalledWith(appSnapshot);
    expect(metrics).toHaveBeenCalledWith(displayMetrics);
    expect(cancellation).toHaveBeenCalledWith({ reason: "lock" });
    expect(wake).toHaveBeenCalledWith({ generation: 2, mode: "consume-next" });
    expect(transition).toHaveBeenCalledWith({ generation: 3, kind: "provider-launch", moduleId: "chatgpt", private: true });
    expect(board).toHaveBeenCalledWith(appSnapshot.board);

    unsubscribeNavigate();
    unsubscribeSnapshot();
    unsubscribeMetrics();
    unsubscribeCancellation();
    unsubscribeWake();
    unsubscribeTransition();
    unsubscribeBoard();
    expect(electron.removeListener.mock.calls).toEqual([
      ["shell:navigate", navigateListener],
      ["app:snapshot", snapshotListener],
      ["display:metrics", metricsListener],
      ["interaction:cancel", cancellationListener],
      ["interaction:wake-generation", wakeListener],
      ["transition:prepare", transitionListener]
      ,["board:snapshot", boardListener]
    ]);
  });

  it("exposes only the exact dock surface and fixed command envelopes", async () => {
    const dock = await loadSurface("../../preload/dock", "wallTouchDock");
    expect(Object.keys(dock).sort()).toEqual(["activity", "getDisplayMetrics", "getSnapshot", "launchChatGptDesktop", "navigate", "onDisplayMetrics", "onInteractionCancellation", "onSnapshot", "onWakeGeneration", "requestAudioFeedback"]);

    void dock.navigate("today");
    void dock.launchChatGptDesktop();
    void dock.getSnapshot();
    void dock.getDisplayMetrics();
    void dock.requestAudioFeedback("swipe");
    dock.activity();

    expect(electron.invoke.mock.calls).toEqual([
      ["app:navigate", { moduleId: "today" }],
      ["applications:launch-chatgpt"],
      ["dock:get-snapshot", {}],
      ["display:get-metrics", {}],
      ["audio:semantic", { event: "swipe" }]
    ]);
    expect(electron.send.mock.calls).toEqual([["app:activity", {}]]);
  });

  it("exposes only the exact audio host command and status methods", async () => {
    const audio = await loadSurface("../../preload/audio", "wallTouchAudio");
    expect(Object.keys(audio).sort()).toEqual(["onAudioCommand", "reportStatus"]);
    const callback = vi.fn();
    const unsubscribe = audio.onAudioCommand(callback) as () => void;
    const listener = listenerFor("audio:command");
    listener({}, { type: "play", event: "failure" });
    expect(callback).toHaveBeenCalledWith({ type: "play", event: "failure" });
    expect(() => listener({}, { type: "play", event: "private" })).toThrow();
    audio.reportStatus({ status: "ready" });
    expect(electron.send).toHaveBeenCalledWith("audio:status", { status: "ready" });
    unsubscribe();
    expect(electron.removeListener).toHaveBeenCalledWith("audio:command", listener);
  });

  it("rejects malformed inbound display, cancellation, and wake data before invoking a renderer callback", async () => {
    const shell = await loadSurface("../../preload/shell", "wallTouch");
    const metrics = vi.fn();
    const cancellation = vi.fn();
    const wake = vi.fn();
    shell.onDisplayMetrics(metrics);
    shell.onInteractionCancellation(cancellation);
    shell.onWakeGeneration(wake);

    expect(() => listenerFor("display:metrics")({}, { id: 7, bounds: {}, scaleFactor: 1 })).toThrow();
    expect(() => listenerFor("interaction:cancel")({}, { reason: "arbitrary", clientX: 2 })).toThrow();
    expect(() => listenerFor("interaction:wake-generation")({}, { generation: -1, mode: "allow" })).toThrow();
    expect(metrics).not.toHaveBeenCalled();
    expect(cancellation).not.toHaveBeenCalled();
    expect(wake).not.toHaveBeenCalled();
  });

  it("rejects a malformed display:get-metrics result before returning it to a renderer", async () => {
    const shell = await loadSurface("../../preload/shell", "wallTouch");
    electron.invoke.mockResolvedValueOnce({
      id: 7,
      scaleFactor: 1.25,
      bounds: { x: 0, y: 0, width: 1440, height: 2560 },
      workArea: { x: 0, y: 0, width: 1440, height: 2520 }
    } as never);
    await expect(shell.getDisplayMetrics()).rejects.toThrow();
  });

  it("rejects malformed home-layout requests before invoking main", async () => {
    const shell = await loadSurface("../../preload/shell", "wallTouch");
    electron.invoke.mockClear();

    await expect(shell.previewHomeLayout({ ...homeLayout, executable: "calc.exe" })).rejects.toThrow();
    await expect(shell.commitHomeLayout(homeLayout, -1)).rejects.toThrow();
    await expect(shell.commitHomeLayout(homeLayout, 1.5)).rejects.toThrow();
    await expect(shell.undoHomeLayout(Number.MAX_SAFE_INTEGER + 1)).rejects.toThrow();
    expect(electron.invoke).not.toHaveBeenCalled();
  });

  it("rejects malformed home-layout results before returning them to a renderer", async () => {
    const shell = await loadSurface("../../preload/shell", "wallTouch");
    electron.invoke.mockResolvedValueOnce({ ...homeLayoutGetResult, executable: "calc.exe" });

    await expect(shell.getHomeLayout()).rejects.toThrow();
  });

  it("sanitizes dock snapshots and unsubscribes the exact listener", async () => {
    const dock = await loadSurface("../../preload/dock", "wallTouchDock");
    const callback = vi.fn();
    const unsubscribe = dock.onSnapshot(callback) as () => void;
    const listener = listenerFor("dock:snapshot");
    const fakeEvent = { sender: { id: 999 }, secret: "must not cross" };
    const snapshot = validDockSnapshot();

    listener(fakeEvent, snapshot);
    expect(callback).toHaveBeenCalledWith(snapshot);
    expect(() => listener(fakeEvent, { ...snapshot, owner: { locked: false } })).toThrow();
    expect(() => listener(fakeEvent, { ...snapshot, activeRoute: "home" })).toThrow();
    unsubscribe();
    expect(electron.removeListener).toHaveBeenCalledWith("dock:snapshot", listener);
  });
});

type ExposedApi = Record<string, (...args: unknown[]) => unknown>;

async function loadSurface(modulePath: "../../preload/shell" | "../../preload/dock" | "../../preload/audio", worldName: string): Promise<ExposedApi> {
  await import(modulePath);
  return exposedValue(worldName) as ExposedApi;
}

function exposedValue(worldName: string): Record<string, unknown> {
  const call = electron.exposeInMainWorld.mock.calls.find(([name]) => name === worldName);
  if (!call) throw new Error(`Missing ${worldName} exposure`);
  return call[1] as Record<string, unknown>;
}

function listenerFor(channel: string): (...args: unknown[]) => void {
  const call = electron.on.mock.calls.find(([name]) => name === channel);
  if (!call) throw new Error(`Missing listener for ${channel}`);
  return call[1] as (...args: unknown[]) => void;
}

function validSnapshot(): WallTouchSnapshot {
  return {
    version: 1,
    settings: defaultSettings,
    online: true,
    activeRoute: "today",
    recovery: "none",
    services: { displayWatcher: "ok", audioHost: "ok" },
    today: { generatedAt: "2026-09-01T16:30:00.000Z", locale: "en-US", timeZone: "America/Los_Angeles", weather: null, calendar: [], tasks: [], reminders: [], headlines: [], portfolio: null, photo: null, recipe: null, household: { summary: "No household activity", peopleHome: 0, lightsOn: 0 } },
    smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] },
    media: { currentItem: null, playbackState: "stopped", progressSeconds: 0, volumePercent: 0, queuePreview: [], selectedDevice: null, savedContent: [] },
    board: { document: { version: 1, pages: [{ id: "page-default", title: "Board", createdAt: "2026-09-01T16:30:00.000Z", updatedAt: "2026-09-01T16:30:00.000Z" }], items: [] }, dirty: false, recovery: "none" },
    applications: { applications: [] },
    connections: { weather: disconnected(), news: disconnected(), calendar: disconnected(), tasks: disconnected(), portfolio: disconnected(), photos: disconnected(), hue: disconnected(), spotify: disconnected() }
  };
}

function validDockSnapshot(): WallTouchDockSnapshot {
  return { ...validSnapshot(), actionsEnabled: true };
}

function disconnected() {
  return { state: "disconnected" as const, updatedAt: null };
}

function validProvisioningSnapshot() {
  return { ...createProvisioningState("0.4.0", "2026-08-31T12:00:00.000Z"), resumeStepId: null, ready: true };
}

function validCalendarDetailSnapshot() {
  return {
    generatedAt: "2026-09-02T16:00:00.000Z",
    events: [],
    calendars: [],
    total: 0
  };
}

function validTasksDetailSnapshot() {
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

function validGoogleConnectionSnapshot() {
  return {
    account: { state: "disconnected", accountLabel: null, updatedAt: null },
    calendar: { state: "needs-action", updatedAt: null, reason: "oauth-client-required" },
    tasks: { state: "needs-action", updatedAt: null, reason: "oauth-client-required" },
    selectedCalendarIds: [],
    selectedTaskListIds: []
  };
}

function validHueRuntimeSnapshot() {
  return {
    connection: {
      state: "connected",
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

function validSpotifyRuntimeSnapshot() {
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


