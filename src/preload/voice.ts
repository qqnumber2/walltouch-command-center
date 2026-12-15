import { routineRequest, routineState } from "../shared/alexaRoutines";
import { voiceRequestSchema, voiceStateSchema, type VoiceShellApi } from "../shared/voice";
export function createVoiceApi(invoke: (channel: string, payload: unknown) => Promise<unknown>, subscribe: (listener: (payload: unknown) => void) => () => void): VoiceShellApi {
  return {
    alexaRoutines: async request => routineState.parse(await invoke("voice:alexa", routineRequest.parse(request))),
    voice: async request => voiceStateSchema.parse(await invoke("voice:command", voiceRequestSchema.parse(request))),
    onVoiceState: listener => subscribe(payload => { const parsed = voiceStateSchema.safeParse(payload); if (parsed.success) listener(parsed.data); })
  };
}
