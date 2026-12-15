import { describe, expect, it } from "vitest";
import { fixedTestSchedule, occasionalSchedule, recipeFor, scenePlanForId, scenePlansForTheme } from "./scenePlans";

describe("scene plans", () => {
  it.each(["open-house", "gallery-two"] as const)("registers %s with its exact Still, Ambient, and Cinematic daylight and rooted plant recipes", (theme) => {
    const plan = scenePlansForTheme(theme);

    expect(plan.id).toBe(`scene-v1/${theme}`);
    expect(plan.recipes.map((recipe) => recipe.id)).toEqual([
      `${theme}-daylight`,
      `${theme}-plant-sway`
    ]);
    expect(plan.instances("still")).toEqual([]);
    expect(plan.instances("ambient")).toEqual([
      expect.objectContaining({ id: "daylight-a", durationMs: 30_000, repeatMs: 60_000, phase: 0, maxMotion: "translate-x:-12..12%", protectedMode: "continuous-mask" })
    ]);
    expect(plan.instances("cinematic")).toEqual([
      expect.objectContaining({ id: "daylight-a", durationMs: 30_000, repeatMs: 60_000, phase: 0 }),
      expect.objectContaining({ id: "plant-a", durationMs: 4_000, repeatMs: 8_000, phase: 0, maxMotion: "rotate:-1..1deg", protectedMode: "rooted-disable" }),
      expect.objectContaining({ id: "plant-b", durationMs: 4_000, repeatMs: 8_000, phase: 0.5, maxMotion: "rotate:-1..1deg", protectedMode: "rooted-disable" })
    ]);
  });

  it.each([
    ["colorful", ["colorful-orbits", "colorful-ribbon-pass"], 2, 5],
    ["techno", ["techno-reactor-breathe", "techno-conduit-pulse", "techno-transport-streak"], 2, 4],
    ["deep-space", ["deep-space-orbital-rings", "deep-space-stellar-parallax", "deep-space-vessel-passage", "deep-space-meteor"], 3, 6],
    ["deep-sea", ["deep-sea-current", "deep-sea-fish-passage", "deep-sea-bubbles"], 1, 9],
    ["fantasy", ["fantasy-cloud-drift", "fantasy-halo-turn", "fantasy-waterfall-flow", "fantasy-creature-passage"], 3, 6],
    ["nature", ["nature-branch-sway", "nature-waterfall-flow", "nature-mist-drift", "nature-leaf-drift", "nature-fireflies", "nature-wildlife-passage"], 4, 11],
    ["signal-lattice", ["signal-lattice-ring-turn", "signal-lattice-node-pulse", "signal-lattice-data-pass"], 3, 7],
    ["bathysphere", ["bathysphere-current", "bathysphere-fish-passage", "bathysphere-bubble-columns"], 3, 9],
    ["moonlit-archive", ["moonlit-archive-astrolabe-turn", "moonlit-archive-page-drift", "moonlit-archive-rune-glow"], 3, 8],
    ["living-canopy", ["living-canopy-branch-sway", "living-canopy-leaf-drift", "living-canopy-fireflies"], 3, 10]
  ] as const)("registers %s with its complete immutable recipe membership and exact motion counts", (theme, recipeIds, ambientCount, cinematicCount) => {
    const plan = scenePlansForTheme(theme);

    expect(plan.id).toBe(`scene-v1/${theme}`);
    expect(plan.recipes.map((recipe) => recipe.id)).toEqual(recipeIds);
    expect(plan.instances("still")).toEqual([]);
    expect(plan.instances("ambient")).toHaveLength(ambientCount);
    expect(plan.instances("cinematic")).toHaveLength(cinematicCount);
    expect(plan.instances("cinematic")).toHaveLength(Math.min(cinematicCount, 12));
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan.recipes)).toBe(true);
  });

  it("preserves the individually declared ring and astrolabe traversal tuples and fixed occasional schedules", () => {
    const starfall = scenePlansForTheme("deep-space").instances("cinematic");
    expect(starfall.filter((instance) => instance.recipeId === "deep-space-orbital-rings").map((instance) => [instance.durationMs, instance.repeatMs, instance.phase])).toEqual([[38_000, 38_000, 0], [52_000, 52_000, 0.3333], [68_000, 68_000, 0.6667]]);
    const archive = scenePlansForTheme("moonlit-archive").instances("cinematic");
    expect(archive.filter((instance) => instance.recipeId === "moonlit-archive-astrolabe-turn").map((instance) => [instance.durationMs, instance.repeatMs, instance.phase])).toEqual([[48_000, 48_000, 0], [64_000, 64_000, 0.5]]);
    expect(scenePlansForTheme("techno").instances("cinematic").find((instance) => instance.id === "transport-a")?.schedule).toEqual({ firstMs: 18_000, intervalsMs: [18_000, 16_000, 24_000, 20_000, 26_000, 17_000] });
  });

  it("rejects unknown plans and recipes instead of falling back", () => {
    expect(() => scenePlanForId("scene-v1/twelfth")).toThrow("Unknown scene plan");
    expect(() => recipeFor("scene-v1/open-house", "unknown-recipe")).toThrow("Unknown scene recipe");
  });

  it("keeps the closed motion definitions deeply frozen with transform and opacity as the only keyframe properties", () => {
    const plan = scenePlansForTheme("techno");
    const transport = plan.instances("cinematic").find((instance) => instance.id === "transport-a");
    expect(transport).toMatchObject({ direction: "normal", removeAfterDuration: true });
    expect(transport?.keyframes).toEqual(expect.arrayContaining([expect.objectContaining({ opacity: 0 }), expect.objectContaining({ transform: "translateX(120%)", opacity: 1 })]));
    expect(Object.isFrozen(transport?.keyframes)).toBe(true);
    expect(Object.isFrozen(transport?.keyframes[0])).toBe(true);
    for (const instance of plan.instances("cinematic")) for (const frame of instance.keyframes) expect(Object.keys(frame).every((property) => property === "transform" || property === "opacity" || property === "offset")).toBe(true);
  });

  it("gives Signal Lattice instrument-b its independent 48-second repeat", () => {
    expect(scenePlansForTheme("signal-lattice").instances("cinematic").find((instance) => instance.id === "instrument-b")).toMatchObject({ durationMs: 48_000, repeatMs: 48_000, phase: 0.5 });
  });

  it("keeps each instance's declared animation properties and normalized active window consistent with its keyframes", () => {
    for (const theme of ["open-house", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"] as const) {
      for (const instance of scenePlansForTheme(theme).instances("cinematic")) {
        const actual = [...new Set(instance.keyframes.flatMap((frame) => [frame.transform === undefined ? null : "transform", frame.opacity === undefined ? null : "opacity"]).filter((property): property is "transform" | "opacity" => property !== null))];
        expect(instance.animatedProperties).toEqual(actual);
        expect(instance.keyframes.at(-1)?.offset).toBeLessThanOrEqual(1);
        if (instance.removeAfterDuration) expect(instance.keyframes.at(-1)?.offset).toBe(1);
      }
    }
  });

  it("uses finite offsets for occasionals and the declared alternate hold formula for Signal node pulse", () => {
    const transport = scenePlansForTheme("techno").instances("cinematic").find((instance) => instance.id === "transport-a");
    expect(transport?.keyframes.map((frame) => frame.offset)).toEqual([0, 0, 1, 1, 1]);
    const node = scenePlansForTheme("signal-lattice").instances("cinematic").find((instance) => instance.id === "node-a");
    expect(node?.keyframes.map((frame) => frame.offset)).toEqual([0, 0.2, 0.5, 0.7, 1]);
    expect(scenePlansForTheme("colorful").instances("cinematic").find((instance) => instance.id === "ribbon-a")?.keyframes.map((frame) => frame.offset)).toEqual([0, 0, .375, .375, 1]);
    for (const theme of ["colorful", "techno", "deep-sea", "bathysphere", "moonlit-archive"] as const) for (const instance of scenePlansForTheme(theme).instances("cinematic")) if (!instance.removeAfterDuration && instance.durationMs < instance.repeatMs) expect(instance.keyframes.at(-1)?.offset).toBe(1);
  });

  it("parks moonlit page drift invisibly for the remainder of its normal repeat", () => {
    const page = scenePlansForTheme("moonlit-archive").instances("cinematic").find((instance) => instance.id === "page-a");
    expect(page?.keyframes).toEqual([
      { transform: "translateX(0)", opacity: 1, offset: 0 },
      { transform: "translateX(120px)", opacity: 1, offset: 14 / 24 },
      { transform: "translateX(120px)", opacity: 0, offset: 14 / 24 },
      { transform: "translateX(120px)", opacity: 0, offset: 1 }
    ]);
  });

  it("keeps the closed per-instance tuple and keyframe matrix in exact declared bounds", () => {
    const expected = [
      ["open-house", "daylight-a", 30_000, 60_000, 0, "ease-in-out"], ["colorful", "ribbon-a", 6_000, 16_000, 0, "linear"], ["techno", "pulse-a", 1_200, 8_000, 0, "linear"], ["deep-space", "ring-b", 52_000, 52_000, .3333, "linear"], ["deep-sea", "fish-a", 18_000, 24_000, 0, "linear"], ["fantasy", "cloud-a", 13_000, 26_000, 0, "ease-in-out"], ["nature", "mist-a", 11_000, 22_000, 0, "ease-in-out"], ["signal-lattice", "node-a", 2_000, 10_000, 0, "ease-in-out"], ["bathysphere", "fish-a", 20_000, 28_000, 0, "linear"], ["moonlit-archive", "page-a", 14_000, 24_000, 0, "linear"], ["living-canopy", "branch-a", 6_000, 12_000, 0, "ease-in-out"]
    ] as const;
    for (const [theme, id, durationMs, repeatMs, phase, easing] of expected) expect(scenePlansForTheme(theme).instances("cinematic").find((instance) => instance.id === id)).toMatchObject({ durationMs, repeatMs, phase, easing, direction: "normal" });
    for (const theme of ["open-house", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"] as const) for (const instance of scenePlansForTheme(theme).instances("cinematic")) {
      expect(instance.keyframes.every((frame, index, frames) => frame.offset !== undefined && (index === 0 || frame.offset! >= frames[index - 1].offset!))).toBe(true);
      expect(instance.keyframes.every((frame) => Object.keys(frame).every((key) => ["offset", "transform", "opacity"].includes(key)))).toBe(true);
    }
  });

  it("derives production occasional streams from process seed and exposes only validated build-owned fixed test schedules", () => {
    expect(occasionalSchedule("techno", "techno-transport-streak", 7)).toEqual(occasionalSchedule("techno", "techno-transport-streak", 7));
    expect(occasionalSchedule("techno", "techno-transport-streak", 7)).not.toEqual(occasionalSchedule("deep-space", "deep-space-meteor", 7));
    expect(fixedTestSchedule("techno", "techno-transport-streak")).toEqual({ firstMs: 18_000, intervalsMs: [18_000, 16_000, 24_000, 20_000, 26_000, 17_000] });
    expect(() => fixedTestSchedule("open-house", "techno-transport-streak")).toThrow("pair");
    expect(() => fixedTestSchedule("techno", "deep-space-meteor")).toThrow("pair");
  });
});
