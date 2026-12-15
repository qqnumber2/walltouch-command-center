import { interactionDefinition } from "./definition";

export type TransitionKind = "route" | "provider" | "sheet" | "shield";
export type TransitionCancellationReason = "superseded" | "lock" | "suspend" | "renderer-loss";
export type TransitionResult = Readonly<{ status: "completed" } | { status: "cancelled"; reason: TransitionCancellationReason }>;

export interface TransitionRequest {
  kind: TransitionKind;
  conceal(): void;
  frame?(): void;
  commit(): void;
  reducedMotion?: boolean;
  safeMode?: boolean;
}

interface TransitionScheduler {
  requestFrame(callback: FrameRequestCallback): number;
  cancelFrame(handle: number): void;
  setTimer(callback: () => void, delayMs: number): number;
  clearTimer(handle: number): void;
}

interface ActiveTransition {
  frameHandle: number | null;
  timerHandle: number | null;
  resolve(result: TransitionResult): void;
}

export class TransitionCoordinator {
  private readonly scheduler: TransitionScheduler;
  private active: ActiveTransition | null = null;

  constructor(scheduler: Partial<TransitionScheduler> = {}) {
    this.scheduler = {
      requestFrame: scheduler.requestFrame ?? ((callback) => window.requestAnimationFrame(callback)),
      cancelFrame: scheduler.cancelFrame ?? ((handle) => window.cancelAnimationFrame(handle)),
      setTimer: scheduler.setTimer ?? ((callback, delayMs) => window.setTimeout(callback, delayMs)),
      clearTimer: scheduler.clearTimer ?? ((handle) => window.clearTimeout(handle))
    };
  }

  transition(request: TransitionRequest): Promise<TransitionResult> {
    this.cancel("superseded");
    request.conceal();
    if (request.reducedMotion || request.safeMode) {
      request.commit();
      return Promise.resolve({ status: "completed" });
    }

    return new Promise((resolve) => {
      const active: ActiveTransition = { frameHandle: null, timerHandle: null, resolve };
      this.active = active;
      active.frameHandle = this.scheduler.requestFrame(() => {
        active.frameHandle = null;
        if (this.active === active) request.frame?.();
      });
      active.timerHandle = this.scheduler.setTimer(() => {
        active.timerHandle = null;
        if (this.active !== active) return;
        this.active = null;
        if (active.frameHandle !== null) this.scheduler.cancelFrame(active.frameHandle);
        request.commit();
        resolve({ status: "completed" });
      }, durationFor(request.kind));
    });
  }

  cancel(reason: TransitionCancellationReason): void {
    const active = this.active;
    if (!active) return;
    this.active = null;
    if (active.frameHandle !== null) this.scheduler.cancelFrame(active.frameHandle);
    if (active.timerHandle !== null) this.scheduler.clearTimer(active.timerHandle);
    active.resolve({ status: "cancelled", reason });
  }
}

function durationFor(kind: TransitionKind): number {
  return kind === "sheet" || kind === "shield"
    ? interactionDefinition.sheetTransitionMs
    : interactionDefinition.routeTransitionMs;
}
