import { askAiConfigureKeySchema, askAiSendRequestSchema, askAiSnapshotSchema, type AskAiShellApi } from "../shared/askAi";

export function createAskAiApi(invoke: (channel: string, payload: unknown) => Promise<unknown>): AskAiShellApi {
  return {
    getAskAi: async () => askAiSnapshotSchema.parse(await invoke("ask-ai:get", {})),
    sendAskAi: async (request) => askAiSnapshotSchema.parse(await invoke("ask-ai:send", askAiSendRequestSchema.parse(request))),
    configureAskAiKey: async (key) => {
      const request = askAiConfigureKeySchema.safeParse({ key });
      if (!request.success) throw new Error("Enter a valid API key.");
      return askAiSnapshotSchema.parse(await invoke("ask-ai:key", request.data));
    },
    openAskAiSetup: async () => { await invoke("ask-ai:setup", {}); }
  };
}
