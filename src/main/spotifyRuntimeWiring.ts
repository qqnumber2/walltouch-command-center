import { join } from "node:path";
import { dirname } from "node:path";
import { mkdir, readFile, rm } from "node:fs/promises";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";
import { connectionStatusSchema, mediaSnapshotSchema, type MediaSnapshot, type ConnectionSnapshot } from "../shared/contracts";
import {
  spotifyClientIdSchema,
  spotifyRuntimeSnapshotSchema,
  type SpotifyConnectionSnapshot,
  type SpotifyRuntimeSnapshot
} from "../shared/spotify";
import type { SpotifyHttpPort, SpotifyHttpResponse } from "./spotifyClient";
import type {
  SpotifyClientConfigurationPort,
  SpotifyServicePort,
  SpotifyStateCachePort
} from "./spotifyService";
import type { ProviderAdapter, ProviderCoordinator } from "./providerCoordinator";
import type { SpotifyArtworkCache, SpotifyArtworkPayload } from "./spotifyArtworkCache";

const spotifyApiBaseUrl = "https://api.spotify.com/v1";
const maxSpotifyResponseBytes = 2 * 1024 * 1024;
const maxSpotifyRequestBytes = 64 * 1024;
const maxSpotifyStateBytes = 2 * 1024 * 1024;
const spotifyArtworkCapabilityPattern = /^walltouch-media:\/\/spotify\/[a-f0-9]{64}$/;
const spotifyStateDocumentSchema = z.strictObject({
  version: z.literal(1),
  clientId: spotifyClientIdSchema.nullable(),
  snapshot: spotifyRuntimeSnapshotSchema.nullable()
});
type SpotifyStateDocument = z.infer<typeof spotifyStateDocumentSchema>;

export interface SpotifyRuntimePaths {
  readonly tokenFilePath: string;
  readonly snapshotFilePath: string;
  readonly artworkDirectoryPath: string;
}

export interface SpotifyRuntimeServicePort extends SpotifyServicePort {
  readonly providerAdapter: ProviderAdapter;
  start(options?: { readonly backgroundRefresh?: boolean }): Promise<SpotifyRuntimeSnapshot>;
  suspend(): void;
  resume(): Promise<SpotifyRuntimeSnapshot>;
  dispose(): void;
}

export interface SpotifyRuntimeBinding {
  start(): Promise<SpotifyRuntimeSnapshot>;
  suspend(): void;
  resume(): Promise<SpotifyRuntimeSnapshot>;
  dispose(): void;
}

export type SpotifyFetch = (input: string | URL, init?: RequestInit) => Promise<Response>;
export type SpotifyArtworkReader = Pick<SpotifyArtworkCache, "read">;
export interface SpotifyStatePorts {
  readonly configuration: SpotifyClientConfigurationPort;
  readonly cache: SpotifyStateCachePort;
}

export function spotifyRuntimePaths(userDataDirectory: string): SpotifyRuntimePaths {
  return {
    tokenFilePath: join(userDataDirectory, "auth", "spotify-token-v1.json"),
    snapshotFilePath: join(userDataDirectory, "cache", "spotify-state-v1.json"),
    artworkDirectoryPath: join(userDataDirectory, "cache", "spotify-artwork-v1")
  };
}

export function createSpotifyStatePorts(filePath: string): SpotifyStatePorts {
  const store = new SpotifyStateDocumentStore(filePath);
  return {
    configuration: {
      read: async () => (await store.read()).clientId,
      write: async (clientId) => {
        const validated = clientId === null ? null : spotifyClientIdSchema.parse(clientId);
        await store.update((current) => ({ ...current, clientId: validated }));
      }
    },
    cache: {
      read: async () => (await store.read()).snapshot,
      write: async (snapshot) => {
        const validated = spotifyRuntimeSnapshotSchema.parse(snapshot);
        await store.update((current) => ({ ...current, snapshot: validated }));
      },
      delete: async () => store.update((current) => ({ ...current, snapshot: null }))
    }
  };
}

export function bindSpotifyRuntime(
  service: SpotifyRuntimeServicePort,
  coordinator: Pick<ProviderCoordinator, "register" | "setStatus">
): SpotifyRuntimeBinding {
  coordinator.register(service.providerAdapter);
  let disposed = false;
  const unsubscribe = service.subscribe((snapshot) => {
    if (disposed) return;
    coordinator.setStatus("spotify", spotifyConnectionStatus(snapshot.connection));
  });
  coordinator.setStatus("spotify", spotifyConnectionStatus(service.snapshot().connection));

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

export function spotifyConnectionStatus(connection: SpotifyConnectionSnapshot): ConnectionSnapshot["spotify"] {
  const state = connection.state === "connected"
    ? "live"
    : connection.state === "authorizing"
      ? "connecting"
      : connection.state === "unconfigured" || connection.state === "premium-required" || connection.state === "access-denied" || connection.state === "needs-action"
        ? "needs-action"
        : connection.state;
  return connectionStatusSchema.parse({
    state,
    updatedAt: connection.updatedAt,
    ...(connection.message === null ? {} : { message: connection.message })
  });
}

export function projectSpotifyRuntime(snapshot: SpotifyRuntimeSnapshot): {
  readonly media: MediaSnapshot;
  readonly connection: ConnectionSnapshot["spotify"];
} {
  const validated = spotifyRuntimeSnapshotSchema.parse(snapshot);
  return Object.freeze({
    // Spotify's richer device objects are not the shared dashboard contract.
    // Project explicitly so connected/cached devices cannot break every snapshot.
    media: mediaSnapshotSchema.parse({
      ...validated.media,
      selectedDevice: validated.media.selectedDevice ? dashboardDevice(validated.media.selectedDevice) : null,
      devices: validated.media.devices?.map(dashboardDevice)
    }),
    connection: spotifyConnectionStatus(validated.connection)
  });
}

function dashboardDevice<T extends { id: string | null; name: string; available: boolean; active: boolean; restricted: boolean; supportsVolume: boolean }>(device: T) {
  return { id: device.id, name: device.name, available: device.available, active: device.active,
    restricted: device.restricted, supportsVolume: device.supportsVolume };
}

export function createSpotifyHttpPort(request: SpotifyFetch = fetch): SpotifyHttpPort {
  return {
    request: async (input): Promise<SpotifyHttpResponse> => {
      const url = spotifyApiUrl(input.path, input.query);
      const accessToken = parseAccessToken(input.accessToken);
      const headers = new Headers({ authorization: `Bearer ${accessToken}` });
      let body: string | undefined;
      if (input.body !== undefined) {
        body = JSON.stringify(input.body);
        if (Buffer.byteLength(body) > maxSpotifyRequestBytes) throw new Error("Spotify API request exceeds the byte limit");
        headers.set("content-type", "application/json");
      }
      const response = await request(url.toString(), {
        method: input.method,
        headers,
        ...(body === undefined ? {} : { body }),
        redirect: "error",
        signal: input.signal
      });
      return readSpotifyHttpResponse(response);
    }
  };
}

export async function readSpotifyArtworkCapability(
  cache: SpotifyArtworkReader,
  requestUrl: string
): Promise<SpotifyArtworkPayload | null> {
  if (!spotifyArtworkCapabilityPattern.test(requestUrl)) return null;
  return cache.read(requestUrl);
}

function spotifyApiUrl(path: string, query: URLSearchParams | undefined): URL {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\") || path.includes("?") || path.includes("#")) {
    throw new Error("Invalid Spotify API path");
  }
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(path);
  } catch {
    throw new Error("Invalid Spotify API path");
  }
  if (decodedPath.split("/").some((segment) => segment === "." || segment === "..")) {
    throw new Error("Invalid Spotify API path");
  }
  const url = new URL(`${spotifyApiBaseUrl}${path}`);
  if (url.origin !== "https://api.spotify.com" || !url.pathname.startsWith("/v1/")) {
    throw new Error("Invalid Spotify API path");
  }
  if (query) url.search = query.toString();
  return url;
}

function parseAccessToken(value: string): string {
  const containsControlCharacter = [...value].some((character) => {
    const code = character.charCodeAt(0);
    return code <= 31 || code === 127;
  });
  if (value.length < 1 || value.length > 16_384 || containsControlCharacter) {
    throw new Error("Invalid Spotify access token");
  }
  return value;
}

async function readSpotifyHttpResponse(response: Response): Promise<SpotifyHttpResponse> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > maxSpotifyResponseBytes) {
    throw new Error("Spotify API response exceeds the byte limit");
  }
  if (response.status === 204) return { status: response.status, headers: response.headers, body: null };
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength > maxSpotifyResponseBytes) throw new Error("Spotify API response exceeds the byte limit");
  const text = bytes.toString("utf8");
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text) as unknown;
    } catch {
      body = text;
    }
  }
  return { status: response.status, headers: response.headers, body };
}

class SpotifyStateDocumentStore {
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly filePath: string) {}

  async read(): Promise<SpotifyStateDocument> {
    await this.queue;
    return this.readFile();
  }

  update(mutate: (current: SpotifyStateDocument) => SpotifyStateDocument): Promise<void> {
    const next = this.queue.then(async () => {
      const updated = spotifyStateDocumentSchema.parse(mutate(await this.readFile()));
      if (updated.clientId === null && updated.snapshot === null) {
        await rm(this.filePath, { force: true });
        return;
      }
      const serialized = `${JSON.stringify(updated)}\n`;
      if (Buffer.byteLength(serialized) > maxSpotifyStateBytes) throw new Error("Spotify state exceeds the byte limit");
      await mkdir(dirname(this.filePath), { recursive: true });
      await writeFileAtomic(this.filePath, serialized, { encoding: "utf8", fsync: true });
    });
    this.queue = next.then(() => undefined, () => undefined);
    return next;
  }

  private async readFile(): Promise<SpotifyStateDocument> {
    try {
      const bytes = await readFile(this.filePath);
      if (bytes.byteLength > maxSpotifyStateBytes) return emptySpotifyStateDocument();
      return spotifyStateDocumentSchema.parse(JSON.parse(bytes.toString("utf8")) as unknown);
    } catch {
      return emptySpotifyStateDocument();
    }
  }
}

function emptySpotifyStateDocument(): SpotifyStateDocument {
  return { version: 1, clientId: null, snapshot: null };
}
