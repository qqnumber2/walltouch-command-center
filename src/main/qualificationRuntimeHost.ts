import { z } from "zod";
import { visualThemeIdSchema, type VisualThemeId } from "../shared/themeContracts";
import type {
  QualificationControlMotionLevel,
  QualificationHardwareEvidence,
  QualificationRendererPerformanceSample
} from "./qualificationControlBridge";

const nonNegativeInteger = z.number().int().nonnegative().safe();
const shellMetricsSchema = z.strictObject({
  themeId: visualThemeIdSchema,
  decodedThemeBytes: nonNegativeInteger,
  cacheBytes: nonNegativeInteger,
  activePointerStates: nonNegativeInteger,
  unhandledRejections: nonNegativeInteger,
  sceneMotion: z.enum(["still", "ambient", "cinematic"]),
  sceneMode: z.enum(["fixed", "live"]),
  performanceLatchActive: z.boolean()
});
const audioMetricsSchema = z.strictObject({ liveAudioNodeCount: nonNegativeInteger });

export interface QualificationRuntimeHostDependencies {
  readonly hardware: () => QualificationHardwareEvidence | Promise<QualificationHardwareEvidence>;
  readonly executeShell: (script: string) => Promise<unknown>;
  readonly executeAudio: (script: string) => Promise<unknown>;
  readonly clearAudio: () => void;
  readonly delay: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

export interface QualificationRuntimeHost {
  ready(signal: AbortSignal): Promise<QualificationHardwareEvidence>;
  setScene(themeId: VisualThemeId, motionLevel: QualificationControlMotionLevel, signal: AbortSignal): Promise<void>;
  samplePerformance(signal: AbortSignal): Promise<QualificationRendererPerformanceSample>;
  invalidateInput(signal: AbortSignal): Promise<void>;
  recordRendererCrash(): void;
}

function assertLive(signal: AbortSignal): void {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("Qualification host request was cancelled.");
}

export function createQualificationRuntimeHost(dependencies: QualificationRuntimeHostDependencies): QualificationRuntimeHost {
  let expectedLiveScene: { readonly themeId: VisualThemeId; readonly motionLevel: QualificationControlMotionLevel } | null = null;
  const safetyCounters = {
    rendererCrashes: 0,
    unhandledRejections: 0,
    stuckPressedStates: 0,
    delayedAudioReplays: 0
  };

  async function readShell(signal: AbortSignal) {
    assertLive(signal);
    const value = shellMetricsSchema.parse(await dependencies.executeShell(
      '(() => { const controller = globalThis["wallTouchQualificationCapture"]; if (!controller) throw new Error("Qualification shell metrics are unavailable"); return controller.metrics(); })()'
    ));
    assertLive(signal);
    safetyCounters.unhandledRejections = Math.max(safetyCounters.unhandledRejections, value.unhandledRejections);
    if (value.performanceLatchActive) throw new Error("The production performance latch suppressed the measured scene.");
    if (expectedLiveScene && (value.sceneMode !== "live" || value.themeId !== expectedLiveScene.themeId || value.sceneMotion !== expectedLiveScene.motionLevel)) {
      throw new Error("The renderer is not presenting the requested live performance scene.");
    }
    return value;
  }

  async function readAudio(signal: AbortSignal) {
    assertLive(signal);
    const value = audioMetricsSchema.parse(await dependencies.executeAudio(
      '(() => { const controller = globalThis["wallTouchQualificationAudioMetrics"]; if (!controller) throw new Error("Qualification audio metrics are unavailable"); return controller.sample(); })()'
    ));
    assertLive(signal);
    return value;
  }

  return {
    async ready(signal) {
      assertLive(signal);
      const hardware = await dependencies.hardware();
      assertLive(signal);
      return hardware;
    },
    async setScene(themeId, motionLevel, signal) {
      visualThemeIdSchema.parse(themeId);
      assertLive(signal);
      const state = { theme: themeId, motion: motionLevel };
      const serialized = JSON.stringify(state);
      const result = await dependencies.executeShell(
        `(async () => { const controller = globalThis["wallTouchQualificationCapture"]; if (!controller) throw new Error("Qualification shell control is unavailable"); await controller.applyPerformance(${serialized}); return true; })()`
      );
      assertLive(signal);
      if (result !== true) throw new Error("Qualification scene did not acknowledge application.");
      expectedLiveScene = { themeId, motionLevel };
    },
    async samplePerformance(signal) {
      const shell = await readShell(signal);
      const audio = await readAudio(signal);
      return {
        themeId: shell.themeId,
        decodedThemeBytes: shell.decodedThemeBytes,
        liveAudioNodeCount: audio.liveAudioNodeCount,
        cacheBytes: shell.cacheBytes,
        safetyCounters: { ...safetyCounters }
      };
    },
    async invalidateInput(signal) {
      assertLive(signal);
      dependencies.clearAudio();
      await dependencies.delay(50, signal);
      const shell = await readShell(signal);
      const audio = await readAudio(signal);
      if (shell.activePointerStates > 0) safetyCounters.stuckPressedStates += shell.activePointerStates;
      if (audio.liveAudioNodeCount > 0) safetyCounters.delayedAudioReplays += audio.liveAudioNodeCount;
    },
    recordRendererCrash() {
      safetyCounters.rendererCrashes += 1;
    }
  };
}
