import { createHash } from "node:crypto";
import { lstat, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assemblePerformanceReport } from "./assemble-performance-report.mjs";
import { validatePerformanceReport } from "./validate-report.mjs";
import { createSoakPlan } from "./soak-contract.mjs";
import { validateSoakTraceProvenance } from "./soak-trace-provenance.mjs";

function exactKeys(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  const actual = Object.keys(value).sort(); const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) throw new Error(`${label} has unknown or missing fields.`);
}

function sameJson(left, right) { return JSON.stringify(left) === JSON.stringify(right); }
const portablePathPattern = /^(?![a-z]:)(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[a-z0-9][a-z0-9._/-]*$/i;
const forbiddenTextFieldPattern = /"(?:x|y|left|right|top|bottom|coordinate|coordinates|pointerx|pointery|targetrect|cssrect|runnonce|leaseid|controlsecret|authenticationtoken)"\s*:/i;
const textualArtifactPattern = /\.(?:csv|json|jsonl|txt)$/i;
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function validateArtifactPath(path) {
  if (typeof path !== "string" || !portablePathPattern.test(path) || path.includes("\\") || path.split("/").includes("..") || path === "run-manifest.json") throw new Error("Run-manifest artifact path is unsafe.");
}

export function createHashedRunManifest({ profile, report, artifacts }) {
  const validation = validatePerformanceReport(report);
  if (!validation.valid || report.run.profile !== profile) throw new Error("Run manifest requires one independently validated report for its exact profile.");
  if (!Array.isArray(artifacts) || artifacts.length === 0) throw new Error("Run manifest requires hashed artifacts.");
  const records = artifacts.map(({ path, bytes }) => {
    validateArtifactPath(path);
    if (!Buffer.isBuffer(bytes)) throw new Error(`Run-manifest artifact bytes are invalid: ${path}`);
    if (textualArtifactPattern.test(path) && forbiddenTextFieldPattern.test(bytes.toString("utf8"))) throw new Error(`Run-manifest artifact contains a forbidden privacy or secret field: ${path}`);
    return { path, byteLength: bytes.byteLength, sha256: sha256(bytes) };
  }).sort((left, right) => Buffer.compare(Buffer.from(left.path, "utf8"), Buffer.from(right.path, "utf8")));
  if (new Set(records.map(({ path }) => path)).size !== records.length) throw new Error("Run-manifest artifact paths must be unique.");
  return Object.freeze({
    schemaVersion: "walltouch-performance-run-manifest-v1",
    profile,
    reportSha256: sha256(Buffer.from(`${JSON.stringify(report)}\n`)),
    artifacts: Object.freeze(records),
    reports: Object.freeze([report])
  });
}

export function verifyHashedRunManifest(manifest, artifactsByPath) {
  exactKeys(manifest, ["schemaVersion", "profile", "reportSha256", "artifacts", "reports"], "run manifest");
  if (manifest.schemaVersion !== "walltouch-performance-run-manifest-v1" || !Array.isArray(manifest.reports) || manifest.reports.length !== 1 || !Array.isArray(manifest.artifacts) || manifest.artifacts.length === 0) throw new Error("Run manifest schema is unsupported.");
  const validation = validatePerformanceReport(manifest.reports[0]);
  if (!validation.valid || manifest.reports[0].run.profile !== manifest.profile) throw new Error("Run-manifest report failed independent validation.");
  if (manifest.reportSha256 !== sha256(Buffer.from(`${JSON.stringify(manifest.reports[0])}\n`))) throw new Error("Run-manifest report hash indicates tampering.");
  let previous = "";
  for (const record of manifest.artifacts) {
    exactKeys(record, ["path", "byteLength", "sha256"], "run-manifest artifact");
    validateArtifactPath(record.path);
    if (previous && Buffer.compare(Buffer.from(previous, "utf8"), Buffer.from(record.path, "utf8")) >= 0) throw new Error("Run-manifest artifact order or uniqueness is invalid.");
    const bytes = artifactsByPath.get(record.path);
    if (!Buffer.isBuffer(bytes) || bytes.byteLength !== record.byteLength || sha256(bytes) !== record.sha256) throw new Error(`Run-manifest artifact hash indicates tampering: ${record.path}`);
    previous = record.path;
  }
  if (artifactsByPath.size !== manifest.artifacts.length) throw new Error("Run-manifest artifact set differs from disk.");
}

export function finalizeSoakRun({ plan, capture, buildManifest, inputLatency }) {
  exactKeys(plan, ["schemaVersion", "profile", "durationHours", "durationSeconds", "scalePercent", "warmupSeconds", "warmupThemeId", "stillBaselineSecondsPerTheme", "stillBaselineAllocations", "inputWorkload", "transitionExclusionSeconds", "themeIds", "rawMeasuredSampleCount", "segments", "transitions"], "soak plan");
  const expectedPlan = createSoakPlan(plan.profile, plan.durationHours, plan.scalePercent);
  if (!sameJson(plan, expectedPlan)) throw new Error("Soak plan differs from the canonical profile schedule.");
  exactKeys(capture, ["schemaVersion", "qualificationHardware", "run", "stillBaselines", "transitionIntervals", "processSamples", "safetyCounters"], "soak capture");
  if (capture.schemaVersion !== "walltouch-soak-capture-v1") throw new Error("Soak capture schema is unsupported.");
  if (capture.qualificationHardware.windowsScalePercent !== plan.scalePercent) throw new Error("Qualification hardware scale differs from the requested soak scale.");
  if (!Array.isArray(capture.processSamples) || capture.processSamples.length !== plan.rawMeasuredSampleCount) throw new Error("Soak capture does not contain the full file-backed one-second sample interval.");
  const frequencyHz = capture.run?.clock?.frequencyHz;
  if (!Number.isSafeInteger(frequencyHz) || frequencyHz < 1) throw new Error("Soak capture QPC frequency is invalid.");
  const observedWarmupSeconds = (capture.run.warmupCompletedQpcTicks - capture.run.startedQpcTicks) / frequencyHz;
  if (Math.abs(observedWarmupSeconds - plan.warmupSeconds) > 1) throw new Error("Soak capture did not prove the exact profile warmup interval.");
  const observedMeasurementSeconds = (capture.run.endedQpcTicks - capture.run.measurementStartedQpcTicks) / frequencyHz;
  if (Math.abs(observedMeasurementSeconds - plan.durationSeconds) > 1) throw new Error("Soak capture did not prove the exact post-baseline measurement interval.");
  for (const sample of capture.processSamples) {
    const elapsedSeconds = (sample.qpcTicks - capture.run.measurementStartedQpcTicks) / frequencyHz;
    const segmentIndex = Math.min(Math.max(0, Math.floor(elapsedSeconds / 1_200)), plan.segments.length - 1);
    if (sample.themeId !== plan.segments[segmentIndex].themeId) throw new Error("Measured theme differs from the canonical soak theme schedule.");
  }
  if (!Array.isArray(capture.stillBaselines) || capture.stillBaselines.length !== plan.stillBaselineAllocations.length) throw new Error("Soak capture does not contain every ten-minute Still baseline.");
  let priorBaselineEnd = capture.run.warmupCompletedQpcTicks;
  for (const [index, allocation] of plan.stillBaselineAllocations.entries()) {
    const baseline = capture.stillBaselines[index];
    if (baseline?.themeId !== allocation.themeId || !Array.isArray(baseline.samples) || baseline.samples.length !== allocation.seconds + 1) throw new Error(`Ten-minute Still baseline for ${allocation.themeId} is incomplete.`);
    const first = baseline.samples[0]; const last = baseline.samples.at(-1);
    if (!first || !last || first.qpcTicks < capture.run.warmupCompletedQpcTicks || first.qpcTicks < priorBaselineEnd
      || last.qpcTicks - first.qpcTicks < (allocation.seconds * frequencyHz) - frequencyHz
      || last.qpcTicks - first.qpcTicks > (allocation.seconds * frequencyHz) + frequencyHz
      || last.qpcTicks > capture.run.measurementStartedQpcTicks) {
      throw new Error(`Still baseline for ${allocation.themeId} must be a full ten-minute interval after warmup and before measurement.`);
    }
    priorBaselineEnd = last.qpcTicks;
  }
  if (!Array.isArray(capture.transitionIntervals) || capture.transitionIntervals.length !== plan.transitions.length) throw new Error("Soak capture transition count differs from the canonical schedule.");
  for (const [index, expected] of plan.transitions.entries()) {
    const transition = capture.transitionIntervals[index];
    const targetQpcTicks = capture.run.measurementStartedQpcTicks + expected.atSecond * frequencyHz;
    if (transition.fromThemeId !== expected.fromThemeId || transition.toThemeId !== expected.toThemeId) throw new Error("Soak transition themes differ from the canonical schedule.");
    if (transition.startedQpcTicks < targetQpcTicks || transition.startedQpcTicks > targetQpcTicks + frequencyHz) throw new Error("Soak transition boundary is outside its absolute 20-minute target.");
  }
  for (const counter of Object.values(capture.safetyCounters ?? {})) if (counter !== 0) throw new Error("Soak safety counters must remain zero.");
  const evidence = {
    schemaVersion: "walltouch-performance-evidence-v1",
    qualificationHardware: capture.qualificationHardware,
    buildManifest,
    run: { profile: plan.profile, themeIds: plan.themeIds, ...capture.run },
    stillBaselines: capture.stillBaselines,
    transitionIntervals: capture.transitionIntervals,
    processSamples: capture.processSamples,
    inputLatency,
    safetyCounters: capture.safetyCounters
  };
  const report = assemblePerformanceReport(evidence);
  const validation = validatePerformanceReport(report);
  if (!validation.valid) throw new Error(`Independent soak report validation failed: ${validation.violations.join(" ")}`);
  return Object.freeze({ evidence: Object.freeze(evidence), report, validation });
}

async function readRegular(path, maximumBytes, allowEmpty = false) {
  const stats = await lstat(path);
  if (!stats.isFile() || stats.isSymbolicLink() || stats.size > maximumBytes || (!allowEmpty && stats.size < 1)) throw new Error(`Soak input must be a bounded regular file: ${path}`);
  return readFile(path);
}

function parseArguments(argv) {
  const names = ["--plan", "--metadata", "--baselines", "--samples", "--transitions", "--build-manifest", "--input-latency", "--trace-provenance", "--evidence-out", "--report-out", "--manifest-out"];
  const allowed = new Set(names); const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const key = argv[index]; const value = argv[index + 1];
    if (!allowed.has(key) || key in values || typeof value !== "string" || value.length === 0 || value.startsWith("--") || value.includes("\0")) throw new Error(`Invalid soak-finalize argument: ${String(key)}`);
    values[key] = resolve(value);
  }
  if (Object.keys(values).length !== names.length) throw new Error(`Exactly ${names.join(", ")} are required.`);
  const outputRoot = dirname(values["--manifest-out"]);
  for (const value of Object.values(values)) if (dirname(value) !== outputRoot) throw new Error("Every soak finalization input and output must share one bounded artifact directory.");
  return values;
}

function parseJson(bytes, label) {
  try { return JSON.parse(bytes.toString("utf8")); } catch { throw new Error(`${label} is not strict JSON.`); }
}

function parseJsonLines(bytes, label) {
  const text = bytes.toString("utf8");
  if (text.length === 0) return [];
  const lines = text.split(/\r?\n/); if (lines.at(-1) === "") lines.pop();
  if (lines.some((line) => line.length === 0 || Buffer.byteLength(line, "utf8") > 1_048_576)) throw new Error(`${label} contains an empty or oversized record.`);
  return lines.map((line, index) => { try { return JSON.parse(line); } catch { throw new Error(`${label} record ${index + 1} is not JSON.`); } });
}

async function main() {
  const paths = parseArguments(process.argv.slice(2));
  const inputEntries = [
    ["plan", "--plan", 4 * 1024 * 1024, false], ["metadata", "--metadata", 4 * 1024 * 1024, false],
    ["baselines", "--baselines", 64 * 1024 * 1024, false], ["samples", "--samples", 512 * 1024 * 1024, false],
    ["transitions", "--transitions", 16 * 1024 * 1024, true], ["buildManifest", "--build-manifest", 4 * 1024 * 1024, false],
    ["inputLatency", "--input-latency", 64 * 1024 * 1024, false], ["traceProvenance", "--trace-provenance", 4 * 1024 * 1024, false]
  ];
  const bytes = Object.fromEntries(await Promise.all(inputEntries.map(async ([name, flag, limit, allowEmpty]) => [name, await readRegular(paths[flag], limit, allowEmpty)])));
  const plan = parseJson(bytes.plan, "Soak plan"); const metadata = parseJson(bytes.metadata, "Soak metadata");
  const traceProvenance = parseJson(bytes.traceProvenance, "Trace provenance");
  validateSoakTraceProvenance(traceProvenance);
  exactKeys(metadata, ["schemaVersion", "qualificationHardware", "run", "safetyCounters"], "soak metadata");
  const baselineRows = parseJsonLines(bytes.baselines, "Soak baselines");
  const stillBaselines = plan.themeIds.map((themeId) => ({ themeId, samples: baselineRows.filter((row) => row.themeId === themeId).map((row) => { const sample = { ...row }; delete sample.themeId; return sample; }) }));
  const capture = {
    ...metadata,
    stillBaselines,
    processSamples: parseJsonLines(bytes.samples, "Soak process samples"),
    transitionIntervals: parseJsonLines(bytes.transitions, "Soak transitions")
  };
  const inputLatency = parseJson(bytes.inputLatency, "Input latency");
  if (traceProvenance.traceSessionId !== inputLatency?.clock?.traceSessionId) throw new Error("Trace provenance session differs from correlated input evidence.");
  const result = finalizeSoakRun({ plan, capture, buildManifest: parseJson(bytes.buildManifest, "Qualification build manifest"), inputLatency });
  const evidenceBytes = Buffer.from(`${JSON.stringify(result.evidence, null, 2)}\n`); const reportBytes = Buffer.from(`${JSON.stringify(result.report, null, 2)}\n`);
  const artifacts = [
    ...inputEntries.map(([name, flag]) => ({ path: basename(paths[flag]), bytes: bytes[name] })),
    { path: basename(paths["--evidence-out"]), bytes: evidenceBytes }, { path: basename(paths["--report-out"]), bytes: reportBytes }
  ];
  const manifest = createHashedRunManifest({ profile: plan.profile, report: result.report, artifacts });
  verifyHashedRunManifest(manifest, new Map(artifacts.map(({ path, bytes: artifactBytes }) => [path, artifactBytes])));
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  const outputs = [[paths["--evidence-out"], evidenceBytes], [paths["--report-out"], reportBytes], [paths["--manifest-out"], manifestBytes]];
  for (const [path] of outputs) { try { await lstat(path); throw new Error(`Soak output already exists: ${path}`); } catch (error) { if (error?.code !== "ENOENT") throw error; } }
  const temporaries = outputs.map(([path]) => `${path}.tmp-${process.pid}`);
  try {
    await Promise.all(outputs.map(([, outputBytes], index) => writeFile(temporaries[index], outputBytes, { flag: "wx" })));
    for (let index = 0; index < outputs.length; index += 1) await rename(temporaries[index], outputs[index][0]);
  } finally { await Promise.all(temporaries.map((path) => rm(path, { force: true }))); }
  process.stdout.write(`${JSON.stringify({ report: paths["--report-out"], runManifest: paths["--manifest-out"], verdict: "pass" })}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((error) => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
