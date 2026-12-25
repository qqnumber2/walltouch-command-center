import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, vi } from "vitest";
import { App } from "./App";
import { retainStudioBoardSession, studioBoardSession } from "./today/compositions/concepts/studioBoardSession";
import { themeDefinitions } from "./design/themeDefinitions";
import type { ThemeAssetHandle, ThemeAssetLoaderLike } from "./design/themeAssetLoader";
import { PortraitShell } from "./app/PortraitShell";
import { defaultSettings, type BoardSnapshot, type HomeLayoutState, type ModuleId, type ShellApi, type WallTouchSnapshot } from "../../shared/contracts";
import { canonicalHomeLayout } from "../../shared/homeLayout";
import { applicationCatalog } from "../../shared/applications";
import type { ProviderTransitionPrepare } from "../../shared/transitionContracts";
import type { ShellCloseCancellation, ShellCloseRequest } from "../../shared/shellCloseContracts";
import type { DisplayMetricsSnapshot } from "../../shared/displayContracts";
import { TransitionCoordinator } from "../shared/interaction/TransitionCoordinator";
import type { RuntimeThemeComposition } from "./design/runtimeThemeComposition";
import type { TouchTrialEvidence } from "../../shared/touchTrialContracts";
import type { HueRuntimeSnapshot } from "../../shared/hue";
import type { SpotifyRuntimeSnapshot } from "../../shared/spotify";
import type { EmbeddedLocalAppStatus } from "../../shared/embeddedLocalApps";
import { defaultHomeWidgets, type HomeWidgets as WidgetLayout } from "../../shared/homeWidgets";
import {
  createProvisioningState,
  providerOnboardingIds,
  provisioningStepIds,
  setProviderLaunchVerified,
  setProviderOwnerConfirmation,
  setStepStatus,
  type ProvisioningSnapshot
} from "../../shared/provisioning";

const buildProfileState = vi.hoisted(() => ({ value: "legacy" }));

function themeCanvas(themeId: string, scheme: "day" | "night"): string {
  const definition = themeDefinitions.find((entry) => entry.id === themeId);
  if (!definition) throw new Error(`Missing theme definition for ${themeId}`);
  return definition.palettes[scheme].canvas;
}

function resolvedAutoScheme(): "day" | "night" {
  const hour = new Date().getHours();
  return hour >= 7 && hour < 19 ? "day" : "night";
}

function completeProvisioning(): ProvisioningSnapshot {
  const now = "2026-08-31T12:00:00.000Z";
  let state = createProvisioningState("0.4.0", now);
  for (const id of provisioningStepIds) state = setStepStatus(state, id, "passed", now);
  for (const id of providerOnboardingIds) {
    state = setProviderLaunchVerified(state, id, now);
    state = setProviderOwnerConfirmation(state, id, true, now);
  }
  state = {
    ...state,
    applications: {
      microsoftEdge: { status: "verified", updatedAt: now, code: "microsoft-edge-verified" },
      chatgptDesktop: { status: "verified", updatedAt: now, code: "chatgpt-desktop-verified" },
      trafficResearchLab: { status: "verified", updatedAt: now, code: "traffic-research-lab-verified" }
    }
  };
  return { ...state, resumeStepId: null, ready: true };
}

function wallSnapshot(overrides: Partial<WallTouchSnapshot> = {}): WallTouchSnapshot {
  const disconnected = { state: "disconnected" as const, updatedAt: null };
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
    applications: { applications: applicationCatalog.map((application) => ({ ...application })) },
    connections: { weather: disconnected, news: disconnected, calendar: disconnected, tasks: disconnected, portfolio: disconnected, photos: disconnected, hue: disconnected, spotify: disconnected },
    ...overrides
  };
}

function hueRuntimeSnapshot(overrides: Partial<HueRuntimeSnapshot> = {}): HueRuntimeSnapshot {
  return {
    connection: { state: "unconfigured", bridge: null, candidates: [], linkButtonDeadline: null, message: null, updatedAt: null },
    smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] },
    ...overrides
  };
}

function spotifyRuntimeSnapshot(connection: Partial<SpotifyRuntimeSnapshot["connection"]> = {}): SpotifyRuntimeSnapshot {
  return {
    connection: {
      state: "unconfigured",
      clientIdConfigured: false,
      account: null,
      authorizationExpiresAt: null,
      message: null,
      updatedAt: null,
      ...connection
    },
    media: {
      currentItem: null,
      playbackState: "stopped",
      progressSeconds: 0,
      volumePercent: 0,
      queuePreview: [],
      selectedDevice: null,
      savedContent: [],
      devices: [],
      shuffle: false,
      repeat: "off",
      restrictions: [],
      confirmedAt: "2026-09-02T16:30:00.000Z",
      stale: false
    },
    devices: [],
    playlists: [],
    search: null,
    commands: []
  };
}

function installNavigationApi(): {
  emitClose(requestId: string): void;
  emitCloseCancelled(requestId: string): void;
  emitNavigate(moduleId: ModuleId): void;
  emitEmbeddedLocalStatus(status: EmbeddedLocalAppStatus): void;
  emitDisplay(width: number, height: number): void;
  emitDisplayMetrics(snapshot: DisplayMetricsSnapshot): void;
  emitPrepare(request: ProviderTransitionPrepare): void;
  emitSnapshot(next: WallTouchSnapshot): void;
  emitBoard(next: BoardSnapshot): void;
  emitCancellation(reason: "lock" | "suspend" | "renderer-loss"): void;
  api: ShellApi;
} {
  let navigateListener: ((moduleId: ModuleId) => void) | undefined;
  let closeListener: ((request: ShellCloseRequest) => void) | undefined;
  let closeCancellationListener: ((cancellation: ShellCloseCancellation) => void) | undefined;
  let prepareListener: ((request: ProviderTransitionPrepare) => void) | undefined;
  let snapshotListener: ((next: WallTouchSnapshot) => void) | undefined;
  let boardListener: ((next: BoardSnapshot) => void) | undefined;
  let embeddedLocalStatusListener: ((status: EmbeddedLocalAppStatus) => void) | undefined;
  const cancellationListeners = new Set<(event: { reason: "lock" | "suspend" | "renderer-loss" }) => void>();
  const displayListeners = new Set<(snapshot: DisplayMetricsSnapshot) => void>();
  const snapshot = wallSnapshot();
  const provisioning = completeProvisioning();
  const googleConnection = {
    account: { state: "disconnected" as const, accountLabel: null, updatedAt: null },
    calendar: { state: "disconnected" as const, updatedAt: null },
    tasks: { state: "disconnected" as const, updatedAt: null },
    selectedCalendarIds: [],
    selectedTaskListIds: []
  };
  const hueConnection = hueRuntimeSnapshot();
  const spotifyConnection = spotifyRuntimeSnapshot();
  let homeLayoutState: HomeLayoutState = { layout: canonicalHomeLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" };
  const emitNavigate = (moduleId: ModuleId): void => navigateListener?.(moduleId);
  const api = {
    getSnapshot: vi.fn(async () => snapshot),
    getHomeLayout: vi.fn(async () => ({ status: "ok" as const, state: homeLayoutState })),
    previewHomeLayout: vi.fn(async (layout) => ({ status: "ok" as const, state: { ...homeLayoutState, layout } })),
    commitHomeLayout: vi.fn(async (layout, expectedLayoutVersion) => {
      if (expectedLayoutVersion !== homeLayoutState.layoutVersion) return { status: "rejected" as const, reason: "stale-version" as const, state: homeLayoutState };
      homeLayoutState = { layout, layoutVersion: expectedLayoutVersion + 1, undoAvailableUntilMs: Date.now() + 10_000, recovery: "none" };
      return { status: "ok" as const, state: homeLayoutState };
    }),
    undoHomeLayout: vi.fn(async (expectedLayoutVersion) => expectedLayoutVersion === homeLayoutState.layoutVersion
      ? { status: "ok" as const, state: { ...homeLayoutState, layoutVersion: expectedLayoutVersion + 1, undoAvailableUntilMs: null } }
      : { status: "rejected" as const, reason: "stale-version" as const, state: homeLayoutState }),
    resetHomeLayout: vi.fn(async () => ({ status: "ok" as const, state: { ...homeLayoutState, layout: canonicalHomeLayout } })),
    getDisplayMetrics: vi.fn(async () => ({ displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 2560 }, layoutVersion: 1 })),
    getNews: vi.fn(async () => ({ items: [], updatedAt: null, stale: false })),
    refreshNews: vi.fn(async () => ({ items: [], updatedAt: null, stale: false })),
    openNewsItem: vi.fn(async () => undefined),
    choosePhotoFolder: vi.fn(async () => null),
    listPhotos: vi.fn(async () => []),
    listRecipes: vi.fn(async () => []),
    openRecipeSource: vi.fn(async () => undefined),
    saveRecipe: vi.fn(async () => []),
    deleteRecipe: vi.fn(async () => []),
    exportRecipes: vi.fn(async () => ({ status: "canceled" as const })),
    restoreRecipes: vi.fn(async () => ({ status: "canceled" as const })),
    setCookingWakeLock: vi.fn(async (active: boolean) => ({ active })),
    getCalendarDetail: vi.fn(async () => ({ generatedAt: "2026-09-02T18:00:00.000Z", events: [], calendars: [], total: 0 })),
    getTasksDetail: vi.fn(async () => ({ generatedAt: "2026-09-02T18:00:00.000Z", tasks: [], reminders: [], taskLists: [{ id: "local-inbox", source: "local" as const, title: "Inbox", selected: true, canEdit: true, canDelete: false, syncState: "local" as const }], checklists: [], checklistItems: [], total: 0 })),
    applyInformationMutation: vi.fn(async () => ({ status: "committed" as const })),
    getGoogleConnection: vi.fn(async () => googleConnection),
    configureGoogleClientId: vi.fn(async () => googleConnection),
    importGoogleCredentials: vi.fn(async () => ({ status: "configured" as const, connection: googleConnection })),
    connectGoogle: vi.fn(async () => googleConnection),
    cancelGoogleConnect: vi.fn(async () => googleConnection),
    refreshGoogle: vi.fn(async () => googleConnection),
    disconnectGoogle: vi.fn(async () => googleConnection),
    setGoogleCalendarSelection: vi.fn(async () => googleConnection),
    setGoogleTaskListSelection: vi.fn(async () => googleConnection),
    getHueConnection: vi.fn(async () => hueConnection),
    discoverHueBridges: vi.fn(async () => hueConnection),
    pairHueBridge: vi.fn(async () => hueConnection),
    disconnectHue: vi.fn(async () => hueConnection),
    refreshHue: vi.fn(async () => hueConnection),
    sendHueCommand: vi.fn(async () => hueConnection),
    getSpotifyConnection: vi.fn(async () => spotifyConnection),
    configureSpotifyClient: vi.fn(async () => spotifyConnection),
    connectSpotify: vi.fn(async () => spotifyConnection),
    cancelSpotifyConnect: vi.fn(async () => spotifyConnection),
    disconnectSpotify: vi.fn(async () => spotifyConnection),
    refreshSpotify: vi.fn(async () => spotifyConnection),
    sendSpotifyCommand: vi.fn(async () => spotifyConnection),
    searchSpotify: vi.fn(async () => spotifyConnection),
    loadSpotifyPlaylists: vi.fn(async () => spotifyConnection),
    setSpotifySurface: vi.fn(async () => undefined),
    getBoard: vi.fn(async () => snapshot.board),
    mutateBoard: vi.fn(async () => ({ status: "committed" as const, snapshot: snapshot.board })),
    getBoardScene: vi.fn(async (sceneId: string) => ({ status: "rejected" as const, reason: "not-found" as const, sceneId })),
    saveBoardScene: vi.fn(async () => ({ status: "saved" as const, snapshot: snapshot.board })),
    flushBoard: vi.fn(async () => ({ status: "flushed" as const, snapshot: snapshot.board })),
    retryBoard: vi.fn(async () => ({ status: "flushed" as const, snapshot: snapshot.board })),
    exportBoardBundle: vi.fn(async () => ({ status: "canceled" as const })),
    exportBoardImage: vi.fn(async () => ({ status: "canceled" as const })),
    navigate: vi.fn(async (moduleId: ModuleId) => emitNavigate(moduleId)),
    setEmbeddedLocalViewport: vi.fn(async () => undefined),
    activity: vi.fn(),
    onCloseRequested: vi.fn((callback: (request: ShellCloseRequest) => void) => { closeListener = callback; return () => { closeListener = undefined; }; }),
    onCloseCancelled: vi.fn((callback: (cancellation: ShellCloseCancellation) => void) => { closeCancellationListener = callback; return () => { closeCancellationListener = undefined; }; }),
    respondToCloseRequest: vi.fn(),
    onNavigate: vi.fn((callback: (moduleId: ModuleId) => void) => { navigateListener = callback; return () => undefined; }),
    onEmbeddedLocalAppStatus: vi.fn((callback: (status: EmbeddedLocalAppStatus) => void) => { embeddedLocalStatusListener = callback; return () => undefined; }),
    onSnapshot: vi.fn((callback: (next: WallTouchSnapshot) => void) => { snapshotListener = callback; return () => undefined; }),
    onBoardSnapshot: vi.fn((callback: (next: BoardSnapshot) => void) => { boardListener = callback; return () => undefined; }),
    onDisplayMetrics: vi.fn((callback: (snapshot: DisplayMetricsSnapshot) => void) => { displayListeners.add(callback); return () => displayListeners.delete(callback); }),
    onProviderTransitionPrepare: vi.fn((callback: (request: ProviderTransitionPrepare) => void) => { prepareListener = callback; return () => undefined; }),
    onInteractionCancellation: vi.fn((callback: (event: { reason: "lock" | "suspend" | "renderer-loss" }) => void) => {
      cancellationListeners.add(callback);
      return () => { cancellationListeners.delete(callback); };
    }),
    onWakeGeneration: vi.fn(() => () => undefined),
    updateSettings: vi.fn(async (patch) => ({ ...snapshot.settings, ...patch })),
    acknowledgeProviderTransition: vi.fn(async () => undefined),
    requestAudioFeedback: vi.fn(async () => undefined),
    retryService: vi.fn(async () => undefined),
    getProvisioning: vi.fn(async () => provisioning),
    runProvisioningStep: vi.fn(async () => provisioning),
    repairProvisioning: vi.fn(async () => provisioning),
    launchProvisioningProvider: vi.fn(async () => provisioning),
    confirmProvisioningProvider: vi.fn(async () => provisioning),
    retryProvisioningStep: vi.fn(async () => provisioning),
    searchWeatherLocations: vi.fn(async () => []),
    openProvisioningSettings: vi.fn(async () => undefined),
    exportProvisioningReport: vi.fn(async () => ({ status: "canceled" as const })),
    launchChatGptDesktop: vi.fn(async () => ({ status: "launched" as const })),
    launchApplication: vi.fn(async () => undefined)
  } as unknown as ShellApi;
  window.wallTouch = api;
  const emitDisplayMetrics = (next: DisplayMetricsSnapshot): void => displayListeners.forEach((listener) => listener(next));
  return { api, emitClose: requestId => closeListener?.({ requestId }), emitCloseCancelled: requestId => closeCancellationListener?.({ requestId, reason: "timeout" }), emitNavigate, emitEmbeddedLocalStatus: (status: EmbeddedLocalAppStatus) => embeddedLocalStatusListener?.(status), emitDisplay: (width, height) => emitDisplayMetrics({ displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width, height }, layoutVersion: 2 }), emitDisplayMetrics, emitPrepare: (request) => prepareListener?.(request), emitSnapshot: (next) => snapshotListener?.(next), emitBoard: (next) => boardListener?.(next), emitCancellation: (reason) => cancellationListeners.forEach((listener) => listener({ reason })) };
}

vi.mock("../../shared/buildProfile", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../shared/buildProfile")>();
  return {
    ...actual,
    get buildProfile() {
      return buildProfileState.value;
    }
  };
});

function candidateHandle(theme: ThemeAssetHandle["theme"], release = vi.fn()): ThemeAssetHandle {
  const surface = (id: string, role: "basePlate" | "midground" | "frame") => {
    const image = document.createElement("img");
    image.src = `blob:${id}`;
    return { id, role, sha256: "a".repeat(64), width: 1, height: 1, kind: "image" as const, image };
  };
  return {
    theme,
    decodedBytes: 4,
    sources: [`bundled/${theme}/base.webp`, `bundled/${theme}/header.webp`, `bundled/${theme}/frame.webp`],
    surfaces: [surface(`${theme}-base`, "basePlate"), surface(`${theme}-header`, "midground"), surface(`${theme}-frame`, "frame")],
    get released() { return release.mock.calls.length > 0; },
    release
  };
}

function retainedImage(handle: ThemeAssetHandle): HTMLImageElement {
  const surface = handle.surfaces[0];
  if (surface.kind !== "image") throw new Error("Expected retained image fixture");
  return surface.image;
}

function bitmapHandle(theme: ThemeAssetHandle["theme"], bitmap: ImageBitmap, release = vi.fn()): ThemeAssetHandle {
  const imageSurface = (id: string, role: "midground" | "frame") => ({ id, role, sha256: "a".repeat(64), width: 1, height: 1, kind: "image" as const, image: document.createElement("img") });
  return {
    theme,
    decodedBytes: 4,
    sources: [`bundled/${theme}/base.webp`, `bundled/${theme}/header.webp`, `bundled/${theme}/frame.webp`],
    surfaces: [{ id: `${theme}-base`, role: "basePlate", sha256: "a".repeat(64), width: 1, height: 1, kind: "bitmap", bitmap }, imageSurface(`${theme}-header`, "midground"), imageSurface(`${theme}-frame`, "frame")],
    get released() { return release.mock.calls.length > 0; },
    release
  };
}

function proofPackageHandle(release = vi.fn()): ThemeAssetHandle {
  const surface = (id: string, role: "basePlate" | "midground" | "foreground" | "frame") => ({ id, role, sha256: id[0].repeat(64), width: 1, height: 1, kind: "image" as const, image: document.createElement("img") });
  return {
    theme: "open-house",
    decodedBytes: 24,
    sources: ["bundled/open-house/base.webp", "bundled/open-house/header.webp", "bundled/open-house/frame.webp", "bundled/open-house/daylight.webp", "bundled/open-house/plant-left.webp", "bundled/open-house/plant-right.webp"],
    surfaces: [surface("gallery-base", "basePlate"), surface("gallery-header", "midground"), surface("gallery-frame", "frame"), surface("gallery-daylight", "midground"), surface("gallery-plant-left", "foreground"), surface("gallery-plant-right", "foreground")],
    get released() { return release.mock.calls.length > 0; },
    release
  };
}

const proofComposition = {
  schemaVersion: 1,
  themes: [{
    themeId: "open-house", scenePlanId: "scene-v1/open-house",
    layers: { basePlate: "gallery-base", header: "gallery-header", frame: "gallery-frame", midground: ["gallery-daylight"], foreground: ["gallery-plant-left", "gallery-plant-right"] },
    frame: { capInsets: { top: 0, right: 0, bottom: 0, left: 0 }, legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"] },
    bindings: [
      { recipeId: "open-house-daylight", assetIds: ["gallery-daylight"], pivot: { x: .5, y: .5 }, overscan: { x: .12, y: 0 }, extent: { x: .12, y: 0 }, corridor: { x: 0, y: .1, width: 1, height: .2 } },
      { recipeId: "open-house-plant-sway", assetIds: ["gallery-plant-left", "gallery-plant-right"], pivot: { x: .5, y: 1 }, overscan: { x: .02, y: .02 }, extent: { x: .02, y: .02 }, corridor: { x: 0, y: .55, width: 1, height: .45 } }
    ]
  }]
} as RuntimeThemeComposition;

const appearanceComposition = {
  schemaVersion: 1,
  themes: (["open-house", "techno", "colorful", "deep-space"] as const).map((themeId) => ({
    themeId,
    scenePlanId: `scene-v1/${themeId}`,
    layers: { basePlate: `${themeId}-base`, header: `${themeId}-header`, frame: `${themeId}-frame`, midground: [], foreground: [] },
    frame: { capInsets: { top: 0, right: 0, bottom: 0, left: 0 }, legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"] },
    bindings: []
  }))
} as RuntimeThemeComposition;

async function openV2Settings(): Promise<void> {
  await act(async () => Promise.resolve());
  fireEvent.click(screen.getByRole("button", { name: "Settings" }), { detail: 0 });
  await act(async () => vi.advanceTimersByTimeAsync(180));
}

function openAppsShelfWithFakeTimers(): void {
  const dock = screen.getByRole("navigation", { name: "WallTouch apps" });
  fireEvent.click(within(dock).getByRole("button", { name: "Apps" }));
  act(() => vi.advanceTimersByTime(180));
}

function openShelfDestinationWithFakeTimers(name: string): void {
  openAppsShelfWithFakeTimers();
  fireEvent.click(screen.getByRole("button", { name }));
  act(() => vi.advanceTimersByTime(180));
}

async function pressShelfDestination(name: string): Promise<void> {
  const dock = await screen.findByRole("navigation", { name: "WallTouch apps" });
  await act(async () => {
    fireEvent.click(within(dock).getByRole("button", { name: "Apps" }));
    await Promise.resolve();
  });
  await waitFor(() => expect(document.querySelector('[data-stage-destination="apps"]')).toBeInTheDocument());
  const shelf = document.querySelector<HTMLElement>('[data-stage-destination="apps"]');
  if (!shelf) throw new Error("Apps shelf did not mount");
  await act(async () => {
    fireEvent.click(within(shelf).getByRole("button", { name }));
    await Promise.resolve();
  });
}

function installPositiveThemeStageGeometry(): void {
  const original = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    if (this.hasAttribute("data-theme-stage")) return { x: 0, y: 0, left: 0, top: 0, right: 1440, bottom: 2560, width: 1440, height: 2560, toJSON: () => ({}) } as DOMRect;
    return original.call(this);
  });
}

describe("WallTouch shell", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
    buildProfileState.value = "legacy";
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete window.wallTouch;
    delete window.walltouchQualificationTrials;
    window.history.replaceState({}, "", "/");
  });

  it("mounts only the saved theme when the first native snapshot is delayed", async () => {
    buildProfileState.value = "release";
    const { api } = installNavigationApi();
    const saved = wallSnapshot();
    let finish!: (next: WallTouchSnapshot) => void;
    vi.mocked(api.getSnapshot).mockReturnValue(new Promise(resolve => { finish = resolve; }));
    const view = render(<App />, { reactStrictMode: true });
    expect(view.container.querySelector("[data-visual-theme]")).toBeNull();
    expect(view.container.querySelector(".today-canvas")).toBeNull();
    expect(api.getSnapshot).toHaveBeenCalledTimes(1);
    await act(async () => finish({ ...saved, settings: { ...saved.settings, visualTheme: "nightcap" } }));
    await waitFor(() => expect(view.container.querySelector(".portrait-shell")).toHaveAttribute("data-visual-theme", "nightcap"));
    expect(view.container.querySelector(".nc-bar")).toBeInTheDocument();
  });

  it("binds touch-trial evidence to the applied finite layout and real workflow view", async () => {
    buildProfileState.value = "qualification";
    window.history.replaceState({}, "", "/?qualificationRoute=qualification-touch");
    installNavigationApi();
    const publishAggregate = vi.fn<(evidence: TouchTrialEvidence) => Promise<void>>().mockResolvedValue(undefined);
    window.walltouchQualificationTrials = { publishAggregate };
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 1000 });
    render(<App />);

    await waitFor(() => expect(screen.getByRole("button", { name: "Start Tester" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("Select Workflow"), { target: { value: "home" } });
    fireEvent.change(screen.getByLabelText("Select Layout Fixture"), { target: { value: "compact" } });
    await waitFor(() => expect(screen.getByRole("region", { name: "Portrait Home" })).toHaveAttribute("data-today-canvas", "semantic"));

    fireEvent.click(screen.getByRole("button", { name: "Start Tester" }));
    fireEvent.change(screen.getByLabelText("Select Workflow"), { target: { value: "photo" } });
    await waitFor(() => expect(document.querySelector("[data-active-module='photos']")).toBeInTheDocument());
    const photoTarget = screen.getByRole("button", { name: "Choose photo folder" });
    fireEvent.pointerDown(photoTarget, { pointerType: "touch", isPrimary: true, pointerId: 1, clientY: 750 });
    fireEvent.pointerUp(photoTarget, { pointerType: "touch", isPrimary: true, pointerId: 1, clientY: 750 });
    expect(screen.getByRole("button", { name: "Success" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Success" }));

    await waitFor(() => expect(publishAggregate.mock.calls.at(-1)?.[0].testers[0]?.workflows.find((record) => record.workflow === "photo" && record.layoutFixture === "compact")).toMatchObject({ attempts: 1, successes: 1 }));
  });

  it("installs a qualification-only controller that authenticates persistent production art", async () => {
    buildProfileState.value = "qualification";
    const handle = proofPackageHandle();
    const loader: ThemeAssetLoaderLike = { load: vi.fn(async () => handle), cancel: vi.fn(), cacheBytes: () => 0 };
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { frames.push(callback); return frames.length; });
    render(<App themeAssetLoader={loader} runtimeThemeComposition={proofComposition} installedRuntimeThemes={["open-house"]} />);
    await act(async () => Promise.resolve());

    expect(window.wallTouchQualificationCapture).toBeDefined();
    let application!: Promise<void>;
    act(() => { application = window.wallTouchQualificationCapture!.apply({
      theme: "open-house", scheme: "day", motion: "still", scale: "100", textScale: "100", view: "today",
      layoutFixture: "canonical", contentFixture: "today-proof-v1", proofClockFixture: "proof-clock-v1", phaseMs: 0
    }); });
    await act(async () => Promise.resolve());
    act(() => frames.pop()?.(performance.now()));
    act(() => frames.pop()?.(performance.now()));
    await act(async () => application);

    const stage = document.querySelector("[data-theme-stage]");
    expect(stage).toHaveAttribute("data-theme-assets-ready", "true");
    expect(stage).toHaveAttribute("data-theme-surface-owner", "stage");
    expect(stage).toHaveAttribute("data-theme-asset-set", expect.stringContaining("gallery-base:"));
    expect(stage).toHaveAttribute("data-scene-recipe-set", "open-house-daylight,open-house-plant-sway");
    expect(document.querySelector("[data-appearance-transition]")).not.toBeInTheDocument();
    expect(screen.getByRole("banner", { name: "WallTouch status" })).toHaveTextContent("12:00 PM");
    const pressed = document.createElement("button");
    pressed.dataset.pointerState = "pressed";
    document.body.append(pressed);
    expect((window.wallTouchQualificationCapture as unknown as { metrics(): unknown }).metrics()).toEqual({
      themeId: "open-house", decodedThemeBytes: 24, cacheBytes: 0, activePointerStates: 1, unhandledRejections: 0,
      sceneMotion: "still", sceneMode: "fixed", performanceLatchActive: false
    });
    pressed.remove();
  });

  it("keeps the validated Today proof projection fixed after later live snapshot publications", async () => {
    buildProfileState.value = "qualification";
    const controls = installNavigationApi();
    const handle = proofPackageHandle();
    const loader: ThemeAssetLoaderLike = { load: vi.fn(async () => handle), cancel: vi.fn(), cacheBytes: () => 0 };
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { frames.push(callback); return frames.length; });
    render(<App themeAssetLoader={loader} runtimeThemeComposition={proofComposition} installedRuntimeThemes={["open-house"]} />);
    await act(async () => Promise.resolve());

    let application!: Promise<void>;
    act(() => { application = window.wallTouchQualificationCapture!.apply({
      theme: "open-house", scheme: "day", motion: "still", scale: "100", textScale: "100", view: "today",
      layoutFixture: "canonical", contentFixture: "today-proof-v1", proofClockFixture: "proof-clock-v1", phaseMs: 0
    }); });
    await act(async () => Promise.resolve());
    act(() => frames.pop()?.(performance.now()));
    act(() => frames.pop()?.(performance.now()));
    await act(async () => application);

    expect(screen.getByRole("button", { name: "Markets steady before Friday report" })).toBeVisible();
    expect(document.querySelector("[data-theme-stage]")).toHaveAttribute("data-content-fixture", "today-proof-v1");

    const liveStory = { id: "live-publication-story", title: "Later live publication", source: "Live desk", publishedAt: null, url: "https://example.test/live", summary: "Live state" };
    act(() => controls.emitSnapshot(wallSnapshot({ today: { ...wallSnapshot().today, headlines: [liveStory], household: { summary: "Later live household", peopleHome: 0, lightsOn: 0 } } })));

    expect(screen.getByRole("button", { name: "Markets steady before Friday report" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Later live publication" })).not.toBeInTheDocument();
    expect(screen.queryByText("Later live household")).not.toBeInTheDocument();
    expect(document.querySelector("[data-theme-stage]")).toHaveAttribute("data-content-fixture", "today-proof-v1");
    expect(controls.api.updateSettings).not.toHaveBeenCalled();
    expect(controls.api.refreshNews).not.toHaveBeenCalled();
    expect(controls.api.commitHomeLayout).not.toHaveBeenCalled();
    expect(controls.api.runProvisioningStep).not.toHaveBeenCalled();
    expect(controls.api.saveRecipe).not.toHaveBeenCalled();
  });

  it("threads the validated current package and motion bindings into Settings preview", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    installNavigationApi();
    const handle = proofPackageHandle();
    const loader: ThemeAssetLoaderLike = { load: vi.fn(async () => handle), cancel: vi.fn(), cacheBytes: () => 0 };
    render(<App themeAssetLoader={loader} runtimeThemeComposition={proofComposition} installedRuntimeThemes={["open-house"]} />);

    await openV2Settings();
    await act(async () => Promise.resolve());

    const preview = screen.getByTestId("theme-preview");
    expect(preview).toHaveAttribute("data-preview-status", "ready");
    expect(preview.querySelector("[data-preview-base]")).toHaveAttribute("data-decoded-theme-surface", "gallery-base");
    expect(preview.querySelector("[data-scene-id='daylight-a'] [data-decoded-theme-surface='gallery-daylight']")).toBeInTheDocument();
    expect(preview.querySelector("[data-scene-id='plant-a'] [data-decoded-theme-surface='gallery-plant-left']")).toBeInTheDocument();
  });

  it("keeps recovery, sound, and appearance controls in one scrollable Settings page", async () => {
    buildProfileState.value = "release";
    const controls = installNavigationApi();
    controls.api.getRobinhoodConnection = vi.fn().mockResolvedValue({ state: "needs-action", accountLabel: null, updatedAt: null });
    render(<App />);
    await waitFor(() => {
      expect(controls.api.onSnapshot).toHaveBeenCalled();
      expect(controls.api.onNavigate).toHaveBeenCalled();
    });

    act(() => controls.emitSnapshot(wallSnapshot({ activeRoute: "settings", services: { displayWatcher: "recovering", audioHost: "recovering" } })));
    act(() => controls.emitNavigate("settings"));
    await waitFor(() => expect(document.querySelector("main[data-active-module='settings']")).toBeInTheDocument());

    const settingsPage = await screen.findByTestId("settings-scroll-stack");
    expect(settingsPage).toHaveClass("page", "settings-page");
    expect(within(settingsPage).getAllByRole("heading")[0]).toHaveTextContent("Settings");
    const shortcuts = within(settingsPage).getByRole("navigation", { name: "Settings sections" });
    await screen.findByRole("region", { name: "Google connection" });
    await screen.findByRole("region", { name: "Spotify connection" });
    await screen.findByRole("region", { name: "Philips Hue connection" });
    await screen.findByRole("region", { name: "Robinhood connection" });
    const providerIds = ["settings-google", "settings-spotify", "settings-hue", "settings-portfolio", "settings-recipes"];
    expect([...settingsPage.querySelectorAll("section[id]")].map(section => section.id).filter(id => providerIds.includes(id))).toEqual(providerIds);
    fireEvent.click(within(shortcuts).getByRole("button", { name: "Themes" }));
    expect(within(settingsPage).getByRole("heading", { name: "Theme" }).closest("section")).toHaveFocus();
    expect(within(settingsPage).getByRole("heading", { name: "Service recovery" })).toBeVisible();
    expect(within(settingsPage).getByRole("heading", { name: "Sound feedback" })).toBeVisible();
    expect(within(settingsPage).getByRole("heading", { name: "Theme" })).toBeVisible();
  });

  it("routes native calendar and task setup to Google without changing legacy preferences or launching websites", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "release";
    const { api } = installNavigationApi();
    const connection = await api.getGoogleConnection();
    let finishGoogle!: (value: typeof connection) => void;
    vi.mocked(api.getGoogleConnection).mockImplementationOnce(() => new Promise(resolve => { finishGoogle = resolve; }));
    vi.mocked(api.getSnapshot).mockResolvedValue(wallSnapshot({ settings: { ...defaultSettings, calendarProvider: "outlook", taskProvider: "todoist" } }));
    render(<App />);
    await openV2Settings();
    expect(screen.queryByRole("radiogroup", { name: "Calendar provider" })).not.toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "To-do provider" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Manage Google Calendar & Tasks" }));
    await act(async () => finishGoogle(connection));
    expect(screen.getByRole("region", { name: "Google connection" })).toHaveFocus();
    expect(api.updateSettings).not.toHaveBeenCalled();
    expect(api.launchApplication).not.toHaveBeenCalled();
  });

  it("validates, persists, and refreshes an owner-selected News feed", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "release";
    const { api } = installNavigationApi();
    render(<App />);
    await openV2Settings();

    const input = screen.getByRole("textbox", { name: "News RSS feed" });
    fireEvent.change(input, { target: { value: "https://user:secret@example.com/feed.xml" } });
    fireEvent.click(screen.getByRole("button", { name: "Save news feed" }));
    expect(screen.getByRole("alert")).toHaveTextContent("credential-free HTTPS");
    expect(api.updateSettings).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "https://example.com/feed.xml" } });
    fireEvent.click(screen.getByRole("button", { name: "Save news feed" }));
    await act(async () => Promise.resolve());

    expect(api.updateSettings).toHaveBeenCalledWith({ newsFeedUrl: "https://example.com/feed.xml" });
    expect(api.refreshNews).toHaveBeenCalledTimes(1);
  });

  it("reports a saved News feed as unrefreshed when the main service returns a stale error", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "release";
    const { api } = installNavigationApi();
    vi.mocked(api.refreshNews).mockResolvedValueOnce({ items: [], updatedAt: null, stale: true, error: "Feed returned 503" });
    render(<App />);
    await openV2Settings();

    fireEvent.change(screen.getByRole("textbox", { name: "News RSS feed" }), { target: { value: "https://example.com/feed.xml" } });
    fireEvent.click(screen.getByRole("button", { name: "Save news feed" }));
    await act(async () => Promise.resolve());

    expect(screen.getByRole("alert")).toHaveTextContent("feed was saved, but it could not be refreshed");
    expect(screen.queryByText("News feed saved and refreshed.")).not.toBeInTheDocument();
  });

  it("reports a News settings persistence failure without claiming the feed was saved", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "release";
    const { api } = installNavigationApi();
    vi.mocked(api.updateSettings).mockRejectedValueOnce(new Error("Settings unavailable"));
    render(<App />);
    await openV2Settings();

    fireEvent.change(screen.getByRole("textbox", { name: "News RSS feed" }), { target: { value: "https://example.com/feed.xml" } });
    fireEvent.click(screen.getByRole("button", { name: "Save news feed" }));
    await act(async () => Promise.resolve());

    expect(screen.getByRole("alert")).toHaveTextContent("could not be saved");
    expect(screen.getByRole("alert")).toHaveTextContent("previous setting remains unchanged");
    expect(screen.getByRole("alert")).not.toHaveTextContent("was saved");
    expect(api.refreshNews).not.toHaveBeenCalled();
  });

  it("runs performance qualification with live cinematic timing and production schedules", async () => {
    buildProfileState.value = "qualification";
    installPositiveThemeStageGeometry();
    const handle = proofPackageHandle();
    const loader: ThemeAssetLoaderLike = { load: vi.fn(async () => handle), cancel: vi.fn(), cacheBytes: () => 4096 };
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { frames.push(callback); return frames.length; });
    render(<App themeAssetLoader={loader} runtimeThemeComposition={proofComposition} installedRuntimeThemes={["open-house"]} />);
    await act(async () => Promise.resolve());

    let application!: Promise<void>;
    act(() => { application = window.wallTouchQualificationCapture!.applyPerformance({ theme: "open-house", motion: "cinematic" }); });
    await act(async () => Promise.resolve());
    act(() => frames.pop()?.(performance.now()));
    act(() => frames.pop()?.(performance.now()));
    await act(async () => application);

    const runtime = document.querySelector("[data-scene-runtime]");
    expect(runtime).toHaveAttribute("data-scene-schedule-mode", "live");
    expect(runtime).not.toHaveAttribute("data-fixed-scene-phase");
    expect(window.wallTouchQualificationCapture!.metrics()).toMatchObject({
      themeId: "open-house", cacheBytes: 4096, sceneMotion: "cinematic", sceneMode: "live", performanceLatchActive: false
    });
  });

  it("suspends production scenes on lifecycle cancellation and resumes on the next authoritative snapshot", async () => {
    buildProfileState.value = "qualification";
    const controls = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    expect(document.querySelector("[data-theme-stage]")).toHaveAttribute("data-scene-suspended", "false");

    act(() => controls.emitCancellation("suspend"));
    expect(document.querySelector("[data-theme-stage]")).toHaveAttribute("data-scene-suspended", "true");

    act(() => controls.emitSnapshot(wallSnapshot({ settings: { ...defaultSettings, motionLevel: "cinematic" } })));
    expect(document.querySelector("[data-theme-stage]")).toHaveAttribute("data-scene-suspended", "false");
  });

  it("releases a qualification package when unmount supersedes the first paint barrier", async () => {
    buildProfileState.value = "qualification";
    const release = vi.fn();
    const handle = proofPackageHandle(release);
    const loader: ThemeAssetLoaderLike = { load: vi.fn(async () => handle), cancel: vi.fn(), cacheBytes: () => 4096 };
    const frames: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { frames.push(callback); return frames.length; });
    const view = render(<App themeAssetLoader={loader} runtimeThemeComposition={proofComposition} installedRuntimeThemes={["open-house"]} />);
    await act(async () => Promise.resolve());

    const controller = window.wallTouchQualificationCapture!;
    let application!: Promise<void>;
    act(() => { application = controller.apply({
      theme: "open-house", scheme: "day", motion: "still", scale: "100", textScale: "100", view: "today",
      layoutFixture: "canonical", contentFixture: "today-proof-v1", proofClockFixture: "proof-clock-v1", phaseMs: 0
    }); });
    const outcome = application.then(() => null, (error: unknown) => error);
    await act(async () => Promise.resolve());
    expect(loader.load).toHaveBeenCalledTimes(1);
    view.unmount();
    act(() => frames.pop()?.(performance.now()));
    act(() => frames.pop()?.(performance.now()));
    await act(async () => Promise.resolve());
    act(() => frames.pop()?.(performance.now()));
    act(() => frames.pop()?.(performance.now()));
    await act(async () => Promise.resolve());

    await expect(outcome).resolves.toEqual(expect.objectContaining({ message: "Qualification capture superseded" }));
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("persists one exact appearance patch without refresh and keeps broadcasts from repainting before 220ms", async () => {
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    buildProfileState.value = "qualification";
    const { api, emitSnapshot } = installNavigationApi();
    let resolvePersist!: (settings: typeof defaultSettings) => void;
    vi.mocked(api.updateSettings).mockImplementation(() => new Promise((resolve) => { resolvePersist = resolve as typeof resolvePersist; }));
    const currentHandle = candidateHandle("open-house");
    const handle = candidateHandle("techno");
    const themeAssetLoader: ThemeAssetLoaderLike = { load: vi.fn(async (theme) => theme === "open-house" ? currentHandle : handle), cancel: vi.fn() };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await openV2Settings();

    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Color scheme" })).getByRole("radio", { name: "Night" }));
    fireEvent.click(within(screen.getByRole("radiogroup", { name: "Motion level" })).getByRole("radio", { name: "Cinematic" }));
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Apply theme" })));

    expect(api.updateSettings).toHaveBeenCalledTimes(1);
    expect(api.updateSettings).toHaveBeenCalledWith({ visualTheme: "techno", colorScheme: "night", motionLevel: "cinematic" });
    expect(screen.getByRole("button", { name: "Apply theme" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    const incoming = { ...defaultSettings, visualTheme: "techno", colorScheme: "night", motionLevel: "cinematic" } as const;
    act(() => emitSnapshot(wallSnapshot({ settings: incoming, activeRoute: "settings" })));
    expect(document.querySelector("main.shell")?.getAttribute("style")).toContain(`--wt-canvas: ${themeCanvas("open-house", resolvedAutoScheme())}`);

    await act(async () => resolvePersist(incoming));
    expect(document.querySelector("[data-appearance-transition]")).toBeInTheDocument();
    // Artwork belongs to the stage, not a viewport cover above Settings/dock.
    expect(document.querySelector("[data-appearance-transition]")?.parentElement).toHaveClass("theme-stage");
    expect(screen.getByRole("button", { name: "Apply theme" })).toBeVisible();
    const candidateSurface = document.querySelector(".appearance-transition-to [data-decoded-theme-surface='techno-base']");
    expect(candidateSurface).toBeInTheDocument();
    expect(candidateSurface).toHaveAttribute("data-theme-surface-owner", "transition");
    expect(candidateSurface?.firstElementChild).toBe(retainedImage(handle));
    const currentSurface = document.querySelector(".appearance-transition-from [data-decoded-theme-surface='open-house-base']");
    expect(currentSurface).toHaveAttribute("data-theme-surface-owner", "transition");
    expect(currentSurface?.firstElementChild).toBe(retainedImage(currentHandle));
    expect(themeAssetLoader.load).toHaveBeenNthCalledWith(2, "techno", { currentDecodedBytes: 4 });
    expect(document.querySelector("main.shell")?.getAttribute("style")).toContain(`--wt-canvas: ${themeCanvas("open-house", resolvedAutoScheme())}`);
    act(() => vi.advanceTimersByTime(219));
    expect(document.querySelector("main.shell")?.getAttribute("style")).toContain(`--wt-canvas: ${themeCanvas("open-house", resolvedAutoScheme())}`);
    act(() => vi.advanceTimersByTime(1));
    expect(document.querySelector("main.shell")?.getAttribute("style")).toContain(`--wt-canvas: ${themeCanvas("techno", "night")}`);
    expect(document.querySelector("[data-appearance-transition]")).not.toBeInTheDocument();
    expect(api.getNews).not.toHaveBeenCalled();
    expect(api.listPhotos).toHaveBeenCalledTimes(1);
    expect(api.listRecipes).toHaveBeenCalledTimes(1);
  });

  it("retains a decoded candidate across persistence failure and retries without reloading", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.updateSettings).mockRejectedValueOnce(new Error("disk unavailable")).mockImplementationOnce(async (patch) => ({ ...defaultSettings, ...patch }));
    const release = vi.fn();
    const themeAssetLoader: ThemeAssetLoaderLike = { load: vi.fn(async (theme) => candidateHandle(theme, theme === "techno" ? release : vi.fn())), cancel: vi.fn() };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await openV2Settings();
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await act(async () => Promise.resolve());

    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Apply theme" })).toBeDisabled();
    expect(release).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await act(async () => Promise.resolve());
    act(() => vi.advanceTimersByTime(220));
    expect(api.updateSettings).toHaveBeenCalledTimes(2);
    expect(themeAssetLoader.load).toHaveBeenCalledTimes(2);
    expect(document.querySelector("main.shell")?.getAttribute("style")).toContain(`--wt-canvas: ${themeCanvas("techno", resolvedAutoScheme())}`);
  });

  it("paints the exact retained bitmap without constructing a URL-backed image", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    installNavigationApi();
    const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const candidate = bitmapHandle("techno", bitmap);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ clearRect: vi.fn(), drawImage } as unknown as CanvasRenderingContext2D);
    const themeAssetLoader: ThemeAssetLoaderLike = {
      load: vi.fn(async (theme) => theme === "open-house" ? candidateHandle(theme) : candidate),
      cancel: vi.fn()
    };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await openV2Settings();
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await act(async () => Promise.resolve());

    expect(document.querySelector(".appearance-transition-to canvas[data-decoded-theme-surface='techno-base']")).toBeInTheDocument();
    expect(drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1, 1);
    expect(document.querySelector(".appearance-transition-to [data-decoded-theme-surface='techno-base'] img")).not.toBeInTheDocument();
  });

  it("retries the persisted current package and can then preview another theme", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    installNavigationApi();
    let failCurrent = true;
    const themeAssetLoader: ThemeAssetLoaderLike = {
      load: vi.fn(async (theme) => {
        if (theme === "open-house" && failCurrent) {
          failCurrent = false;
          throw new Error("current decode failed");
        }
        return candidateHandle(theme);
      }),
      cancel: vi.fn()
    };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await openV2Settings();
    await act(async () => Promise.resolve());
    expect(within(screen.getByRole("region", { name: "Theme selection" })).getByRole("status")).toHaveTextContent("Current theme package could not be loaded");
    expect(screen.getByRole("button", { name: "Neon Forge" })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await act(async () => Promise.resolve());
    expect(within(screen.getByRole("region", { name: "Theme selection" })).getByRole("status")).toHaveTextContent("Theme preview ready");
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    expect(themeAssetLoader.load).toHaveBeenNthCalledWith(3, "techno", { currentDecodedBytes: 4 });
  });

  it("force-cancels an in-flight persisted-current decode on lifecycle cancellation", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { emitCancellation } = installNavigationApi();
    let resolveCurrent!: (handle: ThemeAssetHandle) => void;
    const release = vi.fn();
    const themeAssetLoader: ThemeAssetLoaderLike = {
      load: vi.fn(() => new Promise<ThemeAssetHandle>((resolve) => { resolveCurrent = resolve; })),
      cancel: vi.fn()
    };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await act(async () => Promise.resolve());
    expect(themeAssetLoader.load).toHaveBeenCalledWith("open-house", { currentDecodedBytes: 0 });

    act(() => emitCancellation("suspend"));
    expect(themeAssetLoader.cancel).toHaveBeenCalledTimes(2);
    await act(async () => resolveCurrent(candidateHandle("open-house", release)));
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("keeps a non-default persisted current package retryable when cancellation interleaves before the state mirror", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api, emitCancellation } = installNavigationApi();
    vi.mocked(api.getSnapshot).mockResolvedValue(wallSnapshot({ settings: { ...defaultSettings, visualTheme: "deep-space" }, activeRoute: "settings" }));
    let resolveCurrent!: (handle: ThemeAssetHandle) => void;
    const release = vi.fn();
    const themeAssetLoader: ThemeAssetLoaderLike = {
      load: vi.fn((theme) => {
        if (theme === "deep-space") emitCancellation("lock");
        return new Promise<ThemeAssetHandle>((resolve) => { resolveCurrent = resolve; });
      }),
      cancel: vi.fn()
    };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await act(async () => Promise.resolve());

    expect(within(screen.getByRole("region", { name: "Theme selection" })).getByRole("status")).toHaveTextContent("Current theme package could not be loaded");
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Gallery" })).toBeEnabled();
    await act(async () => resolveCurrent(candidateHandle("deep-space", release)));
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("does not start persisted-current decoding when the snapshot resolves after concealment", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api, emitCancellation } = installNavigationApi();
    let resolveSnapshot!: (snapshot: WallTouchSnapshot) => void;
    vi.mocked(api.getSnapshot).mockImplementation(() => new Promise((resolve) => { resolveSnapshot = resolve; }));
    const themeAssetLoader: ThemeAssetLoaderLike = { load: vi.fn(async (theme) => candidateHandle(theme)), cancel: vi.fn() };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    act(() => emitCancellation("lock"));
    await act(async () => resolveSnapshot(wallSnapshot()));
    expect(themeAssetLoader.load).not.toHaveBeenCalled();
  });

  it("recovers an interrupted current theme on a fresh snapshot without restarting an in-flight recovery", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api, emitCancellation, emitSnapshot } = installNavigationApi();
    const snapshot = wallSnapshot({ activeRoute: "settings", settings: { ...defaultSettings, visualTheme: "deep-space" } });
    vi.mocked(api.getSnapshot).mockResolvedValue(snapshot);
    const pending: Array<(handle: ThemeAssetHandle) => void> = [];
    const themeAssetLoader: ThemeAssetLoaderLike = {
      load: vi.fn(() => new Promise<ThemeAssetHandle>((resolve) => pending.push(resolve))),
      cancel: vi.fn()
    };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await act(async () => Promise.resolve());
    act(() => emitCancellation("suspend"));
    act(() => emitSnapshot(snapshot));
    act(() => emitSnapshot(snapshot));
    expect(within(screen.getByRole("region", { name: "Theme selection" })).getByRole("status")).toHaveTextContent("Loading Starfall preview");
    expect(pending).toHaveLength(2);
    await act(async () => pending[1](candidateHandle("deep-space")));
    expect(screen.getByRole("button", { name: "Gallery" })).toBeEnabled();
    const staleRelease = vi.fn();
    await act(async () => pending[0](candidateHandle("deep-space", staleRelease)));
    expect(staleRelease).toHaveBeenCalledOnce();
    expect(within(screen.getByRole("region", { name: "Theme selection" })).getByRole("status")).toHaveTextContent("Theme preview ready");
  });

  it("can cancel and apply a working alternative when the saved theme artwork fails", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.getSnapshot).mockResolvedValue(wallSnapshot({ activeRoute: "settings" }));
    const released = vi.fn();
    const themeAssetLoader: ThemeAssetLoaderLike = {
      load: vi.fn(async (theme) => {
        if (theme === "open-house") throw new Error("Theme asset decode mismatch");
        return candidateHandle(theme, released);
      }), cancel: vi.fn()
    };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await act(async () => Promise.resolve());
    expect(screen.getByRole("button", { name: "Neon Forge" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(released).toHaveBeenCalledOnce();
    expect(api.updateSettings).not.toHaveBeenCalled();
    released.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(document.querySelector('main.shell')).toHaveAttribute("data-visual-theme", "techno");
    expect(api.updateSettings).toHaveBeenCalledWith(expect.objectContaining({ visualTheme: "techno" }));
  });

  it("does not start persisted-current decoding when the snapshot resolves after teardown", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    let resolveSnapshot!: (snapshot: WallTouchSnapshot) => void;
    vi.mocked(api.getSnapshot).mockImplementation(() => new Promise((resolve) => { resolveSnapshot = resolve; }));
    const themeAssetLoader: ThemeAssetLoaderLike = { load: vi.fn(async (theme) => candidateHandle(theme)), cancel: vi.fn() };
    const view = render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    view.unmount();
    await act(async () => resolveSnapshot(wallSnapshot()));
    expect(themeAssetLoader.load).not.toHaveBeenCalled();
  });

  it("Cancel releases the candidate and sends no settings patch", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    const release = vi.fn();
    const themeAssetLoader: ThemeAssetLoaderLike = { load: vi.fn(async (theme) => candidateHandle(theme, theme === "techno" ? release : vi.fn())), cancel: vi.fn() };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await openV2Settings();
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(release).toHaveBeenCalledTimes(1);
    expect(api.updateSettings).not.toHaveBeenCalled();
    expect(document.querySelector("main.shell")?.getAttribute("style")).toContain(`--wt-canvas: ${themeCanvas("open-house", resolvedAutoScheme())}`);
  });

  it("releases a late candidate after renderer teardown", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    installNavigationApi();
    let resolveLoad!: (handle: ThemeAssetHandle) => void;
    const release = vi.fn();
    const themeAssetLoader: ThemeAssetLoaderLike = { load: vi.fn((theme) => theme === "open-house" ? Promise.resolve(candidateHandle(theme)) : new Promise<ThemeAssetHandle>((resolve) => { resolveLoad = resolve; })), cancel: vi.fn() };
    const view = render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await openV2Settings();
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    view.unmount();
    await act(async () => resolveLoad(candidateHandle("techno", release)));
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("releases the accepted candidate when teardown occurs during the 220ms crossfade", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    installNavigationApi();
    const release = vi.fn();
    const themeAssetLoader: ThemeAssetLoaderLike = { load: vi.fn(async (theme) => candidateHandle(theme, theme === "techno" ? release : vi.fn())), cancel: vi.fn() };
    const view = render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await openV2Settings();
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await act(async () => Promise.resolve());

    expect(document.querySelector("[data-appearance-transition]")).toBeInTheDocument();
    view.unmount();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("releases the old surface when teardown occurs before its postcommit retirement frame", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const frames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { const id = ++frameId; frames.set(id, callback); return id; });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => { frames.delete(id); });
    installNavigationApi();
    const releases = { current: vi.fn(), techno: vi.fn(), colorful: vi.fn() };
    const handles = {
      "open-house": candidateHandle("open-house", releases.current),
      techno: candidateHandle("techno", releases.techno),
      colorful: candidateHandle("colorful", releases.colorful)
    } as const;
    const themeAssetLoader: ThemeAssetLoaderLike = {
      load: vi.fn(async (theme) => handles[theme as keyof typeof handles]),
      cancel: vi.fn()
    };
    const view = render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await openV2Settings();

    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await act(async () => Promise.resolve());
    act(() => vi.advanceTimersByTime(220));
    const firstRetirementFrame = Math.max(...frames.keys());
    const firstRetirement = frames.get(firstRetirementFrame);
    frames.delete(firstRetirementFrame);
    act(() => firstRetirement?.(performance.now()));
    expect(releases.current).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Prism" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await act(async () => Promise.resolve());
    const fromSurface = document.querySelector(".appearance-transition-from [data-decoded-theme-surface='techno-base']");
    const toSurface = document.querySelector(".appearance-transition-to [data-decoded-theme-surface='colorful-base']");
    expect(fromSurface?.firstElementChild).toBe(retainedImage(handles.techno));
    expect(toSurface?.firstElementChild).toBe(retainedImage(handles.colorful));
    act(() => vi.advanceTimersByTime(220));
    expect(releases.techno).not.toHaveBeenCalled();

    view.unmount();
    expect(releases.techno).toHaveBeenCalledTimes(1);
    expect(releases.colorful).toHaveBeenCalledTimes(1);
  });

  it("keeps snapshot broadcasts non-authoritative for legacy appearance paint", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-31T12:00:00"));
    buildProfileState.value = "legacy";
    const { emitSnapshot } = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    expect(document.querySelector("main.shell")).toHaveAttribute("data-theme", "day");

    act(() => emitSnapshot(wallSnapshot({ settings: { ...defaultSettings, visualTheme: "techno", colorScheme: "night", motionLevel: "cinematic" } })));

    expect(document.querySelector("main.shell")).toHaveAttribute("data-theme", "day");
  });

  it("finalizes a persisted appearance behind route concealment without a compensating patch", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    let resolvePersist!: (settings: typeof defaultSettings) => void;
    vi.mocked(api.updateSettings).mockImplementation(() => new Promise((resolve) => { resolvePersist = resolve as typeof resolvePersist; }));
    const themeAssetLoader: ThemeAssetLoaderLike = { load: vi.fn(async (theme) => candidateHandle(theme)), cancel: vi.fn() };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await openV2Settings();
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    fireEvent.click(document.querySelector(".dock-today")!, { detail: 0 });
    const next = { ...defaultSettings, visualTheme: "techno" } as const;
    await act(async () => resolvePersist(next));

    expect(api.updateSettings).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-appearance-transition]")).not.toBeInTheDocument();
    expect(document.querySelector("main.shell")?.getAttribute("style")).toContain(`--wt-canvas: ${themeCanvas("techno", resolvedAutoScheme())}`);
  });

  it("cuts directly after persistence when system Reduced Motion is active", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: query === "(prefers-reduced-motion: reduce)", media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn() }) as unknown as MediaQueryList));
    const { api } = installNavigationApi();
    const themeAssetLoader: ThemeAssetLoaderLike = { load: vi.fn(async (theme) => candidateHandle(theme)), cancel: vi.fn() };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await openV2Settings();
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await act(async () => Promise.resolve());

    expect(api.updateSettings).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-appearance-transition]")).not.toBeInTheDocument();
    expect(document.querySelector("main.shell")?.getAttribute("style")).toContain(`--wt-canvas: ${themeCanvas("techno", resolvedAutoScheme())}`);
  });

  it("retires the old decoded surface on the first frame after 220ms and always by the 2000ms watchdog", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const frames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { const id = ++frameId; frames.set(id, callback); return id; });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => { frames.delete(id); });
    const { api } = installNavigationApi();
    const releases = { current: vi.fn(), techno: vi.fn(), colorful: vi.fn(), space: vi.fn() };
    const handles = {
      "open-house": candidateHandle("open-house", releases.current),
      techno: candidateHandle("techno", releases.techno),
      colorful: candidateHandle("colorful", releases.colorful),
      "deep-space": candidateHandle("deep-space", releases.space)
    } as const;
    const themeAssetLoader: ThemeAssetLoaderLike = { load: vi.fn(async (theme) => handles[theme as keyof typeof handles]), cancel: vi.fn() };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await openV2Settings();

    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await act(async () => Promise.resolve());
    act(() => vi.advanceTimersByTime(220));
    const initialRetirementFrame = Math.max(...frames.keys());
    const initialRetirement = frames.get(initialRetirementFrame);
    frames.delete(initialRetirementFrame);
    act(() => initialRetirement?.(performance.now()));
    expect(releases.current).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Prism" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await act(async () => Promise.resolve());
    act(() => vi.advanceTimersByTime(220));
    expect(releases.techno).not.toHaveBeenCalled();
    const retirementFrame = Math.max(...frames.keys());
    const retirement = frames.get(retirementFrame);
    frames.delete(retirementFrame);
    act(() => retirement?.(performance.now()));
    expect(releases.techno).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Starfall" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await act(async () => Promise.resolve());
    expect(api.updateSettings).toHaveBeenCalledTimes(3);
    expect(document.querySelector("[data-appearance-transition]")).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1_999));
    expect(releases.colorful).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(releases.colorful).toHaveBeenCalledTimes(1);
  });

  it("unlocks Home swipes when a route transition is cancelled, allowing the next gesture", async () => {
    buildProfileState.value = "qualification";
    installNavigationApi();
    render(<App />);
    await screen.findByRole("button", { name: "Edit Home" });
    const transition = vi.spyOn(TransitionCoordinator.prototype, "transition");
    transition.mockResolvedValueOnce({ status: "cancelled", reason: "superseded" });
    const region = screen.getByTestId("route-swipe-region");
    Object.defineProperty(region, "clientWidth", { configurable: true, value: 1000 });
    const swipe = (pointerId: number): void => {
      fireEvent.pointerDown(region, { pointerId, pointerType: "touch", isPrimary: true, button: 0, clientX: 850, clientY: 500 });
      fireEvent.pointerMove(region, { pointerId, pointerType: "touch", clientX: 250, clientY: 500 });
      fireEvent.pointerUp(region, { pointerId, pointerType: "touch", clientX: 250, clientY: 500 });
    };
    swipe(80);
    await screen.findByText("Navigation could not be completed. Try again.");
    expect(region).not.toHaveAttribute("data-route-swipe-busy", "true");
    expect(document.querySelector('.portrait-shell')).toHaveAttribute("data-active-module", "today");
    transition.mockImplementationOnce(async request => { request.commit(); return { status: "completed" }; });
    swipe(81);
    await waitFor(() => expect(document.querySelector('.portrait-shell')).toHaveAttribute("data-active-module", "media"));
  });

  it("runs one route transition for a shell navigation despite the main echo", async () => {
    vi.useFakeTimers();
    installNavigationApi();
    const transition = vi.spyOn(TransitionCoordinator.prototype, "transition");
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(document.querySelector(".launch-recipes button")!);
    act(() => vi.advanceTimersByTime(180));
    await act(async () => Promise.resolve());

    expect(transition.mock.calls.filter(([request]) => request.kind === "route")).toHaveLength(1);
  });

  it("runs one route transition for dock-originated navigation", () => {
    vi.useFakeTimers();
    const { emitNavigate } = installNavigationApi();
    const transition = vi.spyOn(TransitionCoordinator.prototype, "transition");
    render(<App />);
    act(() => emitNavigate("recipes"));

    expect(transition.mock.calls.filter(([request]) => request.kind === "route")).toHaveLength(1);
  });

  it("explains a theme deadline failure without retrying on every provider snapshot", async () => {
    buildProfileState.value = "qualification";
    const { api, emitSnapshot } = installNavigationApi();
    const snapshot = wallSnapshot({ activeRoute: "settings" });
    vi.mocked(api.getSnapshot).mockResolvedValue(snapshot);
    const themeAssetLoader: ThemeAssetLoaderLike = {
      load: vi.fn(async () => { throw new Error("Theme candidate deadline exceeded"); }),
      cancel: vi.fn()
    };
    render(<App themeAssetLoader={themeAssetLoader} runtimeThemeComposition={appearanceComposition} />);
    await act(async () => Promise.resolve());
    act(() => emitSnapshot(snapshot));
    act(() => emitSnapshot(snapshot));
    expect(within(screen.getByRole("region", { name: "Theme selection" })).getByRole("status")).toHaveTextContent("Loading took too long");
    expect(themeAssetLoader.load).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
  });

  it("keeps the latest rapid navigation and sends no superseded route to main", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Settings" }), { detail: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Apps" }), { detail: 0 });
    await act(async () => Promise.resolve());
    expect(api.navigate).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(180));
    await act(async () => Promise.resolve());
    expect(document.querySelector("main[data-active-module='apps']")).toBeInTheDocument();
    expect(api.navigate).toHaveBeenCalledTimes(1);
    expect(api.navigate).toHaveBeenCalledWith("apps");
  });

  it("routes all five primary destinations inside the shell and launches nothing while Apps renders", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());

    const dock = screen.getByRole("navigation", { name: "WallTouch apps" });
    const open = async (name: string, heading: string): Promise<void> => {
      fireEvent.click(within(dock).getByRole("button", { name }));
      act(() => vi.advanceTimersByTime(180));
      await act(async () => Promise.resolve());
      if (name === "Home") expect(screen.getByRole("region", { name: "Portrait Home" })).toBeVisible();
      else expect(screen.getByRole("heading", { name: heading })).toBeVisible();
    };

    await open("Home", "Home");
    await open("Media", "Media");
    await open("Home controls", "Home controls");
    await open("Board", "Board");
    await open("Apps", "Apps");

    expect(api.launchChatGptDesktop).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Microsoft Edge" })).toBeEnabled();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("runs one provider transition for provider return despite the main navigation echo", async () => {
    vi.useFakeTimers();
    const { api, emitNavigate, emitPrepare } = installNavigationApi();
    vi.mocked(api.acknowledgeProviderTransition).mockImplementation(async () => emitNavigate("recipes"));
    const transition = vi.spyOn(TransitionCoordinator.prototype, "transition");
    render(<App />);
    act(() => emitPrepare({ generation: 8, kind: "provider-return", moduleId: "recipes", private: true }));
    act(() => vi.advanceTimersByTime(180));
    await act(async () => Promise.resolve());

    expect(transition).toHaveBeenCalledTimes(1);
    expect(transition.mock.calls[0][0].kind).toBe("provider");
  });

  it("keeps the current screen uncovered until the local route commits", async () => {
    vi.useFakeTimers();
    installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(document.querySelector(".launch-recipes button")!);
    expect(document.querySelector('[data-transition-opaque="route"]')).not.toBeInTheDocument();
    expect(document.querySelector(".launch-recipes button")).toBeVisible();
    expect(document.querySelector(".recipes-page")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(179));
    expect(document.querySelector(".launch-recipes button")).toBeVisible();
    expect(document.querySelector(".recipes-page")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(document.querySelector('[data-transition-opaque="route"]')).not.toBeInTheDocument();
    expect(document.querySelector(".recipes-page")).toBeInTheDocument();
  });

  it("keeps recipes uncovered while opening the recipe sheet", async () => {
    vi.useFakeTimers();
    installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(document.querySelector(".launch-recipes button")!);
    act(() => vi.advanceTimersByTime(180));
    fireEvent.click(screen.getByRole("button", { name: "New recipe" }));
    expect(document.querySelector('[data-transition-opaque="sheet"]')).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New recipe" })).toBeVisible();
    expect(document.querySelector(".recipes-page .sheet-backdrop .recipe-form")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(219));
    expect(document.querySelector(".recipes-page .sheet-backdrop .recipe-form")).not.toBeInTheDocument();
    act(() => vi.advanceTimersByTime(1));
    expect(document.querySelector('[data-transition-opaque="sheet"]')).not.toBeInTheDocument();
    expect(document.querySelector(".recipes-page .sheet-backdrop .recipe-form")).toBeInTheDocument();
  });

  it("saves the recipe duration, servings, and optional safe source entered by the owner", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Recipes");
    fireEvent.click(screen.getByRole("button", { name: "New recipe" }));
    act(() => vi.advanceTimersByTime(220));

    fireEvent.change(screen.getByRole("textbox", { name: "Recipe name" }), { target: { value: "Tomato soup" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Minutes" }), { target: { value: "45" } });
    fireEvent.change(screen.getByRole("spinbutton", { name: "Servings" }), { target: { value: "6" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Source URL" }), { target: { value: "https://example.com/tomato-soup" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Ingredients, one per line" }), { target: { value: "Tomatoes\nStock" } });
    fireEvent.change(screen.getByRole("textbox", { name: "Steps, one per line" }), { target: { value: "Simmer\nBlend" } });
    fireEvent.click(screen.getByRole("button", { name: "Save recipe" }));
    await act(async () => Promise.resolve());

    expect(api.saveRecipe).toHaveBeenCalledWith({
      title: "Tomato soup",
      description: "",
      minutes: 45,
      servings: 6,
      ingredients: ["Tomatoes", "Stock"],
      steps: ["Simmer", "Blend"],
      sourceUrl: "https://example.com/tomato-soup"
    });
  });

  it("opens only the selected recipe's stored source through its semantic ID", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const recipe = {
      id: "123e4567-e89b-12d3-a456-426614174000",
      title: "Tomato soup",
      description: "A simple soup.",
      minutes: 30,
      servings: 4,
      ingredients: ["Tomatoes"],
      steps: ["Simmer"],
      sourceUrl: "https://example.com/tomato-soup",
      updatedAt: "2026-09-01T12:00:00.000Z"
    };
    const { api } = installNavigationApi();
    vi.mocked(api.listRecipes).mockResolvedValue([recipe]);
    render(<App />);
    await act(async () => Promise.resolve());

    openShelfDestinationWithFakeTimers("Recipes");
    fireEvent.click(screen.getByRole("button", { name: "Open original source" }));
    await act(async () => Promise.resolve());

    expect(api.openRecipeSource).toHaveBeenCalledWith(recipe.id);
  });

  it("filters recipe ingredients and total time and sorts the resulting library", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.listRecipes).mockResolvedValue([
      { id: "roast", title: "Roast", minutes: 60, ingredients: ["Chicken", "Lemon"] },
      { id: "soup", title: "Soup", minutes: 20, ingredients: ["Tomato", "Water", "Salt"] },
      { id: "rice", title: "Rice", minutes: 30, ingredients: ["Rice"] }
    ].map(recipe => ({ ...recipe, description: "Dinner", servings: 2, steps: ["Cook"], sourceUrl: "", updatedAt: "2026-09-01T00:00:00.000Z" })));
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Recipes");
    fireEvent.change(screen.getByRole("combobox", { name: "Sort recipes" }), { target: { value: "ingredients" } });
    expect([...document.querySelectorAll(".recipe-list strong")].map(node => node.textContent)).toEqual(["Rice", "Roast", "Soup"]);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search recipes or ingredients" }), { target: { value: "lemon" } });
    expect([...document.querySelectorAll(".recipe-list strong")].map(node => node.textContent)).toEqual(["Roast"]);
    fireEvent.click(screen.getByRole("checkbox", { name: "Under 30 minutes" }));
    expect(screen.getByRole("heading", { name: "No matching recipes" })).toBeVisible();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search recipes or ingredients" }), { target: { value: "" } });
    expect([...document.querySelectorAll(".recipe-list strong")].map(node => node.textContent)).toEqual(["Soup"]);
  });

  it("filters by every checked pantry ingredient, keeps the full checklist, and restores selections", async () => {
    buildProfileState.value = "qualification";
    localStorage.removeItem("walltouch-recipe-ingredients-v1");
    const { api } = installNavigationApi();
    vi.mocked(api.listRecipes).mockResolvedValue([
      { id: "rice", title: "Chicken rice", minutes: 25, ingredients: ["1 lb chicken", "2 cups rice", "1 onion, diced"] },
      { id: "roast", title: "Lemon roast", minutes: 60, ingredients: ["Chicken", "Lemon"] },
      { id: "soup", title: "Onion soup", minutes: 20, ingredients: ["2 onions, chopped", "Stock"] }
    ].map(recipe => ({ ...recipe, description: "Dinner", servings: 2, steps: ["Cook"], sourceUrl: "", updatedAt: "2026-09-01T00:00:00.000Z" })));
    let view = render(<App />);
    try {
      await act(async () => Promise.resolve());
      await pressShelfDestination("Recipes");
      const ingredientToggle = await screen.findByRole("button", { name: /Ingredients I have/ });
      expect(ingredientToggle).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(ingredientToggle);
      fireEvent.click(await screen.findByRole("checkbox", { name: "Chicken" }));
      expect([...document.querySelectorAll(".recipe-list strong")].map(node => node.textContent)).toEqual(["Chicken rice", "Lemon roast"]);
      fireEvent.click(screen.getByRole("checkbox", { name: "Rice" }));
      expect([...document.querySelectorAll(".recipe-list strong")].map(node => node.textContent)).toEqual(["Chicken rice"]);
      expect(screen.getByRole("checkbox", { name: "Stock" })).toBeVisible();
      expect(screen.getByRole("checkbox", { name: "Onion" })).toBeVisible();
      view.unmount();
      view = render(<App />);
      await act(async () => Promise.resolve());
      await pressShelfDestination("Recipes");
      expect(await screen.findByRole("checkbox", { name: "Chicken" })).toBeChecked();
      expect(screen.getByRole("checkbox", { name: "Rice" })).toBeChecked();
      expect([...document.querySelectorAll(".recipe-list strong")].map(node => node.textContent)).toEqual(["Chicken rice"]);
      fireEvent.click(screen.getByRole("checkbox", { name: "Stock" }));
      expect(screen.getByRole("heading", { name: "No matching recipes" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Match any" }));
      expect([...document.querySelectorAll(".recipe-list strong")].map(node => node.textContent)).toEqual(["Chicken rice", "Lemon roast", "Onion soup"]);
      view.unmount();
      view = render(<App />);
      await act(async () => Promise.resolve());
      await pressShelfDestination("Recipes");
      expect(await screen.findByRole("button", { name: "Match any" })).toHaveAttribute("aria-pressed", "true");
      expect(document.querySelectorAll(".recipe-list strong")).toHaveLength(3);
      fireEvent.click(screen.getByRole("button", { name: "Match all" }));
      expect(screen.getByRole("heading", { name: "No matching recipes" })).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
      expect(document.querySelectorAll(".recipe-list strong")).toHaveLength(3);
      expect(screen.getByRole("checkbox", { name: "Chicken" })).not.toBeChecked();
    } finally {
      view.unmount();
      localStorage.removeItem("walltouch-recipe-ingredients-v1");
      localStorage.removeItem("walltouch-recipe-ingredient-match-v1");
    }
  });

  it("exports recipes through a payload-free main-owned save flow", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.exportRecipes).mockResolvedValue({ status: "saved", filename: "WallTouch-recipes-2026-09-01.json", recipeCount: 2 });
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Recipes");

    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    await act(async () => Promise.resolve());

    expect(api.exportRecipes).toHaveBeenCalledWith();
    expect(screen.getByText(/Exported 2 recipes/)).toBeVisible();
  });

  it("requires tactile confirmation before restore and reloads the replaced library", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    const restored = [{ id: "123e4567-e89b-12d3-a456-426614174000", title: "Restored soup", description: "Backup", minutes: 20, servings: 2, ingredients: ["Stock"], steps: ["Heat"], sourceUrl: "", updatedAt: "2026-09-01T12:00:00.000Z" }];
    vi.mocked(api.listRecipes).mockResolvedValueOnce([]).mockResolvedValueOnce(restored);
    vi.mocked(api.restoreRecipes).mockResolvedValue({ status: "restored", filename: "family-recipes.json", recipeCount: 1 });
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Recipes");

    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    const dialog = screen.getByRole("dialog", { name: "Replace the recipe library?" });
    expect(api.restoreRecipes).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Choose backup and replace" }));
    await act(async () => Promise.resolve());

    expect(api.restoreRecipes).toHaveBeenCalledWith();
    expect(api.listRecipes).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: /Restored soup/ })).toBeVisible();
  });

  it("keeps restore confirmation open and reports an inline error when restore fails", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.restoreRecipes).mockRejectedValue(new Error("invalid backup"));
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Recipes");

    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Replace the recipe library?" })).getByRole("button", { name: "Choose backup and replace" }));
    await act(async () => Promise.resolve());

    expect(screen.getByRole("dialog", { name: "Replace the recipe library?" })).toBeVisible();
    expect(screen.getByRole("alert")).toHaveTextContent("The recipe backup could not be restored.");
  });

  it("isolates the recipe page, traps focus, closes on Escape, and restores the Restore trigger", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Recipes");

    const restoreTrigger = screen.getByRole("button", { name: "Restore" });
    restoreTrigger.focus();
    fireEvent.click(restoreTrigger);
    const dialog = screen.getByRole("dialog", { name: "Replace the recipe library?" });
    const cancel = within(dialog).getByRole("button", { name: "Cancel" });
    const confirm = within(dialog).getByRole("button", { name: "Choose backup and replace" });
    expect(document.querySelector("[data-recipe-dialog-background]")).toHaveAttribute("inert");
    expect(document.querySelector("[data-recipe-dialog-background]")).toHaveAttribute("aria-hidden", "true");
    expect(cancel).toHaveFocus();

    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(confirm).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(cancel).toHaveFocus();
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("dialog", { name: "Replace the recipe library?" })).not.toBeInTheDocument();
    expect(restoreTrigger).toHaveFocus();
    expect(document.querySelector("[data-recipe-dialog-background]")).not.toHaveAttribute("inert");
  });

  it("restores focus to the exact Remove trigger after delete confirmation closes", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.listRecipes).mockResolvedValue([{ id: "recipe-1", title: "Soup", description: "", minutes: 5, servings: 1, ingredients: ["Water"], steps: ["Heat"], sourceUrl: "", updatedAt: "2026-08-31T12:00:00.000Z" }]);
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Recipes");

    const removeTrigger = screen.getByRole("button", { name: "Remove" });
    removeTrigger.focus();
    fireEvent.click(removeTrigger);
    expect(screen.getByRole("dialog", { name: "Remove Soup?" })).toBeVisible();
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("dialog", { name: "Remove Soup?" })).not.toBeInTheDocument();
    expect(removeTrigger).toHaveFocus();
  });

  it("reports an installed recipe-library load failure instead of substituting demo recipes", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.listRecipes).mockRejectedValue(new Error("recipe store unavailable"));
    render(<App />);
    await act(async () => Promise.resolve());

    openShelfDestinationWithFakeTimers("Recipes");

    expect(screen.getByRole("heading", { name: "Recipe library unavailable" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Weeknight lemon chicken/ })).not.toBeInTheDocument();
  });

  it("opens directly as a trusted single-user appliance without owner or Sound interruptions", () => {
    render(<App />);
    expect(screen.queryByText(/private apps locked|owner mode|unlock with windows|privacy shield/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /sound feedback/i })).not.toBeInTheDocument();
    const dock = screen.getByRole("navigation", { name: "WallTouch apps" });
    expect(within(dock).getAllByRole("button").map((button) => button.textContent)).toEqual(["Home", "Media", "Controls", "Board", "Apps"]);
    expect(dock).not.toHaveTextContent(/shield|lock|settings/i);
  });

  it("keeps the current v0.1 shell in the default legacy profile", () => {
    buildProfileState.value = "legacy";
    render(<App />);
    expect(screen.getByRole("heading", { name: "Calendar + to-do" })).toBeVisible();
    expect(document.querySelector('[data-interface-version="2"]')).not.toBeInTheDocument();
    expect(document.querySelector("main.shell")).toHaveAttribute("data-build-input-hash", "unbuilt");
  });

  it("uses the V2 color-scheme bridge for the rendered palette", () => {
    render(<App />);
    expect(document.querySelector("main.shell")).toHaveAttribute("data-theme", expect.stringMatching(/^(day|night)$/));
  });

  it("marks the qualification profile as the V2 interface with diagnostics", () => {
    buildProfileState.value = "qualification";
    render(<App />);
    const shell = document.querySelector('[data-interface-version="2"]');
    expect(shell).toHaveAttribute("data-build-profile", "qualification");
    expect(shell).toHaveAttribute("data-qualification-diagnostics", "enabled");
    expect(screen.getByRole("region", { name: "Portrait Home" })).toBeVisible();
  });

  it("renders V2 without qualification diagnostics in the release profile", () => {
    buildProfileState.value = "release";
    render(<App />);
    const shell = document.querySelector('[data-interface-version="2"]');
    expect(shell).toHaveAttribute("data-build-profile", "release");
    expect(shell).not.toHaveAttribute("data-qualification-diagnostics");
  });

  it("updates the V2 wall clock on the next minute boundary and rolls the date at midnight", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-30T23:59:30.000Z"));
    buildProfileState.value = "qualification";
    render(<App />);

    const header = screen.getByRole("banner", { name: "WallTouch status" });
    expect(within(header).getAllByRole("time")[0]).toHaveAttribute("dateTime", "2026-08-30T23:59:30.000Z");
    expect(vi.getTimerCount()).toBe(1);
    act(() => vi.advanceTimersByTime(30_000));
    expect(within(header).getAllByRole("time")[0]).toHaveAttribute("dateTime", "2026-08-31T00:00:00.000Z");
    expect(within(header).getByTestId("portrait-date")).toHaveAttribute("dateTime", "2026-08-31T00:00:00.000Z");
    expect(vi.getTimerCount()).toBe(1);
  });

  it("owns one cleanup-safe wall-clock timer for the V2 shell", () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const view = render(<App />);

    expect(vi.getTimerCount()).toBe(1);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("keeps photo identifiers and reversible local tokens out of Today", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    const photo = { id: "PHOTO_ID_SENTINEL", name: "C:\\Family\\HOME_ADDRESS.jpg", url: "data:image/jpeg;base64,QzpcRmFtaWx5XEhPTUVfQUREUkVTUy5qcGc" };
    vi.mocked(api.listPhotos).mockResolvedValue([photo]);
    render(<App />);
    await act(async () => Promise.resolve());

    const home = screen.getByRole("region", { name: "Portrait Home" });
    expect(within(home).queryByRole("img")).not.toBeInTheDocument();
    for (const sentinel of [photo.id, photo.name, photo.url, "QzpcRmFtaWx5XEhPTUVfQUREUkVTUy5qcGc"]) expect(home.innerHTML).not.toContain(sentinel);
  });

  it("keeps photo identifiers and reversible local tokens out of legacy Home", async () => {
    const { api } = installNavigationApi();
    const photo = { id: "PHOTO_ID_SENTINEL", name: "C:\\Family\\HOME_ADDRESS.jpg", url: "data:image/jpeg;base64,QzpcRmFtaWx5XEhPTUVfQUREUkVTUy5qcGc" };
    vi.mocked(api.listPhotos).mockResolvedValue([photo]);
    render(<App />);
    await act(async () => Promise.resolve());

    const home = screen.getByLabelText("At a glance");
    expect(within(home).queryByRole("img")).not.toBeInTheDocument();
    for (const sentinel of [photo.id, photo.name, photo.url, "QzpcRmFtaWx5XEhPTUVfQUREUkVTUy5qcGc"]) expect(home.innerHTML).not.toContain(sentinel);
  });

  it.each(["local", "google", "onedrive"] as const)("opens the local photo library despite the legacy %s preference", async (photoProvider) => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.getSnapshot).mockResolvedValue(wallSnapshot({ settings: { ...defaultSettings, photoProvider } }));
    const photo = { id: "PHOTO_ID_SENTINEL", name: "C:\\Family\\HOME_ADDRESS.jpg", url: "data:image/jpeg;base64,QzpcRmFtaWx5XEhPTUVfQUREUkVTUy5qcGc" };
    vi.mocked(api.listPhotos).mockResolvedValue([photo]);
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Photos");

    expect(screen.getByRole("img", { name: "Curated library item" })).toHaveAttribute("src", photo.url);
    expect(api.launchApplication).not.toHaveBeenCalled();
  });

  it("opens the pictured Home photo in a distraction-free frame and returns Home", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "release";
    const { api } = installNavigationApi();
    const snapshot = wallSnapshot();
    const photos = [
      { id: "first", name: "First.jpg", url: `walltouch-media://photo/${"1".repeat(40)}` },
      { id: "pictured", name: "Garden.jpg", url: `walltouch-media://photo/${"2".repeat(40)}` }
    ];
    snapshot.today.photo = { id: "pictured", title: "Garden", assetUrl: photos[1].url, capturedAt: null };
    vi.mocked(api.getSnapshot).mockResolvedValue(snapshot);
    vi.mocked(api.listPhotos).mockResolvedValue(photos);
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Open photo Garden" }));
    await act(async () => vi.advanceTimersByTimeAsync(180));
    expect(screen.getByRole("img", { name: "Curated library item" })).toHaveAttribute("src", photos[1].url);
    expect(screen.queryByRole("navigation", { name: "WallTouch apps" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pause slideshow" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Back to Home" }));
    await act(async () => vi.advanceTimersByTimeAsync(180));
    expect(screen.getByRole("region", { name: "Portrait Home" })).toBeInTheDocument();
    expect(api.launchApplication).not.toHaveBeenCalled();
  });

  it("cycles the safe local Home photo and opens the currently pictured item", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "release";
    const { api } = installNavigationApi();
    const snapshot = wallSnapshot({ settings: { ...defaultSettings, ambientPhotoSeconds: 15 } });
    const photos = [
      { id: "first-private-id", name: "C:\\Family\\First.jpg", url: `walltouch-media://photo/${"1".repeat(40)}` },
      { id: "second-private-id", name: "C:\\Family\\Second.jpg", url: `walltouch-media://photo/${"2".repeat(40)}` }
    ];
    snapshot.today.photo = { id: photos[0]!.id, title: "Family photo", assetUrl: photos[0]!.url, capturedAt: null };
    vi.mocked(api.getSnapshot).mockResolvedValue(snapshot);
    vi.mocked(api.listPhotos).mockResolvedValue(photos);
    render(<App />);
    await act(async () => Promise.resolve());

    expect(screen.getByRole("img", { name: "Family photo" })).toHaveAttribute("src", photos[0]!.url);
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(screen.getByRole("img", { name: "Photo" })).toHaveAttribute("src", photos[1]!.url);
    expect(document.body.innerHTML).not.toContain(photos[1]!.id);
    expect(document.body.innerHTML).not.toContain(photos[1]!.name);

    fireEvent.click(screen.getByRole("button", { name: "Open photo Photo" }));
    await act(async () => vi.advanceTimersByTimeAsync(180));
    expect(screen.getByRole("img", { name: "Curated library item" })).toHaveAttribute("src", photos[1]!.url);
  });

  it("offers photo folder selection in Settings with an old cloud preference", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "release";
    const { api } = installNavigationApi();
    vi.mocked(api.getSnapshot).mockResolvedValue(wallSnapshot({ settings: { ...defaultSettings, photoProvider: "google" } }));
    render(<App />);
    await openV2Settings();
    fireEvent.click(screen.getByRole("button", { name: "Choose photo folder" }));
    await act(async () => Promise.resolve());
    expect(api.choosePhotoFolder).toHaveBeenCalledTimes(1);
    expect(api.updateSettings).not.toHaveBeenCalled();
    expect(api.launchApplication).not.toHaveBeenCalled();
  });

  it("supports previous and next in the dedicated photo frame", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    const photos = [
      { id: "photo-a", name: "A.jpg", url: "walltouch-photo://library/photo-a" },
      { id: "photo-b", name: "B.jpg", url: "walltouch-photo://library/photo-b" }
    ];
    vi.mocked(api.listPhotos).mockResolvedValue(photos);
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Photos");

    expect(screen.getByRole("button", { name: "Hide slideshow controls" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Curated library item" })).toHaveAttribute("src", photos[0]!.url);
    fireEvent.click(screen.getByRole("button", { name: "Next photo" }), { detail: 0 });
    expect(screen.getByRole("img", { name: "Curated library item" })).toHaveAttribute("src", photos[1]!.url);
    fireEvent.click(screen.getByRole("button", { name: "Previous photo" }), { detail: 0 });
    expect(screen.getByRole("img", { name: "Curated library item" })).toHaveAttribute("src", photos[0]!.url);
  });

  it("distinguishes an empty selected photo folder and refreshes newly added photos", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.getSnapshot).mockResolvedValue(wallSnapshot({ settings: { ...defaultSettings, photoFolder: "C:\\Photos" } }));
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Photos");
    expect(screen.getByRole("heading", { name: "No photos in this folder yet" })).toBeInTheDocument();
    vi.mocked(api.listPhotos).mockResolvedValue([{ id: "new", name: "New.jpg", url: "walltouch-media://photo/new" }]);
    fireEvent.click(screen.getByRole("button", { name: "Refresh photos" }));
    await act(async () => Promise.resolve());
    expect(screen.getByRole("img", { name: "Curated library item" })).toHaveAttribute("src", "walltouch-media://photo/new");
    expect(api.launchApplication).not.toHaveBeenCalled();
  });

  it("shows a recoverable photo load error instead of claiming the folder is empty", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.getSnapshot).mockResolvedValue(wallSnapshot({ settings: { ...defaultSettings, photoFolder: "C:\\Photos" } }));
    vi.mocked(api.listPhotos).mockRejectedValue(new Error("Folder unavailable"));
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Photos");
    expect(screen.getByRole("heading", { name: "Photo folder unavailable" })).toBeInTheDocument();
    expect(screen.queryByText("This folder has no supported images.")).not.toBeInTheDocument();
    vi.mocked(api.listPhotos).mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: "Refresh photos" }));
    await act(async () => Promise.resolve());
    expect(screen.getByRole("heading", { name: "No photos in this folder yet" })).toBeInTheDocument();
  });

  it("catches photo picker errors and allows another attempt without changing the saved folder", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Photos");
    vi.mocked(api.choosePhotoFolder).mockRejectedValueOnce(new Error("Dialog unavailable"));
    fireEvent.click(screen.getByRole("button", { name: "Choose folder" }));
    await act(async () => Promise.resolve());
    expect(screen.getByText("The photo folder could not be selected. Try again.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Choose folder" }));
    await act(async () => Promise.resolve());
    expect(api.choosePhotoFolder).toHaveBeenCalledTimes(2);
    expect(api.updateSettings).not.toHaveBeenCalled();
  });

  it("retains visible photos when folder selection is canceled", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.listPhotos).mockResolvedValue([{ id: "kept", name: "Kept.jpg", url: "walltouch-media://photo/kept" }]);
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Photos");
    fireEvent.click(screen.getByRole("button", { name: "Choose folder" }));
    await act(async () => Promise.resolve());
    expect(screen.getByRole("img", { name: "Curated library item" })).toHaveAttribute("src", "walltouch-media://photo/kept");
    expect(api.updateSettings).not.toHaveBeenCalled();
  });

  it("recovers the saved photo folder when desktop projection fails after persistence", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.listPhotos).mockResolvedValue([{ id: "old", name: "Old.jpg", url: "walltouch-media://photo/old" }]);
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Photos");
    vi.mocked(api.choosePhotoFolder).mockRejectedValue(new Error("Projection failed after save"));
    vi.mocked(api.getSnapshot).mockResolvedValue(wallSnapshot({ settings: { ...defaultSettings, photoFolder: "C:\\Saved Photos" } }));
    vi.mocked(api.listPhotos).mockResolvedValue([]);
    fireEvent.click(screen.getByRole("button", { name: "Choose folder" }));
    await act(async () => Promise.resolve());
    expect(screen.getByRole("heading", { name: "No photos in this folder yet" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Curated library item" })).not.toBeInTheDocument();
    expect(screen.queryByText("The photo folder could not be selected. Try again.")).not.toBeInTheDocument();
  });

  it("does not let a late initial photo load overwrite the newly selected folder", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    let finishInitial!: (items: Awaited<ReturnType<ShellApi["listPhotos"]>>) => void;
    vi.mocked(api.listPhotos).mockImplementationOnce(() => new Promise((resolve) => { finishInitial = resolve; }));
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Photos");
    expect(screen.getByText("Loading photos…")).toBeInTheDocument();
    vi.mocked(api.choosePhotoFolder).mockResolvedValue("C:\\New Photos");
    vi.mocked(api.listPhotos).mockResolvedValue([{ id: "new", name: "New.jpg", url: "walltouch-media://photo/new" }]);
    fireEvent.click(screen.getByRole("button", { name: "Choose folder" }));
    await act(async () => Promise.resolve());
    await act(async () => finishInitial([{ id: "old", name: "Old.jpg", url: "walltouch-media://photo/old" }]));
    expect(screen.getByRole("img", { name: "Curated library item" })).toHaveAttribute("src", "walltouch-media://photo/new");
    expect(screen.queryByText("Loading photos…")).not.toBeInTheDocument();
  });

  it("reports an unreadable newly selected photo folder without retaining the old library", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.listPhotos).mockResolvedValue([{ id: "old", name: "Old.jpg", url: "walltouch-media://photo/old" }]);
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Photos");
    vi.mocked(api.choosePhotoFolder).mockResolvedValue("C:\\New Photos");
    vi.mocked(api.listPhotos).mockRejectedValue(new Error("Read failed"));
    fireEvent.click(screen.getByRole("button", { name: "Choose folder" }));
    await act(async () => Promise.resolve());
    expect(screen.getByRole("heading", { name: "Photo folder unavailable" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Curated library item" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refresh photos" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Choose folder" })).toBeEnabled();
  });

  it("uses Pressable command controls for V2 module content", async () => {
    buildProfileState.value = "qualification";
    vi.useFakeTimers();
    const { api } = installNavigationApi();
    vi.mocked(api.listRecipes).mockResolvedValue([{
      id: "lemon-chicken", title: "Lemon chicken", description: "Dinner", minutes: 35, servings: 4,
      ingredients: ["4 chicken cutlets"], steps: ["Cook the chicken"], sourceUrl: "", updatedAt: "2026-08-31T12:00:00.000Z"
    }]);
    render(<App />);
    await act(async () => Promise.resolve());
    openShelfDestinationWithFakeTimers("Recipes");
    await act(async () => Promise.resolve());

    expect(screen.getByRole("button", { name: "Cooking mode" })).toHaveClass("wt-pressable");
    expect(screen.getByRole("button", { name: "New recipe" })).toHaveClass("wt-pressable");
    openShelfDestinationWithFakeTimers("News");
    await act(async () => Promise.resolve());
    expect(screen.getByRole("button", { name: "Refresh" })).toHaveClass("wt-pressable");
    openShelfDestinationWithFakeTimers("Photos");
    await act(async () => Promise.resolve());
    expect(screen.getByRole("button", { name: /choose folder/i })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Back to Home" }), { detail: 0 });
    act(() => vi.advanceTimersByTime(180));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Settings" }), { detail: 0 });
    act(() => vi.advanceTimersByTime(180));
    await act(async () => Promise.resolve());
    expect(document.querySelector(".wt-segmented")).toBeInTheDocument();
  });

  it("uses semantic V2 controls for sound feedback and Start at login", () => {
    buildProfileState.value = "qualification";
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }), { detail: 0 });
    act(() => vi.advanceTimersByTime(180));

    const soundFeedback = screen.getByRole("radiogroup", { name: "Sound feedback" });
    expect(soundFeedback).toHaveClass("wt-segmented");
    expect(within(soundFeedback).getByRole("radio", { name: "Off" })).toHaveClass("wt-segmented-option");
    const startup = screen.getByRole("checkbox", { name: "Start at login" });
    expect(startup).toHaveClass("wt-toggle");
    expect(startup.parentElement).toHaveTextContent("Off");
  });

  it("keeps one app-wide touch effects layer across routes and Still backgrounds", async () => {
    buildProfileState.value = "qualification";
    vi.useFakeTimers();
    const { api, emitNavigate } = installNavigationApi();
    const initial = await api.getSnapshot();
    vi.mocked(api.getSnapshot).mockResolvedValue({ ...initial, settings: { ...initial.settings, touchEffects: "lightning", motionLevel: "still" } });
    render(<App />);
    await act(async () => Promise.resolve());
    const layer = document.querySelector('[data-touch-effects-layer="app"]');
    expect(layer).not.toBeNull();
    expect(layer).toHaveAttribute("data-touch-effects-mode", "lightning");
    for (const route of ["media", "settings", "photos", "today"] as const) {
      await act(async () => { emitNavigate(route); vi.advanceTimersByTime(200); });
      expect(document.querySelector('[data-touch-effects-layer="app"]')).toBe(layer);
      expect(layer).toHaveAttribute("data-touch-effects-paused", "false");
    }
  });

  it("persists touch effects separately from sound and cinematic settings", async () => {
    buildProfileState.value = "qualification";
    vi.useFakeTimers();
    const { api } = installNavigationApi();
    render(<App />);
    await openV2Settings();
    expect(screen.getByTestId("settings-scroll-stack")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("navigation", { name: "Settings sections" })).getByRole("button", { name: "Touch effects" }), { detail: 0 });
    expect(screen.getByRole("heading", { name: "Touch effects" }).closest("section")).toHaveFocus();
    const effects = screen.getByRole("radiogroup", { name: "Touch effects" });
    expect(within(effects).getByRole("radio", { name: "Off" })).toBeChecked();
    await act(async () => fireEvent.click(within(effects).getByRole("radio", { name: "Lightning" }), { detail: 0 }));
    expect(api.updateSettings).toHaveBeenCalledWith({ touchEffects: "lightning" });
    expect(api.updateSettings).toHaveBeenCalledTimes(1);
    expect(within(screen.getByRole("radiogroup", { name: "Sound feedback" })).getByRole("radio", { name: "Off" })).toBeChecked();
  });

  it("disables the V2 sound feedback selection until its settings commit settles", async () => {
    buildProfileState.value = "qualification";
    vi.useFakeTimers();
    const { api } = installNavigationApi();
    vi.mocked(api.updateSettings).mockImplementation(() => new Promise(() => undefined));
    render(<App />);
    await act(async () => Promise.resolve());
    act(() => fireEvent.click(screen.getByRole("button", { name: "Settings" }), { detail: 0 }));
    act(() => vi.advanceTimersByTime(180));

    const soundFeedback = screen.getByRole("radiogroup", { name: "Sound feedback" });
    act(() => fireEvent.click(within(soundFeedback).getByRole("radio", { name: "Subtle" }), { detail: 0 }));
    expect(within(soundFeedback).getByRole("radio", { name: "Off" })).toBeDisabled();
    expect(within(soundFeedback).getByRole("radio", { name: "Subtle" })).toBeDisabled();
    act(() => fireEvent.click(within(soundFeedback).getByRole("radio", { name: "Off" }), { detail: 0 }));
    expect(api.updateSettings).toHaveBeenCalledTimes(1);
    expect(api.updateSettings).toHaveBeenCalledWith({ soundFeedback: "subtle" });
  });

  it("keeps V2 cooking ingredients as local tactile checkbox state", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.listRecipes).mockResolvedValue([{
      id: "lemon-chicken", title: "Lemon chicken", description: "Dinner", minutes: 35, servings: 4,
      ingredients: ["4 chicken cutlets"], steps: ["Cook the chicken"], sourceUrl: "", updatedAt: "2026-08-31T12:00:00.000Z"
    }]);
    render(<App />);
    await pressShelfDestination("Recipes");
    fireEvent.click(await screen.findByRole("button", { name: "Cooking mode" }), { detail: 0 });
    await screen.findByRole("checkbox", { name: "4 chicken cutlets" });

    const ingredient = screen.getByRole("checkbox", { name: "4 chicken cutlets" });
    expect(ingredient).toHaveClass("cooking-ingredient-checkbox");
    expect(ingredient).toHaveStyle({ minHeight: "72px", minWidth: "72px", touchAction: "manipulation" });
    expect(ingredient).not.toBeChecked();
    fireEvent.click(ingredient);
    expect(ingredient).toBeChecked();
    fireEvent.click(ingredient);
    expect(ingredient).not.toBeChecked();
  });

  it("keeps legacy module command controls native", async () => {
    vi.useFakeTimers();
    installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(document.querySelector(".launch-recipes button")!);
    act(() => vi.advanceTimersByTime(180));

    expect(screen.getByRole("button", { name: "New recipe" })).not.toHaveClass("wt-pressable");
  });

  it("keeps legacy sound radios and Start at login as native controls", () => {
    vi.useFakeTimers();
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    act(() => vi.advanceTimersByTime(180));

    const soundFeedback = screen.getByRole("radiogroup", { name: "Sound feedback" });
    expect(soundFeedback).not.toHaveClass("wt-segmented");
    expect(within(soundFeedback).getByRole("radio", { name: "Off" })).not.toHaveClass("wt-segmented-option");
    expect(screen.getByRole("checkbox", { name: "Start at login" })).not.toHaveClass("wt-toggle");
  });

  it("keeps the dashboard visible while initial display metrics are pending", async () => {
    buildProfileState.value = "release";
    let resolveInitial!: (snapshot: DisplayMetricsSnapshot) => void;
    const pendingInitial = new Promise<DisplayMetricsSnapshot>((resolve) => { resolveInitial = resolve; });
    const { api } = installNavigationApi();
    vi.mocked(api.getDisplayMetrics).mockReturnValueOnce(pendingInitial);
    render(<App />);
    await act(async () => Promise.resolve());
    expect(screen.queryByRole("heading", { name: "Portrait setup required" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Portrait Home" })).toBeVisible();
    await act(async () => resolveInitial({ displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 2560 }, layoutVersion: 1 }));
    expect(screen.getByRole("region", { name: "Portrait Home" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Portrait setup required" })).not.toBeInTheDocument();
  });

  it("keeps a newer display event authoritative when the initial metrics read resolves late", async () => {
    buildProfileState.value = "qualification";
    let resolveInitial: ((snapshot: DisplayMetricsSnapshot) => void) | undefined;
    const pendingInitial = new Promise<DisplayMetricsSnapshot>((resolve) => { resolveInitial = resolve; });
    const { api, emitDisplay } = installNavigationApi();
    vi.mocked(api.getDisplayMetrics).mockReturnValueOnce(pendingInitial);
    render(<App />);
    await act(async () => Promise.resolve());

    act(() => emitDisplay(2560, 1440));
    expect(screen.getByRole("heading", { name: "Portrait setup required" })).toBeVisible();
    await act(async () => resolveInitial?.({ displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 2560 }, layoutVersion: 1 }));
    expect(screen.getByRole("heading", { name: "Portrait setup required" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Portrait Home" })).not.toBeInTheDocument();
  });

  it("renders only setup after a metrics failure even when V2 overlays were previously eligible", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.getDisplayMetrics).mockRejectedValueOnce(new Error("display unavailable"));
    render(<App />);
    await act(async () => Promise.resolve());

    expect(screen.getByRole("heading", { name: "Portrait setup required" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Home" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /shield|lock/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.querySelector("[data-transition-opaque]")).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("removes the V2 Home tree synchronously when authoritative metrics leave portrait", async () => {
    buildProfileState.value = "qualification";
    const { api, emitDisplay } = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    expect(api.onDisplayMetrics).toHaveBeenCalled();
    expect(screen.getByRole("region", { name: "Portrait Home" })).toBeVisible();

    act(() => emitDisplay(2560, 1440));
    expect(screen.getByRole("heading", { name: "Portrait setup required" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Portrait Home" })).not.toBeInTheDocument();
  });

  it.each(["day", "night"] as const)("applies the V1 %s palette only through the V2 shell", (colorScheme) => {
    render(<PortraitShell now={new Date("2026-08-30T12:00:00.000Z")} qualificationDiagnosticsEnabled={false} snapshot={wallSnapshot({ settings: { ...defaultSettings, colorScheme } })} active="today" news={{ items: [], updatedAt: null, stale: false }} recipes={[]} orientation="portrait" onNavigate={async () => undefined} />);
    const shell = document.querySelector('[data-interface-version="2"]') as HTMLElement;
    expect(shell.style.getPropertyValue("--wt-canvas")).toBe(themeCanvas("open-house", colorScheme));
    expect(shell).toHaveAttribute("data-theme", colorScheme);
  });

  it.each(["legacy", "qualification", "release"])("keeps explicit crash recovery ahead of the %s profile gate", (profile) => {
    buildProfileState.value = profile;
    window.history.replaceState({}, "", "/?safe=1");
    render(<App />);

    expect(screen.getByRole("heading", { name: "WallTouch entered recovery mode" })).toBeVisible();
    expect(screen.getByText("The main interface stopped repeatedly. Restart, repair the installation, or keep the local recovery view open.")).toBeVisible();
    expect(screen.queryByText(/private|hidden|shield/i)).not.toBeInTheDocument();
    expect(document.querySelector('[data-interface-version="2"]')).not.toBeInTheDocument();
    expect(document.querySelector('[data-qualification-diagnostics="enabled"]')).not.toBeInTheDocument();
  });

  it("renders Today while provisioning is delayed and keeps a provisioning failure out of startup", async () => {
    let resolveProvisioning!: (snapshot: ProvisioningSnapshot) => void;
    const { api } = installNavigationApi();
    vi.mocked(api.getProvisioning).mockReturnValue(new Promise((resolve) => { resolveProvisioning = resolve; }));

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Calendar + to-do" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Checking installation" })).not.toBeInTheDocument();

    const incomplete = createProvisioningState("0.4.0", "2026-08-31T12:00:00.000Z");
    await act(async () => resolveProvisioning({ ...incomplete, resumeStepId: "preflight", ready: false }));

    expect(screen.getByRole("heading", { name: "Calendar + to-do" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "First-run setup" })).not.toBeInTheDocument();
  });

  it("keeps incomplete installation checks closed until explicitly requested in Settings", async () => {
    const { api } = installNavigationApi();
    const incomplete = createProvisioningState("0.4.0", "2026-08-31T12:00:00.000Z");
    vi.mocked(api.getProvisioning).mockResolvedValue({ ...incomplete, resumeStepId: "preflight", ready: false });
    const user = userEvent.setup();

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Calendar + to-do" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "First-run setup" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    const check = await screen.findByRole("button", { name: "Check installation" });
    expect(screen.queryByRole("heading", { name: "First-run setup" })).not.toBeInTheDocument();
    expect(api.runProvisioningStep).not.toHaveBeenCalled();
    await user.click(check);
    expect(await screen.findByRole("heading", { name: "Installation check" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Installation checks pending" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Finishing best-effort checks" })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Installation review" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Close installation check" }));
    expect(screen.queryByRole("heading", { name: "Installation check" })).not.toBeInTheDocument();
    expect(check).toHaveFocus();
    expect(api.runProvisioningStep).not.toHaveBeenCalled();
  });

  it("returns to WallTouch Google connections from an explicit installation review", async () => {
    const { api } = installNavigationApi();
    const incomplete = createProvisioningState("0.4.0", "2026-08-31T12:00:00.000Z");
    vi.mocked(api.getProvisioning).mockResolvedValue({ ...incomplete, resumeStepId: "preflight", ready: false });
    const user = userEvent.setup();

    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Settings" }));
    await user.click(await screen.findByRole("button", { name: "Check installation" }));
    await screen.findByRole("heading", { name: "Installation check" });
    await user.click(screen.getByRole("button", { name: "Close installation check" }));

    expect(screen.queryByRole("heading", { name: "Installation check" })).not.toBeInTheDocument();
    expect(await screen.findByTestId("google-connection-tile")).toBeVisible();
    expect(api.openProvisioningSettings).not.toHaveBeenCalled();
  });

  it("reports a failed provisioning read only after Settings is opened", async () => {
    const { api } = installNavigationApi();
    vi.mocked(api.getProvisioning).mockRejectedValue(new Error("unavailable"));
    const user = userEvent.setup();

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Calendar + to-do" })).toBeVisible();
    expect(screen.queryByText("Installation check unavailable")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await screen.findByText("Installation check unavailable")).toBeVisible();
  });

  it.each(["lists", "reminders"] as const)("expands a saved Home %s widget into its matching native tab", async (mode) => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    localStorage.setItem("walltouch-home-widgets", JSON.stringify({ ...defaultHomeWidgets, tasksMode: mode }));
    const view = render(<App />);
    try {
      await waitFor(() => expect(screen.getByLabelText("Home tasks widget shows")).toHaveValue(mode));
      fireEvent.click(screen.getByRole("button", { name: mode === "lists" ? "Open Lists" : "Open Reminders" }));
      await waitFor(() => expect(api.getTasksDetail).toHaveBeenCalledWith({ mode, offset: 0, limit: 100 }));
      expect(screen.getByRole("region", { name: mode === "lists" ? "Lists content" : "Reminders content" })).toBeVisible();
      expect(api.launchProvisioningProvider).not.toHaveBeenCalled();
    } finally { view.unmount(); localStorage.removeItem("walltouch-home-widgets"); }
  });

  it("loads Tasks & Lists as a native route and refetches after a committed local mutation", async () => {
    buildProfileState.value = "qualification";
    const { api, emitNavigate } = installNavigationApi();
    const informationApi = api as unknown as {
      getTasksDetail: ReturnType<typeof vi.fn>;
      applyInformationMutation: ReturnType<typeof vi.fn>;
    };
    informationApi.getTasksDetail.mockResolvedValue({
      generatedAt: "2026-09-02T18:00:00.000Z",
      tasks: [{ id: "task-local", source: "local", taskListId: "local-inbox", taskListLabel: "Inbox", title: "Replace air filter", notes: "", dueDate: "2026-09-03", completed: false, important: false, canEdit: true, canDelete: true, canReorder: true, syncState: "local" }],
      reminders: [], taskLists: [{ id: "local-inbox", source: "local", title: "Inbox", selected: true, canEdit: true, canDelete: false, syncState: "local" }], checklists: [], checklistItems: [], total: 1
    });
    render(<App />);
    await act(async () => Promise.resolve());

    act(() => emitNavigate("tasks"));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Tasks & Lists" })).toBeVisible());
    expect(informationApi.getTasksDetail).toHaveBeenCalledWith({ mode: "tasks", offset: 0, limit: 100 });
    fireEvent.click(screen.getByRole("button", { name: "Complete Replace air filter" }));
    await waitFor(() => expect(informationApi.applyInformationMutation).toHaveBeenCalledWith({ kind: "task.complete", source: "local", taskId: "task-local", completed: true }));
    expect(informationApi.getTasksDetail).toHaveBeenCalledTimes(2);
  });

  it("completes a Home task without navigating and shows the acknowledged result", async () => {
    buildProfileState.value = "qualification";
    const { api, emitSnapshot } = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    const snapshot = wallSnapshot();
    act(() => emitSnapshot({ ...snapshot, today: { ...snapshot.today, tasks: [{ id: "filter", title: "Replace filter", dueDate: null, completed: false, important: false, source: "local" }] } }));
    fireEvent.click(screen.getByRole("button", { name: "Mark Replace filter complete" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Mark Replace filter incomplete" })).toHaveAttribute("aria-pressed", "true"));
    expect(api.applyInformationMutation).toHaveBeenCalledWith({ kind: "task.complete", source: "local", taskId: "filter", completed: true });
    expect(document.querySelector('[data-active-module="today"]')).toBeInTheDocument();
    expect(api.navigate).not.toHaveBeenCalled();
  });

  it("opens the specific Home recipe rather than the first library item", async () => {
    buildProfileState.value = "qualification";
    const { api, emitSnapshot } = installNavigationApi();
    const base = { description: "Dinner", minutes: 20, servings: 2, ingredients: ["Water"], steps: ["Heat"], sourceUrl: "", updatedAt: "2026-09-01T12:00:00.000Z" };
    vi.mocked(api.listRecipes).mockResolvedValue([{ ...base, id: "first", title: "First soup" }, { ...base, id: "selected", title: "Selected soup" }]);
    render(<App />);
    await act(async () => Promise.resolve());
    const snapshot = wallSnapshot();
    act(() => emitSnapshot({ ...snapshot, today: { ...snapshot.today, recipe: { id: "selected", title: "Selected soup", description: "Dinner", minutes: 20, servings: 2, sourceUrl: "" } } }));
    fireEvent.click(screen.getByRole("button", { name: "Open recipe Selected soup" }));
    await waitFor(() => expect(document.querySelector('.recipe-list .selected')).toHaveTextContent("Selected soup"));
  });

  it("opens Add to today after calendar destinations load and consumes it across later route visits", async () => {
    buildProfileState.value = "production";
    const { api, emitNavigate } = installNavigationApi();
    vi.mocked(api.getSnapshot).mockResolvedValue(wallSnapshot({ settings: { ...defaultSettings, visualTheme: "solstice" } }));
    let finishLoading!: (detail: Awaited<ReturnType<ShellApi["getCalendarDetail"]>>) => void;
    const loading = new Promise<Awaited<ReturnType<ShellApi["getCalendarDetail"]>>>(resolve => { finishLoading = resolve; });
    vi.mocked(api.getCalendarDetail).mockReturnValue(loading);
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "Add to today" }));
    await waitFor(() => expect(document.querySelector(".calendar-route")).toHaveAttribute("aria-busy", "true"));
    expect(screen.queryByRole("form", { name: "Add calendar event" })).not.toBeInTheDocument();
    await act(async () => finishLoading({ generatedAt: "2026-09-15T16:00:00Z", events: [], total: 0, calendars: [{ id: "home", title: "Home", selected: true, source: "google", canWrite: true }] }));
    expect(await screen.findByRole("form", { name: "Add calendar event" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Calendar" })).toHaveValue("home");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => emitNavigate("apps"));
    await waitFor(() => expect(document.querySelector('[data-active-module="apps"]')).toBeInTheDocument());
    await act(async () => emitNavigate("calendar"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Add event" })).toBeEnabled());
    expect(screen.queryByRole("form", { name: "Add calendar event" })).not.toBeInTheDocument();
  });

  it.each(["event", "day"] as const)("opens detail calendar targets outside Today's limited snapshot: %s", async (target) => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    Object.assign(api, {
      getHomeWidgets: vi.fn(async () => ({ ...defaultHomeWidgets, calendarMode: "month" })),
      saveHomeWidgets: vi.fn(async (layout: WidgetLayout) => ({ ...layout, revision: layout.revision + 1 }))
    });
    vi.mocked(api.getCalendarDetail).mockImplementation(async (request) => ({
      generatedAt: "2026-09-01T16:30:00.000Z",
      events: request.month === "2026-10" ? [{ id: "future-planning", source: "google", calendarId: "work", calendarLabel: "Work", title: "October planning", notes: "", startAt: "2026-10-12T17:00:00.000Z", endAt: "2026-10-12T18:00:00.000Z", allDay: false, location: null, canEdit: true, canDelete: true, canMove: true, syncState: "live" }] : [],
      calendars: [{ id: "work", title: "Work", selected: true, source: "google" }], total: request.month === "2026-10" ? 1 : 0
    }));
    render(<App />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Month" })).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(await screen.findByRole("button", { name: "Next month" }));
    const targetButton = await screen.findByRole("button", { name: target === "event" ? "Open calendar item October planning" : "Open calendar day 2026-10-12" });
    fireEvent.click(targetButton);
    await waitFor(() => expect(document.querySelector('[data-active-module="calendar"]')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole("button", { name: "October planning" })).toBeVisible());
    expect(screen.getByRole("heading", { name: "Monday, October 12" })).toBeVisible();
    if (target === "event") expect(screen.getByRole("button", { name: "October planning" }).closest("article")).toHaveAttribute("data-focused", "true");
    expect(api.launchProvisioningProvider).not.toHaveBeenCalled();
  });

  it("opens the native Calendar route focused on the Today event", async () => {
    buildProfileState.value = "qualification";
    const { api, emitSnapshot } = installNavigationApi();
    const informationApi = api as unknown as { getCalendarDetail: ReturnType<typeof vi.fn> };
    informationApi.getCalendarDetail.mockResolvedValue({
      generatedAt: "2026-09-02T18:00:00.000Z",
      events: [{ id: "design-review", source: "google", calendarId: "work", calendarLabel: "Work", title: "Design review", notes: "", startAt: "2026-09-03T16:00:00.000Z", endAt: "2026-09-03T17:00:00.000Z", allDay: false, location: null, canEdit: true, canDelete: true, canMove: true, syncState: "live" }],
      calendars: [{ id: "work", title: "Work", selected: true, source: "google" }], total: 1
    });
    render(<App />);
    await act(async () => Promise.resolve());

    const next = wallSnapshot();
    act(() => emitSnapshot({ ...next, today: { ...next.today, calendar: [{ id: "design-review", title: "Design review", startAt: "2026-09-03T16:00:00.000Z", endAt: "2026-09-03T17:00:00.000Z", allDay: false, location: null }] } }));
    fireEvent.click(await screen.findByRole("button", { name: "Open calendar item Design review" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Calendar" })).toBeVisible());
    expect(informationApi.getCalendarDetail).toHaveBeenCalledWith({ mode: "month", month: "2026-09", offset: 0, limit: 100 });
    expect(screen.getByRole("button", { name: "Design review" }).closest("article")).toHaveAttribute("data-focused", "true");
  });

  it("opens Home reminders in the native Reminders tab and switches back for Home tasks", async () => {
    buildProfileState.value = "qualification";
    const { api, emitSnapshot, emitNavigate } = installNavigationApi();
    vi.mocked(api.getTasksDetail).mockResolvedValue({
      generatedAt: "2026-09-02T18:00:00.000Z", taskLists: [], checklists: [], checklistItems: [], total: 1,
      tasks: [{ id: "groceries", source: "local", taskListId: "local-inbox", taskListLabel: "Inbox", title: "Buy groceries", notes: "", dueDate: null, completed: false, important: false, canEdit: true, canDelete: true, canReorder: true, syncState: "local" }],
      reminders: [{ id: "water-plants", source: "local", title: "Water plants", notes: "", dueAt: "2026-09-02T19:00:00.000Z", completed: false, checklistId: null, canEdit: true, canDelete: true, syncState: "local" }]
    });
    render(<App />);
    await act(async () => Promise.resolve());
    const next = wallSnapshot();
    act(() => emitSnapshot({ ...next, today: { ...next.today, calendar: [], reminders: [{ id: "water-plants", title: "Water plants", dueAt: "2026-09-02T19:00:00.000Z" }], tasks: [{ id: "groceries", source: "local", title: "Buy groceries", dueDate: null, completed: false, important: false }] } }));
    fireEvent.click(await screen.findByRole("button", { name: "Open reminder Water plants" }));
    await waitFor(() => expect(api.getTasksDetail).toHaveBeenCalledWith({ mode: "reminders", offset: 0, limit: 100 }));
    expect((await screen.findByText("Water plants")).closest("article")).toHaveAttribute("data-focused", "true");
    act(() => emitNavigate("today"));
    fireEvent.click(await screen.findByRole("button", { name: "Open task Buy groceries" }));
    await waitFor(() => expect(api.getTasksDetail).toHaveBeenCalledWith({ mode: "tasks", offset: 0, limit: 100 }));
    expect((await screen.findByText("Buy groceries")).closest("article")).toHaveAttribute("data-focused", "true");
    expect(api.launchProvisioningProvider).not.toHaveBeenCalled();
  });

  it("saves recipe image setup inside Settings without launching a provider", async () => {
    const { api, emitNavigate } = installNavigationApi();
    const configureRecipeImageKey = vi.fn(async () => ({ configured: true, source: "saved" as const }));
    const openRecipeImageSetup = vi.fn(async () => undefined);
    Object.assign(api, {
      getRecipeImageSettings: vi.fn(async () => ({ configured: false, source: "none" as const })),
      configureRecipeImageKey, openRecipeImageSetup
    });
    render(<App />);
    await act(async () => Promise.resolve());
    act(() => emitNavigate("settings"));
    fireEvent.click(await screen.findByRole("button", { name: "Set up recipe images" }));
    fireEvent.change(screen.getByLabelText("SerpApi key"), { target: { value: "synthetic-test-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Save recipe image key" }));
    await waitFor(() => expect(configureRecipeImageKey).toHaveBeenCalledExactlyOnceWith("synthetic-test-key"));
    expect(await screen.findByText(/Key saved on this PC/)).toBeVisible();
    expect(screen.getByLabelText("SerpApi key")).toHaveValue("");
    expect(openRecipeImageSetup).not.toHaveBeenCalled();
    expect(api.launchProvisioningProvider).not.toHaveBeenCalled();
  });

  it("retries recipe artwork after saving a key and ignores the old in-flight result", async () => {
    const { api, emitNavigate } = installNavigationApi();
    vi.mocked(api.listRecipes).mockResolvedValue([{ id: "recipe-1", title: "Soup", description: "", minutes: 5, servings: 1, ingredients: ["Water"], steps: ["Heat"], sourceUrl: "", updatedAt: "2026-08-31T12:00:00.000Z" }]);
    let finishOld!: (value: { status: "missing-key" }) => void;
    const imageUrl = `walltouch-media://recipe/${"b".repeat(64)}`;
    const getRecipeImage = vi.fn().mockReturnValueOnce(new Promise((resolve) => { finishOld = resolve; })).mockResolvedValue({ status: "ready", assetUrl: imageUrl });
    Object.assign(api, {
      getRecipeImage,
      getRecipeImageSettings: vi.fn(async () => ({ configured: false, source: "none" as const })),
      configureRecipeImageKey: vi.fn(async () => ({ configured: true, source: "saved" as const })),
      openRecipeImageSetup: vi.fn(async () => undefined)
    });
    render(<App />);
    await act(async () => Promise.resolve());
    act(() => emitNavigate("recipes"));
    await waitFor(() => expect(getRecipeImage).toHaveBeenCalledExactlyOnceWith("recipe-1"));
    fireEvent.click(screen.getByRole("button", { name: "Set up recipe images" }));
    fireEvent.change(screen.getByLabelText("SerpApi key"), { target: { value: "synthetic-key" } });
    fireEvent.click(screen.getByRole("button", { name: "Save recipe image key" }));
    const image = await screen.findByRole("img", { name: "Soup recipe" });
    expect(image).toHaveAttribute("src", imageUrl);
    expect(getRecipeImage).toHaveBeenCalledTimes(2);
    await act(async () => finishOld({ status: "missing-key" }));
    expect(screen.getByRole("img", { name: "Soup recipe" })).toHaveAttribute("src", imageUrl);
    expect(getRecipeImage).toHaveBeenCalledTimes(2);
  });

  it("keeps Google connection setup separate from explicit website entries", async () => {
    const { api } = installNavigationApi();
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Settings" }));
    const connectGoogle = await screen.findByRole("button", { name: "Connect Google — opens browser" });
    const google = connectGoogle.closest<HTMLElement>("[data-testid='google-connection-tile']")!;
    expect(connectGoogle).toBeVisible();
    expect(within(google).queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Google Calendar website" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Google Tasks website" })).not.toBeInTheDocument();

    await user.click(connectGoogle);
    expect(api.connectGoogle).toHaveBeenCalledTimes(1);

    expect(screen.queryByRole("region", { name: "Other account websites" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open Google Photos website" })).not.toBeInTheDocument();
    expect(api.launchProvisioningProvider).not.toHaveBeenCalled();
  });

  it("imports Google Desktop credentials only after the Settings button is pressed", async () => {
    const { api } = installNavigationApi();
    const user = userEvent.setup();
    const unconfigured = {
      account: { state: "unconfigured" as const, accountLabel: null, updatedAt: null, reason: "oauth-client-required" as const },
      calendar: { state: "needs-action" as const, updatedAt: null, reason: "oauth-client-required" as const },
      tasks: { state: "needs-action" as const, updatedAt: null, reason: "oauth-client-required" as const },
      selectedCalendarIds: [],
      selectedTaskListIds: []
    };
    vi.mocked(api.getGoogleConnection).mockResolvedValue(unconfigured);

    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Settings" }));

    expect(api.importGoogleCredentials).not.toHaveBeenCalled();
    expect(api.connectGoogle).not.toHaveBeenCalled();
    expect(api.launchApplication).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "Import downloaded credential JSON" }));

    expect(api.importGoogleCredentials).toHaveBeenCalledTimes(1);
    expect(api.connectGoogle).not.toHaveBeenCalled();
    expect(api.launchApplication).not.toHaveBeenCalled();
  });

  it("keeps an in-flight installation review mounted until its result is received", async () => {
    const { api } = installNavigationApi();
    let finishCheck!: (state: ProvisioningSnapshot) => void;
    vi.mocked(api.repairProvisioning).mockReturnValue(new Promise((resolve) => { finishCheck = resolve; }));
    const user = userEvent.setup();
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    await user.click(await screen.findByRole("button", { name: "Check installation" }));
    await user.click(screen.getByRole("button", { name: "Check again" }));
    expect(screen.getByRole("button", { name: "Close installation check" })).toBeDisabled();
    await act(async () => finishCheck(completeProvisioning()));
    expect(screen.getByRole("button", { name: "Close installation check" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Close installation check" }));
    expect(screen.queryByRole("region", { name: "Installation review" })).not.toBeInTheDocument();
  });

  it("opens the installation repair surface from Settings", async () => {
    installNavigationApi();
    const user = userEvent.setup();
    render(<App />);

    await screen.findByRole("heading", { name: "Calendar + to-do" });
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(await screen.findByRole("button", { name: "Check installation" }));

    expect(screen.getByRole("heading", { name: "Installation check" })).toBeVisible();
  });

  it("keeps Safe Home repair inside the blocked repair surface", async () => {
    window.history.replaceState({}, "", "/?safe=1&repair=1");
    installNavigationApi();

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Installation check" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: /protected your private apps/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Launch WallTouch" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Close installation check" })).toBeDisabled();
  });

  it("saves Apps shelf preferences through settings and retains them after reopening Apps", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "release";
    const { api } = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    openAppsShelfWithFakeTimers();
    await act(async () => Promise.resolve());

    expect(screen.getByRole("button", { name: "Recipes" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Customize apps" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide Recipes" }));
    await act(async () => Promise.resolve());
    const done = screen.getByRole("button", { name: "Done" });
    expect(done).toBeEnabled();
    fireEvent.click(done);
    await act(async () => Promise.resolve());

    expect(api.updateSettings).toHaveBeenCalledTimes(1);
    expect(api.updateSettings).toHaveBeenCalledWith({ appsShelf: { pinnedIds: [], hiddenIds: ["recipes"] } });
    expect(screen.getByRole("button", { name: "Customize apps" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Recipes" })).not.toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("navigation", { name: "WallTouch apps" })).getByRole("button", { name: "Home" }));
    act(() => vi.advanceTimersByTime(180));
    await act(async () => Promise.resolve());
    openAppsShelfWithFakeTimers();
    await act(async () => Promise.resolve());

    expect(screen.queryByRole("button", { name: "Recipes" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Customize apps" }));
    expect(screen.getByRole("button", { name: "Show Recipes" })).toBeVisible();
    expect(api.launchApplication).not.toHaveBeenCalled();
  });

  it("exposes Edge and Traffic Lab through the press-only Apps shelf", async () => {
    buildProfileState.value = "release";
    const { api } = installNavigationApi();
    vi.mocked(api.getSnapshot).mockResolvedValueOnce(wallSnapshot({ applications: { applications: [
      { id: "microsoft-edge", route: "edge", name: "Microsoft Edge", kind: "externalUrl", availability: "available", pinned: false, canLaunch: true },
      { id: "traffic-research-lab", route: "trafficLab", name: "Traffic Research Lab", kind: "embeddedLocal", availability: "available", pinned: false, canLaunch: true }
    ] } }));
    render(<App />);

    const dock = await screen.findByRole("navigation", { name: "WallTouch apps" });
    fireEvent.click(within(dock).getByRole("button", { name: "Apps" }), { detail: 0 });
    const edge = await screen.findByRole("button", { name: "Microsoft Edge" });
    const trafficLab = screen.getByRole("button", { name: "Traffic Research Lab" });
    expect(api.navigate).not.toHaveBeenCalledWith("edge");
    expect(api.navigate).not.toHaveBeenCalledWith("trafficLab");
    fireEvent.click(edge, { detail: 0 });
    fireEvent.click(trafficLab, { detail: 0 });

    await waitFor(() => {
      expect(api.navigate).toHaveBeenCalledWith("edge");
      expect(api.navigate).toHaveBeenCalledWith("trafficLab");
    });
  });

  it("keeps a failed local tool inside the shell with retry and Apps return controls", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "release";
    const controls = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    act(() => controls.emitNavigate("trafficLab"));
    act(() => vi.advanceTimersByTime(1_000));
    await act(async () => Promise.resolve());
    act(() => controls.emitEmbeddedLocalStatus({ moduleId: "trafficLab", state: "error" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Traffic Research Lab could not be loaded");
    expect(screen.getByRole("button", { name: "Retry Traffic Research Lab" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Back to Apps" })).toBeEnabled();
    expect(document.querySelector("iframe, webview")).not.toBeInTheDocument();
  });

  it("describes local tools as installed WallTouch content in browser preview", () => {
    render(<App />);
    fireEvent.click(document.querySelector(".launch-pokemon button")!);
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent("Pokemon Guide is available inside the installed WallTouch app.");
    expect(notice).not.toHaveTextContent("Edge");
  });

  it("launches calendar and task websites only from their explicit Apps press", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "release";
    const { api, emitSnapshot } = installNavigationApi();
    const applications = applicationCatalog.map(item => ({ ...item }));
    const snapshot = wallSnapshot({ applications: { applications } });
    vi.mocked(api.getSnapshot).mockResolvedValueOnce(snapshot);
    render(<App />);
    await act(async () => Promise.resolve());
    // Startup must not infer an external website launch.
    expect(api.launchApplication).not.toHaveBeenCalled();

    // A normal refresh notification and theme repaint must not infer an external launch.
    emitSnapshot({ ...snapshot, settings: { ...snapshot.settings, visualTheme: "techno" } });
    await act(async () => Promise.resolve());
    expect(api.launchApplication).not.toHaveBeenCalled();

    openAppsShelfWithFakeTimers();
    // Selecting a native item must navigate rather than launch an external website.
    fireEvent.click(screen.getByRole("button", { name: "Calendar" }));
    act(() => vi.advanceTimersByTime(180));
    expect(api.launchApplication).not.toHaveBeenCalled();

    openAppsShelfWithFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Google Calendar website" }));
    await act(async () => Promise.resolve());
    expect(api.launchApplication).toHaveBeenCalledWith("google-calendar-web");

    fireEvent.click(screen.getByRole("button", { name: "Google Tasks website" }));
    await act(async () => Promise.resolve());
    expect(api.launchApplication).toHaveBeenLastCalledWith("google-tasks-web");
    for (const [name, id] of [["Outlook Calendar website", "outlook-calendar-web"], ["Microsoft To Do website", "microsoft-todo-web"], ["Todoist website", "todoist-web"], ["Google Photos website", "google-photos-web"], ["OneDrive website", "onedrive-web"]]) {
      const button = screen.getByRole("button", { name });
      expect(button.closest("article")).toHaveTextContent("Opens browser");
      fireEvent.click(button);
      await act(async () => Promise.resolve());
      expect(api.launchApplication).toHaveBeenLastCalledWith(id);
    }
  });

  it("opens Portfolio inside WallTouch and reserves Robinhood for its explicit Apps press", async () => {
    vi.useFakeTimers();
    buildProfileState.value = "release";
    const { api } = installNavigationApi();
    const connection = { state: "needs-action" as const, accountLabel: null, updatedAt: null };
    api.getRobinhoodConnection = vi.fn().mockResolvedValue(connection);
    api.connectRobinhood = vi.fn().mockResolvedValue({ state: "connected", accountLabel: "•••• 0000", updatedAt: "2026-09-03T16:00:00.000Z" });
    const applications = [
      { id: "portfolio", route: "robinhood", name: "Portfolio", kind: "native" as const, availability: "available" as const, pinned: false, canLaunch: true },
      { id: "robinhood-web", route: null, name: "Robinhood website", kind: "externalUrl" as const, availability: "available" as const, pinned: false, canLaunch: true }
    ] satisfies WallTouchSnapshot["applications"]["applications"];
    vi.mocked(api.getSnapshot).mockResolvedValueOnce(wallSnapshot({
      applications: { applications },
      today: {
        ...wallSnapshot().today,
        portfolio: { value: 12_500, change: 325, changePercent: 2.67, currency: "USD", asOf: "2026-09-03T16:00:00.000Z" }
      }
    }));
    render(<App />);
    await act(async () => Promise.resolve());

    openAppsShelfWithFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Portfolio" }));
    act(() => vi.advanceTimersByTime(180));
    await act(async () => Promise.resolve());

    expect(screen.getByRole("region", { name: "Portfolio" })).toBeVisible();
    expect(screen.getByText("$12,500.00")).toBeVisible();
    expect(api.navigate).toHaveBeenCalledWith("robinhood");
    expect(api.launchApplication).not.toHaveBeenCalled();
    expect(api.connectRobinhood).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Reconnect Robinhood — opens browser" }));
    await act(async () => Promise.resolve());
    expect(api.connectRobinhood).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/Account •••• 0000/)).toBeVisible();

    openAppsShelfWithFakeTimers();
    fireEvent.click(screen.getByRole("button", { name: "Robinhood website" }));
    await act(async () => Promise.resolve());
    expect(api.launchApplication).toHaveBeenCalledWith("robinhood-web");
  });

  it("keeps a Today headline native and reserves publisher launch for Read at source", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    const story = { id: "0123456789abcdefabcd", title: "Public headline", source: "Public desk", publishedAt: null, url: "https://example.test/news", summary: "Public summary" };
    vi.mocked(api.getSnapshot).mockResolvedValueOnce(wallSnapshot({ today: { ...wallSnapshot().today, headlines: [story] } }));
    vi.mocked(api.openNewsItem).mockRejectedValueOnce(new Error("Edge launch rejected"));
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "Public headline" }));
    await waitFor(() => expect(document.querySelector("main[data-active-module='news']")).toBeInTheDocument());
    expect(api.openNewsItem).not.toHaveBeenCalled();
    expect(screen.getByRole("article", { name: "Selected story: Public headline" })).toHaveTextContent("Public summary");

    fireEvent.click(screen.getByRole("button", { name: /Read at source/i }));

    await waitFor(() => {
      expect(api.openNewsItem).toHaveBeenCalledWith(story.id);
      expect(screen.getByRole("status")).toHaveTextContent("The news story could not open in Edge.");
    });
  });

  it("carries a visible Today headline into News when the detail cache has independently changed", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    const todayStory = { id: "today-visible-story-01", title: "Visible Today story", source: "Today desk", publishedAt: null, url: "https://example.test/today", summary: "Today-only summary" };
    const detailStory = { id: "detail-cache-story-01", title: "Different detail story", source: "Detail desk", publishedAt: null, url: "https://example.test/detail", summary: "Detail summary" };
    vi.mocked(api.getSnapshot).mockResolvedValueOnce(wallSnapshot({ today: { ...wallSnapshot().today, headlines: [todayStory] } }));
    vi.mocked(api.refreshNews).mockResolvedValueOnce({ items: [detailStory], updatedAt: "2026-09-01T16:45:00.000Z", stale: false });
    render(<App />);

    await pressShelfDestination("News");
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));
    expect(await screen.findByText("Different detail story")).toBeVisible();
    fireEvent.click(within(screen.getByRole("navigation", { name: "WallTouch apps" })).getByRole("button", { name: "Home" }));
    fireEvent.click(await screen.findByRole("button", { name: "Visible Today story" }));

    await waitFor(() => expect(document.querySelector("main[data-active-module='news']")).toBeInTheDocument());
    expect(screen.getByRole("article", { name: "Selected story: Visible Today story" })).toHaveTextContent("Today-only summary");
    expect(screen.getByText("Different detail story")).toBeVisible();
    expect(api.openNewsItem).not.toHaveBeenCalled();
  });

  it("reports a failed News refresh without leaking an unhandled rejection", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.refreshNews).mockRejectedValueOnce(new Error("RSS unavailable"));
    render(<App />);

    await pressShelfDestination("News");
    fireEvent.click(await screen.findByRole("button", { name: "Refresh" }));

    expect(await screen.findByRole("status")).toHaveTextContent("The news briefing could not refresh. Cached stories remain available.");
  });

  it("never presents synthetic fallback stories as actions when the news cache is unavailable", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.getNews).mockRejectedValue(new Error("Cache unavailable"));

    render(<App />);

    expect(screen.queryByRole("button", { name: /headline/i })).not.toBeInTheDocument();
    await pressShelfDestination("News");
    expect(await screen.findByRole("heading", { name: "No cached news" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Read at source/ })).not.toBeInTheDocument();
    expect(api.openNewsItem).not.toHaveBeenCalled();
  });

  it("navigates to Recipes and enters touch-first cooking mode", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    vi.mocked(api.listRecipes).mockResolvedValue([{
      id: "weeknight-lemon-chicken",
      title: "Weeknight lemon chicken",
      description: "Dinner",
      minutes: 35,
      servings: 4,
      ingredients: ["Chicken", "Lemon"],
      steps: ["Season", "Cook", "Serve"],
      sourceUrl: "",
      updatedAt: "2026-08-31T12:00:00.000Z"
    }]);
    render(<App />);
    await pressShelfDestination("Recipes");
    fireEvent.click(await screen.findByRole("button", { name: "Cooking mode" }));
    expect(await screen.findByText("Step 1 of 3")).toBeVisible();
    await waitFor(() => expect(api.setCookingWakeLock).toHaveBeenCalledWith(true));
    expect(screen.getByText("Display stays awake")).toBeVisible();
    expect(screen.getByRole("button", { name: "Next page" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Timers planned" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Return Home from cooking" }));
    expect(await screen.findByRole("region", { name: "Portrait Home" })).toBeVisible();
    await waitFor(() => expect(api.setCookingWakeLock).toHaveBeenCalledWith(false));
  });

  it("enters Arrange Home from a fresh authoritative snapshot and Cancel sends no commit", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    vi.mocked(api.getHomeLayout).mockClear();

    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    const dialog = await screen.findByRole("dialog", { name: "Arrange Home" });
    expect(api.getHomeLayout).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole("button", { name: "Select Home" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel arranging" }));
    expect(api.commitHomeLayout).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Arrange Home" })).not.toBeInTheDocument());
    await act(async () => Promise.resolve());
    expect(screen.getByRole("button", { name: "Arrange Home" })).toHaveFocus();
  });

  it("does not open Arrange when lifecycle cancellation wins a deferred entry read", async () => {
    buildProfileState.value = "qualification";
    const { api, emitCancellation } = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    let resolveEntry!: (result: Awaited<ReturnType<ShellApi["getHomeLayout"]>>) => void;
    vi.mocked(api.getHomeLayout).mockImplementationOnce(() => new Promise((resolve) => { resolveEntry = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    act(() => emitCancellation("lock"));
    await act(async () => resolveEntry({ status: "ok", state: { layout: canonicalHomeLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" } }));

    expect(screen.queryByRole("dialog", { name: "Arrange Home" })).not.toBeInTheDocument();
    expect(api.commitHomeLayout).not.toHaveBeenCalled();
  });

  it("invalidates a deferred Arrange entry on explicit route navigation", async () => {
    buildProfileState.value = "qualification";
    const controls = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    let resolveEntry!: (result: Awaited<ReturnType<ShellApi["getHomeLayout"]>>) => void;
    vi.mocked(controls.api.getHomeLayout).mockImplementationOnce(() => new Promise((resolve) => { resolveEntry = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    act(() => controls.emitNavigate("news"));
    await act(async () => resolveEntry({ status: "ok", state: { layout: canonicalHomeLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" } }));
    expect(screen.queryByRole("dialog", { name: "Arrange Home" })).not.toBeInTheDocument();
    expect(controls.api.commitHomeLayout).not.toHaveBeenCalled();
  });

  it("cancels Arrange before a provider transition can conceal the renderer", async () => {
    buildProfileState.value = "qualification";
    const controls = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    expect(await screen.findByRole("dialog", { name: "Arrange Home" })).toBeVisible();

    act(() => controls.emitPrepare({ generation: 8, kind: "provider-launch", moduleId: "robinhood", private: true }));
    expect(screen.queryByRole("dialog", { name: "Arrange Home" })).not.toBeInTheDocument();
    expect(controls.api.commitHomeLayout).not.toHaveBeenCalled();
  });

  it.each(["suspend", "renderer-loss"] as const)("cancels Arrange on %s lifecycle invalidation", async (reason) => {
    buildProfileState.value = "qualification";
    const controls = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    expect(await screen.findByRole("dialog", { name: "Arrange Home" })).toBeVisible();

    act(() => controls.emitCancellation(reason));
    expect(screen.queryByRole("dialog", { name: "Arrange Home" })).not.toBeInTheDocument();
    expect(controls.api.commitHomeLayout).not.toHaveBeenCalled();
  });

  it.each([
    ["display ID", { displayId: 2, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 2560 }, layoutVersion: 1 }],
    ["display layout revision", { displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 2560 }, layoutVersion: 2 }],
    ["DPI", { displayId: 1, scaleFactor: 1.25, workArea: { x: 0, y: 0, width: 1440, height: 2560 }, layoutVersion: 1 }],
    ["work area", { displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 40, width: 1440, height: 2520 }, layoutVersion: 1 }]
  ] as const)("cancels Arrange on an authoritative %s change", async (_label, metrics) => {
    buildProfileState.value = "qualification";
    const controls = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    expect(await screen.findByRole("dialog", { name: "Arrange Home" })).toBeVisible();

    act(() => controls.emitDisplayMetrics(metrics));
    expect(screen.queryByRole("dialog", { name: "Arrange Home" })).not.toBeInTheDocument();
    expect(controls.api.commitHomeLayout).not.toHaveBeenCalled();
  });

  it("invalidates a deferred preview when the renderer tears down", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    let resolvePreview!: (result: Awaited<ReturnType<ShellApi["previewHomeLayout"]>>) => void;
    vi.mocked(api.previewHomeLayout).mockImplementationOnce(() => new Promise((resolve) => { resolvePreview = resolve; }));
    const view = render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    const dialog = await screen.findByRole("dialog", { name: "Arrange Home" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Select Photos" }));
    const moveDown = within(dialog).getByRole("button", { name: "Move down" });
    await waitFor(() => expect(moveDown).toBeEnabled());
    fireEvent.click(moveDown);
    await waitFor(() => expect(api.previewHomeLayout).toHaveBeenCalledTimes(1));

    view.unmount();
    await act(async () => resolvePreview({ status: "ok", state: { layout: canonicalHomeLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" } }));
    expect(api.commitHomeLayout).not.toHaveBeenCalled();
  });

  it("keeps draft moves isolated and a double Done activation invokes one commit", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    await act(async () => Promise.resolve());
    const dialog = screen.getByRole("dialog", { name: "Arrange Home" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Select Photos" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Move down" }));
    await act(async () => Promise.resolve());
    expect(api.commitHomeLayout).not.toHaveBeenCalled();
    expect(document.querySelector('[data-home-module="photos"]')).toHaveAttribute("data-grid-y", "7");

    const done = within(dialog).getByRole("button", { name: "Done arranging" });
    fireEvent.click(done);
    fireEvent.click(done);
    await act(async () => Promise.resolve());
    expect(api.commitHomeLayout).toHaveBeenCalledTimes(1);
    expect(api.commitHomeLayout).toHaveBeenCalledWith(expect.objectContaining({ activeItems: expect.arrayContaining([expect.objectContaining({ moduleId: "photos", y: 7 })]) }), 0);
    expect(screen.queryByRole("dialog", { name: "Arrange Home" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo Home arrangement" })).toBeEnabled();
  });

  it("removes Undo when its authoritative ten-second lease expires", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-08-31T12:00:00.000Z"));
    buildProfileState.value = "qualification";
    installNavigationApi();
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    await act(async () => Promise.resolve());
    const dialog = screen.getByRole("dialog", { name: "Arrange Home" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Done arranging" }));
    await act(async () => Promise.resolve());
    expect(screen.getByRole("button", { name: "Undo Home arrangement" })).toBeEnabled();

    act(() => vi.advanceTimersByTime(10_001));
    expect(screen.queryByRole("button", { name: "Undo Home arrangement" })).not.toBeInTheDocument();
  });

  it("retains the exact draft and expected version after write failure and Retry", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    const failedState: HomeLayoutState = { layout: canonicalHomeLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" };
    vi.mocked(api.commitHomeLayout)
      .mockResolvedValueOnce({ status: "rejected", reason: "write-failed", state: failedState })
      .mockImplementationOnce(async (layout) => ({ status: "ok", state: { layout, layoutVersion: 1, undoAvailableUntilMs: Date.now() + 10_000, recovery: "none" } }));
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    const dialog = await screen.findByRole("dialog", { name: "Arrange Home" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Select Photos" }));
    const moveDown = within(dialog).getByRole("button", { name: "Move down" });
    await waitFor(() => expect(moveDown).toBeEnabled());
    fireEvent.click(moveDown);
    await act(async () => Promise.resolve());
    fireEvent.click(within(dialog).getByRole("button", { name: "Done arranging" }));
    const retry = await screen.findByRole("button", { name: "Retry save" });
    await waitFor(() => expect(retry).toBeEnabled());
    const firstDraft = vi.mocked(api.commitHomeLayout).mock.calls[0][0];
    fireEvent.click(retry);
    await waitFor(() => expect(api.commitHomeLayout).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.commitHomeLayout).mock.calls[1]).toEqual([firstDraft, 0]);
  });

  it("keeps write-failure recovery visible when an older preview resolves afterward", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    let resolvePreview!: (result: Awaited<ReturnType<ShellApi["previewHomeLayout"]>>) => void;
    vi.mocked(api.previewHomeLayout).mockImplementationOnce(() => new Promise((resolve) => { resolvePreview = resolve; }));
    vi.mocked(api.commitHomeLayout).mockResolvedValueOnce({ status: "rejected", reason: "write-failed", state: { layout: canonicalHomeLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" } });
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    const dialog = await screen.findByRole("dialog", { name: "Arrange Home" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Select Photos" }));
    const moveDown = within(dialog).getByRole("button", { name: "Move down" });
    await waitFor(() => expect(moveDown).toBeEnabled());
    fireEvent.click(moveDown);
    await waitFor(() => expect(api.previewHomeLayout).toHaveBeenCalledTimes(1));
    const draft = vi.mocked(api.previewHomeLayout).mock.calls[0][0];
    fireEvent.click(within(dialog).getByRole("button", { name: "Done arranging" }));
    expect(await screen.findByRole("button", { name: "Retry save" })).toBeEnabled();
    await act(async () => resolvePreview({ status: "ok", state: { layout: draft, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" } }));
    expect(screen.getByRole("button", { name: "Retry save" })).toBeEnabled();
    expect(screen.getByRole("status")).toHaveTextContent("Save failed. The draft is still available.");
  });

  it("keeps conflict reconciliation visible when an older preview resolves afterward", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    let resolvePreview!: (result: Awaited<ReturnType<ShellApi["previewHomeLayout"]>>) => void;
    vi.mocked(api.previewHomeLayout).mockImplementationOnce(() => new Promise((resolve) => { resolvePreview = resolve; }));
    const authoritative = { ...canonicalHomeLayout, activeItems: canonicalHomeLayout.activeItems.map((item) => item.moduleId === "photos" ? { ...item, y: 9 } : item) };
    vi.mocked(api.commitHomeLayout).mockResolvedValueOnce({ status: "rejected", reason: "stale-version", state: { layout: authoritative, layoutVersion: 2, undoAvailableUntilMs: null, recovery: "none" } });
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    const dialog = await screen.findByRole("dialog", { name: "Arrange Home" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Select Photos" }));
    const moveDown = within(dialog).getByRole("button", { name: "Move down" });
    await waitFor(() => expect(moveDown).toBeEnabled());
    fireEvent.click(moveDown);
    await waitFor(() => expect(api.previewHomeLayout).toHaveBeenCalledTimes(1));
    const draft = vi.mocked(api.previewHomeLayout).mock.calls[0][0];
    fireEvent.click(within(dialog).getByRole("button", { name: "Done arranging" }));
    expect(await screen.findByRole("region", { name: "Resolve Home layout conflict" })).toBeVisible();
    await act(async () => resolvePreview({ status: "ok", state: { layout: draft, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" } }));
    expect(screen.getByRole("region", { name: "Resolve Home layout conflict" })).toBeVisible();
    expect(document.querySelector('[data-home-module="photos"]')).toHaveAttribute("data-grid-y", "9");
  });

  it("ignores a late preview after Cancel and cancels on display invalidation", async () => {
    buildProfileState.value = "qualification";
    const { api, emitDisplay } = installNavigationApi();
    let resolvePreview!: (result: Awaited<ReturnType<ShellApi["previewHomeLayout"]>>) => void;
    vi.mocked(api.previewHomeLayout).mockImplementationOnce(() => new Promise((resolve) => { resolvePreview = resolve; }));
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    let dialog = await screen.findByRole("dialog", { name: "Arrange Home" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Select Photos" }));
    const moveDown = within(dialog).getByRole("button", { name: "Move down" });
    await waitFor(() => expect(moveDown).toBeEnabled());
    fireEvent.click(moveDown);
    await waitFor(() => expect(api.previewHomeLayout).toHaveBeenCalledTimes(1));
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel arranging" }));
    await act(async () => resolvePreview({ status: "ok", state: { layout: canonicalHomeLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" } }));
    expect(screen.queryByRole("dialog", { name: "Arrange Home" })).not.toBeInTheDocument();
    expect(api.commitHomeLayout).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    dialog = await screen.findByRole("dialog", { name: "Arrange Home" });
    act(() => emitDisplay(1440, 2560));
    expect(dialog).not.toBeInTheDocument();
    expect(api.commitHomeLayout).not.toHaveBeenCalled();
  });

  it("ignores an older preview response that resolves after a newer draft", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    let resolveFirst!: (result: Awaited<ReturnType<ShellApi["previewHomeLayout"]>>) => void;
    let resolveSecond!: (result: Awaited<ReturnType<ShellApi["previewHomeLayout"]>>) => void;
    vi.mocked(api.previewHomeLayout)
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveSecond = resolve; }));
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    const dialog = await screen.findByRole("dialog", { name: "Arrange Home" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Select Photos" }));
    const moveDown = within(dialog).getByRole("button", { name: "Move down" });
    await waitFor(() => expect(moveDown).toBeEnabled());
    fireEvent.click(moveDown);
    await waitFor(() => expect(api.previewHomeLayout).toHaveBeenCalledTimes(1));
    const moveUp = within(dialog).getByRole("button", { name: "Move up" });
    await waitFor(() => expect(moveUp).toBeEnabled());
    fireEvent.click(moveUp);
    await waitFor(() => expect(api.previewHomeLayout).toHaveBeenCalledTimes(2));
    const firstLayout = vi.mocked(api.previewHomeLayout).mock.calls[0][0];
    const secondLayout = vi.mocked(api.previewHomeLayout).mock.calls[1][0];

    await act(async () => resolveSecond({ status: "ok", state: { layout: secondLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" } }));
    await act(async () => resolveFirst({ status: "ok", state: { layout: firstLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" } }));

    expect(document.querySelector('[data-home-module="photos"]')).toHaveAttribute("data-grid-y", "6");
  });

  it("preserves a conflict draft, adopts the authoritative version, and never retries automatically", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    const authoritative = {
      ...canonicalHomeLayout,
      activeItems: canonicalHomeLayout.activeItems.map((item) => item.moduleId === "photos" ? { ...item, y: 9 } : item)
    };
    vi.mocked(api.commitHomeLayout)
      .mockResolvedValueOnce({ status: "rejected", reason: "stale-version", state: { layout: authoritative, layoutVersion: 4, undoAvailableUntilMs: null, recovery: "none" } })
      .mockImplementationOnce(async (layout, expectedLayoutVersion) => ({ status: "ok", state: { layout, layoutVersion: expectedLayoutVersion + 1, undoAvailableUntilMs: Date.now() + 10_000, recovery: "none" } }));
    render(<App />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Arrange Home" }));
    const dialog = await screen.findByRole("dialog", { name: "Arrange Home" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Select Photos" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Move down" }));
    await act(async () => Promise.resolve());
    fireEvent.click(within(dialog).getByRole("button", { name: "Done arranging" }));
    expect(await screen.findByRole("region", { name: "Resolve Home layout conflict" })).toHaveTextContent("Home changed in another operation");
    expect(api.commitHomeLayout).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-home-module="photos"]')).toHaveAttribute("data-grid-y", "9");
    expect(within(dialog).getByRole("button", { name: "Done arranging" })).toBeDisabled();

    fireEvent.click(within(dialog).getByRole("button", { name: "Restore my draft" }));
    await act(async () => Promise.resolve());
    expect(document.querySelector('[data-home-module="photos"]')).toHaveAttribute("data-grid-y", "7");
    fireEvent.click(within(dialog).getByRole("button", { name: "Done arranging" }));
    await act(async () => Promise.resolve());
    expect(api.commitHomeLayout).toHaveBeenCalledTimes(2);
    expect(vi.mocked(api.commitHomeLayout).mock.calls[1][1]).toBe(4);
  });

  it("shows the bundled Pokemon guide as WallTouch-managed without editable launch controls", async () => {
    const user = userEvent.setup();
    render(<App />);
    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Pokemon app" })).toBeVisible();
    expect(screen.getByText("The bundled offline guide is managed and verified by WallTouch repair.")).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Launch URL" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save Pokemon URL" })).not.toBeInTheDocument();
  });

  it.each([
    ["calendar", "Set up Google in Settings", "Google connection"],
    ["tasks", "Set up Google in Settings", "Google connection"],
    ["media", "Set up Spotify", "Spotify connection"]
  ] as const)("focuses the matching provider setup from %s without browser authorization", async (route, action, region) => {
    buildProfileState.value = "release";
    const { api, emitNavigate } = installNavigationApi();
    render(<App />);
    await waitFor(() => expect(api.onNavigate).toHaveBeenCalled());
    act(() => emitNavigate(route));
    fireEvent.click(await screen.findByRole("button", { name: action }));
    await waitFor(() => expect(screen.getByRole("region", { name: region })).toHaveFocus());
    expect(api.connectSpotify).not.toHaveBeenCalled();
    expect(api.connectGoogle).not.toHaveBeenCalled();
    expect(api.launchApplication).not.toHaveBeenCalled();
  });

  it("waits for Google setup controls before completing a Calendar setup jump", async () => {
    buildProfileState.value = "release";
    const { api, emitNavigate } = installNavigationApi();
    const ready = await api.getGoogleConnection();
    let resolveConnection!: (value: typeof ready) => void;
    vi.mocked(api.getGoogleConnection).mockReturnValue(new Promise(resolve => { resolveConnection = resolve; }));
    render(<App />);
    await waitFor(() => expect(api.onNavigate).toHaveBeenCalled());
    act(() => emitNavigate("calendar"));
    fireEvent.click(await screen.findByRole("button", { name: "Set up Google in Settings" }));
    await screen.findByText("Loading Google connection…");
    await act(async () => resolveConnection(ready));
    await waitFor(() => expect(screen.getByRole("region", { name: "Google connection" })).toHaveFocus());
    expect(screen.getByRole("button", { name: "Connect Google — opens browser" })).toBeVisible();
  });

  it("loads Spotify only for a relevant surface and never starts browser authorization automatically", async () => {
    const { api } = installNavigationApi();
    const user = userEvent.setup();
    vi.mocked(api.getSpotifyConnection).mockResolvedValue(spotifyRuntimeSnapshot({ state: "needs-action", clientIdConfigured: true }));
    render(<App />);

    await waitFor(() => expect(api.getSpotifyConnection).toHaveBeenCalledTimes(1));
    expect(api.connectSpotify).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Settings" }));
    const connect = await screen.findByRole("button", { name: "Connect Spotify — opens browser" });
    expect(api.connectSpotify).not.toHaveBeenCalled();
    await user.click(connect);
    expect(api.connectSpotify).toHaveBeenCalledTimes(1);
  });

  it("keeps Spotify client setup visible when a generic snapshot reports needs-action", async () => {
    const { api, emitSnapshot } = installNavigationApi();
    const user = userEvent.setup();
    vi.mocked(api.getSpotifyConnection).mockResolvedValue(spotifyRuntimeSnapshot({
      state: "unconfigured",
      clientIdConfigured: false
    }));
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("button", { name: "Save client ID" })).toBeVisible();

    const published = wallSnapshot();
    act(() => emitSnapshot(wallSnapshot({
      activeRoute: "settings",
      connections: {
        ...published.connections,
        spotify: { state: "needs-action", updatedAt: null }
      }
    })));

    expect(screen.getByRole("button", { name: "Save client ID" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Connect Spotify — opens browser" })).not.toBeInTheDocument();
  });

  it("retains the full Spotify authorizing runtime when a generic app snapshot publishes needs-action", async () => {
    const { api, emitSnapshot } = installNavigationApi();
    const user = userEvent.setup();
    const authorizing = spotifyRuntimeSnapshot({
      state: "authorizing",
      clientIdConfigured: true,
      authorizationExpiresAt: "2026-09-02T16:32:00.000Z",
      updatedAt: "2026-09-02T16:30:00.000Z"
    });
    vi.mocked(api.getSpotifyConnection).mockResolvedValue(authorizing);
    render(<App />);

    await user.click(screen.getByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("button", { name: "Cancel Spotify connection" })).toBeVisible();

    const published = wallSnapshot();
    act(() => emitSnapshot(wallSnapshot({
      activeRoute: "settings",
      connections: {
        ...published.connections,
        spotify: { state: "needs-action", updatedAt: "2026-09-02T16:30:01.000Z" }
      }
    })));

    expect(screen.getByRole("button", { name: "Cancel Spotify connection" })).toBeVisible();
    expect(screen.getByText(/Authorization window closes/)).toBeVisible();
  });

  it("retains Spotify access recovery when generic provider health updates", async () => {
    const { api, emitSnapshot } = installNavigationApi();
    const user = userEvent.setup();
    vi.mocked(api.getSpotifyConnection).mockResolvedValue(spotifyRuntimeSnapshot({
      state: "access-denied", clientIdConfigured: true,
      account: { id: "owner", displayName: "Listener" },
      message: "Spotify denied API access."
    }));
    render(<App />);
    await user.click(await screen.findByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("button", { name: "Retry Spotify access" })).toBeVisible();
    act(() => emitSnapshot(wallSnapshot({ activeRoute: "settings", connections: {
      ...wallSnapshot().connections, spotify: { state: "needs-action", updatedAt: null, message: "Spotify denied API access." }
    } })));
    expect(screen.getByRole("button", { name: "Retry Spotify access" })).toBeVisible();
    expect(api.connectSpotify).not.toHaveBeenCalled();
  });

  it("reloads Spotify command failures so Media does not leave rejected controls live", async () => {
    const { api, emitNavigate } = installNavigationApi();
    const user = userEvent.setup();
    const device = { id: "speaker", name: "Kitchen", available: true, active: true, kind: "speaker" as const, restricted: false, supportsVolume: true, volumePercent: 42 };
    const runtime = spotifyRuntimeSnapshot({ state: "connected", clientIdConfigured: true, account: { id: "owner", displayName: "Listener" } });
    runtime.devices = [device];
    runtime.media = { ...runtime.media, devices: [device], selectedDevice: device,
      currentItem: { id: "test-track", title: "Test track", subtitle: "Sample artist", artworkUrl: null, durationSeconds: 180, kind: "track", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" } };
    vi.mocked(api.getSpotifyConnection).mockResolvedValue(runtime);
    render(<App />);
    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledOnce());
    act(() => emitNavigate("media"));
    const play = await screen.findByRole("button", { name: "Play" });
    await waitFor(() => expect(play).toBeEnabled());
    vi.mocked(api.getSpotifyConnection).mockResolvedValue({ ...runtime,
      connection: { ...runtime.connection, state: "access-denied", message: "Spotify denied API access." },
      media: { ...runtime.media, stale: true }
    });
    vi.mocked(api.sendSpotifyCommand).mockRejectedValue(new Error("access-denied"));
    await user.click(play);
    await waitFor(() => expect(screen.getByRole("button", { name: "Play" })).toBeDisabled());
    expect(await screen.findByText("Spotify denied API access.")).toBeVisible();
    expect(api.connectSpotify).not.toHaveBeenCalled();
  });

  it("loads typed Spotify access failure after a background provider update without reconnecting", async () => {
    const { api, emitNavigate, emitSnapshot } = installNavigationApi();
    const runtime = spotifyRuntimeSnapshot({ state: "connected", clientIdConfigured: true, account: { id: "owner", displayName: "Listener" } });
    vi.mocked(api.getSpotifyConnection).mockResolvedValue(runtime);
    render(<App />);
    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledOnce());
    act(() => emitNavigate("media"));
    expect(await screen.findByRole("heading", { name: "Media" })).toBeVisible();
    const message = "Spotify denied API access.";
    vi.mocked(api.getSpotifyConnection).mockResolvedValue({ ...runtime,
      connection: { ...runtime.connection, state: "access-denied", message, updatedAt: "2026-09-08T18:00:00.000Z" },
      media: { ...runtime.media, stale: true }
    });
    const published = wallSnapshot({ activeRoute: "media", media: { ...runtime.media, stale: true }, connections: {
      ...wallSnapshot().connections, spotify: { state: "needs-action", updatedAt: "2026-09-08T18:00:00.000Z", message }
    } });
    act(() => emitSnapshot(published));
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.getByRole("heading", { name: "Media" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
    const reads = vi.mocked(api.getSpotifyConnection).mock.calls.length;
    await act(async () => { emitSnapshot(published); });
    expect(api.getSpotifyConnection).toHaveBeenCalledTimes(reads);
    expect(api.connectSpotify).not.toHaveBeenCalled();
  });

  it("keeps the Spotify media surface active across playback snapshot renders", async () => {
    const { api, emitNavigate, emitSnapshot } = installNavigationApi();
    const runtime = spotifyRuntimeSnapshot({
      state: "connected",
      clientIdConfigured: true,
      account: { id: "owner", displayName: "Quincy" },
      updatedAt: "2026-09-02T16:30:00.000Z"
    });
    vi.mocked(api.getSpotifyConnection).mockResolvedValue(runtime);
    render(<App />);

    act(() => emitNavigate("media"));
    expect(await screen.findByRole("heading", { name: "Media" })).toBeVisible();
    vi.mocked(api.setSpotifySurface).mockClear();

    await act(async () => {
      emitSnapshot(wallSnapshot({
        activeRoute: "media",
        media: runtime.media,
        connections: {
          ...wallSnapshot().connections,
          spotify: { state: "live", updatedAt: "2026-09-02T16:30:01.000Z" }
        }
      }));
      await Promise.resolve();
    });

    expect(api.setSpotifySurface).not.toHaveBeenCalled();
  });

  it("reconciles Spotify devices and selected device from app snapshots", async () => {
    const { api, emitNavigate, emitSnapshot } = installNavigationApi();
    const oldDevice = { id: "old", name: "Office", available: true, active: true, kind: "computer" as const, restricted: false, supportsVolume: true, volumePercent: 40 };
    const runtime = spotifyRuntimeSnapshot({
      state: "connected",
      clientIdConfigured: true,
      account: { id: "owner", displayName: "Quincy" },
      updatedAt: "2026-09-02T16:30:00.000Z"
    });
    runtime.devices = [oldDevice];
    runtime.media = { ...runtime.media, devices: [oldDevice], selectedDevice: oldDevice };
    vi.mocked(api.getSpotifyConnection).mockResolvedValue(runtime);
    render(<App />);

    act(() => emitNavigate("media"));
    expect((await screen.findAllByText("Office")).length).toBeGreaterThan(0);

    const bedroom = { id: "bedroom", name: "Bedroom", available: true, active: true, restricted: false, supportsVolume: true };
    act(() => emitSnapshot(wallSnapshot({
      activeRoute: "media",
      media: { ...wallSnapshot().media, devices: [bedroom], selectedDevice: bedroom, volumePercent: 33 },
      connections: { ...wallSnapshot().connections, spotify: { state: "live", updatedAt: "2026-09-02T16:30:01.000Z" } }
    })));

    expect(screen.getAllByText("Bedroom").length).toBeGreaterThan(0);
    expect(screen.queryByText("Office")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Bedroomother/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("launches the Spotify desktop protocol only after its explicit Media action", async () => {
    const { api, emitNavigate } = installNavigationApi();
    const device = { id: "speaker", name: "Kitchen", available: true, active: true, kind: "speaker" as const, restricted: false, supportsVolume: true, volumePercent: 42 };
    const runtime = spotifyRuntimeSnapshot({
      state: "connected",
      clientIdConfigured: true,
      account: { id: "owner", displayName: "Quincy" },
      updatedAt: "2026-09-02T16:30:00.000Z"
    });
    runtime.devices = [device];
    runtime.media = { ...runtime.media, devices: [device], selectedDevice: device };
    vi.mocked(api.getSpotifyConnection).mockResolvedValue(runtime);
    render(<App />);

    act(() => emitNavigate("media"));
    expect(await screen.findByRole("heading", { name: "Media" })).toBeVisible();
    expect(api.launchApplication).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Open in Spotify" }));
    await waitFor(() => expect(api.launchApplication).toHaveBeenCalledWith("spotify-desktop"));
  });

  it("loads Hue only when Settings or Home opens and never starts discovery on mount", async () => {
    const { api, emitNavigate } = installNavigationApi();
    const user = userEvent.setup();
    render(<App />);

    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledTimes(1));
    expect(api.getHueConnection).not.toHaveBeenCalled();
    expect(api.discoverHueBridges).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Settings" }));
    await waitFor(() => expect(api.getHueConnection).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("heading", { name: "Philips Hue" })).toBeVisible();

    act(() => emitNavigate("home-control"));
    await waitFor(() => expect(api.getHueConnection).toHaveBeenCalledTimes(2));
    expect(api.discoverHueBridges).not.toHaveBeenCalled();
  });

  it("reloads Hue state after failed rediscovery so manual IP recovery is reachable", async () => {
    const { api } = installNavigationApi();
    const user = userEvent.setup();
    const bridge = { id: "bridge-one", name: "Kitchen Bridge", address: "192.168.1.20", port: 443 };
    vi.mocked(api.getHueConnection)
      .mockResolvedValueOnce(hueRuntimeSnapshot({ connection: {
        state: "error", bridge, candidates: [bridge], linkButtonDeadline: null,
        message: "Pairing failed.", updatedAt: "2026-09-02T18:00:00.000Z"
      } }))
      .mockResolvedValue(hueRuntimeSnapshot({ connection: {
        state: "error", bridge: null, candidates: [], linkButtonDeadline: null,
        message: "Hue discovery failed.", updatedAt: "2026-09-02T18:01:00.000Z"
      } }));
    vi.mocked(api.discoverHueBridges).mockRejectedValueOnce(new Error("Discovery failed"))
      .mockResolvedValue(hueRuntimeSnapshot({ connection: {
        state: "unconfigured", bridge: null, candidates: [bridge], linkButtonDeadline: null,
        message: null, updatedAt: "2026-09-02T18:02:00.000Z"
      } }));
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Settings" }));
    await user.click(await screen.findByRole("button", { name: "Find bridges again" }));
    const address = await screen.findByRole("textbox", { name: "Bridge IP address" });
    expect(screen.queryByRole("button", { name: "Retry pairing" })).not.toBeInTheDocument();
    expect(screen.getByText("Hue bridges could not be found. Check your network and try again.")).toBeVisible();
    await user.type(address, "192.168.1.20");
    await user.click(screen.getByRole("button", { name: "Use this address" }));
    expect(await screen.findByRole("button", { name: "Continue with Kitchen Bridge" })).toBeEnabled();
    expect(api.discoverHueBridges).toHaveBeenLastCalledWith({ manualAddress: "192.168.1.20" });
    expect(api.pairHueBridge).not.toHaveBeenCalled();
  });

  it("uses Hue action results immediately and app snapshots as smart-home authority", async () => {
    const { api, emitSnapshot } = installNavigationApi();
    const user = userEvent.setup();
    const bridge = { id: "bridge-one", name: "Kitchen Bridge", address: "192.168.1.20", port: 443 };
    vi.mocked(api.discoverHueBridges).mockResolvedValue(hueRuntimeSnapshot({
      connection: { state: "unconfigured", bridge: null, candidates: [bridge], linkButtonDeadline: null, message: null, updatedAt: "2026-09-02T18:00:00.000Z" }
    }));
    vi.mocked(api.pairHueBridge).mockResolvedValue(hueRuntimeSnapshot({
      connection: { state: "connected", bridge, candidates: [], linkButtonDeadline: null, message: null, updatedAt: "2026-09-02T18:01:00.000Z" },
      smartHome: {
        bridges: [{ id: bridge.id, name: bridge.name, reachable: true }],
        rooms: [{ id: "room-one", name: "Kitchen", lightIds: ["light-one"] }],
        zones: [],
        lights: [{ id: "light-one", name: "Pendant", reachable: true, on: false, brightnessPercent: 45 }],
        scenes: [],
        recentCommands: []
      }
    }));
    render(<App />);

    await user.click(await screen.findByRole("button", { name: "Settings" }));
    await user.click(await screen.findByRole("button", { name: "Find bridges" }));
    await user.click(await screen.findByRole("button", { name: "Continue with Kitchen Bridge" }));
    expect(await screen.findByText("1 light")).toBeVisible();
    expect(api.pairHueBridge).toHaveBeenCalledWith({ bridgeId: "bridge-one" });

    const authoritativeSmartHome: WallTouchSnapshot["smartHome"] = {
      bridges: [{ id: bridge.id, name: bridge.name, reachable: true }],
      rooms: [{ id: "room-one", name: "Kitchen", lightIds: ["light-one", "light-two"] }],
      zones: [],
      lights: [
        { id: "light-one", name: "Pendant", reachable: true, on: true, brightnessPercent: 65 },
        { id: "light-two", name: "Counter", reachable: true, on: true, brightnessPercent: 55 }
      ],
      scenes: [],
      recentCommands: []
    };
    const current = wallSnapshot();
    act(() => emitSnapshot(wallSnapshot({
      activeRoute: "settings",
      smartHome: authoritativeSmartHome,
      connections: { ...current.connections, hue: { state: "live", updatedAt: "2026-09-02T18:02:00.000Z" } }
    })));

    expect(await screen.findByText("2 lights")).toBeVisible();
    expect(screen.getByText("2 on")).toBeVisible();

    act(() => emitSnapshot(wallSnapshot({
      activeRoute: "settings",
      smartHome: authoritativeSmartHome,
      connections: { ...current.connections, hue: { state: "offline", updatedAt: "2026-09-02T18:03:00.000Z", message: "Cached Hue data is shown." } }
    })));
    expect(await screen.findByText("Offline")).toBeVisible();
    expect(screen.getByText("Cached Hue data is shown.")).toBeVisible();
  });

  it("routes native Home controls through the semantic Hue command boundary", async () => {
    const { api, emitNavigate } = installNavigationApi();
    const connected = hueRuntimeSnapshot({
      connection: { state: "connected", bridge: { id: "bridge", name: "Bridge", address: "192.168.1.20", port: 443 }, candidates: [], linkButtonDeadline: null, message: null, updatedAt: "2026-09-02T18:00:00.000Z" },
      smartHome: {
        bridges: [{ id: "bridge", name: "Bridge", reachable: true }],
        rooms: [{ id: "room", name: "Kitchen", lightIds: ["light"], reachable: true, on: false, brightnessPercent: 45, groupedLightId: "grouped" }],
        zones: [],
        lights: [{ id: "light", name: "Pendant", reachable: true, on: false, brightnessPercent: 45 }],
        scenes: [],
        recentCommands: []
      }
    });
    vi.mocked(api.getHueConnection).mockResolvedValue(connected);
    vi.mocked(api.sendHueCommand).mockResolvedValue({
      ...connected,
      smartHome: {
        ...connected.smartHome,
        lights: [{ id: "light", name: "Pendant", reachable: true, on: true, brightnessPercent: 45 }],
        recentCommands: [{ id: "command", summary: "Pendant on", status: "succeeded", issuedAt: "2026-09-02T18:01:00.000Z" }]
      }
    });
    render(<App />);

    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledOnce());
    act(() => emitNavigate("home-control"));
    fireEvent.click(await screen.findByRole("button", { name: "Turn Pendant on" }));

    expect(api.sendHueCommand).toHaveBeenCalledOnce();
    expect(api.sendHueCommand).toHaveBeenCalledWith({ kind: "set-light", lightId: "light", on: true });
    expect(await screen.findByText("On · 45%")).toBeVisible();
    expect(screen.getByText("Pendant on · succeeded")).toBeVisible();
  });

  it("routes the Today Hue favorite through activate-scene without opening another route", async () => {
    buildProfileState.value = "qualification";
    const { api } = installNavigationApi();
    const current = wallSnapshot();
    vi.mocked(api.getSnapshot).mockResolvedValue(wallSnapshot({
      smartHome: {
        bridges: [{ id: "bridge", name: "Bridge", reachable: true }], rooms: [], zones: [], lights: [],
        scenes: [{ id: "scene-evening", name: "Evening glow", roomId: null, groupId: null, groupKind: null }], recentCommands: []
      },
      connections: { ...current.connections, hue: { state: "live", updatedAt: "2026-09-02T18:00:00.000Z" } }
    }));
    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "Activate favorite Evening glow" }));

    expect(api.sendHueCommand).toHaveBeenCalledOnce();
    expect(api.sendHueCommand).toHaveBeenCalledWith({ kind: "activate-scene", sceneId: "scene-evening" });
    expect(document.querySelector("[data-active-module='today']")).toBeInTheDocument();
  });

  it("keeps Board open when its initial refresh publishes the previous Today route", async () => {
    buildProfileState.value = "production";
    const { api, emitSnapshot } = installNavigationApi();
    vi.mocked(api.getBoard).mockImplementationOnce(async () => {
      emitSnapshot(wallSnapshot());
      return wallSnapshot().board;
    });
    render(<App />);
    fireEvent.click(within(await screen.findByRole("navigation", { name: "WallTouch apps" })).getByRole("button", { name: "Board" }), { detail: 0 });
    await waitFor(() => expect(api.navigate).toHaveBeenCalledWith("board"));
    expect(api.flushBoard).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Board" })).toBeVisible();

    // A later authoritative Home snapshot still saves the Board and returns Home.
    act(() => emitSnapshot(wallSnapshot({ activeRoute: "board" })));
    act(() => emitSnapshot(wallSnapshot()));
    await waitFor(() => expect(document.querySelector('[data-active-module="today"]')).toBeInTheDocument());
    expect(api.flushBoard).toHaveBeenCalledOnce();
  });

  it("honors a main-process Home command while a local Board navigation is pending", async () => {
    buildProfileState.value = "production";
    const { api, emitNavigate } = installNavigationApi();
    let finishNavigation!: () => void;
    vi.mocked(api.navigate).mockImplementationOnce(() => new Promise<void>((resolve) => { finishNavigation = resolve; }));
    render(<App />);
    fireEvent.click(within(await screen.findByRole("navigation", { name: "WallTouch apps" })).getByRole("button", { name: "Board" }), { detail: 0 });
    await waitFor(() => expect(api.navigate).toHaveBeenCalledWith("board"));
    expect(screen.getByRole("heading", { name: "Board" })).toBeVisible();
    act(() => emitNavigate("today"));
    await waitFor(() => expect(document.querySelector('[data-active-module="today"]')).toBeInTheDocument());
    expect(api.flushBoard).toHaveBeenCalledOnce();
    await act(async () => finishNavigation());
  });

  it("waits for the navigation event when IPC resolves before a queued Today snapshot", async () => {
    buildProfileState.value = "production";
    const { api, emitNavigate, emitSnapshot } = installNavigationApi();
    vi.mocked(api.navigate).mockResolvedValueOnce(undefined);
    render(<App />);
    fireEvent.click(within(await screen.findByRole("navigation", { name: "WallTouch apps" })).getByRole("button", { name: "Board" }), { detail: 0 });
    await waitFor(() => expect(api.navigate).toHaveBeenCalledWith("board"));
    // The IPC reply is delivered before the already queued snapshot and route events.
    await act(async () => { await vi.mocked(api.navigate).mock.results[0]!.value; });
    await act(async () => {
      emitSnapshot(wallSnapshot());
      emitNavigate("board");
      emitSnapshot(wallSnapshot({ activeRoute: "board" }));
    });
    expect(api.flushBoard).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Board" })).toBeVisible();

    act(() => emitSnapshot(wallSnapshot()));
    await waitFor(() => expect(document.querySelector('[data-active-module="today"]')).toBeInTheDocument());
    expect(api.flushBoard).toHaveBeenCalledOnce();
  });

  it.each(["studio", "playhouse"] as const)("expands %s into its saved drawing instead of the default Board page", async theme => {
    buildProfileState.value = "production";
    const { api } = installNavigationApi();
    const saved = wallSnapshot().board;
    const timestamp = "2026-09-15T16:00:00Z";
    saved.document.pages.push({ id: "page-studio-home-v1", title: "Studio", createdAt: timestamp, updatedAt: timestamp });
    saved.document.items.push({ id: "item-studio-home-v1", pageId: "page-studio-home-v1", kind: "drawing-region", sceneId: "scene-studio-home-v1", rect: { x: 36, y: 36, width: 760, height: 900 }, zIndex: 1, createdAt: timestamp, updatedAt: timestamp });
    vi.mocked(api.getSnapshot).mockResolvedValue(wallSnapshot({ settings: { ...defaultSettings, visualTheme: theme } }));
    vi.mocked(api.getBoard).mockResolvedValue(saved);
    vi.mocked(api.getBoardScene).mockReturnValue(new Promise(() => undefined));
    render(<App />);
    const expand = await screen.findByRole("button", { name: "Open full Board" });
    await waitFor(() => expect(api.getBoardScene).toHaveBeenCalledWith("scene-studio-home-v1"));
    vi.mocked(api.getBoardScene).mockClear();
    fireEvent.click(expand);
    await waitFor(() => expect(document.querySelector('[data-active-module="board"]')).toBeInTheDocument());
    await waitFor(() => expect(api.getBoardScene).toHaveBeenCalledWith("scene-studio-home-v1"));
  });

  it.each(["dock navigation", "native navigation", "provider return", "native close"] as const)("protects retained Studio note drafts during %s and permits retry", async path => {
    buildProfileState.value = "production";
    const { api, emitNavigate, emitPrepare, emitClose } = installNavigationApi();
    render(<App />);
    await waitFor(() => expect(document.querySelector('[data-active-module="today"]')).toBeInTheDocument());
    const session = studioBoardSession(api);
    const release = retainStudioBoardSession(api, session);
    session.setDraft("Keep this unfinished note");
    const leave = () => {
      if (path === "dock navigation") fireEvent.click(within(screen.getByRole("navigation", { name: "WallTouch apps" })).getByRole("button", { name: "Apps" }));
      else if (path === "native navigation") emitNavigate("apps");
      else if (path === "provider return") emitPrepare({ generation: 71, kind: "provider-return", moduleId: "apps", private: false });
      else emitClose("studio-close");
    };
    try {
      await act(async () => leave());
      await waitFor(() => expect(screen.getByText(/still open because.*changes could not be saved/)).toBeVisible());
      expect(document.querySelector('[data-active-module="today"]')).toBeInTheDocument();
      if (path === "native close") expect(api.respondToCloseRequest).toHaveBeenCalledWith({ requestId: "studio-close", saved: false });
      session.setDraft(null);
      await act(async () => leave());
      if (path === "native close") await waitFor(() => expect(api.respondToCloseRequest).toHaveBeenCalledWith({ requestId: "studio-close", saved: true }));
      else await waitFor(() => expect(document.querySelector('[data-active-module="apps"]')).toBeInTheDocument());
    } finally { session.setDraft(null); release(); }
  });

  it("native close succeeds from a non-Board route without a Board save handler", async () => {
    const { api, emitClose } = installNavigationApi();
    render(<App />);
    await waitFor(() => expect(api.onCloseRequested).toHaveBeenCalledOnce());
    await act(async () => emitClose("non-board"));
    expect(api.respondToCloseRequest).toHaveBeenCalledWith({ requestId: "non-board", saved: true });
    expect(api.flushBoard).not.toHaveBeenCalled();
  });

  it("native close waits for the real Board save barrier before acknowledging", async () => {
    buildProfileState.value = "production";
    const { api, emitNavigate, emitClose } = installNavigationApi();
    let finish!: (result: Awaited<ReturnType<ShellApi["flushBoard"]>>) => void;
    vi.mocked(api.flushBoard).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    render(<App />);
    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledOnce());
    act(() => emitNavigate("board"));
    expect(await screen.findByRole("heading", { name: "Board" })).toBeVisible();
    act(() => emitClose("board-close"));
    await waitFor(() => expect(api.flushBoard).toHaveBeenCalledOnce());
    expect(document.body.inert).toBe(true);
    expect(api.respondToCloseRequest).not.toHaveBeenCalled();
    await act(async () => finish({ status: "flushed", snapshot: wallSnapshot().board }));
    expect(api.respondToCloseRequest).toHaveBeenCalledWith({ requestId: "board-close", saved: true });
  });

  it("native close cancellation unlocks the real Board and ignores a timed-out save completion", async () => {
    buildProfileState.value = "production";
    const { api, emitNavigate, emitClose, emitCloseCancelled } = installNavigationApi();
    let finish!: (result: Awaited<ReturnType<ShellApi["flushBoard"]>>) => void;
    vi.mocked(api.flushBoard).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    render(<App />);
    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledOnce());
    act(() => emitNavigate("board"));
    expect(await screen.findByRole("heading", { name: "Board" })).toBeVisible();
    act(() => emitClose("timeout-close"));
    await waitFor(() => expect(api.flushBoard).toHaveBeenCalledOnce());
    expect(document.body.inert).toBe(true);
    expect(document.querySelector(".board-view")).toHaveAttribute("inert");
    act(() => emitCloseCancelled("timeout-close"));
    expect(Boolean(document.body.inert)).toBe(false);
    expect(document.querySelector(".board-view")).not.toHaveAttribute("inert");
    await act(async () => finish({ status: "flushed", snapshot: wallSnapshot().board }));
    expect(api.respondToCloseRequest).not.toHaveBeenCalled();
  });

  it("native close leaves failed Board saves editable and available for retry", async () => {
    buildProfileState.value = "production";
    const { api, emitNavigate, emitClose } = installNavigationApi();
    vi.mocked(api.flushBoard).mockRejectedValueOnce(new Error("Storage unavailable"));
    render(<App />);
    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledOnce());
    act(() => emitNavigate("board"));
    expect(await screen.findByRole("heading", { name: "Board" })).toBeVisible();
    await act(async () => emitClose("failed-close"));
    await waitFor(() => expect(api.respondToCloseRequest).toHaveBeenCalledWith({ requestId: "failed-close", saved: false }));
    expect(Boolean(document.body.inert)).toBe(false);
    expect(screen.getByRole("heading", { name: "Board" })).toBeVisible();
    expect(await screen.findByText("WallTouch is still open because your Board changes could not be saved. Retry saving before closing.")).toBeVisible();
    await act(async () => emitClose("retry-close"));
    await waitFor(() => expect(api.respondToCloseRequest).toHaveBeenCalledWith({ requestId: "retry-close", saved: true }));
  });

  it("Board route renders the real themed Board, subscribes to live snapshots, and flushes before leaving", async () => {
    buildProfileState.value = "production";
    const { api, emitNavigate, emitBoard } = installNavigationApi();
    render(<App />);
    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledOnce());

    act(() => emitNavigate("board"));
    expect(await screen.findByRole("heading", { name: "Board" })).toBeVisible();
    expect(document.querySelector('[data-route-surface="board"]')).toBeInTheDocument();
    await waitFor(() => expect(api.getBoard).toHaveBeenCalledOnce());

    const liveBoard: BoardSnapshot = {
      document: {
        version: 1,
        pages: [{ id: "page-live", title: "Live household", createdAt: "2026-09-03T07:00:00.000Z", updatedAt: "2026-09-03T07:00:00.000Z" }],
        items: []
      },
      dirty: false,
      recovery: "none"
    };
    act(() => emitBoard(liveBoard));
    expect(await screen.findByRole("button", { name: "Live household" })).toBeVisible();

    fireEvent.click(within(screen.getByRole("navigation", { name: "WallTouch apps" })).getByRole("button", { name: "Home" }), { detail: 0 });
    await waitFor(() => expect(api.flushBoard).toHaveBeenCalledOnce());
    expect(api.launchApplication).not.toHaveBeenCalled();
  });

  it.each(["dock", "main event", "snapshot", "provider return"] as const)("keeps Board visible after a failed save through %s navigation, then allows retry", async (path) => {
    buildProfileState.value = "production";
    const { api, emitNavigate, emitSnapshot, emitPrepare } = installNavigationApi();
    if (path === "dock") vi.mocked(api.flushBoard).mockRejectedValueOnce(new Error("Storage unavailable"));
    else vi.mocked(api.flushBoard).mockResolvedValueOnce({ status: "rejected", reason: "write-failed", snapshot: wallSnapshot().board });
    render(<App />);
    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledOnce());
    act(() => emitNavigate("board"));
    expect(await screen.findByRole("heading", { name: "Board" })).toBeVisible();
    const leave = (): void => {
      if (path === "main event") act(() => emitNavigate("today"));
      else if (path === "snapshot") act(() => emitSnapshot(wallSnapshot()));
      else if (path === "provider return") act(() => emitPrepare({ generation: 8, kind: "provider-return", moduleId: "today", private: false }));
      else fireEvent.click(within(screen.getByRole("navigation", { name: "WallTouch apps" })).getByRole("button", { name: "Home" }), { detail: 0 });
    };
    leave();
    expect(await screen.findByText("Board is still open because your changes could not be saved. Retry saving before leaving.")).toBeVisible();
    expect(screen.getByRole("heading", { name: "Board" })).toBeVisible();
    expect(api.navigate).not.toHaveBeenCalled();
    leave();
    await waitFor(() => expect(document.querySelector('[data-active-module="today"]')).toBeInTheDocument());
    expect(screen.queryByText("Board is still open because your changes could not be saved. Retry saving before leaving.")).not.toBeInTheDocument();
  });

  it("Board route never launches an external app during refresh failure or recovery restore", async () => {
    buildProfileState.value = "production";
    const { api, emitNavigate, emitBoard } = installNavigationApi();
    vi.mocked(api.getBoard).mockRejectedValueOnce(new Error("temporarily unavailable"));
    render(<App />);
    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledOnce());

    act(() => emitNavigate("board"));
    expect(await screen.findByRole("heading", { name: "Board" })).toBeVisible();
    await waitFor(() => expect(api.getBoard).toHaveBeenCalledOnce());
    expect(api.launchApplication).not.toHaveBeenCalled();

    act(() => emitBoard({ ...wallSnapshot().board, dirty: true, recovery: "error" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("recovery");
    expect(screen.getByRole("button", { name: "Retry save" })).toBeVisible();
    expect(api.launchApplication).not.toHaveBeenCalled();
  });

  it("Board loads full task pickers and runs pinned Hue and Spotify actions inside WallTouch", async () => {
    buildProfileState.value = "production";
    const { api, emitNavigate } = installNavigationApi();
    const timestamp = "2026-09-03T07:00:00.000Z";
    const base = { pageId: "page-default", rect: { x: 20, y: 20, width: 360, height: 240 }, zIndex: 1, createdAt: timestamp, updatedAt: timestamp };
    const board: BoardSnapshot = {
      document: {
        version: 1,
        pages: [{ id: "page-default", title: "Board", createdAt: timestamp, updatedAt: timestamp }],
        items: [
          { ...base, id: "hue-pin", kind: "hue-scene", reference: { kind: "hue-scene", id: "scene-dinner" } },
          { ...base, id: "spotify-pin", kind: "spotify-shortcut", reference: { kind: "spotify-shortcut", id: "playlist-jazz" }, zIndex: 2 }
        ]
      },
      dirty: false,
      recovery: "none",
      resolvedItems: [
        { itemId: "hue-pin", kind: "hue-scene", status: "available", title: "Dinner glow", detail: "Kitchen" },
        { itemId: "spotify-pin", kind: "spotify-shortcut", status: "available", title: "Evening jazz", detail: "Playlist" }
      ]
    };
    const smartHome = {
      bridges: [{ id: "bridge", name: "Bridge", reachable: true }], rooms: [], zones: [], lights: [],
      scenes: [{ id: "scene-dinner", name: "Dinner glow", roomId: null, groupId: null, groupKind: null }], recentCommands: []
    };
    const hue = hueRuntimeSnapshot({
      connection: { state: "connected", bridge: { id: "bridge", name: "Bridge", address: "192.168.1.2", port: 443 }, candidates: [], linkButtonDeadline: null, message: null, updatedAt: timestamp },
      smartHome
    });
    const spotifyBase = spotifyRuntimeSnapshot({ state: "connected", clientIdConfigured: true, account: { id: "account", displayName: "Family" }, updatedAt: timestamp });
    const spotify: SpotifyRuntimeSnapshot = {
      ...spotifyBase,
      media: {
        ...spotifyBase.media,
        selectedDevice: { id: "device", name: "Kitchen speaker", available: true, active: true, restricted: false, supportsVolume: true, kind: "speaker", volumePercent: 40 }
      },
      devices: [{ id: "device", name: "Kitchen speaker", available: true, active: true, restricted: false, supportsVolume: true, kind: "speaker", volumePercent: 40 }],
      playlists: [{ id: "playlist-jazz", uri: `spotify:playlist:${"a".repeat(22)}`, title: "Evening jazz", subtitle: "Playlist", artworkUrl: null, itemCount: 12 }]
    };
    vi.mocked(api.getSnapshot).mockResolvedValueOnce(wallSnapshot({ board, smartHome }));
    vi.mocked(api.getBoard).mockResolvedValue(board);
    vi.mocked(api.getHueConnection).mockResolvedValue(hue);
    vi.mocked(api.sendHueCommand).mockResolvedValue(hue);
    vi.mocked(api.getSpotifyConnection).mockResolvedValue(spotify);
    const inactiveSpotify: SpotifyRuntimeSnapshot = {
      ...spotify,
      media: {
        ...spotify.media,
        selectedDevice: { ...spotify.media.selectedDevice!, active: false }
      },
      devices: spotify.devices.map((device) => ({ ...device, active: false }))
    };
    vi.mocked(api.sendSpotifyCommand).mockResolvedValue(inactiveSpotify);
    vi.mocked(api.getTasksDetail).mockImplementation(async (request) => ({
      generatedAt: timestamp,
      tasks: request.mode === "tasks" ? Array.from({ length: 10 }, (_, index) => ({
        id: `task-${index + 1}`, source: "local" as const, taskListId: "local-inbox", taskListLabel: "Inbox", title: `Board task ${index + 1}`,
        notes: "", dueDate: null, completed: false, important: false, canEdit: true, canDelete: true, canReorder: true, syncState: "local" as const
      })) : [],
      reminders: [], taskLists: [], checklists: [], checklistItems: [], total: request.mode === "tasks" ? 10 : 0
    }));
    render(<App />);
    await waitFor(() => expect(api.getSnapshot).toHaveBeenCalledOnce());

    act(() => emitNavigate("board"));
    expect(await screen.findByRole("heading", { name: "Board" })).toBeVisible();
    await waitFor(() => expect(api.getTasksDetail).toHaveBeenCalledWith({ mode: "tasks", offset: 0, limit: 100 }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Activate Dinner glow" }), { detail: 0 });
      await Promise.resolve();
    });
    await waitFor(() => expect(api.sendHueCommand).toHaveBeenCalledWith({ kind: "activate-scene", sceneId: "scene-dinner" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Play Evening jazz" })).toBeEnabled());
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Play Evening jazz" }), { detail: 0 });
      await Promise.resolve();
    });
    await waitFor(() => expect(api.sendSpotifyCommand).toHaveBeenCalledWith({ kind: "play", contextUri: `spotify:playlist:${"a".repeat(22)}` }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Play Evening jazz" })).toBeDisabled());

    vi.mocked(api.getSpotifyConnection).mockResolvedValue(spotify);
    act(() => emitNavigate("today"));
    await waitFor(() => expect(document.querySelector("main.shell")).toHaveAttribute("data-active-module", "today"));
    act(() => emitNavigate("board"));
    expect(await screen.findByRole("heading", { name: "Board" })).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Play Evening jazz" })).toBeEnabled());

    const unavailableSpotify: SpotifyRuntimeSnapshot = {
      ...spotify,
      media: {
        ...spotify.media,
        selectedDevice: { ...spotify.media.selectedDevice!, available: false }
      },
      devices: spotify.devices.map((device) => ({ ...device, available: false }))
    };
    vi.mocked(api.getSpotifyConnection).mockResolvedValue(unavailableSpotify);
    act(() => emitNavigate("today"));
    await waitFor(() => expect(document.querySelector("main.shell")).toHaveAttribute("data-active-module", "today"));
    act(() => emitNavigate("board"));
    expect(await screen.findByRole("heading", { name: "Board" })).toBeVisible();
    await waitFor(() => expect(screen.getByRole("button", { name: "Play Evening jazz" })).toBeDisabled());
    for (const name of ["Add to Board", "Pin existing", "Task", "Board task 10"]) {
      await act(async () => {
        fireEvent.click(await screen.findByRole("button", { name }), { detail: 0 });
        await Promise.resolve();
      });
    }
    expect(api.launchApplication).not.toHaveBeenCalled();
  });
});
