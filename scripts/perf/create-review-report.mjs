import { createHash, randomUUID } from "node:crypto";
import { link, lstat, mkdir, open, readdir, realpath, unlink } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { deriveFullBuildInputHash } from "../buildIdentity.mjs";
import { thresholds, VALIDATOR_VERSION, validatePerformanceReport } from "./validate-report.mjs";

const reviewProfiles = new Set(["proof-hard-gate", "theme-benchmark", "release-candidate"]);
const portableCompare = (left, right) => Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");
const hashPattern = /^[a-f0-9]{64}$/;
const portableArtifactPathPattern = /^[a-z0-9][a-z0-9._/-]{0,255}$/i;
const installedThemeIds = new Set(["open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"]);
const measuredKeys = ["meanCpuDeltaPercentage", "p95CpuDeltaPercentage", "perThemeCpu", "p95VisibleInputLatencyMs", "p99VisibleInputLatencyMs", "steadyStateWorkingSetDeltaBytes", "steadyStateSampleAtMs", "finalHourSlopeBytesPerHour", "finalTwoHourSlopeBytesPerHour", "final24HourSlopeBytesPerHour", "thresholdVerdicts"];
const thresholdVerdictKeys = ["cpuMean", "cpuP95", "inputLatency", "workingSet", "decodedThemeBytes", "liveAudioNodes", "cacheBytes", "rendererCrashes", "unhandledRejections", "stuckPressedStates", "delayedAudioReplays", "finalHourSlope", "finalTwoHourSlope", "final24HourSlope"];

function exactKeys(value, expected, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) throw new Error(`${label} has unknown or missing fields.`);
}

function finite(value, label) { if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${label} must be finite.`); }
function exactThresholds(value, label) {
  exactKeys(value, Object.keys(thresholds), label);
  for (const [key, expected] of Object.entries(thresholds)) if (value[key] !== expected) throw new Error(`${label}.${key} differs from the canonical threshold.`);
}
function validatePublicQualificationBuild(value) {
  exactKeys(value, ["profile", "gitCommit", "dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash", "binarySha256"], "qualification review build");
  if (value.profile !== "qualification" || !/^[a-f0-9]{40}$/.test(value.gitCommit) || ![value.dirtyPatchHash, value.commonSourceInputHash, value.fullBuildInputHash, value.binarySha256].every((item) => hashPattern.test(item)) || value.fullBuildInputHash !== deriveFullBuildInputHash(value.commonSourceInputHash, "qualification")) throw new Error("Qualification review build identity is invalid.");
}
function validateMeasuredMetrics(value, input) {
  exactKeys(value, measuredKeys, "review measured metrics");
  for (const key of ["meanCpuDeltaPercentage", "p95CpuDeltaPercentage", "p95VisibleInputLatencyMs", "p99VisibleInputLatencyMs", "steadyStateWorkingSetDeltaBytes"]) finite(value[key], `review measured metrics.${key}`);
  if (!Array.isArray(value.perThemeCpu) || JSON.stringify(value.perThemeCpu.map((metric) => metric.themeId)) !== JSON.stringify(input.themeIds)) throw new Error("Review per-theme CPU metrics do not match the declared themes.");
  for (const metric of value.perThemeCpu) {
    exactKeys(metric, ["themeId", "meanCpuDeltaPercentage", "p95CpuDeltaPercentage"], "review per-theme CPU metric");
    finite(metric.meanCpuDeltaPercentage, "review per-theme CPU mean"); finite(metric.p95CpuDeltaPercentage, "review per-theme CPU p95");
  }
  if (!Array.isArray(value.steadyStateSampleAtMs) || value.steadyStateSampleAtMs.length === 0 || value.steadyStateSampleAtMs.some((item) => !Number.isSafeInteger(item) || item < 0)) throw new Error("Review steady-state timestamps are invalid.");
  for (const key of ["finalHourSlopeBytesPerHour", "finalTwoHourSlopeBytesPerHour", "final24HourSlopeBytesPerHour"]) if (value[key] !== null) finite(value[key], `review measured metrics.${key}`);
  exactKeys(value.thresholdVerdicts, thresholdVerdictKeys, "review threshold verdicts");
  for (const [key, verdict] of Object.entries(value.thresholdVerdicts)) if (verdict !== null && typeof verdict !== "boolean") throw new Error(`Review threshold verdict ${key} is invalid.`);
  if (input.verdict === "pass" && Object.values(value.thresholdVerdicts).some((verdict) => verdict === false)) throw new Error("A passing review input contains a failed threshold verdict.");
  const slopeApplicability = input.runProfile === "interaction"
    ? ["finalHourSlopeBytesPerHour", "finalHourSlope"]
    : ["proof", "all-themes"].includes(input.runProfile)
      ? ["finalTwoHourSlopeBytesPerHour", "finalTwoHourSlope"]
      : input.runProfile === "appliance"
        ? ["final24HourSlopeBytesPerHour", "final24HourSlope"]
        : null;
  for (const [metricKey, verdictKey] of [["finalHourSlopeBytesPerHour", "finalHourSlope"], ["finalTwoHourSlopeBytesPerHour", "finalTwoHourSlope"], ["final24HourSlopeBytesPerHour", "final24HourSlope"]]) {
    const applicable = slopeApplicability?.[0] === metricKey;
    if (applicable ? value[metricKey] === null || typeof value.thresholdVerdicts[verdictKey] !== "boolean" : value[metricKey] !== null || value.thresholdVerdicts[verdictKey] !== null) throw new Error("Review slope applicability does not match the input profile.");
  }
  if (input.verdict === "pass" && (value.meanCpuDeltaPercentage > thresholds.meanCpuDeltaPercentage || value.p95CpuDeltaPercentage > thresholds.p95CpuDeltaPercentage || value.perThemeCpu.some((metric) => metric.meanCpuDeltaPercentage > thresholds.meanCpuDeltaPercentage || metric.p95CpuDeltaPercentage > thresholds.p95CpuDeltaPercentage))) throw new Error("A passing review input exceeds a CPU threshold.");
}

export function validateReviewReportDocument(document) {
  const topLevel = ["schemaVersion", "profile", "verifierVersion", "qualificationHardware", "qualificationBuild", ...(Object.hasOwn(document ?? {}, "releaseBuild") ? ["releaseBuild"] : []), "thresholds", "inputs", "verdict"];
  exactKeys(document, topLevel, "review report");
  if (document.schemaVersion !== "walltouch-performance-review-v1" || !reviewProfiles.has(document.profile) || document.verifierVersion !== VALIDATOR_VERSION) throw new Error("Review report schema, profile, or verifier version is unsupported.");
  exactKeys(document.qualificationHardware, ["id", "cpuModel", "osBuild", "nativeResolution", "windowsScalePercent"], "review hardware");
  exactKeys(document.qualificationHardware.nativeResolution, ["width", "height"], "review native resolution");
  if (![document.qualificationHardware.id, document.qualificationHardware.cpuModel, document.qualificationHardware.osBuild].every((item) => typeof item === "string" && item.length > 0 && item.length <= 512) || document.qualificationHardware.nativeResolution.width !== 1440 || document.qualificationHardware.nativeResolution.height !== 2560 || ![100, 125, 150].includes(document.qualificationHardware.windowsScalePercent)) throw new Error("Review qualification hardware must use the exact native 1440x2560 resolution.");
  validatePublicQualificationBuild(document.qualificationBuild);
  if (document.profile === "release-candidate") {
    exactKeys(document.releaseBuild, ["profile", "commonSourceInputHash", "fullBuildInputHash", "binarySha256", "bundleSha256"], "release review build");
    if (document.releaseBuild.profile !== "release" || ![document.releaseBuild.commonSourceInputHash, document.releaseBuild.fullBuildInputHash, document.releaseBuild.binarySha256, document.releaseBuild.bundleSha256].every((item) => hashPattern.test(item)) || document.releaseBuild.fullBuildInputHash !== deriveFullBuildInputHash(document.releaseBuild.commonSourceInputHash, "release") || document.releaseBuild.commonSourceInputHash !== document.qualificationBuild.commonSourceInputHash) throw new Error("Release review build identity or full-input derivation is invalid.");
  } else if (Object.hasOwn(document, "releaseBuild")) throw new Error("Only a release-candidate review may contain a release build.");
  exactThresholds(document.thresholds, "review thresholds");
  if (!Array.isArray(document.inputs) || document.inputs.length === 0) throw new Error("Review report inputs are required.");
  const evidenceIds = new Set();
  for (const input of document.inputs) {
    const keys = ["evidenceId", "rawReportSha256", ...(Object.hasOwn(input ?? {}, "rawManifestSha256") ? ["rawManifestSha256"] : []), "runProfile", "themeIds", "windowsScalePercent", "motionLevel", "measured", "thresholds", "verdict"];
    exactKeys(input, keys, "review input");
    if (typeof input.evidenceId !== "string" || !portableArtifactPathPattern.test(input.evidenceId) || input.evidenceId.includes("\\") || input.evidenceId.split("/").includes("..") || evidenceIds.has(input.evidenceId) || !hashPattern.test(input.rawReportSha256) || (input.rawManifestSha256 !== undefined && !hashPattern.test(input.rawManifestSha256))) throw new Error("Review input identity is invalid.");
    evidenceIds.add(input.evidenceId);
    if (!performanceProfile(input.runProfile) || !Array.isArray(input.themeIds) || input.themeIds.length === 0 || input.themeIds.some((themeId) => !installedThemeIds.has(themeId)) || new Set(input.themeIds).size !== input.themeIds.length || ![100, 125, 150].includes(input.windowsScalePercent) || !["still", "ambient", "cinematic"].includes(input.motionLevel) || !["pass", "fail"].includes(input.verdict)) throw new Error("Review input classification is invalid.");
    const exactThemes = input.runProfile === "theme-benchmark" ? input.themeIds.length === 1
      : input.runProfile === "interaction" ? JSON.stringify(input.themeIds) === JSON.stringify(["open-house"])
        : input.runProfile === "proof" ? JSON.stringify(input.themeIds) === JSON.stringify(["open-house", "colorful", "techno"])
          : JSON.stringify(input.themeIds) === JSON.stringify([...installedThemeIds]);
    if (!exactThemes) throw new Error("Review input themes do not match its performance profile.");
    exactThresholds(input.thresholds, "review input thresholds");
    validateMeasuredMetrics(input.measured, input);
  }
  const failed = document.inputs.some((input) => input.verdict !== "pass");
  if (document.verdict !== (failed ? "fail" : "pass")) throw new Error("Review verdict does not match its inputs.");
  if (document.profile === "theme-benchmark") {
    const firstTheme = JSON.stringify(document.inputs[0].themeIds);
    const scales = document.inputs.map((input) => input.windowsScalePercent).sort((left, right) => left - right);
    if (document.inputs.length !== 3 || document.inputs.some((input) => input.runProfile !== "theme-benchmark" || input.themeIds.length !== 1 || JSON.stringify(input.themeIds) !== firstTheme) || JSON.stringify(scales) !== JSON.stringify([100, 125, 150])) throw new Error("Theme benchmark review matrix is invalid.");
  }
  if (document.profile === "proof-hard-gate") {
    const profiles = document.inputs.map((input) => input.runProfile).sort();
    if (JSON.stringify(profiles) !== JSON.stringify(["interaction", "proof"])) throw new Error("Proof hard-gate review matrix is invalid.");
  }
  return document;
}

function performanceProfile(value) { return ["theme-benchmark", "interaction", "proof", "all-themes", "appliance"].includes(value); }

export function parseReviewReportArguments(argv) {
  const inputs = []; let profile; let output; let inputRoot; let inputPrefix; let releaseBundle;
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]; const value = argv[index + 1];
    if (!value || !flag.startsWith("--")) throw new Error(`Missing value for ${flag}.`);
    if (flag === "--profile") { if (profile) throw new Error("Duplicate --profile."); profile = value; }
    else if (flag === "--input") inputs.push(value);
    else if (flag === "--output") { if (output) throw new Error("Duplicate --output."); output = value; }
    else if (flag === "--input-root") { if (inputRoot) throw new Error("Duplicate --input-root."); inputRoot = value; }
    else if (flag === "--input-prefix") { if (inputPrefix) throw new Error("Duplicate --input-prefix."); inputPrefix = value; }
    else if (flag === "--release-bundle") { if (releaseBundle) throw new Error("Duplicate --release-bundle."); releaseBundle = value; }
    else throw new Error(`Unknown argument: ${flag}`);
    index += 1;
  }
  if (!reviewProfiles.has(profile)) throw new Error("--profile must be proof-hard-gate, theme-benchmark, or release-candidate.");
  if (inputs.length === 0 && !inputRoot) throw new Error("At least one --input or --input-root is required.");
  if (!output) throw new Error("--output is required.");
  if (inputRoot && (!inputPrefix || !/^[a-z0-9][a-z0-9-]*$/.test(inputPrefix))) throw new Error("--input-root requires an exact portable --input-prefix.");
  if (!inputRoot && inputPrefix) throw new Error("--input-prefix requires --input-root.");
  return Object.freeze({ profile, inputs: Object.freeze(inputs), output, inputRoot, inputPrefix, releaseBundle });
}

function within(root, candidate) { const path = relative(root, candidate); return path === "" || (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`)); }

function samePath(left, right) { return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right; }
function sameBigIntIdentity(left, right) { return left.dev === right.dev && left.ino === right.ino; }
function stableBigIntMetadata(left, right) { return left.size === right.size && left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs; }

async function assertRealDirectory(path) {
  const stats = await lstat(path, { bigint: true });
  if (stats.isSymbolicLink() || !stats.isDirectory() || !samePath(resolve(await realpath(path)), resolve(path))) {
    throw new Error(`Review output directory must not use a symlink or reparse point: ${path}`);
  }
}

async function assertRealInputDirectory(path) {
  const absolute = resolve(path);
  const before = await lstat(absolute, { bigint: true });
  if (before.isSymbolicLink() || !before.isDirectory() || !samePath(resolve(await realpath(absolute)), absolute)) {
    throw new Error(`Review input directory must not use a symlink, junction, or reparse point: ${absolute}`);
  }
  const after = await lstat(absolute, { bigint: true });
  if (!sameBigIntIdentity(before, after) || !stableBigIntMetadata(before, after)) throw new Error(`Review input directory changed while being inspected: ${absolute}`);
  return absolute;
}

async function ensureRealDirectory(path) {
  const absolute = resolve(path); const missing = []; let cursor = absolute;
  for (;;) {
    try { await assertRealDirectory(cursor); break; }
    catch (error) {
      if (error?.code !== "ENOENT") throw error;
      missing.unshift(cursor);
      const parent = dirname(cursor);
      if (parent === cursor) throw error;
      cursor = parent;
    }
  }
  for (const directory of missing) {
    try { await mkdir(directory); }
    catch (error) { if (error?.code !== "EEXIST") throw error; }
    await assertRealDirectory(directory);
  }
  await assertRealDirectory(absolute);
}

async function inspectOwnedRegularFile(path, identity) {
  try {
    const stats = await lstat(path, { bigint: true });
    if (stats.isSymbolicLink() || !stats.isFile() || !sameBigIntIdentity(stats, identity) || !samePath(resolve(await realpath(path)), resolve(path))) return null;
    return stats;
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

async function unlinkOwnedRegularFile(path, identity) {
  if (await inspectOwnedRegularFile(path, identity)) await unlink(path);
}

export async function writeExclusiveReviewOutput(path, text, dependencies = {}) {
  if (!dependencies || typeof dependencies !== "object" || Array.isArray(dependencies)
    || Object.keys(dependencies).some((key) => key !== "writeStaging" && key !== "afterPublishCheck")
    || (dependencies.writeStaging !== undefined && typeof dependencies.writeStaging !== "function")
    || (dependencies.afterPublishCheck !== undefined && typeof dependencies.afterPublishCheck !== "function")) throw new Error("Review output writer options are invalid.");
  const output = resolve(path); const outputDirectory = dirname(output);
  await ensureRealDirectory(outputDirectory);
  const staging = `${output}.walltouch-staging-${randomUUID()}`;
  let handle; let identity; let published = false;
  try {
    handle = await open(staging, "wx", 0o600);
    const openedHandle = await handle.stat({ bigint: true }); const openedPath = await lstat(staging, { bigint: true });
    if (!openedHandle.isFile() || openedPath.isSymbolicLink() || !openedPath.isFile() || !sameBigIntIdentity(openedHandle, openedPath)
      || !samePath(resolve(await realpath(staging)), staging)) throw new Error("Review staging file changed after exclusive creation.");
    identity = Object.freeze({ dev: openedHandle.dev, ino: openedHandle.ino });
    if (dependencies.writeStaging) await dependencies.writeStaging(handle, text);
    else { await handle.writeFile(text, "utf8"); await handle.sync(); }
    const stagedHandle = await handle.stat({ bigint: true }); const stagedPath = await lstat(staging, { bigint: true });
    if (!sameBigIntIdentity(stagedHandle, identity) || !sameBigIntIdentity(stagedPath, identity)
      || !stableBigIntMetadata(stagedHandle, stagedPath) || stagedHandle.size !== BigInt(Buffer.byteLength(text, "utf8"))
      || !samePath(resolve(await realpath(staging)), staging)) throw new Error("Review staging file changed while writing.");
    await handle.close(); handle = undefined;
    try { await link(staging, output); published = true; }
    catch (error) {
      if (error?.code === "EEXIST") throw new Error(`Review output already exists; refusing overwrite: ${output}`, { cause: error });
      throw error;
    }
    await assertRealDirectory(outputDirectory);
    const publishedStats = await inspectOwnedRegularFile(output, identity);
    const stagingStats = await inspectOwnedRegularFile(staging, identity);
    if (!publishedStats || !stagingStats || !stableBigIntMetadata(publishedStats, stagingStats)) throw new Error("Review output changed during atomic publication.");
    if (dependencies.afterPublishCheck) await dependencies.afterPublishCheck({ output, staging, identity });
    await unlinkOwnedRegularFile(staging, identity);
    published = false;
  } finally {
    if (handle) await handle.close();
    if (identity) {
      if (published) await unlinkOwnedRegularFile(output, identity);
      await unlinkOwnedRegularFile(staging, identity);
    }
  }
}

export async function readReviewInput(path, limit = 16 * 1024 * 1024, dependencies = {}) {
  if (!Number.isSafeInteger(limit) || limit < 0 || !dependencies || typeof dependencies !== "object" || Array.isArray(dependencies)
    || Object.keys(dependencies).some((key) => key !== "openFile")
    || (dependencies.openFile !== undefined && typeof dependencies.openFile !== "function")) throw new Error("Review input reader options are invalid.");
  const absolute = resolve(path); const openFile = dependencies.openFile ?? open;
  const pathStats = await lstat(absolute, { bigint: true });
  if (!pathStats.isFile() || pathStats.isSymbolicLink() || pathStats.size > BigInt(limit)
    || !samePath(resolve(await realpath(absolute)), absolute)) throw new Error(`Input must be a bounded regular file without symlink or reparse components: ${absolute}`);
  const handle = await openFile(absolute, "r");
  try {
    const before = await handle.stat({ bigint: true });
    if (!before.isFile() || !sameBigIntIdentity(pathStats, before) || !stableBigIntMetadata(pathStats, before) || before.size > BigInt(limit)) {
      throw new Error(`Review input changed or was replaced before reading: ${absolute}`);
    }
    const chunks = []; let total = 0;
    for (;;) {
      const remaining = limit + 1 - total;
      if (remaining <= 0) throw new Error(`Review input exceeds its byte limit while reading: ${absolute}`);
      const buffer = Buffer.allocUnsafe(Math.min(64 * 1024, remaining));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, total);
      if (!Number.isSafeInteger(bytesRead) || bytesRead < 0 || bytesRead > buffer.length) throw new Error(`Review input returned invalid read bounds: ${absolute}`);
      if (bytesRead === 0) break;
      chunks.push(buffer.subarray(0, bytesRead)); total += bytesRead;
    }
    const after = await handle.stat({ bigint: true });
    const finalPathStats = await lstat(absolute, { bigint: true });
    if (BigInt(total) !== before.size || !sameBigIntIdentity(before, after) || !stableBigIntMetadata(before, after)
      || !sameBigIntIdentity(after, finalPathStats) || !stableBigIntMetadata(after, finalPathStats)
      || finalPathStats.isSymbolicLink() || !finalPathStats.isFile() || !samePath(resolve(await realpath(absolute)), absolute)) {
      throw new Error(`Review input changed while being read: ${absolute}`);
    }
    return Buffer.concat(chunks, total);
  } finally {
    await handle.close();
  }
}

async function discoverInputs(rootPath, prefix) {
  const root = await assertRealInputDirectory(rootPath); const realRoot = root; const found = [];
  async function walk(directory) {
    await assertRealInputDirectory(directory);
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const candidate = resolve(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Symlink input is forbidden: ${candidate}`);
      if (entry.isDirectory()) { await assertRealInputDirectory(candidate); await walk(candidate); }
      else if (entry.isFile() && (entry.name === "report.json" || entry.name === "run-manifest.json")) {
        const realCandidate = await realpath(candidate);
        const normalized = relative(root, candidate).split(sep).join("/");
        if (!within(realRoot, realCandidate)) throw new Error(`Input escapes root: ${candidate}`);
        if (normalized.startsWith(`${prefix}/`) || normalized.startsWith(`${prefix}-`)) found.push(candidate);
      }
    }
  }
  await walk(root);
  if (found.length === 0) throw new Error("No report.json or run-manifest.json matched --input-prefix.");
  return found.sort((left, right) => portableCompare(relative(root, left).split(sep).join("/"), relative(root, right).split(sep).join("/")));
}

export function validateRunManifestDocument(document) {
  exactKeys(document, ["schemaVersion", "profile", "reportSha256", "artifacts", "reports"], "run manifest");
  if (document.schemaVersion !== "walltouch-performance-run-manifest-v1" || !Array.isArray(document.reports) || document.reports.length !== 1 || !Array.isArray(document.artifacts) || document.artifacts.length === 0 || !hashPattern.test(document.reportSha256)) throw new Error("Run manifest schema is unsupported.");
  const result = validatePerformanceReport(document.reports[0]);
  if (!result.valid || document.reports[0].run.profile !== document.profile) throw new Error(`Run-manifest report failed independent validation: ${result.violations.join(" ")}`);
  if (document.reportSha256 !== sha256(Buffer.from(`${JSON.stringify(document.reports[0])}\n`))) throw new Error("Run-manifest report hash indicates tampering.");
  let previous = "";
  for (const record of document.artifacts) {
    exactKeys(record, ["path", "byteLength", "sha256"], "run-manifest artifact");
    if (typeof record.path !== "string" || !portableArtifactPathPattern.test(record.path) || record.path.includes("\\") || record.path.split("/").includes("..") || record.path === "run-manifest.json" || !Number.isSafeInteger(record.byteLength) || record.byteLength < 0 || !hashPattern.test(record.sha256)) throw new Error("Run-manifest artifact record is invalid.");
    if (previous && portableCompare(previous, record.path) >= 0) throw new Error("Run-manifest artifact order or uniqueness is invalid.");
    previous = record.path;
  }
  return result;
}

function normalizeInput(path, bytes) {
  const document = JSON.parse(bytes.toString("utf8"));
  const inputHash = sha256(bytes);
  if (path.endsWith("report.json")) {
    const result = validatePerformanceReport(document);
    if (!result.valid) throw new Error(`Invalid performance report ${path}: ${result.violations.join(" ")}`);
    return [{ path, evidenceId: `evidence/${inputHash.slice(0, 16)}-report.json`, sha256: inputHash, report: document, metrics: result.metrics }];
  }
  let manifestResult;
  try { manifestResult = validateRunManifestDocument(document); }
  catch (error) { throw new Error(`Invalid run manifest ${path}: ${error instanceof Error ? error.message : String(error)}`, { cause: error }); }
  return document.reports.map((report, index) => {
    return { path, evidenceId: `evidence/${inputHash.slice(0, 16)}-manifest-report-${index + 1}.json`, sha256: document.reportSha256, manifestSha256: inputHash, report, metrics: manifestResult.metrics };
  });
}

function publicBuild(build) { return { profile: build.profile, gitCommit: build.gitCommit, dirtyPatchHash: build.dirtyPatchHash, commonSourceInputHash: build.commonSourceInputHash, fullBuildInputHash: build.fullBuildInputHash, binarySha256: build.qualificationBinarySha256 }; }

function hardwareIdentity(hardware, includeScale = false) {
  return JSON.stringify({
    id: hardware.id,
    cpuModel: hardware.cpuModel,
    osBuild: hardware.osBuild,
    nativeResolution: hardware.nativeResolution,
    ...(includeScale ? { windowsScalePercent: hardware.windowsScalePercent } : {})
  });
}

function assertCommonIdentity(records, includeScale) {
  const hardware = hardwareIdentity(records[0].report.qualificationHardware, includeScale);
  const build = JSON.stringify(records[0].report.build);
  for (const record of records.slice(1)) {
    if (hardwareIdentity(record.report.qualificationHardware, includeScale) !== hardware) throw new Error("Review inputs have different qualification hardware identity.");
    if (JSON.stringify(record.report.build) !== build) throw new Error("Review inputs have different qualification build identity.");
  }
}

function assertReviewMatrix(profile, records) {
  if (profile === "theme-benchmark") {
    if (records.length !== 3) throw new Error("A theme benchmark review requires the exact 100, 125, and 150 percent matrix.");
    const themeIds = records.map((record) => record.report.run.themeIds);
    if (themeIds.some((ids) => ids.length !== 1 || ids[0] !== themeIds[0][0]) || records.some((record) => record.report.run.profile !== "theme-benchmark")) throw new Error("A theme benchmark matrix must contain one theme and one benchmark profile.");
    const scales = records.map((record) => record.report.qualificationHardware.windowsScalePercent).sort((left, right) => left - right);
    if (JSON.stringify(scales) !== JSON.stringify([100, 125, 150])) throw new Error("A theme benchmark review requires the exact 100, 125, and 150 percent matrix.");
    assertCommonIdentity(records, false);
    return;
  }
  if (profile === "proof-hard-gate") {
    const runProfiles = records.map((record) => record.report.run.profile).sort();
    if (records.length !== 2 || JSON.stringify(runProfiles) !== JSON.stringify(["interaction", "proof"])) throw new Error("The proof hard gate requires exactly one interaction and one proof report.");
    const proof = records.find((record) => record.report.run.profile === "proof");
    if (!["open-house", "colorful", "techno"].every((themeId) => proof.report.run.themeIds.includes(themeId))) throw new Error("The proof hard gate proof report is missing a proof theme.");
    assertCommonIdentity(records, true);
    return;
  }
  assertCommonIdentity(records, true);
}

export function createReviewReport(profile, records, releaseBuild = undefined) {
  if (!reviewProfiles.has(profile) || !Array.isArray(records) || records.length === 0) throw new Error("Review profile and validated records are required.");
  assertReviewMatrix(profile, records);
  const evidenceIds = new Set();
  const inputs = records.map((record) => ({
    evidenceId: record.evidenceId, rawReportSha256: record.sha256, ...(record.manifestSha256 ? { rawManifestSha256: record.manifestSha256 } : {}),
    runProfile: record.report.run.profile,
    themeIds: record.report.run.themeIds, windowsScalePercent: record.report.qualificationHardware.windowsScalePercent,
    motionLevel: record.report.run.motionLevel, measured: record.metrics ?? record.report.metrics, thresholds: record.report.thresholds ?? thresholds,
    verdict: record.report.verdict ?? "pass"
  })).map((input) => {
    if (typeof input.evidenceId !== "string" || !/^[a-z0-9][a-z0-9._/-]{0,255}$/i.test(input.evidenceId) || input.evidenceId.includes("\\") || input.evidenceId.split("/").includes("..") || evidenceIds.has(input.evidenceId)) throw new Error("Review evidence ID is unsafe or duplicated.");
    evidenceIds.add(input.evidenceId);
    return input;
  }).sort((left, right) => portableCompare(left.evidenceId, right.evidenceId));
  const failed = inputs.some((input) => input.verdict !== "pass");
  const qualification = records[0].report;
  const result = {
    schemaVersion: "walltouch-performance-review-v1", profile, verifierVersion: VALIDATOR_VERSION,
    qualificationHardware: qualification.qualificationHardware, qualificationBuild: publicBuild(qualification.build),
    ...(releaseBuild ? { releaseBuild } : {}), thresholds, inputs, verdict: failed ? "fail" : "pass"
  };
  return validateReviewReportDocument(JSON.parse(JSON.stringify(result)));
}

async function loadReleaseBuild(bundlePath, qualificationBuild) {
  const bundleBytes = await readReviewInput(resolve(bundlePath), 2 * 1024 * 1024 * 1024);
  const manifestPath = resolve(dirname(resolve(bundlePath)), "build-manifest.json");
  const manifest = JSON.parse((await readReviewInput(manifestPath)).toString("utf8"));
  if (manifest.profile !== "release" || !/^[a-f0-9]{64}$/.test(manifest.commonSourceInputHash) || !/^[a-f0-9]{64}$/.test(manifest.fullBuildInputHash)) throw new Error("Release build manifest is invalid.");
  if (manifest.commonSourceInputHash !== qualificationBuild.commonSourceInputHash) throw new Error("Qualification and release common source hashes differ.");
  if (manifest.fullBuildInputHash !== deriveFullBuildInputHash(manifest.commonSourceInputHash, "release") || qualificationBuild.fullBuildInputHash !== deriveFullBuildInputHash(qualificationBuild.commonSourceInputHash, "qualification")) throw new Error("Build full input hash derivation mismatch.");
  const releaseSha = sha256(bundleBytes);
  if (!manifest.bundleSha256 || manifest.bundleSha256 === qualificationBuild.qualificationBinarySha256) throw new Error("Release binary identity is missing or is not distinct.");
  return { profile: "release", commonSourceInputHash: manifest.commonSourceInputHash, fullBuildInputHash: manifest.fullBuildInputHash, binarySha256: releaseSha, bundleSha256: manifest.bundleSha256 };
}

async function main(argv) {
  const arguments_ = parseReviewReportArguments(argv);
  const paths = [...arguments_.inputs.map((path) => resolve(path)), ...(arguments_.inputRoot ? await discoverInputs(arguments_.inputRoot, arguments_.inputPrefix) : [])];
  const records = (await Promise.all(paths.map(async (path) => normalizeInput(path, await readReviewInput(path))))).flat();
  const releaseBuild = arguments_.releaseBundle ? await loadReleaseBuild(arguments_.releaseBundle, records[0].report.build) : undefined;
  const result = createReviewReport(arguments_.profile, records, releaseBuild);
  await writeExclusiveReviewOutput(arguments_.output, `${JSON.stringify(result, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify({ verdict: result.verdict, output: resolve(arguments_.output) })}\n`);
  if (result.verdict !== "pass") process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2)).catch((error) => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
