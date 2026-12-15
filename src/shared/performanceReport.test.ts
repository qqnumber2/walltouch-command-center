import { describe, expect, it } from "vitest";
import { isSteadyStateSample, leastSquaresSlopeBytesPerHour, performanceReportSchema, performanceThresholds, percentile, type PerformanceReport } from "./performanceReport";

export function validPerformanceReport(overrides: Partial<PerformanceReport> = {}): PerformanceReport {
  const samples = Array.from({ length: 61 }, (_, index) => ({
    atMs: index * 1_000,
    themeId: "open-house" as const,
    cpuPercent: 11,
    workingSetBytes: 100 * 1024 * 1024,
    decodedThemeBytes: 16 * 1024 * 1024,
    liveAudioNodeCount: 0,
    cacheBytes: 2 * 1024 * 1024
  }));
  return {
    schemaVersion: "walltouch-performance-report-v1",
    qualificationHardware: {
      id: "n100-mounted-proof-station",
      cpuModel: "Intel N100",
      osBuild: "Windows 11 26200",
      nativeResolution: { width: 1440, height: 2560 },
      windowsScalePercent: 100
    },
    build: {
      profile: "qualification",
      gitCommit: "a".repeat(40),
      dirtyPatchHash: "b".repeat(64),
      commonSourceInputHash: "c".repeat(64),
      fullBuildInputHash: "d".repeat(64),
      qualificationBinarySha256: "e".repeat(64)
    },
    run: {
      profile: "theme-benchmark",
      startedAtMs: 0,
      warmupCompletedAtMs: 0,
      measurementStartedAtMs: 0,
      endedAtMs: 600_000,
      themeIds: ["open-house"],
      motionLevel: "cinematic",
      declaredThemeCacheBytes: 2 * 1024 * 1024
    },
    stillBaselines: [{ themeId: "open-house", meanCpuPercent: 10, p95CpuPercent: 10, workingSetBytes: 100 * 1024 * 1024, liveAudioNodeCount: 0 }],
    transitionIntervals: [],
    processSamples: samples,
    inputAcknowledgements: Array.from({ length: 200 }, (_, index) => ({ acknowledgementId: `ack-${index + 1}`, pointerEventAtMs: 1_000 + index, presentedAtMs: 1_033 + index })),
    transitionPeaks: [],
    safetyCounters: { rendererCrashes: 0, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 },
    derived: {
      meanCpuDeltaPercentage: 1,
      p95CpuDeltaPercentage: 1,
      perThemeCpu: [{ themeId: "open-house", meanCpuDeltaPercentage: 1, p95CpuDeltaPercentage: 1 }],
      p95VisibleInputLatencyMs: 33,
      p99VisibleInputLatencyMs: 33,
      steadyStateWorkingSetDeltaBytes: 0,
      steadyStateSampleAtMs: samples.map((sample) => sample.atMs),
      finalHourSlopeBytesPerHour: null,
      finalTwoHourSlopeBytesPerHour: null,
      final24HourSlopeBytesPerHour: null,
      thresholdVerdicts: {
        cpuMean: true, cpuP95: true, inputLatency: true, workingSet: true, decodedThemeBytes: true,
        liveAudioNodes: true, cacheBytes: true, rendererCrashes: true, unhandledRejections: true,
        stuckPressedStates: true, delayedAudioReplays: true, finalHourSlope: null,
        finalTwoHourSlope: null, final24HourSlope: null
      }
    },
    ...overrides
  };
}

describe("performance report", () => {
  it.each([
    ["all-themes", 8, ["open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"]],
    ["proof", 4, ["open-house", "colorful", "techno"]]
  ] as const)("accepts %s coverage while retaining the original proof themes", (profile, hours, themeIds) => {
    const report = validPerformanceReport();
    const candidate = {
      ...report,
      run: { ...report.run, profile, endedAtMs: hours * 3_600_000, themeIds: [...themeIds] },
      stillBaselines: themeIds.map((themeId) => ({ ...report.stillBaselines[0], themeId })),
      processSamples: themeIds.map((themeId, atMs) => ({ ...report.processSamples[0], themeId, atMs })),
      derived: {
        ...report.derived,
        perThemeCpu: themeIds.map((themeId) => ({ ...report.derived.perThemeCpu[0], themeId })),
        steadyStateSampleAtMs: themeIds.map((_themeId, atMs) => atMs),
        finalTwoHourSlopeBytesPerHour: 0,
        thresholdVerdicts: { ...report.derived.thresholdVerdicts, finalTwoHourSlope: true }
      }
    };
    expect(performanceReportSchema.safeParse(candidate).success).toBe(true);
  });

  it("accepts exact 1440x2560 hardware and rejects a passing 1080x1920 direct report", () => {
    expect(performanceReportSchema.safeParse(validPerformanceReport()).success).toBe(true);
    const report = validPerformanceReport();
    const candidate = { ...report, qualificationHardware: { ...report.qualificationHardware, nativeResolution: { width: 1080, height: 1920 } } };
    expect(performanceReportSchema.safeParse(candidate).success).toBe(false);
  });

  it("publishes the independent target-hardware visible-response limits", () => {
    expect(performanceThresholds.p95VisibleInputLatencyMs).toBe(33);
    expect(performanceThresholds.p99VisibleInputLatencyMs).toBe(50);
  });

  it("admits only a strict qualification report with the immutable build identity", () => {
    expect(performanceReportSchema.parse(validPerformanceReport()).build.profile).toBe("qualification");
    expect(performanceReportSchema.safeParse({ ...validPerformanceReport(), unexpected: true }).success).toBe(false);
  });

  it("rejects malformed identity hashes, unsafe run bounds, and missing timestamped evidence", () => {
    expect(performanceReportSchema.safeParse(validPerformanceReport({ build: { ...validPerformanceReport().build, fullBuildInputHash: "bad" } })).success).toBe(false);
    expect(performanceReportSchema.safeParse(validPerformanceReport({ run: { ...validPerformanceReport().run, endedAtMs: 0 } })).success).toBe(false);
    expect(performanceReportSchema.safeParse(validPerformanceReport({ processSamples: [{ ...validPerformanceReport().processSamples[0], atMs: Number.NaN }] })).success).toBe(false);
  });

  it("requires profile-applicable slopes and reserves short benchmark slopes as null", () => {
    const report = validPerformanceReport();
    expect(performanceReportSchema.safeParse({ ...report, derived: { ...report.derived, finalHourSlopeBytesPerHour: 1 } }).success).toBe(false);
    const interactionDurationMs = 2 * 60 * 60 * 1_000;
    const interaction = {
      ...report,
      run: { ...report.run, profile: "interaction" as const, endedAtMs: interactionDurationMs },
      inputAcknowledgements: Array.from({ length: 200 }, (_, index) => {
        const pointerEventAtMs = 1_000 + Math.floor(index * (interactionDurationMs - 2_000) / 199);
        return { acknowledgementId: `interaction-ack-${index + 1}`, pointerEventAtMs, presentedAtMs: pointerEventAtMs + 20 };
      }),
      derived: { ...report.derived, finalHourSlopeBytesPerHour: 1, thresholdVerdicts: { ...report.derived.thresholdVerdicts, finalHourSlope: true } }
    };
    expect(performanceReportSchema.safeParse(interaction).success).toBe(true);
  });

  it("requires a short benchmark report to carry at least 200 correlated input acknowledgements", () => {
    expect(performanceReportSchema.safeParse(validPerformanceReport({ inputAcknowledgements: [] })).success).toBe(false);
  });

  it("accepts bounded observed timer jitter but rejects a materially short theme benchmark", () => {
    const report = validPerformanceReport();
    expect(performanceReportSchema.safeParse({ ...report, run: { ...report.run, endedAtMs: 600_100 } }).success).toBe(true);
    expect(performanceReportSchema.safeParse({ ...report, run: { ...report.run, endedAtMs: 60_000 } }).success).toBe(false);
  });

  it("measures the profile duration from the post-baseline measurement boundary, not warmup completion", () => {
    const report = validPerformanceReport();
    const run = { ...report.run, warmupCompletedAtMs: 120_000, measurementStartedAtMs: 720_000, endedAtMs: 1_320_000 };
    expect(performanceReportSchema.safeParse({ ...report, run }).success).toBe(true);
    expect(performanceReportSchema.safeParse({ ...report, run: { ...run, measurementStartedAtMs: 710_000 } }).success).toBe(false);
  });

  it("uses the stated transition completion plus 30-second exclusion and a deterministic p95/slope calculation", () => {
    expect(isSteadyStateSample(49_999, [{ fromThemeId: "open-house", toThemeId: "colorful", startedAtMs: 10_000, completedAtMs: 20_000 }])).toBe(false);
    expect(isSteadyStateSample(50_001, [{ fromThemeId: "open-house", toThemeId: "colorful", startedAtMs: 10_000, completedAtMs: 20_000 }])).toBe(true);
    expect(percentile([1, 2, 3, 4, 5], 0.95)).toBe(5);
    expect(leastSquaresSlopeBytesPerHour([{ atMs: 0, workingSetBytes: 0 }, { atMs: 3_600_000, workingSetBytes: 2 * 1024 * 1024 }])).toBe(2 * 1024 * 1024);
  });
});
