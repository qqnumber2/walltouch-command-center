import type { IpcMain } from "electron";
import { voiceRequestSchema, voiceStateSchema } from "../shared/voice";
import type { VoiceService } from "./voiceService";

export function registerVoiceIpc(options: { ipcMain: Pick<IpcMain, "handle" | "removeHandler">; trust: (event: Electron.IpcMainInvokeEvent) => void; service: VoiceService; openSettings: () => Promise<void>; installRuntime: () => Promise<void> }): () => void {
  options.ipcMain.handle("voice:command", async (event, ...args) => {
    options.trust(event);
    if (args.length !== 1) throw new Error("Voice requires one payload.");
    const request = voiceRequestSchema.parse(args[0]);
    if (request.action === "install") {
      await options.installRuntime();
      return voiceStateSchema.parse(options.service.getSnapshot());
    }
    if (request.action === "settings") { await options.openSettings(); return voiceStateSchema.parse(options.service.getSnapshot()); }
    return voiceStateSchema.parse(await options.service.run(request));
  });
  return () => { options.service.stop(); options.ipcMain.removeHandler("voice:command"); };
}
