import { z } from "zod";

export const wakeGenerationSchema = z.strictObject({
  generation: z.number().int().safe().nonnegative(),
  mode: z.enum(["clear", "consume-next", "block"])
});

export type WakeGeneration = z.infer<typeof wakeGenerationSchema>;
