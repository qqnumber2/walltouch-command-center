import type { ConnectionStatus, ProviderAdapter } from "./providerCoordinator";
import type { SpotifyRuntimeSnapshot } from "../shared/spotify";
import { mediaSnapshotSchema } from "../shared/contracts";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  bindSpotifyRuntime,
  createSpotifyHttpPort,
  createSpotifyStatePorts,
  projectSpotifyRuntime,
  readSpotifyArtworkCapability,
  spotifyConnectionStatus,
  spotifyRuntimePaths,
  type SpotifyRuntimeServicePort
} from "./spotifyRuntimeWiring";

const runtimeSnapshot = createSnapshot();

describe("Spotify runtime wiring", () => {
  it("uses the versioned private auth, cache, and artwork paths", () => {
    expect(spotifyRuntimePaths("C:\\WallTouch User Data")).toEqual({
      tokenFilePath: "C:\\WallTouch User Data\\auth\\spotify-token-v1.json",
      snapshotFilePath: "C:\\WallTouch User Data\\cache\\spotify-state-v1.json",
      artworkDirectoryPath: "C:\\WallTouch User Data\\cache\\spotify-artwork-v1"
    });
  });

  it("persists the public client ID and renderer-safe cache in one bounded state document", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-spotify-wiring-"));
    const filePath = join(directory, "cache", "spotify-state-v1.json");
    const clientId = "0123456789abcdef0123456789abcdef";
    try {
      const ports = createSpotifyStatePorts(filePath);
      await expect(ports.configuration.read()).resolves.toBeNull();
      await expect(ports.cache.read()).resolves.toBeNull();
      await ports.configuration.write(clientId);
      await ports.cache.write(runtimeSnapshot);

      const restored = createSpotifyStatePorts(filePath);
      await expect(restored.configuration.read()).resolves.toBe(clientId);
      await expect(restored.cache.read()).resolves.toEqual(runtimeSnapshot);
      await restored.cache.delete();
      await expect(createSpotifyStatePorts(filePath).configuration.read()).resolves.toBe(clientId);
      await expect(createSpotifyStatePorts(filePath).cache.read()).resolves.toBeNull();
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("projects Spotify media and health for the validated application snapshot", () => {
    expect(projectSpotifyRuntime(runtimeSnapshot)).toEqual({
      media: runtimeSnapshot.media,
      connection: { state: "needs-action", updatedAt: null }
    });
  });

  it.each(["speaker-1", null])("projects connected playback devices into the dashboard contract (selected id %s)", (selectedId) => {
    const device = { id: "speaker-1", name: "Kitchen", available: true, active: true,
      restricted: false, supportsVolume: true, kind: "speaker" as const, volumePercent: 42 };
    const snapshot = createSnapshot();
    snapshot.media.selectedDevice = { ...device, id: selectedId };
    snapshot.media.devices = [device];
    snapshot.devices = [device];
    const projected = projectSpotifyRuntime(snapshot);
    expect(() => mediaSnapshotSchema.parse(projected.media)).not.toThrow();
    expect(projected.media.selectedDevice).toMatchObject({ id: selectedId, name: "Kitchen", supportsVolume: true });
    expect(projected.media.devices).toHaveLength(1);
    expect(snapshot.media.selectedDevice).toHaveProperty("volumePercent", 42);
  });

  it.each([
    ["unconfigured", "needs-action"],
    ["authorizing", "connecting"],
    ["connected", "live"],
    ["offline", "offline"],
    ["premium-required", "needs-action"],
    ["access-denied", "needs-action"],
    ["needs-action", "needs-action"],
    ["error", "error"]
  ] as const)("maps %s to provider health %s", (state, expected) => {
    expect(spotifyConnectionStatus({
      ...runtimeSnapshot.connection,
      state,
      clientIdConfigured: state !== "unconfigured",
      account: state === "connected" ? { id: "account-1", displayName: "Household" } : null,
      authorizationExpiresAt: state === "authorizing" ? "2026-09-02T18:02:00.000Z" : null,
      message: state === "connected" ? null : "Spotify status"
    })).toEqual({ state: expected, updatedAt: null, ...(state === "connected" ? {} : { message: "Spotify status" }) });
  });

  it("registers the provider, publishes service changes, and owns lifecycle exactly once", async () => {
    let listener: ((snapshot: SpotifyRuntimeSnapshot) => void) | undefined;
    const service = {
      providerAdapter: providerAdapter(),
      snapshot: vi.fn(() => runtimeSnapshot),
      subscribe: vi.fn((next: (snapshot: SpotifyRuntimeSnapshot) => void) => {
        listener = next;
        return vi.fn();
      }),
      start: vi.fn(async () => runtimeSnapshot),
      suspend: vi.fn(),
      resume: vi.fn(async () => runtimeSnapshot),
      dispose: vi.fn(),
      command: vi.fn(),
      setSurface: vi.fn()
    } satisfies SpotifyRuntimeServicePort;
    const publishSnapshot = vi.fn();
    const coordinator = {
      register: vi.fn(),
      setStatus: vi.fn<(id: "spotify", status: ConnectionStatus) => ConnectionStatus>((_id, status) => {
        publishSnapshot();
        return status;
      })
    };

    const binding = bindSpotifyRuntime(service, coordinator);
    expect(coordinator.register).toHaveBeenCalledWith(service.providerAdapter);
    expect(coordinator.setStatus).toHaveBeenCalledWith("spotify", { state: "needs-action", updatedAt: null });
    publishSnapshot.mockClear();

    await expect(binding.start()).resolves.toEqual(runtimeSnapshot);
    binding.suspend();
    await expect(binding.resume()).resolves.toEqual(runtimeSnapshot);
    listener?.({ ...runtimeSnapshot, connection: { ...runtimeSnapshot.connection, message: "Configure Spotify" } });
    expect(coordinator.setStatus).toHaveBeenLastCalledWith("spotify", {
      state: "needs-action",
      updatedAt: null,
      message: "Configure Spotify"
    });
    expect(publishSnapshot).toHaveBeenCalledTimes(1);

    binding.dispose();
    binding.dispose();
    expect(service.dispose).toHaveBeenCalledTimes(1);
    expect(service.subscribe.mock.results[0]?.value).toHaveBeenCalledTimes(1);
    listener?.(runtimeSnapshot);
    expect(publishSnapshot).toHaveBeenCalledTimes(1);
  });

  it("sends bounded Spotify API requests only to the fixed v1 origin", async () => {
    const request = vi.fn<(input: string | URL, init?: RequestInit) => Promise<Response>>(
      async () => new Response(JSON.stringify({ devices: [] }), {
        status: 200,
        headers: { "content-type": "application/json", "content-length": "14" }
      })
    );
    const http = createSpotifyHttpPort(request);
    const signal = new AbortController().signal;

    await expect(http.request({
      method: "GET",
      path: "/me/player/devices",
      query: new URLSearchParams({ market: "US" }),
      accessToken: "access-token",
      signal
    })).resolves.toMatchObject({ status: 200, body: { devices: [] } });
    expect(request).toHaveBeenCalledWith("https://api.spotify.com/v1/me/player/devices?market=US", {
      method: "GET",
      headers: expect.any(Headers),
      redirect: "error",
      signal
    });
    const headers = request.mock.calls[0]?.[1]?.headers as Headers;
    expect(headers.get("authorization")).toBe("Bearer access-token");

    for (const path of ["https://attacker.example/v1/me", "//attacker.example/me", "/../accounts", "/me?url=https://attacker.example"] ) {
      await expect(http.request({ method: "GET", path, accessToken: "access-token", signal })).rejects.toThrow("Invalid Spotify API path");
    }
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("rejects oversized Spotify API responses before parsing", async () => {
    const http = createSpotifyHttpPort(async () => new Response("{}", {
      headers: { "content-type": "application/json", "content-length": String(2 * 1024 * 1024 + 1) }
    }));

    await expect(http.request({
      method: "GET",
      path: "/me",
      accessToken: "access-token",
      signal: new AbortController().signal
    })).rejects.toThrow("Spotify API response exceeds the byte limit");
  });

  it("reads only registered Spotify artwork capabilities", async () => {
    const hash = "a".repeat(64);
    const capability = `walltouch-media://spotify/${hash}`;
    const cache = { read: vi.fn(async () => ({ bytes: Buffer.from([1, 2, 3]), contentType: "image/png" })) };

    await expect(readSpotifyArtworkCapability(cache, capability)).resolves.toEqual({
      bytes: Buffer.from([1, 2, 3]),
      contentType: "image/png"
    });
    expect(cache.read).toHaveBeenCalledWith(capability);

    for (const requestUrl of [
      "https://i.scdn.co/image/secret",
      "walltouch-media://spotify/access-token",
      `${capability}?url=https://attacker.example`,
      `walltouch-media://spotify/${hash}/extra`,
      `walltouch-media://photo/${hash}`
    ]) {
      await expect(readSpotifyArtworkCapability(cache, requestUrl)).resolves.toBeNull();
    }
    expect(cache.read).toHaveBeenCalledTimes(1);
  });
});

function createSnapshot(): SpotifyRuntimeSnapshot {
  return {
    connection: {
      state: "unconfigured",
      clientIdConfigured: false,
      account: null,
      authorizationExpiresAt: null,
      message: null,
      updatedAt: null
    },
    media: {
      currentItem: null,
      playbackState: "stopped",
      progressSeconds: 0,
      volumePercent: 0,
      queuePreview: [],
      selectedDevice: null,
      savedContent: [],
      devices: [],
      shuffle: false,
      repeat: "off",
      restrictions: [],
      confirmedAt: "2026-09-02T18:00:00.000Z",
      stale: true
    },
    devices: [],
    playlists: [],
    search: null,
    commands: []
  };
}

function providerAdapter(): ProviderAdapter {
  return {
    id: "spotify",
    refresh: vi.fn(async (signal: AbortSignal) => {
      void signal;
      return { state: "live" as const, updatedAt: null };
    })
  };
}
