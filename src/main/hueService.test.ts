import { describe, expect, it } from "vitest";
import type { SmartHomeSnapshot } from "../shared/contracts";
import type { HueBridgeCandidate, HueCommand } from "../shared/hue";
import type { HueEventChange, HueEventProperty, HuePreparedCommand, HueSubscription } from "./hueClient";
import type { HueManualAddressValidation } from "./hueDiscovery";
import type { HueCredentials } from "./hueStore";
import type { HuePeerIdentity } from "./hueTransport";
import { bindHueRuntime } from "./hueRuntimeWiring";
import {
  HueService,
  type HuePairingSession,
  type HueServiceClient,
  type HueServiceOptions
} from "./hueService";

const now = new Date("2026-09-02T18:00:00.000Z");
const candidate: HueBridgeCandidate = {
  id: "bridge-1",
  name: "Living room bridge",
  address: "192.168.1.20",
  port: 443
};
const trustedPeer: HuePeerIdentity = {
  bridgeId: candidate.id,
  address: candidate.address,
  port: candidate.port,
  certificateFingerprint256: "AA:".repeat(31) + "AA"
};
const credentials: HueCredentials = {
  bridgeId: candidate.id,
  bridgeName: candidate.name,
  address: candidate.address,
  port: candidate.port,
  applicationKey: "application-key",
  clientKey: "client-key",
  certificateFingerprint256: trustedPeer.certificateFingerprint256 ?? ""
};

function home(brightnessPercent = 35, on = false): SmartHomeSnapshot {
  return {
    bridges: [{ id: candidate.id, name: candidate.name, reachable: true }],
    rooms: [{
      id: "room-1",
      name: "Living room",
      lightIds: ["light-1"],
      reachable: true,
      on,
      brightnessPercent,
      groupedLightId: "grouped-1"
    }],
    zones: [],
    lights: [{
      id: "light-1",
      name: "Floor lamp",
      reachable: true,
      on,
      brightnessPercent,
      colorTemperatureMirek: 300,
      minimumColorTemperatureMirek: 153,
      maximumColorTemperatureMirek: 500,
      color: { x: 0.31, y: 0.33 }
    }],
    scenes: [{ id: "scene-1", name: "Relax", roomId: "room-1", groupId: "room-1", groupKind: "room" }],
    recentCommands: []
  };
}

function emptyHome(): SmartHomeSnapshot {
  return { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] };
}

function lightChange(...properties: HueEventProperty[]): HueEventChange {
  return { targetKind: "light", targetId: "light-1", properties };
}

class FakeHueClient implements HueServiceClient {
  pairResult: Awaited<ReturnType<HueServiceClient["pair"]>> = {
    status: "paired",
    applicationKey: "application-key",
    clientKey: "client-key"
  };
  pairError: unknown = null;
  reads: Array<SmartHomeSnapshot | Error | Promise<SmartHomeSnapshot>> = [home()];
  readonly sent: HuePreparedCommand[] = [];
  readonly subscriptions: HueSubscription[] = [];
  sendFailures: unknown[] = [];
  sendOperations: Array<Promise<void> | Error> = [];
  allOffTargetIds: string[] = ["grouped-1"];

  async pair(): Promise<Awaited<ReturnType<HueServiceClient["pair"]>>> {
    if (this.pairError) throw this.pairError;
    return this.pairResult;
  }

  async readSnapshot(): Promise<SmartHomeSnapshot> {
    const next = this.reads.length > 1 ? this.reads.shift() : this.reads[0];
    if (next instanceof Error) throw next;
    if (!next) throw new Error("No Hue read result configured");
    return structuredClone(await next);
  }

  prepareCommand(command: HueCommand): readonly HuePreparedCommand[] {
    if (command.kind === "apply-mood") {
      return [{ targetId: command.groupId, rateClass: "mood", minimumIntervalMs: 1000, path: "/clip/v2/resource/scene", body: { lights: command.lights } }];
    }
    if (command.kind === "set-light") {
      return [{
        targetId: command.lightId,
        rateClass: "light",
        minimumIntervalMs: 100,
        path: `/clip/v2/resource/light/${command.lightId}`,
        body: {
          ...(command.on === undefined ? {} : { on: { on: command.on } }),
          ...(command.brightnessPercent === undefined ? {} : { dimming: { brightness: command.brightnessPercent } }),
          ...(command.colorTemperatureMirek === undefined ? {} : { color_temperature: { mirek: command.colorTemperatureMirek } }),
          ...(command.color === undefined ? {} : { color: { xy: command.color } })
        }
      }];
    }
    if (command.kind === "set-group") {
      const targetId = command.groupId === "room-2" ? "grouped-2" : "grouped-1";
      return [{
        targetId,
        rateClass: "group",
        minimumIntervalMs: 1_000,
        path: `/clip/v2/resource/grouped_light/${targetId}`,
        body: {
          ...(command.on === undefined ? {} : { on: { on: command.on } }),
          ...(command.brightnessPercent === undefined ? {} : { dimming: { brightness: command.brightnessPercent } })
        }
      }];
    }
    if (command.kind === "activate-scene") {
      return [{
        targetId: command.sceneId,
        rateClass: "scene",
        minimumIntervalMs: 0,
        path: `/clip/v2/resource/scene/${command.sceneId}`,
        body: { recall: { action: "active" } }
      }];
    }
    return this.allOffTargetIds.map((targetId) => ({
      targetId,
      rateClass: "group",
      minimumIntervalMs: 1_000,
      path: `/clip/v2/resource/grouped_light/${targetId}`,
      body: { on: { on: false } }
    }));
  }

  async sendCommand(command: HuePreparedCommand): Promise<void> {
    this.sent.push(structuredClone(command));
    const operation = this.sendOperations.shift();
    if (operation instanceof Error) throw operation;
    if (operation) await operation;
    const failure = this.sendFailures.shift();
    if (failure) throw failure;
  }

  subscribe(subscription: HueSubscription): Promise<void> {
    this.subscriptions.push(subscription);
    return new Promise<void>((resolve) => {
      if (subscription.signal.aborted) {
        resolve();
        return;
      }
      subscription.signal.addEventListener("abort", () => resolve(), { once: true });
    });
  }

  emit(
    snapshot: SmartHomeSnapshot,
    changes?: readonly HueEventChange[],
    subscriptionIndex = this.subscriptions.length - 1
  ): void {
    const subscription = this.subscriptions[subscriptionIndex];
    if (!subscription) return;
    subscription.onSnapshot(structuredClone(snapshot), changes);
  }
}

function harness(options: {
  readonly storedCredentials?: HueCredentials | null;
  readonly cached?: SmartHomeSnapshot | null;
  readonly connectedClient?: FakeHueClient;
  readonly pairingClient?: FakeHueClient;
  readonly pairingPeer?: HuePeerIdentity;
  readonly discover?: HueServiceOptions["discovery"]["discover"];
} = {}): {
  readonly service: HueService;
  readonly connectedClient: FakeHueClient;
  readonly pairingClient: FakeHueClient;
  readonly published: ReturnType<HueService["snapshot"]>[];
  readonly credentialWrites: HueCredentials[];
  readonly cacheWrites: SmartHomeSnapshot[];
  readonly removals: string[];
  readonly discoveredPeers: Array<HuePeerIdentity | null>;
  setDiscovered(value: readonly HueBridgeCandidate[]): void;
  setManual(value: HueManualAddressValidation): void;
  setCacheWriteFailure(value: Error | null): void;
} {
  const connectedClient = options.connectedClient ?? new FakeHueClient();
  const pairingClient = options.pairingClient ?? new FakeHueClient();
  const credentialWrites: HueCredentials[] = [];
  const cacheWrites: SmartHomeSnapshot[] = [];
  const removals: string[] = [];
  const discoveredPeers: Array<HuePeerIdentity | null> = [];
  let discovered: readonly HueBridgeCandidate[] = [candidate];
  let manual: HueManualAddressValidation = { candidate, peer: trustedPeer };
  let cacheWriteFailure: Error | null = null;
  let commandId = 0;
  const pairingSession: HuePairingSession = {
    client: pairingClient,
    trustedPeer: () => options.pairingPeer ?? trustedPeer
  };
  const serviceOptions: HueServiceOptions = {
    discovery: {
      discover: options.discover ?? (async () => discovered),
      validateManualAddress: async () => manual
    },
    credentialStore: {
      read: async () => options.storedCredentials ?? null,
      write: async (value) => { credentialWrites.push(structuredClone(value)); },
      remove: async () => { removals.push("credentials"); }
    },
    cacheStore: {
      read: async () => structuredClone(options.cached ?? null),
      write: async (value) => {
        cacheWrites.push(structuredClone(value));
        if (cacheWriteFailure) throw cacheWriteFailure;
      },
      remove: async () => { removals.push("cache"); }
    },
    clientFactory: {
      forPairing: (_candidate, peer) => {
        discoveredPeers.push(peer);
        return pairingSession;
      },
      forCredentials: () => connectedClient
    },
    now: () => new Date(now),
    createCommandId: () => `command-${++commandId}`,
    wait: async () => undefined
  };
  const service = new HueService(serviceOptions);
  const published: ReturnType<HueService["snapshot"]>[] = [];
  service.subscribe((snapshot) => published.push(snapshot));
  return {
    service,
    connectedClient,
    pairingClient,
    published,
    credentialWrites,
    cacheWrites,
    removals,
    discoveredPeers,
    setDiscovered: (value) => { discovered = value; },
    setManual: (value) => { manual = value; },
    setCacheWriteFailure: (value) => { cacheWriteFailure = value; }
  };
}

describe("HueService", () => {
  it.each(["success", "offline", "shutdown", "shutdown-abort"] as const)("allows runtime startup before a slow bridge read settles: %s", async (outcome) => {
    const response = deferred<SmartHomeSnapshot>();
    const client = new FakeHueClient();
    client.reads = [response.promise];
    const setup = harness({ storedCredentials: credentials, cached: home(44, true), connectedClient: client });
    const binding = bindHueRuntime(setup.service, { register: () => undefined, setStatus: (_id, status) => status });
    let ready = false;
    const starting = binding.start().then(() => { ready = true; });
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(ready).toBe(true);
      expect(setup.service.snapshot().connection.state).toBe("offline");
      expect(setup.service.snapshot().smartHome.lights[0]?.brightnessPercent).toBe(44);
      if (outcome.startsWith("shutdown")) binding.dispose();
      const publications = setup.published.length;
      if (outcome === "shutdown-abort") response.reject(new DOMException("Shutdown", "AbortError"));
      else if (outcome === "offline") response.reject(new Error("bridge unreachable"));
      else response.resolve(home(75, true));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (outcome.startsWith("shutdown")) expect(setup.published).toHaveLength(publications);
      else {
        expect(setup.service.snapshot().connection.state).toBe(outcome === "success" ? "connected" : "offline");
        expect(setup.service.snapshot().smartHome.lights[0]?.brightnessPercent).toBe(outcome === "success" ? 75 : 44);
      }
    } finally {
      response.resolve(home());
      binding.dispose();
      await starting.catch(() => undefined);
    }
  });

  it("starts unconfigured with an immutable empty snapshot when no credentials exist", async () => {
    const { service } = harness();

    const snapshot = await service.start();

    expect(snapshot).toEqual({
      connection: {
        state: "unconfigured",
        bridge: null,
        candidates: [],
        linkButtonDeadline: null,
        message: null,
        updatedAt: now.toISOString()
      },
      smartHome: emptyHome()
    });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.smartHome.lights)).toBe(true);
  });

  it("restores cached state before a paired startup refresh settles offline", async () => {
    const client = new FakeHueClient();
    client.reads = [new Error("bridge unreachable")];
    const { service, published } = harness({ storedCredentials: credentials, cached: home(44, true), connectedClient: client });

    const snapshot = await service.start();

    expect(published.some((value) => value.connection.state === "offline" && value.smartHome.lights[0]?.brightnessPercent === 44)).toBe(true);
    expect(snapshot.connection.state).toBe("offline");
    expect(snapshot.connection.message).toBe("Hue bridge is offline.");
    expect(snapshot.smartHome.lights[0]?.brightnessPercent).toBe(44);
  });

  it("does not restore a cached projection owned by a different bridge", async () => {
    const client = new FakeHueClient();
    client.reads = [new Error("bridge unreachable")];
    const mismatchedCache = home(44, true);
    mismatchedCache.bridges = [{ id: "bridge-2", name: "Other bridge", reachable: true }];
    const { service } = harness({ storedCredentials: credentials, cached: mismatchedCache, connectedClient: client });

    const snapshot = await service.start();

    expect(snapshot.connection.state).toBe("offline");
    expect(snapshot.smartHome).toEqual(emptyHome());
  });

  it("keeps a successful bridge refresh connected when only the offline cache write fails", async () => {
    const { service, setCacheWriteFailure } = harness({ storedCredentials: credentials });
    setCacheWriteFailure(new Error("disk full"));

    const snapshot = await service.start();

    expect(snapshot.connection.state).toBe("connected");
    expect(snapshot.smartHome.lights[0]?.brightnessPercent).toBe(35);
  });

  it("discovers bridges only on request and returns to unconfigured with candidates", async () => {
    const { service, published, setDiscovered } = harness();
    setDiscovered([candidate]);
    await service.start();

    const snapshot = await service.discoverHueBridges();

    expect(published.some((value) => value.connection.state === "discovering")).toBe(true);
    expect(snapshot.connection.state).toBe("unconfigured");
    expect(snapshot.connection.candidates).toEqual([candidate]);
  });

  it("validates a manual address and preserves its trusted peer for pairing", async () => {
    const { service, discoveredPeers, setManual } = harness();
    setManual({ candidate, peer: trustedPeer });
    await service.start();

    const discovered = await service.discoverHueBridges({ manualAddress: candidate.address });
    await service.pairHueBridge({ bridgeId: candidate.id });

    expect(discovered.connection.candidates).toEqual([candidate]);
    expect(discoveredPeers).toEqual([trustedPeer]);
  });

  it("publishes a bounded link-button-required state for Hue error 101", async () => {
    const pairingClient = new FakeHueClient();
    pairingClient.pairResult = { status: "link-button-required" };
    const { service, credentialWrites } = harness({ pairingClient });
    await service.start();
    await service.discoverHueBridges();

    const snapshot = await service.pairHueBridge({ bridgeId: candidate.id });

    expect(snapshot.connection.state).toBe("link-button-required");
    expect(snapshot.connection.linkButtonDeadline).toBe("2026-09-02T18:00:30.000Z");
    expect(snapshot.connection.message).toBe("Press the Hue Bridge button, then pair again.");
    expect(credentialWrites).toEqual([]);
  });

  it.each(["refresh", "resume"] as const)("preserves the bridge-button prompt through %s", async (action) => {
    const pairingClient = new FakeHueClient();
    pairingClient.pairResult = { status: "link-button-required" };
    const { service, credentialWrites } = harness({ pairingClient });
    try {
      await service.start();
      await service.discoverHueBridges();
      await service.pairHueBridge({ bridgeId: candidate.id });
      if (action === "resume") { service.suspend(); await service.resume(); }
      else await service.refreshHue();
      expect(service.snapshot().connection).toMatchObject({
        state: "link-button-required", bridge: candidate,
        linkButtonDeadline: "2026-09-02T18:00:30.000Z"
      });
      expect(credentialWrites).toEqual([]);
      pairingClient.pairResult = { status: "paired", applicationKey: "application-key", clientKey: "client-key" };
      expect((await service.pairHueBridge({ bridgeId: candidate.id })).connection.state).toBe("connected");
    } finally { service.dispose(); }
  });

  it("makes a sleep-interrupted discovery retryable and ignores its late result", async () => {
    const pending = deferred<readonly HueBridgeCandidate[]>();
    let attempts = 0;
    const { service } = harness({ discover: async () => ++attempts === 1 ? pending.promise : [candidate] });
    try {
      await service.start();
      const discovering = service.discoverHueBridges();
      expect(service.snapshot().connection.state).toBe("discovering");
      service.suspend();
      expect(service.snapshot().connection).toMatchObject({ state: "error", bridge: null });
      expect(service.snapshot().connection.message).toMatch(/interrupted/i);
      await service.resume();
      expect(service.snapshot().connection.state).toBe("error");
      pending.resolve([{ ...candidate, id: "late-bridge" }]);
      await discovering;
      expect(service.snapshot().connection.state).toBe("error");
      expect((await service.discoverHueBridges()).connection.candidates).toEqual([candidate]);
    } finally { pending.resolve([]); service.dispose(); }
  });

  it("makes sleep-interrupted pairing retryable without saving a late credential", async () => {
    const pending = deferred<Awaited<ReturnType<HueServiceClient["pair"]>>>();
    const pairingClient = new FakeHueClient();
    pairingClient.pair = () => pending.promise;
    const { service, credentialWrites } = harness({ pairingClient });
    try {
      await service.start();
      await service.discoverHueBridges();
      const pairing = service.pairHueBridge({ bridgeId: candidate.id });
      service.suspend();
      expect(service.snapshot().connection).toMatchObject({ state: "error", bridge: candidate });
      await service.resume();
      expect(service.snapshot().connection.state).toBe("error");
      pending.resolve({ status: "paired", applicationKey: "late-key" });
      await pairing;
      expect(credentialWrites).toEqual([]);
      expect(service.snapshot().connection.state).toBe("error");
      pairingClient.pair = async () => ({ status: "paired", applicationKey: "new-key" });
      expect((await service.pairHueBridge({ bridgeId: candidate.id })).connection.state).toBe("connected");
      expect(credentialWrites[0]?.applicationKey).toBe("new-key");
    } finally { pending.resolve({ status: "link-button-required" }); service.dispose(); }
  });

  it("persists a successful pairing, performs the initial refresh, caches it, and subscribes", async () => {
    const { service, connectedClient, credentialWrites, cacheWrites, published } = harness();
    connectedClient.reads = [home(62, true)];
    await service.start();
    await service.discoverHueBridges();

    const snapshot = await service.pairHueBridge({ bridgeId: candidate.id });

    expect(published.some((value) => value.connection.state === "pairing")).toBe(true);
    expect(credentialWrites).toEqual([credentials]);
    expect(snapshot.connection.state).toBe("connected");
    expect(snapshot.smartHome.lights[0]?.brightnessPercent).toBe(62);
    expect(cacheWrites.at(-1)?.lights[0]?.brightnessPercent).toBe(62);
    expect(connectedClient.subscriptions).toHaveLength(1);
  });

  it("rejects trust material that is not bound to the selected bridge endpoint", async () => {
    const { service, credentialWrites } = harness({
      pairingPeer: { ...trustedPeer, address: "192.168.1.99" }
    });
    await service.start();
    await service.discoverHueBridges();

    await expect(service.pairHueBridge({ bridgeId: candidate.id })).rejects.toThrow("trust could not be pinned");

    expect(credentialWrites).toEqual([]);
    expect(service.snapshot().connection.state).toBe("error");
  });

  it("treats event snapshots as authoritative and preserves recent command history", async () => {
    const { service, connectedClient } = harness({ storedCredentials: credentials });
    await service.start();
    await service.sendHueCommand({ kind: "set-light", lightId: "light-1", brightnessPercent: 80 });

    connectedClient.emit(home(27, false), [lightChange("brightnessPercent")]);
    await nextTurn();

    const snapshot = service.snapshot();
    expect(snapshot.connection.state).toBe("connected");
    expect(snapshot.smartHome.lights[0]?.brightnessPercent).toBe(27);
    expect(snapshot.smartHome.recentCommands).toHaveLength(1);
    expect(snapshot.smartHome.recentCommands[0]?.status).toBe("succeeded");
  });

  it("keeps event-confirmed resources authoritative when an earlier command response settles later", async () => {
    const send = deferred();
    const client = new FakeHueClient();
    client.sendOperations = [send.promise];
    const { service, cacheWrites } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();

    const command = service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      brightnessPercent: 90
    });
    await nextTurn();
    client.emit(home(40, false), [lightChange("brightnessPercent")]);
    await nextTurn();
    send.resolve();
    await command;

    expect(service.snapshot().smartHome.lights[0]?.brightnessPercent).toBe(40);
    expect(service.snapshot().smartHome.recentCommands[0]?.status).toBe("succeeded");
    expect(cacheWrites.at(-1)?.lights[0]?.brightnessPercent).toBe(40);
  });

  it("accepts a newer command when a stale full refresh that began earlier resolves first", async () => {
    const refreshRead = deferred<SmartHomeSnapshot>();
    const send = deferred();
    const client = new FakeHueClient();
    client.reads = [home(35, false), refreshRead.promise];
    client.sendOperations = [send.promise];
    const { service, cacheWrites } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();

    const refresh = service.refreshHue();
    await nextTurn();
    const command = service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      brightnessPercent: 90
    });
    await nextTurn();
    refreshRead.resolve(home(40, false));
    await refresh;
    send.resolve();
    await command;

    expect(service.snapshot().smartHome.lights[0]?.brightnessPercent).toBe(90);
    expect(cacheWrites.at(-1)?.lights[0]?.brightnessPercent).toBe(90);
  });

  it("does not let a stale full refresh overwrite a newer command that settles first", async () => {
    const refreshRead = deferred<SmartHomeSnapshot>();
    const client = new FakeHueClient();
    client.reads = [home(35, false), refreshRead.promise];
    const { service, cacheWrites } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();

    const refresh = service.refreshHue();
    await nextTurn();
    await service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      brightnessPercent: 90
    });
    refreshRead.resolve(home(40, false));
    await refresh;

    expect(service.snapshot().smartHome.lights[0]?.brightnessPercent).toBe(90);
    expect(cacheWrites.at(-1)?.lights[0]?.brightnessPercent).toBe(90);
  });

  it("accepts a queued command issued before a stale refresh begins", async () => {
    const refreshRead = deferred<SmartHomeSnapshot>();
    const send = deferred();
    const client = new FakeHueClient();
    client.reads = [home(35, false), refreshRead.promise];
    client.sendOperations = [send.promise];
    const { service, cacheWrites } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();

    const command = service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      brightnessPercent: 90
    });
    await nextTurn();
    const refresh = service.refreshHue();
    await nextTurn();
    refreshRead.resolve(home(40, false));
    await refresh;
    send.resolve();
    await command;

    expect(service.snapshot().smartHome.lights[0]?.brightnessPercent).toBe(90);
    expect(cacheWrites.at(-1)?.lights[0]?.brightnessPercent).toBe(90);
  });

  it("preserves the last confirmed value when two protected commands settle success then failure", async () => {
    const refreshRead = deferred<SmartHomeSnapshot>();
    const firstSend = deferred();
    const client = new FakeHueClient();
    client.reads = [home(35, false), refreshRead.promise];
    client.sendOperations = [firstSend.promise, new Error("second command failed")];
    const { service, cacheWrites } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();

    const firstCommand = service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      brightnessPercent: 80
    });
    await nextTurn();
    const secondCommand = service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      brightnessPercent: 90
    });
    const secondFailure = expect(secondCommand).rejects.toThrow("second command failed");
    await nextTurn();
    const refresh = service.refreshHue();
    await nextTurn();

    firstSend.resolve();
    await firstCommand;
    await secondFailure;
    refreshRead.resolve(home(40, false));
    await refresh;

    expect(service.snapshot().smartHome.lights[0]?.brightnessPercent).toBe(80);
    expect(cacheWrites.at(-1)?.lights[0]?.brightnessPercent).toBe(80);
  });

  it("advances event authority only for changed properties", async () => {
    const send = deferred();
    const client = new FakeHueClient();
    client.sendOperations = [send.promise];
    const { service, cacheWrites } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();

    const command = service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      brightnessPercent: 90
    });
    await nextTurn();
    client.emit(home(35, true), [lightChange("on")]);
    await nextTurn();
    send.resolve();
    await command;

    expect(service.snapshot().smartHome.lights[0]).toMatchObject({ on: true, brightnessPercent: 90 });
    expect(cacheWrites.at(-1)?.lights[0]).toMatchObject({ on: true, brightnessPercent: 90 });
  });

  it("does not infer stale untouched properties as event authority", async () => {
    const client = new FakeHueClient();
    const { service, cacheWrites } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();
    await service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      brightnessPercent: 90
    });

    client.emit(home(35, true), [lightChange("on")]);
    await nextTurn();

    expect(service.snapshot().smartHome.lights[0]).toMatchObject({ on: true, brightnessPercent: 90 });
    expect(cacheWrites.at(-1)?.lights[0]).toMatchObject({ on: true, brightnessPercent: 90 });
  });

  it("preserves a newer event property when an older full refresh resolves later", async () => {
    const refreshRead = deferred<SmartHomeSnapshot>();
    const client = new FakeHueClient();
    client.reads = [home(35, false), refreshRead.promise];
    const { service, cacheWrites } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();

    const refresh = service.refreshHue();
    await nextTurn();
    client.emit(home(35, true), [lightChange("on")]);
    await nextTurn();
    refreshRead.resolve(home(35, false));
    await refresh;

    expect(service.snapshot().smartHome.lights[0]?.on).toBe(true);
    expect(cacheWrites.at(-1)?.lights[0]?.on).toBe(true);
  });

  it("publishes optimistic state and commits it after a confirmed command response", async () => {
    const { service, published, cacheWrites } = harness({ storedCredentials: credentials });
    await service.start();

    const snapshot = await service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      on: true,
      brightnessPercent: 78
    });

    expect(published.some((value) => (
      value.smartHome.lights[0]?.brightnessPercent === 78
      && value.smartHome.recentCommands[0]?.status === "pending"
    ))).toBe(true);
    expect(snapshot.smartHome.lights[0]).toMatchObject({ on: true, brightnessPercent: 78 });
    expect(snapshot.smartHome.recentCommands[0]?.status).toBe("succeeded");
    expect(cacheWrites.at(-1)?.lights[0]).toMatchObject({ on: true, brightnessPercent: 78 });
  });

  it("keeps actual bulb state until synchronized mood events arrive and reports failed staging", async () => {
    const staging = deferred();
    const client = new FakeHueClient();
    client.sendOperations = [staging.promise];
    const { service } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();
    const mood = service.sendHueCommand({ kind: "apply-mood", groupId: "room-1", lights: [{ lightId: "light-1", on: true, brightnessPercent: 90 }] });
    await nextTurn();
    expect(service.snapshot().smartHome.lights[0]).toMatchObject({ on: false, brightnessPercent: 35 });
    client.emit(home(47, true), [lightChange("on", "brightnessPercent")]);
    staging.reject(Error("scene staging failed"));
    await expect(mood).rejects.toThrow("scene staging failed");
    expect(service.snapshot().smartHome.lights[0]).toMatchObject({ on: true, brightnessPercent: 47 });
    expect(service.snapshot().smartHome.recentCommands.at(-1)).toMatchObject({ status: "failed", summary: "Apply mood to Living room" });
  });

  it("keeps newer bulb events when a successful mood response arrives afterward", async () => {
    const staging = deferred();
    const client = new FakeHueClient();
    client.sendOperations = [staging.promise];
    const { service } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();
    const mood = service.sendHueCommand({ kind: "apply-mood", groupId: "room-1", lights: [{ lightId: "light-1", on: true, brightnessPercent: 90, color: { x: .5, y: .4 } }] });
    await nextTurn();
    const actual = { ...home(88, true), lights: [{ ...home(88, true).lights[0]!, color: { x: .49, y: .4 } }] };
    client.emit(actual, [lightChange("on", "brightnessPercent", "color")]);
    staging.resolve();
    const result = await mood;
    expect(result.smartHome.lights[0]).toMatchObject({ on: true, brightnessPercent: 88, color: { x: .49, y: .4 } });
    expect(result.smartHome.recentCommands.at(-1)?.status).toBe("succeeded");
  });

  it("keeps a bridge-confirmed command succeeded when only the offline cache write fails", async () => {
    const { service, setCacheWriteFailure } = harness({ storedCredentials: credentials });
    await service.start();
    setCacheWriteFailure(new Error("disk full"));

    const snapshot = await service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      brightnessPercent: 71
    });

    expect(snapshot.smartHome.lights[0]?.brightnessPercent).toBe(71);
    expect(snapshot.smartHome.recentCommands[0]?.status).toBe("succeeded");
  });

  it("rolls a failed optimistic command back to the last bridge-confirmed projection", async () => {
    const client = new FakeHueClient();
    client.sendFailures = [new Error("bridge rejected command")];
    const { service, published, cacheWrites } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();
    const writesBeforeCommand = cacheWrites.length;

    await expect(service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      brightnessPercent: 95
    })).rejects.toThrow("bridge rejected command");

    expect(published.some((value) => value.smartHome.lights[0]?.brightnessPercent === 95)).toBe(true);
    expect(service.snapshot().smartHome.lights[0]?.brightnessPercent).toBe(35);
    expect(service.snapshot().smartHome.recentCommands[0]?.status).toBe("failed");
    expect(cacheWrites).toHaveLength(writesBeforeCommand);
  });

  it("never persists another pending command's optimistic resources as confirmed cache", async () => {
    const send = deferred();
    const client = new FakeHueClient();
    client.sendOperations = [send.promise];
    const { service, cacheWrites } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();

    const command = service.sendHueCommand({
      kind: "set-light",
      lightId: "light-1",
      brightnessPercent: 90
    });
    await nextTurn();
    client.emit(home(40, false), [lightChange("brightnessPercent")]);
    await nextTurn();
    const cachedAfterEvent = structuredClone(cacheWrites.at(-1));
    send.reject(new Error("bridge rejected command"));
    await expect(command).rejects.toThrow("bridge rejected command");

    expect(cachedAfterEvent?.lights[0]?.brightnessPercent).toBe(40);
    expect(cachedAfterEvent?.recentCommands).toEqual([]);
  });

  it("does not let an older multi-target completion overwrite a newer merged property intent", async () => {
    const firstSend = deferred();
    const client = new FakeHueClient();
    client.allOffTargetIds = ["grouped-2", "grouped-1", "grouped-3"];
    client.sendOperations = [firstSend.promise];
    const { service, cacheWrites } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();

    const olderAllOff = service.sendHueCommand({ kind: "all-off" });
    await nextTurn();
    const newerRoomOn = service.sendHueCommand({ kind: "set-group", groupId: "room-1", on: true });
    await nextTurn();
    firstSend.resolve();
    await Promise.all([olderAllOff, newerRoomOn]);

    expect(client.sent.map((command) => [command.targetId, command.body])).toEqual([
      ["grouped-2", { on: { on: false } }],
      ["grouped-1", { on: { on: true } }],
      ["grouped-3", { on: { on: false } }]
    ]);
    expect(service.snapshot().smartHome.rooms[0]?.on).toBe(true);
    expect(cacheWrites.at(-1)?.rooms[0]?.on).toBe(true);
  });

  it("keeps only the 20 most recent semantic commands", async () => {
    const { service } = harness({ storedCredentials: credentials });
    await service.start();

    for (let brightnessPercent = 1; brightnessPercent <= 21; brightnessPercent += 1) {
      await service.sendHueCommand({ kind: "set-light", lightId: "light-1", brightnessPercent });
    }

    const commands = service.snapshot().smartHome.recentCommands;
    expect(commands).toHaveLength(20);
    expect(commands.map((command) => command.id)).toEqual(
      Array.from({ length: 20 }, (_value, index) => `command-${index + 2}`)
    );
  });

  it("disconnects only Hue persistence, cancels live work, and clears state", async () => {
    const { service, connectedClient, removals } = harness({ storedCredentials: credentials, cached: home() });
    await service.start();
    const subscriptionSignal = connectedClient.subscriptions[0]?.signal;

    const snapshot = await service.disconnectHue();

    expect(removals).toEqual(["credentials", "cache"]);
    expect(subscriptionSignal?.aborted).toBe(true);
    expect(snapshot.connection.state).toBe("unconfigured");
    expect(snapshot.smartHome).toEqual(emptyHome());
  });

  it("suspends the live stream and refreshes before resubscribing on resume", async () => {
    const client = new FakeHueClient();
    client.reads = [home(35), home(66, true)];
    const { service } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();
    const firstSignal = client.subscriptions[0]?.signal;

    service.suspend();
    expect(firstSignal?.aborted).toBe(true);
    expect(service.snapshot().connection.state).toBe("offline");

    const resumed = await service.resume();
    expect(resumed.connection.state).toBe("connected");
    expect(resumed.smartHome.lights[0]?.brightnessPercent).toBe(66);
    expect(client.subscriptions).toHaveLength(2);
  });

  it("exposes a fixed hue provider adapter and maps a successful refresh to live", async () => {
    const client = new FakeHueClient();
    client.reads = [home(), home(52, true)];
    const { service } = harness({ storedCredentials: credentials, connectedClient: client });
    await service.start();

    const result = await service.providerAdapter.refresh(new AbortController().signal);

    expect(service.providerAdapter.id).toBe("hue");
    expect(result).toEqual({ state: "live", updatedAt: now.toISOString() });
  });

  it("disposes idempotently, aborts subscriptions, and rejects later operations without publishing", async () => {
    const { service, connectedClient, published } = harness({ storedCredentials: credentials });
    await service.start();
    const signal = connectedClient.subscriptions[0]?.signal;
    const publicationCount = published.length;

    service.dispose();
    service.dispose();

    expect(signal?.aborted).toBe(true);
    await expect(service.refreshHue()).rejects.toThrow("Hue service is disposed");
    expect(published).toHaveLength(publicationCount);
  });
});

async function nextTurn(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

function deferred<T = void>(): { readonly promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}
