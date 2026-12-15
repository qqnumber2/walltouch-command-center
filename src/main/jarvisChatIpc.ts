import type { IpcMain } from "electron";
import { jarvisChatRequestSchema, jarvisChatStateSchema } from "../shared/jarvisChat";
import type { JarvisChatService } from "./jarvisChatService";
export function registerJarvisChatIpc(options: { ipcMain: Pick<IpcMain, "handle" | "removeHandler">; trust: (event: Electron.IpcMainInvokeEvent) => void; service: JarvisChatService; requireSetupGesture: () => void; openOllamaInstaller: () => Promise<void> }): () => void {
  options.ipcMain.handle("jarvis-chat:command", async (event, ...args) => {
    options.trust(event);
    if (args.length !== 1) throw new Error("JARVIS requires one payload.");
    const request = jarvisChatRequestSchema.parse(args[0]);
    if (request.action === "setup" || request.action === "check-login" || request.action === "install-ollama" || request.action === "prepare-local") options.requireSetupGesture();
    if (request.action === "install-ollama") {
      await options.openOllamaInstaller();
      return jarvisChatStateSchema.parse({ ...options.service.getSnapshot(), message: "Install Ollama, start it, then return here to download the model." });
    }
    return jarvisChatStateSchema.parse(await options.service.run(request));
  });
  return () => { options.ipcMain.removeHandler("jarvis-chat:command"); };
}
