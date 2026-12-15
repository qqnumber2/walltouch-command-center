import { z } from "zod";

export const tvShareRequestSchema = z.strictObject({ sourceId: z.string().min(1).max(200), fit: z.enum(["contain", "cover"]) });
export type TvShareRequest = z.infer<typeof tvShareRequestSchema>;
export const tvShareSourceSchema = z.strictObject({ id: z.string(), name: z.string(), kind: z.enum(["screen", "window"]) });
export type TvShareSource = z.infer<typeof tvShareSourceSchema>;
export const tvShareStatusSchema = z.strictObject({ state: z.enum(["idle", "connecting", "sharing", "error"]), sourceName: z.string().optional(), message: z.string().optional() });
export type TvShareStatus = z.infer<typeof tvShareStatusSchema>;
export interface TvSharingApi {
  listSources(): Promise<TvShareSource[]>;
  getStatus(): Promise<TvShareStatus>;
  start(request: TvShareRequest): Promise<TvShareStatus>;
  stop(): Promise<TvShareStatus>;
}
