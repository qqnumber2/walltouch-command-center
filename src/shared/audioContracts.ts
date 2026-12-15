import { z } from "zod";

export const audioEventSchema = z.enum(["commit", "failure", "swipe"]);
export type AudioEvent = z.infer<typeof audioEventSchema>;

export const audioRequestSchema = z.strictObject({ event: audioEventSchema });
export type AudioRequest = z.infer<typeof audioRequestSchema>;

export const audioClearReasonSchema = z.enum([
  "lock",
  "suspend",
  "blur",
  "shield",
  "audio-context-resume",
  "host-reset"
]);
export type AudioClearReason = z.infer<typeof audioClearReasonSchema>;

export const audioHostCommandSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("play"), event: audioEventSchema }),
  z.strictObject({ type: z.literal("clear"), reason: audioClearReasonSchema })
]);
export type AudioHostCommand = z.infer<typeof audioHostCommandSchema>;

export const audioHostStatusSchema = z.strictObject({ status: z.enum(["ready", "failed"]) });
export type AudioHostStatus = z.infer<typeof audioHostStatusSchema>;
