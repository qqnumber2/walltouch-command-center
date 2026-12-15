import { describe, expect, it, vi } from "vitest";
import eventUpdate from "./fixtures/hue-event-update.json";
import resourceSnapshot from "./fixtures/hue-resource-snapshot.json";
import { HueClient, HueClientError } from "./hueClient";
import type { HueCredentials } from "./hueStore";
import {
  BridgeScopedHueTransport,
  type HueHttpsPort,
  type HuePeerIdentity,
  type HueTransport
} from "./hueTransport";

const BRIDGE: HuePeerIdentity = {
  bridgeId: "001788fffe111111",
  address: "192.168.1.20",
  port: 443,
  certificateFingerprint256: "AA:11"
};

describe("HueClient CLIP v2 projection", () => {
  it("projects scene palettes and falls back to saved actions without using current light colors", async () => {
    const fixture = structuredClone(resourceSnapshot) as { errors: unknown[]; data: Array<Record<string, unknown>> };
    resourceById(fixture.data, "scene-focus").palette = {
      color: [{ color: { xy: { x: .6, y: .3 } } }, { color: { xy: { x: .6, y: .3 } } }, { color: { xy: { x: 2, y: .3 } } }],
      color_temperature: [{ color_temperature: { mirek: 400 } }]
    };
    resourceById(fixture.data, "scene-party").actions = [
      { action: { on: { on: false }, color: { xy: { x: .6, y: .3 } } } },
      { action: { color_temperature: { mirek: 250 }, color: { xy: { x: .4, y: .4 } } } },
      { action: { gradient: { points: [{ color: { xy: { x: .2, y: .1 } } }] } } },
      { action: { on: { on: true } } }
    ];
    const client = new HueClient({ transport: transportWithRequest(fixture), bridge: BRIDGE, applicationKey: "app-key" });
    const snapshot = await client.readSnapshot(new AbortController().signal);
    expect(snapshot.scenes.find(scene => scene.id === "scene-focus")).toHaveProperty("palette", [{ xy: { x: .6, y: .3 } }, { mirek: 400 }]);
    expect(snapshot.scenes.find(scene => scene.id === "scene-party")).toHaveProperty("palette", [{ mirek: 250 }, { xy: { x: .2, y: .1 } }]);
  });

  it("projects validated resources into the strict smart-home snapshot", async () => {
    const transport = transportWithRequest(resourceSnapshot);
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });

    const snapshot = await client.readSnapshot(new AbortController().signal);

    expect(snapshot).toEqual({
      bridges: [{ id: BRIDGE.bridgeId, name: "Kitchen Bridge", reachable: true }],
      rooms: [
        {
          id: "room-breakfast",
          name: "Breakfast Nook",
          lightIds: ["light-counter"]
        },
        {
          id: "room-kitchen",
          name: "Kitchen",
          lightIds: ["light-counter", "light-pendant"],
          reachable: true,
          on: true,
          brightnessPercent: 54,
          groupedLightId: "grouped-kitchen"
        }
      ],
      zones: [
        {
          id: "zone-downstairs",
          name: "Downstairs",
          lightIds: ["light-pendant"],
          reachable: true,
          on: true,
          brightnessPercent: 72,
          groupedLightId: "grouped-downstairs"
        }
      ],
      lights: [
        { id: "light-counter", name: "Counter", reachable: false, on: false, brightnessPercent: 0 },
        {
          id: "light-pendant",
          name: "Pendant",
          reachable: true,
          on: true,
          brightnessPercent: 73,
          colorTemperatureMirek: 250,
          minimumColorTemperatureMirek: 153,
          maximumColorTemperatureMirek: 500,
          color: { x: 0.31, y: 0.33 }
        }
      ],
      scenes: [
        { id: "scene-focus", name: "Focus", roomId: "room-kitchen", groupId: "room-kitchen", groupKind: "room" },
        { id: "scene-party", name: "Party", roomId: null, groupId: "zone-downstairs", groupKind: "zone" }
      ],
      recentCommands: []
    });
    expect(transport.requestMock).toHaveBeenCalledWith({
      bridge: BRIDGE,
      method: "GET",
      path: "/clip/v2/resource",
      applicationKey: "app-key",
      signal: expect.any(AbortSignal)
    });
  });

  it("projects only unique validated direct light children for zones", async () => {
    // Expanding zone devices or accepting dangling/invalid-owner light IDs
    // would fabricate membership rather than follow the zone's light refs.
    const fixture = structuredClone(resourceSnapshot) as { errors: unknown[]; data: Array<Record<string, unknown>> };
    resourceById(fixture.data, "zone-downstairs").children = [
      { rid: "light-pendant", rtype: "light" },
      { rid: "light-pendant", rtype: "light" },
      { rid: "light-missing", rtype: "light" },
      { rid: "device-counter", rtype: "light" },
      { rid: "device-counter", rtype: "device" },
      { rid: "light-pendant", rtype: "device" },
      { rid: "light-invalid-owner", rtype: "light" },
      { rid: "light-wrong-owner-type", rtype: "light" }
    ];
    fixture.data.push(
      { id: "light-invalid-owner", type: "light", owner: { rid: "device-missing", rtype: "device" }, on: { on: true }, dimming: { brightness: 60 } },
      { id: "light-wrong-owner-type", type: "light", owner: { rid: "device-counter", rtype: "room" }, on: { on: true }, dimming: { brightness: 60 } }
    );
    const client = new HueClient({ transport: transportWithRequest(fixture), bridge: BRIDGE, applicationKey: "app-key" });
    const snapshot = await client.readSnapshot(new AbortController().signal);
    expect(snapshot.zones[0].lightIds).toEqual(["light-pendant"]);
    expect(snapshot.rooms.find((room) => room.id === "room-kitchen")?.lightIds).toEqual(["light-counter", "light-pendant"]);
    expect(client.prepareCommand({ kind: "set-group", groupId: "zone-downstairs", on: false })).toEqual([{
      targetId: "grouped-downstairs", rateClass: "group", minimumIntervalMs: 1_000,
      path: "/clip/v2/resource/grouped_light/grouped-downstairs", body: { on: { on: false } }
    }]);
  });

  it("rejects a resource response containing any Hue errors", async () => {
    const client = new HueClient({
      transport: transportWithRequest({ errors: [{ description: "resource unavailable" }], data: [] }),
      bridge: BRIDGE,
      applicationKey: "app-key"
    });

    await expect(client.readSnapshot(new AbortController().signal)).rejects.toMatchObject({
      name: "HueClientError",
      code: "api-errors",
      errors: [{ description: "resource unavailable" }]
    });
  });

  it("accepts stored bridge credentials without exposing persistence details to callers", async () => {
    const transport = transportWithRequest(resourceSnapshot);
    const credentials: HueCredentials = {
      bridgeId: BRIDGE.bridgeId,
      bridgeName: "Kitchen Bridge",
      address: BRIDGE.address,
      port: BRIDGE.port,
      applicationKey: "stored-app-key",
      clientKey: "stored-client-key",
      certificateFingerprint256: BRIDGE.certificateFingerprint256!
    };
    const client = new HueClient({ transport, credentials });

    await client.readSnapshot(new AbortController().signal);

    expect(transport.requestMock).toHaveBeenCalledWith(expect.objectContaining({
      bridge: BRIDGE,
      applicationKey: "stored-app-key"
    }));
  });

  it("fails closed on invalid resource ownership and reference relationships", async () => {
    const malformed = structuredClone(resourceSnapshot) as {
      errors: unknown[];
      data: Array<Record<string, unknown>>;
    };
    resourceById(malformed.data, "bridge-resource-1").owner = { rid: "device-bridge", rtype: "room" };
    resourceById(malformed.data, "light-counter").owner = { rid: "device-missing", rtype: "device" };
    resourceById(malformed.data, "grouped-downstairs").owner = { rid: "room-kitchen", rtype: "room" };
    resourceById(malformed.data, "scene-party").group = { rid: "zone-missing", rtype: "zone" };
    malformed.data.push({
      id: "light-wrong-owner",
      type: "light",
      owner: { rid: "room-kitchen", rtype: "room" },
      on: { on: true },
      dimming: { brightness: 50 }
    });
    const client = new HueClient({ transport: transportWithRequest(malformed), bridge: BRIDGE, applicationKey: "app-key" });

    const snapshot = await client.readSnapshot(new AbortController().signal);

    expect(snapshot.bridges).toEqual([]);
    expect(snapshot.lights.map((light) => light.id)).toEqual(["light-pendant"]);
    expect(snapshot.lights.every((light) => light.name !== "Hue light")).toBe(true);
    expect(snapshot.zones[0]).toEqual({
      id: "zone-downstairs",
      name: "Downstairs",
      lightIds: ["light-pendant"]
    });
    expect(snapshot.scenes.find((scene) => scene.id === "scene-party")).toEqual({
      id: "scene-party",
      name: "Party",
      roomId: null,
      groupId: null,
      groupKind: null
    });
    expect(() => client.prepareCommand({ kind: "set-group", groupId: "zone-downstairs", on: false }))
      .toThrowError(HueClientError);
  });
});

describe("HueClient pairing", () => {
  it("requests an application/client key pair with the fixed WallTouch device type", async () => {
    const transport = transportWithRequest([{ success: { username: "application-key", clientkey: "client-key" } }]);
    const client = new HueClient({ transport, bridge: BRIDGE });

    await expect(client.pair(new AbortController().signal)).resolves.toEqual({
      status: "paired",
      applicationKey: "application-key",
      clientKey: "client-key"
    });
    expect(transport.requestMock).toHaveBeenCalledWith({
      bridge: BRIDGE,
      method: "POST",
      path: "/api",
      body: { devicetype: "walltouch#command-center", generateclientkey: true },
      signal: expect.any(AbortSignal)
    });
  });

  it("maps Hue error 101 to the physical link-button state", async () => {
    const client = new HueClient({
      transport: transportWithRequest([{ error: { type: 101, address: "", description: "link button not pressed" } }]),
      bridge: BRIDGE
    });

    await expect(client.pair(new AbortController().signal)).resolves.toEqual({ status: "link-button-required" });
  });

  it("maps error 101 through the production transport boundary", async () => {
    const https: HueHttpsPort = async () => ({
      statusCode: 200,
      headers: { "content-type": "application/json" },
      peerFingerprint256: BRIDGE.certificateFingerprint256!,
      body: byteChunks([JSON.stringify([{ error: { type: 101, address: "", description: "link button not pressed" } }])])
    });
    const client = new HueClient({ transport: new BridgeScopedHueTransport({ https }), bridge: BRIDGE });

    await expect(client.pair(new AbortController().signal)).resolves.toEqual({ status: "link-button-required" });
  });

  it("surfaces non-link-button pairing errors without returning credentials", async () => {
    const client = new HueClient({
      transport: transportWithRequest([{ error: { type: 901, address: "", description: "internal error" } }]),
      bridge: BRIDGE
    });

    const pairing = client.pair(new AbortController().signal);
    await expect(pairing).rejects.toBeInstanceOf(HueClientError);
    await expect(pairing).rejects.toMatchObject({ code: "pairing-failed" });
  });
});

describe("HueClient semantic commands", () => {
  it.each(["room-kitchen", "zone-downstairs"])("includes offline members when staging and updating a mood for %s", async groupId => {
    const resources = structuredClone(resourceSnapshot);
    resourceById(resources.data, "zone-downstairs").children = [
      { rid: "light-pendant", rtype: "light" }, { rid: "light-counter", rtype: "light" }
    ];
    const scenes: Array<Record<string, unknown>> = [];
    const staged: Array<{ target: { rid: string }; action: unknown }[]> = [];
    let recalls = 0;
    const transport: HueTransport = {
      async request<T>(input: Parameters<HueTransport["request"]>[0]): Promise<T> {
        if (input.method === "GET") return structuredClone(input.path === "/clip/v2/resource" ? resources : { errors: [], data: scenes }) as T;
        const body = input.body as { actions?: { target: { rid: string }; action: unknown }[]; recall?: unknown };
        if (body.actions) {
          // Real bridge rejects scenes whose action targets omit offline group members.
          expect(body.actions.map(action => action.target.rid).sort()).toEqual(["light-counter", "light-pendant"]);
          staged.push(structuredClone(body.actions));
          if (input.method === "POST") scenes.push({ ...(input.body as object), type: "scene", id: "managed-scene" });
        }
        if (body.recall) recalls++;
        return { errors: [], data: [{ rid: "managed-scene", rtype: "scene" }] } as T;
      },
      async openEventStream() {}
    };
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    const signal = new AbortController().signal;
    await client.readSnapshot(signal);
    const prepared = client.prepareCommand({ kind: "apply-mood", groupId, lights: [{ lightId: "light-pendant", on: true, brightnessPercent: 55, color: { x: .56, y: .38 } }] })[0]!;
    await client.sendCommand(prepared, signal);
    // A later apply must use the latest state, including when a skipped bulb returns.
    client.applyEvent([{ type: "update", data: [{ id: "light-counter", type: "light", on: { on: true } }] }]);
    await client.sendCommand(prepared, signal);
    expect(recalls).toBe(2);
    expect(staged[0]!.find(action => action.target.rid === "light-counter")!.action).toEqual({ on: { on: false } });
    expect(staged[1]!.find(action => action.target.rid === "light-counter")!.action).toEqual({ on: { on: true } });
    for (const actions of staged) expect(actions.find(action => action.target.rid === "light-pendant")!.action).toEqual({ on: { on: true }, dimming: { brightness: 55 }, color: { xy: { x: .56, y: .38 } } });
  });

  it("creates one owned palette scene and reuses it after restart without editing user scenes", async () => {
    const writes: Array<{ method: string; path: string; body?: unknown }> = [];
    const scenes: Array<Record<string, unknown>> = [{ id: "user-scene", type: "scene", metadata: { name: "WallTouch mood" }, group: { rid: "room-kitchen", rtype: "room" } }];
    const transport: HueTransport = {
      async request<T>(input: Parameters<HueTransport["request"]>[0]): Promise<T> {
        if (input.method === "GET") return structuredClone(input.path === "/clip/v2/resource" ? resourceSnapshot : { errors: [], data: scenes }) as T;
        writes.push({ method: input.method, path: input.path, body: structuredClone(input.body) });
        if (input.method === "POST") scenes.push({ ...(input.body as object), type: "scene", id: "managed-scene" });
        return { errors: [], data: [{ rid: "managed-scene", rtype: "scene" }] } as T;
      },
      async openEventStream() {}
    };
    const signal = new AbortController().signal;
    const mood = { kind: "apply-mood" as const, groupId: "room-kitchen", lights: [{ lightId: "light-pendant", on: true, brightnessPercent: 55, color: { x: .56, y: .38 } }] };
    for (const brightnessPercent of [55, 80]) {
      const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
      await client.readSnapshot(signal);
      const prepared = client.prepareCommand({ ...mood, lights: [{ ...mood.lights[0]!, brightnessPercent }] });
      expect(prepared).toHaveLength(1);
      await client.sendCommand(prepared[0]!, signal);
    }
    expect(writes.map(write => [write.method, write.path])).toEqual([
      ["POST", "/clip/v2/resource/scene"], ["PUT", "/clip/v2/resource/scene/managed-scene"],
      ["PUT", "/clip/v2/resource/scene/managed-scene"], ["PUT", "/clip/v2/resource/scene/managed-scene"]
    ]);
    expect(writes[0]!.body).toMatchObject({ group: { rid: "room-kitchen", rtype: "room" }, metadata: { name: "WallTouch mood", appdata: expect.stringMatching(/^wtm1[0-9a-f]{12}$/) }, actions: [{ target: { rid: "light-pendant", rtype: "light" }, action: { on: { on: true }, dimming: { brightness: 55 }, color: { xy: { x: .56, y: .38 } } } }, { target: { rid: "light-counter", rtype: "light" }, action: { on: { on: false } } }] });
    expect(writes[1]!.body).toEqual({ recall: { action: "active" } });
    expect(writes[2]!.body).toMatchObject({ actions: [{ action: { dimming: { brightness: 80 } } }, { action: { on: { on: false } } }] });
    expect(writes[3]!.body).toEqual({ recall: { action: "active" } });
  });

  it("rejects foreign-group palette targets before any write", async () => {
    const transport = transportWithRequest(resourceSnapshot);
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    await client.readSnapshot(new AbortController().signal);
    expect(() => client.prepareCommand({ kind: "apply-mood", groupId: "zone-downstairs", lights: [{ lightId: "light-counter", on: true }] })).toThrow(/member/i);
    expect(transport.requestMock).toHaveBeenCalledTimes(1);
  });

  it("bounds managed scene creation even when scenes from an older WallTouch key remain", async () => {
    const scenes = Array.from({ length: 32 }, (_, index) => ({ id: `managed-${index}`, type: "scene", metadata: { name: "WallTouch mood", appdata: "wtm1000000000000" }, group: { rid: `room-${index}`, rtype: "room" } }));
    const transport = transportWithResponses(resourceSnapshot, { errors: [], data: scenes });
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    const signal = new AbortController().signal;
    await client.readSnapshot(signal);
    const command = client.prepareCommand({ kind: "apply-mood", groupId: "room-kitchen", lights: [{ lightId: "light-pendant", on: true }] })[0]!;
    await expect(client.sendCommand(command, signal)).rejects.toThrow(/limit/i);
    expect(transport.requestMock.mock.calls.every(([request]) => request.method === "GET")).toBe(true);
  });

  it("does not create a duplicate when the scene listing cannot be validated", async () => {
    const transport = transportWithResponses(resourceSnapshot, { errors: [], data: [{ id: "existing-scene", type: "scene", metadata: { name: "WallTouch mood" } }] });
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    const signal = new AbortController().signal;
    await client.readSnapshot(signal);
    const command = client.prepareCommand({ kind: "apply-mood", groupId: "room-kitchen", lights: [{ lightId: "light-pendant", on: true }] })[0]!;
    await expect(client.sendCommand(command, signal)).rejects.toThrow();
    expect(transport.requestMock).toHaveBeenCalledTimes(2);
  });

  it.each(["network", "malformed", "rejected"])("does not recall or retry an uncertain scene creation after %s failure", async failure => {
    let posts = 0;
    const transport: HueTransport = {
      async request<T>(input: Parameters<HueTransport["request"]>[0]): Promise<T> {
        if (input.method === "GET") return structuredClone(input.path === "/clip/v2/resource" ? resourceSnapshot : { errors: [], data: [] }) as T;
        if (input.method === "POST") {
          posts++;
          if (failure === "network") throw Error("connection lost after POST");
          return (failure === "rejected" ? { errors: [{ description: "rejected" }], data: [] } : { errors: [], data: [] }) as T;
        }
        throw Error("must not recall");
      }, async openEventStream() {}
    };
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    const signal = new AbortController().signal;
    await client.readSnapshot(signal);
    const command = client.prepareCommand({ kind: "apply-mood", groupId: "room-kitchen", lights: [{ lightId: "light-pendant", on: true }] })[0]!;
    await expect(client.sendCommand(command, signal)).rejects.toThrow();
    await expect(client.sendCommand(command, signal)).rejects.toThrow(/confirm/i);
    expect(posts).toBe(1);
  });

  it.each(["stage", "abort"])("never recalls the managed scene after %s interrupts its update", async failure => {
    let scene: Record<string, unknown> | undefined;
    let fail = false;
    const paths: string[] = [];
    const controller = new AbortController();
    const transport: HueTransport = {
      async request<T>(input: Parameters<HueTransport["request"]>[0]): Promise<T> {
        if (input.method === "GET") return structuredClone(input.path === "/clip/v2/resource" ? resourceSnapshot : { errors: [], data: scene ? [scene] : [] }) as T;
        paths.push(input.path);
        if (input.method === "POST") scene = { ...(input.body as object), id: "managed-scene", type: "scene" };
        if (fail) {
          if (failure === "abort") controller.abort(new Error("suspended"));
          else return { errors: [{ description: "scene rejected" }], data: [] } as T;
        }
        return { errors: [], data: [{ rid: "managed-scene", rtype: "scene" }] } as T;
      }, async openEventStream() {}
    };
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    await client.readSnapshot(controller.signal);
    const prepared = client.prepareCommand({ kind: "apply-mood", groupId: "room-kitchen", lights: [{ lightId: "light-pendant", on: true }] })[0]!;
    await client.sendCommand(prepared, controller.signal);
    paths.length = 0;
    fail = true;
    await expect(client.sendCommand(prepared, controller.signal)).rejects.toThrow();
    expect(paths).toEqual(["/clip/v2/resource/scene/managed-scene"]);
  });

  it("retains creation uncertainty when a snapshot refresh completes during an unresolved POST", async () => {
    let rejectPost!: (error: unknown) => void;
    let postStarted!: () => void;
    const started = new Promise<void>(resolve => { postStarted = resolve; });
    let posts = 0;
    const transport: HueTransport = {
      async request<T>(input: Parameters<HueTransport["request"]>[0]): Promise<T> {
        if (input.method === "GET") return structuredClone(input.path === "/clip/v2/resource" ? resourceSnapshot : { errors: [], data: [] }) as T;
        posts++; postStarted();
        return new Promise<T>((_resolve, reject) => { rejectPost = reject; });
      }, async openEventStream() {}
    };
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    const signal = new AbortController().signal;
    await client.readSnapshot(signal);
    const command = client.prepareCommand({ kind: "apply-mood", groupId: "room-kitchen", lights: [{ lightId: "light-pendant", on: true }] })[0]!;
    const sending = client.sendCommand(command, signal);
    await started;
    await client.readSnapshot(signal);
    rejectPost(Error("uncertain POST"));
    await expect(sending).rejects.toThrow("uncertain POST");
    const retry = client.sendCommand(command, signal);
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    // Release an erroneous second POST too, so a regression fails promptly.
    if (posts > 1) rejectPost(Error("duplicate POST"));
    await expect(retry).rejects.toThrow(/confirm/i);
    expect(posts).toBe(1);
  });

  it.each([{ color: { x: .5, y: .4 } }, { colorTemperatureMirek: 450 }])("sends a whole-room color mutation in one grouped-light request: %j", async mutation => {
    const transport = transportWithRequest(resourceSnapshot);
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    const signal = new AbortController().signal;
    await client.readSnapshot(signal);
    const commands = client.prepareCommand({ kind: "set-group", groupId: "room-kitchen", on: true, brightnessPercent: 40, ...mutation });
    expect(commands).toHaveLength(1);
    await client.sendCommand(commands[0]!, signal);
    expect(transport.requestMock).toHaveBeenLastCalledWith(expect.objectContaining({
      method: "PUT", path: "/clip/v2/resource/grouped_light/grouped-kitchen",
      body: { on: { on: true }, dimming: { brightness: 40 }, ...("color" in mutation ? { color: { xy: mutation.color } } : { color_temperature: { mirek: 450 } }) }
    }));
  });

  it("prepares exact light, grouped-light, and scene CLIP v2 requests", async () => {
    const client = new HueClient({ transport: transportWithRequest(resourceSnapshot), bridge: BRIDGE, applicationKey: "app-key" });
    await client.readSnapshot(new AbortController().signal);

    expect(client.prepareCommand({
      kind: "set-light",
      lightId: "light-pendant",
      on: false,
      brightnessPercent: 41,
      colorTemperatureMirek: 300,
      color: { x: 0.25, y: 0.35 }
    })).toEqual([{
      targetId: "light-pendant",
      rateClass: "light",
      minimumIntervalMs: 100,
      path: "/clip/v2/resource/light/light-pendant",
      body: {
        on: { on: false },
        dimming: { brightness: 41 },
        color_temperature: { mirek: 300 },
        color: { xy: { x: 0.25, y: 0.35 } }
      }
    }]);
    expect(client.prepareCommand({ kind: "set-group", groupId: "zone-downstairs", on: true, brightnessPercent: 60 })).toEqual([{
      targetId: "grouped-downstairs",
      rateClass: "group",
      minimumIntervalMs: 1_000,
      path: "/clip/v2/resource/grouped_light/grouped-downstairs",
      body: { on: { on: true }, dimming: { brightness: 60 } }
    }]);
    expect(client.prepareCommand({ kind: "activate-scene", sceneId: "scene-focus" })).toEqual([{
      targetId: "scene-focus",
      rateClass: "scene",
      minimumIntervalMs: 0,
      path: "/clip/v2/resource/scene/scene-focus",
      body: { recall: { action: "active" } }
    }]);
  });

  it("prepares one group-paced off request per deduplicated top-level room service", async () => {
    const client = new HueClient({ transport: transportWithRequest(resourceSnapshot), bridge: BRIDGE, applicationKey: "app-key" });
    await client.readSnapshot(new AbortController().signal);

    expect(client.prepareCommand({ kind: "all-off" })).toEqual([{
      targetId: "grouped-kitchen",
      rateClass: "group",
      minimumIntervalMs: 1_000,
      path: "/clip/v2/resource/grouped_light/grouped-kitchen",
      body: { on: { on: false } }
    }]);
  });

  it.each([
    { topology: "room plus zone-only and unassigned lights", paths: ["grouped_light/grouped-kitchen", "light/light-pendant", "light/light-unassigned"] },
    { topology: "room with missing endpoint", paths: ["light/light-counter", "light/light-pendant", "light/light-unassigned"] },
    { topology: "room with mismatched endpoint owner", paths: ["light/light-counter", "light/light-pendant", "light/light-unassigned"] },
    { topology: "no rooms", paths: ["light/light-counter", "light/light-pendant", "light/light-unassigned"] }
  ])("sends all-off to every valid projected light with $topology", async ({ topology, paths }) => {
    // Omitting fallback light requests, or trusting an invalid room endpoint,
    // leaves these hand-selected lights physically on despite all-off success.
    const fixture = structuredClone(resourceSnapshot) as { errors: unknown[]; data: Array<Record<string, unknown>> };
    resourceById(fixture.data, "room-kitchen").children = [{ rid: "device-counter", rtype: "device" }];
    fixture.data.push(
      { id: "device-unassigned", type: "device", metadata: { name: "Unassigned", archetype: "spot_bulb" }, services: [{ rid: "light-unassigned", rtype: "light" }] },
      { id: "light-unassigned", type: "light", owner: { rid: "device-unassigned", rtype: "device" }, on: { on: true }, dimming: { brightness: 60 } },
      { id: "light-invalid-owner", type: "light", owner: { rid: "device-missing", rtype: "device" }, on: { on: true }, dimming: { brightness: 60 } },
      { id: "light-wrong-owner-type", type: "light", owner: { rid: "device-counter", rtype: "room" }, on: { on: true }, dimming: { brightness: 60 } }
    );
    if (topology === "room with missing endpoint") fixture.data = fixture.data.filter((resource) => resource.id !== "grouped-kitchen");
    if (topology === "room with mismatched endpoint owner") resourceById(fixture.data, "grouped-kitchen").owner = { rid: "zone-downstairs", rtype: "zone" };
    if (topology === "no rooms") fixture.data = fixture.data.filter((resource) => resource.type !== "room");
    const transport = transportWithResponses(fixture, { errors: [], data: [] });
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    const signal = new AbortController().signal;
    const snapshot = await client.readSnapshot(signal);
    expect(snapshot.lights.map((light) => light.id)).toEqual(["light-counter", "light-pendant", "light-unassigned"]);

    const prepared = client.prepareCommand({ kind: "all-off" });
    expect(prepared.map((request) => ({ path: request.path, rateClass: request.rateClass, minimumIntervalMs: request.minimumIntervalMs }))).toEqual(paths.map((path) => ({
      path: `/clip/v2/resource/${path}`,
      rateClass: path.startsWith("grouped_light/") ? "group" : "light",
      minimumIntervalMs: path.startsWith("grouped_light/") ? 1_000 : 100
    })));
    for (const request of prepared) await client.sendCommand(request, signal);
    expect(transport.requestMock.mock.calls.slice(1).map(([request]) => request)).toEqual(paths.map((path) => ({
      bridge: BRIDGE, method: "PUT", path: `/clip/v2/resource/${path}`, applicationKey: "app-key", body: { on: { on: false } }, signal
    })));
  });

  it("sends a prepared command with the application key and rejects response errors", async () => {
    const transport = transportWithRequest(resourceSnapshot);
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    await client.readSnapshot(new AbortController().signal);
    const [request] = client.prepareCommand({ kind: "set-group", groupId: "room-kitchen", on: false });

    await client.sendCommand(request, new AbortController().signal);

    expect(transport.requestMock).toHaveBeenLastCalledWith({
      bridge: BRIDGE,
      method: "PUT",
      path: "/clip/v2/resource/grouped_light/grouped-kitchen",
      applicationKey: "app-key",
      body: { on: { on: false } },
      signal: expect.any(AbortSignal)
    });

    const failingTransport = transportWithResponses(
      resourceSnapshot,
      { errors: [{ description: "busy" }], data: [] }
    );
    const failingClient = new HueClient({
      transport: failingTransport,
      bridge: BRIDGE,
      applicationKey: "app-key"
    });
    await failingClient.readSnapshot(new AbortController().signal);
    const [failingRequest] = failingClient.prepareCommand({ kind: "set-group", groupId: "room-kitchen", on: false });
    await expect(failingClient.sendCommand(failingRequest, new AbortController().signal)).rejects.toMatchObject({
      code: "api-errors",
      errors: [{ description: "busy" }]
    });
  });

  it("rejects a prepared command whose target is absent or relationally invalid", async () => {
    const transport = transportWithRequest(resourceSnapshot);
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    await client.readSnapshot(new AbortController().signal);

    await expect(client.sendCommand({
      targetId: "light-forged",
      rateClass: "light",
      minimumIntervalMs: 100,
      path: "/clip/v2/resource/light/light-forged",
      body: { on: { on: false } }
    }, new AbortController().signal)).rejects.toMatchObject({ code: "invalid-command" });
    expect(transport.requestMock).toHaveBeenCalledTimes(1);

    const malformed = structuredClone(resourceSnapshot) as {
      errors: unknown[];
      data: Array<Record<string, unknown>>;
    };
    resourceById(malformed.data, "light-pendant").owner = { rid: "device-missing", rtype: "device" };
    const malformedTransport = transportWithRequest(malformed);
    const malformedClient = new HueClient({ transport: malformedTransport, bridge: BRIDGE, applicationKey: "app-key" });
    await malformedClient.readSnapshot(new AbortController().signal);

    await expect(malformedClient.sendCommand({
      targetId: "light-pendant",
      rateClass: "light",
      minimumIntervalMs: 100,
      path: "/clip/v2/resource/light/light-pendant",
      body: { on: { on: false } }
    }, new AbortController().signal)).rejects.toMatchObject({ code: "invalid-command" });
    expect(malformedTransport.requestMock).toHaveBeenCalledTimes(1);
  });

  it("rejects payload fields that are not valid for the prepared command resource kind", async () => {
    const transport = transportWithRequest(resourceSnapshot);
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    await client.readSnapshot(new AbortController().signal);
    const forged = [
      {
        targetId: "light-pendant",
        rateClass: "light" as const,
        minimumIntervalMs: 100,
        path: "/clip/v2/resource/light/light-pendant",
        body: { recall: { action: "active" } }
      },
      {
        targetId: "grouped-kitchen",
        rateClass: "group" as const,
        minimumIntervalMs: 1_000,
        path: "/clip/v2/resource/grouped_light/grouped-kitchen",
        body: { recall: { action: "active" } }
      },
      {
        targetId: "scene-focus",
        rateClass: "scene" as const,
        minimumIntervalMs: 0,
        path: "/clip/v2/resource/scene/scene-focus",
        body: { recall: { action: "dynamic_palette" } }
      }
    ];

    for (const command of forged) {
      await expect(client.sendCommand(command, new AbortController().signal)).rejects.toMatchObject({ code: "invalid-command" });
    }
    expect(transport.requestMock).toHaveBeenCalledTimes(1);
  });
});

describe("HueClient event reconciliation", () => {
  it("deep-merges updates and applies add/delete events by resource UUID", async () => {
    const client = new HueClient({ transport: transportWithRequest(resourceSnapshot), bridge: BRIDGE, applicationKey: "app-key" });
    await client.readSnapshot(new AbortController().signal);

    const snapshot = client.applyEvent(eventUpdate);

    expect(snapshot.lights.find((light) => light.id === "light-pendant")).toMatchObject({
      reachable: false,
      on: false,
      brightnessPercent: 20,
      colorTemperatureMirek: 250,
      color: { x: 0.31, y: 0.33 }
    });
    expect(snapshot.scenes).toEqual([
      { id: "scene-evening", name: "Evening", roomId: "room-kitchen", groupId: "room-kitchen", groupKind: "room" },
      { id: "scene-party", name: "Party", roomId: null, groupId: "zone-downstairs", groupKind: "zone" }
    ]);
  });

  it("reports only command properties explicitly touched by an event", async () => {
    const controller = new AbortController();
    const transport = transportWithRequest(resourceSnapshot);
    transport.openEventStream = vi.fn(async ({ onEvent }) => {
      onEvent(eventUpdate);
    });
    const client = new HueClient({ transport, bridge: BRIDGE, applicationKey: "app-key" });
    await client.readSnapshot(controller.signal);
    const updates: unknown[] = [];

    await client.subscribe({
      signal: controller.signal,
      onSnapshot: (_snapshot, changes) => {
        updates.push(changes);
        controller.abort();
      }
    });

    expect(updates).toEqual([[
      { targetKind: "light", targetId: "light-pendant", properties: ["on", "brightnessPercent"] }
    ]]);
  });

  it("backs off, reloads a full snapshot, and resumes after a dropped event stream", async () => {
    const controller = new AbortController();
    const delays: number[] = [];
    let streamAttempt = 0;
    const transport = transportWithRequest(resourceSnapshot);
    transport.openEventStream = vi.fn(async ({ signal, onEvent }) => {
      streamAttempt += 1;
      if (streamAttempt === 1) {
        onEvent(eventUpdate);
        throw new Error("stream dropped");
      }
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
    });
    const client = new HueClient({
      transport,
      bridge: BRIDGE,
      applicationKey: "app-key",
      reconnectDelaysMs: [25, 50],
      wait: async (milliseconds) => { delays.push(milliseconds); }
    });
    await client.readSnapshot(controller.signal);
    const snapshots: ReturnType<typeof client.applyEvent>[] = [];

    const subscription = client.subscribe({ signal: controller.signal, onSnapshot: (snapshot) => { snapshots.push(snapshot); } });
    await vi.waitFor(() => expect(transport.openEventStream).toHaveBeenCalledTimes(2));
    controller.abort();
    await subscription;

    expect(delays).toEqual([25]);
    expect(transport.requestMock).toHaveBeenCalledTimes(2);
    expect(snapshots[0].lights.find((light) => light.id === "light-pendant")?.on).toBe(false);
    expect(snapshots[1].lights.find((light) => light.id === "light-pendant")?.on).toBe(true);
  });

  it("resets reconnect exhaustion after a resumed stream delivers a valid event", async () => {
    const controller = new AbortController();
    const delays: number[] = [];
    let streamAttempt = 0;
    const transport = transportWithRequest(resourceSnapshot);
    transport.openEventStream = vi.fn(async ({ signal, onEvent }) => {
      streamAttempt += 1;
      if (streamAttempt === 1) throw new Error("first outage");
      if (streamAttempt === 2) {
        onEvent(eventUpdate);
        throw new Error("second outage after recovery");
      }
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
    });
    const client = new HueClient({
      transport,
      bridge: BRIDGE,
      applicationKey: "app-key",
      reconnectDelaysMs: [10],
      wait: async (milliseconds) => { delays.push(milliseconds); }
    });
    await client.readSnapshot(controller.signal);

    const subscription = client.subscribe({ signal: controller.signal, onSnapshot: () => undefined });
    await vi.waitFor(() => expect(transport.openEventStream).toHaveBeenCalledTimes(3));
    controller.abort();
    await expect(subscription).resolves.toBeUndefined();

    expect(delays).toEqual([10, 10]);
  });

  it("retries a failed snapshot reload before resuming the dropped event stream", async () => {
    const controller = new AbortController();
    const delays: number[] = [];
    const operations: string[] = [];
    let reloads = 0;
    let streams = 0;
    const transport: HueTransport = {
      async request<T>(): Promise<T> {
        operations.push("reload");
        reloads += 1;
        if (reloads === 2) throw new Error("bridge is still restarting");
        return structuredClone(resourceSnapshot) as T;
      },
      async openEventStream({ onEvent }): Promise<void> {
        operations.push("stream");
        streams += 1;
        if (streams === 1) throw new Error("stream dropped");
        onEvent(eventUpdate);
        controller.abort();
      }
    };
    const client = new HueClient({
      transport, bridge: BRIDGE, applicationKey: "app-key", reconnectDelaysMs: [25, 50],
      wait: async (milliseconds) => { delays.push(milliseconds); }
    });
    await client.readSnapshot(controller.signal);
    const snapshots: ReturnType<typeof client.applyEvent>[] = [];

    await expect(client.subscribe({
      signal: controller.signal, onSnapshot: (snapshot) => { snapshots.push(snapshot); }
    })).resolves.toBeUndefined();

    expect(operations).toEqual(["reload", "stream", "reload", "reload", "stream"]);
    expect(delays).toEqual([25, 50]);
    expect(snapshots.at(-1)?.lights.find((light) => light.id === "light-pendant")?.brightnessPercent).toBe(20);
  });

  it("bounds failed recovery reloads using the subscription retry budget", async () => {
    const delays: number[] = [];
    let reloads = 0;
    const transport: HueTransport = {
      async request<T>(): Promise<T> {
        reloads += 1;
        throw new Error("bridge offline");
      },
      async openEventStream(): Promise<void> { throw new Error("stream dropped"); }
    };
    const client = new HueClient({
      transport, bridge: BRIDGE, applicationKey: "app-key", reconnectDelaysMs: [25, 50],
      wait: async (milliseconds) => { delays.push(milliseconds); }
    });

    await expect(client.subscribe({
      signal: new AbortController().signal, onSnapshot: () => undefined
    })).rejects.toMatchObject({ code: "stream-reconnect-exhausted" });

    expect(reloads).toBe(2);
    expect(delays).toEqual([25, 50]);
  });
});

interface TestHueTransport extends HueTransport {
  readonly requestMock: ReturnType<typeof vi.fn>;
}

function transportWithRequest(response: unknown): TestHueTransport {
  return transportWithResponses(response);
}

function transportWithResponses(...responses: readonly unknown[]): TestHueTransport {
  const requestMock = vi.fn();
  let responseIndex = 0;
  return {
    requestMock,
    async request<T>(input: Parameters<HueTransport["request"]>[0]): Promise<T> {
      requestMock(input);
      const response = responses[Math.min(responseIndex, responses.length - 1)];
      responseIndex += 1;
      return structuredClone(response) as T;
    },
    openEventStream: vi.fn(async () => undefined)
  };
}

async function* byteChunks(values: readonly string[]): AsyncIterable<Uint8Array> {
  for (const value of values) yield new TextEncoder().encode(value);
}

function resourceById(resources: Array<Record<string, unknown>>, id: string): Record<string, unknown> {
  const resource = resources.find((candidate) => candidate.id === id);
  if (!resource) throw new Error(`Missing fixture resource ${id}.`);
  return resource;
}
