import { z } from "zod";
import { connectionStatusSchema, hueXyColorSchema, smartHomeSnapshotSchema, snapshotIdSchema, type SmartHomeSnapshot } from "./contracts";

export { hueXyColorSchema } from "./contracts";

export type HueConnectionState =
  | "unconfigured" | "discovering" | "link-button-required"
  | "pairing" | "connected" | "offline" | "error";

export interface HueBridgeCandidate {
  readonly id: string;
  readonly name: string;
  readonly address: string;
  readonly port: number;
}

export interface HueConnectionSnapshot {
  readonly state: HueConnectionState;
  readonly bridge: HueBridgeCandidate | null;
  readonly candidates: readonly HueBridgeCandidate[];
  readonly linkButtonDeadline: string | null;
  readonly message: string | null;
  readonly updatedAt: string | null;
}

export interface HueRuntimeSnapshot {
  readonly connection: HueConnectionSnapshot;
  readonly smartHome: SmartHomeSnapshot;
}

export const hueConnectionStateSchema = z.enum([
  "unconfigured",
  "discovering",
  "link-button-required",
  "pairing",
  "connected",
  "offline",
  "error"
]);

export const hueResourceIdSchema = snapshotIdSchema;

const hueBridgeAddressSchema = z.string().trim().min(1).max(253).superRefine((value, context) => {
  if (isHueBridgeAddress(value)) return;
  context.addIssue({ code: "custom", message: "Use a direct IPv4 or IPv6 bridge address." });
});

export const hueBridgeCandidateSchema = z.strictObject({
  id: hueResourceIdSchema,
  name: z.string().trim().min(1).max(160),
  address: hueBridgeAddressSchema,
  port: z.number().int().min(1).max(65_535)
});

const hueTimestampSchema = connectionStatusSchema.shape.updatedAt.unwrap();

export const hueConnectionSnapshotSchema = z.strictObject({
  state: hueConnectionStateSchema,
  bridge: hueBridgeCandidateSchema.nullable(),
  candidates: z.array(hueBridgeCandidateSchema).max(8),
  linkButtonDeadline: hueTimestampSchema.nullable(),
  message: z.string().trim().min(1).max(160).nullable(),
  updatedAt: hueTimestampSchema.nullable()
}).superRefine((snapshot, context) => {
  const candidateIds = new Set<string>();
  const endpoints = new Set<string>();
  for (const [index, candidate] of snapshot.candidates.entries()) {
    if (candidateIds.has(candidate.id)) {
      context.addIssue({ code: "custom", path: ["candidates", index, "id"], message: "Bridge candidates must have unique identities." });
    }
    candidateIds.add(candidate.id);

    const endpoint = `${candidate.address}:${candidate.port}`;
    if (endpoints.has(endpoint)) {
      context.addIssue({ code: "custom", path: ["candidates", index, "address"], message: "Bridge candidates must have unique endpoints." });
    }
    endpoints.add(endpoint);
  }

  if (snapshot.state === "link-button-required" && snapshot.linkButtonDeadline === null) {
    context.addIssue({ code: "custom", path: ["linkButtonDeadline"], message: "Link-button pairing requires a deadline." });
  }
  if (snapshot.state !== "link-button-required" && snapshot.linkButtonDeadline !== null) {
    context.addIssue({ code: "custom", path: ["linkButtonDeadline"], message: "Only link-button pairing states may publish a deadline." });
  }
});

export const hueRuntimeSnapshotSchema = z.strictObject({
  connection: hueConnectionSnapshotSchema,
  smartHome: smartHomeSnapshotSchema
});

export const hueDiscoverRequestSchema = z.strictObject({
  manualAddress: hueBridgeAddressSchema.optional()
});
export const huePairRequestSchema = z.strictObject({ bridgeId: hueResourceIdSchema });
export const hueRefreshRequestSchema = z.strictObject({});
export const hueDisconnectRequestSchema = z.strictObject({});

export const hueCommandSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("set-light"),
    lightId: hueResourceIdSchema,
    on: z.boolean().optional(),
    brightnessPercent: z.number().int().min(1).max(100).optional(),
    colorTemperatureMirek: z.number().int().min(153).max(500).optional(),
    color: hueXyColorSchema.optional()
  }).superRefine(requireOneHueLightMutation),
  z.strictObject({
    kind: z.literal("set-group"),
    groupId: hueResourceIdSchema,
    on: z.boolean().optional(),
    brightnessPercent: z.number().int().min(1).max(100).optional(),
    colorTemperatureMirek: z.number().int().min(153).max(500).optional(),
    color: hueXyColorSchema.optional()
  }).superRefine(requireOneHueGroupMutation),
  z.strictObject({
    kind: z.literal("apply-mood"),
    groupId: hueResourceIdSchema,
    lights: z.array(z.strictObject({
      lightId: hueResourceIdSchema,
      on: z.boolean().optional(),
      brightnessPercent: z.number().int().min(1).max(100).optional(),
      colorTemperatureMirek: z.number().int().min(153).max(500).optional(),
      color: hueXyColorSchema.optional()
    }).superRefine(requireOneHueLightMutation)).min(1).max(128)
  }).refine(command => new Set(command.lights.map(light => light.lightId)).size === command.lights.length, "Mood light targets must be unique."),
  z.strictObject({ kind: z.literal("activate-scene"), sceneId: hueResourceIdSchema }),
  z.strictObject({ kind: z.literal("all-off") })
]);

export const hueCommandRequestSchema = z.strictObject({ command: hueCommandSchema });

export const hueDiscoverResultSchema = hueRuntimeSnapshotSchema;
export const huePairResultSchema = hueRuntimeSnapshotSchema;
export const hueRefreshResultSchema = hueRuntimeSnapshotSchema;
export const hueDisconnectResultSchema = hueRuntimeSnapshotSchema;
export const hueCommandResultSchema = hueRuntimeSnapshotSchema;

export type HueDiscoverRequest = z.infer<typeof hueDiscoverRequestSchema>;
export type HuePairRequest = z.infer<typeof huePairRequestSchema>;
export type HueRefreshRequest = z.infer<typeof hueRefreshRequestSchema>;
export type HueDisconnectRequest = z.infer<typeof hueDisconnectRequestSchema>;
export type HueCommand = z.infer<typeof hueCommandSchema>;

export interface HueShellApi {
  getHueConnection(): Promise<HueRuntimeSnapshot>;
  discoverHueBridges(request?: HueDiscoverRequest): Promise<HueRuntimeSnapshot>;
  pairHueBridge(request: HuePairRequest): Promise<HueRuntimeSnapshot>;
  disconnectHue(): Promise<HueRuntimeSnapshot>;
  refreshHue(): Promise<HueRuntimeSnapshot>;
  sendHueCommand(command: HueCommand): Promise<HueRuntimeSnapshot>;
}

function requireOneHueLightMutation(
  command: { readonly on?: boolean; readonly brightnessPercent?: number; readonly colorTemperatureMirek?: number; readonly color?: { readonly x: number; readonly y: number } },
  context: z.RefinementCtx
): void {
  if (command.on !== undefined || command.brightnessPercent !== undefined || command.colorTemperatureMirek !== undefined || command.color !== undefined) return;
  context.addIssue({ code: "custom", message: "Set-light commands require at least one mutation." });
}

function requireOneHueGroupMutation(
  command: { readonly on?: boolean; readonly brightnessPercent?: number; readonly colorTemperatureMirek?: number; readonly color?: { readonly x: number; readonly y: number } },
  context: z.RefinementCtx
): void {
  if (command.on !== undefined || command.brightnessPercent !== undefined || command.colorTemperatureMirek !== undefined || command.color !== undefined) return;
  context.addIssue({ code: "custom", message: "Set-group commands require at least one mutation." });
}

function isHueBridgeAddress(value: string): boolean {
  const normalized = value.startsWith("[") && value.endsWith("]") ? value.slice(1, -1) : value;
  if (!normalized || /[/?#@]/.test(normalized)) return false;
  return isIpv4Address(normalized) || isIpv6Address(normalized);
}

function isIpv4Address(value: string): boolean {
  const octets = value.split(".");
  return octets.length === 4 && octets.every((octet) => /^\d{1,3}$/.test(octet) && Number(octet) <= 255);
}

function isIpv6Address(value: string): boolean {
  if (!value.includes(":")) return false;
  const halves = value.split("::");
  if (halves.length > 2) return false;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const groups = [...left, ...right];
  if (groups.some((group) => !/^[0-9a-fA-F]{1,4}$/.test(group))) return false;
  return halves.length === 2 ? groups.length < 8 : groups.length === 8;
}
