import { z } from "zod";
import type { InterfaceBuildProfile } from "./buildProfile";

export const qualificationRoutes = ["qualification-input", "qualification-touch"] as const;
export const qualificationRouteSchema = z.enum(qualificationRoutes);
export type QualificationRoute = z.infer<typeof qualificationRouteSchema>;

const launchPrefix = "--walltouch-qualification-route=";

export function qualificationLaunchArgument(route: QualificationRoute): string {
  return `${launchPrefix}${qualificationRouteSchema.parse(route)}`;
}

function parseClosedRoute(value: string): QualificationRoute {
  const parsed = qualificationRouteSchema.safeParse(value);
  if (!parsed.success) throw new Error("Unknown qualification route.");
  return parsed.data;
}

export function parseQualificationLaunchRoute(
  profile: InterfaceBuildProfile,
  argv: readonly string[]
): QualificationRoute | null {
  const values = argv.filter((argument) => argument.startsWith(launchPrefix));
  if (values.length === 0) return null;
  if (profile !== "qualification") throw new Error("Qualification routes require the qualification profile.");
  if (values.length !== 1) throw new Error("Exactly one qualification route may be active.");
  return parseClosedRoute(values[0]!.slice(launchPrefix.length));
}

export function parseQualificationRendererRoute(
  profile: InterfaceBuildProfile,
  search: string
): QualificationRoute | null {
  const values = new URLSearchParams(search).getAll("qualificationRoute");
  if (values.length === 0) return null;
  if (profile !== "qualification") throw new Error("Qualification routes require the qualification profile.");
  if (values.length !== 1) throw new Error("Exactly one qualification route may be active.");
  return parseClosedRoute(values[0]!);
}
