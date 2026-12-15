import { join } from "node:path";
import { connectionStatusSchema, type ConnectionSnapshot } from "../shared/contracts";
import type { HueConnectionSnapshot, HueRuntimeSnapshot } from "../shared/hue";
import { HueClient } from "./hueClient";
import { LocalHueDiscovery, type HueDiscovery } from "./hueDiscovery";
import {
  HueService,
  type HueServiceClientFactory,
  type HueServiceOptions
} from "./hueService";
import {
  HueCacheStore,
  HueCredentialStore,
  type EncryptionPort
} from "./hueStore";
import {
  BridgeScopedHueTransport,
  type BridgeScopedHueTransportOptions,
  type HuePeerIdentity,
  type HueTransport
} from "./hueTransport";
import type { ProviderAdapter, ProviderCoordinator } from "./providerCoordinator";

export interface CreateHueRuntimeServiceOptions {
  readonly userDataDirectory: string;
  readonly encryption: EncryptionPort;
  readonly discovery?: HueDiscovery;
  readonly clientFactory?: HueServiceClientFactory;
  readonly now?: HueServiceOptions["now"];
}

export interface HueRuntimeServicePort {
  readonly providerAdapter: ProviderAdapter;
  start(options?: { readonly backgroundRefresh?: boolean }): Promise<HueRuntimeSnapshot>;
  snapshot(): HueRuntimeSnapshot;
  subscribe(listener: (snapshot: HueRuntimeSnapshot) => void): () => void;
  suspend(): void;
  resume(): Promise<HueRuntimeSnapshot>;
  dispose(): void;
}

export interface HueRuntimeBinding {
  start(): Promise<HueRuntimeSnapshot>;
  suspend(): void;
  resume(): Promise<HueRuntimeSnapshot>;
  dispose(): void;
}

export function createHueRuntimeService(options: CreateHueRuntimeServiceOptions): HueService {
  return new HueService({
    discovery: options.discovery ?? new LocalHueDiscovery(),
    credentialStore: new HueCredentialStore({
      filePath: join(options.userDataDirectory, "auth", "hue-bridge-v1.json"),
      encryption: options.encryption
    }),
    cacheStore: new HueCacheStore({
      filePath: join(options.userDataDirectory, "cache", "hue-state-v1.json")
    }),
    clientFactory: options.clientFactory ?? createHueClientFactory(),
    ...(options.now === undefined ? {} : { now: options.now })
  });
}

export function bindHueRuntime(
  service: HueRuntimeServicePort,
  coordinator: Pick<ProviderCoordinator, "register" | "setStatus">
): HueRuntimeBinding {
  coordinator.register(service.providerAdapter);
  let disposed = false;
  const unsubscribe = service.subscribe((snapshot) => {
    if (!disposed) coordinator.setStatus("hue", hueConnectionStatus(snapshot.connection));
  });
  coordinator.setStatus("hue", hueConnectionStatus(service.snapshot().connection));

  return {
    start: () => service.start({ backgroundRefresh: true }),
    suspend: () => service.suspend(),
    resume: () => service.resume(),
    dispose: () => {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      service.dispose();
    }
  };
}

export function hueConnectionStatus(connection: HueConnectionSnapshot): ConnectionSnapshot["hue"] {
  const state = connection.state === "connected"
    ? "live"
    : connection.state === "discovering" || connection.state === "pairing"
      ? "connecting"
      : connection.state === "unconfigured" || connection.state === "link-button-required"
        ? "needs-action"
        : connection.state;
  return connectionStatusSchema.parse({
    state,
    updatedAt: connection.updatedAt,
    ...(connection.message === null ? {} : { message: connection.message })
  });
}

export type HueTransportFactory = (options: BridgeScopedHueTransportOptions) => HueTransport;

export function createHueClientFactory(
  createTransport: HueTransportFactory = (options) => new BridgeScopedHueTransport(options)
): HueServiceClientFactory {
  const pairingPeers = new Map<string, HuePeerIdentity>();
  return {
    forPairing: (candidate, discoveredPeer) => {
      const rememberedPeer = pairingPeers.get(candidate.id);
      const knownPeer = discoveredPeer ?? (rememberedPeer && sameEndpoint(rememberedPeer, candidate) ? rememberedPeer : null);
      let trustedPeer: HuePeerIdentity | null = knownPeer;
      const bridge = knownPeer ?? {
        bridgeId: candidate.id,
        address: candidate.address,
        port: candidate.port,
        certificateFingerprint256: null
      };
      const transport = createTransport({
        onTrust: (peer) => {
          trustedPeer = peer;
          if (sameEndpoint(peer, candidate)) pairingPeers.set(candidate.id, peer);
        }
      });
      return {
        client: new HueClient({ bridge, transport }),
        trustedPeer: () => trustedPeer
      };
    },
    forCredentials: (credentials) => new HueClient({
      credentials,
      transport: createTransport({})
    })
  };
}

function sameEndpoint(
  peer: Pick<HuePeerIdentity, "bridgeId" | "address" | "port">,
  candidate: { readonly id: string; readonly address: string; readonly port: number }
): boolean {
  return peer.bridgeId === candidate.id && peer.address === candidate.address && peer.port === candidate.port;
}
