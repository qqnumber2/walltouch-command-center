import { visualThemeIdSchema, type VisualThemeId } from "../shared/themeContracts";
import type { PerformanceReport } from "../shared/performanceReport";

export type PerformanceProcessSample = PerformanceReport["processSamples"][number];
export type PerformanceTransitionInterval = PerformanceReport["transitionIntervals"][number];
export type PerformanceInputAcknowledgement = PerformanceReport["inputAcknowledgements"][number];
export type PerformanceSafetyCounter = keyof PerformanceReport["safetyCounters"];

export interface ProcessTreeUsage {
  readonly cpuPercent: number;
  readonly workingSetBytes: number;
  readonly decodedThemeBytes: number;
  readonly liveAudioNodeCount: number;
  readonly cacheBytes: number;
}

export interface PerformanceTelemetryDependencies {
  readonly now: () => number;
  readonly readProcessTree: () => Promise<ProcessTreeUsage>;
  readonly setInterval: (callback: () => void, intervalMs: number) => unknown;
  readonly clearInterval: (handle: unknown) => void;
}

const initialCounters: PerformanceReport["safetyCounters"] = Object.freeze({ rendererCrashes: 0, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 });

function asNonNegativeInteger(value: number, label: string): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(`${label} must be a non-negative safe integer.`);
  return value;
}

function asFinitePercent(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 100) throw new Error("CPU percent must be between zero and 100.");
  return value;
}

export class PerformanceTelemetry {
  #samples: PerformanceProcessSample[] = [];
  #transitions: PerformanceTransitionInterval[] = [];
  #acknowledgements: PerformanceInputAcknowledgement[] = [];
  #counters: PerformanceReport["safetyCounters"] = { ...initialCounters };
  #timer: unknown = undefined;
  #running = false;
  #activeTheme: VisualThemeId | undefined;
  #sampling = false;

  constructor(private readonly dependencies: PerformanceTelemetryDependencies) {}

  async sample(themeId: VisualThemeId): Promise<void> {
    visualThemeIdSchema.parse(themeId);
    if (this.#sampling) return;
    this.#sampling = true;
    try {
      const atMs = asNonNegativeInteger(this.dependencies.now(), "Sample timestamp");
      if (this.#samples.length > 0 && atMs <= this.#samples[this.#samples.length - 1]!.atMs) throw new Error("Process sample timestamp must be monotonic.");
      const usage = await this.dependencies.readProcessTree();
      this.#samples.push(Object.freeze({
        atMs,
        themeId,
        cpuPercent: asFinitePercent(usage.cpuPercent),
        workingSetBytes: asNonNegativeInteger(usage.workingSetBytes, "Working set"),
        decodedThemeBytes: asNonNegativeInteger(usage.decodedThemeBytes, "Decoded theme bytes"),
        liveAudioNodeCount: asNonNegativeInteger(usage.liveAudioNodeCount, "Live audio node count"),
        cacheBytes: asNonNegativeInteger(usage.cacheBytes, "Cache bytes")
      }));
    } finally {
      this.#sampling = false;
    }
  }

  start(themeId: VisualThemeId): void {
    visualThemeIdSchema.parse(themeId);
    if (this.#running) throw new Error("Performance telemetry is already running.");
    this.#activeTheme = themeId;
    this.#timer = this.dependencies.setInterval(() => {
      const activeTheme = this.#activeTheme;
      if (activeTheme) void this.sample(activeTheme);
    }, 1_000);
    this.#running = true;
  }

  setTheme(themeId: VisualThemeId): void {
    visualThemeIdSchema.parse(themeId);
    this.#activeTheme = themeId;
  }

  stop(): void {
    if (this.#running) this.dependencies.clearInterval(this.#timer);
    this.#timer = undefined;
    this.#running = false;
    this.#activeTheme = undefined;
  }

  recordTransition(fromThemeId: VisualThemeId, toThemeId: VisualThemeId, startedAtMs: number, completedAtMs: number): void {
    visualThemeIdSchema.parse(fromThemeId); visualThemeIdSchema.parse(toThemeId);
    const start = asNonNegativeInteger(startedAtMs, "Transition start");
    const completed = asNonNegativeInteger(completedAtMs, "Transition completion");
    if (completed < start) throw new Error("Transition completion must not precede start.");
    this.#transitions.push(Object.freeze({ fromThemeId, toThemeId, startedAtMs: start, completedAtMs: completed }));
  }

  recordInputAcknowledgement(acknowledgementId: string, pointerEventAtMs: number, presentedAtMs: number): void {
    if (!/^[a-z0-9][a-z0-9-]{0,127}$/.test(acknowledgementId)) throw new Error("Acknowledgement ID is invalid.");
    const pointer = asNonNegativeInteger(pointerEventAtMs, "Pointer timestamp");
    const presented = asNonNegativeInteger(presentedAtMs, "Presented timestamp");
    if (presented < pointer) throw new Error("Presentation must not precede a pointer event.");
    if (this.#acknowledgements.some((entry) => entry.acknowledgementId === acknowledgementId)) throw new Error("Acknowledgement IDs must be unique.");
    this.#acknowledgements.push(Object.freeze({ acknowledgementId, pointerEventAtMs: pointer, presentedAtMs: presented }));
  }

  incrementSafetyCounter(counter: PerformanceSafetyCounter): void {
    this.#counters[counter] += 1;
  }

  processSamples(): readonly PerformanceProcessSample[] { return this.#samples.map((sample) => ({ ...sample })); }
  transitionIntervals(): readonly PerformanceTransitionInterval[] { return this.#transitions.map((interval) => ({ ...interval })); }
  inputAcknowledgements(): readonly PerformanceInputAcknowledgement[] { return this.#acknowledgements.map((entry) => ({ ...entry })); }
  safetyCounters(): PerformanceReport["safetyCounters"] { return { ...this.#counters }; }
}
