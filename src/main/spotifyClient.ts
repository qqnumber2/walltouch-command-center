import { z } from "zod";
import {
  mediaItemSchema,
  spotifyPlayableUriSchema,
  type MediaSnapshot
} from "../shared/contracts";
import {
  spotifyMediaSnapshotSchema,
  spotifyPlaylistOffsetSchema,
  type SpotifyPlaylistResult,
  spotifySearchRequestSchema,
  spotifySearchItemSchema,
  spotifyCollectionRequestSchema,
  type SpotifyCollectionRequest,
  type SpotifyCollection,
  type SpotifyCommand,
  type SpotifyDevice,
  type SpotifyPlaybackDevice,
  type SpotifyMediaSnapshot,
  type SpotifySearchItem,
  type SpotifySearchRequest
} from "../shared/spotify";
import type { SpotifyArtworkCache } from "./spotifyArtworkCache";

const idSchema = z.string().trim().min(1).max(120);
const nameSchema = z.string().trim().min(1).max(160);
const imageSchema = z.looseObject({
  url: z.string().url().max(2_048),
  height: z.number().int().nonnegative().nullable().optional(),
  width: z.number().int().nonnegative().nullable().optional()
});
const deviceSchema = z.looseObject({
  id: idSchema.nullable(),
  is_active: z.boolean(),
  is_restricted: z.boolean(),
  name: nameSchema,
  type: z.string().trim().min(1).max(80).default("other"),
  volume_percent: z.number().int().min(0).max(100).nullable(),
  supports_volume: z.boolean()
});
const trackSchema = z.looseObject({
  type: z.literal("track"),
  id: idSchema,
  uri: spotifyPlayableUriSchema,
  name: nameSchema,
  duration_ms: z.number().int().nonnegative().max(86_400_000),
  artists: z.array(z.looseObject({ name: nameSchema })).min(1).max(32),
  album: z.looseObject({ images: z.array(imageSchema).max(16) })
});
const simplifiedEpisodeSchema = z.looseObject({
  type: z.literal("episode"),
  id: idSchema,
  uri: spotifyPlayableUriSchema,
  name: nameSchema,
  duration_ms: z.number().int().nonnegative().max(86_400_000),
  images: z.array(imageSchema).max(16)
});
const episodeSchema = simplifiedEpisodeSchema.extend({
  show: z.looseObject({
    name: nameSchema,
    publisher: z.string().trim().max(160).optional()
  }).optional(),
  audiobook: z.looseObject({ name: nameSchema }).optional()
}).refine(item => Boolean(item.show || item.audiobook), "Spoken audio requires its show or audiobook");
const playableSchema = z.discriminatedUnion("type", [trackSchema, episodeSchema]);
const playerSchema = z.looseObject({
  device: deviceSchema,
  repeat_state: z.enum(["off", "context", "track"]),
  shuffle_state: z.boolean(),
  is_playing: z.boolean(),
  progress_ms: z.number().int().nonnegative().max(86_400_000).nullable(),
  timestamp: z.number().int().nonnegative().optional(),
  actions: z.looseObject({
    disallows: z.record(z.string(), z.boolean()).default({})
  }).default({ disallows: {} }),
  item: playableSchema.nullable()
});
const devicesSchema = z.looseObject({ devices: z.array(deviceSchema).max(64) });
const queueSchema = z.looseObject({
  currently_playing: playableSchema.nullable().optional(),
  queue: z.array(playableSchema).max(200)
});
const playlistSchema = z.looseObject({
  owner: z.looseObject({ id: idSchema, display_name: z.string().max(160).nullable().optional() }).optional(),
  id: idSchema,
  name: nameSchema,
  description: z.string().trim().max(1_024).nullable().default("").transform((value) => value ?? ""),
  uri: z.string().regex(/^spotify:playlist:[A-Za-z0-9]{22}$/),
  images: z.array(imageSchema).max(16).default([]),
  items: z.looseObject({ total: z.number().int().nonnegative().max(100_000) }).optional(),
  tracks: z.looseObject({ total: z.number().int().nonnegative().max(100_000) }).optional()
});
const playlistsSchema = z.looseObject({
  items: z.array(playlistSchema).max(24),
  offset: spotifyPlaylistOffsetSchema,
  limit: z.literal(24),
  total: z.number().int().nonnegative().max(1_000_000),
  next: z.string().max(2_048).nullable(),
  previous: z.string().max(2_048).nullable()
});
const playlistItemsSchema = z.looseObject({
  items: z.array(z.looseObject({ item: playableSchema.nullable() })).max(100)
});
const searchAlbumSchema = z.looseObject({
  type: z.literal("album"),
  id: idSchema,
  uri: z.string().regex(/^spotify:album:[A-Za-z0-9]{22}$/),
  // Spotify documents an empty name for taken-down albums.
  name: z.string().trim().max(160),
  artists: z.array(z.looseObject({ name: nameSchema })).min(1).max(32),
  images: z.array(imageSchema).max(16)
});
const searchArtistSchema = z.looseObject({
  type: z.literal("artist"),
  id: idSchema,
  uri: z.string().regex(/^spotify:artist:[A-Za-z0-9]{22}$/),
  name: nameSchema,
  images: z.array(imageSchema).max(16)
});
const searchShowSchema = z.looseObject({
  type: z.literal("show"),
  id: idSchema,
  uri: z.string().regex(/^spotify:show:[A-Za-z0-9]{22}$/),
  name: nameSchema,
  publisher: z.string().trim().max(160).optional(),
  images: z.array(imageSchema).max(16)
});
const searchSchema = z.looseObject({
  audiobooks: z.looseObject({ items: z.array(z.looseObject({ type: z.literal("audiobook"), id: idSchema, uri: z.string(), name: nameSchema, authors: z.array(z.looseObject({ name: nameSchema })).max(32), images: z.array(imageSchema).max(16) }).nullable()).max(10) }).optional(),
  tracks: z.looseObject({ items: z.array(trackSchema.nullable()).max(10) }).optional(),
  episodes: z.looseObject({ items: z.array(simplifiedEpisodeSchema.nullable()).max(10) }).optional(),
  playlists: z.looseObject({ items: z.array(playlistSchema.nullable()).max(10) }).optional(),
  albums: z.looseObject({ items: z.array(searchAlbumSchema.nullable()).max(10) }).optional(),
  artists: z.looseObject({ items: z.array(searchArtistSchema.nullable()).max(10) }).optional(),
  shows: z.looseObject({ items: z.array(searchShowSchema.nullable()).max(10) }).optional()
});
const providerErrorSchema = z.looseObject({
  error: z.union([
    z.looseObject({ reason: z.string().max(128).optional(), message: z.string().max(1_024).optional() }),
    z.string().max(128)
  ]).optional()
});

export interface SpotifyHttpResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly body: unknown;
}

export interface SpotifyHttpPort {
  request(input: {
    readonly method: "GET" | "POST" | "PUT";
    readonly path: string;
    readonly query?: URLSearchParams;
    readonly body?: unknown;
    readonly accessToken: string;
    readonly signal: AbortSignal;
  }): Promise<SpotifyHttpResponse>;
}

export interface SpotifyPreparedRequest {
  readonly method: "POST" | "PUT";
  readonly path: string;
  readonly query?: URLSearchParams;
  readonly body?: unknown;
}

export type SpotifyClientErrorCode =
  | "no-active-device"
  | "unauthorized"
  | "premium-required"
  | "access-denied"
  | "rate-limited"
  | "quota-exceeded"
  | "provider-unavailable"
  | "malformed-response";

export class SpotifyClientError extends Error {
  constructor(
    readonly code: SpotifyClientErrorCode,
    readonly retryAfterMs: number | null = null
  ) {
    super(code);
    this.name = "SpotifyClientError";
  }
}

export interface SpotifyClientOptions {
  readonly http: SpotifyHttpPort;
  readonly artwork: SpotifyArtworkCache;
  readonly now?: () => Date;
}

/** Validates all Spotify payloads and projects only bounded, renderer-safe data. */
export class SpotifyClient {
  private readonly now: () => Date;
  private rateLimitedUntil = 0;

  constructor(private readonly options: SpotifyClientOptions) {
    this.now = options.now ?? (() => new Date());
  }

  async readAccount(accessToken: string, signal: AbortSignal): Promise<{ id: string; displayName: string }> {
    const response = await this.request({ method: "GET", path: "/me", accessToken, signal });
    const account = parseProvider(z.looseObject({ id: idSchema, display_name: z.string().trim().max(160).nullable().optional() }), response.body);
    return { id: account.id, displayName: account.display_name || "Spotify account" };
  }

  async readPlayer(accessToken: string, signal: AbortSignal): Promise<SpotifyMediaSnapshot> {
    const response = await this.request({ method: "GET", path: "/me/player", accessToken, signal });
    if (response.status === 204) return emptyMedia(this.now().toISOString());
    const player = parseProvider(playerSchema, response.body);
    const selectedDevice = projectPlaybackDevice(player.device);
    const currentItem = player.item ? await this.projectPlayable(player.item, signal) : null;
    return spotifyMediaSnapshotSchema.parse({
      currentItem,
      playbackState: currentItem === null ? "stopped" : player.is_playing ? "playing" : "paused",
      progressSeconds: Math.min((player.progress_ms ?? 0) / 1_000, currentItem?.durationSeconds ?? 86_400),
      volumePercent: player.device.volume_percent ?? 0,
      queuePreview: [],
      selectedDevice,
      savedContent: [],
      devices: selectedDevice.id === null ? [] : [{ ...selectedDevice, id: selectedDevice.id }],
      shuffle: player.shuffle_state,
      repeat: player.repeat_state,
      restrictions: projectRestrictions(player.actions.disallows, player.device, player.is_playing),
      confirmedAt: this.now().toISOString(),
      stale: false
    });
  }

  async readDevices(accessToken: string, signal: AbortSignal): Promise<readonly SpotifyDevice[]> {
    const response = await this.request({ method: "GET", path: "/me/player/devices", accessToken, signal });
    return parseProvider(devicesSchema, response.body).devices
      .filter(hasProviderDeviceId)
      .slice(0, 16)
      .map(projectDevice);
  }

  async readQueue(accessToken: string, signal: AbortSignal): Promise<MediaSnapshot["queuePreview"]> {
    const response = await this.request({ method: "GET", path: "/me/player/queue", accessToken, signal });
    const queue = parseProvider(queueSchema, response.body).queue.slice(0, 10);
    return Promise.all(queue.map((item) => this.projectPlayable(item, signal)));
  }

  async readPlaylists(accessToken: string, signal: AbortSignal, rawOffset = 0): Promise<SpotifyPlaylistResult> {
    const offset = spotifyPlaylistOffsetSchema.parse(rawOffset);
    const response = await this.request({
      method: "GET",
      path: "/me/playlists",
      query: new URLSearchParams({ limit: "24", offset: String(offset) }),
      accessToken,
      signal
    });
    const page = parseProvider(playlistsSchema, response.body);
    if (page.offset !== offset || page.items.length > Math.max(0, page.total - offset)) throw new SpotifyClientError("malformed-response");
    const nextOffset = playlistLinkOffset(page.next, offset, page.total, "next");
    const previousOffset = playlistLinkOffset(page.previous, offset, page.total, "previous");
    const items = await Promise.all(page.items.map(async (playlist) => ({
      ...(playlist.owner ? { ownerId: playlist.owner.id, ownerName: playlist.owner.display_name ?? "" } : {}),
      id: playlist.id,
      uri: playlist.uri,
      title: playlist.name,
      subtitle: playlist.description.slice(0, 160),
      artworkUrl: playlist.images[0]?.url
        ? await this.options.artwork.register(playlist.images[0].url, signal)
        : null,
      itemCount: playlist.items?.total ?? playlist.tracks?.total ?? 0
    })));
    return { items, offset, total: page.total, nextOffset, previousOffset };
  }

  async readPlaylistItems(
    playlistId: string,
    accessToken: string,
    signal: AbortSignal
  ): Promise<MediaSnapshot["queuePreview"]> {
    const id = parseSpotifyEntityId(playlistId);
    const response = await this.request({
      method: "GET",
      path: `/playlists/${id}/items`,
      query: new URLSearchParams({ limit: "10" }),
      accessToken,
      signal
    });
    const items = parseProvider(playlistItemsSchema, response.body).items
      .flatMap((entry) => entry.item ? [entry.item] : [])
      .slice(0, 10);
    return Promise.all(items.map((item) => this.projectPlayable(item, signal)));
  }

  async readCollection(raw: SpotifyCollectionRequest, accessToken: string, signal: AbortSignal): Promise<Omit<SpotifyCollection, "title">> {
    const request = spotifyCollectionRequestSchema.parse(raw);
    const [, kind, id] = request.uri.split(":");
    const paths = { playlist: `playlists/${id}/items`, album: `albums/${id}/tracks`, show: `shows/${id}/episodes`, audiobook: `audiobooks/${id}/chapters` };
    const response = await this.request({ method: "GET", path: `/${paths[kind as keyof typeof paths]}`, query: new URLSearchParams({ limit: "24", offset: String(request.offset) }), accessToken, signal });
    const playable = z.looseObject({
      id: idSchema, uri: spotifyPlayableUriSchema, name: nameSchema,
      artists: z.array(z.looseObject({ name: nameSchema })).max(32).optional(),
      images: z.array(imageSchema).max(16).optional(),
      album: z.looseObject({ images: z.array(imageSchema).max(16) }).optional(),
      is_playable: z.boolean().optional(), restrictions: z.unknown().optional(),
      resume_point: z.looseObject({ fully_played: z.boolean(), resume_position_ms: z.number().int().min(0).max(86_400_000) }).optional()
    });
    const schema = z.looseObject({ offset: z.number().int().min(0), total: z.number().int().min(0).max(100_000), items: z.array(z.unknown()).max(24) });
    const page = parseProvider(schema, response.body);
    if (page.offset !== request.offset) throw new SpotifyClientError("malformed-response");
    const items: SpotifySearchItem[] = [];
    for (const entry of page.items) {
      const rawItem = kind === "playlist" ? parseProvider(z.looseObject({ item: z.unknown().nullable() }), entry).item : entry;
      if (rawItem == null) continue;
      const item = parseProvider(playable, rawItem);
      const itemKind = item.uri.split(":")[1] as "track" | "episode";
      if (item.uri !== `spotify:${itemKind}:${item.id}`) throw new SpotifyClientError("malformed-response");
      const image = item.album?.images[0]?.url ?? item.images?.[0]?.url;
      items.push(spotifySearchItemSchema.parse({
        id: item.id, uri: item.uri, kind: itemKind, title: item.name,
        subtitle: item.artists?.map(artist => artist.name).join(", ").slice(0,160) ?? (kind === "audiobook" ? "Audiobook chapter" : "Podcast episode"),
        artworkUrl: image ? await this.options.artwork.register(image, signal) : null,
        playable: item.is_playable !== false && item.restrictions == null,
        ...(item.resume_point && !item.resume_point.fully_played ? { resumePositionMs: item.resume_point.resume_position_ms } : {})
      }));
    }
    return { uri: request.uri, offset: page.offset, total: page.total, items };
  }

  async search(
    rawRequest: SpotifySearchRequest,
    accessToken: string,
    signal: AbortSignal
  ): Promise<readonly SpotifySearchItem[]> {
    const searchRequest = spotifySearchRequestSchema.parse(rawRequest);
    const response = await this.request({
      method: "GET",
      path: "/search",
      query: new URLSearchParams({
        q: searchRequest.query,
        type: searchRequest.types.join(","),
        limit: String(searchRequest.limit),
        offset: String(searchRequest.offset)
      }),
      accessToken,
      signal
    });
    const result = parseProvider(searchSchema, response.body);
    const sections = { track: result.tracks, episode: result.episodes, playlist: result.playlists, album: result.albums, artist: result.artists, show: result.shows, audiobook: result.audiobooks };
    // An omitted requested category is not evidence of a successful empty search.
    for (const type of searchRequest.types) {
      if (!sections[type]) throw new SpotifyClientError("malformed-response");
    }
    const items: SpotifySearchItem[] = [];
    for (const kind of searchRequest.types) {
      for (const item of sections[kind]!.items.slice(0, searchRequest.limit)) {
        if (item === null) continue;
        if (item.uri !== `spotify:${kind}:${item.id}`) throw new SpotifyClientError("malformed-response");
        // The shared title contract cannot represent a documented album takedown.
        if ("type" in item && item.type === "album" && item.name === "") continue;
        const subtitle = kind === "track" || kind === "album"
          ? (item as z.infer<typeof trackSchema> | z.infer<typeof searchAlbumSchema>).artists.map((artist) => artist.name).join(", ").slice(0, 160)
          : kind === "playlist" ? (item as z.infer<typeof playlistSchema>).description.slice(0, 160)
          : kind === "show" ? (item as z.infer<typeof searchShowSchema>).publisher || "Podcast show"
          : kind === "audiobook" ? (item as { authors: { name: string }[] }).authors.map(author => author.name).join(", ").slice(0, 160)
          : kind === "artist" ? "Artist" : "Podcast episode";
        const imageUrl = kind === "track" ? (item as z.infer<typeof trackSchema>).album.images[0]?.url
          : (item as { images: z.infer<typeof imageSchema>[] }).images[0]?.url;
        const projected = spotifySearchItemSchema.safeParse({
          id: item.id, uri: item.uri, title: item.name, subtitle, kind,
          artworkUrl: imageUrl ? await this.options.artwork.register(imageUrl, signal) : null
        });
        if (!projected.success) throw new SpotifyClientError("malformed-response");
        items.push(projected.data);
      }
    }
    return items;
  }

  async execute(
    command: SpotifyCommand,
    accessToken: string,
    signal: AbortSignal
  ): Promise<void> {
    const prepared = this.prepare(command);
    await this.request({ ...prepared, accessToken, signal });
  }

  prepare(command: SpotifyCommand): SpotifyPreparedRequest {
    switch (command.kind) {
      case "play":
        return {
          method: "PUT",
          path: "/me/player/play",
          ...(command.contextUri || command.uris || command.positionMs !== undefined
            ? {
                body: {
                  ...(command.contextUri ? { context_uri: command.contextUri } : {}),
                  ...(command.uris ? { uris: [...command.uris] } : {}),
                  ...(command.positionMs !== undefined ? { position_ms: command.positionMs } : {})
                }
              }
            : {})
        };
      case "pause": return { method: "PUT", path: "/me/player/pause" };
      case "next": return { method: "POST", path: "/me/player/next" };
      case "previous": return { method: "POST", path: "/me/player/previous" };
      case "seek":
        return { method: "PUT", path: "/me/player/seek", query: new URLSearchParams({ position_ms: String(command.positionMs) }) };
      case "volume":
        return { method: "PUT", path: "/me/player/volume", query: new URLSearchParams({ volume_percent: String(command.volumePercent) }) };
      case "shuffle":
        return { method: "PUT", path: "/me/player/shuffle", query: new URLSearchParams({ state: String(command.enabled) }) };
      case "repeat":
        return { method: "PUT", path: "/me/player/repeat", query: new URLSearchParams({ state: command.mode }) };
      case "transfer-device":
        return { method: "PUT", path: "/me/player", body: { device_ids: [command.deviceId], play: command.play } };
      case "add-to-queue":
        return { method: "POST", path: "/me/player/queue", query: new URLSearchParams({ uri: command.uri }) };
    }
  }

  private async projectPlayable(item: z.infer<typeof playableSchema>, signal: AbortSignal) {
    const artworkUrl = await this.projectArtwork(item, signal);
    return mediaItemSchema.parse({
      id: item.id,
      title: item.name,
      subtitle: item.type === "track"
        ? item.artists.map((artist) => artist.name).join(", ").slice(0, 160)
        : item.show?.name ?? item.audiobook?.name ?? "Spoken audio",
      artworkUrl,
      durationSeconds: item.duration_ms / 1_000,
      kind: item.type,
      uri: item.uri
    });
  }

  private async projectArtwork(item: z.infer<typeof trackSchema> | z.infer<typeof simplifiedEpisodeSchema>, signal: AbortSignal): Promise<string | null> {
    const imageUrl = item.type === "track" ? item.album.images[0]?.url : item.images[0]?.url;
    return imageUrl ? this.options.artwork.register(imageUrl, signal) : null;
  }

  private async request(input: Parameters<SpotifyHttpPort["request"]>[0]): Promise<SpotifyHttpResponse> {
    const remainingMs = this.rateLimitedUntil - this.now().getTime();
    if (remainingMs > 0) {
      throw new SpotifyClientError("rate-limited", Math.min(remainingMs, 2_147_483_647));
    }
    let response: SpotifyHttpResponse;
    try {
      response = await this.options.http.request(input);
    } catch {
      throw new SpotifyClientError("provider-unavailable");
    }
    if (response.status >= 200 && response.status < 300) return response;
    if (response.status === 401) throw new SpotifyClientError("unauthorized");
    if (response.status === 404) {
      const parsed = providerErrorSchema.safeParse(response.body);
      const error = parsed.success ? parsed.data.error : undefined;
      if (typeof error === "object" && error?.reason === "NO_ACTIVE_DEVICE") throw new SpotifyClientError("no-active-device");
    }
    if (response.status === 403) {
      const parsed = providerErrorSchema.safeParse(response.body);
      const error = parsed.success ? parsed.data.error : undefined;
      const premiumRequired = typeof error === "object" && (error?.reason === "PREMIUM_REQUIRED"
        || /^(?:Player command failed: )?Premium required\.?$/i.test(error?.message ?? ""));
      throw new SpotifyClientError(premiumRequired ? "premium-required" : "access-denied");
    }
    if (response.status === 429) {
      const parsed = providerErrorSchema.safeParse(response.body);
      const error = parsed.success ? parsed.data.error : undefined;
      const reason = typeof error === "object" ? error?.reason : error;
      if (reason === "QUOTA_EXCEEDED") throw new SpotifyClientError("quota-exceeded");
      const header = response.headers.get("retry-after")?.trim() ?? "";
      const delayMs = /^\d+$/.test(header) ? Number(header) * 1_000 : NaN;
      const nowMs = this.now().getTime();
      // Missing headers must not become Number(null) === 0 and spin the poller.
      const retryAfterMs = Number.isSafeInteger(nowMs + delayMs)
        ? Math.max(1_000, delayMs)
        : 30_000;
      this.rateLimitedUntil = Math.max(this.rateLimitedUntil, nowMs + retryAfterMs);
      // Keep the full deadline even when a long delay needs multiple timer wakes.
      // This also protects searches/commands and earlier coordinator refreshes.
      throw new SpotifyClientError("rate-limited", Math.min(this.rateLimitedUntil - nowMs, 2_147_483_647));
    }
    throw new SpotifyClientError("provider-unavailable");
  }
}

function parseProvider<T>(schema: z.ZodType<T>, value: unknown): T {
  try {
    return schema.parse(value);
  } catch {
    throw new SpotifyClientError("malformed-response");
  }
}

function playlistLinkOffset(link: string | null, offset: number, total: number, direction: "next" | "previous"): number | null {
  if (link === null) return null;
  try {
    const url = new URL(link);
    const raw = url.searchParams.get("offset") ?? "";
    const value = Number(raw);
    if (url.origin !== "https://api.spotify.com" || url.pathname !== "/v1/me/playlists" || url.username || url.password || url.hash
      || !/^\d+$/.test(raw) || !spotifyPlaylistOffsetSchema.safeParse(value).success
      || url.searchParams.getAll("offset").length !== 1 || url.searchParams.get("limit") !== "24"
      || (direction === "next" ? value !== offset + 24 || value >= total : value !== Math.max(0, offset - 24) || value >= offset)) {
      throw new Error("Invalid paging link");
    }
    return value;
  } catch {
    throw new SpotifyClientError("malformed-response");
  }
}

type ProviderDevice = z.infer<typeof deviceSchema>;

function hasProviderDeviceId(device: ProviderDevice): device is ProviderDevice & { readonly id: string } {
  return device.id !== null;
}

function projectDevice(device: ProviderDevice & { readonly id: string }): SpotifyDevice {
  return { ...projectPlaybackDevice(device), id: device.id };
}

function projectPlaybackDevice(device: ProviderDevice): SpotifyPlaybackDevice {
  return {
    id: device.id,
    name: device.name,
    available: true,
    active: device.is_active,
    kind: spotifyDeviceKind(device.type),
    restricted: device.is_restricted,
    supportsVolume: device.supports_volume,
    volumePercent: device.volume_percent
  };
}

function projectRestrictions(
  disallows: Readonly<Record<string, boolean>>,
  device: z.infer<typeof deviceSchema>,
  isPlaying: boolean
): NonNullable<MediaSnapshot["restrictions"]> {
  const restrictions: NonNullable<MediaSnapshot["restrictions"]> = [];
  // An already playing device cannot resume, but can start a different selection.
  if (disallows.interrupting_playback || disallows.resuming && !isPlaying) restrictions.push("play");
  if (disallows.pausing) restrictions.push("pause");
  if (disallows.seeking) restrictions.push("seek");
  if (disallows.skipping_next) restrictions.push("skip-next");
  if (disallows.skipping_prev) restrictions.push("skip-previous");
  if (disallows.toggling_shuffle) restrictions.push("shuffle");
  if (disallows.toggling_repeat_context && disallows.toggling_repeat_track) restrictions.push("repeat");
  if (!device.supports_volume) restrictions.push("volume");
  if (device.is_restricted) {
    return ["play", "pause", "seek", "skip-next", "skip-previous", "shuffle", "repeat", "volume", "queue", "transfer-device"];
  }
  return restrictions;
}

function emptyMedia(confirmedAt: string): SpotifyMediaSnapshot {
  return spotifyMediaSnapshotSchema.parse({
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
    confirmedAt,
    stale: false
  });
}

function parseSpotifyEntityId(value: string): string {
  return z.string().regex(/^[A-Za-z0-9]{22}$/).parse(value);
}

function spotifyDeviceKind(value: string): SpotifyDevice["kind"] {
  switch (value.trim().toLowerCase()) {
    case "computer": return "computer";
    case "smartphone": case "phone": return "phone";
    case "speaker": case "avr": case "stb": case "audio dongle": return "speaker";
    case "tv": case "game console": case "cast video": return "tv";
    default: return "other";
  }
}
