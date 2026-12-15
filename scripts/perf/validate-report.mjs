import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { deriveFullBuildInputHash } from "../buildIdentity.mjs";

export const VALIDATOR_VERSION = "walltouch-performance-validator-v1";
export const thresholds = Object.freeze({
  meanCpuDeltaPercentage: 2, p95CpuDeltaPercentage: 5,
  p95VisibleInputLatencyMs: 33, p99VisibleInputLatencyMs: 50,
  steadyStateWorkingSetDeltaBytes: 25 * 1024 * 1024, applianceWorkingSetDeltaBytes: 40 * 1024 * 1024,
  activeDecodedThemeBytes: 64 * 1024 * 1024, switchingDecodedThemeBytes: 128 * 1024 * 1024,
  cacheMetadataBytes: 5 * 1024 * 1024, finalHourSlopeBytesPerHour: 2 * 1024 * 1024,
  finalTwoHourSlopeBytesPerHour: 2 * 1024 * 1024, final24HourSlopeBytesPerHour: 0.5 * 1024 * 1024,
  transitionExclusionMs: 30_000
});

const hash = /^[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;
const installedThemeIds = ["open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"];
const themeIds = new Set(installedThemeIds);
const profiles = new Set(["theme-benchmark", "interaction", "proof", "all-themes", "appliance"]);
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const isInteger = (value) => Number.isSafeInteger(value) && value >= 0;
const isFiniteNumber = (value) => typeof value === "number" && Number.isFinite(value);

function exactKeys(value, keys, label, errors) {
  if (!isObject(value)) { errors.push(`${label} must be an object.`); return false; }
  for (const key of Object.keys(value)) if (!keys.includes(key)) errors.push(`${label} has unknown field ${key}.`);
  for (const key of keys) if (!own(value, key)) errors.push(`${label} is missing ${key}.`);
  return keys.every((key) => own(value, key));
}

function percentile(values, fraction) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.ceil(sorted.length * fraction) - 1] ?? null;
}

function average(values) { return values.reduce((total, value) => total + value, 0) / values.length; }

function slopePerHour(samples) {
  if (samples.length < 2) return null;
  const meanX = average(samples.map((sample) => sample.atMs));
  const meanY = average(samples.map((sample) => sample.workingSetBytes));
  let covariance = 0; let variance = 0;
  for (const sample of samples) { covariance += (sample.atMs - meanX) * (sample.workingSetBytes - meanY); variance += (sample.atMs - meanX) ** 2; }
  return variance === 0 ? null : covariance / variance * 3_600_000;
}

function near(left, right) { return typeof left === "number" && Number.isFinite(left) && Math.abs(left - right) <= Math.max(0.0001, Math.abs(right) * 1e-9); }
function isTransitionSample(atMs, transitions) { return transitions.some((transition) => atMs >= transition.startedAtMs && atMs <= transition.completedAtMs); }
function isSteadyStateSample(atMs, transitions) { return transitions.every((transition) => atMs < transition.startedAtMs || atMs > transition.completedAtMs + thresholds.transitionExclusionMs); }

export function latestPermittedSlopeSampleStart(windowStartAtMs, transitions) {
  let permitted = windowStartAtMs + 1_100;
  for (const transition of transitions) {
    if (transition.startedAtMs <= windowStartAtMs + 1_100
      && transition.completedAtMs + thresholds.transitionExclusionMs >= windowStartAtMs) {
      permitted = Math.max(permitted, transition.completedAtMs + thresholds.transitionExclusionMs + 1_100);
    }
  }
  return permitted;
}

function shapeErrors(report) {
  const errors = [];
  const hasAmbientMeasurements = Object.hasOwn(report, "ambientMeasurements");
  const ambientRequired = report?.run?.profile === "theme-benchmark";
  if (!exactKeys(report, ambientRequired || hasAmbientMeasurements ? ["schemaVersion", "qualificationHardware", "build", "run", "stillBaselines", "ambientMeasurements", "transitionIntervals", "processSamples", "inputAcknowledgements", "transitionPeaks", "safetyCounters", "derived"] : ["schemaVersion", "qualificationHardware", "build", "run", "stillBaselines", "transitionIntervals", "processSamples", "inputAcknowledgements", "transitionPeaks", "safetyCounters", "derived"], "report", errors)) return errors;
  if (report.schemaVersion !== "walltouch-performance-report-v1") errors.push("report.schemaVersion is unsupported.");
  if (exactKeys(report.qualificationHardware, ["id", "cpuModel", "osBuild", "nativeResolution", "windowsScalePercent"], "qualificationHardware", errors)) {
    for (const key of ["id", "cpuModel", "osBuild"]) if (typeof report.qualificationHardware[key] !== "string" || report.qualificationHardware[key].length === 0 || report.qualificationHardware[key].length > 512) errors.push(`qualificationHardware.${key} is invalid.`);
    if (!exactKeys(report.qualificationHardware.nativeResolution, ["width", "height"], "nativeResolution", errors) || !Number.isInteger(report.qualificationHardware.nativeResolution.width) || report.qualificationHardware.nativeResolution.width <= 0 || !Number.isInteger(report.qualificationHardware.nativeResolution.height) || report.qualificationHardware.nativeResolution.height <= 0) errors.push("qualification hardware native resolution is invalid.");
    else if (report.qualificationHardware.nativeResolution.width !== 1440 || report.qualificationHardware.nativeResolution.height !== 2560) errors.push("qualification hardware native resolution must be exactly 1440x2560.");
    if (![100, 125, 150].includes(report.qualificationHardware.windowsScalePercent)) errors.push("qualification hardware scale is unsupported.");
  }
  if (exactKeys(report.build, ["profile", "gitCommit", "dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash", "qualificationBinarySha256"], "build", errors)) {
    if (report.build.profile !== "qualification") errors.push("build profile must be qualification.");
    if (!commit.test(report.build.gitCommit)) errors.push("build Git commit is invalid.");
    for (const key of ["dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash", "qualificationBinarySha256"]) if (!hash.test(report.build[key])) errors.push(`build.${key} is invalid.`);
    if (hash.test(report.build.commonSourceInputHash) && report.build.fullBuildInputHash !== deriveFullBuildInputHash(report.build.commonSourceInputHash, "qualification")) errors.push("build.fullBuildInputHash does not match the normative qualification derivation.");
  }
  if (exactKeys(report.run, ["profile", "startedAtMs", "warmupCompletedAtMs", "measurementStartedAtMs", "endedAtMs", "themeIds", "motionLevel", "declaredThemeCacheBytes"], "run", errors)) {
    if (!profiles.has(report.run.profile)) errors.push("run profile is invalid.");
    for (const key of ["startedAtMs", "warmupCompletedAtMs", "measurementStartedAtMs", "endedAtMs", "declaredThemeCacheBytes"]) if (!isInteger(report.run[key])) errors.push(`run.${key} is invalid.`);
    if (report.run.startedAtMs > report.run.warmupCompletedAtMs || report.run.warmupCompletedAtMs > report.run.measurementStartedAtMs || report.run.measurementStartedAtMs >= report.run.endedAtMs) errors.push("run bounds are not ordered.");
    const requiredDurationMs = { "theme-benchmark": 10 * 60 * 1_000, interaction: 2 * 60 * 60 * 1_000, proof: 4 * 60 * 60 * 1_000, "all-themes": 8 * 60 * 60 * 1_000, appliance: 72 * 60 * 60 * 1_000 }[report.run.profile];
    if (requiredDurationMs !== undefined && Math.abs((report.run.endedAtMs - report.run.measurementStartedAtMs) - requiredDurationMs) > 1_000) errors.push("run is outside the bounded profile duration.");
    if (!Array.isArray(report.run.themeIds) || report.run.themeIds.length === 0 || report.run.themeIds.some((id) => !themeIds.has(id)) || new Set(report.run.themeIds).size !== report.run.themeIds.length) errors.push("run theme IDs are invalid.");
    if (report.run.profile === "theme-benchmark" && report.run.themeIds?.length !== 1) errors.push("theme benchmark requires exactly one theme.");
    if (report.run.profile === "interaction" && JSON.stringify(report.run.themeIds) !== JSON.stringify(["open-house"])) errors.push("interaction profile requires only Gallery.");
    if (report.run.profile === "proof" && JSON.stringify(report.run.themeIds) !== JSON.stringify(["open-house", "colorful", "techno"])) errors.push("proof profile requires the exact proof-theme order.");
    if (["all-themes", "appliance"].includes(report.run.profile) && JSON.stringify(report.run.themeIds) !== JSON.stringify(installedThemeIds)) errors.push(`${report.run.profile} profile requires the exact installed theme order.`);
    if (!["still", "ambient", "cinematic"].includes(report.run.motionLevel)) errors.push("run motion level is invalid.");
  }
  for (const name of ["stillBaselines", "transitionIntervals", "processSamples", "inputAcknowledgements", "transitionPeaks"]) if (!Array.isArray(report[name])) errors.push(`${name} must be an array.`);
  if ((ambientRequired || hasAmbientMeasurements) && !Array.isArray(report.ambientMeasurements)) errors.push("ambientMeasurements must be an array.");
  const exactArrayRecords = [
    ["stillBaselines", ["themeId", "meanCpuPercent", "p95CpuPercent", "workingSetBytes", "liveAudioNodeCount"], "still baseline"],
    ...(ambientRequired || hasAmbientMeasurements ? [["ambientMeasurements", ["themeId", "meanCpuPercent", "p95CpuPercent", "workingSetBytes", "liveAudioNodeCount"], "ambient measurement"]] : []),
    ["transitionIntervals", ["startedAtMs", "completedAtMs", "fromThemeId", "toThemeId"], "transition interval"],
    ["processSamples", ["atMs", "themeId", "cpuPercent", "workingSetBytes", "decodedThemeBytes", "liveAudioNodeCount", "cacheBytes"], "process sample"],
    ["inputAcknowledgements", ["acknowledgementId", "pointerEventAtMs", "presentedAtMs"], "input acknowledgement"],
    ["transitionPeaks", ["atMs", "workingSetBytes", "decodedThemeBytes"], "transition peak"]
  ];
  for (const [name, keys, label] of exactArrayRecords) {
    if (!Array.isArray(report[name])) continue;
    for (const record of report[name]) exactKeys(record, keys, label, errors);
  }
  if (!exactKeys(report.safetyCounters, ["rendererCrashes", "unhandledRejections", "stuckPressedStates", "delayedAudioReplays"], "safetyCounters", errors)) return errors;
  for (const key of ["rendererCrashes", "unhandledRejections", "stuckPressedStates", "delayedAudioReplays"]) if (!isInteger(report.safetyCounters[key])) errors.push(`safetyCounters.${key} is invalid.`);
  const derivedKeys = ["meanCpuDeltaPercentage", "p95CpuDeltaPercentage", "perThemeCpu", "p95VisibleInputLatencyMs", "p99VisibleInputLatencyMs", "steadyStateWorkingSetDeltaBytes", "steadyStateSampleAtMs", "finalHourSlopeBytesPerHour", "finalTwoHourSlopeBytesPerHour", "final24HourSlopeBytesPerHour", "thresholdVerdicts"];
  if (exactKeys(report.derived, derivedKeys, "derived metrics", errors)) {
    if (!Array.isArray(report.derived.perThemeCpu)) errors.push("derived.perThemeCpu must be an array.");
    else for (const metric of report.derived.perThemeCpu) {
      if (exactKeys(metric, ["themeId", "meanCpuDeltaPercentage", "p95CpuDeltaPercentage"], "per-theme CPU metric", errors)) {
        if (!themeIds.has(metric.themeId) || !isFiniteNumber(metric.meanCpuDeltaPercentage) || !isFiniteNumber(metric.p95CpuDeltaPercentage)) errors.push("per-theme CPU metric is invalid.");
      }
    }
    exactKeys(report.derived.thresholdVerdicts, ["cpuMean", "cpuP95", "inputLatency", "workingSet", "decodedThemeBytes", "liveAudioNodes", "cacheBytes", "rendererCrashes", "unhandledRejections", "stuckPressedStates", "delayedAudioReplays", "finalHourSlope", "finalTwoHourSlope", "final24HourSlope"], "threshold verdict", errors);
  }
  return errors;
}

function compute(report, violations) {
  const baselines = new Map();
  for (const baseline of report.stillBaselines) {
    if (!isObject(baseline) || !themeIds.has(baseline.themeId) || !isFiniteNumber(baseline.meanCpuPercent) || !isFiniteNumber(baseline.p95CpuPercent) || !isInteger(baseline.workingSetBytes) || !isInteger(baseline.liveAudioNodeCount)) { violations.push("still baseline is malformed."); continue; }
    if (baselines.has(baseline.themeId)) violations.push(`duplicate still baseline for ${baseline.themeId}.`); else baselines.set(baseline.themeId, baseline);
  }
  for (const themeId of report.run.themeIds) if (!baselines.has(themeId)) violations.push(`missing still baseline for ${themeId}.`);
  if (report.run.profile === "theme-benchmark" || Object.hasOwn(report, "ambientMeasurements")) {
    const ambientMeasurements = new Map();
    for (const measurement of report.ambientMeasurements) {
      if (!isObject(measurement) || !themeIds.has(measurement.themeId) || !isFiniteNumber(measurement.meanCpuPercent) || !isFiniteNumber(measurement.p95CpuPercent) || !isInteger(measurement.workingSetBytes) || !isInteger(measurement.liveAudioNodeCount)) { violations.push("ambient measurement is malformed."); continue; }
      if (ambientMeasurements.has(measurement.themeId)) violations.push(`duplicate ambient measurement for ${measurement.themeId}.`); else ambientMeasurements.set(measurement.themeId, measurement);
    }
    for (const themeId of report.run.themeIds) if (!ambientMeasurements.has(themeId)) violations.push(`missing ambient measurement for ${themeId}.`);
  }
  const transitions = [];
  let previousTransitionEnd = -1;
  for (const transition of report.transitionIntervals) {
    if (!isObject(transition) || !isInteger(transition.startedAtMs) || !isInteger(transition.completedAtMs) || transition.completedAtMs < transition.startedAtMs || !themeIds.has(transition.fromThemeId) || !themeIds.has(transition.toThemeId)) { violations.push("transition interval is malformed."); continue; }
    if (transition.startedAtMs < previousTransitionEnd) violations.push("transition intervals overlap or regress.");
    previousTransitionEnd = transition.completedAtMs; transitions.push(transition);
  }
  const samples = [];
  let previousAtMs = -1;
  for (const sample of report.processSamples) {
    if (!isObject(sample) || !isInteger(sample.atMs) || !themeIds.has(sample.themeId) || !isFiniteNumber(sample.cpuPercent) || sample.cpuPercent < 0 || sample.cpuPercent > 100 || !isInteger(sample.workingSetBytes) || !isInteger(sample.decodedThemeBytes) || !isInteger(sample.liveAudioNodeCount) || !isInteger(sample.cacheBytes)) { violations.push("process sample is malformed."); continue; }
    if (sample.atMs <= previousAtMs) violations.push("process sample timestamps must be strictly increasing.");
    if (previousAtMs >= 0 && (sample.atMs - previousAtMs < 900 || sample.atMs - previousAtMs > 1_100)) violations.push("process samples must remain within the bounded one-second cadence.");
    if (sample.atMs < report.run.startedAtMs || sample.atMs > report.run.endedAtMs) violations.push("process sample lies outside run bounds.");
    if (!baselines.has(sample.themeId)) violations.push(`process sample lacks a baseline for ${sample.themeId}.`);
    previousAtMs = sample.atMs; samples.push(sample);
  }
  if (samples.length > 0 && (samples[0].atMs - report.run.measurementStartedAtMs < 900
    || samples[0].atMs - report.run.measurementStartedAtMs > 1_100
    || Math.abs(samples.at(-1).atMs - report.run.endedAtMs) > 1_000)) {
    violations.push("process samples do not cover the complete post-warmup interval.");
  }
  const steady = samples.filter((sample) => isSteadyStateSample(sample.atMs, transitions));
  if (steady.length < 2) violations.push("insufficient post-exclusion steady-state samples.");
  for (const themeId of report.run.themeIds) if (!steady.some((sample) => sample.themeId === themeId)) violations.push(`no steady CPU samples for ${themeId}.`);
  const rotating = ["proof", "all-themes", "appliance"].includes(report.run.profile);
  if (!rotating && transitions.length !== 0) violations.push(`${report.run.profile} profile must not contain theme transitions.`);
  if (rotating) {
    const dwellMs = 20 * 60 * 1_000;
    const expectedTransitionCount = Math.round((report.run.endedAtMs - report.run.measurementStartedAtMs) / dwellMs) - 1;
    if (transitions.length !== expectedTransitionCount) violations.push(`theme rotation requires exactly ${expectedTransitionCount} transitions.`);
    for (let index = 0; index < Math.min(transitions.length, expectedTransitionCount); index += 1) {
      const transition = transitions[index];
      const expectedStart = report.run.measurementStartedAtMs + (index + 1) * dwellMs;
      const expectedFrom = report.run.themeIds[index % report.run.themeIds.length];
      const expectedTo = report.run.themeIds[(index + 1) % report.run.themeIds.length];
      if (Math.abs(transition.startedAtMs - expectedStart) > 1_100 || transition.fromThemeId !== expectedFrom || transition.toThemeId !== expectedTo || transition.completedAtMs - transition.startedAtMs > 30_000) violations.push(`theme rotation transition ${index + 1} differs from the 20-minute schedule.`);
    }
    for (const sample of steady) {
      const segment = Math.min(Math.floor((sample.atMs - report.run.measurementStartedAtMs) / dwellMs), expectedTransitionCount);
      const expectedTheme = report.run.themeIds[Math.max(0, segment) % report.run.themeIds.length];
      if (sample.themeId !== expectedTheme) violations.push(`steady sample theme ${sample.themeId} differs from the declared rotation schedule.`);
    }
  }
  return { baselines, transitions, samples, steady };
}

function compareDerived(report, metrics, violations) {
  const derived = report.derived;
  if (!isObject(derived)) return;
  for (const [key, value] of Object.entries(metrics)) if (!["thresholdVerdicts", "steadyStateSampleAtMs", "perThemeCpu"].includes(key) && !near(derived[key], value) && !(value === null && derived[key] === null)) violations.push(`derived.${key} does not match recomputed value.`);
  if (!Array.isArray(derived.perThemeCpu)
    || derived.perThemeCpu.length !== metrics.perThemeCpu.length
    || derived.perThemeCpu.some((metric, index) => metric.themeId !== metrics.perThemeCpu[index].themeId
      || !near(metric.meanCpuDeltaPercentage, metrics.perThemeCpu[index].meanCpuDeltaPercentage)
      || !near(metric.p95CpuDeltaPercentage, metrics.perThemeCpu[index].p95CpuDeltaPercentage))) {
    violations.push("derived.perThemeCpu does not match recomputed per-theme CPU values.");
  }
  if (!Array.isArray(derived.steadyStateSampleAtMs)) violations.push("derived.steadyStateSampleAtMs is missing.");
  else {
    const expected = metrics.steadyStateSampleAtMs;
    if (derived.steadyStateSampleAtMs.length !== expected.length || derived.steadyStateSampleAtMs.some((atMs, index) => atMs !== expected[index])) {
      violations.push("derived steady-state sample set contains an exclusion-window sample or differs from source evidence.");
      violations.push("derived.meanCpuDeltaPercentage does not match recomputed value because its source sample set is invalid.");
    }
  }
  if (!isObject(derived.thresholdVerdicts)) violations.push("derived threshold verdicts are missing.");
  else for (const [key, value] of Object.entries(metrics.thresholdVerdicts)) if (derived.thresholdVerdicts[key] !== value) violations.push(`derived threshold verdict ${key} does not match recomputation.`);
}

export function validatePerformanceReport(report) {
  const violations = shapeErrors(report);
  if (violations.length > 0) return { valid: false, violations, metrics: null, validatorVersion: VALIDATOR_VERSION };
  const { baselines, transitions, samples, steady } = compute(report, violations);
  const steadyWithBaselines = steady.filter((sample) => baselines.has(sample.themeId));
  if (steadyWithBaselines.length === 0) violations.push("no steady process samples have a matching still baseline.");
  const cpuDeltas = steadyWithBaselines.map((sample) => sample.cpuPercent - baselines.get(sample.themeId).meanCpuPercent);
  const p95Deltas = steadyWithBaselines.map((sample) => sample.cpuPercent - baselines.get(sample.themeId).p95CpuPercent);
  const perThemeCpu = report.run.themeIds.map((themeId) => {
    const themeSamples = steadyWithBaselines.filter((sample) => sample.themeId === themeId);
    const baseline = baselines.get(themeId);
    return {
      themeId,
      meanCpuDeltaPercentage: themeSamples.length === 0 || !baseline ? null : average(themeSamples.map((sample) => sample.cpuPercent - baseline.meanCpuPercent)),
      p95CpuDeltaPercentage: themeSamples.length === 0 || !baseline ? null : percentile(themeSamples.map((sample) => sample.cpuPercent - baseline.p95CpuPercent), 0.95)
    };
  });
  const latencies = report.inputAcknowledgements.map((entry) => entry.presentedAtMs - entry.pointerEventAtMs);
  const acknowledgementIds = new Set();
  for (const entry of report.inputAcknowledgements) {
    if (!isObject(entry) || typeof entry.acknowledgementId !== "string" || !isInteger(entry.pointerEventAtMs) || !isInteger(entry.presentedAtMs) || entry.presentedAtMs < entry.pointerEventAtMs) violations.push("input acknowledgement is malformed.");
    else if (acknowledgementIds.has(entry.acknowledgementId)) violations.push("duplicate input acknowledgement ID."); else acknowledgementIds.add(entry.acknowledgementId);
  }
  if (report.run.profile === "theme-benchmark" && report.inputAcknowledgements.length < 200) {
    violations.push("theme benchmark requires at least 200 correlated input samples.");
  }
  if (report.run.profile === "interaction") {
    const acknowledgements = report.inputAcknowledgements;
    if (acknowledgements.length < 200
      || acknowledgements[0]?.pointerEventAtMs > report.run.measurementStartedAtMs + 17_000
      || acknowledgements.at(-1)?.pointerEventAtMs < report.run.endedAtMs - 17_000
      || acknowledgements.some((entry, index) => index > 0 && entry.pointerEventAtMs - acknowledgements[index - 1].pointerEventAtMs > 45_000)) {
      violations.push("interaction input evidence does not cover the full deterministic two-hour window.");
    }
  }
  const meanCpuDeltaPercentage = cpuDeltas.length === 0 ? null : average(cpuDeltas);
  const p95CpuDeltaPercentage = p95Deltas.length === 0 ? null : percentile(p95Deltas, 0.95);
  const p95VisibleInputLatencyMs = latencies.length === 0 ? 0 : percentile(latencies, 0.95);
  const p99VisibleInputLatencyMs = latencies.length === 0 ? 0 : percentile(latencies, 0.99);
  const steadyStateWorkingSetDeltaBytes = steadyWithBaselines.length === 0 ? null : Math.max(...steadyWithBaselines.map((sample) => sample.workingSetBytes - baselines.get(sample.themeId).workingSetBytes));
  const profileSlope = report.run.profile === "interaction" ? ["finalHourSlopeBytesPerHour", 3_600_000, thresholds.finalHourSlopeBytesPerHour] : report.run.profile === "proof" || report.run.profile === "all-themes" ? ["finalTwoHourSlopeBytesPerHour", 7_200_000, thresholds.finalTwoHourSlopeBytesPerHour] : report.run.profile === "appliance" ? ["final24HourSlopeBytesPerHour", 86_400_000, thresholds.final24HourSlopeBytesPerHour] : null;
  const slopes = { finalHourSlopeBytesPerHour: null, finalTwoHourSlopeBytesPerHour: null, final24HourSlopeBytesPerHour: null };
  if (profileSlope) {
    const [key, span, ceiling] = profileSlope;
    const windowStartAtMs = report.run.endedAtMs - span;
    const window = steady.filter((sample) => sample.atMs >= windowStartAtMs);
    if (window.length < 2 || window[0].atMs > latestPermittedSlopeSampleStart(windowStartAtMs, transitions)) violations.push(`insufficient post-exclusion samples for ${key}.`);
    else slopes[key] = slopePerHour(window);
    if (slopes[key] !== null && slopes[key] > ceiling) violations.push(`${key} exceeds its profile threshold.`);
  }
  const workingSetCeiling = report.run.profile === "appliance" ? thresholds.applianceWorkingSetDeltaBytes : thresholds.steadyStateWorkingSetDeltaBytes;
  const cpuMeanPass = isFiniteNumber(meanCpuDeltaPercentage) && meanCpuDeltaPercentage <= thresholds.meanCpuDeltaPercentage && perThemeCpu.every((metric) => isFiniteNumber(metric.meanCpuDeltaPercentage) && metric.meanCpuDeltaPercentage <= thresholds.meanCpuDeltaPercentage);
  const cpuP95Pass = isFiniteNumber(p95CpuDeltaPercentage) && p95CpuDeltaPercentage <= thresholds.p95CpuDeltaPercentage && perThemeCpu.every((metric) => isFiniteNumber(metric.p95CpuDeltaPercentage) && metric.p95CpuDeltaPercentage <= thresholds.p95CpuDeltaPercentage);
  for (const metric of perThemeCpu) {
    if (!isFiniteNumber(metric.meanCpuDeltaPercentage) || metric.meanCpuDeltaPercentage > thresholds.meanCpuDeltaPercentage) violations.push(`${metric.themeId} CPU mean delta is unavailable or exceeds threshold.`);
    if (!isFiniteNumber(metric.p95CpuDeltaPercentage) || metric.p95CpuDeltaPercentage > thresholds.p95CpuDeltaPercentage) violations.push(`${metric.themeId} CPU p95 delta is unavailable or exceeds threshold.`);
  }
  if (!cpuMeanPass) violations.push("CPU mean delta is unavailable or exceeds threshold.");
  if (!cpuP95Pass) violations.push("CPU p95 delta is unavailable or exceeds threshold.");
  if (p95VisibleInputLatencyMs > thresholds.p95VisibleInputLatencyMs) violations.push("p95 visible input latency exceeds 33 ms.");
  if (p99VisibleInputLatencyMs > thresholds.p99VisibleInputLatencyMs) violations.push("p99 visible input latency exceeds 50 ms.");
  if (steadyStateWorkingSetDeltaBytes === null || steadyStateWorkingSetDeltaBytes > workingSetCeiling) violations.push("steady-state working set exceeds threshold.");
  for (const sample of samples) {
    if (sample.decodedThemeBytes > (isTransitionSample(sample.atMs, transitions) ? thresholds.switchingDecodedThemeBytes : thresholds.activeDecodedThemeBytes)) violations.push("decoded theme bytes exceed active or switching cap.");
    if (sample.cacheBytes > report.run.declaredThemeCacheBytes + thresholds.cacheMetadataBytes) violations.push("theme cache bytes exceed declared manifest plus metadata cap.");
    if (isSteadyStateSample(sample.atMs, transitions) && baselines.has(sample.themeId) && sample.liveAudioNodeCount !== baselines.get(sample.themeId).liveAudioNodeCount) violations.push("live audio node count does not return to baseline.");
  }
  for (const peak of report.transitionPeaks) if (!isObject(peak) || !isInteger(peak.atMs) || !isInteger(peak.workingSetBytes) || !isInteger(peak.decodedThemeBytes) || peak.decodedThemeBytes > thresholds.switchingDecodedThemeBytes) violations.push("transition peak exceeds cap or is malformed.");
  for (const [key, label] of [["rendererCrashes", "renderer crashes"], ["unhandledRejections", "unhandled rejections"], ["stuckPressedStates", "stuck pressed states"], ["delayedAudioReplays", "delayed audio replays"]]) if (report.safetyCounters[key] !== 0) violations.push(`${label} must be zero.`);
  const thresholdVerdicts = {
    cpuMean: cpuMeanPass,
    cpuP95: cpuP95Pass,
    inputLatency: p95VisibleInputLatencyMs <= thresholds.p95VisibleInputLatencyMs && p99VisibleInputLatencyMs <= thresholds.p99VisibleInputLatencyMs,
    workingSet: steadyStateWorkingSetDeltaBytes !== null && steadyStateWorkingSetDeltaBytes <= workingSetCeiling,
    decodedThemeBytes: !violations.some((message) => message.includes("decoded theme bytes")),
    liveAudioNodes: !violations.some((message) => message.includes("live audio node")),
    cacheBytes: !violations.some((message) => message.includes("theme cache")),
    rendererCrashes: report.safetyCounters.rendererCrashes === 0,
    unhandledRejections: report.safetyCounters.unhandledRejections === 0,
    stuckPressedStates: report.safetyCounters.stuckPressedStates === 0,
    delayedAudioReplays: report.safetyCounters.delayedAudioReplays === 0,
    finalHourSlope: report.run.profile === "interaction" ? slopes.finalHourSlopeBytesPerHour !== null && slopes.finalHourSlopeBytesPerHour <= thresholds.finalHourSlopeBytesPerHour : null,
    finalTwoHourSlope: report.run.profile === "proof" || report.run.profile === "all-themes" ? slopes.finalTwoHourSlopeBytesPerHour !== null && slopes.finalTwoHourSlopeBytesPerHour <= thresholds.finalTwoHourSlopeBytesPerHour : null,
    final24HourSlope: report.run.profile === "appliance" ? slopes.final24HourSlopeBytesPerHour !== null && slopes.final24HourSlopeBytesPerHour <= thresholds.final24HourSlopeBytesPerHour : null
  };
  const metrics = { meanCpuDeltaPercentage, p95CpuDeltaPercentage, perThemeCpu, p95VisibleInputLatencyMs, p99VisibleInputLatencyMs, steadyStateWorkingSetDeltaBytes, steadyStateSampleAtMs: steady.map((sample) => sample.atMs), ...slopes, thresholdVerdicts };
  compareDerived(report, metrics, violations);
  return { valid: violations.length === 0, violations, metrics, validatorVersion: VALIDATOR_VERSION };
}

export async function validateReportFile(path) {
  const source = await readFile(resolve(path), "utf8");
  return validatePerformanceReport(JSON.parse(source));
}

async function main(argv) {
  if (argv.length !== 2 || argv[0] !== "--input") throw new Error("Usage: node scripts/perf/validate-report.mjs --input <report.json>");
  const result = await validateReportFile(argv[1]);
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (!result.valid) process.exitCode = 1;
}

if (import.meta.url === new URL(process.argv[1], "file:").href) main(process.argv.slice(2)).catch((error) => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
