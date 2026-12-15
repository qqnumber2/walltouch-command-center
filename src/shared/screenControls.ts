import { z } from "zod";

export const screenBrightnessSchema = z.object({
  mode: z.enum(["hardware", "software"]),
  percent: z.number().int().min(10).max(100),
  description: z.string()
});
export type ScreenBrightness = z.infer<typeof screenBrightnessSchema>;
export const screenBrightnessRequestSchema = z.object({ percent: z.number().int().min(10).max(100) }).strict();
