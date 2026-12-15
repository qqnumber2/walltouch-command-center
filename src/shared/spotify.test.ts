import { describe, expect, it } from "vitest";
import {
  spotifyCommandRequestSchema,
  spotifyCommandSchema,
  spotifyConfigureClientRequestSchema,
  spotifyConnectionSnapshotSchema,
  spotifyDeviceSchema,
  spotifyRuntimeSnapshotSchema,
  spotifyPlaylistsRequestSchema,
  spotifyPlaylistPageSchema,
  spotifySearchRequestSchema,
  spotifySurfaceRequestSchema,
  type SpotifyCommand,
  type SpotifyRuntimeSnapshot,
  type SpotifyShellApi
} from "./spotify";

const timestamp = "2026-09-02T16:30:00.000Z";

it("validates library request defaults and directional bounded page metadata", () => {
  expect(spotifyPlaylistsRequestSchema.parse({})).toEqual({ offset: 0 });
  expect(spotifyPlaylistPageSchema.parse({ offset: 24, total: 25, nextOffset: null, previousOffset: 0 })).toEqual({ offset: 24, total: 25, nextOffset: null, previousOffset: 0 });
  for (const page of [
    { offset: 24, total: 25, nextOffset: 0, previousOffset: 0 },
    { offset: 24, total: 25, nextOffset: null, previousOffset: 24 },
    { offset: 0, total: 25, nextOffset: 25, previousOffset: null },
    { offset: 100001, total: 25, nextOffset: null, previousOffset: null }
  ]) expect(spotifyPlaylistPageSchema.safeParse(page).success).toBe(false);
});

const disconnectedSpotifyRuntime = {
  connection: {
    state: "unconfigured" as const,
    clientIdConfigured: false,
    account: null,
    authorizationExpiresAt: null,
    message: null,
    updatedAt: null
  },
  media: {
    currentItem: null,
    playbackState: "stopped" as const,
    progressSeconds: 0,
    volumePercent: 0,
    queuePreview: [],
    selectedDevice: null,
    savedContent: [],
    devices: [],
    shuffle: false,
    repeat: "off" as const,
    restrictions: [],
    confirmedAt: timestamp,
    stale: false
  },
  devices: [],
  playlists: [],
  search: null,
  commands: []
};

describe("Spotify contracts", () => {
  it("validates optional successful search identity and bounded browse-local errors while accepting legacy caches", () => {
    const search = { query: "morning", items: [], updatedAt: timestamp };
    expect(spotifyRuntimeSnapshotSchema.safeParse({ ...disconnectedSpotifyRuntime, search }).success).toBe(true);
    const request = { query: "morning", types: ["album"], limit: 10, offset: 0 };
    expect(spotifyRuntimeSnapshotSchema.parse({ ...disconnectedSpotifyRuntime, search: { ...search, request }, searchError: "Retry search." }).search?.request).toEqual(request);
    expect(spotifyRuntimeSnapshotSchema.safeParse({ ...disconnectedSpotifyRuntime, searchError: "x".repeat(161) }).success).toBe(false);
    expect(spotifyRuntimeSnapshotSchema.safeParse({ ...disconnectedSpotifyRuntime, search: { ...search, request: { ...request, offset: 1001 } } }).success).toBe(false);
  });
  it("accepts only strict semantic playback commands", () => {
    expect(spotifyCommandSchema.parse({ kind: "volume", volumePercent: 35 })).toEqual({ kind: "volume", volumePercent: 35 });
    expect(spotifyCommandSchema.parse({
      kind: "play",
      contextUri: "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M",
      positionMs: 2_500
    })).toEqual({
      kind: "play",
      contextUri: "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M",
      positionMs: 2_500
    });
    expect(spotifyCommandSchema.parse({ kind: "add-to-queue", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" })).toEqual({
      kind: "add-to-queue",
      uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC"
    });

    const rejected = [
      { kind: "play", url: "https://example.com", accessToken: "secret" },
      { kind: "play", contextUri: "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M", uris: ["spotify:track:4uLU6hMCjMI75M1A2tKUQC"] },
      { kind: "seek", positionMs: -1 },
      { kind: "volume", volumePercent: 101 },
      { kind: "transfer-device", deviceId: "", play: true },
      { kind: "add-to-queue", uri: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" }
    ];
    for (const command of rejected) expect.soft(spotifyCommandSchema.safeParse(command).success).toBe(false);
  });

  it("parses a credential-free disconnected runtime with a neutral media projection", () => {
    const parsed = spotifyRuntimeSnapshotSchema.parse(disconnectedSpotifyRuntime);
    expect(parsed.media.currentItem).toBeNull();
    expect(parsed.connection.state).toBe("unconfigured");
    expect(spotifyRuntimeSnapshotSchema.safeParse({
      ...disconnectedSpotifyRuntime,
      accessToken: "secret"
    }).success).toBe(false);
    expect(spotifyRuntimeSnapshotSchema.safeParse({
      ...disconnectedSpotifyRuntime,
      connection: { ...disconnectedSpotifyRuntime.connection, rawProviderPayload: {} }
    }).success).toBe(false);
  });

  it("allows only the selected Spotify playback device to omit its ID", () => {
    const selectedWithoutId = {
      id: null,
      name: "Kitchen PC",
      available: true,
      active: true,
      kind: "computer" as const,
      restricted: false,
      supportsVolume: true,
      volumePercent: 42
    };
    const runtime = {
      ...disconnectedSpotifyRuntime,
      media: {
        ...disconnectedSpotifyRuntime.media,
        selectedDevice: selectedWithoutId
      }
    };

    expect(spotifyRuntimeSnapshotSchema.parse(runtime).media.selectedDevice).toEqual(selectedWithoutId);
    expect(spotifyRuntimeSnapshotSchema.safeParse({
      ...runtime,
      devices: [selectedWithoutId]
    }).success).toBe(false);
    expect(spotifyCommandSchema.safeParse({ kind: "transfer-device", deviceId: null, play: true }).success).toBe(false);
  });

  it("requires authorization deadlines only while authorizing", () => {
    const authorizing = {
      ...disconnectedSpotifyRuntime.connection,
      state: "authorizing",
      clientIdConfigured: true,
      authorizationExpiresAt: "2026-09-02T16:32:00.000Z",
      message: "Finish signing in to Spotify.",
      updatedAt: timestamp
    } as const;
    expect(spotifyConnectionSnapshotSchema.safeParse(authorizing).success).toBe(true);
    expect(spotifyConnectionSnapshotSchema.safeParse({ ...authorizing, authorizationExpiresAt: null }).success).toBe(false);
    expect(spotifyConnectionSnapshotSchema.safeParse({ ...authorizing, clientIdConfigured: false }).success).toBe(false);
    expect(spotifyConnectionSnapshotSchema.safeParse({
      ...authorizing,
      state: "connected",
      authorizationExpiresAt: timestamp,
      account: { id: "spotify-user", displayName: "Home" }
    }).success).toBe(false);
  });

  it("bounds and deduplicates explicit search requests", () => {
    expect(spotifySearchRequestSchema.parse({ query: "dinner jazz", types: ["track", "playlist"], limit: 10, offset: 0 })).toEqual({
      query: "dinner jazz",
      types: ["track", "playlist"],
      limit: 10,
      offset: 0
    });
    expect(spotifySearchRequestSchema.safeParse({ query: "", types: ["track"], limit: 10, offset: 0 }).success).toBe(false);
    expect(spotifySearchRequestSchema.safeParse({ query: "jazz", types: ["track", "track"], limit: 10, offset: 0 }).success).toBe(false);
    expect(spotifySearchRequestSchema.safeParse({ query: "jazz", types: ["track"], limit: 11, offset: 0 }).success).toBe(false);
    expect(spotifySearchRequestSchema.safeParse({ query: "jazz", types: ["track"], limit: 10, offset: 0, market: "US" }).success).toBe(false);
  });

  it("projects the bounded device kind and current volume needed by the native device sheet", () => {
    const device = {
      id: "device-1",
      name: "Kitchen speaker",
      available: true,
      active: true,
      kind: "speaker",
      restricted: false,
      supportsVolume: true,
      volumePercent: 35
    } as const;
    expect(spotifyDeviceSchema.parse(device)).toEqual(device);
    expect(spotifyDeviceSchema.safeParse({ ...device, volumePercent: 101 }).success).toBe(false);
    expect(spotifyDeviceSchema.safeParse({ ...device, kind: "provider-device-type" }).success).toBe(false);
  });

  it("uses strict operation envelopes without URLs, tokens, or client secrets", () => {
    expect(spotifyConfigureClientRequestSchema.safeParse({ clientId: "0123456789abcdef0123456789abcdef" }).success).toBe(true);
    expect(spotifyConfigureClientRequestSchema.safeParse({ clientId: null }).success).toBe(true);
    expect(spotifyConfigureClientRequestSchema.safeParse({ clientId: "https://accounts.spotify.com", clientSecret: "secret" }).success).toBe(false);
    expect(spotifyCommandRequestSchema.safeParse({ command: { kind: "pause" } }).success).toBe(true);
    expect(spotifyCommandRequestSchema.safeParse({ command: { kind: "pause" }, accessToken: "secret" }).success).toBe(false);
    expect(spotifySurfaceRequestSchema.safeParse({ surface: "today" }).success).toBe(true);
    expect(spotifySurfaceRequestSchema.safeParse({ surface: "player" }).success).toBe(false);
  });

  it("exposes semantic playback and explicit setup methods", async () => {
    const snapshot: SpotifyRuntimeSnapshot = spotifyRuntimeSnapshotSchema.parse(disconnectedSpotifyRuntime);
    const pause: SpotifyCommand = { kind: "pause" };
    const api: SpotifyShellApi = {
      openSpotifyDeveloperDashboard: async () => undefined,
      getSpotifyConnection: async () => snapshot,
      configureSpotifyClient: async () => snapshot,
      connectSpotify: async () => snapshot,
      cancelSpotifyConnect: async () => snapshot,
      disconnectSpotify: async () => snapshot,
      refreshSpotify: async () => snapshot,
      sendSpotifyCommand: async () => snapshot,
      searchSpotify: async () => snapshot,
      loadSpotifyPlaylists: async () => snapshot,
      setSpotifySurface: async () => undefined
    };

    await expect(api.getSpotifyConnection()).resolves.toEqual(snapshot);
    await expect(api.configureSpotifyClient("0123456789abcdef0123456789abcdef")).resolves.toEqual(snapshot);
    await expect(api.connectSpotify()).resolves.toEqual(snapshot);
    await expect(api.cancelSpotifyConnect()).resolves.toEqual(snapshot);
    await expect(api.disconnectSpotify()).resolves.toEqual(snapshot);
    await expect(api.refreshSpotify()).resolves.toEqual(snapshot);
    await expect(api.sendSpotifyCommand(pause)).resolves.toEqual(snapshot);
    await expect(api.searchSpotify({ query: "jazz", types: ["track"], limit: 10, offset: 0 })).resolves.toEqual(snapshot);
    await expect(api.loadSpotifyPlaylists()).resolves.toEqual(snapshot);
    await expect(api.setSpotifySurface("media")).resolves.toBeUndefined();
  });
});
