import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { finished } from "node:stream/promises";
import { createPackage } from "@electron/asar";
import { describe, expect, it } from "vitest";
import { deriveFullBuildInputHash, hashCommonSourceInputsForTest } from "./buildIdentity.mjs";
import { inspectReleaseCandidate, loadBundleTextFiles } from "./inspect-release-bundle.mjs";
import { validateReviewReportDocument } from "./perf/create-review-report.mjs";
import { thresholds, VALIDATOR_VERSION } from "./perf/validate-report.mjs";

const commonHash = "c".repeat(64);
const qualificationHash = "d".repeat(64);
const releaseHash = "e".repeat(64);
const qualificationManifest = {
  schemaVersion: 1, profile: "qualification", commonSourceInputHash: commonHash,
  fullBuildInputHash: deriveFullBuildInputHash(commonHash, "qualification"), bundleSha256: qualificationHash
};
const releaseReport = {
  schemaVersion: "walltouch-performance-review-v1", profile: "release-candidate", verifierVersion: VALIDATOR_VERSION,
  qualificationHardware: { id: "n100", cpuModel: "Intel N100", osBuild: "Windows 11", nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: 100 },
  qualificationBuild: { profile: "qualification", gitCommit: "a".repeat(40), dirtyPatchHash: "b".repeat(64), commonSourceInputHash: commonHash, fullBuildInputHash: deriveFullBuildInputHash(commonHash, "qualification"), binarySha256: qualificationHash },
  releaseBuild: { profile: "release", commonSourceInputHash: commonHash, fullBuildInputHash: deriveFullBuildInputHash(commonHash, "release"), binarySha256: releaseHash, bundleSha256: "f".repeat(64) },
  thresholds,
  inputs: [{
    evidenceId: "release/report.json", rawReportSha256: "1".repeat(64), runProfile: "theme-benchmark", themeIds: ["open-house"], windowsScalePercent: 100, motionLevel: "cinematic",
    measured: { meanCpuDeltaPercentage: 1, p95CpuDeltaPercentage: 1, perThemeCpu: [{ themeId: "open-house", meanCpuDeltaPercentage: 1, p95CpuDeltaPercentage: 1 }], p95VisibleInputLatencyMs: 33, p99VisibleInputLatencyMs: 33, steadyStateWorkingSetDeltaBytes: 0, steadyStateSampleAtMs: [1_000], finalHourSlopeBytesPerHour: null, finalTwoHourSlopeBytesPerHour: null, final24HourSlopeBytesPerHour: null, thresholdVerdicts: { cpuMean: true, cpuP95: true, inputLatency: true, workingSet: true, decodedThemeBytes: true, liveAudioNodes: true, cacheBytes: true, rendererCrashes: true, unhandledRejections: true, stuckPressedStates: true, delayedAudioReplays: true, finalHourSlope: null, finalTwoHourSlope: null, final24HourSlope: null } },
    thresholds, verdict: "pass"
  }],
  verdict: "pass"
};
const qualificationFiles = new Map([["main.js", Buffer.from("TouchTrialCollector walltouchQualificationInput walltouchQualificationTrials wallTouchQualificationAudioMetrics qualification-trials:publish TouchTrialEvidenceStore data-qualification-diagnostics qualification-input walltouch-qualification walltouch-input-workload InputWorkloadTarget sendInputEvent")]]);
const preBoardReleaseFiles = new Map([["renderer/assets/shell-PREBOARD.js", Buffer.from('<main data-interface-version="2">')]]);
const releaseFiles = new Map([
  ["main/index.js", Buffer.from("BoardService BoardStore BoardTransfer board:get board:mutate board:scene:get board:scene:save board:flush board:retry board:export-bundle board:export-image board:snapshot")],
  ["preload/shell.cjs", Buffer.from("getBoard mutateBoard getBoardScene saveBoardScene flushBoard retryBoard exportBoardBundle exportBoardImage onBoardSnapshot boardSnapshotSchema boardServiceMutationRequestSchema boardSceneLoadRequestSchema boardSceneSaveRequestSchema boardExportBundleRequestSchema boardExportImageRequestSchema board:get board:mutate board:scene:get board:scene:save board:flush board:retry board:export-bundle board:export-image board:snapshot")],
  ["renderer/shell.html", Buffer.from('<main data-interface-version="2"><script type="module" src="./assets/shell-BOARD.js"></script>')],
  ["renderer/assets/shell-BOARD.js", Buffer.from('LOCAL HOUSEHOLD CANVAS Add to Board New note New checklist Drawing canvas import("./excalidraw-BOARD.js") "./excalidraw-BOARD.css"')],
  ["renderer/assets/excalidraw-BOARD.js", Buffer.from("Excalidraw excalidrawAPI exportToBlob exportToSvg")],
  ["renderer/assets/excalidraw-BOARD.css", Buffer.from(".excalidraw .App-menu .ToolIcon --color-primary")]
]);

describe("release bundle inspector", () => {
  it("accepts V2 release isolation and closes qualification/release identity", () => {
    expect(inspectReleaseCandidate({ releaseFiles, qualificationFiles, qualificationManifest, qualificationBundleSha256: qualificationHash, releaseReport, releaseBinarySha256: releaseHash, currentCommonSourceInputHash: commonHash })).toMatchObject({ verdict: "PASS", releaseInterfaceVersion: "2" });
  });

  it("rejects a loose or fabricated release review before trusting its pass label", () => {
    expect(() => validateReviewReportDocument({ profile: "release-candidate", verdict: "pass", qualificationBuild: releaseReport.qualificationBuild, releaseBuild: releaseReport.releaseBuild })).toThrow(/unknown or missing|schema/i);
    expect(() => inspectReleaseCandidate({ releaseFiles, qualificationFiles, qualificationManifest, qualificationBundleSha256: qualificationHash, releaseReport: { ...releaseReport, unexpected: true }, releaseBinarySha256: releaseHash, currentCommonSourceInputHash: commonHash })).toThrow(/unknown or missing/i);
  });

  it("rejects a produced pre-Board release artifact without the Board main runtime", () => {
    expect(() => inspectReleaseCandidate({ releaseFiles: preBoardReleaseFiles, qualificationFiles, qualificationManifest, qualificationBundleSha256: qualificationHash, releaseReport, releaseBinarySha256: releaseHash, currentCommonSourceInputHash: commonHash })).toThrow(/Board main runtime/i);
  });

  it.each([
    ["strict preload surface", "preload/shell.cjs", /Board preload surface/i],
    ["integrated route", "renderer/assets/shell-BOARD.js", /integrated Board route/i],
    ["lazy renderer chunk", "renderer/assets/excalidraw-BOARD.js", /Excalidraw lazy renderer chunk/i],
    ["renderer CSS", "renderer/assets/excalidraw-BOARD.css", /Excalidraw renderer CSS/i]
  ])("rejects a produced Board artifact without its %s", (_label, missingPath, expectedError) => {
    const files = new Map(releaseFiles);
    files.delete(missingPath);
    expect(() => inspectReleaseCandidate({ releaseFiles: files, qualificationFiles, qualificationManifest, qualificationBundleSha256: qualificationHash, releaseReport, releaseBinarySha256: releaseHash, currentCommonSourceInputHash: commonHash })).toThrow(expectedError);
  });

  it.each(["TouchTrialCollector", "walltouchQualificationInput", "walltouchQualificationTrials", "wallTouchQualificationAudioMetrics", "qualification-trials:publish", "TouchTrialEvidenceStore", "data-qualification-diagnostics", "qualification-input", "walltouch-qualification", "walltouch-input-workload", "InputWorkloadTarget", "sendInputEvent"])("rejects release marker %s", (marker) => {
    const files = new Map(releaseFiles);
    files.set("extra.js", Buffer.from(marker));
    expect(() => inspectReleaseCandidate({ releaseFiles: files, qualificationFiles, qualificationManifest, qualificationBundleSha256: qualificationHash, releaseReport, releaseBinarySha256: releaseHash, currentCommonSourceInputHash: commonHash })).toThrow(/forbidden release instrumentation/i);
  });

  it("requires exact profiles, normative different full hashes, and both binary matches", () => {
    expect(() => inspectReleaseCandidate({ releaseFiles, qualificationFiles, qualificationManifest: { ...qualificationManifest, profile: "release" }, qualificationBundleSha256: qualificationHash, releaseReport, releaseBinarySha256: releaseHash, currentCommonSourceInputHash: commonHash })).toThrow(/qualification manifest profile/i);
    expect(() => inspectReleaseCandidate({ releaseFiles, qualificationFiles, qualificationManifest, qualificationBundleSha256: qualificationHash, releaseReport: { ...releaseReport, releaseBuild: { ...releaseReport.releaseBuild, fullBuildInputHash: "f".repeat(64) } }, releaseBinarySha256: releaseHash, currentCommonSourceInputHash: commonHash })).toThrow(/derivation/i);
    expect(() => inspectReleaseCandidate({ releaseFiles, qualificationFiles, qualificationManifest, qualificationBundleSha256: qualificationHash, releaseReport, releaseBinarySha256: "a".repeat(64), currentCommonSourceInputHash: commonHash })).toThrow(/release binary/i);
    expect(() => inspectReleaseCandidate({ releaseFiles, qualificationFiles, qualificationManifest, qualificationBundleSha256: qualificationHash, releaseReport: { ...releaseReport, qualificationBuild: { ...releaseReport.qualificationBuild, binarySha256: "a".repeat(64) } }, releaseBinarySha256: releaseHash, currentCommonSourceInputHash: commonHash })).toThrow(/qualification binary/i);
    expect(() => inspectReleaseCandidate({ releaseFiles, qualificationFiles, qualificationManifest, qualificationBundleSha256: "a".repeat(64), releaseReport, releaseBinarySha256: releaseHash, currentCommonSourceInputHash: commonHash })).toThrow(/verified qualification bundle/i);
  });

  it("rejects changed common input while allowing generated evidence excluded by the common manifest", async () => {
    const project = await mkdtemp(join(tmpdir(), "walltouch-release-inputs-"));
    await mkdir(join(project, "src"), { recursive: true });
    await writeFile(join(project, "src", "app.ts"), "one");
    const before = hashCommonSourceInputsForTest(project);
    await mkdir(join(project, "artifacts"), { recursive: true });
    await writeFile(join(project, "artifacts", "evidence.json"), "generated");
    expect(hashCommonSourceInputsForTest(project)).toBe(before);
    await mkdir(join(project, "docs", "verification"), { recursive: true });
    await writeFile(join(project, "docs", "verification", "INSTALLER-VERIFICATION.json"), "generated after packaging");
    expect(hashCommonSourceInputsForTest(project)).toBe(before);
    await writeFile(join(project, "src", "app.ts"), "two");
    expect(hashCommonSourceInputsForTest(project)).not.toBe(before);
    expect(() => inspectReleaseCandidate({ releaseFiles, qualificationFiles, qualificationManifest: { ...qualificationManifest, commonSourceInputHash: before, fullBuildInputHash: deriveFullBuildInputHash(before, "qualification") }, qualificationBundleSha256: qualificationHash, releaseReport: { ...releaseReport, qualificationBuild: { ...releaseReport.qualificationBuild, commonSourceInputHash: before, fullBuildInputHash: deriveFullBuildInputHash(before, "qualification") }, releaseBuild: { ...releaseReport.releaseBuild, commonSourceInputHash: before, fullBuildInputHash: deriveFullBuildInputHash(before, "release") } }, releaseBinarySha256: releaseHash, currentCommonSourceInputHash: hashCommonSourceInputsForTest(project) })).toThrow(/current common source/i);
  });

  it("loads fixture directories, requires qualification instrumentation, and allows legacy to omit V2", async () => {
    const qualification = await loadBundleTextFiles(resolve("scripts/perf/fixtures/release-bundles/qualification"));
    const legacy = await loadBundleTextFiles(resolve("scripts/perf/fixtures/release-bundles/legacy"));
    expect([...releaseFiles.values()].map(String).join(" ")).toContain('data-interface-version="2"');
    expect([...qualification.values()].map(String).join(" ")).toContain("walltouch-qualification");
    expect([...legacy.values()].map(String).join(" ")).not.toContain('data-interface-version="2"');
  });

  it("loads nested emitted files from a real Windows ASAR artifact", async () => {
    const project = await mkdtemp(join(tmpdir(), "walltouch-release-asar-"));
    const source = join(project, "source");
    const asarPath = join(project, "app.asar");
    try {
      await mkdir(join(source, "dist-release", "main"), { recursive: true });
      await mkdir(join(source, "dist-release", "preload"), { recursive: true });
      await writeFile(join(source, "dist-release", "main", "index.js"), "nested release runtime", "utf8");
      await writeFile(join(source, "dist-release", "preload", "shell.cjs"), "nested preload runtime", "utf8");
      await finished(await createPackage(source, asarPath));
      const files = await loadBundleTextFiles(asarPath);
      expect(files.get("dist-release/main/index.js")?.toString("utf8")).toBe("nested release runtime");
      expect(files.get("dist-release/preload/shell.cjs")?.toString("utf8")).toBe("nested preload runtime");
    } finally {
      await rm(project, { recursive: true, force: true });
    }
  });

  it("does not require the separately compiled native input driver inside the qualification Electron bundle", () => {
    const withoutNativeDriver = new Map([["main.js", Buffer.from([...qualificationFiles.values()].map(String).join(" ").replace(" sendInputEvent", ""))]]);
    expect(inspectReleaseCandidate({ releaseFiles, qualificationFiles: withoutNativeDriver, qualificationManifest, qualificationBundleSha256: qualificationHash, releaseReport, releaseBinarySha256: releaseHash, currentCommonSourceInputHash: commonHash })).toMatchObject({ verdict: "PASS" });
  });
});
