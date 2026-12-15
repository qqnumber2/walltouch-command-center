import { act, fireEvent, render, screen } from "@testing-library/react";
import { drawNineSlice, ThemeStage } from "./ThemeStage";
import { ThemeRouteSurface } from "./ThemeRouteSurface";
import type { RuntimeThemePackage } from "./runtimeThemeComposition";
import { packageForTheme, parseRuntimeThemeComposition } from "./runtimeThemeComposition";
import themeComposition from "../../assets/themes/composition.json";
import themeManifest from "../../assets/themes/manifest.json";
import { performanceLatch } from "./performanceLatch";
import { themeManifestSchema } from "../../../shared/themeManifest";
import type { ThemeAssetSurface } from "./themeAssetLoader";

const runtimeComposition = parseRuntimeThemeComposition(themeComposition, themeManifestSchema.parse(themeManifest).assets);

describe("ThemeStage", () => {
  it("leaves header ownership with authored Home while preserving it on ordinary routes", () => {
    const composition: RuntimeThemePackage = {
      ...packageForTheme(runtimeComposition, "nature")!,
      layers: { basePlate: "test-base", header: "test-header", frame: null, midground: ["test-header"], foreground: [] },
      bindings: []
    };
    const surfaces: ThemeAssetSurface[] = ["test-base", "test-header"].map((id, index) => ({
      id, role: index === 0 ? "basePlate" : "midground", kind: "image", image: document.createElement("img"), width: 32, height: 32, sha256: "c".repeat(64)
    }));
    const view = render(<ThemeStage visualTheme="nature" composition={composition} surfaces={surfaces} sceneMotionOwner="content"><button>Open calendar</button></ThemeStage>);
    expect(view.container.querySelector('[data-decoded-theme-surface="test-header"]')).not.toBeInTheDocument();
    expect(view.container.querySelector('[data-decoded-theme-surface="test-base"]')).toBeInTheDocument();
    view.rerender(<ThemeStage visualTheme="nature" composition={composition} surfaces={surfaces} sceneMotionOwner="stage"><button>Open calendar</button></ThemeStage>);
    expect(view.container.querySelectorAll('[data-decoded-theme-surface="test-header"]')).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Open calendar" })).toBeVisible();
  });
  const bathysphereComposition: RuntimeThemePackage = {
    ...packageForTheme(runtimeComposition, "bathysphere")!,
    layers: { basePlate: "bathysphere-environment-v2", header: null, frame: null, midground: ["bathysphere-jellyfish-v2"], foreground: [] },
    bindings: []
  };
  function bathysphereSurfaces(): ThemeAssetSurface[] {
    return ["bathysphere-environment-v2", "bathysphere-jellyfish-v2"].map((id, index) => ({
      id, role: index === 0 ? "basePlate" : "midground", kind: "image", image: document.createElement("img"), width: 32, height: 32, sha256: "b".repeat(64)
    }));
  }
  it.each(["stage", "content"] as const)("keeps Bathysphere's retained jellyfish moving without duplicate scene owners: %s", (sceneMotionOwner) => {
    const view = render(<ThemeStage visualTheme="bathysphere" composition={bathysphereComposition} surfaces={bathysphereSurfaces()} motionLevel="ambient" sceneMotionOwner={sceneMotionOwner}><button>Open Home</button></ThemeStage>);
    expect(view.container.querySelector('.bathysphere-stage-life')).toHaveAttribute("data-bathysphere-motion", "animated");
    expect([...view.container.querySelectorAll('[data-decoded-theme-surface]')].map(node => node.getAttribute('data-decoded-theme-surface'))).toEqual(["bathysphere-environment-v2", "bathysphere-jellyfish-v2"]);
    expect(view.container.querySelector('[data-scene-runtime]')).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Home" })).toBeVisible();
  });
  it.each([{ motionLevel: "still" as const }, { reducedMotion: true }, { safeMode: true }, { suspended: true }])("stops retained Bathysphere motion when disabled: %j", (override) => {
    const view = render(<ThemeStage visualTheme="bathysphere" composition={bathysphereComposition} surfaces={bathysphereSurfaces()} motionLevel="ambient" {...override}>Settings</ThemeStage>);
    expect(view.container.querySelector('.bathysphere-stage-life')).toHaveAttribute("data-bathysphere-motion", "still");
  });
  it("pauses Bathysphere on hide/latch and removes art in forced colors", () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    performanceLatch.resetForDiagnostics();
    try {
      const surfaces = bathysphereSurfaces();
      const view = render(<ThemeStage visualTheme="bathysphere" composition={bathysphereComposition} surfaces={surfaces} motionLevel="ambient">Settings</ThemeStage>);
      const motion = () => view.container.querySelector('.bathysphere-stage-life');
      expect(motion()).toHaveAttribute("data-bathysphere-motion", "animated");
      visibility.mockReturnValue("hidden");
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(motion()).toHaveAttribute("data-bathysphere-motion", "still");
      visibility.mockReturnValue("visible");
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(motion()).toHaveAttribute("data-bathysphere-motion", "animated");
      act(() => performanceLatch.record({ atMs: 5000, presentedFrames: 100 }));
      expect(motion()).toHaveAttribute("data-bathysphere-motion", "still");
      view.rerender(<ThemeStage visualTheme="bathysphere" composition={bathysphereComposition} surfaces={surfaces} motionLevel="ambient" forcedColors>Settings</ThemeStage>);
      expect(view.container.querySelector('[data-decoded-theme-surface]')).not.toBeInTheDocument();
      view.unmount();
    } finally { visibility.mockRestore(); act(() => performanceLatch.resetForDiagnostics()); }
  });
  const archiveComposition: RuntimeThemePackage = {
    ...packageForTheme(runtimeComposition, "moonlit-archive")!,
    layers: { basePlate: "archive-environment-v2", header: null, frame: null, midground: ["archive-astrolabe-v2", "archive-page-v2"], foreground: [] },
    bindings: []
  };
  function archiveSurfaces(): ThemeAssetSurface[] {
    return ["archive-environment-v2", "archive-astrolabe-v2", "archive-page-v2"].map((id, index) => ({
      id, role: index === 0 ? "basePlate" : "midground", kind: "image", image: document.createElement("img"), width: 32, height: 32, sha256: "a".repeat(64)
    }));
  }
  it.each(["stage", "content"] as const)("retains Archive's three decoded surfaces without a duplicate scene runtime for %s ownership", (sceneMotionOwner) => {
    const view = render(<ThemeStage visualTheme="moonlit-archive" composition={archiveComposition} surfaces={archiveSurfaces()} motionLevel="ambient" sceneMotionOwner={sceneMotionOwner}><button>Connect service</button></ThemeStage>);
    expect([...view.container.querySelectorAll('[data-decoded-theme-surface]')].map(node => node.getAttribute('data-decoded-theme-surface'))).toEqual(["archive-environment-v2", "archive-astrolabe-v2", "archive-page-v2"]);
    expect(view.container.querySelector('[data-scene-runtime]')).not.toBeInTheDocument();
    expect(view.container.querySelector('.archive-stage-ornaments')).toHaveAttribute("data-archive-motion", "animated");
    expect(screen.getByRole("button", { name: "Connect service" })).toBeVisible();
  });
  it.each([{ motionLevel: "still" as const }, { reducedMotion: true }, { safeMode: true }, { suspended: true }])("stops retained Archive motion when disabled: %j", (override) => {
    const view = render(<ThemeStage visualTheme="moonlit-archive" composition={archiveComposition} surfaces={archiveSurfaces()} motionLevel="ambient" {...override}>Settings</ThemeStage>);
    expect(view.container.querySelector('.archive-stage-ornaments')).toHaveAttribute("data-archive-motion", "still");
  });
  it("stops Archive motion on hide or the performance latch and removes artwork in forced colors", () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    performanceLatch.resetForDiagnostics();
    try {
      const surfaces = archiveSurfaces();
      const view = render(<ThemeStage visualTheme="moonlit-archive" composition={archiveComposition} surfaces={surfaces} motionLevel="ambient">Settings</ThemeStage>);
      const motion = () => view.container.querySelector('.archive-stage-ornaments');
      expect(motion()).toHaveAttribute("data-archive-motion", "animated");
      visibility.mockReturnValue("hidden");
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(motion()).toHaveAttribute("data-archive-motion", "still");
      visibility.mockReturnValue("visible");
      act(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(motion()).toHaveAttribute("data-archive-motion", "animated");
      act(() => performanceLatch.record({ atMs: 5000, presentedFrames: 100 }));
      expect(motion()).toHaveAttribute("data-archive-motion", "still");
      view.rerender(<ThemeStage visualTheme="moonlit-archive" composition={archiveComposition} surfaces={surfaces} motionLevel="ambient" forcedColors>Settings</ThemeStage>);
      expect(view.container.querySelector('[data-decoded-theme-surface]')).not.toBeInTheDocument();
      view.unmount();
    } finally { visibility.mockRestore(); act(() => performanceLatch.resetForDiagnostics()); }
  });
  it("uses Gallery's room scenery instead of animating legacy wallpaper copies", () => {
    const composition = packageForTheme(runtimeComposition, "open-house");
    const view = render(<ThemeStage visualTheme="open-house" composition={composition} motionLevel="ambient"><button>Connect Google</button></ThemeStage>);
    expect(view.container.querySelector('[data-authored-scenery="open-house"]')).toHaveAttribute("data-scenery-motion", "animated");
    expect(view.container.querySelector('[data-scene-runtime]')).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect Google" })).toBeVisible();
    view.rerender(<ThemeStage visualTheme="open-house" composition={composition} motionLevel="still"><button>Connect Google</button></ThemeStage>);
    expect(view.container.querySelector('[data-authored-scenery="open-house"]')).toHaveAttribute("data-scenery-motion", "still");
  });
  it("keeps Prism backdrop motion available behind nonzero Settings controls", () => {
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const large = this.hasAttribute("data-theme-stage") || this.hasAttribute("data-route-scroll-owner");
      if (this.tagName === "BUTTON") return { x: 50, y: 160, left: 50, top: 160, right: 130, bottom: 200, width: 80, height: 40, toJSON: () => ({}) };
      return { x: 0, y: 0, left: 0, top: 0, right: large ? 200 : 0, bottom: large ? 400 : 0, width: large ? 200 : 0, height: large ? 400 : 0, toJSON: () => ({}) };
    });
    try {
      const view = render(<ThemeStage visualTheme="colorful" composition={packageForTheme(runtimeComposition, "colorful")} motionLevel="cinematic"><ThemeRouteSurface theme="colorful" route="settings" label="Settings"><button>Connect Google</button></ThemeRouteSurface></ThemeStage>);
      expect(screen.getByRole("region", { name: "Settings" })).toHaveAttribute("tabindex", "0");
      expect(view.container.querySelector('.prism-light-effects')).toHaveAttribute("data-light-motion", "animated");
      expect(view.container.querySelector('[data-scene-runtime]')).not.toBeInTheDocument();
      view.rerender(<ThemeStage visualTheme="colorful" composition={packageForTheme(runtimeComposition, "colorful")} motionLevel="cinematic" suspended><button>Connect Google</button></ThemeStage>);
      expect(view.container.querySelector('.prism-light-effects')).toHaveAttribute("data-light-motion", "still");
    } finally { rect.mockRestore(); }
  });

  it("reconstructs motion when DPI changes even if physical stage dimensions stay equal", () => {
    const original = Object.getOwnPropertyDescriptor(window, "devicePixelRatio")!;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1 });
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      const width = this.hasAttribute("data-theme-stage") ? 200 / window.devicePixelRatio : 0;
      return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: width * 2, width, height: width * 2, toJSON: () => ({}) };
    });
    try {
      const view = render(<ThemeStage visualTheme="techno" composition={packageForTheme(runtimeComposition, "techno")} motionLevel="cinematic"><button>Settings</button></ThemeStage>);
      const daylight = view.container.querySelector('[data-scene-id="reactor-a"]');
      expect(daylight).not.toBeNull();
      Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 2 });
      act(() => window.dispatchEvent(new Event("resize")));
      expect(view.container.querySelector('[data-scene-id="reactor-a"]')).not.toBe(daylight);
    } finally { rect.mockRestore(); Object.defineProperty(window, "devicePixelRatio", original); }
  });
  it.each([
    { sceneMotionOwner: "content" as const, visualTheme: "open-house" as const },
    { sceneMotionOwner: "stage" as const, visualTheme: "nature" as const }
  ])("does not measure interface bounds when no stage runtime consumes them: %j", (props) => {
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect");
    try {
      const view = render(<ThemeStage {...props} composition={packageForTheme(runtimeComposition, props.visualTheme)}><button>Open settings</button></ThemeStage>);
      expect(rect).not.toHaveBeenCalled();
      act(() => window.dispatchEvent(new Event("resize")));
      expect(rect).not.toHaveBeenCalled();
      view.unmount();
    } finally { rect.mockRestore(); }
  });

  it("disconnects geometry work for content ownership and measures again when stage motion returns", () => {
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect");
    try {
      const view = render(<ThemeStage visualTheme="techno" composition={packageForTheme(runtimeComposition, "techno")}><button>Open settings</button></ThemeStage>);
      expect(rect).toHaveBeenCalled();
      view.rerender(<ThemeStage visualTheme="techno" composition={packageForTheme(runtimeComposition, "techno")} sceneMotionOwner="content"><button>Open settings</button></ThemeStage>);
      rect.mockClear();
      act(() => window.dispatchEvent(new Event("resize")));
      expect(rect).not.toHaveBeenCalled();
      view.rerender(<ThemeStage visualTheme="techno" composition={packageForTheme(runtimeComposition, "techno")}><button>Open settings</button></ThemeStage>);
      expect(rect).toHaveBeenCalled();
      view.unmount();
    } finally { rect.mockRestore(); }
  });

  it("falls back to static scenery when its own frame stream is too slow", () => {
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    let onFrame: FrameRequestCallback = () => undefined;
    const requestFrame = vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => { onFrame = callback; return 1; });
    const cancelFrame = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);
    performanceLatch.resetForDiagnostics();
    try {
      const view = render(<ThemeStage visualTheme="nature" motionLevel="ambient" composition={packageForTheme(runtimeComposition, "nature")}>Settings</ThemeStage>);
      act(() => onFrame(0));
      act(() => onFrame(2000));
      act(() => onFrame(7000));
      expect(view.container.querySelector("[data-authored-scenery]")).toHaveAttribute("data-scenery-motion", "still");
      view.unmount();
    } finally {
      act(() => performanceLatch.resetForDiagnostics());
      requestFrame.mockRestore(); cancelFrame.mockRestore(); focus.mockRestore();
    }
  });

  it("stops authored scenery when the document hides and resumes only while visible", () => {
    const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    try {
    const composition = packageForTheme(runtimeComposition, "nature");
    const view = render(<ThemeStage visualTheme="nature" motionLevel="ambient" composition={composition}>Settings</ThemeStage>);
    expect(view.container.querySelector("[data-authored-scenery]")).toHaveAttribute("data-scenery-motion", "animated");
    visibility.mockReturnValue("hidden");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(view.container.querySelector("[data-authored-scenery]")).toHaveAttribute("data-scenery-motion", "still");
    visibility.mockReturnValue("visible");
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(view.container.querySelector("[data-authored-scenery]")).toHaveAttribute("data-scenery-motion", "animated");
    } finally { visibility.mockRestore(); }
  });

  it("honors the shared performance latch without resuming on a theme change", () => {
    performanceLatch.resetForDiagnostics();
    try {
      const view = render(<ThemeStage visualTheme="nature" motionLevel="ambient" composition={packageForTheme(runtimeComposition, "nature")}>Settings</ThemeStage>);
      act(() => performanceLatch.record({ atMs: 5000, presentedFrames: 100 }));
      expect(view.container.querySelector("[data-authored-scenery]")).toHaveAttribute("data-scenery-motion", "still");
      view.rerender(<ThemeStage visualTheme="fantasy" motionLevel="ambient" composition={packageForTheme(runtimeComposition, "fantasy")}>Settings</ThemeStage>);
      expect(view.container.querySelector("[data-authored-scenery]")).toHaveAttribute("data-scenery-motion", "still");
    } finally { act(() => performanceLatch.resetForDiagnostics()); }
  });

  it.each(["deep-space", "deep-sea", "nature", "fantasy"] as const)("replaces %s wallpaper-copy sprites with pointer-transparent authored scenery", (theme) => {
    const composition = packageForTheme(runtimeComposition, theme);
    const view = render(<ThemeStage visualTheme={theme} motionLevel="ambient" composition={composition}><button>Connect service</button></ThemeStage>);
    const scenery = view.container.querySelector("[data-authored-scenery]");
    expect(scenery).toHaveAttribute("data-authored-scenery", theme);
    expect(scenery).toHaveAttribute("aria-hidden", "true");
    expect(scenery).toHaveStyle({ pointerEvents: "none" });
    expect(view.container.querySelector("[data-scene-runtime]")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Connect service" })).toBeVisible();

    view.rerender(<ThemeStage visualTheme={theme} motionLevel="ambient" sceneMotionOwner="content" composition={composition}><button>Connect service</button></ThemeStage>);
    expect(view.container.querySelector("[data-authored-scenery]")).not.toBeInTheDocument();
    expect(view.container.querySelector("[data-scene-runtime]")).not.toBeInTheDocument();
  });

  it.each([
    { motionLevel: "still" as const }, { reducedMotion: true }, { suspended: true }, { safeMode: true }
  ])("keeps authored scenery static when motion is disabled: %j", (override) => {
    const composition = packageForTheme(runtimeComposition, "nature");
    const view = render(<ThemeStage visualTheme="nature" motionLevel="ambient" composition={composition} {...override}><button>Open settings</button></ThemeStage>);
    expect(view.container.querySelector("[data-authored-scenery]")).toHaveAttribute("data-scenery-motion", "still");
  });

  it("draws frames as nine slices so corners never stretch", () => {
    const drawImage = vi.fn();
    drawNineSlice({ drawImage } as unknown as CanvasRenderingContext2D, {} as CanvasImageSource, 768, 1152, 300, 200, { top: 96, right: 96, bottom: 96, left: 96 });
    expect(drawImage).toHaveBeenCalledTimes(9);
    expect(drawImage).toHaveBeenNthCalledWith(1, expect.anything(), 0, 0, 96, 96, 0, 0, 96, 96);
    expect(drawImage).toHaveBeenNthCalledWith(9, expect.anything(), 672, 1056, 96, 96, 204, 104, 96, 96);
  });

  it("keeps the live interface between pointer-transparent decorative layers", () => {
    render(<ThemeStage><button>Open recipes</button></ThemeStage>);

    expect([...document.querySelectorAll("[data-theme-layer]")].map((element) => element.getAttribute("data-theme-layer"))).toEqual([
      "base-plate",
      "midground",
      "interface-integration",
      "interface",
      "foreground-ornament"
    ]);
    expect(screen.getByRole("button", { name: "Open recipes" })).toBeVisible();
    for (const layer of document.querySelectorAll<HTMLElement>("[data-theme-layer]:not([data-theme-layer='interface'])")) {
      expect(layer).toHaveAttribute("aria-hidden", "true");
      expect(layer).toHaveAttribute("tabindex", "-1");
      expect(layer.style.pointerEvents).toBe("none");
    }
    expect(document.querySelector('[data-theme-layer="base-plate"]')).toHaveStyle({ zIndex: 0 });
    expect(document.querySelector('[data-theme-layer="midground"]')).toHaveStyle({ zIndex: 1 });
    expect(document.querySelector('[data-theme-layer="interface-integration"]')).toHaveStyle({ zIndex: 2 });
    expect(document.querySelector('[data-theme-layer="interface"]')).toHaveStyle({ zIndex: 3 });
    expect(document.querySelector('[data-theme-layer="foreground-ornament"]')).toHaveStyle({ zIndex: 4 });
  });

  it("publishes the current Today proof fixture identity through qualification diagnostics", () => {
    render(<ThemeStage qualificationDiagnosticsEnabled contentFixture="today-proof-v1"><button>Open recipes</button></ThemeStage>);

    expect(document.querySelector("[data-theme-stage]")).toHaveAttribute("data-content-fixture", "today-proof-v1");
  });

  it("fails closed when the live stage geometry has zero size", () => {
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) });
    render(<ThemeStage visualTheme="techno" motionLevel="cinematic" composition={packageForTheme(runtimeComposition, "techno")}><button>Open recipes</button></ThemeStage>);

    expect(document.querySelector('[data-scene-runtime="true"]')).toBeInTheDocument();
    expect(document.querySelectorAll("[data-testid='scene-instance']")).toHaveLength(0);
    rect.mockRestore();
  });

  it("hands immutable live card geometry only to decorative integration layers", () => {
    const frame = Object.freeze([
      Object.freeze({
        moduleId: "today" as const,
        rect: Object.freeze({ x: 10, y: 20, width: 300, height: 200 }),
        anchor: Object.freeze({ x: 0, y: 0 }),
        span: Object.freeze({ width: 1, height: 0.25 })
      })
    ]);
    render(<ThemeStage homeGeometryFrame={frame}><button>Open recipes</button></ThemeStage>);

    const integration = document.querySelector('[data-theme-layer="interface-integration"]') as HTMLElement;
    const foreground = document.querySelector('[data-theme-layer="foreground-ornament"]') as HTMLElement;
    for (const layer of [integration, foreground]) {
      const guide = layer.querySelector<HTMLElement>('[data-theme-frame-for="today"]');
      expect(guide).toHaveStyle({ left: "10px", top: "20px", width: "300px", height: "200px" });
      expect(guide).toHaveAttribute("data-grid-anchor", "0,0");
      expect(guide).toHaveAttribute("data-grid-span", "1,0.25");
    }
    expect(document.querySelector('[data-theme-layer="interface"] [data-theme-frame-for]')).not.toBeInTheDocument();
  });

  it("persists production surfaces and authenticates the exact package under the live stage", () => {
    const context = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => null);
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.hasAttribute("data-theme-stage")) return { x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 400, width: 200, height: 400, toJSON: () => ({}) };
      return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
    });
    const image = document.createElement("img");
    const composition = {
      themeId: "open-house", scenePlanId: "scene-v1/open-house",
      layers: { basePlate: "gallery-base", header: "gallery-header", frame: "gallery-frame", midground: ["gallery-daylight"], foreground: ["gallery-plant-left", "gallery-plant-right"] },
      frame: { capInsets: { top: 96, right: 96, bottom: 96, left: 96 }, legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"] },
      bindings: [
        { recipeId: "open-house-daylight", assetIds: ["gallery-daylight"], pivot: { x: .5, y: .5 }, overscan: { x: .12, y: 0 }, extent: { x: .12, y: 0 }, corridor: { x: 0, y: .1, width: 1, height: .2 } },
        { recipeId: "open-house-plant-sway", assetIds: ["gallery-plant-left", "gallery-plant-right"], pivot: { x: .5, y: 1 }, overscan: { x: .02, y: .02 }, extent: { x: .02, y: .02 }, corridor: { x: 0, y: .55, width: 1, height: .45 } }
      ]
    } as RuntimeThemePackage;
    const surfaces = [
      { id: "gallery-base", role: "basePlate", sha256: "a".repeat(64), width: 1, height: 1, kind: "image", image },
      { id: "gallery-header", role: "midground", sha256: "b".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") },
      { id: "gallery-frame", role: "frame", sha256: "c".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") },
      { id: "gallery-daylight", role: "midground", sha256: "d".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") },
      { id: "gallery-plant-left", role: "foreground", sha256: "e".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") },
      { id: "gallery-plant-right", role: "foreground", sha256: "f".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") }
    ] as const;
    const frame = Object.freeze([
      Object.freeze({ moduleId: "today" as const, rect: Object.freeze({ x: 10, y: 20, width: 300, height: 200 }), anchor: Object.freeze({ x: 0, y: 0 }), span: Object.freeze({ width: 1, height: .25 }) })
    ]);
    const view = render(<ThemeStage visualTheme="open-house" scheme="day" motionLevel="still" surfaces={surfaces} composition={composition} homeGeometryFrame={frame} qualificationDiagnosticsEnabled><button>Open recipes</button></ThemeStage>);

    const stage = document.querySelector("[data-theme-stage]");
    expect(stage).toHaveAttribute("data-visual-theme", "open-house");
    expect(stage).toHaveAttribute("data-theme-assets-ready", "true");
    expect(stage).toHaveAttribute("data-theme-surface-owner", "stage");
    expect(stage).toHaveAttribute("data-scene-plan-id", "scene-v1/open-house");
    expect(stage).toHaveAttribute("data-scene-recipe-set", "open-house-daylight,open-house-plant-sway");
    expect(stage).toHaveAttribute("data-scene-motion", "still");
    expect(stage?.getAttribute("data-theme-asset-set")?.split(",")).toHaveLength(6);
    expect([...stage!.querySelectorAll("[data-theme-asset-id][data-theme-asset-sha256]")].map((node) => `${node.getAttribute("data-theme-asset-id")}:${node.getAttribute("data-theme-asset-sha256")}`).sort()).toEqual([
      `gallery-frame:${"c".repeat(64)}`
    ]);
    expect(document.querySelector("[data-theme-asset-registry]")).not.toBeInTheDocument();
    expect(document.querySelector('[data-theme-layer="base-plate"] img')).not.toBeInTheDocument();
    expect(document.querySelector('[data-theme-layer="midground"] [data-theme-asset-id="gallery-header"]')).not.toBeInTheDocument();
    expect(document.querySelector('.scenery-gallery-room')).toHaveAttribute("src", expect.stringContaining("gallery-environment.webp"));
    expect(document.querySelector('[data-scene-runtime="true"]')).not.toBeInTheDocument();

    view.rerender(<ThemeStage visualTheme="open-house" motionLevel="ambient" sceneMotionOwner="content" surfaces={surfaces} composition={composition} qualificationDiagnosticsEnabled><button>Open recipes</button></ThemeStage>);
    expect(document.querySelector('[data-scene-runtime="true"]')).not.toBeInTheDocument();
    expect(document.querySelector('[data-theme-layer="base-plate"] img')).toBe(image);
    expect(document.querySelector('[data-theme-layer="midground"] [data-theme-asset-id="gallery-header"]')).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open recipes" })).toBeVisible();
    expect(document.querySelector("[data-theme-stage]")).toHaveAttribute("data-scene-motion-owner", "content");

    view.rerender(<ThemeStage visualTheme="open-house" scheme="day" motionLevel="ambient" surfaces={surfaces} composition={composition} homeGeometryFrame={frame} qualificationDiagnosticsEnabled><button>Open recipes</button></ThemeStage>);
    expect(document.querySelector('[data-authored-scenery="open-house"]')).toHaveAttribute("data-scenery-motion", "animated");
    const legacyLockedInput = { locked: true } as Record<string, unknown>;
    view.rerender(<ThemeStage visualTheme="open-house" scheme="day" motionLevel="ambient" surfaces={surfaces} composition={composition} homeGeometryFrame={frame} qualificationDiagnosticsEnabled {...legacyLockedInput}><button>Open recipes</button></ThemeStage>);
    expect(document.querySelector('[data-authored-scenery="open-house"]')).toHaveAttribute("data-scenery-motion", "animated");
    expect(document.querySelector("[data-theme-stage]")).not.toHaveAttribute("data-scene-locked");
    view.rerender(<ThemeStage visualTheme="open-house" scheme="day" motionLevel="ambient" surfaces={surfaces} composition={composition} homeGeometryFrame={frame} qualificationDiagnosticsEnabled suspended><button>Open recipes</button></ThemeStage>);
    expect(document.querySelectorAll("[data-testid='scene-instance']")).toHaveLength(0);
    expect(document.querySelector("[data-theme-stage]")).toHaveAttribute("data-scene-suspended", "true");
    rect.mockRestore();
    context.mockRestore();
  });

  it("keeps the Gallery room and light layer mounted through resize and nested scrolling", async () => {
    const image = document.createElement("img");
    const composition = {
      themeId: "open-house", scenePlanId: "scene-v1/open-house",
      layers: { basePlate: "gallery-base", header: "gallery-header", frame: "gallery-frame", midground: ["gallery-daylight"], foreground: ["gallery-plant-left", "gallery-plant-right"] },
      frame: { capInsets: { top: 96, right: 96, bottom: 96, left: 96 }, legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"] },
      bindings: [
        { recipeId: "open-house-daylight", assetIds: ["gallery-daylight"], pivot: { x: .5, y: .5 }, overscan: { x: .12, y: 0 }, extent: { x: .12, y: 0 }, corridor: { x: 0, y: .02, width: 1, height: .3 } },
        { recipeId: "open-house-plant-sway", assetIds: ["gallery-plant-left", "gallery-plant-right"], pivot: { x: .5, y: 1 }, overscan: { x: .02, y: .02 }, extent: { x: .02, y: .02 }, corridor: { x: 0, y: .55, width: 1, height: .45 } }
      ]
    } as RuntimeThemePackage;
    const surfaces = [
      { id: "gallery-base", role: "basePlate", sha256: "a".repeat(64), width: 1, height: 1, kind: "image", image },
      { id: "gallery-header", role: "midground", sha256: "b".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") },
      { id: "gallery-frame", role: "frame", sha256: "c".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") },
      { id: "gallery-daylight", role: "midground", sha256: "d".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") },
      { id: "gallery-plant-left", role: "foreground", sha256: "e".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") },
      { id: "gallery-plant-right", role: "foreground", sha256: "f".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") }
    ] as const;
    let buttonTop = 160;
    const rect = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      if (this.hasAttribute("data-theme-stage")) return { x: 0, y: 0, left: 0, top: 0, right: 200, bottom: 400, width: 200, height: 400, toJSON: () => ({}) };
      if (this.tagName === "BUTTON") return { x: 50, y: buttonTop, left: 50, top: buttonTop, right: 130, bottom: buttonTop + 40, width: 80, height: 40, toJSON: () => ({}) };
      return { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) };
    });
    const view = render(<ThemeStage visualTheme="open-house" motionLevel="ambient" surfaces={surfaces} composition={composition}><section aria-label="Scrollable settings"><button>Open recipes</button></section></ThemeStage>);
    const room = view.container.querySelector('.scenery-gallery-room');
    const light = view.container.querySelector('.scenery-atmosphere');
    expect(room).toBeInTheDocument();
    expect(light).toBeInTheDocument();

    buttonTop = 250;
    act(() => window.dispatchEvent(new Event("resize")));
    expect(view.container.querySelector('.scenery-gallery-room')).toBe(room);
    expect(view.container.querySelector('[data-authored-scenery="open-house"]')).toHaveAttribute("data-scenery-motion", "animated");
    buttonTop = 160;
    await act(async () => {
      fireEvent.scroll(screen.getByRole("region", { name: "Scrollable settings" }));
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    });
    expect(view.container.querySelector('.scenery-gallery-room')).toBe(room);
    expect(view.container.querySelector('.scenery-atmosphere')).toBe(light);
    rect.mockRestore();
  });
});
