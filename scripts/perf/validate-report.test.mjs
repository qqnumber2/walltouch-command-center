import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { latestPermittedSlopeSampleStart, validatePerformanceReport } from "./validate-report.mjs";

function report(overrides = {}) {
  return {
    schemaVersion: "walltouch-performance-report-v1",
    qualificationHardware: { id: "n100", cpuModel: "Intel N100", osBuild: "Windows 11", nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: 100 },
    build: { profile: "qualification", gitCommit: "a".repeat(40), dirtyPatchHash: "b".repeat(64), commonSourceInputHash: "c".repeat(64), fullBuildInputHash: createHash("sha256").update(`commonSourceInputHash=${"c".repeat(64)}\nprofile=qualification\n`).digest("hex"), qualificationBinarySha256: "e".repeat(64) },
    run: { profile: "theme-benchmark", startedAtMs: 0, warmupCompletedAtMs: 0, measurementStartedAtMs: 0, endedAtMs: 600_000, themeIds: ["open-house"], motionLevel: "cinematic", declaredThemeCacheBytes: 2 * 1024 * 1024 },
    stillBaselines: [{ themeId: "open-house", meanCpuPercent: 10, p95CpuPercent: 10, workingSetBytes: 100 * 1024 * 1024, liveAudioNodeCount: 0 }],
    ambientMeasurements: [{ themeId: "open-house", meanCpuPercent: 10, p95CpuPercent: 10, workingSetBytes: 100 * 1024 * 1024, liveAudioNodeCount: 0 }],
    transitionIntervals: [],
    processSamples: Array.from({ length: 61 }, (_, index) => ({ atMs: index * 1_000, themeId: "open-house", cpuPercent: 11, workingSetBytes: 100 * 1024 * 1024, decodedThemeBytes: 16 * 1024 * 1024, liveAudioNodeCount: 0, cacheBytes: 2 * 1024 * 1024 })),
    inputAcknowledgements: [{ acknowledgementId: "ack-1", pointerEventAtMs: 1_000, presentedAtMs: 1_033 }], transitionPeaks: [],
    safetyCounters: { rendererCrashes: 0, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 },
    derived: { meanCpuDeltaPercentage: 1, p95CpuDeltaPercentage: 1, perThemeCpu: [{ themeId: "open-house", meanCpuDeltaPercentage: 1, p95CpuDeltaPercentage: 1 }], p95VisibleInputLatencyMs: 33, p99VisibleInputLatencyMs: 33, steadyStateWorkingSetDeltaBytes: 0, steadyStateSampleAtMs: Array.from({ length: 61 }, (_, index) => index * 1_000), finalHourSlopeBytesPerHour: null, finalTwoHourSlopeBytesPerHour: null, final24HourSlopeBytesPerHour: null, thresholdVerdicts: { cpuMean: true, cpuP95: true, inputLatency: true, workingSet: true, decodedThemeBytes: true, liveAudioNodes: true, cacheBytes: true, rendererCrashes: true, unhandledRejections: true, stuckPressedStates: true, delayedAudioReplays: true, finalHourSlope: null, finalTwoHourSlope: null, final24HourSlope: null } },
    ...overrides
  };
}

function completeThemeBenchmarkWithLatencies(latencies, p95VisibleInputLatencyMs, p99VisibleInputLatencyMs) {
  const processSamples = Array.from({ length: 600 }, (_, index) => ({
    atMs: (index + 1) * 1_000,
    themeId: "open-house",
    cpuPercent: 11,
    workingSetBytes: 100 * 1024 * 1024,
    decodedThemeBytes: 16 * 1024 * 1024,
    liveAudioNodeCount: 0,
    cacheBytes: 2 * 1024 * 1024
  }));
  const candidate = report({
    processSamples,
    inputAcknowledgements: latencies.map((latency, index) => ({
      acknowledgementId: `ack-${index + 1}`,
      pointerEventAtMs: 1_000 + index,
      presentedAtMs: 1_000 + index + latency
    }))
  });
  candidate.derived = {
    ...candidate.derived,
    p95VisibleInputLatencyMs,
    p99VisibleInputLatencyMs,
    steadyStateSampleAtMs: processSamples.map((sample) => sample.atMs)
  };
  return candidate;
}

describe("performance report validator", () => {
  it("accepts a complete Gallery 2 benchmark without mapping it to Gallery", () => {
    const candidate = JSON.parse(JSON.stringify(completeThemeBenchmarkWithLatencies(Array(200).fill(33), 33, 33)).replaceAll('"open-house"', '"gallery-two"'));
    expect(validatePerformanceReport(candidate)).toMatchObject({ valid: true, violations: [] });
  });

  it("accepts exact 1440x2560 hardware and rejects a passing 1080x1920 direct report", () => {
    const exact = completeThemeBenchmarkWithLatencies(Array(200).fill(33), 33, 33);
    expect(validatePerformanceReport(exact)).toMatchObject({ valid: true, violations: [] });

    const wrongResolution = completeThemeBenchmarkWithLatencies(Array(200).fill(33), 33, 33);
    wrongResolution.qualificationHardware.nativeResolution = { width: 1080, height: 1920 };
    const result = validatePerformanceReport(wrongResolution);
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual(expect.arrayContaining([expect.stringMatching(/1440.*2560|native resolution/i)]));
  });

  it("rejects a theme-benchmark report that omits required Ambient measurements", () => {
    const candidate = completeThemeBenchmarkWithLatencies(Array(200).fill(33), 33, 33);
    delete candidate.ambientMeasurements;
    const result = validatePerformanceReport(candidate);
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual(expect.arrayContaining([expect.stringMatching(/ambient/i)]));
  });

  it("enforces the p95 33 ms and p99 50 ms limits independently at their exact boundaries", () => {
    const atLimits = completeThemeBenchmarkWithLatencies(
      [...Array(190).fill(33), ...Array(10).fill(50)],
      33,
      50
    );
    expect(validatePerformanceReport(atLimits)).toMatchObject({ valid: true, violations: [] });

    const p95Breach = completeThemeBenchmarkWithLatencies(
      [...Array(189).fill(33), ...Array(11).fill(34)],
      34,
      34
    );
    expect(validatePerformanceReport(p95Breach).violations).toEqual(expect.arrayContaining([
      expect.stringMatching(/p95 visible input latency exceeds 33 ms/i)
    ]));

    const p99Breach = completeThemeBenchmarkWithLatencies(
      [...Array(197).fill(33), ...Array(3).fill(51)],
      33,
      51
    );
    expect(validatePerformanceReport(p99Breach).violations).toEqual(expect.arrayContaining([
      expect.stringMatching(/p99 visible input latency exceeds 50 ms/i)
    ]));
  });

  it.each([
    ["still baseline", (candidate) => { candidate.stillBaselines[0].privateNote = "leak"; }],
    ["transition interval", (candidate) => { candidate.transitionIntervals = [{ startedAtMs: 2_000, completedAtMs: 2_100, fromThemeId: "open-house", toThemeId: "colorful", coordinate: 4 }]; }],
    ["process sample", (candidate) => { candidate.processSamples[0].moduleId = "robinhood"; }],
    ["input acknowledgement", (candidate) => { candidate.inputAcknowledgements[0].x = 10; }],
    ["transition peak", (candidate) => { candidate.transitionPeaks = [{ atMs: 2_000, workingSetBytes: 1, decodedThemeBytes: 1, userName: "person" }]; }],
    ["derived metrics", (candidate) => { candidate.derived.path = "C:\\Users\\person"; }],
    ["threshold verdict", (candidate) => { candidate.derived.thresholdVerdicts.coordinate = true; }]
  ])("rejects an unknown field in a %s record", (_label, mutate) => {
    const candidate = completeThemeBenchmarkWithLatencies(Array(200).fill(33), 33, 33);
    mutate(candidate);
    const result = validatePerformanceReport(candidate);
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual(expect.arrayContaining([expect.stringMatching(/unknown field/i)]));
  });

  it("reports missing baseline and independent safety defects without throwing", () => {
    const candidate = completeThemeBenchmarkWithLatencies(Array(200).fill(33), 33, 33);
    candidate.stillBaselines = [];
    candidate.safetyCounters.rendererCrashes = 1;
    expect(() => validatePerformanceReport(candidate)).not.toThrow();
    const result = validatePerformanceReport(candidate);
    expect(result.violations).toEqual(expect.arrayContaining([
      expect.stringMatching(/missing still baseline/i),
      expect.stringMatching(/renderer crashes/i)
    ]));
  });


  it("allows only a boundary transition exclusion to delay the first slope sample", () => {
    expect(latestPermittedSlopeSampleStart(7_200_000, [{
      fromThemeId: "open-house", toThemeId: "colorful", startedAtMs: 7_200_000, completedAtMs: 7_200_200
    }])).toBe(7_231_300);
    expect(latestPermittedSlopeSampleStart(7_200_000, [{
      fromThemeId: "open-house", toThemeId: "colorful", startedAtMs: 7_210_000, completedAtMs: 7_210_200
    }])).toBe(7_201_100);
  });
  it("rejects a short theme benchmark instead of accepting an unused duration argument", () => {
    const candidate = report();
    candidate.run = { ...candidate.run, endedAtMs: 60_000 };
    const result = validatePerformanceReport(candidate);
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual(expect.arrayContaining([expect.stringContaining("bounded profile duration")]));
  });

  it("accepts observed run and sample jitter within the one-second cadence bounds", () => {
    const candidate = report({
      run: { ...report().run, endedAtMs: 600_100 },
      processSamples: Array.from({ length: 600 }, (_, index) => ({ atMs: 1_001 + index * 1_000, themeId: "open-house", cpuPercent: 11, workingSetBytes: 100 * 1024 * 1024, decodedThemeBytes: 16 * 1024 * 1024, liveAudioNodeCount: 0, cacheBytes: 2 * 1024 * 1024 }))
    });
    candidate.processSamples[candidate.processSamples.length - 1].atMs = 600_100;
    candidate.derived.steadyStateSampleAtMs = candidate.processSamples.map((sample) => sample.atMs);
    const result = validatePerformanceReport(candidate);
    expect(result.violations).not.toEqual(expect.arrayContaining([expect.stringMatching(/duration|one-second|complete post-warmup/i)]));
  });

  it("rejects a nominal ten-minute benchmark whose one-second samples stop early", () => {
    const result = validatePerformanceReport(report());
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual(expect.arrayContaining([expect.stringContaining("complete post-warmup interval")]));
  });

  it("rejects a theme benchmark that is not bound to at least 200 correlated input samples", () => {
    const result = validatePerformanceReport(report({ inputAcknowledgements: [] }));
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual(expect.arrayContaining([expect.stringContaining("200 correlated input samples")]));
  });

  it("fails closed on the checked-in unknown-field fixture", async () => {
    const fixture = JSON.parse(await readFile(resolve(import.meta.dirname, "fixtures", "invalid-unknown-field.json"), "utf8"));
    expect(validatePerformanceReport(fixture).violations).toEqual(expect.arrayContaining([expect.stringContaining("unknown field")]));
  });

  it("recomputes values and names every independent threshold violation", () => {
    const candidate = report({
      processSamples: Array.from({ length: 61 }, (_, index) => ({ atMs: index * 1_000, themeId: "open-house", cpuPercent: 20, workingSetBytes: 200 * 1024 * 1024, decodedThemeBytes: 65 * 1024 * 1024, liveAudioNodeCount: 1, cacheBytes: 8 * 1024 * 1024 })),
      inputAcknowledgements: [{ acknowledgementId: "ack-1", pointerEventAtMs: 1_000, presentedAtMs: 1_101 }],
      safetyCounters: { rendererCrashes: 1, unhandledRejections: 1, stuckPressedStates: 1, delayedAudioReplays: 1 }
    });
    const result = validatePerformanceReport(candidate);
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual(expect.arrayContaining([
      expect.stringContaining("CPU mean"), expect.stringContaining("CPU p95"), expect.stringContaining("input latency"),
      expect.stringContaining("working set"), expect.stringContaining("decoded"), expect.stringContaining("audio"),
      expect.stringContaining("cache"), expect.stringContaining("renderer crashes"), expect.stringContaining("unhandled rejections"),
      expect.stringContaining("stuck pressed"), expect.stringContaining("delayed audio")
    ]));
  });

  it("rejects timestamps in a transition exclusion window and trusts no supplied derived field", () => {
    const candidate = report({ transitionIntervals: [{ fromThemeId: "open-house", toThemeId: "colorful", startedAtMs: 10_000, completedAtMs: 20_000 }] });
    const result = validatePerformanceReport(candidate);
    expect(result.valid).toBe(false);
    expect(result.violations).toEqual(expect.arrayContaining([expect.stringContaining("exclusion"), expect.stringContaining("meanCpuDeltaPercentage")]));
  });

  it("requires steady CPU coverage for every declared proof theme", () => {
    const candidate = completeThemeBenchmarkWithLatencies(Array(200).fill(33), 33, 33);
    candidate.run = { ...candidate.run, profile: "proof", endedAtMs: 4 * 60 * 60 * 1_000, themeIds: ["open-house", "colorful", "techno"] };
    candidate.stillBaselines.push(
      { ...candidate.stillBaselines[0], themeId: "colorful" },
      { ...candidate.stillBaselines[0], themeId: "techno" }
    );
    const result = validatePerformanceReport(candidate);
    expect(result.violations).toEqual(expect.arrayContaining([
      expect.stringMatching(/no steady CPU samples for colorful/i),
      expect.stringMatching(/no steady CPU samples for techno/i)
    ]));
  });

  it("fails a hot proof theme even when other themes lower the global average", () => {
    const proofThemes = ["open-house", "colorful", "techno"];
    const durationMs = 4 * 60 * 60 * 1_000;
    const dwellMs = 20 * 60 * 1_000;
    const processSamples = Array.from({ length: durationMs / 1_000 }, (_, index) => {
      const atMs = (index + 1) * 1_000;
      const themeId = proofThemes[Math.min(Math.floor(atMs / dwellMs), 11) % proofThemes.length];
      return { atMs, themeId, cpuPercent: themeId === "techno" ? 20 : 10, workingSetBytes: 100 * 1024 * 1024, decodedThemeBytes: 16 * 1024 * 1024, liveAudioNodeCount: 0, cacheBytes: 2 * 1024 * 1024 };
    });
    const candidate = report({
      run: { ...report().run, profile: "proof", endedAtMs: durationMs, themeIds: proofThemes },
      stillBaselines: proofThemes.map((themeId) => ({ ...report().stillBaselines[0], themeId })),
      transitionIntervals: Array.from({ length: 11 }, (_, index) => ({ startedAtMs: (index + 1) * dwellMs, completedAtMs: (index + 1) * dwellMs + 100, fromThemeId: proofThemes[index % proofThemes.length], toThemeId: proofThemes[(index + 1) % proofThemes.length] })),
      processSamples
    });
    candidate.derived = { ...candidate.derived, perThemeCpu: proofThemes.map((themeId) => ({ themeId, meanCpuDeltaPercentage: 0, p95CpuDeltaPercentage: 0 })), finalTwoHourSlopeBytesPerHour: 0, thresholdVerdicts: { ...candidate.derived.thresholdVerdicts, finalTwoHourSlope: true } };
    const result = validatePerformanceReport(candidate);
    expect(result.violations).toEqual(expect.arrayContaining([
      expect.stringMatching(/techno CPU mean delta/i),
      expect.stringMatching(/techno CPU p95 delta/i)
    ]));
  });
});
