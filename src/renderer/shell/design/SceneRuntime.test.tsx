import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { performanceLatch } from "./performanceLatch";
import { resolveSceneKeyframes, SceneRuntime, type SceneRuntimeDriver } from "./SceneRuntime";
import { scenePlansForTheme, type SceneKeyframe } from "./scenePlans";

function driverFixture(dpr = 1): { driver: SceneRuntimeDriver; animations: { recipeId: string; phase: number; element: HTMLElement | undefined; keyframes: readonly SceneKeyframe[] | undefined; cancel: ReturnType<typeof vi.fn> }[]; timers: { callback: () => void; delay: number }[]; frames: ((time: number) => void)[] } {
  const animations: { recipeId: string; phase: number; element: HTMLElement | undefined; keyframes: readonly SceneKeyframe[] | undefined; cancel: ReturnType<typeof vi.fn> }[] = [];
  const timers: { callback: () => void; delay: number }[] = [];
  const frames: ((time: number) => void)[] = [];
  return { animations, timers, frames, driver: { animate: (instance, phase, element, keyframes) => { const animation = { recipeId: instance.recipeId, phase, element, keyframes, cancel: vi.fn() }; animations.push(animation); return animation; }, setTimeout: (callback, delay) => { timers.push({ callback, delay }); return timers.length as unknown as ReturnType<typeof setTimeout>; }, clearTimeout: vi.fn(), requestFrame: (callback) => { frames.push(callback); return frames.length; }, cancelFrame: vi.fn(), visibilityState: () => "visible", devicePixelRatio: () => dpr } };
}

describe("SceneRuntime", () => {
  it("updates moving control masks without restarting unaffected animations or occasional timers", () => {
    const fixture = driverFixture();
    const props = { theme: "open-house" as const, motionLevel: "cinematic" as const, driver: fixture.driver, protectedGeometryReady: true, recipeSweptBounds: { "open-house-daylight": { x: 0, y: 0, width: 200, height: 100 }, "open-house-plant-sway": { x: 0, y: 150, width: 200, height: 100 } } };
    const view = render(<SceneRuntime {...props} protectedRegions={[]} />);
    const daylight = fixture.animations.find(animation => animation.recipeId === "open-house-daylight")!;
    view.rerender(<SceneRuntime {...props} protectedRegions={[{ x: 50, y: 0, width: 20, height: 80 }]} />);
    expect(document.querySelector('[data-scene-id="daylight-a"]')).toBe(daylight.element);
    expect(daylight.cancel).not.toHaveBeenCalled();
    expect(fixture.animations).toHaveLength(3);
    view.rerender(<SceneRuntime {...props} protectedRegions={[{ x: 70, y: 0, width: 20, height: 200 }]} />);
    expect(daylight.cancel).not.toHaveBeenCalled();
    expect(fixture.animations).toHaveLength(3);
    expect(fixture.animations.filter(animation => animation.recipeId === "open-house-plant-sway").every(animation => animation.cancel.mock.calls.length === 1)).toBe(true);
    view.unmount();
    expect(daylight.cancel).toHaveBeenCalledTimes(1);

    const occasional = driverFixture();
    const timed = render(<SceneRuntime theme="techno" motionLevel="cinematic" driver={occasional.driver} fixedTestSchedules protectedGeometryReady />);
    timed.rerender(<SceneRuntime theme="techno" motionLevel="cinematic" driver={occasional.driver} fixedTestSchedules protectedGeometryReady protectedRegions={[{ x: 0, y: 0, width: 10, height: 10 }]} />);
    expect(occasional.timers).toHaveLength(1);
    expect(occasional.driver.clearTimeout).not.toHaveBeenCalled();
    act(() => occasional.timers[0].callback());
    expect(document.querySelector('[data-scene-id="transport-a"]')).toHaveAttribute("data-scene-occasional", "active");
    const bounds = { "techno-transport-streak": { x: 0, y: 0, width: 100, height: 100 } };
    timed.rerender(<SceneRuntime theme="techno" motionLevel="cinematic" driver={occasional.driver} fixedTestSchedules protectedGeometryReady recipeSweptBounds={bounds} protectedRegions={[{ x: 0, y: 0, width: 10, height: 10 }]} />);
    timed.rerender(<SceneRuntime theme="techno" motionLevel="cinematic" driver={occasional.driver} fixedTestSchedules protectedGeometryReady recipeSweptBounds={bounds} protectedRegions={[]} />);
    expect(document.querySelector('[data-scene-id="transport-a"]')).toHaveAttribute("data-scene-occasional", "idle");
    timed.unmount();
  });
  it("keeps measuring sustained slow foreground frames across ordinary rerenders", () => {
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    performanceLatch.resetForDiagnostics();
    const fixture = driverFixture();
    const view = render(<SceneRuntime theme="techno" motionLevel="ambient" driver={fixture.driver} protectedGeometryReady />);
    try {
      for (const time of [0, 1000, 2000, 3000, 4000, 5000, 6000, 7000]) {
        view.rerender(<SceneRuntime theme="techno" motionLevel="ambient" driver={fixture.driver} protectedGeometryReady />);
        act(() => fixture.frames.at(-1)!(time));
      }
      expect(performanceLatch.isLatched).toBe(true);
      expect(screen.queryAllByTestId("scene-instance")).toHaveLength(0);
    } finally { view.unmount(); focus.mockRestore(); performanceLatch.resetForDiagnostics(); }
  });

  it.each([
    { cause: "Reduced Motion", props: { reducedMotion: true } },
    { cause: "Forced Colors", props: { forcedColors: true } },
    { cause: "Safe Home/recovery", props: { safeMode: true } },
    { cause: "suspended/display-off", props: { suspended: true } },
    { cause: "hidden document", props: { documentVisible: false } },
    { cause: "performance latched", props: { performanceLatched: true } },
    { cause: "scene/runtime latched", props: {}, latchRuntime: true },
    { cause: "Still", props: { motionLevel: "still" as const } }
  ])("renders a complete static scene for $cause", ({ props, latchRuntime }) => {
    const fixture = driverFixture();
    if (latchRuntime) performanceLatch.record({ atMs: 5_000, presentedFrames: 0 });
    const surfaces = ["reactor", "pulse-a", "pulse-b"].map(id => ({ id, role: "midground" as const, sha256: "c".repeat(64), width: 1, height: 1, kind: "image" as const, image: document.createElement("img") }));
    render(<SceneRuntime theme="techno" motionLevel="cinematic" protectedGeometryReady driver={fixture.driver} surfaceBindings={{ "techno-reactor-breathe": [surfaces[0]], "techno-conduit-pulse": surfaces.slice(1) }} {...props} />);

    expect(screen.queryAllByTestId("scene-instance")).toEqual([]);
    expect([...document.querySelectorAll('[data-scene-static]')].map(node => [node.getAttribute("data-scene-id"), node.querySelector('[data-decoded-theme-surface]')?.getAttribute("data-decoded-theme-surface")])).toEqual([["reactor-a", "reactor"], ["pulse-a", "pulse-a"], ["pulse-b", "pulse-b"]]);
    expect(fixture.animations).toEqual([]);
    expect(fixture.timers).toEqual([]);
    performanceLatch.resetForDiagnostics();
  });

  it("does not recognize the removed legacy locked input as a static cause", () => {
    const fixture = driverFixture();
    const legacyLockedInput = { locked: true } as Record<string, unknown>;
    render(<SceneRuntime theme="techno" motionLevel="ambient" protectedGeometryReady driver={fixture.driver} {...legacyLockedInput} />);

    expect(fixture.animations.length).toBeGreaterThan(0);
    expect(screen.getAllByTestId("scene-instance").some((node) => node.getAttribute("data-scene-animation") === "animated")).toBe(true);
  });

  it("fails closed when protected geometry readiness is unavailable", () => {
    const fixture = driverFixture();
    render(<SceneRuntime theme="techno" motionLevel="cinematic" driver={fixture.driver} />);

    expect(screen.queryAllByTestId("scene-instance")).toEqual([]);
    expect(fixture.animations).toEqual([]);
    expect(fixture.timers).toEqual([]);
  });

  it.each([1, 1.25, 1.5])("resolves physical-pixel motion to CSS pixels at DPR %s", (dpr) => {
    const instance = { keyframes: [{ transform: "translateX(24px)" }] } as never;
    expect(resolveSceneKeyframes(instance, dpr)[0].transform).toBe(`translateX(${24 / dpr}px)`);
  });

  it("uses the declared Deep Sea current amplitude for each motion level", () => {
    const current = scenePlansForTheme("deep-sea").instances("cinematic")[0];
    expect(resolveSceneKeyframes(current, 1, "ambient").map((frame) => frame.transform)).toContain("translateX(-3px)");
    expect(resolveSceneKeyframes(current, 1, "cinematic").map((frame) => frame.transform)).toContain("translateX(-6px)");
  });

  it("renders only the exact active plan instances as hidden, unfocusable, pointer-inert decoration", () => {
    render(<SceneRuntime theme="open-house" motionLevel="cinematic" protectedGeometryReady />);

    const nodes = screen.getAllByTestId("scene-instance");
    expect(nodes).toHaveLength(3);
    for (const node of nodes) {
      expect(node).toHaveAttribute("aria-hidden", "true");
      expect(node).toHaveAttribute("tabindex", "-1");
      expect(node).toHaveStyle({ pointerEvents: "none" });
    }
  });

  it("applies declared phase offsets, starts no occasional object before its seed delay, and cancels work on unmount", () => {
    const focus = vi.spyOn(document, "hasFocus").mockReturnValue(true);
    const fixture = driverFixture();
    const view = render(<SceneRuntime theme="techno" motionLevel="cinematic" driver={fixture.driver} fixedTestSchedules protectedGeometryReady />);
    expect(fixture.animations.map((animation) => animation.phase)).toEqual([0, 0, 4_000]);
    expect(fixture.timers.map((timer) => timer.delay)).toEqual([18_000]);
    const transport = screen.getAllByTestId("scene-instance").find((node) => node.getAttribute("data-scene-id") === "transport-a");
    expect(transport).toBeInTheDocument();
    expect(transport).toHaveAttribute("data-scene-occasional", "idle");
    expect(transport).toHaveStyle({ visibility: "hidden" });
    act(() => fixture.timers[0].callback());
    expect(fixture.animations).toHaveLength(4);
    expect(fixture.animations.at(-1)?.element).toBeInstanceOf(HTMLElement);
    view.unmount();
    expect(fixture.animations.every((animation) => animation.cancel.mock.calls.length === 1)).toBe(true);
    expect(fixture.driver.clearTimeout).toHaveBeenCalledTimes(2);
    expect(fixture.driver.cancelFrame).toHaveBeenCalledWith(1);
    focus.mockRestore();
  });

  it("reconstructs live physical motion at the declared phase when the reviewed layout version changes", () => {
    let dpr = 1;
    const fixture = driverFixture();
    (fixture.driver as { devicePixelRatio: () => number }).devicePixelRatio = () => dpr;
    const view = render(<SceneRuntime theme="deep-sea" motionLevel="ambient" driver={fixture.driver} layoutVersion={0} protectedGeometryReady />);
    expect(fixture.animations[0].keyframes?.map((frame) => frame.transform)).toContain("translateX(-3px)");
    dpr = 1.5;
    view.rerender(<SceneRuntime theme="deep-sea" motionLevel="ambient" driver={fixture.driver} layoutVersion={1} protectedGeometryReady />);
    expect(fixture.animations.at(-1)?.keyframes?.map((frame) => frame.transform)).toContain("translateX(-2px)");
    expect(fixture.animations.at(-1)?.phase).toBe(0);
  });

  it("keeps every production surface mounted while ambient mode animates only ambient instances", () => {
    const fixture = driverFixture();
    render(<SceneRuntime theme="techno" motionLevel="ambient" driver={fixture.driver} fixedTestSchedules protectedGeometryReady />);

    expect(screen.getAllByTestId("scene-instance").map((node) => node.getAttribute("data-scene-id"))).toEqual([
      "reactor-a", "pulse-a", "pulse-b", "transport-a"
    ]);
    expect(fixture.animations.map((animation) => animation.phase)).toEqual([0, 0]);
    expect(fixture.timers).toEqual([]);
    expect(document.querySelector('[data-scene-id="pulse-b"]')).toHaveAttribute("data-scene-animation", "static");
    expect(document.querySelector('[data-scene-id="transport-a"]')).toHaveStyle({ visibility: "visible" });
  });

  it("mounts each bound retained surface exactly once and authenticates a fixed capture phase", () => {
    const fixture = driverFixture();
    const reactor = { id: "forge-reactor", role: "midground", sha256: "c".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") } as const;
    render(<SceneRuntime
      theme="techno"
      motionLevel="cinematic"
      driver={fixture.driver}
      fixedTestSchedules
      fixedPhaseMs={18_000}
      protectedGeometryReady
      surfaceBindings={{ "techno-reactor-breathe": [reactor] }}
      qualificationDiagnosticsEnabled
    />);

    const surface = document.querySelector('[data-decoded-theme-surface="forge-reactor"]');
    expect(surface).toHaveAttribute("data-theme-surface-owner", "stage");
    expect(surface).toHaveAttribute("data-theme-asset-id", "forge-reactor");
    expect(document.querySelectorAll('[data-decoded-theme-surface="forge-reactor"]')).toHaveLength(1);
    expect(fixture.animations.map((animation) => animation.phase)).toContain(4_000);
    expect(document.querySelector('[data-scene-runtime="true"]')).toHaveAttribute("data-fixed-scene-phase", "18000");
  });

  it("keeps an inactive occasional production surface mounted without presenting it", () => {
    const fixture = driverFixture();
    const transport = { id: "forge-transport", role: "midground", sha256: "d".repeat(64), width: 1, height: 1, kind: "image", image: document.createElement("img") } as const;
    render(<SceneRuntime theme="techno" motionLevel="cinematic" driver={fixture.driver} fixedTestSchedules fixedPhaseMs={0} protectedGeometryReady surfaceBindings={{ "techno-transport-streak": [transport] }} qualificationDiagnosticsEnabled />);
    const instance = document.querySelector('[data-scene-id="transport-a"]');
    expect(instance).toHaveAttribute("data-scene-occasional", "idle");
    expect(instance).toHaveAttribute("aria-hidden", "true");
    expect(instance).toHaveStyle({ visibility: "hidden" });
    expect(instance?.querySelector('[data-theme-asset-id="forge-transport"]')).toBeInTheDocument();
  });

  it("waits for live protected geometry before starting moving scenery", () => {
    const fixture = driverFixture();
    render(<SceneRuntime theme="techno" motionLevel="cinematic" driver={fixture.driver} protectedGeometryReady={false} />);

    expect(screen.queryAllByTestId("scene-instance")).toEqual([]);
    expect(fixture.animations).toEqual([]);
    expect(fixture.timers).toEqual([]);
  });

  it.each([
    { theme: "colorful" as const, motionLevel: "ambient" as const, recipeId: "colorful-orbits" },
    { theme: "techno" as const, motionLevel: "cinematic" as const, recipeId: "techno-reactor-breathe" }
  ])("stops motion without dropping conflicting discrete artwork for $theme $motionLevel", ({ theme, motionLevel, recipeId }) => {
    const fixture = driverFixture();
    render(<SceneRuntime
      theme={theme}
      motionLevel={motionLevel}
      driver={fixture.driver}
      protectedGeometryReady
      protectedRegions={[{ x: 80, y: 80, width: 20, height: 20 }]}
      recipeSweptBounds={{ [recipeId]: { x: 0, y: 0, width: 200, height: 200 } }}
    />);

    const instances = [...document.querySelectorAll(`[data-scene-recipe="${recipeId}"]`)];
    expect(instances.length).toBeGreaterThan(0);
    expect(instances.every(node => node.getAttribute("data-scene-animation") === "static")).toBe(true);
    expect(fixture.animations.map((animation) => animation.recipeId)).not.toContain(recipeId);
  });

  it("retains both Gallery plants with their original bindings when control geometry stops their sway", () => {
    const fixture = driverFixture();
    const surfaces = ["left-plant", "right-plant"].map(id => ({ id, role: "foreground" as const, sha256: "c".repeat(64), width: 1, height: 1, kind: "image" as const, image: document.createElement("img") }));
    const props = { theme: "open-house" as const, motionLevel: "cinematic" as const, driver: fixture.driver, protectedGeometryReady: true, surfaceBindings: { "open-house-plant-sway": surfaces }, recipeSweptBounds: { "open-house-plant-sway": { x: 0, y: 0, width: 200, height: 200 } } };
    const view = render(<SceneRuntime {...props} protectedRegions={[{ x: 80, y: 80, width: 20, height: 20 }]} />);
    const bindings = () => [...view.container.querySelectorAll('[data-scene-recipe="open-house-plant-sway"]')].map(node => [node.getAttribute("data-scene-id"), node.querySelector('[data-decoded-theme-surface]')?.getAttribute("data-decoded-theme-surface")]);
    expect(bindings()).toEqual([["plant-a", "left-plant"], ["plant-b", "right-plant"]]);
    expect(fixture.animations.map(animation => animation.recipeId)).toEqual(["open-house-daylight"]);
    for (const node of view.container.querySelectorAll('[data-scene-recipe="open-house-plant-sway"]')) {
      expect(node).toHaveStyle({ visibility: "visible", pointerEvents: "none" });
      expect(node).toHaveAttribute("data-scene-animation", "static");
    }
    view.rerender(<SceneRuntime {...props} protectedRegions={[]} />);
    expect(bindings()).toEqual([["plant-a", "left-plant"], ["plant-b", "right-plant"]]);
    const swayingPlants = fixture.animations.filter(animation => animation.recipeId === "open-house-plant-sway");
    expect(swayingPlants).toHaveLength(2);
    view.rerender(<SceneRuntime {...props} protectedRegions={[{ x: 80, y: 80, width: 20, height: 20 }]} />);
    expect(bindings()).toEqual([["plant-a", "left-plant"], ["plant-b", "right-plant"]]);
    for (const animation of swayingPlants) expect(animation.cancel).toHaveBeenCalledOnce();
    for (const node of view.container.querySelectorAll('[data-scene-recipe="open-house-plant-sway"]')) {
      expect(node).toHaveAttribute("data-scene-animation", "static");
      expect(node).toHaveStyle({ visibility: "visible" });
    }
    view.rerender(<SceneRuntime {...props} performanceLatched />);
    expect(bindings()).toEqual([["plant-a", "left-plant"], ["plant-b", "right-plant"]]);
  });

  it("masks a conflicting continuous ambient field in stage coordinates without stopping its animation", () => {
    const fixture = driverFixture(2);
    render(<SceneRuntime
      theme="open-house"
      motionLevel="ambient"
      driver={fixture.driver}
      protectedGeometryReady
      protectedRegions={[{ x: 50, y: 0, width: 100, height: 100 }]}
      recipeSweptBounds={{ "open-house-daylight": { x: 0, y: 0, width: 200, height: 100 } }}
    />);

    const daylight = document.querySelector('[data-scene-id="daylight-a"]');
    const mask = daylight?.parentElement;
    expect(daylight).toHaveAttribute("data-scene-animation", "animated");
    expect(fixture.animations.map((animation) => animation.recipeId)).toContain("open-house-daylight");
    expect(mask).toHaveAttribute("data-scene-protection", "masked");
    expect(mask).toHaveStyle({
      maskImage: "linear-gradient(#000 0 0), linear-gradient(#000 0 0)",
      maskPosition: "0px 0px, 75px 0px",
      maskSize: "25px 50px, 25px 50px",
      maskRepeat: "no-repeat"
    });
  });
});
