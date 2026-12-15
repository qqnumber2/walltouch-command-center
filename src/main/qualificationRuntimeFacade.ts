import type { IpcMain } from "electron";
import type { InterfaceBuildProfile } from "../shared/buildProfile";
import type { InputWorkloadInvalidationReason, InputWorkloadState } from "../shared/inputWorkloadContracts";
import type { VisualThemeId } from "../shared/themeContracts";
import {
  InputWorkloadBridge,
  registerInputWorkloadIpcHandlers,
  startInputWorkloadPipeServer,
  type InputWorkloadPipeServer,
  type InputWorkloadPoint
} from "./inputWorkloadBridge";
import { createQualificationBridge, type QualificationBridge } from "./qualificationBridge";
import {
  createCompatibleNodeQpcClock,
  createInputWorkloadSnapshot,
  parseQualificationRuntimeConfig,
  qualificationDriverMatches,
  type QualificationRuntimeEnvironment,
  type QualificationShellSnapshotSource
} from "./qualificationRuntime";
import { registerTouchTrialIpcHandler, TouchTrialEvidenceStore } from "./touchTrialEvidenceStore";
import {
  createQualificationControlBridge,
  type QualificationControlBridge,
  type QualificationControlBridgeOptions,
  type QualificationControlMotionLevel,
  type QualificationHardwareEvidence,
  type QualificationRendererPerformanceSample
} from "./qualificationControlBridge";

export interface QualificationRuntimeFacadeDependencies {
  readonly profile: InterfaceBuildProfile;
  readonly argv: readonly string[];
  readonly environment: QualificationRuntimeEnvironment;
  readonly qualificationPid: number;
  readonly trustedShellId: () => number | undefined;
  readonly shellSnapshotSource: () => QualificationShellSnapshotSource | null;
  readonly dipToScreenPoint: (point: InputWorkloadPoint) => InputWorkloadPoint;
  readonly sendInputState: (state: InputWorkloadState) => void;
  readonly ready: (signal: AbortSignal) => QualificationHardwareEvidence | Promise<QualificationHardwareEvidence>;
  readonly setScene: (themeId: VisualThemeId, motionLevel: QualificationControlMotionLevel, signal: AbortSignal) => void | Promise<void>;
  readonly samplePerformance: (signal: AbortSignal) => QualificationRendererPerformanceSample | Promise<QualificationRendererPerformanceSample>;
  readonly invalidateInput: (signal: AbortSignal) => void | Promise<void>;
  readonly startInputPipe?: typeof startInputWorkloadPipeServer;
  readonly createControl?: (options: QualificationControlBridgeOptions) => QualificationControlBridge;
}

export interface QualificationRuntimeFacade {
  readonly shellPreload: "shell" | "qualification";
  configureShellQuery(query: URLSearchParams): void;
  registerIpc(ipc: Pick<IpcMain, "handle" | "on" | "removeHandler">): void;
  start(): Promise<void>;
  invalidate(reason: InputWorkloadInvalidationReason): void;
  clearRendererEvidence(): void;
  close(): Promise<void>;
}

export function createQualificationRuntimeFacade(
  dependencies: QualificationRuntimeFacadeDependencies
): QualificationRuntimeFacade {
  const config = parseQualificationRuntimeConfig(dependencies.profile, dependencies.argv, dependencies.environment);
  let inputBridge: InputWorkloadBridge | null = null;
  let inputPipe: InputWorkloadPipeServer | null = null;
  let controlBridge: QualificationControlBridge | null = null;
  let trialStore: TouchTrialEvidenceStore | null = null;
  let trialBridge: QualificationBridge | null = null;
  let removeTrialIpc: (() => void) | null = null;
  let started = false;
  let closed = false;

  if (config.route === "qualification-input") {
    const qpcClock = createCompatibleNodeQpcClock(config.qpcFrequencyHz, config.traceSessionId);
    inputBridge = new InputWorkloadBridge({
      profile: dependencies.profile,
      qualificationPid: dependencies.qualificationPid,
      qpcClock,
      correlation: { maxPointerToAcknowledgementMs: 40, maxAcknowledgementToPresentMs: 40 },
      trustedShellId: dependencies.trustedShellId,
      snapshot: () => {
        const source = dependencies.shellSnapshotSource();
        return source ? createInputWorkloadSnapshot(config.route, source) : null;
      },
      dipToScreenPoint: dependencies.dipToScreenPoint,
      sendState: dependencies.sendInputState,
      cancelInjection: (reason) => inputPipe?.cancel(reason),
      authenticationSecret: Buffer.from(config.authenticationToken, "hex"),
      leaseDurationMs: config.inputLeaseDurationMs,
      authenticateDriver: (identity) => qualificationDriverMatches(identity, config.authenticationToken, config.driverExecutableSha256)
    });
    controlBridge = (dependencies.createControl ?? createQualificationControlBridge)({
      profile: dependencies.profile,
      route: config.route,
      rootProcessId: dependencies.qualificationPid,
      pipeName: config.controlPipeName,
      traceSessionId: config.traceSessionId,
      controlSecret: Buffer.from(config.controlSecret, "hex"),
      inputAuthenticationSecret: Buffer.from(config.authenticationToken, "hex"),
      sampleQpcTicks: qpcClock.sampleTicks,
      ready: dependencies.ready,
      setScene: dependencies.setScene,
      samplePerformance: dependencies.samplePerformance,
      invalidateInput: async (signal) => {
        if (signal.aborted) throw signal.reason;
        inputBridge?.invalidate("completed");
        await dependencies.invalidateInput(signal);
      }
    });
    delete dependencies.environment.WALLTOUCH_INPUT_AUTH_TOKEN;
    delete dependencies.environment.WALLTOUCH_INPUT_DRIVER_SHA256;
    delete dependencies.environment.WALLTOUCH_INPUT_PIPE_NAME;
    delete dependencies.environment.WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME;
    delete dependencies.environment.WALLTOUCH_QUALIFICATION_CONTROL_SECRET;
    delete dependencies.environment.WALLTOUCH_QPC_FREQUENCY_HZ;
    delete dependencies.environment.WALLTOUCH_INPUT_LEASE_DURATION_MS;
    delete dependencies.environment.WALLTOUCH_TRACE_SESSION_ID;
  } else if (config.route === "qualification-touch") {
    trialStore = new TouchTrialEvidenceStore({ profile: dependencies.profile, trustedShellId: dependencies.trustedShellId });
    trialBridge = createQualificationBridge({ profile: dependencies.profile, getEvidence: () => trialStore!.getEvidence() });
  }

  return {
    shellPreload: dependencies.profile === "qualification" ? "qualification" : "shell",
    configureShellQuery(query) {
      if (config.route) query.set("qualificationRoute", config.route);
    },
    registerIpc(ipc) {
      if (closed) throw new Error("Qualification runtime is closed");
      if (inputBridge) registerInputWorkloadIpcHandlers(ipc, inputBridge);
      if (trialStore) removeTrialIpc = registerTouchTrialIpcHandler(ipc, trialStore);
    },
    async start() {
      if (closed) throw new Error("Qualification runtime is closed");
      if (started) return;
      started = true;
      try {
        if (inputBridge) inputPipe = (dependencies.startInputPipe ?? startInputWorkloadPipeServer)(inputBridge, config.route === "qualification-input" ? config.inputPipeName : "");
        await controlBridge?.start();
        if (trialBridge) await trialBridge.start();
      } catch (error) {
        started = false;
        closed = true;
        const input = inputPipe;
        inputPipe = null;
        const control = controlBridge;
        controlBridge = null;
        const trial = trialBridge;
        trialBridge = null;
        await Promise.allSettled([input?.close(), control?.close(), trial?.close()]);
        inputBridge?.disposeAuthenticationSecret();
        throw error;
      }
    },
    invalidate(reason) { inputBridge?.invalidate(reason); },
    clearRendererEvidence() { trialStore?.clear(); },
    async close() {
      if (closed) return;
      closed = true;
      removeTrialIpc?.();
      removeTrialIpc = null;
      const input = inputPipe;
      inputPipe = null;
      const control = controlBridge;
      controlBridge = null;
      const trial = trialBridge;
      trialBridge = null;
      await Promise.all([input?.close(), control?.close(), trial?.close()]);
      inputBridge?.disposeAuthenticationSecret();
      trialStore?.clear();
    }
  };
}
