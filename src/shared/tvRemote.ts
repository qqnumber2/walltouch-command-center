import { z } from "zod";
import type { TvSharingApi } from "./tvSharing";

export const tvKeySchema = z.enum([
  "KEY_VOLUP", "KEY_VOLDOWN", "KEY_MUTE", "KEY_UP", "KEY_DOWN", "KEY_LEFT",
  "KEY_RIGHT", "KEY_ENTER", "KEY_RETURN", "KEY_HOME", "KEY_SOURCE",
  "KEY_PLAY", "KEY_PAUSE", "KEY_POWEROFF"
]);
export type TvKey = z.infer<typeof tvKeySchema>;
export const tvStatusSchema = z.strictObject({
  online: z.boolean(), connected: z.boolean(), name: z.string().optional()
});
export type TvStatus = z.infer<typeof tvStatusSchema>;
export interface TvRemoteApi {
  sharing?: TvSharingApi;
  getTvStatus(): Promise<TvStatus>;
  connectTvRemote(): Promise<TvStatus>;
  sendTvKey(key: TvKey): Promise<void>;
  mirrorDisplay(): Promise<void>;
}
