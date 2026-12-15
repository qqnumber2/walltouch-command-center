import type { IpcMain } from "electron";
import type { ZodType } from "zod";
import { z } from "zod";
import { askAiConfigureKeySchema, askAiNoPayloadSchema, askAiSendRequestSchema, askAiSnapshotSchema } from "../shared/askAi";
import type { AskAiService } from "./askAiService";

export const askAiChannels = ["ask-ai:get", "ask-ai:send", "ask-ai:key", "ask-ai:setup"] as const;
export type AskAiIpcChannel = typeof askAiChannels[number];
interface Dependencies {
  ipcMain: Pick<IpcMain, "handle" | "removeHandler">;
  trust: (event: { readonly sender: { readonly id: number } }, channel: AskAiIpcChannel) => void;
  service: AskAiService;
  openSetup: () => Promise<void>;
}
export function registerAskAiIpc({ ipcMain, trust, service, openSetup }: Dependencies): () => void {
  function register<Request, Result>(channel: AskAiIpcChannel, requestSchema: ZodType<Request>, operation: (request: Request) => Promise<Result>, resultSchema: ZodType<Result>): void {
    ipcMain.handle(channel, async (event, ...args) => {
      trust(event, channel);
      if (args.length !== 1) throw new Error("Ask AI requires exactly one payload envelope.");
      const request = requestSchema.safeParse(args[0]);
      // Never include invalid key payloads in an IPC error.
      if (!request.success) throw new Error("Invalid Ask AI request.");
      return resultSchema.parse(await operation(request.data));
    });
  }
  register("ask-ai:get", askAiNoPayloadSchema, () => service.getSnapshot(), askAiSnapshotSchema);
  register("ask-ai:send", askAiSendRequestSchema, (request) => service.send(request), askAiSnapshotSchema);
  register("ask-ai:key", askAiConfigureKeySchema, ({ key }) => service.configureKey(key), askAiSnapshotSchema);
  register("ask-ai:setup", askAiNoPayloadSchema, () => openSetup(), z.void());
  return () => { for (const channel of askAiChannels) ipcMain.removeHandler(channel); };
}
