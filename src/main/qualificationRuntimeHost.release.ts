import type { VisualThemeId } from "../shared/themeContracts";
import type { QualificationControlMotionLevel, QualificationHardwareEvidence, QualificationRendererPerformanceSample } from "./qualificationControlBridge";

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

export function createQualificationRuntimeHost(dependencies: QualificationRuntimeHostDependencies): QualificationRuntimeHost {
  void dependencies;
  const unavailable = async (): Promise<never> => { throw new Error("This feature is unavailable in the current build profile."); };
  return {
    ready: unavailable,
    setScene: unavailable,
    samplePerformance: unavailable,
    invalidateInput: async () => undefined,
    recordRendererCrash: () => undefined
  };
}
