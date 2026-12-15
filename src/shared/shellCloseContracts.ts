import { z } from "zod";

export const shellCloseRequestSchema = z.object({ requestId: z.string().min(1).max(100) }).strict();
export const shellCloseReadinessSchema = z.object({ ready: z.boolean() }).strict();
export const shellCloseResultSchema = shellCloseRequestSchema.extend({ saved: z.boolean() });
export const shellCloseCancellationSchema = shellCloseRequestSchema.extend({ reason: z.enum(["save-failed", "timeout", "renderer-unavailable"]) });
export type ShellCloseRequest = z.infer<typeof shellCloseRequestSchema>;
export type ShellCloseResult = z.infer<typeof shellCloseResultSchema>;
export type ShellCloseCancellation = z.infer<typeof shellCloseCancellationSchema>;

export interface ShellCloseApi {
  onCloseRequested(callback: (request: ShellCloseRequest) => void): () => void;
  onCloseCancelled(callback: (cancellation: ShellCloseCancellation) => void): () => void;
  respondToCloseRequest(result: ShellCloseResult): void;
}
