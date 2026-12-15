import { createHash } from "node:crypto";
import { deriveFullBuildInputHash } from "../buildIdentity.mjs";
import { latestPermittedSlopeSampleStart, thresholds, validatePerformanceReport } from "./validate-report.mjs";

const evidenceKeys = ["schemaVersion", "qualificationHardware", "buildManifest", "run", "stillBaselines", "transitionIntervals", "processSamples", "inputLatency", "safetyCounters"];
const hardwareKeys = ["id", "cpuModel", "logicalProcessorCount", "osBuild", "nativeResolution", "windowsScalePercent"];
const buildManifestKeys = ["schemaVersion", "profile", "gitCommit", "dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash", "commonSourceInputHashExclusions", "bundleSha256", "bundleFiles"];
const runKeys = ["profile", "rootProcessId", "clock", "startedQpcTicks", "warmupCompletedQpcTicks", "measurementStartedQpcTicks", "endedQpcTicks", "themeIds", "motionLevel", "declaredThemeCacheBytes"];
const clockKeys = ["domain", "frequencyHz", "traceSessionId"];
const rawSampleKeys = ["themeId", "qpcTicks", "rootProcessId", "processCount", "cumulativeCpuSeconds", "workingSetBytes", "renderer"];
const rawBaselineSampleKeys = ["qpcTicks", "rootProcessId", "processCount", "cumulativeCpuSeconds", "workingSetBytes", "renderer"];
const rendererKeys = ["decodedThemeBytes", "liveAudioNodeCount", "cacheBytes"];
const inputLatencyKeys = ["schemaVersion", "qualificationPid", "clock", "correlatedSampleCount", "samples"];
const correlatedSampleKeys = ["sequenceId", "acknowledgementIdSha256", "pointerQpcTicks", "acknowledgedQpcTicks", "presentQpcTicks", "pointerToAcknowledgementMs", "visibleLatencyMs", "visualStateVersion"];
const safetyCounterKeys = ["rendererCrashes", "unhandledRejections", "stuckPressedStates", "delayedAudioReplays"];
const hashPattern = /^[a-f0-9]{64}$/;
const commitPattern = /^[a-f0-9]{40}$/;
const uuidPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const themeIds = new Set(["open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"]);
const profiles = new Set(["theme-benchmark", "interaction", "proof", "all-themes", "appliance"]);

function fail(message) { throw new Error(message); }
function isObject(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function exactKeys(value, keys, label) {
  if (!isObject(value)) fail(`${label} must be an object.`);
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) fail(`${label} has unknown or missing fields.`);
}
function nonNegativeInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) fail(`${label} must be a non-negative safe integer.`);
  return value;
}
function positiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value < 1) fail(`${label} must be a positive safe integer.`);
  return value;
}
function finiteNumber(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`${label} must be finite.`);
  return value;
}
function boundedText(value, label) {
  if (typeof value !== "string" || value.length < 1 || value.length > 512) fail(`${label} is invalid.`);
  return value;
}
function exactHash(value, label) {
  if (typeof value !== "string" || !hashPattern.test(value)) fail(`${label} is invalid.`);
  return value;
}
function rounded(value) { return Math.round(value * 1_000_000_000) / 1_000_000_000; }
function average(values) { return values.reduce((sum, value) => sum + value, 0) / values.length; }
function percentile(values, fraction) {
  if (values.length === 0) fail("Percentile evidence is empty.");
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.ceil(ordered.length * fraction) - 1];
}
function slopePerHour(samples) {
  if (samples.length < 2) fail("Slope evidence requires at least two samples.");
  const meanX = average(samples.map((sample) => sample.atMs));
  const meanY = average(samples.map((sample) => sample.workingSetBytes));
  let covariance = 0;
  let variance = 0;
  for (const sample of samples) {
    covariance += (sample.atMs - meanX) * (sample.workingSetBytes - meanY);
    variance += (sample.atMs - meanX) ** 2;
  }
  if (variance === 0) fail("Slope evidence timestamps do not differ.");
  return rounded(covariance / variance * 3_600_000);
}

function validateClock(clock, label) {
  exactKeys(clock, clockKeys, label);
  if (clock.domain !== "qpc") fail(`${label} must use QPC.`);
  positiveInteger(clock.frequencyHz, `${label} frequency`);
  if (typeof clock.traceSessionId !== "string" || !uuidPattern.test(clock.traceSessionId)) fail(`${label} trace session ID is invalid.`);
  return clock;
}

function qpcToMilliseconds(qpcTicks, frequencyHz, label) {
  positiveInteger(qpcTicks, label);
  const milliseconds = Math.round(qpcTicks / frequencyHz * 1_000);
  if (!Number.isSafeInteger(milliseconds) || milliseconds < 0) fail(`${label} cannot be represented as a report timestamp.`);
  return milliseconds;
}

function validateRenderer(renderer, label) {
  exactKeys(renderer, rendererKeys, label);
  nonNegativeInteger(renderer.decodedThemeBytes, `${label} decoded theme bytes`);
  nonNegativeInteger(renderer.liveAudioNodeCount, `${label} live audio node count`);
  nonNegativeInteger(renderer.cacheBytes, `${label} cache bytes`);
}

function validateRawSample(sample, label, rootProcessId, includeTheme) {
  exactKeys(sample, includeTheme ? rawSampleKeys : rawBaselineSampleKeys, label);
  positiveInteger(sample.qpcTicks, `${label} QPC timestamp`);
  if (sample.rootProcessId !== rootProcessId) fail(`${label} root process ID differs from the qualified process.`);
  positiveInteger(sample.processCount, `${label} process count`);
  finiteNumber(sample.cumulativeCpuSeconds, `${label} cumulative CPU seconds`);
  if (sample.cumulativeCpuSeconds < 0) fail(`${label} cumulative CPU seconds must be non-negative.`);
  nonNegativeInteger(sample.workingSetBytes, `${label} working set bytes`);
  validateRenderer(sample.renderer, `${label} renderer telemetry`);
  if (includeTheme && !themeIds.has(sample.themeId)) fail(`${label} theme ID is invalid.`);
}

function deriveIntervals(samples, rootProcessId, frequencyHz, includeTheme, fallbackThemeId) {
  if (!Array.isArray(samples) || samples.length < 2) fail("Process evidence requires an initial cumulative sample and at least one measured interval.");
  const output = [];
  for (let index = 0; index < samples.length; index += 1) {
    const current = samples[index];
    validateRawSample(current, includeTheme ? "process sample" : "baseline process sample", rootProcessId, includeTheme);
    if (index === 0) continue;
    const previous = samples[index - 1];
    const deltaTicks = current.qpcTicks - previous.qpcTicks;
    if (deltaTicks < frequencyHz * 0.9 || deltaTicks > frequencyHz * 1.1) fail("Process evidence must use a bounded one-second QPC cadence.");
    const deltaCpuSeconds = current.cumulativeCpuSeconds - previous.cumulativeCpuSeconds;
    if (deltaCpuSeconds < 0) fail("Process evidence cumulative CPU seconds regressed.");
    const cpuPercent = rounded(deltaCpuSeconds / (deltaTicks / frequencyHz) * 100);
    output.push({ source: current, themeId: includeTheme ? current.themeId : fallbackThemeId, cpuPercent });
  }
  return output;
}

function validateBuildManifest(manifest) {
  exactKeys(manifest, buildManifestKeys, "build manifest");
  if (manifest.schemaVersion !== 1 || manifest.profile !== "qualification") fail("Build manifest must be the qualification profile.");
  if (typeof manifest.gitCommit !== "string" || !commitPattern.test(manifest.gitCommit)) fail("Build manifest Git commit is invalid.");
  exactHash(manifest.dirtyPatchHash, "Build manifest dirty patch hash");
  exactHash(manifest.commonSourceInputHash, "Build manifest common source-input hash");
  exactHash(manifest.fullBuildInputHash, "Build manifest full input hash");
  exactHash(manifest.bundleSha256, "Build manifest bundle SHA-256");
  if (manifest.fullBuildInputHash !== deriveFullBuildInputHash(manifest.commonSourceInputHash, "qualification")) fail("Build manifest full input hash is not the normative qualification derivation.");
  if (!Array.isArray(manifest.commonSourceInputHashExclusions) || manifest.commonSourceInputHashExclusions.some((entry) => typeof entry !== "string" || entry.length === 0)) fail("Build manifest exclusions are invalid.");
  if (!Array.isArray(manifest.bundleFiles) || manifest.bundleFiles.length === 0) fail("Build manifest bundle file evidence is empty.");
  let previousPath = "";
  const aggregate = [];
  for (const file of manifest.bundleFiles) {
    exactKeys(file, ["path", "sha256"], "build manifest bundle file");
    if (typeof file.path !== "string" || file.path.length === 0 || file.path.includes("\\") || file.path.includes("\0") || file.path.startsWith("/") || /^[a-z]:/i.test(file.path) || file.path.split("/").includes("..")) fail("Build manifest bundle path is invalid.");
    if (previousPath && Buffer.compare(Buffer.from(previousPath, "utf8"), Buffer.from(file.path, "utf8")) >= 0) fail("Build manifest bundle paths are not unique and canonically sorted.");
    exactHash(file.sha256, "Build manifest bundle file SHA-256");
    previousPath = file.path;
    aggregate.push(`${file.path}\0${file.sha256}\n`);
  }
  const computed = createHash("sha256").update(aggregate.join("")).digest("hex");
  if (computed !== manifest.bundleSha256) fail("Build manifest bundle SHA-256 differs from its file evidence.");
}

function validateHardware(hardware) {
  exactKeys(hardware, hardwareKeys, "qualification hardware");
  boundedText(hardware.id, "Qualification hardware ID");
  boundedText(hardware.cpuModel, "Qualification CPU model");
  if (!/\bN100\b/i.test(hardware.cpuModel)) fail("Qualification CPU model is not an Intel N100.");
  positiveInteger(hardware.logicalProcessorCount, "Logical processor count");
  boundedText(hardware.osBuild, "Qualification OS build");
  exactKeys(hardware.nativeResolution, ["width", "height"], "native resolution");
  positiveInteger(hardware.nativeResolution.width, "Native width");
  positiveInteger(hardware.nativeResolution.height, "Native height");
  if (hardware.nativeResolution.width !== 1440 || hardware.nativeResolution.height !== 2560) fail("Qualification native resolution must be exactly 1440x2560.");
  if (![100, 125, 150].includes(hardware.windowsScalePercent)) fail("Qualification Windows scale is unsupported.");
}

function validateInputLatency(input, run) {
  exactKeys(input, inputLatencyKeys, "input latency evidence");
  if (input.schemaVersion !== 2) fail("Input latency evidence schema is unsupported.");
  if (input.qualificationPid !== run.rootProcessId) fail("Input latency qualification PID differs from the qualified process.");
  validateClock(input.clock, "input latency clock");
  if (input.clock.frequencyHz !== run.clock.frequencyHz || input.clock.traceSessionId !== run.clock.traceSessionId) fail("Input latency trace clock differs from the qualified run trace clock.");
  if (!Array.isArray(input.samples) || input.samples.length < 200) fail("At least 200 actual correlated input samples are required.");
  if (input.correlatedSampleCount !== input.samples.length) fail("Input latency correlated sample count differs from its evidence.");
  const acknowledgements = [];
  let previousSequence = 0;
  let previousPointer = 0;
  let previousAcknowledged = 0;
  let previousPresent = 0;
  let previousVisualVersion = 0;
  const acknowledgementIds = new Set();
  for (const sample of input.samples) {
    exactKeys(sample, correlatedSampleKeys, "correlated input sample");
    positiveInteger(sample.sequenceId, "Input sequence ID");
    exactHash(sample.acknowledgementIdSha256, "Input acknowledgement SHA-256");
    positiveInteger(sample.pointerQpcTicks, "Pointer QPC timestamp");
    positiveInteger(sample.acknowledgedQpcTicks, "Acknowledgement QPC timestamp");
    positiveInteger(sample.presentQpcTicks, "Present QPC timestamp");
    positiveInteger(sample.visualStateVersion, "Visual state version");
    finiteNumber(sample.pointerToAcknowledgementMs, "Pointer-to-acknowledgement latency");
    finiteNumber(sample.visibleLatencyMs, "Visible latency");
    if (sample.pointerQpcTicks > sample.acknowledgedQpcTicks || sample.acknowledgedQpcTicks > sample.presentQpcTicks) fail("Correlated input QPC timestamps are not ordered.");
    if (sample.sequenceId <= previousSequence || sample.pointerQpcTicks <= previousPointer || sample.acknowledgedQpcTicks <= previousAcknowledged || sample.presentQpcTicks <= previousPresent || sample.visualStateVersion <= previousVisualVersion) fail("Correlated input evidence is duplicate, stale, or non-monotonic.");
    if (acknowledgementIds.has(sample.acknowledgementIdSha256)) fail("Correlated input acknowledgement SHA-256 is duplicated.");
    const pointerToAcknowledgementMs = rounded((sample.acknowledgedQpcTicks - sample.pointerQpcTicks) / input.clock.frequencyHz * 1_000);
    const visibleLatencyMs = rounded((sample.presentQpcTicks - sample.pointerQpcTicks) / input.clock.frequencyHz * 1_000);
    if (Math.abs(sample.pointerToAcknowledgementMs - pointerToAcknowledgementMs) > 0.000001) fail("Claimed pointer-to-acknowledgement latency differs from QPC evidence.");
    if (Math.abs(sample.visibleLatencyMs - visibleLatencyMs) > 0.000001) fail("Claimed visible latency differs from QPC evidence.");
    const pointerEventAtMs = qpcToMilliseconds(sample.pointerQpcTicks, input.clock.frequencyHz, "Pointer QPC timestamp");
    const presentedAtMs = qpcToMilliseconds(sample.presentQpcTicks, input.clock.frequencyHz, "Present QPC timestamp");
    const startedAtMs = qpcToMilliseconds(run.startedQpcTicks, run.clock.frequencyHz, "Run start QPC timestamp");
    const endedAtMs = qpcToMilliseconds(run.endedQpcTicks, run.clock.frequencyHz, "Run end QPC timestamp");
    if (pointerEventAtMs < startedAtMs || presentedAtMs > endedAtMs) fail("Correlated input sample lies outside the qualified run bounds.");
    acknowledgements.push({ acknowledgementId: sample.acknowledgementIdSha256, pointerEventAtMs, presentedAtMs });
    acknowledgementIds.add(sample.acknowledgementIdSha256);
    previousSequence = sample.sequenceId;
    previousPointer = sample.pointerQpcTicks;
    previousAcknowledged = sample.acknowledgedQpcTicks;
    previousPresent = sample.presentQpcTicks;
    previousVisualVersion = sample.visualStateVersion;
  }
  if (run.profile === "interaction") {
    const measurementStart = qpcToMilliseconds(run.measurementStartedQpcTicks, run.clock.frequencyHz, "Measurement start QPC timestamp");
    const measurementEnd = qpcToMilliseconds(run.endedQpcTicks, run.clock.frequencyHz, "Run end QPC timestamp");
    if (acknowledgements.length < 200
      || acknowledgements[0].pointerEventAtMs > measurementStart + 17_000
      || acknowledgements.at(-1).pointerEventAtMs < measurementEnd - 17_000
      || acknowledgements.some((entry, index) => index > 0 && entry.pointerEventAtMs - acknowledgements[index - 1].pointerEventAtMs > 45_000)) {
      fail("Interaction input evidence does not cover the full two-hour deterministic workload window.");
    }
  }
  return acknowledgements;
}

function isTransitionSample(atMs, transitions) {
  return transitions.some((transition) => atMs >= transition.startedAtMs && atMs <= transition.completedAtMs);
}
function isSteadyStateSample(atMs, transitions) {
  return transitions.every((transition) => atMs < transition.startedAtMs || atMs > transition.completedAtMs + thresholds.transitionExclusionMs);
}

export function assemblePerformanceReport(evidence) {
  const ambientRequired = evidence?.run?.profile === "theme-benchmark";
  const hasAmbientMeasurements = evidence.ambientMeasurements !== undefined;
  exactKeys(evidence, ambientRequired || hasAmbientMeasurements ? [...evidenceKeys, "ambientMeasurements"] : evidenceKeys, "evidence");
  if (evidence.schemaVersion !== "walltouch-performance-evidence-v1") fail("Performance evidence schema is unsupported.");
  validateHardware(evidence.qualificationHardware);
  validateBuildManifest(evidence.buildManifest);
  exactKeys(evidence.run, runKeys, "run evidence");
  const run = evidence.run;
  if (!profiles.has(run.profile)) fail("Run profile is invalid.");
  positiveInteger(run.rootProcessId, "Run root process ID");
  validateClock(run.clock, "run clock");
  positiveInteger(run.startedQpcTicks, "Run start QPC timestamp");
  positiveInteger(run.warmupCompletedQpcTicks, "Warmup completion QPC timestamp");
  positiveInteger(run.measurementStartedQpcTicks, "Measurement start QPC timestamp");
  positiveInteger(run.endedQpcTicks, "Run end QPC timestamp");
  if (run.startedQpcTicks > run.warmupCompletedQpcTicks || run.warmupCompletedQpcTicks > run.measurementStartedQpcTicks || run.measurementStartedQpcTicks >= run.endedQpcTicks) fail("Run QPC bounds are not ordered.");
  if (!Array.isArray(run.themeIds) || run.themeIds.length === 0 || run.themeIds.some((id) => !themeIds.has(id)) || new Set(run.themeIds).size !== run.themeIds.length) fail("Run theme IDs are invalid.");
  if (!["still", "ambient", "cinematic"].includes(run.motionLevel)) fail("Run motion level is invalid.");
  nonNegativeInteger(run.declaredThemeCacheBytes, "Declared theme cache bytes");

  if (!Array.isArray(evidence.stillBaselines) || evidence.stillBaselines.length !== run.themeIds.length) fail("Still baseline evidence must contain exactly one run for every theme.");
  const baselineIds = new Set();
  const stillBaselines = evidence.stillBaselines.map((baseline) => {
    exactKeys(baseline, ["themeId", "samples"], "still baseline evidence");
    if (!run.themeIds.includes(baseline.themeId) || baselineIds.has(baseline.themeId)) fail("Still baseline evidence has an unknown or duplicate theme.");
    baselineIds.add(baseline.themeId);
    const intervals = deriveIntervals(baseline.samples, run.rootProcessId, run.clock.frequencyHz, false, baseline.themeId);
    const audioCounts = new Set(intervals.map((interval) => interval.source.renderer.liveAudioNodeCount));
    if (audioCounts.size !== 1) fail("Still baseline evidence must prove a stable live audio node count.");
    const meanCpuPercent = rounded(average(intervals.map((interval) => interval.cpuPercent)) / evidence.qualificationHardware.logicalProcessorCount);
    const p95CpuPercent = rounded(percentile(intervals.map((interval) => interval.cpuPercent), 0.95) / evidence.qualificationHardware.logicalProcessorCount);
    if (meanCpuPercent < 0 || meanCpuPercent > 100 || p95CpuPercent < 0 || p95CpuPercent > 100) fail("Still baseline CPU percent is outside zero to 100.");
    return {
      themeId: baseline.themeId,
      meanCpuPercent,
      p95CpuPercent,
      workingSetBytes: Math.round(average(intervals.map((interval) => interval.source.workingSetBytes))),
      liveAudioNodeCount: intervals[0].source.renderer.liveAudioNodeCount
    };
  });

  const ambientIds = new Set();
  const ambientMeasurements = (evidence.ambientMeasurements ?? []).map((measurement) => {
    exactKeys(measurement, ["themeId", "samples"], "ambient measurement evidence");
    if (!run.themeIds.includes(measurement.themeId) || ambientIds.has(measurement.themeId)) fail("Ambient evidence has an unknown or duplicate theme.");
    ambientIds.add(measurement.themeId);
    const intervals = deriveIntervals(measurement.samples, run.rootProcessId, run.clock.frequencyHz, true);
    if (intervals.some((interval) => interval.themeId !== measurement.themeId)) fail("Ambient evidence sample theme differs from its measurement theme.");
    const audioCounts = new Set(intervals.map((interval) => interval.source.renderer.liveAudioNodeCount));
    if (audioCounts.size !== 1) fail("Ambient evidence must prove a stable live audio node count.");
    const meanCpuPercent = rounded(average(intervals.map((interval) => interval.cpuPercent)) / evidence.qualificationHardware.logicalProcessorCount);
    const p95CpuPercent = rounded(percentile(intervals.map((interval) => interval.cpuPercent), 0.95) / evidence.qualificationHardware.logicalProcessorCount);
    if (meanCpuPercent < 0 || meanCpuPercent > 100 || p95CpuPercent < 0 || p95CpuPercent > 100) fail("Ambient CPU percent is outside zero to 100.");
    return {
      themeId: measurement.themeId,
      meanCpuPercent,
      p95CpuPercent,
      workingSetBytes: Math.round(average(intervals.map((interval) => interval.source.workingSetBytes))),
      liveAudioNodeCount: intervals[0].source.renderer.liveAudioNodeCount
    };
  });
  if ((ambientRequired || hasAmbientMeasurements) && ambientMeasurements.length !== run.themeIds.length) fail("Ambient evidence must contain exactly one run for every theme.");

  const rawIntervals = deriveIntervals(evidence.processSamples, run.rootProcessId, run.clock.frequencyHz, true);
  const processSamples = rawIntervals.map((interval) => ({
    atMs: qpcToMilliseconds(interval.source.qpcTicks, run.clock.frequencyHz, "Process sample QPC timestamp"),
    themeId: interval.themeId,
    cpuPercent: rounded(interval.cpuPercent / evidence.qualificationHardware.logicalProcessorCount),
    workingSetBytes: interval.source.workingSetBytes,
    decodedThemeBytes: interval.source.renderer.decodedThemeBytes,
    liveAudioNodeCount: interval.source.renderer.liveAudioNodeCount,
    cacheBytes: interval.source.renderer.cacheBytes
  }));
  for (const [index, sample] of processSamples.entries()) {
    if (!run.themeIds.includes(sample.themeId)) fail(`Process sample ${index + 1} theme is outside the qualified run.`);
    if (sample.atMs < qpcToMilliseconds(run.startedQpcTicks, run.clock.frequencyHz, "Run start QPC timestamp") || sample.atMs > qpcToMilliseconds(run.endedQpcTicks, run.clock.frequencyHz, "Run end QPC timestamp")) fail(`Process sample ${index + 1} lies outside the qualified run bounds.`);
    if (sample.cpuPercent < 0 || sample.cpuPercent > 100) fail(`Process sample ${index + 1} CPU percent is outside zero to 100.`);
  }

  if (!Array.isArray(evidence.transitionIntervals)) fail("Transition interval evidence must be an array.");
  let previousTransitionEnd = 0;
  const transitionIntervals = evidence.transitionIntervals.map((transition) => {
    exactKeys(transition, ["startedQpcTicks", "completedQpcTicks", "fromThemeId", "toThemeId"], "transition interval evidence");
    positiveInteger(transition.startedQpcTicks, "Transition start QPC timestamp");
    positiveInteger(transition.completedQpcTicks, "Transition completion QPC timestamp");
    if (transition.startedQpcTicks > transition.completedQpcTicks || transition.startedQpcTicks < previousTransitionEnd) fail("Transition interval evidence is unordered or overlapping.");
    if (transition.startedQpcTicks < run.startedQpcTicks || transition.completedQpcTicks > run.endedQpcTicks) fail("Transition interval evidence lies outside the qualified run bounds.");
    if (!run.themeIds.includes(transition.fromThemeId) || !run.themeIds.includes(transition.toThemeId)) fail("Transition interval theme is outside the run.");
    previousTransitionEnd = transition.completedQpcTicks;
    return {
      startedAtMs: qpcToMilliseconds(transition.startedQpcTicks, run.clock.frequencyHz, "Transition start QPC timestamp"),
      completedAtMs: qpcToMilliseconds(transition.completedQpcTicks, run.clock.frequencyHz, "Transition completion QPC timestamp"),
      fromThemeId: transition.fromThemeId,
      toThemeId: transition.toThemeId
    };
  });

  exactKeys(evidence.safetyCounters, safetyCounterKeys, "safety counter evidence");
  for (const key of safetyCounterKeys) nonNegativeInteger(evidence.safetyCounters[key], `Safety counter ${key}`);
  const inputAcknowledgements = validateInputLatency(evidence.inputLatency, run);
  const baselineByTheme = new Map(stillBaselines.map((baseline) => [baseline.themeId, baseline]));
  const steady = processSamples.filter((sample) => isSteadyStateSample(sample.atMs, transitionIntervals));
  if (steady.length < 2) fail("Insufficient post-exclusion steady-state process evidence.");
  for (const themeId of run.themeIds) if (!steady.some((sample) => sample.themeId === themeId)) fail(`No steady CPU samples for ${themeId}.`);
  const cpuDeltas = steady.map((sample) => sample.cpuPercent - baselineByTheme.get(sample.themeId).meanCpuPercent);
  const p95Deltas = steady.map((sample) => sample.cpuPercent - baselineByTheme.get(sample.themeId).p95CpuPercent);
  const perThemeCpu = run.themeIds.map((themeId) => {
    const themeSamples = steady.filter((sample) => sample.themeId === themeId);
    const baseline = baselineByTheme.get(themeId);
    return {
      themeId,
      meanCpuDeltaPercentage: rounded(average(themeSamples.map((sample) => sample.cpuPercent - baseline.meanCpuPercent))),
      p95CpuDeltaPercentage: rounded(percentile(themeSamples.map((sample) => sample.cpuPercent - baseline.p95CpuPercent), 0.95))
    };
  });
  const latencies = inputAcknowledgements.map((entry) => entry.presentedAtMs - entry.pointerEventAtMs);
  const meanCpuDeltaPercentage = average(cpuDeltas);
  const p95CpuDeltaPercentage = percentile(p95Deltas, 0.95);
  const p95VisibleInputLatencyMs = percentile(latencies, 0.95);
  const p99VisibleInputLatencyMs = percentile(latencies, 0.99);
  const steadyStateWorkingSetDeltaBytes = Math.max(...steady.map((sample) => sample.workingSetBytes - baselineByTheme.get(sample.themeId).workingSetBytes));
  const slopes = { finalHourSlopeBytesPerHour: null, finalTwoHourSlopeBytesPerHour: null, final24HourSlopeBytesPerHour: null };
  const profileSlope = run.profile === "interaction" ? ["finalHourSlopeBytesPerHour", 3_600_000] : run.profile === "proof" || run.profile === "all-themes" ? ["finalTwoHourSlopeBytesPerHour", 7_200_000] : run.profile === "appliance" ? ["final24HourSlopeBytesPerHour", 86_400_000] : null;
  const endedAtMs = qpcToMilliseconds(run.endedQpcTicks, run.clock.frequencyHz, "Run end QPC timestamp");
  if (profileSlope) {
    const [key, span] = profileSlope;
    const windowStartAtMs = endedAtMs - span;
    const window = steady.filter((sample) => sample.atMs >= windowStartAtMs);
    if (window.length < 2 || window[0].atMs > latestPermittedSlopeSampleStart(windowStartAtMs, transitionIntervals)) fail(`Insufficient actual process evidence for ${key}.`);
    slopes[key] = slopePerHour(window);
  }
  const workingSetCeiling = run.profile === "appliance" ? thresholds.applianceWorkingSetDeltaBytes : thresholds.steadyStateWorkingSetDeltaBytes;
  const decodedThemeBytesPass = processSamples.every((sample) => sample.decodedThemeBytes <= (isTransitionSample(sample.atMs, transitionIntervals) ? thresholds.switchingDecodedThemeBytes : thresholds.activeDecodedThemeBytes));
  const liveAudioNodesPass = steady.every((sample) => sample.liveAudioNodeCount === baselineByTheme.get(sample.themeId).liveAudioNodeCount);
  const cacheBytesPass = processSamples.every((sample) => sample.cacheBytes <= run.declaredThemeCacheBytes + thresholds.cacheMetadataBytes);
  const thresholdVerdicts = {
    cpuMean: meanCpuDeltaPercentage <= thresholds.meanCpuDeltaPercentage && perThemeCpu.every((metric) => metric.meanCpuDeltaPercentage <= thresholds.meanCpuDeltaPercentage),
    cpuP95: p95CpuDeltaPercentage <= thresholds.p95CpuDeltaPercentage && perThemeCpu.every((metric) => metric.p95CpuDeltaPercentage <= thresholds.p95CpuDeltaPercentage),
    inputLatency: p95VisibleInputLatencyMs <= thresholds.p95VisibleInputLatencyMs && p99VisibleInputLatencyMs <= thresholds.p99VisibleInputLatencyMs,
    workingSet: steadyStateWorkingSetDeltaBytes <= workingSetCeiling,
    decodedThemeBytes: decodedThemeBytesPass,
    liveAudioNodes: liveAudioNodesPass,
    cacheBytes: cacheBytesPass,
    rendererCrashes: evidence.safetyCounters.rendererCrashes === 0,
    unhandledRejections: evidence.safetyCounters.unhandledRejections === 0,
    stuckPressedStates: evidence.safetyCounters.stuckPressedStates === 0,
    delayedAudioReplays: evidence.safetyCounters.delayedAudioReplays === 0,
    finalHourSlope: run.profile === "interaction" ? slopes.finalHourSlopeBytesPerHour <= thresholds.finalHourSlopeBytesPerHour : null,
    finalTwoHourSlope: run.profile === "proof" || run.profile === "all-themes" ? slopes.finalTwoHourSlopeBytesPerHour <= thresholds.finalTwoHourSlopeBytesPerHour : null,
    final24HourSlope: run.profile === "appliance" ? slopes.final24HourSlopeBytesPerHour <= thresholds.final24HourSlopeBytesPerHour : null
  };

  const report = {
    schemaVersion: "walltouch-performance-report-v1",
    qualificationHardware: {
      id: evidence.qualificationHardware.id,
      cpuModel: evidence.qualificationHardware.cpuModel,
      osBuild: evidence.qualificationHardware.osBuild,
      nativeResolution: { ...evidence.qualificationHardware.nativeResolution },
      windowsScalePercent: evidence.qualificationHardware.windowsScalePercent
    },
    build: {
      profile: "qualification",
      gitCommit: evidence.buildManifest.gitCommit,
      dirtyPatchHash: evidence.buildManifest.dirtyPatchHash,
      commonSourceInputHash: evidence.buildManifest.commonSourceInputHash,
      fullBuildInputHash: evidence.buildManifest.fullBuildInputHash,
      qualificationBinarySha256: evidence.buildManifest.bundleSha256
    },
    run: {
      profile: run.profile,
      startedAtMs: qpcToMilliseconds(run.startedQpcTicks, run.clock.frequencyHz, "Run start QPC timestamp"),
      warmupCompletedAtMs: qpcToMilliseconds(run.warmupCompletedQpcTicks, run.clock.frequencyHz, "Warmup completion QPC timestamp"),
      measurementStartedAtMs: qpcToMilliseconds(run.measurementStartedQpcTicks, run.clock.frequencyHz, "Measurement start QPC timestamp"),
      endedAtMs,
      themeIds: [...run.themeIds],
      motionLevel: run.motionLevel,
      declaredThemeCacheBytes: run.declaredThemeCacheBytes
    },
    stillBaselines,
    ...(ambientRequired || hasAmbientMeasurements ? { ambientMeasurements } : {}),
    transitionIntervals,
    processSamples,
    inputAcknowledgements,
    transitionPeaks: processSamples.filter((sample) => isTransitionSample(sample.atMs, transitionIntervals)).map((sample) => ({ atMs: sample.atMs, workingSetBytes: sample.workingSetBytes, decodedThemeBytes: sample.decodedThemeBytes })),
    safetyCounters: { ...evidence.safetyCounters },
    derived: {
      meanCpuDeltaPercentage,
      p95CpuDeltaPercentage,
      perThemeCpu,
      p95VisibleInputLatencyMs,
      p99VisibleInputLatencyMs,
      steadyStateWorkingSetDeltaBytes,
      steadyStateSampleAtMs: steady.map((sample) => sample.atMs),
      ...slopes,
      thresholdVerdicts
    }
  };

  const independent = validatePerformanceReport(report);
  const derivationMismatch = independent.violations.filter((message) => message.includes("does not match recomput"));
  if (derivationMismatch.length > 0 || independent.metrics === null) fail(`Assembled report failed independent derivation validation: ${independent.violations.join(" ")}`);
  return Object.freeze(report);
}
