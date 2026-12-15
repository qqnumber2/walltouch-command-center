import type { RoutineRequest, RoutineState } from "./alexaRoutines";
import { z } from "zod";

export const voiceRequestSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["detect", "listen", "stop", "settings", "install"]) }),
  z.strictObject({ action: z.enum(["wake", "test-wake"]), chime: z.boolean().optional() }),
  z.strictObject({ action: z.literal("speak"), text: z.string().trim().min(1).max(1200), natural: z.boolean().optional(), voice: z.enum(["british", "george", "heart", "ryan", "alan"]).optional() })
]);
export type VoiceRequest = z.infer<typeof voiceRequestSchema>;
export const voiceStateSchema = z.strictObject({
  phase: z.enum(["idle", "starting", "wake", "listening", "transcribing", "speaking", "error"]),
  available: z.boolean(),
  inputReady: z.boolean().default(false),
  inputLevel: z.number().min(0).max(1).default(0),
  wakeMatched: z.boolean().optional(),
  wakePeak: z.number().min(0).max(1).optional(),
  signalQuality: z.enum(["silent", "quiet", "good", "clipping"]).optional(),
  inputName: z.string().max(200).default(""),
  voiceName: z.string().max(120).optional(),
  outputName: z.string().max(200).optional(),
  recognizer: z.string().max(150),
  transcript: z.string().max(2000),
  confidence: z.number().min(0).max(1),
  error: z.string().max(500)
});
export type VoiceState = z.infer<typeof voiceStateSchema>;
export const initialVoiceState: VoiceState = { phase: "idle", available: false, inputReady: false, inputLevel: 0, inputName: "", recognizer: "", transcript: "", confidence: 0, error: "" };
export interface VoiceShellApi {
  alexaRoutines?: (request: RoutineRequest) => Promise<RoutineState>;
  voice?: (request: VoiceRequest) => Promise<VoiceState>;
  onVoiceState?: (listener: (state: VoiceState) => void) => () => void;
}

export const voiceCommandExamples = ["What time is it", "What's the weather", "Refresh weather", "Open Spotify", "Open calendar", "Open tasks", "Open board", "Open settings", "Go home", "Pause music", "Play music", "Next song", "Previous song", "Turn all lights off", "Monitor blackout", "Stop listening"];
