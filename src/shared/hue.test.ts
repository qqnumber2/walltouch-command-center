import { describe, expect, it } from "vitest";
import {
  hueBridgeCandidateSchema,
  hueCommandRequestSchema,
  hueCommandSchema,
  hueConnectionSnapshotSchema,
  hueDiscoverRequestSchema,
  hueDisconnectRequestSchema,
  huePairRequestSchema,
  hueRefreshRequestSchema,
  hueRuntimeSnapshotSchema,
  type HueCommand,
  type HuePairRequest,
  type HueRuntimeSnapshot,
  type HueShellApi
} from "./hue";

const timestamp = "2026-09-02T16:30:00.000Z";

const bridge = {
  id: "bridge-1",
  name: "Hallway Bridge",
  address: "192.168.1.20",
  port: 443
};

const connection = {
  state: "connected" as const,
  bridge,
  candidates: [bridge],
  linkButtonDeadline: null,
  message: null,
  updatedAt: timestamp
};

describe("Hue contracts", () => {
  it("bounds synchronized mood targets and rejects duplicates or empty mutations", () => {
    const command = { kind: "apply-mood", groupId: "room", lights: [{ lightId: "a", on: true }, { lightId: "b", color: { x: .5, y: .4 } }] };
    expect(hueCommandSchema.safeParse(command).success).toBe(true);
    expect(hueCommandSchema.safeParse({ ...command, lights: [] }).success).toBe(false);
    expect(hueCommandSchema.safeParse({ ...command, lights: [{ lightId: "a" }] }).success).toBe(false);
    expect(hueCommandSchema.safeParse({ ...command, lights: [command.lights[0], command.lights[0]] }).success).toBe(false);
    expect(hueCommandSchema.safeParse({ ...command, lights: Array.from({ length: 129 }, (_, i) => ({ lightId: String(i), on: true })) }).success).toBe(false);
  });

  it("rejects provider payload fields from strict Hue snapshots and commands", () => {
    expect(hueBridgeCandidateSchema.safeParse({ ...bridge, applicationKey: "secret" }).success).toBe(false);
    expect(hueConnectionSnapshotSchema.safeParse({ ...connection, rawResponse: {} }).success).toBe(false);
    expect(hueCommandSchema.safeParse({ kind: "all-off", target: "/clip/v2/resource/grouped_light" }).success).toBe(false);
  });

  it("rejects duplicate Hue bridge candidates by bridge identity or endpoint", () => {
    const secondBridge = { ...bridge, id: "bridge-2", name: "Kitchen Bridge", address: "192.168.1.21" };
    expect(hueConnectionSnapshotSchema.safeParse({ ...connection, candidates: [bridge, secondBridge] }).success).toBe(true);
    expect(hueConnectionSnapshotSchema.safeParse({ ...connection, candidates: [bridge, { ...secondBridge, id: bridge.id }] }).success).toBe(false);
    expect(hueConnectionSnapshotSchema.safeParse({ ...connection, candidates: [bridge, { ...secondBridge, address: bridge.address }] }).success).toBe(false);
  });

  it("accepts only bounded direct bridge discovery addresses", () => {
    expect(hueDiscoverRequestSchema.safeParse({}).success).toBe(true);
    expect(hueDiscoverRequestSchema.safeParse({ manualAddress: "192.168.1.20" }).success).toBe(true);
    expect(hueDiscoverRequestSchema.safeParse({ manualAddress: "[fd00::1]" }).success).toBe(true);
    expect(hueDiscoverRequestSchema.safeParse({ manualAddress: "" }).success).toBe(false);
    expect(hueDiscoverRequestSchema.safeParse({ manualAddress: "https://bridge.example" }).success).toBe(false);
    expect(hueDiscoverRequestSchema.safeParse({ manualAddress: "a".repeat(254) }).success).toBe(false);
    expect(hueDiscoverRequestSchema.safeParse({ manualAddress: "192.168.1.20", unexpected: true }).success).toBe(false);
  });

  it("models link-button-required pairing state with a bounded deadline", () => {
    expect(hueConnectionSnapshotSchema.safeParse({
      ...connection,
      state: "link-button-required",
      linkButtonDeadline: "2026-09-02T16:31:00.000Z",
      message: "Press the bridge link button.",
      updatedAt: timestamp
    }).success).toBe(true);
    expect(hueConnectionSnapshotSchema.safeParse({ ...connection, state: "link-button-required", linkButtonDeadline: null }).success).toBe(false);
    expect(hueConnectionSnapshotSchema.safeParse({ ...connection, state: "connected", linkButtonDeadline: timestamp }).success).toBe(false);
  });

  it("accepts only semantic Hue commands with an actionable mutation", () => {
    expect(hueCommandSchema.safeParse({ kind: "set-light", lightId: "light-1", on: true }).success).toBe(true);
    expect(hueCommandSchema.safeParse({ kind: "set-light", lightId: "light-1", brightnessPercent: 40, colorTemperatureMirek: 250, color: { x: 0.31, y: 0.33 } }).success).toBe(true);
    expect(hueCommandSchema.safeParse({ kind: "set-light", lightId: "light-1" }).success).toBe(false);
    expect(hueCommandSchema.safeParse({ kind: "set-light", lightId: "light-1", brightnessPercent: 0 }).success).toBe(false);
    expect(hueCommandSchema.safeParse({ kind: "set-light", lightId: "light-1", color: { x: 1.1, y: 0.3 } }).success).toBe(false);
    expect(hueCommandSchema.safeParse({ kind: "set-group", groupId: "room-1", on: false }).success).toBe(true);
    expect(hueCommandSchema.safeParse({ kind: "set-group", groupId: "room-1" }).success).toBe(false);
    expect(hueCommandSchema.safeParse({ kind: "activate-scene", sceneId: "scene-1" }).success).toBe(true);
    expect(hueCommandSchema.safeParse({ kind: "all-off" }).success).toBe(true);
  });

  it("uses strict semantic operation envelopes and a runtime snapshot result", () => {
    expect(huePairRequestSchema.safeParse({ bridgeId: "bridge-1" }).success).toBe(true);
    expect(huePairRequestSchema.safeParse({ bridgeId: "bridge-1", address: "192.168.1.20" }).success).toBe(false);
    expect(hueRefreshRequestSchema.safeParse({}).success).toBe(true);
    expect(hueDisconnectRequestSchema.safeParse({}).success).toBe(true);
    expect(hueRefreshRequestSchema.safeParse({ force: true }).success).toBe(false);
    expect(hueDisconnectRequestSchema.safeParse({ bridgeId: "bridge-1" }).success).toBe(false);
    expect(hueCommandRequestSchema.safeParse({ command: { kind: "all-off" } }).success).toBe(true);
    expect(hueCommandRequestSchema.safeParse({ command: { kind: "all-off" }, rawRequest: {} }).success).toBe(false);
    expect(hueRuntimeSnapshotSchema.safeParse({
      connection,
      smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] }
    }).success).toBe(true);
  });

  it("exposes the six semantic Hue shell operations independently of the legacy ShellApi", async () => {
    const hueSnapshot: HueRuntimeSnapshot = {
      connection: {
        state: "unconfigured",
        bridge: null,
        candidates: [],
        linkButtonDeadline: null,
        message: null,
        updatedAt: null
      },
      smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] }
    };
    const pairRequest: HuePairRequest = { bridgeId: "bridge-1" };
    const allOff: HueCommand = { kind: "all-off" };
    const api: HueShellApi = {
      getHueConnection: async () => hueSnapshot,
      discoverHueBridges: async (request) => request?.manualAddress === "192.168.1.20" ? hueSnapshot : hueSnapshot,
      pairHueBridge: async (request) => request.bridgeId === pairRequest.bridgeId ? hueSnapshot : hueSnapshot,
      disconnectHue: async () => hueSnapshot,
      refreshHue: async () => hueSnapshot,
      sendHueCommand: async (command) => command.kind === allOff.kind ? hueSnapshot : hueSnapshot
    };

    await expect(api.getHueConnection()).resolves.toEqual(hueSnapshot);
    await expect(api.discoverHueBridges()).resolves.toEqual(hueSnapshot);
    await expect(api.discoverHueBridges({ manualAddress: "192.168.1.20" })).resolves.toEqual(hueSnapshot);
    await expect(api.pairHueBridge(pairRequest)).resolves.toEqual(hueSnapshot);
    await expect(api.disconnectHue()).resolves.toEqual(hueSnapshot);
    await expect(api.refreshHue()).resolves.toEqual(hueSnapshot);
    await expect(api.sendHueCommand(allOff)).resolves.toEqual(hueSnapshot);
  });
});
