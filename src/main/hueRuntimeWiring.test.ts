import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HueRuntimeSnapshot } from "../shared/hue";
import type { HueServiceClient, HueServiceClientFactory } from "./hueService";
import type { HueTransport } from "./hueTransport";
import { ProviderCoordinator } from "./providerCoordinator";
import {
  bindHueRuntime,
  createHueClientFactory,
  createHueRuntimeService,
  hueConnectionStatus,
  type HueRuntimeServicePort
} from "./hueRuntimeWiring";

const candidate = { id: "bridge-1", name: "Kitchen Bridge", address: "192.168.1.20", port: 443 };
const timestamp = "2026-09-02T18:00:00.000Z";
const fingerprint = Array.from({ length: 32 }, () => "AA").join(":");
const smartHome = {
  bridges: [{ id: "bridge-1", name: "Kitchen Bridge", reachable: true }],
  rooms: [],
  zones: [],
  lights: [],
  scenes: [],
  recentCommands: []
};

describe("Hue runtime wiring", () => {
  it("pins a discovered bridge fingerprint across the physical-button pairing retry", async () => {
    const seenPeers: Array<{ certificateFingerprint256: string | null }> = [];
    const responses: unknown[] = [
      [{ error: { type: 101, address: "", description: "link button not pressed" } }],
      [{ success: { username: "app-key" } }]
    ];
    const factory = createHueClientFactory((options) => ({
      request: async <T>(input: Parameters<HueTransport["request"]>[0]): Promise<T> => {
        seenPeers.push(input.bridge);
        await options.onTrust?.({
          bridgeId: candidate.id,
          address: candidate.address,
          port: candidate.port,
          certificateFingerprint256: fingerprint
        });
        return responses.shift() as T;
      },
      openEventStream: vi.fn()
    }));

    await expect(factory.forPairing(candidate, null).client.pair(new AbortController().signal))
      .resolves.toEqual({ status: "link-button-required" });
    await expect(factory.forPairing(candidate, null).client.pair(new AbortController().signal))
      .resolves.toEqual({ status: "paired", applicationKey: "app-key" });

    expect(seenPeers.map((peer) => peer.certificateFingerprint256)).toEqual([null, fingerprint]);
  });

  it("constructs the service with the exact user-data auth and cache paths", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-hue-runtime-"));
    const connectedClient: HueServiceClient = {
      pair: vi.fn(),
      readSnapshot: vi.fn().mockResolvedValue(smartHome),
      prepareCommand: vi.fn().mockReturnValue([]),
      sendCommand: vi.fn().mockResolvedValue(undefined),
      subscribe: vi.fn(({ signal }) => new Promise<void>((resolve) => {
        signal.addEventListener("abort", () => resolve(), { once: true });
      }))
    };
    const clients: HueServiceClientFactory = {
      forPairing: () => ({
        client: { ...connectedClient, pair: vi.fn().mockResolvedValue({ status: "paired", applicationKey: "app-key" }) },
        trustedPeer: () => ({ ...candidate, bridgeId: candidate.id, certificateFingerprint256: fingerprint })
      }),
      forCredentials: () => connectedClient
    };
    const service = createHueRuntimeService({
      userDataDirectory: root,
      encryption: {
        isAvailable: () => true,
        encrypt: (value) => Buffer.from(`encrypted:${value}`, "utf8").toString("base64"),
        decrypt: (value) => Buffer.from(value, "base64").toString("utf8").replace(/^encrypted:/, "")
      },
      discovery: {
        discover: vi.fn().mockResolvedValue([candidate]),
        validateManualAddress: vi.fn()
      },
      clientFactory: clients,
      now: () => new Date(timestamp)
    });

    try {
      await service.start();
      await service.discoverHueBridges();
      await service.pairHueBridge({ bridgeId: candidate.id });

      const credentialPath = join(root, "auth", "hue-bridge-v1.json");
      const cachePath = join(root, "cache", "hue-state-v1.json");
      await expect(readFile(credentialPath, "utf8")).resolves.toContain(Buffer.from("encrypted:app-key").toString("base64"));
      await expect(readFile(cachePath, "utf8")).resolves.toContain('"bridge-1"');
    } finally {
      service.dispose();
      await rm(root, { recursive: true, force: true });
    }
  });

  it.each([
    ["unconfigured", "needs-action"],
    ["discovering", "connecting"],
    ["link-button-required", "needs-action"],
    ["pairing", "connecting"],
    ["connected", "live"],
    ["offline", "offline"],
    ["error", "error"]
  ] as const)("maps Hue %s to provider %s", (hueState, providerState) => {
    expect(hueConnectionStatus({
      state: hueState,
      bridge: hueState === "unconfigured" ? null : candidate,
      candidates: [],
      linkButtonDeadline: hueState === "link-button-required" ? "2026-09-02T18:00:30.000Z" : null,
      message: hueState === "connected" ? null : "Hue status",
      updatedAt: timestamp
    })).toEqual({
      state: providerState,
      updatedAt: timestamp,
      ...(hueState === "connected" ? {} : { message: "Hue status" })
    });
  });

  it("registers the Hue adapter, projects subscribed status, and owns service lifecycle disposal", async () => {
    let listener: ((snapshot: HueRuntimeSnapshot) => void) | undefined;
    const unsubscribe = vi.fn();
    const service = {
      providerAdapter: {
        id: "hue" as const,
        refresh: vi.fn().mockResolvedValue({ state: "live", updatedAt: timestamp })
      },
      start: vi.fn().mockResolvedValue(runtimeSnapshot("connected")),
      snapshot: vi.fn(() => runtimeSnapshot("connected")),
      subscribe: vi.fn((next) => {
        listener = next;
        return unsubscribe;
      }),
      suspend: vi.fn(),
      resume: vi.fn().mockResolvedValue(runtimeSnapshot("connected")),
      dispose: vi.fn()
    } satisfies HueRuntimeServicePort;
    const coordinator = new ProviderCoordinator();
    const binding = bindHueRuntime(service, coordinator);

    await expect(binding.start()).resolves.toEqual(runtimeSnapshot("connected"));
    listener?.(runtimeSnapshot("offline", "Bridge unavailable"));
    expect(coordinator.snapshot().hue).toEqual({
      state: "offline",
      updatedAt: timestamp,
      message: "Bridge unavailable"
    });
    await expect(coordinator.refresh("hue")).resolves.toEqual({ state: "live", updatedAt: timestamp });

    binding.suspend();
    await expect(binding.resume()).resolves.toEqual(runtimeSnapshot("connected"));
    binding.dispose();
    binding.dispose();
    expect(service.suspend).toHaveBeenCalledTimes(1);
    expect(service.resume).toHaveBeenCalledTimes(1);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(service.dispose).toHaveBeenCalledTimes(1);
  });
});

function runtimeSnapshot(state: "connected" | "offline", message: string | null = null): HueRuntimeSnapshot {
  return {
    connection: {
      state,
      bridge: candidate,
      candidates: [],
      linkButtonDeadline: null,
      message,
      updatedAt: timestamp
    },
    smartHome
  };
}
