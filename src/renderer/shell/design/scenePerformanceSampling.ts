import { performanceLatch } from "./performanceLatch";

export interface SceneFrameScheduler {
  readonly requestFrame: (callback: FrameRequestCallback) => number;
  readonly cancelFrame: (frame: number) => void;
}

const browserScheduler: SceneFrameScheduler = {
  requestFrame: callback => window.requestAnimationFrame(callback),
  cancelFrame: frame => window.cancelAnimationFrame(frame)
};

const FOREGROUND_SETTLE_MS = 2_000;

// Electron's backgroundThrottling:false can keep visibilityState "visible"
// while its window is hidden. Measure foreground delivery, not time in other apps.
export function startScenePerformanceSampling(scheduler: SceneFrameScheduler = browserScheduler, source = "Theme scene"): () => void {
  let frame: number | null = null;
  let foregroundStartedAt: number | null = null;
  let sampledSceneKey = performanceLatch.sceneKey;
  const active = (): boolean => document.visibilityState !== "hidden" && document.hasFocus();
  const stop = (): void => {
    if (frame !== null) scheduler.cancelFrame(frame);
    frame = null;
    foregroundStartedAt = null;
    performanceLatch.clearRollingSamples();
  };
  const observe = (time: number): void => {
    frame = null;
    if (!active()) { stop(); return; }
    // Stage scenery can survive navigation (for example Settings -> Calendar).
    // Scene selection clears the shared window, but this retained owner's
    // local settling clock must restart too. Re-selecting a scene does neither.
    if (sampledSceneKey !== performanceLatch.sceneKey) {
      sampledSceneKey = performanceLatch.sceneKey;
      foregroundStartedAt = null;
    }
    // Initial layout, image decoding and foreground restoration are not a
    // representative animation sample. Start the full five-second window only
    // after this bounded settling period; sustained slowness still pauses.
    foregroundStartedAt ??= time;
    if (time - foregroundStartedAt >= FOREGROUND_SETTLE_MS) performanceLatch.observeFrame(time, source);
    if (!performanceLatch.isLatched) frame = scheduler.requestFrame(observe);
  };
  const synchronize = (): void => {
    stop();
    if (active() && !performanceLatch.isLatched) frame = scheduler.requestFrame(observe);
  };
  window.addEventListener("focus", synchronize);
  window.addEventListener("blur", synchronize);
  document.addEventListener("visibilitychange", synchronize);
  synchronize();
  return () => {
    stop();
    window.removeEventListener("focus", synchronize);
    window.removeEventListener("blur", synchronize);
    document.removeEventListener("visibilitychange", synchronize);
  };
}
