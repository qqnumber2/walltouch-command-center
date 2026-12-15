import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeStage } from "./ThemeStage";
import { ThemePreview } from "../settings/ThemePreview";
import { performanceLatch } from "./performanceLatch";
import type { RuntimeThemePackage } from "./runtimeThemeComposition";
import type { ThemeAssetSurface } from "./themeAssetLoader";

const additionalCinematicThemes = [
  "voltage", "stillwater", "playhouse",
  "solstice", "orbital", "studio",
  "open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature",
  "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"
] as const;
const cinematicThemeBackgroundCss = readFileSync(resolve(process.cwd(), "src/renderer/shell/design/cinematic-theme-background.css"), "utf8");

function simplePackage(themeId: (typeof additionalCinematicThemes)[number]): RuntimeThemePackage {
  const retainedOverlay = themeId === "living-canopy" || themeId === "bathysphere" || themeId === "moonlit-archive";
  return {
    themeId,
    scenePlanId: `scene-v1/${themeId}`,
    layers: { basePlate: `${themeId}-test-base`, header: null, frame: null, midground: retainedOverlay ? [`${themeId}-test-overlay`] : [], foreground: [] },
    frame: { capInsets: { top: 0, right: 0, bottom: 0, left: 0 }, legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"] },
    bindings: []
  };
}

function simpleSurfaces(themeId: (typeof additionalCinematicThemes)[number]): ThemeAssetSurface[] {
  const ids = themeId === "living-canopy" || themeId === "bathysphere" || themeId === "moonlit-archive"
    ? [`${themeId}-test-base`, `${themeId}-test-overlay`]
    : [`${themeId}-test-base`];
  return ids.map((id, index) => ({ id, role: index === 0 ? "basePlate" : "midground", kind: "image", image: document.createElement("img"), width: 32, height: 32, sha256: "a".repeat(64) }));
}

function simpleCandidate(themeId: (typeof additionalCinematicThemes)[number]) {
  const themeComposition = simplePackage(themeId);
  const themeSurfaces = simpleSurfaces(themeId);
  return {
    theme: themeId,
    generation: 1,
    composition: themeComposition,
    handle: { theme: themeId, decodedBytes: 4096, sources: [], surfaces: themeSurfaces, released: false, release: () => undefined }
  };
}

const composition: RuntimeThemePackage = {
  themeId: "living-canopy-cinematic",
  scenePlanId: "scene-v1/living-canopy-cinematic",
  layers: { basePlate: "canopy-cinematic-environment-v1", header: null, frame: null, midground: ["canopy-cinematic-foliage-v1"], foreground: [] },
  frame: { capInsets: { top: 0, right: 0, bottom: 0, left: 0 }, legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"] },
  bindings: []
};

function surfaces(): ThemeAssetSurface[] {
  return ["canopy-cinematic-environment-v1", "canopy-cinematic-foliage-v1"].map((id, index) => ({
    id, role: index === 0 ? "basePlate" : "midground", kind: "image", image: document.createElement("img"), width: 32, height: 32, sha256: "c".repeat(64)
  }));
}

beforeEach(() => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  document.querySelectorAll("[data-cinematic-test-styles]").forEach(element => element.remove());
  vi.restoreAllMocks();
  performanceLatch.resetForDiagnostics();
});

describe("Canopy cinematic integration", () => {
  it.each(["solstice", "orbital", "studio", "voltage", "stillwater", "playhouse"] as const)("delegates %s Home video to its content owner without mounting a duplicate", themeId => {
    const view = render(<ThemeStage visualTheme={themeId} composition={simplePackage(themeId)} surfaces={simpleSurfaces(themeId)} motionLevel="cinematic" sceneMotionOwner="content">Home</ThemeStage>);
    expect(view.container.querySelectorAll("video")).toHaveLength(0);
    expect(view.container.querySelector('[data-decoded-theme-surface]')).not.toBeInTheDocument();
  });
  it.each(additionalCinematicThemes)("mounts %s video only in Cinematic and restores the prior stage scene on exit", themeId => {
    const themeComposition = simplePackage(themeId);
    const themeSurfaces = simpleSurfaces(themeId);
    const view = render(<ThemeStage visualTheme={themeId} composition={themeComposition} surfaces={themeSurfaces} motionLevel="still" sceneMotionOwner="stage">Home</ThemeStage>);
    expect(view.container.querySelectorAll("video")).toHaveLength(0);

    view.rerender(<ThemeStage visualTheme={themeId} composition={themeComposition} surfaces={themeSurfaces} motionLevel="ambient" sceneMotionOwner="stage">Home</ThemeStage>);
    expect(view.container.querySelectorAll("video")).toHaveLength(0);

    view.rerender(<ThemeStage visualTheme={themeId} composition={themeComposition} surfaces={themeSurfaces} motionLevel="cinematic" sceneMotionOwner="stage">Home</ThemeStage>);
    expect(view.container.querySelectorAll("video")).toHaveLength(1);
    const loopPath = themeId === "living-canopy" ? "living-canopy-cinematic/loop.mp4" : `${themeId}/cinematic-loop-v1.mp4`;
    expect(view.container.querySelector("video")).toHaveAttribute("src", expect.stringContaining(loopPath));
    expect(view.container.querySelector("[data-theme-stage]" )).toHaveAttribute("data-cinematic-backdrop-active", "true");
    expect(view.container.querySelector(`[data-decoded-theme-surface="${themeId}-test-base"]`)).not.toBeInTheDocument();
    if (themeId === "living-canopy") {
      expect(view.container.querySelector('[data-decoded-theme-surface="living-canopy-test-overlay"]')).not.toBeInTheDocument();
    } else if (themeId === "bathysphere" || themeId === "moonlit-archive") {
      expect(view.container.querySelector(`[data-decoded-theme-surface="${themeId}-test-overlay"]`)).toBeInTheDocument();
    }

    view.rerender(<ThemeStage visualTheme={themeId} composition={themeComposition} surfaces={themeSurfaces} motionLevel="ambient" sceneMotionOwner="stage">Home</ThemeStage>);
    expect(view.container.querySelectorAll("video")).toHaveLength(0);
    expect(view.container.querySelector("[data-theme-stage]" )).not.toHaveAttribute("data-cinematic-backdrop-active");
    if (["solstice", "orbital", "studio", "voltage", "stillwater", "playhouse"].includes(themeId)) expect(view.container.querySelector(`[data-decoded-theme-surface="${themeId}-test-base"]`)).toBeInTheDocument();
    else expect(view.container.querySelector('[data-theme-layer="midground"] [data-authored-scenery], [data-theme-layer="midground"] [data-scene-runtime], [data-theme-layer="midground"] [data-decoded-theme-surface]')).toBeInTheDocument();
  });

  it.each(additionalCinematicThemes)("mounts %s video only in the Cinematic Settings preview and restores prior preview art", themeId => {
    const candidate = simpleCandidate(themeId);
    const view = render(<ThemePreview visualTheme={themeId} colorScheme="night" motionLevel="ambient" candidate={candidate} />);
    expect(view.container.querySelectorAll("video")).toHaveLength(0);

    view.rerender(<ThemePreview visualTheme={themeId} colorScheme="night" motionLevel="cinematic" candidate={candidate} />);
    expect(view.container.querySelectorAll("video")).toHaveLength(1);
    const loopPath = themeId === "living-canopy" ? "living-canopy-cinematic/loop.mp4" : `${themeId}/cinematic-loop-v1.mp4`;
    expect(view.container.querySelector("video")).toHaveAttribute("src", expect.stringContaining(loopPath));
    expect(screen.getByTestId("theme-preview")).toHaveAttribute("data-cinematic-backdrop-active", "true");
    expect(view.container.querySelector('[data-preview-base]')).not.toBeInTheDocument();

    view.rerender(<ThemePreview visualTheme={themeId} colorScheme="night" motionLevel="still" candidate={candidate} />);
    expect(view.container.querySelectorAll("video")).toHaveLength(0);
    expect(screen.getByTestId("theme-preview")).not.toHaveAttribute("data-cinematic-backdrop-active");
    expect(view.container.querySelector('[data-preview-base], [data-authored-scenery], [data-scene-runtime]')).toBeInTheDocument();
  });

  it("does not let a Cinematic Home stage hide an Ambient Gallery Settings preview", () => {
    const stylesheet = document.createElement("style");
    stylesheet.dataset.cinematicTestStyles = "true";
    stylesheet.textContent = cinematicThemeBackgroundCss;
    document.head.append(stylesheet);
    const stageTheme = "techno";
    const previewTheme = "open-house";
    const view = render(
      <ThemeStage
        visualTheme={stageTheme}
        composition={simplePackage(stageTheme)}
        surfaces={simpleSurfaces(stageTheme)}
        motionLevel="cinematic"
        sceneMotionOwner="stage"
      >
        <ThemePreview visualTheme={previewTheme} colorScheme="night" motionLevel="ambient" candidate={simpleCandidate(previewTheme)} />
      </ThemeStage>
    );

    const preview = screen.getByTestId("theme-preview");
    const galleryRoom = preview.querySelector(".scenery-gallery-room");
    expect(preview).not.toHaveAttribute("data-cinematic-backdrop-active");
    expect(preview.querySelector("video")).not.toBeInTheDocument();
    expect(galleryRoom).toBeInTheDocument();
    expect(getComputedStyle(galleryRoom!).display).not.toBe("none");
    expect(view.container.querySelector('[data-theme-stage]')).toHaveAttribute("data-cinematic-backdrop-active", "true");
  });

  it("keeps the two legacy cinematic variants mounted in Still and playable in Ambient", () => {
    const view = render(<ThemeStage visualTheme="living-canopy-cinematic" composition={composition} surfaces={surfaces()} motionLevel="still">Home</ThemeStage>);
    expect(view.container.querySelectorAll("video")).toHaveLength(1);
    expect(view.container.querySelector('[data-cinematic-background]')).toHaveAttribute("data-cinematic-state", "poster");
    expect(view.container.querySelector('[data-decoded-theme-surface="canopy-cinematic-environment-v1"]')).toBeInTheDocument();
    view.rerender(<ThemeStage visualTheme="living-canopy-cinematic" composition={composition} surfaces={surfaces()} motionLevel="ambient">Home</ThemeStage>);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  it.each([{ reducedMotion: true }, { safeMode: true }, { suspended: true }])("keeps a newly added Cinematic backdrop on its poster under explicit constraints: %j", override => {
    const themeId = "open-house";
    const view = render(<ThemeStage visualTheme={themeId} composition={simplePackage(themeId)} surfaces={simpleSurfaces(themeId)} motionLevel="cinematic" {...override}>Home</ThemeStage>);
    expect(view.container.querySelectorAll("video")).toHaveLength(1);
    expect(view.container.querySelector('[data-cinematic-background]')).toHaveAttribute("data-cinematic-state", "poster");
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });

  it("does not mount the newly added backdrop in forced colors", () => {
    const themeId = "open-house";
    const view = render(<ThemeStage visualTheme={themeId} composition={simplePackage(themeId)} surfaces={simpleSurfaces(themeId)} motionLevel="cinematic" forcedColors>Home</ThemeStage>);
    expect(view.container.querySelector("video")).not.toBeInTheDocument();
    expect(view.container.querySelector("[data-theme-stage]" )).not.toHaveAttribute("data-cinematic-backdrop-active");
  });

  it("plays Aurora Falls on stage without honoring the UI performance latch", () => {
    const aurora = { ...composition, themeId: "aurora-falls-cinematic" as const, scenePlanId: "scene-v1/aurora-falls-cinematic" as const, layers: { ...composition.layers, basePlate: "aurora-falls-environment-v1", midground: [] } };
    const auroraSurfaces = [{ ...surfaces()[0], id: "aurora-falls-environment-v1" }];
    const view = render(<ThemeStage visualTheme="aurora-falls-cinematic" composition={aurora} surfaces={auroraSurfaces} motionLevel="cinematic" sceneMotionOwner="stage">Home</ThemeStage>);
    expect(view.container.querySelector("[data-cinematic-background='aurora-falls-cinematic']")).toBeTruthy();
  });

  it("plays the Aurora Falls candidate in Settings and honors still motion", () => {
    const aurora = { ...composition, themeId: "aurora-falls-cinematic" as const, scenePlanId: "scene-v1/aurora-falls-cinematic" as const, layers: { ...composition.layers, basePlate: "aurora-falls-environment-v1", midground: [] } };
    const auroraSurfaces = [{ ...surfaces()[0], id: "aurora-falls-environment-v1" }];
    const candidate = { theme: "aurora-falls-cinematic" as const, generation: 1, composition: aurora,
      handle: { theme: "aurora-falls-cinematic" as const, decodedBytes: 8192, sources: [], surfaces: auroraSurfaces, released: false, release: () => undefined } };
    const view = render(<ThemePreview visualTheme="aurora-falls-cinematic" colorScheme="night" motionLevel="cinematic" candidate={candidate} performanceLatched />);
    expect(view.container.querySelector("[data-cinematic-background='aurora-falls-cinematic']")).toBeTruthy();
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    view.rerender(<ThemePreview visualTheme="aurora-falls-cinematic" colorScheme="night" motionLevel="still" candidate={candidate} />);
    expect(view.container.querySelector("[data-cinematic-state='poster']")).toBeTruthy();
  });
  it.each(["stage", "content"] as const)("uses one video background without duplicate foliage for %s ownership despite the UI latch", sceneMotionOwner => {
    const view = render(<ThemeStage visualTheme="living-canopy-cinematic" composition={composition} surfaces={surfaces()} motionLevel="cinematic" sceneMotionOwner={sceneMotionOwner}><button>Open Home</button></ThemeStage>);
    const video = view.container.querySelector("video");
    expect(video).toBeInstanceOf(HTMLVideoElement);
    fireEvent.loadedData(video!);
    expect(view.container.querySelector('[data-theme-layer="base-plate"] [data-cinematic-background]')).toHaveAttribute("data-cinematic-state", "playing");
    expect(view.container.querySelectorAll("video")).toHaveLength(1);
    expect(view.container.querySelector('[data-decoded-theme-surface="canopy-cinematic-foliage-v1"]')).not.toBeInTheDocument();
    expect(view.container.querySelector('[data-scene-runtime]')).not.toBeInTheDocument();
    act(() => performanceLatch.record({ atMs: 5000, presentedFrames: 120 }));
    expect(view.container.querySelector('[data-cinematic-background]')).toHaveAttribute("data-cinematic-state", "playing");
    expect(screen.getByRole("button", { name: "Open Home" })).toBeVisible();
  });

  it.each([{ motionLevel: "still" as const }, { reducedMotion: true }, { safeMode: true }, { suspended: true }])("keeps the stage poster when explicitly disabled: %j", override => {
    const view = render(<ThemeStage visualTheme="living-canopy-cinematic" composition={composition} surfaces={surfaces()} motionLevel="cinematic" {...override}>Settings</ThemeStage>);
    expect(view.container.querySelector('[data-cinematic-background]')).toHaveAttribute("data-cinematic-state", "poster");
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });

  it("removes cinematic decoration in forced colors and leaves original Canopy rendering unchanged", () => {
    const view = render(<ThemeStage visualTheme="living-canopy-cinematic" composition={composition} surfaces={surfaces()} motionLevel="cinematic" forcedColors>Settings</ThemeStage>);
    expect(view.container.querySelector('[data-cinematic-background]')).not.toBeInTheDocument();
    const original: RuntimeThemePackage = { ...composition, themeId: "living-canopy", scenePlanId: "scene-v1/living-canopy" };
    view.rerender(<ThemeStage visualTheme="living-canopy" composition={original} surfaces={surfaces()} motionLevel="ambient">Settings</ThemeStage>);
    expect(view.container.querySelector('[data-cinematic-background]')).not.toBeInTheDocument();
    expect(view.container.querySelector('.canopy-stage-foliage-animated')).toBeInTheDocument();
  });

  it("keeps cinematic preview playback independent of the UI latch without a false pause notice", () => {
    const candidate = { theme: "living-canopy-cinematic" as const, generation: 1, composition,
      handle: { theme: "living-canopy-cinematic" as const, decodedBytes: 8192, sources: [], surfaces: surfaces(), released: false, release: () => undefined } };
    const view = render(<ThemePreview visualTheme="living-canopy-cinematic" colorScheme="day" motionLevel="cinematic" candidate={candidate} />);
    expect(view.container.querySelector("video")).toBeInstanceOf(HTMLVideoElement);
    fireEvent.loadedData(view.container.querySelector("video")!);
    act(() => performanceLatch.record({ atMs: 5000, presentedFrames: 120 }));
    expect(screen.getByTestId("theme-preview")).toHaveAttribute("data-preview-suppressed", "false");
    expect(view.container.querySelector('[data-cinematic-background]')).toHaveAttribute("data-cinematic-state", "playing");
    expect(screen.queryByRole("button", { name: "Retry motion" })).not.toBeInTheDocument();
    view.rerender(<ThemePreview visualTheme="living-canopy-cinematic" colorScheme="day" motionLevel="still" candidate={candidate} />);
    expect(view.container.querySelector('[data-cinematic-background]')).toHaveAttribute("data-cinematic-state", "poster");
    view.rerender(<ThemePreview visualTheme="living-canopy-cinematic" colorScheme="day" motionLevel="cinematic" candidate={candidate} forcedColors />);
    expect(view.container.querySelector('[data-cinematic-background]')).not.toBeInTheDocument();
  });

  it.each([{ reducedMotion: true }, { safeMode: true }, { suspended: true }])("keeps preview playback paused under explicit constraints: %j", override => {
    const candidate = { theme: "living-canopy-cinematic" as const, generation: 1, composition,
      handle: { theme: "living-canopy-cinematic" as const, decodedBytes: 8192, sources: [], surfaces: surfaces(), released: false, release: () => undefined } };
    const view = render(<ThemePreview visualTheme="living-canopy-cinematic" colorScheme="day" motionLevel="cinematic" candidate={candidate} {...override} />);
    expect(view.container.querySelector('[data-cinematic-background]')).toHaveAttribute("data-cinematic-state", "poster");
    expect(HTMLMediaElement.prototype.play).not.toHaveBeenCalled();
  });
});
