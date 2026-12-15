import { contextBridge, ipcRenderer } from "electron";
import type { AudioApi } from "../shared/contracts";
import { audioHostCommandSchema, audioHostStatusSchema } from "../shared/audioContracts";

const api: AudioApi = {
  onAudioCommand: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, value: unknown): void => callback(audioHostCommandSchema.parse(value));
    ipcRenderer.on("audio:command", listener);
    return () => ipcRenderer.removeListener("audio:command", listener);
  },
  reportStatus: (status) => ipcRenderer.send("audio:status", audioHostStatusSchema.parse(status))
};

contextBridge.exposeInMainWorld("wallTouchAudio", api);
