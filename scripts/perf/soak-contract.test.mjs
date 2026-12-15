import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { createSoakPlan } from "./soak-contract.mjs";

const temporaryDirectories = [];
afterEach(async () => Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

const allThemes = [
  "open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature",
  "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"
];

describe("soak contract", () => {
  it.each([
    ["interaction", 2, 7_200, 900, ["open-house"]],
    ["proof", 4, 14_400, 120, ["open-house", "colorful", "techno"]],
    ["all-themes", 8, 28_800, 120, allThemes],
    ["appliance", 72, 259_200, 120, allThemes]
  ])("defines the exact %s duration, themes, profile warmup, and file-backed sample count", (profile, durationHours, durationSeconds, warmupSeconds, themeIds) => {
    const plan = createSoakPlan(profile, durationHours, 125);
    expect(plan).toMatchObject({
      schemaVersion: "walltouch-soak-plan-v1",
      profile,
      durationHours,
      durationSeconds,
      scalePercent: 125,
      warmupSeconds,
      transitionExclusionSeconds: 30,
      themeIds
    });
    expect(plan.rawMeasuredSampleCount).toBe(durationSeconds + 1);
    expect(plan.warmupThemeId).toBe(themeIds[0]);
    expect(plan.stillBaselineSecondsPerTheme).toBe(600);
    expect(plan.stillBaselineAllocations).toEqual(themeIds.map((themeId) => ({ themeId, seconds: 600 })));
  });

  it("schedules every proof, all-theme, and appliance Still baseline for ten minutes after the separate warmup", () => {
    for (const [profile, hours] of [["proof", 4], ["all-themes", 8], ["appliance", 72]]) {
      const plan = createSoakPlan(profile, hours, 125);
      expect(plan.warmupSeconds).toBe(120);
      expect(plan.stillBaselineAllocations).toHaveLength(plan.themeIds.length);
      expect(plan.stillBaselineAllocations.every(({ seconds }) => seconds === 600)).toBe(true);
      expect(plan.stillBaselineAllocations.reduce((total, { seconds }) => total + seconds, 0)).toBe(600 * plan.themeIds.length);
    }
  });

  it("rotates proof themes on every exact 20-minute boundary for the full four hours", () => {
    const plan = createSoakPlan("proof", 4, 100);
    expect(plan.segments).toHaveLength(12);
    expect(plan.segments.map(({ startsAtSecond }) => startsAtSecond)).toEqual(Array.from({ length: 12 }, (_, index) => index * 1_200));
    expect(plan.segments.map(({ themeId }) => themeId)).toEqual([
      "open-house", "colorful", "techno", "open-house", "colorful", "techno",
      "open-house", "colorful", "techno", "open-house", "colorful", "techno"
    ]);
    expect(plan.transitions).toHaveLength(11);
    expect(plan.transitions[0]).toEqual({ atSecond: 1_200, fromThemeId: "open-house", toThemeId: "colorful" });
    expect(plan.transitions.at(-1)).toEqual({ atSecond: 13_200, fromThemeId: "colorful", toThemeId: "techno" });
  });

  it("binds interaction to deterministic input from two seconds through the end of its full two-hour window", () => {
    const interaction = createSoakPlan("interaction", 2, 125);
    expect(interaction.inputWorkload).toEqual({
      mode: "interaction-soak",
      durationSeconds: 7_200,
      scheduledActions: 481,
      firstScheduledAtMs: 2_000,
      lastScheduledAtMs: 7_199_750,
      minimumCorrelatedSamples: 441,
      maximumCorrelatedSamples: 481
    });
    expect(createSoakPlan("proof", 4, 125).inputWorkload).toEqual({
      mode: "benchmark",
      durationSeconds: 0,
      scheduledActions: 240,
      firstScheduledAtMs: 2_000,
      lastScheduledAtMs: 61_750,
      minimumCorrelatedSamples: 200,
      maximumCorrelatedSamples: 240
    });
  });

  it("covers every installed theme on exact 20-minute segments for all-themes and appliance", () => {
    const all = createSoakPlan("all-themes", 8, 150);
    const appliance = createSoakPlan("appliance", 72, 150);
    expect(all.segments).toHaveLength(24);
    expect(appliance.segments).toHaveLength(216);
    expect(new Set(all.segments.map(({ themeId }) => themeId))).toEqual(new Set(allThemes));
    expect(new Set(appliance.segments.map(({ themeId }) => themeId))).toEqual(new Set(allThemes));
    expect(all.segments.every(({ startsAtSecond }, index) => startsAtSecond === index * 1_200)).toBe(true);
    expect(appliance.segments.every(({ startsAtSecond }, index) => startsAtSecond === index * 1_200)).toBe(true);
  });

  it("rejects unsupported profiles, durations, and scales", () => {
    expect(() => createSoakPlan("theme-benchmark", 2, 100)).toThrow(/profile/i);
    expect(() => createSoakPlan("proof", 2, 100)).toThrow(/exactly 4 hours/i);
    expect(() => createSoakPlan("proof", 4, 200)).toThrow(/scale/i);
  });

  it("writes one canonical plan to a new file through the CLI", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-soak-contract-"));
    temporaryDirectories.push(directory);
    const output = join(directory, "plan.json");
    const result = spawnSync(process.execPath, [resolve("scripts/perf/soak-contract.mjs"), "--profile", "interaction", "--duration-hours", "2", "--scale-percent", "100", "--output", output], { encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(await readFile(output, "utf8"))).toMatchObject({ profile: "interaction", durationSeconds: 7_200, scalePercent: 100 });
    const overwrite = spawnSync(process.execPath, [resolve("scripts/perf/soak-contract.mjs"), "--profile", "interaction", "--duration-hours", "2", "--scale-percent", "100", "--output", output], { encoding: "utf8" });
    expect(overwrite.status).not.toBe(0);
  });
});
