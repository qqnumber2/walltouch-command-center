import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { validatePerformanceReport } from "./validate-report.mjs";
import { assemblePerformanceReport } from "./assemble-performance-report.mjs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const commonHash = "c".repeat(64);
const bundleFiles = [{ path: "main/index.js", sha256: "f".repeat(64) }];
const bundleSha256 = hash(bundleFiles.map((file) => `${file.path}\0${file.sha256}\n`).join(""));
const traceSessionId = "12345678-1234-4234-8234-123456789abc";
const frequencyHz = 1_000;
const rootProcessId = 4242;
const startedQpcTicks = 1_000_000;

function renderer(overrides = {}) {
  return { decodedThemeBytes: 16 * 1024 * 1024, liveAudioNodeCount: 0, cacheBytes: 2 * 1024 * 1024, ...overrides };
}

function rawSample(qpcTicks, cpuSeconds, motionRenderer = renderer()) {
  return {
    qpcTicks,
    rootProcessId,
    processCount: 4,
    cumulativeCpuSeconds: cpuSeconds,
    workingSetBytes: 100 * 1024 * 1024,
    renderer: motionRenderer
  };
}

function evidence() {
  const baselineSamples = [
    rawSample(startedQpcTicks - 2_000, 10, renderer({ decodedThemeBytes: 0 })),
    rawSample(startedQpcTicks - 1_000, 10.4, renderer({ decodedThemeBytes: 0 })),
    rawSample(startedQpcTicks, 10.8, renderer({ decodedThemeBytes: 0 }))
  ];
  const processSamples = Array.from({ length: 601 }, (_, index) =>
    rawSample(startedQpcTicks + (index * frequencyHz), 20 + (index * 0.44))
  );
  const inputSamples = Array.from({ length: 200 }, (_, index) => {
    const pointerQpcTicks = startedQpcTicks + 100 + (index * 250);
    const acknowledgedQpcTicks = pointerQpcTicks + 20;
    const presentQpcTicks = pointerQpcTicks + 33;
    return {
      sequenceId: index + 1,
      acknowledgementIdSha256: hash(`ack-${index + 1}`),
      pointerQpcTicks,
      acknowledgedQpcTicks,
      presentQpcTicks,
      pointerToAcknowledgementMs: 20,
      visibleLatencyMs: 33,
      visualStateVersion: index + 1
    };
  });
  return {
    schemaVersion: "walltouch-performance-evidence-v1",
    qualificationHardware: {
      id: "n100-wall",
      cpuModel: "Intel N100",
      logicalProcessorCount: 4,
      osBuild: "Windows 11 26100",
      nativeResolution: { width: 1440, height: 2560 },
      windowsScalePercent: 100
    },
    buildManifest: {
      schemaVersion: 1,
      profile: "qualification",
      gitCommit: "a".repeat(40),
      dirtyPatchHash: "b".repeat(64),
      commonSourceInputHash: commonHash,
      fullBuildInputHash: hash(`commonSourceInputHash=${commonHash}\nprofile=qualification\n`),
      commonSourceInputHashExclusions: ["artifacts/**"],
      bundleSha256,
      bundleFiles
    },
    run: {
      profile: "theme-benchmark",
      rootProcessId,
      clock: { domain: "qpc", frequencyHz, traceSessionId },
      startedQpcTicks,
      warmupCompletedQpcTicks: startedQpcTicks,
      measurementStartedQpcTicks: startedQpcTicks,
      endedQpcTicks: startedQpcTicks + 600_000,
      themeIds: ["open-house"],
      motionLevel: "cinematic",
      declaredThemeCacheBytes: 0
    },
    stillBaselines: [{ themeId: "open-house", samples: baselineSamples }],
    ambientMeasurements: [{ themeId: "open-house", samples: baselineSamples.map((sample) => ({ themeId: "open-house", ...sample })) }],
    transitionIntervals: [],
    processSamples: processSamples.map((sample) => ({ themeId: "open-house", ...sample })),
    inputLatency: {
      schemaVersion: 2,
      qualificationPid: rootProcessId,
      clock: { domain: "qpc", frequencyHz, traceSessionId },
      correlatedSampleCount: inputSamples.length,
      samples: inputSamples
    },
    safetyCounters: {
      rendererCrashes: 0,
      unhandledRejections: 0,
      stuckPressedStates: 0,
      delayedAudioReplays: 0
    }
  };
}

describe("performance report evidence assembly", () => {
  it("assembles Gallery 2 evidence under its separate saved identity", () => {
    const candidate = JSON.parse(JSON.stringify(evidence()).replaceAll('"open-house"', '"gallery-two"'));
    const assembled = assemblePerformanceReport(candidate);
    expect(assembled.run.themeIds).toEqual(["gallery-two"]);
    expect(validatePerformanceReport(assembled)).toMatchObject({ valid: true, violations: [] });
  });

  it("accepts exact 1440x2560 hardware and rejects 1080x1920 evidence", () => {
    expect(assemblePerformanceReport(evidence()).qualificationHardware.nativeResolution).toEqual({ width: 1440, height: 2560 });
    const wrongResolution = evidence();
    wrongResolution.qualificationHardware.nativeResolution = { width: 1080, height: 1920 };
    expect(() => assemblePerformanceReport(wrongResolution)).toThrow(/1440.*2560|native resolution/i);
  });

  it("rejects N100 theme-benchmark evidence that omits required Ambient measurements", () => {
    const missingAmbient = evidence();
    delete missingAmbient.ambientMeasurements;
    expect(() => assemblePerformanceReport(missingAmbient)).toThrow(/unknown or missing/i);
  });

  it("derives every report metric from strict raw process, renderer, trace, hardware, and build evidence", () => {
    const report = assemblePerformanceReport(evidence());

    expect(report.build).toEqual({
      profile: "qualification",
      gitCommit: "a".repeat(40),
      dirtyPatchHash: "b".repeat(64),
      commonSourceInputHash: commonHash,
      fullBuildInputHash: hash(`commonSourceInputHash=${commonHash}\nprofile=qualification\n`),
      qualificationBinarySha256: bundleSha256
    });
    expect(report.stillBaselines).toEqual([{
      themeId: "open-house",
      meanCpuPercent: 10,
      p95CpuPercent: 10,
      workingSetBytes: 100 * 1024 * 1024,
      liveAudioNodeCount: 0
    }]);
    expect(report.ambientMeasurements).toEqual(report.stillBaselines);
    expect(report.processSamples).toHaveLength(600);
    expect(report.inputAcknowledgements).toHaveLength(200);
    expect(report.inputAcknowledgements[0]).toEqual({
      acknowledgementId: hash("ack-1"),
      pointerEventAtMs: 1_000_100,
      presentedAtMs: 1_000_133
    });
    expect(report.derived).toMatchObject({
      meanCpuDeltaPercentage: 1,
      p95CpuDeltaPercentage: 1,
      perThemeCpu: [{ themeId: "open-house", meanCpuDeltaPercentage: 1, p95CpuDeltaPercentage: 1 }],
      p95VisibleInputLatencyMs: 33,
      p99VisibleInputLatencyMs: 33,
      steadyStateWorkingSetDeltaBytes: 0
    });
    expect(validatePerformanceReport(report)).toMatchObject({ valid: true, violations: [] });
  });

  it("rejects empty or under-counted compositor correlation instead of turning missing latency into a zero", () => {
    const input = evidence();
    input.inputLatency = { ...input.inputLatency, correlatedSampleCount: 0, samples: [] };
    expect(() => assemblePerformanceReport(input)).toThrow(/at least 200 actual correlated input samples/i);
  });

  it("rejects correlation from another process or trace and rejects claimed latency that differs from QPC evidence", () => {
    const wrongPid = evidence();
    wrongPid.inputLatency = { ...wrongPid.inputLatency, qualificationPid: rootProcessId + 1 };
    expect(() => assemblePerformanceReport(wrongPid)).toThrow(/qualification pid/i);

    const wrongTrace = evidence();
    wrongTrace.inputLatency = { ...wrongTrace.inputLatency, clock: { ...wrongTrace.inputLatency.clock, traceSessionId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } };
    expect(() => assemblePerformanceReport(wrongTrace)).toThrow(/trace clock/i);

    const inventedLatency = evidence();
    inventedLatency.inputLatency.samples[0] = { ...inventedLatency.inputLatency.samples[0], visibleLatencyMs: 1 };
    expect(() => assemblePerformanceReport(inventedLatency)).toThrow(/visible latency differs/i);
  });

  it("rejects caller-supplied derived values, coordinates, and mismatched bundle identities", () => {
    const suppliedDerived = { ...evidence(), derived: { p95VisibleInputLatencyMs: 0 } };
    expect(() => assemblePerformanceReport(suppliedDerived)).toThrow(/evidence has unknown or missing fields/i);

    const coordinate = evidence();
    coordinate.processSamples[1] = { ...coordinate.processSamples[1], x: 400 };
    expect(() => assemblePerformanceReport(coordinate)).toThrow(/process sample has unknown or missing fields/i);

    const changedBundle = evidence();
    changedBundle.buildManifest = { ...changedBundle.buildManifest, bundleSha256: "d".repeat(64) };
    expect(() => assemblePerformanceReport(changedBundle)).toThrow(/bundle sha-256/i);
  });

  it("accepts bounded one-second timer jitter but rejects cadence gaps, CPU regression, and unstable baseline audio", () => {
    const cadence = evidence();
    cadence.processSamples[2] = { ...cadence.processSamples[2], qpcTicks: cadence.processSamples[2].qpcTicks + 20 };
    expect(() => assemblePerformanceReport(cadence)).not.toThrow();

    const gap = evidence();
    gap.processSamples[2] = { ...gap.processSamples[2], qpcTicks: gap.processSamples[2].qpcTicks + 250 };
    expect(() => assemblePerformanceReport(gap)).toThrow(/one-second qpc cadence/i);

    const cpu = evidence();
    cpu.processSamples[2] = { ...cpu.processSamples[2], cumulativeCpuSeconds: 0 };
    expect(() => assemblePerformanceReport(cpu)).toThrow(/cumulative cpu/i);

    const audio = evidence();
    audio.stillBaselines[0].samples[2] = {
      ...audio.stillBaselines[0].samples[2],
      renderer: renderer({ decodedThemeBytes: 0, liveAudioNodeCount: 1 })
    };
    expect(() => assemblePerformanceReport(audio)).toThrow(/stable live audio/i);
  });

  it("preserves a measured threshold failure as evidence instead of refusing or rewriting the run", () => {
    const input = evidence();
    input.inputLatency.samples = input.inputLatency.samples.map((sample) => ({
      ...sample,
      acknowledgedQpcTicks: sample.pointerQpcTicks + 20,
      presentQpcTicks: sample.pointerQpcTicks + 150,
      pointerToAcknowledgementMs: 20,
      visibleLatencyMs: 150
    }));
    const report = assemblePerformanceReport(input);
    expect(report.derived.p95VisibleInputLatencyMs).toBe(150);
    expect(report.derived.thresholdVerdicts.inputLatency).toBe(false);
    expect(validatePerformanceReport(report)).toMatchObject({
      valid: false,
      violations: expect.arrayContaining([expect.stringMatching(/visible input latency exceeds/i)])
    });
  });
});
