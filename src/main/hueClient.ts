import { z } from "zod";
import { createHash } from "node:crypto";
import { hueScenePalette } from "./hueScenePalette";
import { smartHomeSnapshotSchema, type SmartHomeSnapshot } from "../shared/contracts";
import { hueCommandSchema, type HueCommand } from "../shared/hue";
import type { HueCredentials } from "./hueStore";
import type { HuePeerIdentity, HueTransport } from "./hueTransport";

const resourceIdSchema = z.string().trim().min(1).max(128);
const resourceReferenceSchema = z.looseObject({
  rid: resourceIdSchema,
  rtype: z.string().trim().min(1).max(64)
});
const resourceBase = {
  id: resourceIdSchema,
  type: z.string().trim().min(1).max(64)
};
const deviceResourceSchema = z.looseObject({
  ...resourceBase,
  type: z.literal("device"),
  metadata: z.looseObject({ name: z.string().trim().min(1).max(120) }),
  services: z.array(resourceReferenceSchema).max(64)
});
const bridgeResourceSchema = z.looseObject({
  ...resourceBase,
  type: z.literal("bridge"),
  owner: resourceReferenceSchema
});
const connectivityResourceSchema = z.looseObject({
  ...resourceBase,
  type: z.literal("zigbee_connectivity"),
  owner: resourceReferenceSchema,
  status: z.enum(["connected", "disconnected", "connectivity_issue", "unidirectional_incoming"])
});
const lightResourceSchema = z.looseObject({
  ...resourceBase,
  type: z.literal("light"),
  owner: resourceReferenceSchema,
  on: z.looseObject({ on: z.boolean() }),
  dimming: z.looseObject({ brightness: z.number().finite().min(0).max(100) }),
  color_temperature: z.looseObject({
    mirek: z.number().int().min(153).max(500).nullable(),
    mirek_valid: z.boolean(),
    mirek_schema: z.looseObject({
      mirek_minimum: z.number().int().min(153).max(500),
      mirek_maximum: z.number().int().min(153).max(500)
    })
  }).optional(),
  color: z.looseObject({
    xy: z.looseObject({
      x: z.number().finite().min(0).max(1),
      y: z.number().finite().min(0).max(1)
    }).refine((color) => color.x + color.y <= 1)
  }).optional()
});
const groupResourceShape = {
  ...resourceBase,
  metadata: z.looseObject({ name: z.string().trim().min(1).max(120) }),
  children: z.array(resourceReferenceSchema).max(128),
  services: z.array(resourceReferenceSchema).max(64)
};
const roomResourceSchema = z.looseObject({ ...groupResourceShape, type: z.literal("room") });
const zoneResourceSchema = z.looseObject({ ...groupResourceShape, type: z.literal("zone") });
const groupedLightResourceSchema = z.looseObject({
  ...resourceBase,
  type: z.literal("grouped_light"),
  owner: resourceReferenceSchema,
  on: z.looseObject({ on: z.boolean() }),
  dimming: z.looseObject({ brightness: z.number().finite().min(0).max(100) })
});
const sceneResourceSchema = z.looseObject({
  ...resourceBase,
  type: z.literal("scene"),
  metadata: z.looseObject({ name: z.string().trim().min(1).max(120) }),
  group: resourceReferenceSchema
});
const hueResourceSchema = z.discriminatedUnion("type", [
  bridgeResourceSchema,
  deviceResourceSchema,
  connectivityResourceSchema,
  lightResourceSchema,
  roomResourceSchema,
  zoneResourceSchema,
  groupedLightResourceSchema,
  sceneResourceSchema
]);
const resourceEnvelopeSchema = z.looseObject({
  errors: z.array(z.unknown()),
  data: z.array(z.unknown()).max(2_048)
});
const commandResponseSchema = z.looseObject({
  errors: z.array(z.unknown()),
  data: z.array(z.unknown()).optional()
});
const pairingEntrySchema = z.union([
  z.object({
    success: z.looseObject({
      username: z.string().min(1).max(16_384),
      clientkey: z.string().min(1).max(16_384).optional()
    })
  }),
  z.object({
    error: z.looseObject({
      type: z.number().int().nonnegative(),
      description: z.string().max(1_024)
    })
  })
]);
const pairingResponseSchema = z.array(pairingEntrySchema).min(1).max(16);
const eventResourceSchema = z.looseObject({
  id: resourceIdSchema,
  type: z.string().trim().min(1).max(64)
});
const eventEnvelopeSchema = z.looseObject({
  type: z.enum(["add", "update", "delete"]),
  data: z.array(eventResourceSchema).max(2_048)
});
const eventPayloadSchema = z.array(eventEnvelopeSchema).max(256);
const preparedCommandSchema = z.strictObject({
  targetId: resourceIdSchema,
  rateClass: z.enum(["light", "group", "scene", "mood"]),
  minimumIntervalMs: z.number().int().nonnegative(),
  path: z.string().min(1).max(512),
  body: z.record(z.string(), z.unknown())
});
const onCommandSchema = z.strictObject({ on: z.boolean() });
const dimmingCommandSchema = z.strictObject({ brightness: z.number().int().min(1).max(100) });
const lightCommandBodySchema = z.strictObject({
  on: onCommandSchema.optional(),
  dimming: dimmingCommandSchema.optional(),
  color_temperature: z.strictObject({ mirek: z.number().int().min(153).max(500) }).optional(),
  color: z.strictObject({
    xy: z.strictObject({
      x: z.number().finite().min(0).max(1),
      y: z.number().finite().min(0).max(1)
    }).refine((color) => color.x + color.y <= 1)
  }).optional()
}).refine((body) => Object.values(body).some((value) => value !== undefined));
const groupCommandBodySchema = lightCommandBodySchema;
const moodCommandBodySchema = z.strictObject({ actions: z.array(z.strictObject({
  target: z.strictObject({ rid: resourceIdSchema, rtype: z.literal("light") }),
  action: lightCommandBodySchema
})).min(1).max(128) });
const sceneCommandBodySchema = z.strictObject({ recall: z.strictObject({ action: z.literal("active") }) });

type HueResource = z.infer<typeof hueResourceSchema>;

interface HueClientRetryOptions {
  readonly transport: HueTransport;
  readonly reconnectDelaysMs?: readonly number[];
  readonly wait?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

export type HueClientOptions = HueClientRetryOptions & (
  | { readonly bridge: HuePeerIdentity; readonly applicationKey?: string }
  | { readonly credentials: HueCredentials }
);

export type HueEventProperty = "on" | "brightnessPercent" | "colorTemperatureMirek" | "color";

export interface HueEventChange {
  readonly targetKind: "light" | "group";
  readonly targetId: string;
  readonly properties: readonly HueEventProperty[];
}

export interface HueSubscription {
  readonly signal: AbortSignal;
  readonly onSnapshot: (snapshot: SmartHomeSnapshot, changes?: readonly HueEventChange[]) => void;
}

export type HueCommandRateClass = "light" | "group" | "scene" | "mood";

export interface HuePreparedCommand {
  readonly targetId: string;
  readonly rateClass: HueCommandRateClass;
  readonly minimumIntervalMs: number;
  readonly path: string;
  readonly body: Readonly<Record<string, unknown>>;
}

export type HuePairResult =
  | { readonly status: "paired"; readonly applicationKey: string; readonly clientKey?: string }
  | { readonly status: "link-button-required" };

export type HueClientErrorCode = "api-errors" | "pairing-failed" | "not-paired" | "resource-not-found" | "invalid-command" | "stream-reconnect-exhausted";

export class HueClientError extends Error {
  constructor(
    readonly code: HueClientErrorCode,
    message: string,
    readonly errors: readonly unknown[] = []
  ) {
    super(message);
    this.name = "HueClientError";
  }
}

/** Stateful CLIP v2 resource projection for one pinned Hue bridge. */
export class HueClient {
  private readonly resources = new Map<string, HueResource>();
  private readonly bridge: HuePeerIdentity;
  private readonly applicationKey: string | undefined;
  private readonly uncertainMoodCreations = new Set<string>();

  constructor(private readonly options: HueClientOptions) {
    if ("credentials" in options) {
      this.bridge = {
        bridgeId: options.credentials.bridgeId,
        address: options.credentials.address,
        port: options.credentials.port,
        certificateFingerprint256: options.credentials.certificateFingerprint256
      };
      this.applicationKey = options.credentials.applicationKey;
    } else {
      this.bridge = options.bridge;
      this.applicationKey = options.applicationKey;
    }
  }

  async pair(signal: AbortSignal): Promise<HuePairResult> {
    const raw = await this.options.transport.request<unknown>({
      bridge: this.bridge,
      method: "POST",
      path: "/api",
      body: { devicetype: "walltouch#command-center", generateclientkey: true },
      signal
    });
    const parsed = pairingResponseSchema.safeParse(raw);
    if (!parsed.success) {
      throw new HueClientError("pairing-failed", "Hue bridge returned an invalid pairing response.");
    }
    const failures = parsed.data.flatMap((entry) => "error" in entry ? [entry.error] : []);
    if (failures.some((error) => error.type === 101)) return { status: "link-button-required" };
    if (failures.length > 0) {
      throw new HueClientError("pairing-failed", "Hue bridge rejected pairing.", failures);
    }
    const success = parsed.data.find((entry): entry is Extract<(typeof parsed.data)[number], { success: unknown }> => "success" in entry);
    if (!success) throw new HueClientError("pairing-failed", "Hue bridge pairing response did not contain credentials.");
    return {
      status: "paired",
      applicationKey: success.success.username,
      ...(success.success.clientkey === undefined ? {} : { clientKey: success.success.clientkey })
    };
  }

  async readSnapshot(signal: AbortSignal): Promise<SmartHomeSnapshot> {
    const applicationKey = this.requireApplicationKey();
    const raw = await this.options.transport.request<unknown>({
      bridge: this.bridge,
      method: "GET",
      path: "/clip/v2/resource",
      applicationKey,
      signal
    });
    const envelope = resourceEnvelopeSchema.parse(raw);
    if (envelope.errors.length > 0) {
      throw new HueClientError("api-errors", "Hue bridge returned one or more resource errors.", envelope.errors);
    }
    // An authoritative refresh resolves an earlier uncertain create.
    // The next mood still performs a fresh scene listing before considering POST.
    this.uncertainMoodCreations.clear();
    this.resources.clear();
    for (const candidate of envelope.data) {
      const parsed = hueResourceSchema.safeParse(candidate);
      if (parsed.success) this.resources.set(parsed.data.id, parsed.data);
    }
    return this.project();
  }

  prepareCommand(rawCommand: HueCommand): readonly HuePreparedCommand[] {
    const command = hueCommandSchema.parse(rawCommand);
    if (command.kind === "apply-mood") {
      const actions = command.lights.map(light => ({ target: { rid: light.lightId, rtype: "light" as const }, action: mutationBody({ ...light, kind: "set-light" }) }));
      this.validateMoodMembers(command.groupId, actions);
      return [preparedCommand(command.groupId, "mood", 1_000, "/clip/v2/resource/scene", { actions })];
    }
    if (command.kind === "set-light") {
      const light = this.requireResource(command.lightId, "light");
      if (!this.hasValidOwner(light, "device")) {
        throw new HueClientError("resource-not-found", `Hue light ${command.lightId} has no valid device owner.`);
      }
      return [preparedCommand(
        command.lightId,
        "light",
        100,
        `/clip/v2/resource/light/${command.lightId}`,
        mutationBody(command)
      )];
    }
    if (command.kind === "set-group") {
      const group = this.requireGroup(command.groupId);
      const groupedLight = this.groupedLightFor(group);
      if (!groupedLight) {
        throw new HueClientError("resource-not-found", `Hue group ${command.groupId} has no grouped-light service.`);
      }
      const groupedLightId = groupedLight.id;
      return [preparedCommand(
        groupedLightId,
        "group",
        1_000,
        `/clip/v2/resource/grouped_light/${groupedLightId}`,
        mutationBody(command)
      )];
    }
    if (command.kind === "activate-scene") {
      this.requireResource(command.sceneId, "scene");
      return [preparedCommand(
        command.sceneId,
        "scene",
        0,
        `/clip/v2/resource/scene/${command.sceneId}`,
        { recall: { action: "active" } }
      )];
    }
    const snapshot = this.project();
    // Only validated room endpoints cover their member lights. Everything
    // else needs its own write, including zone-only and unassigned lights.
    const controllableRooms = snapshot.rooms.filter((room) => room.groupedLightId !== undefined);
    const coveredLightIds = new Set(controllableRooms.flatMap((room) => room.lightIds));
    const groupedLightIds = [...new Set(controllableRooms.map((room) => room.groupedLightId!))].sort();
    const groupCommands = groupedLightIds.map((groupedLightId) => preparedCommand(
      groupedLightId,
      "group",
      1_000,
      `/clip/v2/resource/grouped_light/${groupedLightId}`,
      { on: { on: false } }
    ));
    const lightCommands = snapshot.lights
      .filter((light) => !coveredLightIds.has(light.id))
      .map((light) => preparedCommand(
        light.id,
        "light",
        100,
        `/clip/v2/resource/light/${light.id}`,
        { on: { on: false } }
      ));
    return [...groupCommands, ...lightCommands];
  }

  async sendCommand(command: HuePreparedCommand, signal: AbortSignal): Promise<void> {
    const validated = validatePreparedCommand(command, this.resources);
    if (validated.rateClass === "mood") {
      await this.sendMood(validated, signal);
      return;
    }
    const raw = await this.options.transport.request<unknown>({
      bridge: this.bridge,
      method: "PUT",
      path: validated.path,
      applicationKey: this.requireApplicationKey(),
      body: validated.body,
      signal
    });
    const response = commandResponseSchema.parse(raw);
    if (response.errors.length > 0) {
      throw new HueClientError("api-errors", "Hue bridge returned one or more command errors.", response.errors);
    }
  }

  private validateMoodMembers(groupId: string, actions: readonly { target: { rid: string } }[]): void {
    this.requireGroup(groupId);
    const snapshot = this.project();
    const group = [...snapshot.rooms, ...snapshot.zones].find(candidate => candidate.id === groupId);
    const targets = actions.map(action => action.target.rid);
    if (!group || new Set(targets).size !== targets.length || targets.some(id => !group.lightIds.includes(id))) {
      throw new HueClientError("invalid-command", "Mood targets must be unique members of the selected Hue group.");
    }
  }

  /** The command queue holds one slot through staging and recall. Staging never
   * changes bulbs; the bridge applies every action together on the final recall.
   * Reuse is identified by group and an app-scoped marker, never a scene name.
   * Schema reference: openhue/openhue-api src/scene/schemas (CLIP v2).
   */
  private async sendMood(command: HuePreparedCommand, signal: AbortSignal): Promise<void> {
    const { actions: requestedActions } = moodCommandBodySchema.parse(command.body);
    this.validateMoodMembers(command.targetId, requestedActions);
    const group = this.requireGroup(command.targetId);
    const marker = `wtm1${createHash("sha256").update(`${this.bridge.bridgeId}\0${this.requireApplicationKey()}`).digest("hex").slice(0, 12)}`;
    const request = async (method: "GET" | "POST" | "PUT", path: string, body?: unknown): Promise<unknown> => {
      if (signal.aborted) throw signal.reason;
      const response = await this.options.transport.request<unknown>({ bridge: this.bridge, applicationKey: this.requireApplicationKey(), method, path, ...(body === undefined ? {} : { body }), signal });
      const parsed = commandResponseSchema.parse(response);
      if (parsed.errors.length) throw new HueClientError("api-errors", "Hue could not prepare or recall the mood.", parsed.errors);
      return response;
    };
    // Read before every staging write: handles restart, external deletion and
    // uncertain create responses without ever borrowing a similarly named scene.
    const listed = resourceEnvelopeSchema.parse(await request("GET", "/clip/v2/resource/scene"));
    const scenes = z.array(sceneResourceSchema).max(2_048).parse(listed.data);
    this.validateMoodMembers(command.targetId, requestedActions);
    // Hue requires an action for every group member, even offline bulbs. Empty
    // actions are also rejected. Preserve skipped members' latest known power
    // state without assigning them the mood's brightness or color.
    const snapshot = this.project();
    const members = [...snapshot.rooms, ...snapshot.zones].find(candidate => candidate.id === group.id)!.lightIds;
    const requestedIds = new Set(requestedActions.map(action => action.target.rid));
    const actions = [...requestedActions, ...members.filter(id => !requestedIds.has(id)).map(id => ({
      target: { rid: id, rtype: "light" as const },
      action: { on: { on: this.requireResource(id, "light").on.on } }
    }))];
    const matches = scenes.filter(scene => scene.metadata.appdata === marker && scene.group.rid === group.id && scene.group.rtype === group.type);
    if (matches.length > 1) throw new HueClientError("invalid-command", "Multiple WallTouch mood scenes exist for this group. Remove the duplicate in Hue before applying again.");
    let sceneId = matches[0]?.id;
    if (sceneId) {
      this.uncertainMoodCreations.delete(group.id);
      await request("PUT", `/clip/v2/resource/scene/${sceneId}`, { actions });
    } else {
      if (this.uncertainMoodCreations.has(group.id)) throw new HueClientError("invalid-command", "Could not confirm the previous mood scene creation. Refresh Hue before trying again.");
      if (scenes.filter(scene => typeof scene.metadata.appdata === "string" && /^wtm1[0-9a-f]{12}$/.test(scene.metadata.appdata)).length >= 32) {
        throw new HueClientError("invalid-command", "The WallTouch mood scene limit was reached. Remove an unused WallTouch mood scene in Hue first.");
      }
      this.uncertainMoodCreations.add(group.id);
      try {
        const created = resourceEnvelopeSchema.parse(await request("POST", "/clip/v2/resource/scene", { metadata: { name: "WallTouch mood", appdata: marker }, group: { rid: group.id, rtype: group.type }, actions }));
        const ids = created.data.flatMap(value => { const parsed = resourceReferenceSchema.safeParse(value); return parsed.success && parsed.data.rtype === "scene" ? [parsed.data.rid] : []; });
        if (ids.length !== 1) throw new HueClientError("invalid-command", "Could not confirm the new mood scene identity. Refresh Hue before trying again.");
        sceneId = ids[0]!;
        this.uncertainMoodCreations.delete(group.id);
      } catch (error) {
        // A concurrent provider refresh may have cleared the original marker
        // while POST was outstanding. Its eventual failure restores uncertainty.
        this.uncertainMoodCreations.add(group.id);
        throw error;
      }
    }
    if (signal.aborted) throw signal.reason;
    this.validateMoodMembers(command.targetId, actions);
    await request("PUT", `/clip/v2/resource/scene/${sceneId}`, { recall: { action: "active" } });
  }

  applyEvent(rawPayload: unknown): SmartHomeSnapshot {
    return this.applyEventUpdate(rawPayload).snapshot;
  }

  private applyEventUpdate(rawPayload: unknown): { readonly snapshot: SmartHomeSnapshot; readonly changes: readonly HueEventChange[] } {
    const payload = eventPayloadSchema.parse(rawPayload);
    const touched = new Map<string, { readonly targetKind: "light" | "group"; readonly targetId: string; readonly properties: Set<HueEventProperty> }>();
    for (const event of payload) {
      for (const candidate of event.data) {
        if (event.type === "delete") {
          const current = this.resources.get(candidate.id);
          this.resources.delete(candidate.id);
          if (current) recordEventChange(touched, current, candidate, true);
          continue;
        }
        if (event.type === "add") {
          const added = hueResourceSchema.safeParse(candidate);
          if (added.success) {
            this.resources.set(added.data.id, added.data);
            recordEventChange(touched, added.data, candidate, true);
          }
          continue;
        }
        const current = this.resources.get(candidate.id);
        if (!current || current.type !== candidate.type) continue;
        const updated = hueResourceSchema.safeParse(deepMerge(current, candidate));
        if (updated.success) {
          this.resources.set(updated.data.id, updated.data);
          recordEventChange(touched, updated.data, candidate, false);
        }
      }
    }
    return {
      snapshot: this.project(),
      changes: [...touched.values()].map((change) => ({
        targetKind: change.targetKind,
        targetId: change.targetId,
        properties: [...change.properties]
      }))
    };
  }

  async subscribe(subscription: HueSubscription): Promise<void> {
    const applicationKey = this.requireApplicationKey();
    const reconnectDelays = this.options.reconnectDelaysMs ?? [250, 500, 1_000, 2_000, 5_000];
    const wait = this.options.wait ?? waitForRetry;
    let reconnectAttempt = 0;
    while (!subscription.signal.aborted) {
      try {
        if (reconnectAttempt > 0) {
          // Reload and stream recovery share the retry budget: a bridge that is
          // still coming online can fail either part of reconnecting.
          const snapshot = await this.readSnapshot(subscription.signal);
          if (subscription.signal.aborted) return;
          subscription.onSnapshot(snapshot);
        }
        await this.options.transport.openEventStream({
          bridge: this.bridge,
          applicationKey,
          signal: subscription.signal,
          onEvent: (payload) => {
            const { snapshot, changes } = this.applyEventUpdate(payload);
            reconnectAttempt = 0;
            subscription.onSnapshot(snapshot, changes);
          }
        });
      } catch (error) {
        if (subscription.signal.aborted) return;
        if (reconnectAttempt >= reconnectDelays.length) {
          throw new HueClientError("stream-reconnect-exhausted", "Hue event stream reconnect attempts were exhausted.", [error]);
        }
      }
      if (subscription.signal.aborted) return;
      if (reconnectAttempt >= reconnectDelays.length) {
        throw new HueClientError("stream-reconnect-exhausted", "Hue event stream reconnect attempts were exhausted.");
      }
      await wait(Math.max(0, reconnectDelays[reconnectAttempt]), subscription.signal);
      if (subscription.signal.aborted) return;
      reconnectAttempt += 1;
    }
  }

  private requireApplicationKey(): string {
    const key = this.applicationKey?.trim();
    if (!key) throw new HueClientError("not-paired", "Hue application key is required.");
    return key;
  }

  private requireGroup(id: string): Extract<HueResource, { type: "room" | "zone" }> {
    const resource = this.resources.get(id);
    if (!resource || (resource.type !== "room" && resource.type !== "zone")) {
      throw new HueClientError("resource-not-found", `Hue group ${id} was not found.`);
    }
    return resource;
  }

  private requireResource<T extends HueResource["type"]>(id: string, type: T): Extract<HueResource, { type: T }> {
    const resource = this.resources.get(id);
    if (!resource || resource.type !== type) {
      throw new HueClientError("resource-not-found", `Hue ${type} ${id} was not found.`);
    }
    return resource as Extract<HueResource, { type: T }>;
  }

  private resourceIs<T extends HueResource["type"]>(id: string, type: T): boolean {
    return this.resources.get(id)?.type === type;
  }

  private hasValidOwner(resource: { readonly owner: { readonly rid: string; readonly rtype: string } }, expectedType: HueResource["type"]): boolean {
    return resource.owner.rtype === expectedType && this.resourceIs(resource.owner.rid, expectedType);
  }

  private groupedLightFor(group: Extract<HueResource, { type: "room" | "zone" }>): Extract<HueResource, { type: "grouped_light" }> | undefined {
    const groupedLightId = group.services.find((service) => service.rtype === "grouped_light")?.rid;
    if (!groupedLightId) return undefined;
    const groupedLight = this.resources.get(groupedLightId);
    if (
      groupedLight?.type !== "grouped_light"
      || groupedLight.owner.rid !== group.id
      || groupedLight.owner.rtype !== group.type
    ) return undefined;
    return groupedLight;
  }

  private project(): SmartHomeSnapshot {
    const resources = [...this.resources.values()];
    const devices = new Map(resources.filter(isResourceType("device")).map((resource) => [resource.id, resource]));
    const connectivities = new Map(resources
      .filter(isResourceType("zigbee_connectivity"))
      .filter((resource) => this.hasValidOwner(resource, "device"))
      .map((resource) => [resource.owner.rid, resource]));
    const lights = resources.filter(isResourceType("light")).filter((resource) => this.hasValidOwner(resource, "device"));
    const validLightIds = new Set(lights.map((light) => light.id));
    const lightsByDevice = new Map<string, string[]>();
    for (const light of lights) {
      const ids = lightsByDevice.get(light.owner.rid) ?? [];
      ids.push(light.id);
      lightsByDevice.set(light.owner.rid, ids);
    }
    const bridges = resources.filter(isResourceType("bridge")).filter((bridge) => this.hasValidOwner(bridge, "device")).map((bridge) => ({
      id: this.bridge.bridgeId,
      name: devices.get(bridge.owner.rid)!.metadata.name,
      reachable: true
    }));
    const projectGroup = (group: Extract<HueResource, { type: "room" | "zone" }>) => {
      const groupedLight = this.groupedLightFor(group);
      return {
        id: group.id,
        name: group.metadata.name,
        lightIds: group.type === "room"
          ? group.children
            .filter((child) => child.rtype === "device")
            .flatMap((child) => lightsByDevice.get(child.rid) ?? [])
            .sort()
          : [...new Set(group.children
            .filter((child) => child.rtype === "light" && validLightIds.has(child.rid))
            .map((child) => child.rid))].sort(),
        ...(groupedLight ? {
          reachable: true,
          on: groupedLight.on.on,
          brightnessPercent: roundedPercent(groupedLight.dimming.brightness),
          groupedLightId: groupedLight.id
        } : {})
      };
    };
    return smartHomeSnapshotSchema.parse({
      bridges: bridges.sort(byId),
      rooms: resources.filter(isResourceType("room")).map(projectGroup).sort(byId),
      zones: resources.filter(isResourceType("zone")).map(projectGroup).sort(byId),
      lights: lights.map((light) => {
        const colorTemperature = light.color_temperature;
        return {
          id: light.id,
          name: devices.get(light.owner.rid)!.metadata.name,
          reachable: connectivities.get(light.owner.rid)?.status === "connected",
          on: light.on.on,
          brightnessPercent: roundedPercent(light.dimming.brightness),
          ...(colorTemperature ? {
            ...(colorTemperature.mirek_valid && colorTemperature.mirek !== null ? { colorTemperatureMirek: colorTemperature.mirek } : {}),
            minimumColorTemperatureMirek: colorTemperature.mirek_schema.mirek_minimum,
            maximumColorTemperatureMirek: colorTemperature.mirek_schema.mirek_maximum
          } : {}),
          ...(light.color ? { color: light.color.xy } : {})
        };
      }).sort(byId),
      scenes: resources.filter(isResourceType("scene")).map((scene) => {
        const palette = hueScenePalette(scene);
        const group = this.resources.get(scene.group.rid);
        const groupKind = (scene.group.rtype === "room" || scene.group.rtype === "zone") && group?.type === scene.group.rtype
          ? scene.group.rtype
          : null;
        return {
          id: scene.id,
          name: scene.metadata.name,
          roomId: groupKind === "room" ? scene.group.rid : null,
          groupId: groupKind === null ? null : scene.group.rid,
          groupKind,
          ...(palette.length ? { palette } : {})
        };
      }).sort(byId),
      recentCommands: []
    });
  }
}

function isResourceType<T extends HueResource["type"]>(type: T): (resource: HueResource) => resource is Extract<HueResource, { type: T }> {
  return (resource): resource is Extract<HueResource, { type: T }> => resource.type === type;
}

function recordEventChange(
  touched: Map<string, { readonly targetKind: "light" | "group"; readonly targetId: string; readonly properties: Set<HueEventProperty> }>,
  resource: HueResource,
  candidate: Record<string, unknown>,
  includeAll: boolean
): void {
  let targetKind: "light" | "group";
  let targetId: string;
  let properties: HueEventProperty[];
  if (resource.type === "light") {
    targetKind = "light";
    targetId = resource.id;
    properties = [
      ...(includeAll || Object.hasOwn(candidate, "on") ? ["on" as const] : []),
      ...(includeAll || Object.hasOwn(candidate, "dimming") ? ["brightnessPercent" as const] : []),
      ...(includeAll || Object.hasOwn(candidate, "color_temperature") ? ["colorTemperatureMirek" as const] : []),
      ...(includeAll || Object.hasOwn(candidate, "color") ? ["color" as const] : [])
    ];
  } else if (resource.type === "grouped_light" && (resource.owner.rtype === "room" || resource.owner.rtype === "zone")) {
    targetKind = "group";
    targetId = resource.owner.rid;
    properties = [
      ...(includeAll || Object.hasOwn(candidate, "on") ? ["on" as const] : []),
      ...(includeAll || Object.hasOwn(candidate, "dimming") ? ["brightnessPercent" as const] : [])
    ];
  } else {
    return;
  }
  if (properties.length === 0) return;
  const key = `${targetKind}:${targetId}`;
  const change = touched.get(key) ?? { targetKind, targetId, properties: new Set<HueEventProperty>() };
  for (const property of properties) change.properties.add(property);
  touched.set(key, change);
}

function roundedPercent(value: number): number {
  return Math.round(value);
}

function mutationBody(command: Extract<HueCommand, { kind: "set-light" | "set-group" }>): Record<string, unknown> {
  return {
    ...(command.on === undefined ? {} : { on: { on: command.on } }),
    ...(command.brightnessPercent === undefined ? {} : { dimming: { brightness: command.brightnessPercent } }),
    ...("colorTemperatureMirek" in command && command.colorTemperatureMirek !== undefined
      ? { color_temperature: { mirek: command.colorTemperatureMirek } }
      : {}),
    ...("color" in command && command.color !== undefined ? { color: { xy: command.color } } : {})
  };
}

function preparedCommand(
  targetId: string,
  rateClass: HueCommandRateClass,
  minimumIntervalMs: number,
  path: string,
  body: Readonly<Record<string, unknown>>
): HuePreparedCommand {
  return { targetId, rateClass, minimumIntervalMs, path, body };
}

function validatePreparedCommand(command: HuePreparedCommand, resources: ReadonlyMap<string, HueResource>): HuePreparedCommand {
  const parsed = preparedCommandSchema.safeParse(command);
  if (!parsed.success) {
    throw new HueClientError("invalid-command", "Prepared Hue command metadata is invalid.");
  }
  if (parsed.data.rateClass === "mood") {
    const group = resources.get(parsed.data.targetId);
    if (parsed.data.path !== "/clip/v2/resource/scene" || parsed.data.minimumIntervalMs !== 1_000
      || !group || !["room", "zone"].includes(group.type) || !moodCommandBodySchema.safeParse(parsed.data.body).success) {
      throw new HueClientError("invalid-command", "Prepared Hue mood target or payload is invalid.");
    }
    return parsed.data;
  }
  const expectedResourceType = parsed.data.rateClass === "group" ? "grouped_light" : parsed.data.rateClass;
  const expectedPath = `/clip/v2/resource/${expectedResourceType}/${parsed.data.targetId}`;
  const expectedInterval = parsed.data.rateClass === "light" ? 100 : parsed.data.rateClass === "group" ? 1_000 : 0;
  const bodySchema = parsed.data.rateClass === "light"
    ? lightCommandBodySchema
    : parsed.data.rateClass === "group"
      ? groupCommandBodySchema
      : sceneCommandBodySchema;
  if (
    parsed.data.path !== expectedPath
    || parsed.data.minimumIntervalMs !== expectedInterval
    || !isValidCommandTarget(parsed.data.targetId, parsed.data.rateClass, resources)
    || !bodySchema.safeParse(parsed.data.body).success
  ) {
    throw new HueClientError("invalid-command", "Prepared Hue command target or payload is invalid.");
  }
  return parsed.data;
}

function isValidCommandTarget(
  targetId: string,
  rateClass: HueCommandRateClass,
  resources: ReadonlyMap<string, HueResource>
): boolean {
  const resource = resources.get(targetId);
  if (rateClass === "light") {
    return resource?.type === "light"
      && resource.owner.rtype === "device"
      && resources.get(resource.owner.rid)?.type === "device";
  }
  if (rateClass === "scene") return resource?.type === "scene";
  if (resource?.type !== "grouped_light" || (resource.owner.rtype !== "room" && resource.owner.rtype !== "zone")) return false;
  const group = resources.get(resource.owner.rid);
  return group?.type === resource.owner.rtype
    && group.services.some((service) => service.rtype === "grouped_light" && service.rid === resource.id);
}

function deepMerge(current: unknown, patch: unknown): unknown {
  if (!isRecord(current) || !isRecord(patch)) return structuredClone(patch);
  const merged: Record<string, unknown> = { ...current };
  for (const [key, value] of Object.entries(patch)) {
    merged[key] = isRecord(value) && isRecord(current[key]) ? deepMerge(current[key], value) : structuredClone(value);
  }
  return merged;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function waitForRetry(milliseconds: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function byId<T extends { readonly id: string }>(left: T, right: T): number {
  return left.id.localeCompare(right.id);
}
