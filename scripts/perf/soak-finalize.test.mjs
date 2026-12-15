import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { deriveFullBuildInputHash } from "../buildIdentity.mjs";
import { createHashedRunManifest, finalizeSoakRun } from "./soak-finalize.mjs";
import { verifyHashedRunManifest } from "./soak-verify-manifest.mjs";
import { createSoakPlan } from "./soak-contract.mjs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const traceSessionId = "12345678-1234-4234-8234-123456789abc";
const temporaryDirectories = [];
afterEach(async () => Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

function renderer() {
  return { decodedThemeBytes: 32 * 1024 * 1024, liveAudioNodeCount: 1, cacheBytes: 8 * 1024 * 1024 };
}

function rawSample(qpcTicks, cumulativeCpuSeconds, themeId = undefined) {
  return {
    ...(themeId ? { themeId } : {}),
    qpcTicks,
    rootProcessId: 4242,
    processCount: 4,
    cumulativeCpuSeconds,
    workingSetBytes: 200 * 1024 * 1024,
    renderer: renderer()
  };
}

function buildManifest() {
  const commonSourceInputHash = "1".repeat(64);
  const fileHash = "2".repeat(64);
  return {
    schemaVersion: 1,
    profile: "qualification",
    gitCommit: "3".repeat(40),
    dirtyPatchHash: "4".repeat(64),
    commonSourceInputHash,
    fullBuildInputHash: deriveFullBuildInputHash(commonSourceInputHash, "qualification"),
    commonSourceInputHashExclusions: ["artifacts/**"],
    bundleSha256: hash(`main/index.js\0${fileHash}\n`),
    bundleFiles: [{ path: "main/index.js", sha256: fileHash }]
  };
}

function inputLatency(measurementStartedQpcTicks, plan) {
  const offsets = plan.profile === "interaction"
    ? [...Array.from({ length: 480 }, (_, index) => 2_000 + index * 15_000), plan.durationSeconds * 1_000 - 250]
    : Array.from({ length: 200 }, (_, index) => 1_000 + index * 250);
  const samples = offsets.map((offset, index) => {
    const pointerQpcTicks = measurementStartedQpcTicks + offset;
    return {
      sequenceId: index + 1,
      acknowledgementIdSha256: (index + 1).toString(16).padStart(64, "0"),
      pointerQpcTicks,
      acknowledgedQpcTicks: pointerQpcTicks + 5,
      presentQpcTicks: pointerQpcTicks + 20,
      pointerToAcknowledgementMs: 5,
      visibleLatencyMs: 20,
      visualStateVersion: index + 1
    };
  });
  return { schemaVersion: 2, qualificationPid: 4242, clock: { domain: "qpc", frequencyHz: 1_000, traceSessionId }, correlatedSampleCount: samples.length, samples };
}

function fixture(profile = "interaction", durationHours = 2) {
  const plan = createSoakPlan(profile, durationHours, 100);
  const startedQpcTicks = 1_000_000;
  const warmupCompletedQpcTicks = startedQpcTicks + plan.warmupSeconds * 1_000;
  let baselineStart = warmupCompletedQpcTicks;
  const stillBaselines = plan.stillBaselineAllocations.map((allocation) => {
    const samples = Array.from({ length: allocation.seconds + 1 }, (_, index) => rawSample(baselineStart + index * 1_000, (baselineStart - startedQpcTicks) / 100_000 + index * 0.01));
    baselineStart += allocation.seconds * 1_000;
    return { themeId: allocation.themeId, samples };
  });
  const measurementStartedQpcTicks = baselineStart;
  const endedQpcTicks = measurementStartedQpcTicks + plan.durationSeconds * 1_000;
  const processSamples = Array.from({ length: plan.rawMeasuredSampleCount }, (_, index) => {
    const segment = plan.segments[Math.min(Math.floor(index / 1_200), plan.segments.length - 1)];
    return rawSample(measurementStartedQpcTicks + index * 1_000, 1.2 + index * 0.01, segment.themeId);
  });
  const transitionIntervals = plan.transitions.map((transition) => ({
    startedQpcTicks: measurementStartedQpcTicks + transition.atSecond * 1_000,
    completedQpcTicks: measurementStartedQpcTicks + transition.atSecond * 1_000 + 50,
    fromThemeId: transition.fromThemeId,
    toThemeId: transition.toThemeId
  }));
  return {
    plan,
    capture: {
      schemaVersion: "walltouch-soak-capture-v1",
      qualificationHardware: { id: "n100-wall", cpuModel: "Intel N100", logicalProcessorCount: 4, osBuild: "26100", nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: 100 },
      run: { rootProcessId: 4242, clock: { domain: "qpc", frequencyHz: 1_000, traceSessionId }, startedQpcTicks, warmupCompletedQpcTicks, measurementStartedQpcTicks, endedQpcTicks, motionLevel: "cinematic", declaredThemeCacheBytes: 8 * 1024 * 1024 },
      stillBaselines,
      transitionIntervals,
      processSamples,
      safetyCounters: { rendererCrashes: 0, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 }
    },
    buildManifest: buildManifest(),
    inputLatency: inputLatency(measurementStartedQpcTicks, plan)
  };
}

describe("soak finalization", () => {
  it("assembles and independently validates a complete observed interaction soak", () => {
    const input = fixture();
    const result = finalizeSoakRun(input);
    expect(result.report).toMatchObject({
      schemaVersion: "walltouch-performance-report-v1",
      run: { profile: "interaction", themeIds: ["open-house"] },
      derived: { finalHourSlopeBytesPerHour: 0 }
    });
    expect(result.report.processSamples).toHaveLength(7_200);
    expect(result.validation).toMatchObject({ valid: true, violations: [] });
  });

  it("rejects a measured theme that differs from the canonical 20-minute schedule", () => {
    const input = fixture("proof", 4);
    input.capture.processSamples[1_200] = { ...input.capture.processSamples[1_200], themeId: "techno" };
    expect(() => finalizeSoakRun(input)).toThrow(/theme schedule/i);
  });

  it("rejects a transition that starts outside its absolute 20-minute boundary", () => {
    const input = fixture("proof", 4);
    input.capture.transitionIntervals[0] = {
      ...input.capture.transitionIntervals[0],
      startedQpcTicks: input.capture.transitionIntervals[0].startedQpcTicks + 5_000,
      completedQpcTicks: input.capture.transitionIntervals[0].completedQpcTicks + 5_000
    };
    expect(() => finalizeSoakRun(input)).toThrow(/transition boundary/i);
  });

  it("rejects a warmup outside the exact profile-specific observed interval", () => {
    const input = fixture();
    input.capture.run.warmupCompletedQpcTicks += 1_001;
    input.capture.run.endedQpcTicks += 1_001;
    input.capture.processSamples = input.capture.processSamples.map((sample) => ({ ...sample, qpcTicks: sample.qpcTicks + 1_001 }));
    expect(() => finalizeSoakRun(input)).toThrow(/profile warmup/i);
  });

  it("rejects any per-theme Still baseline that is shorter than ten minutes or begins before warmup completes", () => {
    const shortened = fixture("proof", 4);
    shortened.capture.stillBaselines[1].samples.pop();
    expect(() => finalizeSoakRun(shortened)).toThrow(/ten-minute|baseline.*incomplete/i);

    const premature = fixture("proof", 4);
    premature.capture.stillBaselines[0].samples = premature.capture.stillBaselines[0].samples.map((sample) => ({ ...sample, qpcTicks: sample.qpcTicks - 1_000 }));
    expect(() => finalizeSoakRun(premature)).toThrow(/after.*warmup|baseline.*warmup/i);
  });

  it("rejects interaction evidence whose deterministic inputs stop after the first minute", () => {
    const input = fixture();
    input.inputLatency.samples = input.inputLatency.samples.map((sample, index) => {
      const pointerQpcTicks = input.capture.run.measurementStartedQpcTicks + 1_000 + index * 100;
      return { ...sample, pointerQpcTicks, acknowledgedQpcTicks: pointerQpcTicks + 5, presentQpcTicks: pointerQpcTicks + 20 };
    });
    expect(() => finalizeSoakRun(input)).toThrow(/interaction.*full|input.*two-hour|coverage/i);
  });

  it("creates a canonical run manifest with exact artifact hashes and rejects later tampering", () => {
    const { report } = finalizeSoakRun(fixture());
    const artifacts = [
      { path: "capture.jsonl", bytes: Buffer.from('{"type":"sample"}\n') },
      { path: "report.json", bytes: Buffer.from(`${JSON.stringify(report)}\n`) }
    ];
    const manifest = createHashedRunManifest({ profile: "interaction", report, artifacts });
    expect(manifest).toMatchObject({ schemaVersion: "walltouch-performance-run-manifest-v1", profile: "interaction", reports: [report] });
    expect(manifest.artifacts.map(({ path }) => path)).toEqual(["capture.jsonl", "report.json"]);
    expect(manifest.artifacts[0].sha256).toBe(hash(artifacts[0].bytes));
    expect(() => verifyHashedRunManifest(manifest, new Map(artifacts.map(({ path, bytes }) => [path, bytes])))).not.toThrow();
    expect(() => verifyHashedRunManifest(manifest, new Map([["capture.jsonl", Buffer.from("tampered")], ["report.json", artifacts[1].bytes]]))).toThrow(/hash|tamper/i);
  });

  it("rejects unsafe artifact paths and coordinate or secret-bearing text", () => {
    const { report } = finalizeSoakRun(fixture());
    expect(() => createHashedRunManifest({ profile: "interaction", report, artifacts: [{ path: "../capture.jsonl", bytes: Buffer.from("{}") }] })).toThrow(/path/i);
    expect(() => createHashedRunManifest({ profile: "interaction", report, artifacts: [{ path: "capture.jsonl", bytes: Buffer.from('{"pointerX":42}') }] })).toThrow(/forbidden|privacy/i);
    expect(() => createHashedRunManifest({ profile: "interaction", report, artifacts: [{ path: "capture.jsonl", bytes: Buffer.from('{"controlSecret":"secret"}') }] })).toThrow(/forbidden|privacy/i);
  });

  it("finalizes file-backed raw inputs to evidence, report, and a verified hashed run manifest", async () => {
    const input = fixture();
    const directory = await mkdtemp(join(tmpdir(), "walltouch-soak-finalize-"));
    temporaryDirectories.push(directory);
    const paths = Object.fromEntries(["plan", "metadata", "baselines", "samples", "transitions", "build", "inputLatency", "traceProvenance", "evidence", "report", "manifest"].map((name) => [name, join(directory, `${name}.json${["baselines", "samples", "transitions"].includes(name) ? "l" : ""}`)]));
    paths.manifest = join(directory, "run-manifest.json");
    await writeFile(paths.plan, `${JSON.stringify(input.plan)}\n`);
    await writeFile(paths.metadata, `${JSON.stringify({ schemaVersion: input.capture.schemaVersion, qualificationHardware: input.capture.qualificationHardware, run: input.capture.run, safetyCounters: input.capture.safetyCounters })}\n`);
    await writeFile(paths.baselines, `${input.capture.stillBaselines.flatMap(({ themeId, samples }) => samples.map((sample) => JSON.stringify({ themeId, ...sample }))).join("\n")}\n`);
    await writeFile(paths.samples, `${input.capture.processSamples.map((sample) => JSON.stringify(sample)).join("\n")}\n`);
    await writeFile(paths.transitions, `${input.capture.transitionIntervals.map((transition) => JSON.stringify(transition)).join("\n")}${input.capture.transitionIntervals.length ? "\n" : ""}`);
    await writeFile(paths.build, `${JSON.stringify(input.buildManifest)}\n`);
    await writeFile(paths.inputLatency, `${JSON.stringify(input.inputLatency)}\n`);
    await writeFile(paths.traceProvenance, `${JSON.stringify({ schemaVersion: "walltouch-soak-trace-provenance-v1", traceSessionId, expectedTables: [{ fileName: "PointerEvents.csv", header: "ProcessId,QpcTimestamp" }, { fileName: "CompositorPresents.csv", header: "EmitterProcessId,ClientProcessId,QpcTimestamp" }], rawArtifacts: ["electron-marks.json", "input-latency.etl", "wpa-input-latency/CompositorPresents.csv", "wpa-input-latency/PointerEvents.csv"].map((path, index) => ({ path, byteLength: index + 1, sha256: (index + 1).toString(16).repeat(64) })) })}\n`);
    const result = spawnSync(process.execPath, [
      resolve("scripts/perf/soak-finalize.mjs"), "--plan", paths.plan, "--metadata", paths.metadata,
      "--baselines", paths.baselines, "--samples", paths.samples, "--transitions", paths.transitions,
      "--build-manifest", paths.build, "--input-latency", paths.inputLatency, "--trace-provenance", paths.traceProvenance,
      "--evidence-out", paths.evidence, "--report-out", paths.report, "--manifest-out", paths.manifest
    ], { encoding: "utf8", timeout: 30_000 });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(await readFile(paths.report, "utf8"))).toMatchObject({ run: { profile: "interaction" } });
    const manifest = JSON.parse(await readFile(paths.manifest, "utf8"));
    expect(manifest.artifacts.map(({ path }) => path)).toEqual(["baselines.jsonl", "build.json", "evidence.json", "inputLatency.json", "metadata.json", "plan.json", "report.json", "samples.jsonl", "traceProvenance.json", "transitions.jsonl"]);
    const verification = spawnSync(process.execPath, [resolve("scripts/perf/soak-verify-manifest.mjs"), "--directory", directory], { encoding: "utf8" });
    expect(verification.status, verification.stderr).toBe(0);
    expect(JSON.parse(verification.stdout)).toEqual({ schemaVersion: 1, valid: true, artifactCount: 10 });
    await writeFile(join(directory, "unhashed-extra.json"), "{}\n");
    const extraArtifact = spawnSync(process.execPath, [resolve("scripts/perf/soak-verify-manifest.mjs"), "--directory", directory], { encoding: "utf8" });
    expect(extraArtifact.status).not.toBe(0);
    expect(extraArtifact.stderr).toMatch(/artifact set|unhashed|extra/i);
  });
});
