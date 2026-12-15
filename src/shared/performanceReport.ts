import { z } from "zod";
import { visualThemeIdSchema, visualThemeIds } from "./themeContracts";

const hashSchema = z.string().regex(/^[a-f0-9]{64}$/);
const gitCommitSchema = z.string().regex(/^[a-f0-9]{40}$/);
const timestampSchema = z.number().int().nonnegative();
const bytesSchema = z.number().int().nonnegative();
const finiteSchema = z.number().finite();
const boundedText = z.string().min(1).max(512);

export const performanceReportProfiles = ["theme-benchmark", "interaction", "proof", "all-themes", "appliance"] as const;
export const performanceReportProfileSchema = z.enum(performanceReportProfiles);
export type PerformanceReportProfile = z.infer<typeof performanceReportProfileSchema>;

export const performanceThresholds = Object.freeze({
  meanCpuDeltaPercentage: 2,
  p95CpuDeltaPercentage: 5,
  p95VisibleInputLatencyMs: 33,
  p99VisibleInputLatencyMs: 50,
  steadyStateWorkingSetDeltaBytes: 25 * 1024 * 1024,
  applianceWorkingSetDeltaBytes: 40 * 1024 * 1024,
  activeDecodedThemeBytes: 64 * 1024 * 1024,
  switchingDecodedThemeBytes: 128 * 1024 * 1024,
  cacheMetadataBytes: 5 * 1024 * 1024,
  finalHourSlopeBytesPerHour: 2 * 1024 * 1024,
  finalTwoHourSlopeBytesPerHour: 2 * 1024 * 1024,
  final24HourSlopeBytesPerHour: 0.5 * 1024 * 1024,
  transitionExclusionMs: 30_000
});

const qualificationHardwareSchema = z.strictObject({
  id: boundedText,
  cpuModel: boundedText,
  osBuild: boundedText,
  nativeResolution: z.strictObject({ width: z.literal(1440), height: z.literal(2560) }),
  windowsScalePercent: z.union([z.literal(100), z.literal(125), z.literal(150)])
});

const buildIdentitySchema = z.strictObject({
  profile: z.literal("qualification"),
  gitCommit: gitCommitSchema,
  dirtyPatchHash: hashSchema,
  commonSourceInputHash: hashSchema,
  fullBuildInputHash: hashSchema,
  qualificationBinarySha256: hashSchema
});

const runSchema = z.strictObject({
  profile: performanceReportProfileSchema,
  startedAtMs: timestampSchema,
  warmupCompletedAtMs: timestampSchema,
  measurementStartedAtMs: timestampSchema,
  endedAtMs: timestampSchema,
  themeIds: z.array(visualThemeIdSchema).min(1).max(visualThemeIds.length),
  motionLevel: z.enum(["still", "ambient", "cinematic"]),
  declaredThemeCacheBytes: bytesSchema
}).superRefine((run, context) => {
  if (run.startedAtMs > run.warmupCompletedAtMs || run.warmupCompletedAtMs > run.measurementStartedAtMs || run.measurementStartedAtMs >= run.endedAtMs) context.addIssue({ code: "custom", message: "Run bounds must be ordered." });
  const requiredDurationMs: Readonly<Record<PerformanceReportProfile, number>> = {
    "theme-benchmark": 10 * 60 * 1_000,
    interaction: 2 * 60 * 60 * 1_000,
    proof: 4 * 60 * 60 * 1_000,
    "all-themes": 8 * 60 * 60 * 1_000,
    appliance: 72 * 60 * 60 * 1_000
  };
  if (Math.abs((run.endedAtMs - run.measurementStartedAtMs) - requiredDurationMs[run.profile]) > 1_000) {
    context.addIssue({ code: "custom", message: "Measured post-baseline duration is outside the bounded profile duration." });
  }
  if (new Set(run.themeIds).size !== run.themeIds.length) context.addIssue({ code: "custom", message: "Run theme IDs must be unique." });
  if (run.profile === "theme-benchmark" && run.themeIds.length !== 1) context.addIssue({ code: "custom", message: "A theme benchmark requires exactly one theme." });
  const installed = visualThemeIds;
  if (run.profile === "interaction" && JSON.stringify(run.themeIds) !== JSON.stringify(["open-house"])) context.addIssue({ code: "custom", message: "The interaction profile requires only Gallery." });
  if (run.profile === "proof" && JSON.stringify(run.themeIds) !== JSON.stringify(["open-house", "colorful", "techno"])) context.addIssue({ code: "custom", message: "The proof profile requires the exact proof-theme order." });
  if ((run.profile === "all-themes" || run.profile === "appliance") && JSON.stringify(run.themeIds) !== JSON.stringify(installed)) context.addIssue({ code: "custom", message: `${run.profile} requires the exact installed theme order.` });
});

const baselineSchema = z.strictObject({
  themeId: visualThemeIdSchema,
  meanCpuPercent: finiteSchema.min(0).max(100),
  p95CpuPercent: finiteSchema.min(0).max(100),
  workingSetBytes: bytesSchema,
  liveAudioNodeCount: z.number().int().nonnegative()
});

const transitionIntervalSchema = z.strictObject({
  startedAtMs: timestampSchema,
  completedAtMs: timestampSchema,
  fromThemeId: visualThemeIdSchema,
  toThemeId: visualThemeIdSchema
}).refine((interval) => interval.startedAtMs <= interval.completedAtMs, "Transition interval must be ordered.");

const processSampleSchema = z.strictObject({
  atMs: timestampSchema,
  themeId: visualThemeIdSchema,
  cpuPercent: finiteSchema.min(0).max(100),
  workingSetBytes: bytesSchema,
  decodedThemeBytes: bytesSchema,
  liveAudioNodeCount: z.number().int().nonnegative(),
  cacheBytes: bytesSchema
});

const inputAcknowledgementSchema = z.strictObject({
  acknowledgementId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,127}$/),
  pointerEventAtMs: timestampSchema,
  presentedAtMs: timestampSchema
}).refine((sample) => sample.presentedAtMs >= sample.pointerEventAtMs, "Presentation must not precede its pointer event.");

const transitionPeakSchema = z.strictObject({ atMs: timestampSchema, workingSetBytes: bytesSchema, decodedThemeBytes: bytesSchema });
const safetyCountersSchema = z.strictObject({ rendererCrashes: z.number().int().nonnegative(), unhandledRejections: z.number().int().nonnegative(), stuckPressedStates: z.number().int().nonnegative(), delayedAudioReplays: z.number().int().nonnegative() });
const nullableBoolean = z.boolean().nullable();
const thresholdVerdictsSchema = z.strictObject({
  cpuMean: z.boolean(), cpuP95: z.boolean(), inputLatency: z.boolean(), workingSet: z.boolean(), decodedThemeBytes: z.boolean(),
  liveAudioNodes: z.boolean(), cacheBytes: z.boolean(), rendererCrashes: z.boolean(), unhandledRejections: z.boolean(),
  stuckPressedStates: z.boolean(), delayedAudioReplays: z.boolean(), finalHourSlope: nullableBoolean,
  finalTwoHourSlope: nullableBoolean, final24HourSlope: nullableBoolean
});
const derivedSchema = z.strictObject({
  meanCpuDeltaPercentage: finiteSchema, p95CpuDeltaPercentage: finiteSchema,
  perThemeCpu: z.array(z.strictObject({ themeId: visualThemeIdSchema, meanCpuDeltaPercentage: finiteSchema, p95CpuDeltaPercentage: finiteSchema })).min(1).max(visualThemeIds.length),
  p95VisibleInputLatencyMs: finiteSchema.nonnegative(),
  p99VisibleInputLatencyMs: finiteSchema.nonnegative(), steadyStateWorkingSetDeltaBytes: finiteSchema,
  steadyStateSampleAtMs: z.array(timestampSchema).min(1).max(300_000),
  finalHourSlopeBytesPerHour: finiteSchema.nullable(), finalTwoHourSlopeBytesPerHour: finiteSchema.nullable(),
  final24HourSlopeBytesPerHour: finiteSchema.nullable(), thresholdVerdicts: thresholdVerdictsSchema
});

export const performanceReportSchema = z.strictObject({
  schemaVersion: z.literal("walltouch-performance-report-v1"), qualificationHardware: qualificationHardwareSchema,
  build: buildIdentitySchema, run: runSchema, stillBaselines: z.array(baselineSchema).min(1).max(visualThemeIds.length),
  transitionIntervals: z.array(transitionIntervalSchema).max(10_000), processSamples: z.array(processSampleSchema).min(1).max(300_000),
  inputAcknowledgements: z.array(inputAcknowledgementSchema).max(100_000), transitionPeaks: z.array(transitionPeakSchema).max(100_000),
  safetyCounters: safetyCountersSchema, derived: derivedSchema
}).superRefine((report, context) => {
  const baselineIds = new Set(report.stillBaselines.map((baseline) => baseline.themeId));
  if (baselineIds.size !== report.stillBaselines.length) context.addIssue({ code: "custom", message: "Still baselines must be unique by theme." });
  for (const themeId of report.run.themeIds) if (!baselineIds.has(themeId)) context.addIssue({ code: "custom", message: `Missing still baseline for ${themeId}.` });
  for (const sample of report.processSamples) {
    if (sample.atMs < report.run.startedAtMs || sample.atMs > report.run.endedAtMs) context.addIssue({ code: "custom", message: "Process sample lies outside run bounds." });
    if (!baselineIds.has(sample.themeId)) context.addIssue({ code: "custom", message: `Process sample has no baseline for ${sample.themeId}.` });
  }
  for (const acknowledgement of report.inputAcknowledgements) if (acknowledgement.pointerEventAtMs < report.run.startedAtMs || acknowledgement.presentedAtMs > report.run.endedAtMs) context.addIssue({ code: "custom", message: "Input acknowledgement lies outside run bounds." });
  if (report.run.profile === "theme-benchmark" && report.inputAcknowledgements.length < 200) context.addIssue({ code: "custom", message: "A theme benchmark requires at least 200 correlated input acknowledgements." });
  if (report.run.profile === "interaction") {
    const acknowledgements = report.inputAcknowledgements;
    if (acknowledgements.length < 200
      || acknowledgements[0]!.pointerEventAtMs > report.run.measurementStartedAtMs + 17_000
      || acknowledgements.at(-1)!.pointerEventAtMs < report.run.endedAtMs - 17_000
      || acknowledgements.some((entry, index) => index > 0 && entry.pointerEventAtMs - acknowledgements[index - 1]!.pointerEventAtMs > 45_000)) {
      context.addIssue({ code: "custom", message: "Interaction input acknowledgements must cover the full deterministic two-hour window." });
    }
  }
  const requiredSlope: Readonly<Record<PerformanceReportProfile, "finalHourSlopeBytesPerHour" | "finalTwoHourSlopeBytesPerHour" | "final24HourSlopeBytesPerHour" | null>> = { "theme-benchmark": null, interaction: "finalHourSlopeBytesPerHour", proof: "finalTwoHourSlopeBytesPerHour", "all-themes": "finalTwoHourSlopeBytesPerHour", appliance: "final24HourSlopeBytesPerHour" };
  const required = requiredSlope[report.run.profile];
  for (const key of ["finalHourSlopeBytesPerHour", "finalTwoHourSlopeBytesPerHour", "final24HourSlopeBytesPerHour"] as const) {
    const verdictKey = key === "finalHourSlopeBytesPerHour" ? "finalHourSlope" : key === "finalTwoHourSlopeBytesPerHour" ? "finalTwoHourSlope" : "final24HourSlope";
    const applicable = key === required;
    if ((applicable && report.derived[key] === null) || (!applicable && report.derived[key] !== null) || (applicable && report.derived.thresholdVerdicts[verdictKey] === null) || (!applicable && report.derived.thresholdVerdicts[verdictKey] !== null)) context.addIssue({ code: "custom", message: `${key} does not match profile applicability.` });
  }
  const steadySampleSet = new Set(report.derived.steadyStateSampleAtMs);
  if (steadySampleSet.size !== report.derived.steadyStateSampleAtMs.length) context.addIssue({ code: "custom", message: "Steady-state sample timestamps must be unique." });
  for (const atMs of report.derived.steadyStateSampleAtMs) if (!report.processSamples.some((sample) => sample.atMs === atMs) || !isSteadyStateSample(atMs, report.transitionIntervals)) context.addIssue({ code: "custom", message: "Derived steady-state samples must be source samples outside transition exclusion windows." });
  if (JSON.stringify(report.derived.perThemeCpu.map((metric) => metric.themeId)) !== JSON.stringify(report.run.themeIds)) context.addIssue({ code: "custom", message: "Per-theme CPU metrics must follow the exact declared theme order." });
  for (const themeId of report.run.themeIds) if (!report.processSamples.some((sample) => sample.themeId === themeId && isSteadyStateSample(sample.atMs, report.transitionIntervals))) context.addIssue({ code: "custom", message: `Missing steady CPU coverage for ${themeId}.` });
});

export type PerformanceReport = z.infer<typeof performanceReportSchema>;
export type PerformanceThresholdVerdicts = z.infer<typeof thresholdVerdictsSchema>;

export function percentile(values: readonly number[], percentileValue: number): number {
  if (values.length === 0 || !Number.isFinite(percentileValue) || percentileValue < 0 || percentileValue > 1) throw new Error("Percentile requires non-empty finite input.");
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.ceil(percentileValue * ordered.length) - 1] ?? ordered[0]!;
}

export function leastSquaresSlopeBytesPerHour(samples: readonly Pick<PerformanceReport["processSamples"][number], "atMs" | "workingSetBytes">[]): number {
  if (samples.length < 2) throw new Error("At least two samples are required for slope calculation.");
  const meanX = samples.reduce((total, sample) => total + sample.atMs, 0) / samples.length;
  const meanY = samples.reduce((total, sample) => total + sample.workingSetBytes, 0) / samples.length;
  let covariance = 0; let variance = 0;
  for (const sample of samples) { covariance += (sample.atMs - meanX) * (sample.workingSetBytes - meanY); variance += (sample.atMs - meanX) ** 2; }
  if (variance === 0) throw new Error("Slope sample timestamps must differ.");
  return Math.round((covariance / variance * 3_600_000) * 1_000_000_000) / 1_000_000_000;
}

export function isSteadyStateSample(atMs: number, transitions: readonly PerformanceReport["transitionIntervals"][number][]): boolean {
  return transitions.every((transition) => atMs < transition.startedAtMs || atMs > transition.completedAtMs + performanceThresholds.transitionExclusionMs);
}
