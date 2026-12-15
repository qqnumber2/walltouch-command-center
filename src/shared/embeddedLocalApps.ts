import { z } from "zod";

export const embeddedLocalAppIdSchema = z.enum(["trafficLab", "pokemon"]);
export type EmbeddedLocalAppId = z.infer<typeof embeddedLocalAppIdSchema>;

export const embeddedLocalBoundsSchema = z.strictObject({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().finite(),
  height: z.number().finite()
});

export const embeddedLocalViewportSchema = z.strictObject({
  moduleId: embeddedLocalAppIdSchema,
  bounds: embeddedLocalBoundsSchema.nullable(),
  dockTop: z.number().finite()
});
export type EmbeddedLocalViewport = z.infer<typeof embeddedLocalViewportSchema>;

export const embeddedLocalAppStatusSchema = z.strictObject({
  moduleId: embeddedLocalAppIdSchema,
  state: z.enum(["loading", "ready", "error"])
});
export type EmbeddedLocalAppStatus = z.infer<typeof embeddedLocalAppStatusSchema>;
