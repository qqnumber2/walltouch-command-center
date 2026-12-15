import { describe, expect, it, vi } from "vitest";
import { PerformanceTelemetry } from "./performanceTelemetry";

describe("performance telemetry", () => {
  it("records a single monotonic one-second process-tree sample and clears its timer on stop", async () => {
    let now = 1_000;
    const timer = vi.fn<(callback: () => void, intervalMs: number) => unknown>();
    const clearTimer = vi.fn();
    const telemetry = new PerformanceTelemetry({
      now: () => now,
      readProcessTree: async () => ({ cpuPercent: 12.5, workingSetBytes: 42, decodedThemeBytes: 8, liveAudioNodeCount: 1, cacheBytes: 2 }),
      setInterval: timer,
      clearInterval: clearTimer
    });

    await telemetry.sample("open-house");
    now = 2_000;
    await telemetry.sample("open-house");
    telemetry.start("open-house");
    telemetry.stop();

    expect(telemetry.processSamples()).toEqual([
      { atMs: 1_000, themeId: "open-house", cpuPercent: 12.5, workingSetBytes: 42, decodedThemeBytes: 8, liveAudioNodeCount: 1, cacheBytes: 2 },
      { atMs: 2_000, themeId: "open-house", cpuPercent: 12.5, workingSetBytes: 42, decodedThemeBytes: 8, liveAudioNodeCount: 1, cacheBytes: 2 }
    ]);
    expect(timer).toHaveBeenCalledWith(expect.any(Function), 1_000);
    expect(clearTimer).toHaveBeenCalledTimes(1);
  });

  it("rejects stale samples and coordinate-bearing acknowledgements while retaining only timing identifiers", async () => {
    const telemetry = new PerformanceTelemetry({
      now: () => 1_000,
      readProcessTree: async () => ({ cpuPercent: 1, workingSetBytes: 2, decodedThemeBytes: 3, liveAudioNodeCount: 0, cacheBytes: 4 }),
      setInterval: vi.fn(), clearInterval: vi.fn()
    });
    await telemetry.sample("open-house");
    await expect(telemetry.sample("open-house")).rejects.toThrow("monotonic");
    telemetry.recordInputAcknowledgement("ack-1", 100, 120);
    expect(() => telemetry.recordInputAcknowledgement("ack-1", 121, 122)).toThrow("unique");
    expect(telemetry.inputAcknowledgements()).toEqual([{ acknowledgementId: "ack-1", pointerEventAtMs: 100, presentedAtMs: 120 }]);
  });

  it("records ordered transition windows and explicit safety counters", () => {
    const telemetry = new PerformanceTelemetry({ now: () => 0, readProcessTree: async () => ({ cpuPercent: 0, workingSetBytes: 0, decodedThemeBytes: 0, liveAudioNodeCount: 0, cacheBytes: 0 }), setInterval: vi.fn(), clearInterval: vi.fn() });
    telemetry.recordTransition("open-house", "colorful", 10, 20);
    telemetry.incrementSafetyCounter("rendererCrashes");
    expect(telemetry.transitionIntervals()).toEqual([{ fromThemeId: "open-house", toThemeId: "colorful", startedAtMs: 10, completedAtMs: 20 }]);
    expect(telemetry.safetyCounters()).toMatchObject({ rendererCrashes: 1 });
    expect(() => telemetry.recordTransition("colorful", "open-house", 21, 20)).toThrow("must not precede");
  });
});
