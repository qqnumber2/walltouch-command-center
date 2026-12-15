import { z } from "zod";

export const dipRectangleSchema = z.strictObject({
  x: z.number().int().finite(),
  y: z.number().int().finite(),
  width: z.number().int().positive().finite(),
  height: z.number().int().positive().finite()
});

export const displayMetricsSnapshotSchema = z.strictObject({
  displayId: z.number().finite(),
  scaleFactor: z.number().positive().finite(),
  workArea: dipRectangleSchema,
  layoutVersion: z.number().int().nonnegative().finite()
});

export type DisplayMetricsSnapshot = z.infer<typeof displayMetricsSnapshotSchema>;

export const interactionCancellationReasonSchema = z.enum(["lock", "suspend", "display-invalidated", "wake-generation"]);
export type InteractionCancellationReason = z.infer<typeof interactionCancellationReasonSchema>;

export const interactionCancellationSchema = z.strictObject({
  reason: interactionCancellationReasonSchema
});
export type InteractionCancellation = z.infer<typeof interactionCancellationSchema>;
