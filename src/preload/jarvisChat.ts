import { jarvisChatRequestSchema, jarvisChatStateSchema, type JarvisChatApi } from "../shared/jarvisChat";
export function createJarvisChatApi(invoke: (channel: string, payload: unknown) => Promise<unknown>, subscribe: (listener: (payload: unknown) => void) => () => void): JarvisChatApi {
  return {
    jarvisChat: async request => jarvisChatStateSchema.parse(await invoke("jarvis-chat:command", jarvisChatRequestSchema.parse(request))),
    onJarvisChatState: listener => subscribe(payload => { const result = jarvisChatStateSchema.safeParse(payload); if (result.success) listener(result.data); })
  };
}
