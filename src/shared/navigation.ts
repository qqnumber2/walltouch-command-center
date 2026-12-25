import { z } from "zod";

export const primaryDestinationIds = ["today", "home-control", "media", "remote", "board", "apps"] as const;
export const detailRouteIds = [
  "calendar",
  "tasks",
  "news",
  "photos",
  "recipes",
  "cocktails",
  "chatgpt",
  "edge",
  "trafficLab",
  "pokemon",
  "fruitNinja",
  "dj",
  "robinhood",
  "settings"
] as const;
export const moduleIds = [...primaryDestinationIds, ...detailRouteIds] as const;

export const primaryDestinationIdSchema = z.enum(primaryDestinationIds);
export const moduleIdSchema = z.enum(moduleIds);
export type PrimaryDestinationId = z.infer<typeof primaryDestinationIdSchema>;
export type ModuleId = z.infer<typeof moduleIdSchema>;

export const legacyNavigationRequestSchema = z.strictObject({
  moduleId: z.union([moduleIdSchema, z.literal("home")])
}).transform(({ moduleId }) => ({ moduleId: moduleId === "home" ? "today" as const : moduleId }));

export function normalizeLegacyRoute(value: unknown): ModuleId {
  return legacyNavigationRequestSchema.parse({ moduleId: value }).moduleId;
}
