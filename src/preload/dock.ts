import { contextBridge, ipcRenderer } from "electron";
import { buildIdentity } from "../shared/buildProfile";
import { chatGptDesktopLaunchResultSchema, wallTouchDockSnapshotSchema, type DockApi } from "../shared/contracts";
import { moduleIdSchema } from "../shared/navigation";
import {
  displayMetricsSnapshotSchema,
  interactionCancellationSchema,
  type DisplayMetricsSnapshot,
  type InteractionCancellation
} from "../shared/displayContracts";
import { wakeGenerationSchema, type WakeGeneration } from "../shared/wakeGuardContracts";

const api: DockApi = {
  navigate: (moduleId) => ipcRenderer.invoke("app:navigate", { moduleId: moduleIdSchema.parse(moduleId) }) as Promise<void>,
  launchChatGptDesktop: async () => chatGptDesktopLaunchResultSchema.parse(await ipcRenderer.invoke("applications:launch-chatgpt")),
  getSnapshot: async () => wallTouchDockSnapshotSchema.parse(await ipcRenderer.invoke("dock:get-snapshot", {})),
  getDisplayMetrics: async () => displayMetricsSnapshotSchema.parse(await ipcRenderer.invoke("display:get-metrics", {})),
  activity: () => ipcRenderer.send("app:activity", {}),
  onSnapshot: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, value: unknown): void => callback(wallTouchDockSnapshotSchema.parse(value));
    ipcRenderer.on("dock:snapshot", listener);
    return () => ipcRenderer.removeListener("dock:snapshot", listener);
  },
  onDisplayMetrics: (callback) => subscribeValidated<DisplayMetricsSnapshot>("display:metrics", displayMetricsSnapshotSchema.parse, callback),
  onInteractionCancellation: (callback) => subscribeValidated<InteractionCancellation>("interaction:cancel", interactionCancellationSchema.parse, callback),
  onWakeGeneration: (callback) => subscribeValidated<WakeGeneration>("interaction:wake-generation", wakeGenerationSchema.parse, callback),
  requestAudioFeedback: (event) => ipcRenderer.invoke("audio:semantic", { event }) as Promise<void>
};

contextBridge.exposeInMainWorld("wallTouchDock", api);
contextBridge.exposeInMainWorld("wallTouchBuild", buildIdentity);

function subscribeValidated<T>(channel: string, parse: (value: unknown) => T, callback: (value: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, value: unknown): void => callback(parse(value));
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}
