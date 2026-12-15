import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { buildPerformanceBenchmarkEvidence } from "./performance-benchmark-evidence.mjs";
import { assemblePerformanceReport } from "./assemble-performance-report.mjs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const traceSessionId = "12345678-1234-4234-8234-123456789abc";
const rootProcessId = 4242;
const frequencyHz = 1_000;
const bundleFiles = [{ path: "main/index.js", sha256: "f".repeat(64) }];
const bundleSha256 = hash(bundleFiles.map((file) => `${file.path}\0${file.sha256}\n`).join(""));
const commonHash = "c".repeat(64);
const temporary = [];
afterEach(async () => Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

function sample(themeId, qpcTicks, index) {
  return {
    themeId,
    qpcTicks,
    rootProcessId,
    processCount: 4,
    cumulativeCpuSeconds: 10 + index * 0.04,
    workingSetBytes: 100 * 1024 * 1024,
    renderer: { decodedThemeBytes: 24, liveAudioNodeCount: 0, cacheBytes: 0 }
  };
}

function collection(themeId, firstQpcTicks) {
  return {
    schemaVersion: 2,
    rootProcessId,
    sampleIntervalMs: 1000,
    clock: { domain: "qpc", frequencyHz, traceSessionId },
    samples: Array.from({ length: 601 }, (_, index) => sample(themeId, firstQpcTicks + index * frequencyHz, index)),
    safetyCounters: { rendererCrashes: 0, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 }
  };
}

function inputLatency() {
  const samples = Array.from({ length: 200 }, (_, index) => {
    const pointerQpcTicks = 1_000_100 + index * 2_500;
    return {
      sequenceId: index + 1,
      acknowledgementIdSha256: hash(`ack-${index + 1}`),
      pointerQpcTicks,
      acknowledgedQpcTicks: pointerQpcTicks + 20,
      presentQpcTicks: pointerQpcTicks + 50,
      pointerToAcknowledgementMs: 20,
      visibleLatencyMs: 50,
      visualStateVersion: index + 1
    };
  });
  return { schemaVersion: 2, qualificationPid: rootProcessId, clock: { domain: "qpc", frequencyHz, traceSessionId }, correlatedSampleCount: samples.length, samples };
}

function manifest() {
  return {
    schemaVersion: 1,
    profile: "qualification",
    gitCommit: "a".repeat(40),
    dirtyPatchHash: "b".repeat(64),
    commonSourceInputHash: commonHash,
    fullBuildInputHash: hash(`commonSourceInputHash=${commonHash}\nprofile=qualification\n`),
    commonSourceInputHashExclusions: ["artifacts/**"],
    bundleSha256,
    bundleFiles
  };
}

describe("performance benchmark evidence", () => {
  it("assembles only strict raw N100, build, process, renderer, and correlated-input evidence", () => {
    const still = collection("open-house", 399_000);
    const ambient = collection("open-house", 1_000_000);
    const cinematic = collection("open-house", 1_000_000);
    const result = buildPerformanceBenchmarkEvidence({
      themeId: "open-house",
      scalePercent: 100,
      buildManifest: manifest(),
      readiness: {
        qualificationHardware: {
          id: "n100-wall",
          cpuModel: "Intel N100",
          logicalProcessorCount: 4,
          osBuild: "Windows 11 26100",
          nativeResolution: { width: 1440, height: 2560 },
          windowsScalePercent: 100
        }
      },
      warmupStart: { qpcTicks: 279_000 },
      still,
      ambient,
      cinematic,
      finalSafety: { safetyCounters: cinematic.safetyCounters },
      inputLatency: inputLatency()
    });

    expect(result).toEqual({
      schemaVersion: "walltouch-performance-evidence-v1",
      qualificationHardware: expect.objectContaining({ id: "n100-wall", windowsScalePercent: 100 }),
      buildManifest: manifest(),
      run: {
        profile: "theme-benchmark",
        rootProcessId,
        clock: { domain: "qpc", frequencyHz, traceSessionId },
        startedQpcTicks: 279_000,
        warmupCompletedQpcTicks: 399_000,
        measurementStartedQpcTicks: 1_000_000,
        endedQpcTicks: 1_600_000,
        themeIds: ["open-house"],
        motionLevel: "cinematic",
        declaredThemeCacheBytes: 0
      },
      stillBaselines: [{ themeId: "open-house", samples: still.samples.map((sample) => Object.fromEntries(Object.entries(sample).filter(([key]) => key !== "themeId"))) }],
      ambientMeasurements: [{ themeId: "open-house", samples: ambient.samples }],
      transitionIntervals: [],
      processSamples: cinematic.samples,
      inputLatency: inputLatency(),
      safetyCounters: cinematic.safetyCounters
    });
    expect(JSON.stringify(result)).not.toMatch(/hmac|requestNonce|coordinate|authentication|pipeName/i);
    expect(assemblePerformanceReport(result)).toMatchObject({
      schemaVersion: "walltouch-performance-report-v1",
      run: { profile: "theme-benchmark", themeIds: ["open-house"], motionLevel: "cinematic" },
      inputAcknowledgements: expect.any(Array)
    });
  });

  it("publishes runner evidence from bounded file inputs without overwriting an existing result", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-benchmark-evidence-"));
    temporary.push(root);
    const inputs = {
      manifest: manifest(),
      readiness: { qualificationHardware: { id: "n100-wall", cpuModel: "Intel N100", logicalProcessorCount: 4, osBuild: "Windows 11 26100", nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: 100 } },
      warmup: { qpcTicks: 279_000 },
      still: collection("open-house", 399_000),
      ambient: collection("open-house", 1_000_000),
      cinematic: collection("open-house", 1_000_000),
      finalSafety: { safetyCounters: { rendererCrashes: 0, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 } },
      latency: inputLatency()
    };
    for (const [name, value] of Object.entries(inputs)) await writeFile(join(root, `${name}.json`), JSON.stringify(value));
    const output = join(root, "evidence.json");
    const cli = [
      resolve("scripts/perf/performance-benchmark-evidence.mjs"),
      "--theme", "open-house", "--scale", "100",
      "--manifest", join(root, "manifest.json"), "--readiness", join(root, "readiness.json"),
      "--warmup-start", join(root, "warmup.json"),
      "--still", join(root, "still.json"), "--ambient", join(root, "ambient.json"), "--cinematic", join(root, "cinematic.json"),
      "--final-safety", join(root, "finalSafety.json"),
      "--input-latency", join(root, "latency.json"), "--output", output
    ];
    const first = spawnSync(process.execPath, cli, { encoding: "utf8" });
    expect(first.status, first.stderr).toBe(0);
    expect(JSON.parse(first.stdout)).toEqual({ evidenceWritten: true });
    expect(JSON.parse(await readFile(output, "utf8"))).toMatchObject({ schemaVersion: "walltouch-performance-evidence-v1", run: { themeIds: ["open-house"] } });
    const second = spawnSync(process.execPath, cli, { encoding: "utf8" });
    expect(second.status).not.toBe(0);
    expect(second.stderr).toMatch(/already exists/i);
  });

  it("rejects renderer safety counters that regress between Still and Cinematic collection", () => {
    const still = collection("open-house", 399_000);
    still.safetyCounters.rendererCrashes = 1;
    const input = {
      themeId: "open-house",
      scalePercent: 100,
      buildManifest: manifest(),
      readiness: { qualificationHardware: { id: "n100-wall", cpuModel: "Intel N100", logicalProcessorCount: 4, osBuild: "Windows 11 26100", nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: 100 } },
      warmupStart: { qpcTicks: 279_000 },
      still,
      ambient: collection("open-house", 1_000_000),
      cinematic: collection("open-house", 1_000_000),
      finalSafety: { safetyCounters: { rendererCrashes: 1, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 } },
      inputLatency: inputLatency()
    };
    expect(() => buildPerformanceBenchmarkEvidence(input)).toThrow(/safety counters regressed/i);
  });

  it("rejects shortened or tampered warmup evidence", () => {
    const base = {
      themeId: "open-house",
      scalePercent: 100,
      buildManifest: manifest(),
      readiness: { qualificationHardware: { id: "n100-wall", cpuModel: "Intel N100", logicalProcessorCount: 4, osBuild: "Windows 11 26100", nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: 100 } },
      still: collection("open-house", 399_000),
      ambient: collection("open-house", 1_000_000),
      cinematic: collection("open-house", 1_000_000),
      finalSafety: { safetyCounters: { rendererCrashes: 0, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 } },
      inputLatency: inputLatency()
    };
    expect(() => buildPerformanceBenchmarkEvidence({ ...base, warmupStart: { qpcTicks: 280_000 } })).toThrow(/at least 120 seconds/i);
    expect(() => buildPerformanceBenchmarkEvidence({ ...base, warmupStart: { qpcTicks: 279_000, claimedSeconds: 120 } })).toThrow(/unknown or missing fields/i);
  });

  it("uses the post-invalidation safety sample and refuses counter regression", () => {
    const still = collection("open-house", 399_000);
    const ambient = collection("open-house", 1_000_000);
    const cinematic = collection("open-house", 1_000_000);
    const base = {
      themeId: "open-house",
      scalePercent: 100,
      buildManifest: manifest(),
      readiness: { qualificationHardware: { id: "n100-wall", cpuModel: "Intel N100", logicalProcessorCount: 4, osBuild: "Windows 11 26100", nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: 100 } },
      warmupStart: { qpcTicks: 279_000 },
      still,
      ambient,
      cinematic,
      inputLatency: inputLatency()
    };
    expect(buildPerformanceBenchmarkEvidence({
      ...base,
      finalSafety: { safetyCounters: { ...cinematic.safetyCounters, stuckPressedStates: 1 } }
    }).safetyCounters.stuckPressedStates).toBe(1);
    cinematic.safetyCounters.rendererCrashes = 1;
    expect(() => buildPerformanceBenchmarkEvidence({
      ...base,
      finalSafety: { safetyCounters: { rendererCrashes: 0, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 } }
    })).toThrow(/post-invalidation safety counters regressed/i);
  });
});
