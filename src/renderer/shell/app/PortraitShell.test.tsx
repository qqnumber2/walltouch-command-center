import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { performanceLatch } from "../design/performanceLatch";
import { CinematicThemeBackground } from "../design/CinematicThemeBackground";
import { canonicalHomeLayout } from "../../../shared/homeLayout";
import { todayProofNow, todayProofSnapshot } from "../today/TodayProofFixture";
import { teardownPhysicalContactCoordinator } from "../../shared/interaction/physicalContactCoordinator";
import { PortraitShell } from "./PortraitShell";

const portraitProps = {
  now: todayProofNow,
  snapshot: todayProofSnapshot,
  active: "today" as const,
  news: { items: [], updatedAt: null, stale: true },
  recipes: [],
  orientation: "portrait" as const,
  qualificationDiagnosticsEnabled: false,
  onNavigate: vi.fn(async () => undefined)
};

describe("PortraitShell authored composition integration", () => {
  it("does not report a hidden quick settings sheet as suspending the game", () => {
    const changed=vi.fn();
    const view=render(<PortraitShell {...portraitProps} onQuickSettingsOpenChange={changed} />);
    fireEvent.click(screen.getByRole("button", {name:"Open quick settings"}));
    expect(changed).toHaveBeenLastCalledWith(true);
    view.rerender(<PortraitShell {...portraitProps} active="fruitNinja" moduleContent={<section>Play</section>} onQuickSettingsOpenChange={changed} />);
    expect(changed).toHaveBeenLastCalledWith(false);
    expect(screen.queryByRole("dialog", {name:"Quick settings"})).not.toBeInTheDocument();
  });

  it.each(["fruitNinja", "dj"] as const)("gives %s the viewport without the dock or background scene", (active) => {
    render(<PortraitShell {...portraitProps} active={active} moduleContent={<section aria-label="Game arena">Play</section>} />);
    expect(screen.getByRole("region", {name:"Game arena"})).toBeVisible();
    expect(screen.queryByRole("navigation", {name:"WallTouch apps"})).not.toBeInTheDocument();
    expect(screen.queryByRole("button", {name:"Open quick settings"})).not.toBeInTheDocument();
    expect(document.querySelector("[data-theme-stage]")).toBeNull();
  });
  afterEach(() => { cleanup(); teardownPhysicalContactCoordinator(); performanceLatch.resetForDiagnostics(); });

  it("offers explicit cinematic recovery after a real player error without requiring a performance pause", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
    const load = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => undefined);
    try {
      const snapshot = { ...todayProofSnapshot, settings: { ...todayProofSnapshot.settings, visualTheme: "living-canopy-cinematic" as const, motionLevel: "cinematic" as const } };
      render(<PortraitShell {...portraitProps} snapshot={snapshot} active="calendar" moduleContent={<CinematicThemeBackground animated themeId="living-canopy-cinematic" />} />);
      const video = document.querySelector("video"); expect(video).not.toBeNull();
      await act(async () => { fireEvent.error(video!); });
      expect(performanceLatch.isLatched).toBe(false);
      expect(screen.getByText(/cinematic.*could not play/i)).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: "Retry motion" }));
      expect(load).toHaveBeenCalled();
      expect(screen.queryByText(/cinematic.*could not play/i)).toBeNull();
    } finally { cleanup(); play.mockRestore(); pause.mockRestore(); load.mockRestore(); }
  });

  it("leaves touch decoration to the app-wide layer instead of mounting a Home-only duplicate", () => {
    const snapshot = { ...todayProofSnapshot, settings: { ...todayProofSnapshot.settings, touchEffects: "lightning" as const, motionLevel: "ambient" as const } };
    render(<PortraitShell {...portraitProps} snapshot={snapshot} />);
    expect(document.querySelector("[data-touch-effects-layer]")).toBeNull();
  });

  it("makes the current Spotify item controllable inside Quick Settings without navigating", async () => {
    const snapshot = structuredClone(todayProofSnapshot);
    snapshot.connections.spotify = { state: "live", updatedAt: "2026-09-15T16:00:00Z" };
    snapshot.media.currentItem = { id: "sample-track", title: "Quiet afternoon", subtitle: "Sample artist", durationSeconds: 180, artworkUrl: null };
    snapshot.media.playbackState = "playing";
    snapshot.media.stale = false;
    snapshot.media.restrictions = [];
    snapshot.media.selectedDevice = { id: "sample-device", name: "Living room", active: true, available: true };
    const onSpotifyCommand = vi.fn(async () => undefined);
    const onNavigate = vi.fn(async () => undefined);
    render(<PortraitShell {...portraitProps} snapshot={snapshot} onNavigate={onNavigate} onSpotifyCommand={onSpotifyCommand} />);
    fireEvent.click(screen.getByRole("button", { name: "Open quick settings" }));
    const quick = screen.getByRole("dialog", { name: "Quick settings" });
    expect(within(quick).getByText("Quiet afternoon")).toBeVisible();
    await act(async () => { fireEvent.click(within(quick).getByRole("button", { name: "Pause Spotify" })); });
    expect(onSpotifyCommand).toHaveBeenCalledExactlyOnceWith({ kind: "pause" });
    expect(onNavigate).not.toHaveBeenCalled();
    expect(quick).toBeVisible();
  });

  it("keeps primary page inputs and Home mounted across navigation within one theme stage", () => {
    const primaryContent = { media: <input aria-label="Music search draft" defaultValue="" />, "home-control": <h1>Lights</h1>, apps: <h1>Applications</h1> };
    const view = render(<PortraitShell {...portraitProps} active="media" primaryContent={primaryContent} />);
    const input = screen.getByRole("textbox", { name: "Music search draft" });
    fireEvent.change(input, { target: { value: "Keep my search" } });
    const home = document.querySelector('[data-testid="gallery-dashboard"]');
    expect(home).not.toBeNull();
    view.rerender(<PortraitShell {...portraitProps} active="home-control" primaryContent={primaryContent} />);
    expect(screen.queryByRole("textbox", { name: "Music search draft" })).not.toBeInTheDocument();
    view.rerender(<PortraitShell {...portraitProps} active="media" primaryContent={primaryContent} />);
    expect(screen.getByRole("textbox", { name: "Music search draft" })).toBe(input);
    expect(input).toHaveValue("Keep my search");
    expect(document.querySelector('[data-testid="gallery-dashboard"]')).toBe(home);
    expect(document.querySelectorAll('[data-theme-stage]')).toHaveLength(1);
  });

  it("offers a reachable retry for a paused Today without opening Settings", () => {
    const snapshot = { ...todayProofSnapshot, settings: { ...todayProofSnapshot.settings, motionLevel: "ambient" as const } };
    render(<PortraitShell {...portraitProps} snapshot={snapshot} />);
    act(() => performanceLatch.record({ atMs: 5000, presentedFrames: 200 }));
    expect(screen.getByRole("region", { name: "Portrait Home" })).toHaveAttribute("data-weather-motion", "static");
    fireEvent.click(screen.getByRole("button", { name: "Retry motion" }));
    expect(screen.getByRole("region", { name: "Portrait Home" })).toHaveAttribute("data-weather-motion", "clear");
    expect(screen.queryByRole("button", { name: "Retry motion" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Home" })).toHaveFocus();
  });

  it.each(["calendar", "arrange"])("keeps focus on a stable control after retry in %s", route => {
    const noop = vi.fn();
    const arrange = { draft: canonicalHomeLayout, selectedModuleId: null, addingModuleId: null, legalAddDestinations: [], announcement: "", failure: null, conflictAvailable: false, busy: false, onSelectModule: noop, onDragModule: noop, onMove: noop, onSelectMoveDestination: noop, onResize: noop, onRemove: noop, onReset: noop, onDone: noop, onCancel: noop, onRetry: noop, onKeepAuthoritative: noop, onRestoreConflict: noop, onSelectAdd: noop, onSelectDestination: noop };
    const snapshot = { ...todayProofSnapshot, settings: { ...todayProofSnapshot.settings, motionLevel: "ambient" as const } };
    render(<PortraitShell {...portraitProps} snapshot={snapshot} active={route === "arrange" ? "today" : "calendar"} arrange={route === "arrange" ? arrange : null} moduleContent={<h1>Calendar</h1>} />);
    act(() => performanceLatch.record({ atMs: 5000, presentedFrames: 200 }));
    const retry = screen.getByRole("button", { name: "Retry motion" });
    retry.focus();
    fireEvent.click(retry);
    if (route === "arrange") expect(screen.getByRole("dialog", { name: "Arrange Home" })).toContainElement(document.activeElement as HTMLElement);
    else expect(screen.getByRole("button", { name: "Home" })).toHaveFocus();
  });

  it("keeps a Settings motion pause local when opening Today or another theme", () => {
    const movingProps = { ...portraitProps, snapshot: { ...todayProofSnapshot, settings: { ...todayProofSnapshot.settings, motionLevel: "ambient" as const } } };
    const view = render(<PortraitShell {...movingProps} active="settings" />);
    act(() => performanceLatch.record({ atMs: 5000, presentedFrames: 200 }));
    const diagnostic = performanceLatch.pauseDiagnostic;
    view.rerender(<PortraitShell {...movingProps} active="settings" now={new Date(todayProofNow.getTime() + 1000)} />);
    expect(performanceLatch.isLatched).toBe(true);

    view.rerender(<PortraitShell {...movingProps} />);
    expect(performanceLatch.isLatched).toBe(false);
    expect(screen.getByRole("region", { name: "Portrait Home" })).toHaveAttribute("data-weather-motion", "clear");
    view.rerender(<PortraitShell {...movingProps} active="settings" />);
    expect(performanceLatch.isLatched).toBe(true);
    expect(performanceLatch.pauseDiagnostic).toEqual(diagnostic);

    const prism = { ...movingProps.snapshot, settings: { ...movingProps.snapshot.settings, visualTheme: "colorful" as const } };
    view.rerender(<PortraitShell {...portraitProps} active="settings" snapshot={prism} />);
    expect(performanceLatch.isLatched).toBe(false);
    view.rerender(<PortraitShell {...movingProps} active="settings" />);
    expect(performanceLatch.isLatched).toBe(true);
  });

  it("mounts the theme composition and compact dock without legacy chrome", () => {
    const onNavigate = vi.fn(async () => undefined);
    render(<PortraitShell {...portraitProps} onNavigate={onNavigate} />);

    const shell = screen.getByRole("main");
    expect(shell).toHaveAttribute("data-visual-theme", "open-house");
    expect(shell).toHaveAttribute("data-active-module", "today");
    expect(shell).toHaveAttribute("data-route-family", "today");
    expect(screen.getByTestId("gallery-dashboard")).toBeVisible();
    expect(screen.getByTestId("today-clock")).toBeVisible();
    expect(screen.getByRole("navigation", { name: "WallTouch apps" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Settings" })).toBeVisible();
    expect(screen.queryByRole("banner", { name: "WallTouch status" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Arrange Home" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Media" }));
    expect(onNavigate).toHaveBeenCalledOnce();
    expect(onNavigate).toHaveBeenCalledWith("media");
  });

  it("wraps a non-Today destination in the active theme route material", () => {
    render(<PortraitShell {...portraitProps} active="media" moduleContent={<h1>Music controls</h1>} />);

    const route = screen.getByRole("region", { name: "Media" });
    expect(route).toHaveAttribute("data-route-surface", "media");
    expect(route).toHaveAttribute("data-route-material", "gallery-glass");
    expect(route).toContainElement(screen.getByRole("heading", { name: "Music controls" }));
    expect(screen.getByRole("main")).toHaveAttribute("data-route-family", "route");
  });

  it("gives normal portrait Home a bounded dock-safe vertical scroll owner", () => {
    render(<PortraitShell {...portraitProps} active="home-control" moduleContent={<section><h1>Home controls</h1><p>Full Hue inventory</p></section>} />);

    const route = screen.getByRole("region", { name: "Home controls" });
    expect(screen.getByRole("main")).toHaveAttribute("data-route-family", "route");
    expect(route).toHaveAttribute("data-route-scroll-owner", "true");
    expect(route).toHaveAttribute("tabindex", "0");
    const routeStyle = getComputedStyle(route);
    expect(routeStyle.overflowY).toBe("auto");
    expect(routeStyle.overscrollBehaviorY).toBe("contain");
    expect(routeStyle.touchAction).toBe("pan-y");
    expect(routeStyle.paddingBottom).toBe("calc(var(--wt-portrait-control-band) + 40px)");
    expect(routeStyle.blockSize === "100%" || routeStyle.height === "100%").toBe(true);
  });

  it("keeps Tasks & Lists inside the active theme route material", () => {
    render(<PortraitShell {...portraitProps} active="tasks" moduleContent={<h1>Tasks & Lists</h1>} />);

    const route = screen.getByRole("region", { name: "Tasks & Lists" });
    expect(route).toHaveAttribute("data-route-surface", "tasks");
    expect(route).toHaveAttribute("data-route-material", "gallery-glass");
    expect(route).toContainElement(screen.getByRole("heading", { name: "Tasks & Lists" }));
  });

  it.each(["calendar", "tasks", "news", "photos", "robinhood", "media", "home-control"] as const)("offers a clear return to Home from expanded %s tools", (active) => {
    const onNavigate = vi.fn(async () => undefined);
    render(<PortraitShell {...portraitProps} active={active} moduleContent={<h1>Expanded tool</h1>} onNavigate={onNavigate} />);

    fireEvent.click(screen.getByRole("button", { name: "Back to Home" }));

    expect(onNavigate).toHaveBeenCalledExactlyOnceWith("today");
  });

  it("does not duplicate the Recipes view return control", () => {
    render(<PortraitShell {...portraitProps} active="recipes" moduleContent={<button>Back to Home</button>} />);
    expect(screen.getAllByRole("button", { name: "Back to Home" })).toHaveLength(1);
  });

  it("keeps overlays inside the theme token boundary", () => {
    render(<PortraitShell {...portraitProps} overlayContent={<section role="dialog" aria-label="Owner overlay">Owner content</section>} />);
    expect(screen.getByRole("main")).toContainElement(screen.getByRole("dialog", { name: "Owner overlay" }));
  });

  it("wraps only the stage for swipes and keeps the quick-settings fallback available on Board", () => {
    render(<PortraitShell {...portraitProps} active="board" moduleContent={<canvas aria-label="Board canvas" />} />);

    const swipeRegion = screen.getByTestId("route-swipe-region");
    expect(document.querySelector("[data-theme-stage]")).toContainElement(swipeRegion);
    expect(swipeRegion).not.toContainElement(document.querySelector("[data-portrait-dock]") as HTMLElement);

    fireEvent.click(screen.getByRole("button", { name: "Open quick settings" }));
    expect(screen.getByRole("dialog", { name: "Quick settings" })).toBeVisible();
  });

  it("opens quick settings from the fallback's real touch release without a compatibility click", () => {
    render(<PortraitShell {...portraitProps} active="board" moduleContent={<canvas aria-label="Board canvas" />} />);
    const fallback = screen.getByRole("button", { name: "Open quick settings" });
    vi.spyOn(fallback, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100, toJSON: () => ({})
    });

    fireEvent.pointerDown(fallback, { pointerId: 31, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 50 });
    fireEvent.pointerUp(fallback, { pointerId: 31, pointerType: "touch", clientX: 50, clientY: 50 });

    expect(screen.getByRole("dialog", { name: "Quick settings" })).toBeVisible();
  });

  it("does not page away through Home editor gaps before or after editing starts", () => {
    const onNavigate = vi.fn(async () => undefined);
    const view = render(<PortraitShell {...portraitProps} active="media" moduleContent={<div data-testid="home-editor-host">Content gap</div>} onNavigate={onNavigate} />);
    const region = screen.getByTestId("route-swipe-region");
    Object.defineProperty(region, "clientWidth", { configurable: true, value: 400 });

    fireEvent.pointerDown(region, { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(region, { pointerId: 1, pointerType: "touch", clientX: 220, clientY: 204 });
    screen.getByTestId("home-editor-host").setAttribute("data-home-editing", "true");
    fireEvent.pointerUp(region, { pointerId: 1, pointerType: "touch", clientX: 180, clientY: 205 });
    expect(onNavigate).not.toHaveBeenCalled();

    fireEvent.pointerDown(region, { pointerId: 2, pointerType: "touch", isPrimary: true, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(region, { pointerId: 2, pointerType: "touch", clientX: 180, clientY: 204 });
    fireEvent.pointerUp(region, { pointerId: 2, pointerType: "touch", clientX: 180, clientY: 204 });
    expect(onNavigate).not.toHaveBeenCalled();
    view.unmount();
  });

  it("uses the cancellation-aware callback for page swipes", () => {
    const onNavigate = vi.fn(async () => undefined);
    const onSwipeNavigate = vi.fn(async () => undefined);
    render(<PortraitShell {...portraitProps} active="media" moduleContent={<div>Media gap</div>} onNavigate={onNavigate} onSwipeNavigate={onSwipeNavigate} />);
    const region = screen.getByTestId("route-swipe-region");
    Object.defineProperty(region, "clientWidth", { configurable: true, value: 400 });

    fireEvent.pointerDown(region, { pointerId: 1, pointerType: "touch", isPrimary: true, clientX: 300, clientY: 200 });
    fireEvent.pointerMove(region, { pointerId: 1, pointerType: "touch", clientX: 180, clientY: 204 });
    fireEvent.pointerUp(region, { pointerId: 1, pointerType: "touch", clientX: 180, clientY: 204 });

    expect(onSwipeNavigate).toHaveBeenCalledExactlyOnceWith("remote");
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("keeps 200 percent text inside the explicit scroll owner", () => {
    const previous = document.documentElement.style.fontSize;
    document.documentElement.style.fontSize = "32px";
    const view = render(<PortraitShell {...portraitProps} />);
    fireEvent(window, new Event("resize"));
    expect(screen.getByRole("main")).toHaveAttribute("data-portrait-layout", "single-column");
    expect(screen.getByRole("region", { name: "Scrollable WallTouch content" })).toHaveAttribute("data-portrait-scroll-owner", "true");
    view.unmount();
    document.documentElement.style.fontSize = previous;
  });

  it("shows the orientation gate outside portrait mode", () => {
    render(<PortraitShell {...portraitProps} orientation="landscape" />);
    expect(screen.getByRole("heading", { name: "Portrait setup required" })).toBeVisible();
  });

  it("remeasures player clearance after portrait setup and cleans up removed controls", () => {
    let dockHeight = 90;
    const bounds = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const height = this.matches('[data-portrait-dock]') ? dockHeight : this.matches('.today-spotify-mini') ? 88 : 0;
      return { x: 0, y: 0, top: 0, left: 0, right: 300, bottom: height, width: 300, height, toJSON: () => ({}) };
    });
    try {
      const view = render(<PortraitShell {...portraitProps} orientation="landscape" />);
      view.rerender(<PortraitShell {...portraitProps} />);
      const root = screen.getByRole("main");
      const dock = root.querySelector<HTMLElement>('[data-portrait-dock]')!;
      const margin = Number.parseFloat(getComputedStyle(dock).marginBottom) || 0;
      expect(root.style.getPropertyValue('--wt-dock-clearance')).toBe(`${90 + margin}px`);
      expect(root.style.getPropertyValue('--wt-mini-player-height')).toBe('88px');
      dockHeight = 120;
      fireEvent(window, new Event('resize'));
      expect(root.style.getPropertyValue('--wt-dock-clearance')).toBe(`${120 + margin}px`);
      view.rerender(<PortraitShell {...portraitProps} orientation="landscape" />);
      expect(root.style.getPropertyValue('--wt-dock-clearance')).toBe('');
      view.rerender(<PortraitShell {...portraitProps} />);
      expect(screen.getByRole('main').style.getPropertyValue('--wt-mini-player-height')).toBe('88px');
      view.rerender(<PortraitShell {...portraitProps} active="settings" />);
      expect(screen.getByRole('main').style.getPropertyValue('--wt-mini-player-height')).toBe('');
    } finally {
      bounds.mockRestore();
    }
  });
});
