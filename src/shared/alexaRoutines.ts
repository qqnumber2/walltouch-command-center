import { z } from "zod";

export const spokenRoutineName = (name: string) => name.toLowerCase().replace(/['’]/g, "").replace(/[-\s]+/g, " ").trim();
export const routineName = z.string().trim().min(1).max(80).regex(/^[\p{L}\p{N}][\p{L}\p{N} '-]*$/u);
const mapping = z.strictObject({ name: routineName, device: z.string().trim().regex(/^[\w-]{1,160}$/) });
const mappings = z.array(mapping).min(1).max(40).refine(items => new Set(items.map(item => spokenRoutineName(item.name))).size === items.length, "Give each routine a unique spoken name.");
const token = z.string().trim().min(1).max(2048).regex(/^\S+$/);
export const routineConfig = z.strictObject({ token, routines: mappings });
export const routineRequest = z.discriminatedUnion("action", [
  z.strictObject({ action: z.enum(["get", "forget"]) }),
  z.strictObject({ action: z.literal("save"), token: token.optional(), routines: mappings }),
  z.strictObject({ action: z.literal("run"), name: routineName })
]);
export const routineState = z.strictObject({ configured: z.boolean(), routines: z.array(mapping), message: z.string().max(300) });
export type RoutineRequest = z.infer<typeof routineRequest>;
export type RoutineState = z.infer<typeof routineState>;
