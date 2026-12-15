import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, open, readFile, readdir, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { createReviewReport, parseReviewReportArguments, readReviewInput, validateReviewReportDocument, validateRunManifestDocument, writeExclusiveReviewOutput } from "./create-review-report.mjs";
import { thresholds } from "./validate-report.mjs";

const temporaryDirectories = [];
const reviewScript = resolve("scripts/perf/create-review-report.mjs");

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const commonHash = "c".repeat(64);
const build = {
  profile: "qualification",
  gitCommit: "a".repeat(40),
  dirtyPatchHash: "b".repeat(64),
  commonSourceInputHash: commonHash,
  fullBuildInputHash: createHash("sha256").update(`commonSourceInputHash=${commonHash}\nprofile=qualification\n`).digest("hex"),
  qualificationBinarySha256: "e".repeat(64)
};

function raw({ profile = "theme-benchmark", themeIds = ["open-house"], scale = 100, buildOverride = {}, hardwareOverride = {} } = {}) {
  const measured = {
    meanCpuDeltaPercentage: 1, p95CpuDeltaPercentage: 1,
    perThemeCpu: themeIds.map((themeId) => ({ themeId, meanCpuDeltaPercentage: 1, p95CpuDeltaPercentage: 1 })),
    p95VisibleInputLatencyMs: 33, p99VisibleInputLatencyMs: 33, steadyStateWorkingSetDeltaBytes: 0,
    steadyStateSampleAtMs: [1_000], finalHourSlopeBytesPerHour: profile === "interaction" ? 0 : null, finalTwoHourSlopeBytesPerHour: ["proof", "all-themes"].includes(profile) ? 0 : null, final24HourSlopeBytesPerHour: profile === "appliance" ? 0 : null,
    thresholdVerdicts: { cpuMean: true, cpuP95: true, inputLatency: true, workingSet: true, decodedThemeBytes: true, liveAudioNodes: true, cacheBytes: true, rendererCrashes: true, unhandledRejections: true, stuckPressedStates: true, delayedAudioReplays: true, finalHourSlope: profile === "interaction" ? true : null, finalTwoHourSlope: ["proof", "all-themes"].includes(profile) ? true : null, final24HourSlope: profile === "appliance" ? true : null }
  };
  return {
    schemaVersion: "walltouch-performance-report-v1",
    qualificationHardware: { id: "n100", cpuModel: "Intel N100", osBuild: "Windows 11", nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: scale, ...hardwareOverride },
    build: { ...build, ...buildOverride },
    run: { profile, themeIds, motionLevel: "cinematic" },
    metrics: measured,
    thresholds,
    verdict: "pass"
  };
}

function record(report, index, path = `C:\\Users\\person\\private-${index}\\report.json`) {
  return { path, evidenceId: `theme-${index}/report.json`, sha256: String(index).padStart(64, "f").slice(-64), report };
}

function themeMatrix(themeId = "open-house") {
  return [100, 125, 150].map((scale, index) => record(raw({ themeIds: [themeId], scale }), index + 1));
}

function completePerformanceReport() {
  const processSamples = Array.from({ length: 600 }, (_, index) => ({ atMs: (index + 1) * 1_000, themeId: "open-house", cpuPercent: 11, workingSetBytes: 100 * 1024 * 1024, decodedThemeBytes: 16 * 1024 * 1024, liveAudioNodeCount: 0, cacheBytes: 2 * 1024 * 1024 }));
  const qualificationBuild = { ...build, fullBuildInputHash: createHash("sha256").update(`commonSourceInputHash=${commonHash}\nprofile=qualification\n`).digest("hex") };
  return {
    schemaVersion: "walltouch-performance-report-v1",
    qualificationHardware: raw().qualificationHardware,
    build: qualificationBuild,
    run: { profile: "theme-benchmark", startedAtMs: 0, warmupCompletedAtMs: 0, measurementStartedAtMs: 0, endedAtMs: 600_000, themeIds: ["open-house"], motionLevel: "cinematic", declaredThemeCacheBytes: 2 * 1024 * 1024 },
    stillBaselines: [{ themeId: "open-house", meanCpuPercent: 10, p95CpuPercent: 10, workingSetBytes: 100 * 1024 * 1024, liveAudioNodeCount: 0 }],
    ambientMeasurements: [{ themeId: "open-house", meanCpuPercent: 10, p95CpuPercent: 10, workingSetBytes: 100 * 1024 * 1024, liveAudioNodeCount: 0 }],
    transitionIntervals: [],
    processSamples,
    inputAcknowledgements: Array.from({ length: 200 }, (_, index) => ({ acknowledgementId: `ack-${index + 1}`, pointerEventAtMs: 1_000 + index, presentedAtMs: 1_033 + index })),
    transitionPeaks: [],
    safetyCounters: { rendererCrashes: 0, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 },
    derived: { meanCpuDeltaPercentage: 1, p95CpuDeltaPercentage: 1, perThemeCpu: [{ themeId: "open-house", meanCpuDeltaPercentage: 1, p95CpuDeltaPercentage: 1 }], p95VisibleInputLatencyMs: 33, p99VisibleInputLatencyMs: 33, steadyStateWorkingSetDeltaBytes: 0, steadyStateSampleAtMs: processSamples.map((sample) => sample.atMs), finalHourSlopeBytesPerHour: null, finalTwoHourSlopeBytesPerHour: null, final24HourSlopeBytesPerHour: null, thresholdVerdicts: { cpuMean: true, cpuP95: true, inputLatency: true, workingSet: true, decodedThemeBytes: true, liveAudioNodes: true, cacheBytes: true, rendererCrashes: true, unhandledRejections: true, stuckPressedStates: true, delayedAudioReplays: true, finalHourSlope: null, finalTwoHourSlope: null, final24HourSlope: null } }
  };
}

async function reviewCliFixture() {
  const root = await mkdtemp(join(tmpdir(), "walltouch-review-output-"));
  temporaryDirectories.push(root);
  const inputs = [];
  for (const scale of [100, 125, 150]) {
    const report = completePerformanceReport();
    report.qualificationHardware.windowsScalePercent = scale;
    const input = join(root, String(scale), "report.json");
    await mkdir(join(root, String(scale)));
    await writeFile(input, `${JSON.stringify(report)}\n`, "utf8");
    inputs.push(input);
  }
  return { root, inputs, output: join(root, "review.json") };
}

function invokeReviewCli(fixture) {
  return spawnSync(process.execPath, [
    reviewScript,
    "--profile", "theme-benchmark",
    ...fixture.inputs.flatMap((input) => ["--input", input]),
    "--output", fixture.output
  ], { encoding: "utf8", timeout: 30_000 });
}

async function inputRootFixture() {
  const root = await mkdtemp(join(tmpdir(), "walltouch-review-input-root-"));
  temporaryDirectories.push(root);
  const realInputRoot = join(root, "real-input-root");
  await mkdir(realInputRoot);
  for (const scale of [100, 125, 150]) {
    const directory = join(realInputRoot, `bench-${scale}`);
    await mkdir(directory);
    const report = completePerformanceReport();
    report.qualificationHardware.windowsScalePercent = scale;
    await writeFile(join(directory, "report.json"), `${JSON.stringify(report)}\n`, "utf8");
  }
  return { root, realInputRoot, linkedInputRoot: join(root, "linked-input-root"), output: join(root, "review.json") };
}

describe("review report exporter", () => {
  it("exports and validates Gallery 2 benchmark reviews", () => {
    const output = createReviewReport("theme-benchmark", themeMatrix("gallery-two"));
    expect(output.inputs.map((input) => input.themeIds)).toEqual([["gallery-two"], ["gallery-two"], ["gallery-two"]]);
    expect(() => validateReviewReportDocument(output)).not.toThrow();
  });

  it("creates a review output when the requested path is new", async () => {
    const fixture = await reviewCliFixture();
    const first = invokeReviewCli(fixture);
    expect(first.status, first.stderr).toBe(0);
    expect(JSON.parse(await readFile(fixture.output, "utf8"))).toMatchObject({ profile: "theme-benchmark", verdict: "pass" });
  });

  it("refuses to overwrite an existing review output and preserves its bytes", async () => {
    const fixture = await reviewCliFixture();
    await writeFile(fixture.output, "operator-owned evidence\n", "utf8");

    const result = invokeReviewCli(fixture);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/already exists|refus|exclusive/i);
    expect(await readFile(fixture.output, "utf8")).toBe("operator-owned evidence\n");
  });

  it("refuses an output directory reached through a symlink or reparse point", async () => {
    const fixture = await reviewCliFixture();
    const realOutputDirectory = join(fixture.root, "real-output");
    const linkedOutputDirectory = join(fixture.root, "linked-output");
    await mkdir(realOutputDirectory);
    await symlink(realOutputDirectory, linkedOutputDirectory, process.platform === "win32" ? "junction" : "dir");
    fixture.output = join(linkedOutputDirectory, "review.json");

    const result = invokeReviewCli(fixture);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/symlink|reparse/i);
    await expect(readFile(join(realOutputDirectory, "review.json"))).rejects.toThrow(/ENOENT/);
  });

  it("rejects an input root reached through a symlink or junction", async () => {
    const fixture = await inputRootFixture();
    await symlink(fixture.realInputRoot, fixture.linkedInputRoot, process.platform === "win32" ? "junction" : "dir");

    const result = spawnSync(process.execPath, [
      reviewScript,
      "--profile", "theme-benchmark",
      "--input-root", fixture.linkedInputRoot,
      "--input-prefix", "bench",
      "--output", fixture.output
    ], { encoding: "utf8", timeout: 30_000 });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/symlink|junction|reparse/i);
    await expect(readFile(fixture.output)).rejects.toThrow(/ENOENT/);
  });

  it("rejects an input file replaced between path inspection and held-handle validation", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-review-replacement-"));
    temporaryDirectories.push(root);
    const input = join(root, "report.json");
    const replacement = join(root, "replacement.json");
    await writeFile(input, "original", "utf8");
    await writeFile(replacement, "replacement", "utf8");

    await expect(readReviewInput(input, 1024, {
      openFile: async (path, flags) => {
        await rm(path);
        await rename(replacement, path);
        return open(path, flags);
      }
    })).rejects.toThrow(/changed|identity|replaced/i);
  });

  it("removes writer-owned staging bytes when the review write fails before publication", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-review-write-failure-"));
    temporaryDirectories.push(root);
    const output = join(root, "review.json");

    await expect(writeExclusiveReviewOutput(output, "canonical review\n", {
      writeStaging: async (handle) => {
        await handle.writeFile("partial review", "utf8");
        throw new Error("injected write failure");
      }
    })).rejects.toThrow(/injected write failure/i);
    await expect(readFile(output)).rejects.toThrow(/ENOENT/);
    expect(await readdir(root)).toEqual([]);
  });

  it("removes writer-owned canonical and staging links when the final publication check fails", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-review-final-check-failure-"));
    temporaryDirectories.push(root);
    const output = join(root, "review.json");

    await expect(writeExclusiveReviewOutput(output, "canonical review\n", {
      afterPublishCheck: async () => { throw new Error("injected final check failure"); }
    })).rejects.toThrow(/injected final check failure/i);
    await expect(readFile(output)).rejects.toThrow(/ENOENT/);
    expect(await readdir(root)).toEqual([]);
  });

  it("accepts exact 1440x2560 inputs and rejects 1080x1920 inputs and direct review documents", () => {
    const exact = createReviewReport("theme-benchmark", themeMatrix());
    expect(exact).toMatchObject({ verdict: "pass", qualificationHardware: { nativeResolution: { width: 1440, height: 2560 } } });

    const wrongMatrix = [100, 125, 150].map((scale, index) => record(raw({ scale, hardwareOverride: { nativeResolution: { width: 1080, height: 1920 } } }), index + 1));
    expect(() => createReviewReport("theme-benchmark", wrongMatrix)).toThrow(/1440.*2560|native resolution/i);

    const wrongDocument = structuredClone(exact);
    wrongDocument.qualificationHardware.nativeResolution = { width: 1080, height: 1920 };
    expect(() => validateReviewReportDocument(wrongDocument)).toThrow(/1440.*2560|native resolution/i);
  });

  it("requires a declared profile and one or more exact inputs", () => {
    expect(() => parseReviewReportArguments(["--profile", "theme-benchmark"])).toThrow("input");
    expect(() => parseReviewReportArguments(["--profile", "theme-benchmark", "--input", "a.json", "--output", "out.json", "--unknown", "x"])).toThrow("Unknown");
  });

  it("produces a canonical redacted three-scale theme report without serializing local paths", () => {
    const output = createReviewReport("theme-benchmark", themeMatrix());
    expect(output.verdict).toBe("pass");
    expect(JSON.stringify(output)).not.toMatch(/pointer|coordinate|user|C:\\\\/i);
    expect(output.inputs).toHaveLength(3);
    expect(output.inputs[0]).toMatchObject({ evidenceId: expect.any(String), rawReportSha256: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(output.inputs[0]).not.toHaveProperty("path");
  });

  it("rejects incomplete or mixed-theme scale matrices", () => {
    expect(() => createReviewReport("theme-benchmark", themeMatrix().slice(0, 2))).toThrow(/100, 125, and 150|matrix/i);
    const mixed = themeMatrix();
    mixed[2] = record(raw({ themeIds: ["colorful"], scale: 150 }), 9);
    expect(() => createReviewReport("theme-benchmark", mixed)).toThrow(/one theme|matrix/i);
  });

  it("rejects mixed qualification machines and builds", () => {
    const mixedHardware = themeMatrix();
    mixedHardware[1] = record(raw({ scale: 125, hardwareOverride: { cpuModel: "Different CPU" } }), 7);
    expect(() => createReviewReport("theme-benchmark", mixedHardware)).toThrow(/hardware identity/i);

    const mixedBuild = themeMatrix();
    mixedBuild[1] = record(raw({ scale: 125, buildOverride: { qualificationBinarySha256: "9".repeat(64) } }), 8);
    expect(() => createReviewReport("theme-benchmark", mixedBuild)).toThrow(/build identity/i);
  });

  it("requires exactly interaction plus proof for the proof hard gate", () => {
    const interaction = record(raw({ profile: "interaction", themeIds: ["open-house"] }), 1, "interaction/run-manifest.json");
    const proof = record(raw({ profile: "proof", themeIds: ["open-house", "colorful", "techno"] }), 2, "proof/run-manifest.json");
    expect(createReviewReport("proof-hard-gate", [interaction, proof]).verdict).toBe("pass");
    expect(() => createReviewReport("proof-hard-gate", [proof])).toThrow(/interaction.*proof|proof.*interaction/i);
  });

  it("strictly verifies run-manifest keys, report binding, and canonical artifact records", () => {
    const report = completePerformanceReport();
    const manifest = {
      schemaVersion: "walltouch-performance-run-manifest-v1",
      profile: "theme-benchmark",
      reportSha256: createHash("sha256").update(`${JSON.stringify(report)}\n`).digest("hex"),
      artifacts: [
        { path: "a.json", byteLength: 2, sha256: "1".repeat(64) },
        { path: "b.jsonl", byteLength: 0, sha256: "2".repeat(64) }
      ],
      reports: [report]
    };
    expect(() => validateRunManifestDocument(manifest)).not.toThrow();
    expect(() => validateRunManifestDocument({ ...manifest, unexpected: true })).toThrow(/unknown or missing/i);
    expect(() => validateRunManifestDocument({ ...manifest, reportSha256: "0".repeat(64) })).toThrow(/tampering/i);
    expect(() => validateRunManifestDocument({ ...manifest, artifacts: [...manifest.artifacts].reverse() })).toThrow(/order|uniqueness/i);
  });
});
