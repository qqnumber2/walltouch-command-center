import type { IpcMain } from "electron";
import type { InputWorkloadInvalidationReason, InputWorkloadState } from "../shared/inputWorkloadContracts";
import type { VisualThemeId } from "../shared/themeContracts";
import type { QualificationControlMotionLevel, QualificationHardwareEvidence, QualificationRendererPerformanceSample } from "./qualificationControlBridge";

export interface QualificationRuntimeFacadeDependencies {
  readonly profile: "legacy" | "qualification" | "release";
  readonly argv: readonly string[];
  readonly environment: Record<string, string | undefined>;
  readonly qualificationPid: number;
  readonly trustedShellId: () => number | undefined;
  readonly shellSnapshotSource: () => unknown;
  readonly dipToScreenPoint: (point: { readonly x: number; readonly y: number }) => { readonly x: number; readonly y: number };
  readonly sendInputState: (state: InputWorkloadState) => void;
  readonly ready: (signal: AbortSignal) => QualificationHardwareEvidence | Promise<QualificationHardwareEvidence>;
  readonly setScene: (themeId: VisualThemeId, motionLevel: QualificationControlMotionLevel, signal: AbortSignal) => void | Promise<void>;
  readonly samplePerformance: (signal: AbortSignal) => QualificationRendererPerformanceSample | Promise<QualificationRendererPerformanceSample>;
  readonly invalidateInput: (signal: AbortSignal) => void | Promise<void>;
}

export interface QualificationRuntimeFacade {
  readonly shellPreload: "shell";
  configureShellQuery(query: URLSearchParams): void;
  registerIpc(ipc: Pick<IpcMain, "handle" | "on" | "removeHandler">): void;
  start(): Promise<void>;
  invalidate(reason: InputWorkloadInvalidationReason): void;
  clearRendererEvidence(): void;
  close(): Promise<void>;
}

export function createQualificationRuntimeFacade(dependencies: QualificationRuntimeFacadeDependencies): QualificationRuntimeFacade {
  void dependencies;
  return Object.freeze({
    shellPreload: "shell" as const,
    configureShellQuery: () => undefined,
    registerIpc: () => undefined,
    start: async () => undefined,
    invalidate: () => undefined,
    clearRendererEvidence: () => undefined,
    close: async () => undefined
  });
}
