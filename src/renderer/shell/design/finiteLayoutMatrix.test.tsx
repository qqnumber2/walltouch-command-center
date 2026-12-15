import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { defaultSettings, type WallTouchSnapshot } from "../../../shared/contracts";
import { canonicalHomeLayout, homeLayoutSchema, interactionFor, qualificationLayoutFixtures } from "../../../shared/homeLayout";
import * as homeLayoutContract from "../../../shared/homeLayout";
import { qualificationDisplayGeometry } from "../../../shared/qualificationDisplayGeometry.mjs";
import { visualThemeIds } from "../../../shared/themeContracts";
import { PortraitShell } from "../app/PortraitShell";
import { selectPortraitGeometry } from "../app/portraitGeometry";
import { parseQualificationCaptureState } from "./qualificationCapture";
import type { RuntimeThemePackage } from "./runtimeThemeComposition";
import { layoutForTheme } from "./themeLayoutDefinitions";

const snapshot: WallTouchSnapshot = {
  version: 1, settings: defaultSettings,
  online: true, activeRoute: "today", recovery: "none", services: { displayWatcher: "ok", audioHost: "ok" },
  today: { generatedAt: "2026-09-01T16:30:00.000Z", locale: "en-US", timeZone: "America/Los_Angeles", weather: null, calendar: [], tasks: [], reminders: [], headlines: [], portfolio: null, photo: null, recipe: null, household: { summary: "No household activity", peopleHome: 0, lightsOn: 0 } },
  smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] },
  media: { currentItem: null, playbackState: "stopped", progressSeconds: 0, volumePercent: 0, queuePreview: [], selectedDevice: null, savedContent: [] },
  board: { document: { version: 1, pages: [{ id: "page-default", title: "Board", createdAt: "2026-09-01T16:30:00.000Z", updatedAt: "2026-09-01T16:30:00.000Z" }], items: [] }, dirty: false, recovery: "none" }, applications: { applications: [] },
  connections: { weather: disconnected(), news: disconnected(), calendar: disconnected(), tasks: disconnected(), portfolio: disconnected(), photos: disconnected(), hue: disconnected(), spotify: disconnected() }
};
function disconnected() { return { state: "disconnected" as const, updatedAt: null }; }
const proofThemes = visualThemeIds;
const proofScales = ["100", "125", "150"] as const;

describe("proof finite layout matrix", () => {
  it("publishes one bounded qualification catalog that covers every accepted module span", () => {
    const fixtures = (homeLayoutContract as unknown as {
      qualificationLayoutFixtures?: Readonly<Record<string, typeof canonicalHomeLayout>>;
    }).qualificationLayoutFixtures;
    expect(Object.keys(fixtures ?? {})).toEqual(["canonical", "sparse", "compact", "resized", "edge-dense"]);
    const spans = Object.values(fixtures ?? {}).flatMap((layout) => layout.activeItems.map((item) => `${item.moduleId}:${item.width}x${item.height}`));
    expect(new Set(spans)).toEqual(new Set([
      "today:4x3", "today:4x2", "news:4x3", "news:4x2",
      "photos:2x3", "photos:2x2", "photos:1x2",
      "recipes:2x3", "recipes:2x2", "recipes:1x2"
    ]));
    for (const layout of Object.values(fixtures ?? {})) expect(homeLayoutSchema.safeParse(layout).success).toBe(true);
    const edgeDense = fixtures?.["edge-dense"];
    expect(edgeDense?.activeItems.some((item) => item.x === 0)).toBe(true);
    expect(edgeDense?.activeItems.some((item) => item.y === 0)).toBe(true);
    expect(edgeDense?.activeItems.some((item) => item.x + item.width === edgeDense.columns)).toBe(true);
    expect(edgeDense?.activeItems.some((item) => item.y + item.height === edgeDense.rows)).toBe(true);
  });

  it.each(proofThemes.flatMap((theme) => proofScales.map((scale) => [theme, scale] as const)))("drives the %s proof theme at %s percent through every text state and accepted finite layout", (theme, scale) => {
    const textScales = ["100", "200"] as const;
    const originalFontSize = document.documentElement.style.fontSize;
    try {
      for (const textScale of textScales) for (const [layoutFixture, layout] of Object.entries(qualificationLayoutFixtures)) {
        const display = qualificationDisplayGeometry(scale);
        const dpr = display.dpr;
        Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: dpr });
        Object.defineProperty(window, "innerWidth", { configurable: true, value: display.logicalViewport.width });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: display.logicalViewport.height });
        document.documentElement.style.fontSize = textScale === "200" ? "32px" : "16px";
        vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
        const captureState = parseQualificationCaptureState({
          theme, scheme: "day", motion: "still", scale, textScale, view: "today", layoutFixture,
          contentFixture: "today-proof-v1", proofClockFixture: "proof-clock-v1", phaseMs: 0
        });
        const composition = {
          themeId: theme, scenePlanId: `scene-v1/${theme}`,
          layers: { basePlate: "base", header: "header", frame: "frame", midground: [], foreground: [] },
          frame: { capInsets: { top: 1, right: 1, bottom: 1, left: 1 }, legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"] }, bindings: []
        } as RuntimeThemePackage;
        const themedSnapshot: WallTouchSnapshot = { ...snapshot, settings: { ...snapshot.settings, visualTheme: theme } };
        const view = render(<PortraitShell
          now={new Date("2026-08-31T12:00:00.000Z")} snapshot={themedSnapshot} active="today" news={{ items: [], updatedAt: null, stale: true }} recipes={[]}
          orientation="portrait" qualificationDiagnosticsEnabled themeComposition={composition} qualificationCaptureState={captureState}
          homeLayoutState={{ layout, layoutVersion: 0, undoAvailableUntilMs: null, recovery: "none" }}
          onNavigate={async () => undefined} onOpenNewsItem={async () => undefined}
        />);
        expect(view.container.querySelector("[data-theme-stage]")).toHaveAttribute("data-layout-fixture", layoutFixture);
        expect(view.container.querySelector(".portrait-shell")).toHaveAttribute("data-portrait-layout", textScale === "200" ? "single-column" : "grid");
        const todayLayers = [".today-hero", ".today-now-next", ".today-signals", ".today-living"];
        expect(view.container.querySelectorAll(todayLayers.join(", "))).toHaveLength(4);
        for (const layer of todayLayers) expect(view.container.querySelector(layer)).toBeInTheDocument();
        const definition = layoutForTheme(theme);
        const todayRoot = view.container.querySelector("[data-today-canvas]");
        expect(todayRoot).toHaveAttribute("data-today-layout", definition.today.kind);
        expect(todayRoot).toHaveStyle({
          "--wt-today-surface-alpha": String(definition.material.surfaceAlpha),
          "--wt-today-reading-alpha": String(definition.material.readingAlpha)
        });
        expect([...view.container.querySelectorAll("[data-testid='today-region']")].map((region) => region.getAttribute("data-today-region"))).toEqual(["hero", "now-next", "signals", "living"]);
        expect([...view.container.querySelectorAll("[data-portrait-dock] button")].map((button) => button.getAttribute("aria-label"))).toEqual(["Home", "Media", "Home controls", "Board", "Apps"]);
        expect(view.container.querySelector("button[aria-label='Settings']")).toBeVisible();
        expect(view.container.querySelector("[data-home-customizable-grid], [data-owner-locked], [data-privacy-shield], [data-private-content]")).not.toBeInTheDocument();
        expect(Math.max(definition.material.surfaceAlpha, definition.material.readingAlpha)).toBeLessThanOrEqual(0.48);
        view.unmount();
      }
    } finally {
      document.documentElement.style.fontSize = originalFontSize;
      vi.unstubAllGlobals();
    }
  });

  it.each(["100", "125", "150"] as const)("retains the canonical four-by-twelve arrangement and physical target minima at %s percent display scale", (scale) => {
    const { dpr, logicalViewport: { width, height } } = qualificationDisplayGeometry(scale);
    if (scale === "150") expect({ width, height }).toEqual({ width: 960, height: 1707 });
    const geometry = selectPortraitGeometry({ viewportWidth: width, viewportHeight: height, devicePixelRatio: dpr, textScale: 1 });
    const layout = homeLayoutSchema.parse(canonicalHomeLayout);
    expect(geometry).toMatchObject({ mode: "grid", columns: 4, rows: 12, minimumTargetCssPx: 72, gapCssPx: 12 });
    expect(geometry.minimumTargetCssPx * dpr).toBeGreaterThanOrEqual(72);
    expect(geometry.gapCssPx * dpr).toBeGreaterThanOrEqual(12);
    for (const item of layout.activeItems) {
      expect(item.x + item.width).toBeLessThanOrEqual(4);
      expect(item.y + item.height).toBeLessThanOrEqual(12);
      if (interactionFor(item).interaction === "routine-action") expect(item.y).toBeGreaterThanOrEqual(6);
    }
  });

  it("uses a structural one-column presentation at 200 percent text without rewriting the stored grid", () => {
    const before = JSON.stringify(canonicalHomeLayout);
    expect(selectPortraitGeometry({ viewportWidth: 1440, viewportHeight: 2560, devicePixelRatio: 1, textScale: 2 })).toMatchObject({ mode: "single-column", columns: 1, rows: 12 });
    expect(JSON.stringify(canonicalHomeLayout)).toBe(before);
  });

  it("keeps the protected Arrange and dock rail structurally above the theme stage", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: false })));
    render(<PortraitShell now={new Date("2026-08-31T12:00:00.000Z")} snapshot={snapshot} active="today" news={{ items: [], updatedAt: null, stale: true }} recipes={[]} orientation="portrait" qualificationDiagnosticsEnabled={false} onNavigate={async () => undefined} onOpenNewsItem={async () => undefined} />);
    const stage = document.querySelector("[data-theme-stage]");
    const rail = document.querySelector("[data-testid='protected-control-rail']");
    expect(stage).not.toBeNull();
    expect(rail).not.toBeNull();
    expect((stage as Element).compareDocumentPosition(rail as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rail).toHaveAttribute("data-control-region", "protected-lower");
    expect(rail).toHaveAttribute("data-control-rail-layout", "grid");
    expect((rail as HTMLElement).style.zIndex).toBe("2");
    vi.unstubAllGlobals();
  });
});
