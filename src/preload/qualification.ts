import "./shell";
import { contextBridge, ipcRenderer } from "electron";
import { buildProfile, type InterfaceBuildProfile } from "../shared/buildProfile";
import {
  inputWorkloadAcknowledgeRequestSchema,
  inputWorkloadAcknowledgeResultSchema,
  inputWorkloadArmedRequestSchema,
  inputWorkloadRegisterRequestSchema,
  inputWorkloadRegisterResultSchema,
  inputWorkloadStateSchema,
  type QualificationInputApi
} from "../shared/inputWorkloadContracts";
import {
  touchTrialIpcChannels,
  touchTrialPublishRequestSchema,
  touchTrialPublishResultSchema,
  type QualificationTrialsApi
} from "../shared/touchTrialContracts";

export const qualificationInputChannels = Object.freeze({
  registerTarget: "qualification-input:register-target",
  acknowledge: "qualification-input:acknowledge",
  armed: "qualification-input:armed",
  unsubscribe: "qualification-input:unsubscribe",
  state: "qualification-input:state"
} as const);

export interface QualificationIpcRenderer {
  invoke(channel: string, payload: unknown): Promise<unknown>;
  send(channel: string, payload: unknown): void;
  on(channel: string, listener: (event: unknown, value: unknown) => void): void;
  removeListener(channel: string, listener: (event: unknown, value: unknown) => void): void;
}

export function createQualificationInputApi(ipc: QualificationIpcRenderer): QualificationInputApi {
  const api: QualificationInputApi = {
    registerTarget: async (rawRequest) => {
      const request = inputWorkloadRegisterRequestSchema.parse(rawRequest);
      return inputWorkloadRegisterResultSchema.parse(await ipc.invoke(qualificationInputChannels.registerTarget, request));
    },
    acknowledge: async (rawRequest) => {
      const request = inputWorkloadAcknowledgeRequestSchema.parse(rawRequest);
      inputWorkloadAcknowledgeResultSchema.parse(await ipc.invoke(qualificationInputChannels.acknowledge, request));
    },
    onWorkloadState: (callback) => {
      let subscribed = true;
      const listener = (_event: unknown, rawState: unknown): void => {
        const state = inputWorkloadStateSchema.parse(rawState);
        callback(state);
        if (subscribed && state.status === "action") {
          ipc.send(qualificationInputChannels.armed, inputWorkloadArmedRequestSchema.parse({
            leaseId: state.leaseId,
            sequenceId: state.sequenceId
          }));
        }
      };
      ipc.on(qualificationInputChannels.state, listener);
      return () => {
        if (!subscribed) return;
        subscribed = false;
        ipc.removeListener(qualificationInputChannels.state, listener);
        ipc.send(qualificationInputChannels.unsubscribe, {});
      };
    }
  };
  return Object.freeze(api);
}

export function exposeQualificationInputApi(
  profile: InterfaceBuildProfile,
  expose: (worldName: string, api: QualificationInputApi) => void,
  ipc: QualificationIpcRenderer
): boolean {
  if (profile !== "qualification") return false;
  expose("walltouchQualificationInput", createQualificationInputApi(ipc));
  return true;
}

export function createQualificationTrialsApi(ipc: Pick<QualificationIpcRenderer, "invoke">): QualificationTrialsApi {
  const api: QualificationTrialsApi = {
    publishAggregate: async (evidence) => {
      const request = touchTrialPublishRequestSchema.parse({ evidence });
      touchTrialPublishResultSchema.parse(await ipc.invoke(touchTrialIpcChannels.publish, request));
    }
  };
  return Object.freeze(api);
}

export function exposeQualificationTrialsApi(
  profile: InterfaceBuildProfile,
  expose: (worldName: string, api: QualificationTrialsApi) => void,
  ipc: Pick<QualificationIpcRenderer, "invoke">
): boolean {
  if (profile !== "qualification") return false;
  expose("walltouchQualificationTrials", createQualificationTrialsApi(ipc));
  return true;
}

exposeQualificationInputApi(buildProfile, contextBridge.exposeInMainWorld, ipcRenderer);
exposeQualificationTrialsApi(buildProfile, contextBridge.exposeInMainWorld, ipcRenderer);
