import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import compositionJson from "../../assets/themes/composition.json";
import manifestJson from "../../assets/themes/manifest.json";
import { themeCatalog, type VisualThemeId } from "../../../shared/themeContracts";
import { themeManifestSchema } from "../../../shared/themeManifest";
import { packageForTheme, parseRuntimeThemeComposition } from "../design/runtimeThemeComposition";
import type { ThemeAssetHandle, ThemeAssetSurface } from "../design/themeAssetLoader";
import { ThemePreview, type ThemePreviewProps, previewScheme } from "./ThemePreview";
import { performanceLatch } from "../design/performanceLatch";

const runtimeManifest = themeManifestSchema.parse(manifestJson);
const runtimeComposition = parseRuntimeThemeComposition(compositionJson, runtimeManifest.assets);

function candidateFor(theme: VisualThemeId) {
  const composition = packageForTheme(runtimeComposition, theme);
  if (!composition) throw new Error(`Missing ${theme} fixture composition`);
  const surfaces: readonly ThemeAssetSurface[] = runtimeManifest.assets
    .filter((asset) => asset.themeId === theme && asset.role !== "fallback")
    .map((asset) => Object.freeze({
      id: asset.id,
      role: asset.role,
      sha256: asset.sha256,
      width: asset.width,
      height: asset.height,
      kind: "image" as const,
      image: Object.assign(new Image(), { src: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" })
    }));
  const handle: ThemeAssetHandle = {
    theme,
    decodedBytes: runtimeManifest.assets.filter((asset) => asset.themeId === theme).reduce((total, asset) => total + asset.decodedBytes, 0),
    sources: Object.freeze([]),
    surfaces,
    released: false,
    release: () => undefined
  };
  return Object.freeze({ theme, generation: 1, composition, handle });
}

function propsFor(theme: VisualThemeId, overrides: Partial<ThemePreviewProps> = {}): ThemePreviewProps {
  return {
    visualTheme: theme,
    colorScheme: "day",
    motionLevel: "ambient",
    candidate: candidateFor(theme),
    ...overrides
  } as unknown as ThemePreviewProps;
}

describe("ThemePreview", () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  });
  it("previews the same Gallery room scenery used outside Today", () => {
    const view = render(<ThemePreview {...propsFor("open-house")} />);
    expect(view.container.querySelector('[data-authored-scenery="open-house"]')).toHaveAttribute("data-scenery-motion", "animated");
    expect(view.container.querySelector('[data-scene-runtime]')).not.toBeInTheDocument();
  });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); performanceLatch.resetForDiagnostics(); });

  it("shows captured callback timing after the paused scene has unmounted", () => {
    for (let at = 0; at <= 5_000; at += 20) performanceLatch.observeFrame(at, "Today");
    performanceLatch.clearRollingSamples();
    render(<ThemePreview {...propsFor("deep-space")} />);
    expect(screen.getByText(/251 animation callbacks in 5 seconds/)).toHaveTextContent("Longest delay: 20 ms");
    expect(screen.getByText(/251 animation callbacks in 5 seconds/)).toHaveTextContent("Today");
    fireEvent.click(screen.getByRole("button", { name: "Retry motion" }));
    expect(screen.queryByText(/251 animation callbacks/)).not.toBeInTheDocument();
  });

  it("reports a performance pause immediately without waiting for a settings rerender", () => {
    render(<ThemePreview {...propsFor("deep-space")} />);
    act(() => performanceLatch.record({ atMs: 5_000, presentedFrames: 200 }));
    expect(screen.getByTestId("theme-preview")).toHaveAttribute("data-preview-suppressed", "true");
    expect(screen.getByRole("button", { name: "Retry motion" })).toBeEnabled();
  });

  it("restarts real scene motion from Settings and keeps the performance safeguard active", () => {
    performanceLatch.record({ atMs: 5_000, presentedFrames: 200 });
    render(<ThemePreview {...propsFor("deep-space")} />);
    const preview = screen.getByTestId("theme-preview");
    expect(preview.querySelector("[data-authored-scenery]")).toHaveAttribute("data-scenery-motion", "still");
    fireEvent.click(screen.getByRole("button", { name: "Retry motion" }));
    expect(preview).toHaveAttribute("data-preview-suppressed", "false");
    expect(preview.querySelector("[data-authored-scenery]")).toHaveAttribute("data-scenery-motion", "animated");
    expect(preview).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Retry motion" })).not.toBeInTheDocument();
    act(() => performanceLatch.record({ atMs: 10_000, presentedFrames: 200 }));
    expect(preview.querySelector("[data-authored-scenery]")).toHaveAttribute("data-scenery-motion", "still");
    expect(screen.getByRole("button", { name: "Retry motion" })).toBeEnabled();
  });

  it.each([
    { reducedMotion: true }, { forcedColors: true }, { safeMode: true },
    { motionLevel: "still" as const }, { performanceLatched: true }
  ])("does not offer a retry that overrides another suppression: %j", (suppression) => {
    performanceLatch.record({ atMs: 5_000, presentedFrames: 200 });
    render(<ThemePreview {...propsFor("deep-space", suppression)} />);
    expect(screen.getByRole("button", { name: "Retry motion" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry motion" }));
    expect(performanceLatch.isLatched).toBe(true);
  });

  it("uses an immutable synthetic fixture in a labelled, nested 9:16 palette surface once a ready package is supplied", () => {
    render(<ThemePreview {...propsFor("open-house", { colorScheme: "auto", motionLevel: "still", now: new Date("2026-08-31T08:00:00") })} />);
    const preview = screen.getByRole("region", { name: "Theme preview: Gallery" });
    expect(preview).toHaveAttribute("data-preview-scheme", "day");
    expect(preview).toHaveAttribute("data-preview-status", "ready");
    expect(preview.style.getPropertyValue("--wt-canvas")).toBe("#F2EEE6");
    expect(screen.getByText("House overview")).toBeInTheDocument();
    expect(preview).not.toHaveTextContent(/photo|recipe|account|provider|url|file/i);
    expect(document.querySelector("[data-theme-preview-private]")).toBeNull();
  });

  it("resolves Auto at the exact 07:00 and 19:00 boundaries without changing the stored value", () => {
    expect(previewScheme("auto", new Date("2026-08-31T06:59:59"))).toBe("night");
    expect(previewScheme("auto", new Date("2026-08-31T07:00:00"))).toBe("day");
    expect(previewScheme("auto", new Date("2026-08-31T18:59:59"))).toBe("day");
    expect(previewScheme("auto", new Date("2026-08-31T19:00:00"))).toBe("night");
  });

  it("shows an explicit unavailable state instead of independent artwork until a validated package is supplied", () => {
    render(<ThemePreview visualTheme="open-house" colorScheme="day" motionLevel="cinematic" />);
    const preview = screen.getByTestId("theme-preview");
    expect(preview).toHaveAttribute("data-preview-status", "unavailable");
    expect(preview).toHaveTextContent("Preview artwork is loading.");
    expect(within(preview).queryByTestId("theme-preview-art")).toBeNull();
    expect(preview.querySelectorAll("[data-decoded-theme-surface]")).toHaveLength(0);
    expect(preview.querySelectorAll("[data-scene-id]")).toHaveLength(0);
  });

  it("rejects an incomplete candidate package before it can expose artwork", () => {
    const candidate = candidateFor("open-house");
    const incomplete = {
      ...candidate,
      handle: { ...candidate.handle, surfaces: candidate.handle.surfaces.slice(1) }
    };
    render(<ThemePreview {...propsFor("open-house", { candidate: incomplete } as Partial<ThemePreviewProps>)} />);
    const preview = screen.getByTestId("theme-preview");
    expect(preview).toHaveAttribute("data-preview-status", "unavailable");
    expect(preview.querySelectorAll("[data-decoded-theme-surface]")).toHaveLength(0);
  });

  it.each(themeCatalog)("uses validated $label art without wallpaper-copy scenery", ({ id }) => {
    const candidate = candidateFor(id);
    render(<ThemePreview {...propsFor(id, { candidate } as Partial<ThemePreviewProps>)} />);
    const preview = screen.getByTestId("theme-preview");
    const expectedMotionIds = candidate.composition.bindings.flatMap((binding) => binding.assetIds).sort();
    const boundMotionIds = [...preview.querySelectorAll("[data-scene-runtime] [data-decoded-theme-surface]")]
      .map((surface) => surface.getAttribute("data-decoded-theme-surface"))
      .sort();
    if (id === "open-house" || id === "gallery-two") expect(preview.querySelector('.scenery-gallery-room')).toHaveAttribute("src", expect.stringContaining(`${id}/gallery-environment.webp`));
    else expect(preview.querySelector("[data-preview-base][data-decoded-theme-surface]")).toHaveAttribute("data-decoded-theme-surface", candidate.composition.layers.basePlate);
    if (["open-house", "gallery-two", "colorful", "deep-space", "deep-sea", "nature", "fantasy"].includes(id)) {
      expect(preview.querySelector("[data-authored-scenery]")).toHaveAttribute("data-authored-scenery", id);
      expect(boundMotionIds).toEqual([]);
      return;
    }
    if (["solstice", "orbital", "studio"].includes(id)) {
      expect(preview).toHaveAttribute("data-preview-status", "ready");
      expect(preview.querySelectorAll("[data-scene-id], video")).toHaveLength(0);
      return;
    }
    if (id === "living-canopy") {
      expect(preview).toHaveAttribute("data-preview-status", "ready");
      expect(preview.querySelector('[data-preview-base][data-decoded-theme-surface="canopy-environment-v2"]')).toBeInTheDocument();
      expect(preview.querySelectorAll("[data-scene-id]")).toHaveLength(0);
      return;
    }
    if (id === "living-canopy-cinematic" || id === "aurora-falls-cinematic") {
      expect(preview.querySelectorAll("video")).toHaveLength(1);
      expect(preview.querySelector('[data-scene-runtime]')).not.toBeInTheDocument();
      return;
    }
    expect(boundMotionIds).toEqual(expectedMotionIds);
    expect(preview.querySelectorAll("[data-scene-id]")).not.toHaveLength(0);
  });

  it("does not reparent an image surface that another retained owner already mounted", () => {
    const candidate = candidateFor("techno");
    const source = candidate.handle.surfaces[0];
    if (source.kind !== "image") throw new Error("Expected image fixture");
    const owner = document.createElement("div");
    owner.append(source.image);
    render(<ThemePreview {...propsFor("techno", { candidate } as Partial<ThemePreviewProps>)} />);
    expect(source.image.parentElement).toBe(owner);
    expect(screen.getByTestId("theme-preview").querySelector(`[data-decoded-theme-surface="${source.id}"]`)).toBeInTheDocument();
  });

  it.each([
    ["reduced motion", { reducedMotion: true }],
    ["forced colors", { forcedColors: true }],
    ["Safe Mode", { safeMode: true }],
    ["performance latch", { performanceLatched: true }]
  ] as const)("suppresses decorative movement for %s", (_name, suppression) => {
    render(<ThemePreview {...propsFor("techno", suppression)} />);
    const preview = screen.getByTestId("theme-preview");
    expect(preview).toHaveAttribute("data-preview-suppressed", "true");
    expect(preview.querySelectorAll('[data-scene-animation="animated"]')).toHaveLength(0);
    expect(preview.querySelectorAll('[data-scene-static][data-scene-id]')).toHaveLength(4);
  });
});
