export const PERFORMANCE_WINDOW_MS = 5_000;
export const EXPECTED_FRAMES_PER_WINDOW = 300;
export interface FrameWindowSample { readonly atMs: number; readonly presentedFrames: number; }
export interface MotionPauseDiagnostic {
  readonly callbackCount: number;
  readonly windowMs: number;
  readonly longestGapMs: number | null;
  readonly source: string;
}

export class PerformanceLatch {
  #latched = false;
  #startedAt: number | null = null;
  #lastAt: number | null = null;
  #frames: number[] = [];
  #gaps: number[] = [];
  #pauseDiagnostic: MotionPauseDiagnostic | null = null;
  #sceneKey: string | null = null;
  #pausedScenes = new Map<string, MotionPauseDiagnostic>();
  #listeners = new Set<() => void>();

  get isLatched(): boolean { return this.#latched; }
  get sceneKey(): string | null { return this.#sceneKey; }
  get observedFrames(): number { return this.#frames.length; }
  get pauseDiagnostic(): MotionPauseDiagnostic | null { return this.#pauseDiagnostic; }

  selectScene(key: string): void {
    if (key === this.#sceneKey) return;
    if (this.#sceneKey === null) { this.#sceneKey = key; return; }
    if (this.#pauseDiagnostic) this.#pausedScenes.set(this.#sceneKey, this.#pauseDiagnostic);
    else this.#pausedScenes.delete(this.#sceneKey);
    this.#sceneKey = key;
    this.#pauseDiagnostic = this.#pausedScenes.get(key) ?? null;
    this.#latched = this.#pauseDiagnostic !== null;
    this.clearRollingSamples();
    this.#notify();
  }

  observeFrame(atMs: number, source = "Theme scene"): void {
    if (this.#latched || !Number.isFinite(atMs) || atMs < 0) return;
    if (this.#lastAt !== null && atMs <= this.#lastAt) return;
    if (this.#startedAt === null) this.#startedAt = atMs;
    // Attach a delay to its arriving callback so a stall survives eviction of
    // the preceding timestamp, including stalls longer than the whole window.
    this.#gaps.push(this.#lastAt === null ? 0 : atMs - this.#lastAt);
    this.#lastAt = atMs;
    this.#frames.push(atMs);
    while (this.#frames.length > EXPECTED_FRAMES_PER_WINDOW || this.#frames[0] < atMs - PERFORMANCE_WINDOW_MS) { this.#frames.shift(); this.#gaps.shift(); }
    if (atMs - this.#startedAt < PERFORMANCE_WINDOW_MS) return;
    if (EXPECTED_FRAMES_PER_WINDOW - this.#frames.length > EXPECTED_FRAMES_PER_WINDOW * 0.04) this.#pause(source, Math.max(...this.#gaps));
  }

  record(sample: FrameWindowSample): void {
    if (this.#latched || !Number.isFinite(sample.atMs) || !Number.isFinite(sample.presentedFrames) || sample.presentedFrames < 0) return;
    this.clearRollingSamples();
    this.#startedAt = 0; this.#lastAt = sample.atMs;
    this.#frames = Array.from({ length: Math.min(EXPECTED_FRAMES_PER_WINDOW, Math.floor(sample.presentedFrames)) }, () => sample.atMs);
    this.#gaps = this.#frames.map(() => 0);
    if (sample.atMs >= PERFORMANCE_WINDOW_MS && EXPECTED_FRAMES_PER_WINDOW - this.#frames.length > EXPECTED_FRAMES_PER_WINDOW * 0.04) this.#pause("Aggregate sample", null);
  }

  #pause(source: string, longestGapMs: number | null): void {
    this.#pauseDiagnostic = Object.freeze({ callbackCount: this.#frames.length, windowMs: PERFORMANCE_WINDOW_MS, longestGapMs, source });
    this.#latched = true;
    this.#notify();
  }

  clearRollingSamples(): void { this.#startedAt = null; this.#lastAt = null; this.#frames = []; this.#gaps = []; }
  subscribe(listener: () => void): () => void { this.#listeners.add(listener); return () => this.#listeners.delete(listener); }
  #notify(): void { for (const listener of this.#listeners) listener(); }
  retryMotion(): void { if (this.#sceneKey !== null) this.#pausedScenes.delete(this.#sceneKey); this.#latched = false; this.#pauseDiagnostic = null; this.clearRollingSamples(); this.#notify(); }
  resetForDiagnostics(): void { this.#pausedScenes.clear(); this.#sceneKey = null; this.retryMotion(); }
}

export const performanceLatch = new PerformanceLatch();
