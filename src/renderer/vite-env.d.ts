/// <reference types="vite/client" />

import type { AudioApi, DockApi, ShellApi } from "../shared/contracts";
import type { EmbeddedBuildIdentity } from "../shared/buildProfile";
import type { QualificationCaptureState } from "./shell/design/qualificationCapture";
import type { QualificationInputApi } from "../shared/inputWorkloadContracts";
import type { QualificationTrialsApi } from "../shared/touchTrialContracts";

declare global {
  interface Window {
    wallTouch?: ShellApi;
    wallTouchDock?: DockApi;
    wallTouchBuild?: EmbeddedBuildIdentity;
    wallTouchAudio?: AudioApi;
    wallTouchQualificationCapture?: {
      apply(state: Omit<QualificationCaptureState, "motionLevel" | "reducedMotion" | "runMode"> & { readonly runMode?: "capture" }): Promise<void>;
      applyPerformance(state: { readonly theme: QualificationCaptureState["theme"]; readonly motion: QualificationCaptureState["motionLevel"] }): Promise<void>;
      metrics(): {
        themeId: QualificationCaptureState["theme"];
        decodedThemeBytes: number;
        cacheBytes: number;
        activePointerStates: number;
        unhandledRejections: number;
        sceneMotion: QualificationCaptureState["motionLevel"];
        sceneMode: "fixed" | "live";
        performanceLatchActive: boolean;
      };
    };
    wallTouchQualificationAudioMetrics?: { sample(): { liveAudioNodeCount: number } };
    walltouchQualificationInput?: QualificationInputApi;
    walltouchQualificationTrials?: QualificationTrialsApi;
  }
}

export {};
