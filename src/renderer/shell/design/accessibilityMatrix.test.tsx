import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultSettings, type WallTouchSnapshot } from "../../../shared/contracts";
import { canonicalHomeLayout } from "../../../shared/homeLayout";
import { themeCatalog, type VisualThemeId } from "../../../shared/themeContracts";
import type { PortraitArrangeSession } from "../app/PortraitShell";
import { PortraitShell } from "../app/PortraitShell";
import { parseQualificationCaptureState } from "./qualificationCapture";
import type { RuntimeThemePackage } from "./runtimeThemeComposition";
import { themeDefinitions, validatePaletteContrast } from "./themeDefinitions";

const proofThemes = themeCatalog;
const foundationTodayThemes = ["open-house", "colorful", "deep-space"] as const;
type ProofConnectionState = "live" | "stale" | "disconnected" | "offline";

function snapshotFor(theme: VisualThemeId, connectionState: ProofConnectionState = "disconnected"): WallTouchSnapshot {
  const connection = connectionState === "disconnected"
    ? { state: connectionState, updatedAt: null }
    : { state: connectionState, updatedAt: "2026-09-01T16:25:00.000Z", ...(connectionState === "stale" ? { message: "Cached proof data" } : {}) };
  return {
    version: 1,
    settings: { ...defaultSettings, visualTheme: theme, motionLevel: "cinematic" },
    online: true, activeRoute: "today", recovery: "none", services: { displayWatcher: "ok", audioHost: "ok" },
    today: { generatedAt: "2026-09-01T16:30:00.000Z", locale: "en-US", timeZone: "America/Los_Angeles", weather: null, calendar: [], tasks: [], reminders: [], headlines: [], portfolio: null, photo: null, recipe: null, household: { summary: "No household activity", peopleHome: 0, lightsOn: 0 } },
    smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] },
    media: { currentItem: null, playbackState: "stopped", progressSeconds: 0, volumePercent: 0, queuePreview: [], selectedDevice: null, savedContent: [] },
    board: { document: { version: 1, pages: [{ id: "page-default", title: "Board", createdAt: "2026-09-01T16:30:00.000Z", updatedAt: "2026-09-01T16:30:00.000Z" }], items: [] }, dirty: false, recovery: "none" }, applications: { applications: [] },
    connections: { weather: connection, news: connection, calendar: connection, tasks: connection, portfolio: connection, photos: connection, hue: connection, spotify: connection }
  };
}

function compositionFor(theme: VisualThemeId): RuntimeThemePackage {
  return {
    themeId: theme, scenePlanId: `scene-v1/${theme}`,
    layers: { basePlate: "base", header: "header", frame: "frame", midground: [], foreground: [] },
    frame: { capInsets: { top: 1, right: 1, bottom: 1, left: 1 }, legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"] }, bindings: []
  } as RuntimeThemePackage;
}

function shell(theme: VisualThemeId, options: { reducedMotion?: boolean; forcedColors?: boolean; arrange?: PortraitArrangeSession; connectionState?: ProofConnectionState } = {}) {
  vi.stubGlobal("matchMedia", vi.fn((query: string) => ({ matches: query === "(forced-colors: active)" ? Boolean(options.forcedColors) : query === "(prefers-reduced-motion: reduce)" ? Boolean(options.reducedMotion) : false })));
  const image = document.createElement("img");
  const captureState = parseQualificationCaptureState({
    theme, scheme: "day", motion: options.reducedMotion ? "reduced-motion" : "cinematic", scale: "100", textScale: "100", view: "today",
    layoutFixture: "canonical", contentFixture: "today-proof-v1", proofClockFixture: "proof-clock-v1", phaseMs: 0
  });
  return render(<PortraitShell
    now={new Date("2026-08-31T12:00:00.000Z")} snapshot={snapshotFor(theme, options.connectionState)} active="today" news={{ items: [], updatedAt: null, stale: true }} recipes={[]}
    orientation="portrait" qualificationDiagnosticsEnabled themeComposition={compositionFor(theme)} qualificationCaptureState={captureState}
    themeSurfaces={[{ id: "header", role: "midground", sha256: "a".repeat(64), width: 1, height: 1, kind: "image", image }]}
    arrange={options.arrange}
    onNavigate={async () => undefined} onOpenNewsItem={async () => undefined}
  />);
}

function arrangeSession(): PortraitArrangeSession {
  const noop = vi.fn();
  return {
    draft: canonicalHomeLayout, selectedModuleId: "photos", addingModuleId: null, legalAddDestinations: [], announcement: "Selected Photos.", failure: null,
    conflictAvailable: false, busy: false, onSelectModule: noop, onDragModule: noop, onMove: noop, onSelectMoveDestination: noop, onResize: noop,
    onRemove: noop, onReset: noop, onDone: noop, onCancel: noop, onRetry: noop, onKeepAuthoritative: noop, onRestoreConflict: noop,
    onSelectAdd: noop, onSelectDestination: noop
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("proof accessibility matrix", () => {
  it.each(foundationTodayThemes)("qualifies %s across live, stale, disconnected, and offline Today states without invented connection copy", (theme) => {
    for (const connectionState of ["live", "stale", "disconnected", "offline"] as const) {
      const view = shell(theme, { connectionState });
      const statuses = view.container.querySelectorAll(".today-connection-status");
      expect(statuses).toHaveLength(8);
      expect([...statuses].every((status) => status.classList.contains(`today-connection-${connectionState}`))).toBe(true);
      expect(screen.getAllByTestId("today-region").map((region) => region.getAttribute("data-today-region"))).toEqual(["hero", "now-next", "signals", "living"]);
      expect(screen.getByRole("button", { name: "Settings" })).toBeVisible();
      expect(view.container.querySelector("[data-home-customizable-grid], [data-owner-locked], [data-privacy-shield], [data-private-content]")).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it.each(proofThemes)("keeps $label semantic roles, focus, gesture alternatives, and essential contrast", ({ id }) => {
    shell(id);
    expect(screen.getByRole("banner", { name: "WallTouch status" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Portrait Home" })).toBeVisible();
    const destinations = screen.getByRole("navigation", { name: "WallTouch apps" });
    expect(destinations).toBeVisible();
    const arrange = screen.getByRole("button", { name: "Arrange Home" });
    arrange.focus();
    expect(arrange).toHaveFocus();
    expect(within(destinations).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
      "Home", "Media", "Home controls", "Board", "Apps"
    ]);
    expect(within(destinations).getByRole("button", { name: "Home" })).toHaveAttribute("data-primary-return", "true");
    const definition = themeDefinitions.find((candidate) => candidate.id === id)!;
    expect(validatePaletteContrast(definition.palettes.day, id, "day")).toEqual({ success: true, errors: [] });
    expect(screen.getByTestId("header-contrast-surface")).toHaveAttribute("data-static-contrast", "true");
  });

  it.each(proofThemes)("suppresses all $label decorative motion under Reduced Motion", ({ id }) => {
    shell(id, { reducedMotion: true });
    expect(document.querySelectorAll("[data-testid='scene-instance']")).toHaveLength(0);
    expect(document.querySelector("[data-scene-runtime]")).toBeInTheDocument();
  });

  it.each(proofThemes)("uses the structural Forced Colors fallback without mounting $label artwork", ({ id }) => {
    shell(id, { forcedColors: true });
    expect(screen.getByTestId("header-contrast-surface")).toHaveAttribute("data-static-contrast", "true");
    expect(document.querySelector("[data-decoded-theme-surface]")).not.toBeInTheDocument();
    expect(document.querySelectorAll("[data-testid='scene-instance']")).toHaveLength(0);
    expect(screen.getByRole("region", { name: "Portrait Home" })).toHaveAttribute("data-today-material", "system");
    expect(screen.getAllByTestId("today-region").map((region) => region.getAttribute("data-today-region"))).toEqual(["hero", "now-next", "signals", "living"]);
  });

  it.each(proofThemes)("keeps $label Arrange as a labeled modal with keyboard and button alternatives", ({ id }) => {
    const arrange = arrangeSession();
    shell(id, { arrange });
    const dialog = screen.getByRole("dialog", { name: "Arrange Home" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
    expect(within(dialog).getByRole("button", { name: "Move left" })).toBeVisible();
    expect(within(dialog).getByRole("button", { name: "Resize Photos" })).toBeVisible();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(arrange.onCancel).toHaveBeenCalledOnce();
  });
});
