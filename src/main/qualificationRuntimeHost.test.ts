import { describe, expect, it, vi } from "vitest";
import { createQualificationRuntimeHost } from "./qualificationRuntimeHost";

describe("qualification runtime host", () => {
  it("applies real scenes and returns only measured renderer, audio, and cumulative safety evidence", async () => {
    const shellMetrics = {
      themeId: "deep-space", decodedThemeBytes: 24, cacheBytes: 0, activePointerStates: 0, unhandledRejections: 2,
      sceneMotion: "cinematic", sceneMode: "live", performanceLatchActive: false
    };
    const executeShell = vi.fn(async (script: string) => script.includes(".applyPerformance(") ? true : shellMetrics);
    const executeAudio = vi.fn(async () => ({ liveAudioNodeCount: 0 }));
    const clearAudio = vi.fn();
    const host = createQualificationRuntimeHost({
      hardware: () => ({
        id: "n100-abcd", cpuModel: "Intel N100", logicalProcessorCount: 4, osBuild: "Windows 11 26100",
        nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: 125
      }),
      executeShell,
      executeAudio,
      clearAudio,
      delay: async () => undefined
    });
    const signal = new AbortController().signal;

    await expect(host.ready(signal)).resolves.toMatchObject({ cpuModel: "Intel N100", windowsScalePercent: 125 });
    await host.setScene("deep-space", "cinematic", signal);
    expect(executeShell.mock.calls[0]![0]).toContain('"theme":"deep-space"');
    expect(executeShell.mock.calls[0]![0]).toContain('"motion":"cinematic"');
    expect(executeShell.mock.calls[0]![0]).toContain(".applyPerformance(");
    expect(executeShell.mock.calls[0]![0]).not.toContain("proof-clock-v1");
    host.recordRendererCrash();
    await expect(host.samplePerformance(signal)).resolves.toEqual({
      themeId: "deep-space", decodedThemeBytes: 24, liveAudioNodeCount: 0, cacheBytes: 0,
      safetyCounters: { rendererCrashes: 1, unhandledRejections: 2, stuckPressedStates: 0, delayedAudioReplays: 0 }
    });
    expect(JSON.stringify(await host.samplePerformance(signal))).not.toMatch(/pointer|coordinate|path/i);
  });

  it("fails closed when the production performance latch suppresses the live cinematic scene", async () => {
    const host = createQualificationRuntimeHost({
      hardware: () => ({ id: "n100", cpuModel: "Intel N100", logicalProcessorCount: 4, osBuild: "Windows 11", nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: 100 }),
      executeShell: vi.fn(async () => ({
        themeId: "open-house", decodedThemeBytes: 24, cacheBytes: 0, activePointerStates: 0, unhandledRejections: 0,
        sceneMotion: "cinematic", sceneMode: "live", performanceLatchActive: true
      })),
      executeAudio: vi.fn(async () => ({ liveAudioNodeCount: 0 })),
      clearAudio: vi.fn(), delay: vi.fn()
    });

    await expect(host.samplePerformance(new AbortController().signal)).rejects.toThrow(/performance latch/i);
  });

  it("checks for stuck contacts and delayed audio only after clearing completed input", async () => {
    const executeShell = vi.fn(async () => ({
      themeId: "open-house", decodedThemeBytes: 24, cacheBytes: 0, activePointerStates: 1, unhandledRejections: 0,
      sceneMotion: "cinematic", sceneMode: "live", performanceLatchActive: false
    }));
    const executeAudio = vi.fn(async () => ({ liveAudioNodeCount: 1 }));
    const clearAudio = vi.fn();
    const delay = vi.fn(async () => undefined);
    const host = createQualificationRuntimeHost({
      hardware: () => ({ id: "n100", cpuModel: "Intel N100", logicalProcessorCount: 4, osBuild: "Windows 11", nativeResolution: { width: 1440, height: 2560 }, windowsScalePercent: 100 }),
      executeShell, executeAudio, clearAudio, delay
    });

    await host.invalidateInput(new AbortController().signal);
    expect(clearAudio).toHaveBeenCalledOnce();
    expect(delay).toHaveBeenCalledWith(50, expect.any(AbortSignal));
    await expect(host.samplePerformance(new AbortController().signal)).resolves.toMatchObject({
      safetyCounters: { stuckPressedStates: 1, delayedAudioReplays: 1 }
    });
  });

  it("honors cancellation before touching a renderer", async () => {
    const controller = new AbortController();
    controller.abort(new Error("cancelled"));
    const executeShell = vi.fn();
    const host = createQualificationRuntimeHost({
      hardware: vi.fn() as never,
      executeShell,
      executeAudio: vi.fn(),
      clearAudio: vi.fn(),
      delay: vi.fn()
    });
    await expect(host.setScene("open-house", "still", controller.signal)).rejects.toThrow("cancelled");
    expect(executeShell).not.toHaveBeenCalled();
  });
});
