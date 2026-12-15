import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultSettings, type HomeLayoutState, type ModuleId, type ShellApi, type WallTouchSnapshot } from "../../../shared/contracts";
import { canonicalHomeLayout } from "../../../shared/homeLayout";
import { createProvisioningState } from "../../../shared/provisioning";
import type { ProviderTransitionPrepare } from "../../../shared/transitionContracts";
import { themeManifestSchema } from "../../../shared/themeManifest";
import { TransitionCoordinator } from "../../shared/interaction/TransitionCoordinator";
import compositionJson from "../../assets/themes/composition.json";
import manifestJson from "../../assets/themes/manifest.json";
import { App } from "../App";
import type { ThemeAssetHandle, ThemeAssetLoaderLike } from "./themeAssetLoader";
import { parseRuntimeThemeComposition } from "./runtimeThemeComposition";

const buildProfileState = vi.hoisted(() => ({ value: "qualification" }));
const runtimeManifest = themeManifestSchema.parse(manifestJson);
const runtimeComposition = parseRuntimeThemeComposition(compositionJson, runtimeManifest.assets);
vi.mock("../../../shared/buildProfile", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../../shared/buildProfile")>();
  return { ...actual, get buildProfile() { return buildProfileState.value; } };
});

interface AppEvents {
  emitSnapshot(snapshot: WallTouchSnapshot): void;
  emitPrepare(request: ProviderTransitionPrepare): void;
  emitCancellation(reason: "lock" | "suspend" | "renderer-loss"): void;
  api: ShellApi;
}

function appSnapshot(activeRoute: ModuleId = "today", recovery: WallTouchSnapshot["recovery"] = "none"): WallTouchSnapshot {
  return {
    version: 1,
    settings: defaultSettings,
    online: true,
    activeRoute,
    recovery,
    services: { displayWatcher: "ok", audioHost: "ok" },
    today: { generatedAt: "2026-09-01T16:30:00.000Z", locale: "en-US", timeZone: "America/Los_Angeles", weather: null, calendar: [], tasks: [], reminders: [], headlines: [], portfolio: null, photo: null, recipe: null, household: { summary: "No household activity", peopleHome: 0, lightsOn: 0 } },
    smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] },
    media: { currentItem: null, playbackState: "stopped", progressSeconds: 0, volumePercent: 0, queuePreview: [], selectedDevice: null, savedContent: [] },
    board: { document: { version: 1, pages: [{ id: "page-default", title: "Board", createdAt: "2026-09-01T16:30:00.000Z", updatedAt: "2026-09-01T16:30:00.000Z" }], items: [] }, dirty: false, recovery: "none" }, applications: { applications: [] },
    connections: { weather: disconnected(), news: disconnected(), calendar: disconnected(), tasks: disconnected(), portfolio: disconnected(), photos: disconnected(), hue: disconnected(), spotify: disconnected() }
  };
}

function disconnected() { return { state: "disconnected" as const, updatedAt: null }; }

function installAppApi(initial = appSnapshot()): AppEvents {
  let snapshotListener: ((snapshot: WallTouchSnapshot) => void) | undefined;
  let prepareListener: ((request: ProviderTransitionPrepare) => void) | undefined;
  const cancellationListeners = new Set<(event: { reason: "lock" | "suspend" | "renderer-loss" }) => void>();
  const homeLayoutState: HomeLayoutState = { layout: canonicalHomeLayout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" };
  const api = {
    getSnapshot: vi.fn(async () => initial),
    getHomeLayout: vi.fn(async () => ({ status: "ok", state: homeLayoutState })),
    getDisplayMetrics: vi.fn(async () => ({ displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 2560 }, layoutVersion: 1 })),
    getProvisioning: vi.fn(async () => ({ ...createProvisioningState("0.4.0", "2026-08-31T12:00:00.000Z"), resumeStepId: null, ready: true })),
    getNews: vi.fn(async () => ({ items: [], updatedAt: null, stale: false })),
    listPhotos: vi.fn(async () => []),
    listRecipes: vi.fn(async () => [{ id: "recipe-one", title: "Soup", description: "Warm", minutes: 20, servings: 2, ingredients: ["stock"], steps: ["simmer"], sourceUrl: "", updatedAt: "2026-09-01T00:00:00.000Z" }]),
    navigate: vi.fn(async () => undefined),
    activity: vi.fn(),
    updateSettings: vi.fn(async (patch) => ({ ...initial.settings, ...patch })),
    acknowledgeProviderTransition: vi.fn(async () => undefined),
    requestAudioFeedback: vi.fn(async () => undefined),
    setSpotifySurface: vi.fn(async () => undefined),
    onNavigate: vi.fn(() => () => undefined),
    onSnapshot: vi.fn((callback) => { snapshotListener = callback; return () => undefined; }),
    onDisplayMetrics: vi.fn(() => () => undefined),
    onProviderTransitionPrepare: vi.fn((callback) => { prepareListener = callback; return () => undefined; }),
    onInteractionCancellation: vi.fn((callback) => { cancellationListeners.add(callback); return () => cancellationListeners.delete(callback); }),
    previewHomeLayout: vi.fn(), commitHomeLayout: vi.fn(), undoHomeLayout: vi.fn(), resetHomeLayout: vi.fn()
  } as unknown as ShellApi;
  window.wallTouch = api;
  return {
    api,
    emitSnapshot: (snapshot) => snapshotListener?.(snapshot),
    emitPrepare: (request) => prepareListener?.(request),
    emitCancellation: (reason) => cancellationListeners.forEach((listener) => listener({ reason }))
  };
}

function candidateHandle(theme: ThemeAssetHandle["theme"]): ThemeAssetHandle {
  const assets = runtimeManifest.assets.filter((asset) => asset.themeId === theme);
  return {
    theme,
    decodedBytes: assets.reduce((total, asset) => total + asset.decodedBytes, 0),
    sources: assets.map((asset) => asset.relativePath),
    surfaces: assets.map((asset) => ({ id: asset.id, role: asset.role, sha256: asset.sha256, width: asset.width, height: asset.height, kind: "image" as const, image: document.createElement("img") })),
    released: false,
    release: vi.fn()
  };
}

describe("proof transition sequencing", () => {
  it("prepares provider return before route commit", async () => {
    const order: string[] = [];
    let timer: (() => void) | undefined;
    const coordinator = new TransitionCoordinator({ requestFrame: (callback) => { callback(0); return 1; }, cancelFrame: vi.fn(), setTimer: (callback, delayMs) => { expect(delayMs).toBe(180); timer = callback; return 2; }, clearTimer: vi.fn() });
    const transition = coordinator.transition({ kind: "provider", conceal: () => order.push("provider prepared"), frame: () => order.push("transition composition"), commit: () => order.push("route committed") });
    expect(order).toEqual(["provider prepared", "transition composition"]);
    timer?.();
    await expect(transition).resolves.toEqual({ status: "completed" });
    expect(order).toEqual(["provider prepared", "transition composition", "route committed"]);
  });

  it("prepares theme switch route before composition commit", async () => {
    const order: string[] = [];
    let timer: (() => void) | undefined;
    const coordinator = new TransitionCoordinator({ requestFrame: (callback) => { callback(0); return 1; }, cancelFrame: vi.fn(), setTimer: (callback, delayMs) => { expect(delayMs).toBe(180); timer = callback; return 2; }, clearTimer: vi.fn() });
    const transition = coordinator.transition({ kind: "route", conceal: () => order.push("route prepared"), frame: () => order.push("transition composition"), commit: () => order.push("composition committed") });
    expect(order).toEqual(["route prepared", "transition composition"]);
    timer?.();
    await expect(transition).resolves.toEqual({ status: "completed" });
    expect(order).toEqual(["route prepared", "transition composition", "composition committed"]);
  });

  it.each(["suspend", "renderer-loss"] as const)("never commits after %s cancellation", async (reason) => {
    const commit = vi.fn();
    const coordinator = new TransitionCoordinator({ requestFrame: vi.fn(() => 1), cancelFrame: vi.fn(), setTimer: vi.fn(() => 2), clearTimer: vi.fn() });
    const transition = coordinator.transition({ kind: "provider", conceal: vi.fn(), commit });
    coordinator.cancel(reason);
    await expect(transition).resolves.toEqual({ status: "cancelled", reason });
    expect(commit).not.toHaveBeenCalled();
  });
});

describe("App lifecycle sequencing", () => {
  beforeEach(() => { buildProfileState.value = "qualification"; vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); delete window.wallTouch; window.history.replaceState({}, "", "/"); });

  it("retains the active route and content across repeated validated snapshots", async () => {
    const events = installAppApi(appSnapshot("recipes"));
    render(<App />);
    await act(async () => Promise.resolve());
    expect(document.querySelector("main[data-active-module='recipes']")).toBeInTheDocument();

    act(() => events.emitSnapshot(appSnapshot("recipes")));
    expect(document.querySelector("main[data-active-module='recipes']")).toBeInTheDocument();
    expect(document.querySelector("[data-transition-opaque]")).not.toBeInTheDocument();
    act(() => events.emitSnapshot(appSnapshot("recipes")));
    expect(document.querySelector("main[data-active-module='recipes']")).toBeInTheDocument();
  });

  it.each(["lock", "suspend", "renderer-loss"] as const)("retains route and content without blanking on %s cancellation", async (reason) => {
    const events = installAppApi(appSnapshot("recipes"));
    render(<App />);
    await act(async () => Promise.resolve());
    act(() => events.emitCancellation(reason));
    expect(document.querySelector("main[data-active-module='recipes']")).toBeInTheDocument();
    expect(document.querySelector("[data-transition-opaque]")).not.toBeInTheDocument();
    act(() => events.emitSnapshot(appSnapshot("recipes")));
    expect(document.querySelector("main[data-active-module='recipes']")).toBeInTheDocument();
  });

  it("acknowledges provider preparation only after restored route commits", async () => {
    const events = installAppApi();
    vi.mocked(events.api.acknowledgeProviderTransition).mockImplementation(async () => {
      expect(document.querySelector("main[data-active-module='recipes']")).toBeInTheDocument();
    });
    render(<App />);
    await act(async () => Promise.resolve());
    act(() => events.emitPrepare({ generation: 4, kind: "provider-return", moduleId: "recipes", private: true }));
    expect(document.querySelector("[data-transition-opaque]")).not.toBeInTheDocument();
    expect(events.api.acknowledgeProviderTransition).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(180));
    expect(events.api.acknowledgeProviderTransition).toHaveBeenCalledWith(4);
  });

  it("keeps the current content visible while preparing an explicit provider launch", async () => {
    const events = installAppApi(appSnapshot("recipes"));
    render(<App />);
    await act(async () => Promise.resolve());
    act(() => events.emitPrepare({ generation: 5, kind: "provider-launch", moduleId: "edge", private: false }));
    expect(document.querySelector("main[data-active-module='recipes']")).toBeInTheDocument();
    expect(document.querySelector("[data-transition-opaque]")).not.toBeInTheDocument();
    expect(events.api.acknowledgeProviderTransition).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(180));
    expect(events.api.acknowledgeProviderTransition).toHaveBeenCalledWith(5);
    expect(document.querySelector("main[data-active-module='recipes']")).toBeInTheDocument();
  });

  it.each(["lock", "suspend", "renderer-loss"] as const)("does not leave content covered or acknowledge a provider handoff cancelled by %s", async (reason) => {
    const events = installAppApi(appSnapshot("recipes"));
    render(<App />);
    await act(async () => Promise.resolve());
    act(() => events.emitPrepare({ generation: 6, kind: "provider-return", moduleId: "today", private: false }));
    act(() => events.emitCancellation(reason));
    act(() => vi.advanceTimersByTime(500));
    expect(events.api.acknowledgeProviderTransition).not.toHaveBeenCalled();
    expect(document.querySelector("main[data-active-module='recipes']")).toBeInTheDocument();
    expect(document.querySelector("[data-transition-opaque]")).not.toBeInTheDocument();
  });

  it("removes stage-owned art before mounting theme-switch composition", async () => {
    const events = installAppApi();
    const loader: ThemeAssetLoaderLike = { load: vi.fn(async (theme) => candidateHandle(theme)), cancel: vi.fn() };
    render(<App themeAssetLoader={loader} runtimeThemeComposition={runtimeComposition} />);
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apps" }), { detail: 0 });
    act(() => vi.advanceTimersByTime(180));
    fireEvent.click(screen.getByRole("button", { name: "Settings" }), { detail: 0 });
    act(() => vi.advanceTimersByTime(180));
    fireEvent.click(screen.getByRole("button", { name: "Neon Forge" }));
    await act(async () => Promise.resolve());
    fireEvent.click(screen.getByRole("button", { name: "Apply theme" }));
    await act(async () => Promise.resolve());
    expect(events.api.updateSettings).toHaveBeenCalled();
    expect(document.querySelector("[data-appearance-transition]")).toBeInTheDocument();
    expect(document.querySelector('[data-theme-surface-owner="stage"][data-decoded-theme-surface]')).not.toBeInTheDocument();
  });

  it("enters explicit Safe Home crash recovery without privacy copy", () => {
    window.history.replaceState({}, "", "/?safe=1");
    render(<App />);
    expect(screen.getByRole("heading", { name: "WallTouch entered recovery mode" })).toBeVisible();
    expect(screen.getByText("The main interface stopped repeatedly. Restart, repair the installation, or keep the local recovery view open.")).toBeVisible();
    expect(screen.queryByText(/private|shield|hidden/i)).not.toBeInTheDocument();
  });
});
