import playerFixture from "./fixtures/spotify-player.json";
import queueFixture from "./fixtures/spotify-queue.json";
import type { SpotifyCommand } from "../shared/spotify";
import { SpotifyArtworkCache } from "./spotifyArtworkCache";
import {
  SpotifyClient,
  type SpotifyHttpPort,
  type SpotifyHttpResponse
} from "./spotifyClient";

const accessToken = "main-only-access";

// Search returns SimplifiedEpisodeObject, unlike playback and queue episodes.
const searchEpisode = {
  audio_preview_url: null,
  description: "A daily news briefing.",
  html_description: "<p>A daily news briefing.</p>",
  duration_ms: 1800000,
  explicit: false,
  external_urls: { spotify: "https://open.spotify.com/episode/0ofXAdFIQQRsCYj9754UFx" },
  href: "https://api.spotify.com/v1/episodes/0ofXAdFIQQRsCYj9754UFx",
  id: "0ofXAdFIQQRsCYj9754UFx",
  images: [{ url: "https://i.scdn.co/image/podcast-cover", height: 640, width: 640 }],
  is_externally_hosted: false,
  is_playable: true,
  languages: ["en"],
  name: "The Daily Brief",
  release_date: "2026-09-10",
  release_date_precision: "day",
  type: "episode",
  uri: "spotify:episode:0ofXAdFIQQRsCYj9754UFx"
};

function response(body: unknown, status = 200, headers: Record<string, string> = {}): SpotifyHttpResponse {
  return { status, body, headers: new Headers(headers) };
}

function createClient(responses: SpotifyHttpResponse[], now = () => new Date("2026-09-02T12:00:00.000Z")) {
  const http: SpotifyHttpPort = {
    request: vi.fn(async () => responses.shift() ?? response(null, 204))
  };
  const artwork = new SpotifyArtworkCache({
    directoryPath: "unused-in-tests",
    request: async () => new Response(Buffer.from([255, 216, 255]), {
      headers: { "content-type": "image/jpeg", "cache-control": "max-age=60" }
    })
  });
  vi.spyOn(artwork, "register").mockImplementation(async (url) =>
    `walltouch-media://spotify/${"a".repeat(63)}${url.includes("podcast") ? "b" : "a"}`
  );
  return {
    client: new SpotifyClient({
      http,
      artwork,
      now
    }),
    request: http.request as ReturnType<typeof vi.fn>
  };
}

describe("SpotifyClient", () => {
  it("reads the user ID used by playlist ownership without returning private profile fields", async () => {
    const {client,request}=createClient([response({id:"actual-owner",display_name:"Listener",email:"private@example.invalid"})]);
    await expect(client.readAccount(accessToken,new AbortController().signal)).resolves.toEqual({id:"actual-owner",displayName:"Listener"});
    expect(request).toHaveBeenCalledWith(expect.objectContaining({method:"GET",path:"/me"}));
  });
  it.each([
    { playing: true, disallows: { resuming: true }, blocked: false },
    { playing: false, disallows: { resuming: true }, blocked: true },
    { playing: true, disallows: { interrupting_playback: true }, blocked: true }
  ])("separates redundant resume from selecting content: %j", async ({ playing, disallows, blocked }) => {
    const { client } = createClient([response({ ...playerFixture, is_playing: playing, actions: { disallows } })]);
    const result = await client.readPlayer(accessToken, new AbortController().signal);
    expect(result.restrictions.includes("play")).toBe(blocked);
  });
  it("searches audiobooks with authors and preserves playlist ownership", async () => {
    const id = "0123456789ABCDEFGHIJKL";
    const { client } = createClient([response({ audiobooks: { items: [{ id, uri: `spotify:audiobook:${id}`, type: "audiobook", name: "A good book", authors: [{ name: "An author" }], images: [] }] } }), response({ items: [{ id, uri: `spotify:playlist:${id}`, name: "Mine", owner: { id: "owner", display_name: "Quincy" }, images: [] }], offset: 0, limit: 24, total: 1, next: null, previous: null })]);
    await expect(client.search({ query: "book", types: ["audiobook"], limit: 10, offset: 0 }, accessToken, new AbortController().signal)).resolves.toMatchObject([{ kind: "audiobook", subtitle: "An author" }]);
    await expect(client.readPlaylists(accessToken, new AbortController().signal)).resolves.toMatchObject({ items: [{ ownerId: "owner", ownerName: "Quincy" }] });
  });

  it("browses actual audiobook chapters with resumable positions and restrictions", async () => {
    const id = "0123456789ABCDEFGHIJKL";
    const { client, request } = createClient([response({ offset: 0, total: 25, items: [{ ...searchEpisode, name: "Chapter one", is_playable: false, resume_point: { fully_played: false, resume_position_ms: 123000 } }] })]);
    const result = await client.readCollection({ uri: `spotify:audiobook:${id}`, offset: 0 }, accessToken, new AbortController().signal);
    expect(request).toHaveBeenCalledWith(expect.objectContaining({ path: `/audiobooks/${id}/chapters` }));
    expect(result).toMatchObject({ offset: 0, total: 25, items: [{ kind: "episode", title: "Chapter one", playable: false, resumePositionMs: 123000 }] });
  });
  it("projects album, artist, and show searches with cached artwork", async () => {
    const id = "0123456789ABCDEFGHIJKL";
    const images = [{ url: "https://i.scdn.co/image/cover", height: null, width: null }];
    const { client } = createClient([response({
      albums: { items: [{ type: "album", id, uri: `spotify:album:${id}`, name: "Evening Album", images, artists: [{ name: "Evening Artist" }], album_type: "album", total_tracks: 12, release_date: "2026", release_date_precision: "year", external_urls: {}, href: "https://api.spotify.com/v1/albums/example" }] },
      artists: { items: [{ type: "artist", id, uri: `spotify:artist:${id}`, name: "Evening Artist", images, external_urls: {}, href: "https://api.spotify.com/v1/artists/example" }] },
      shows: { items: [{ type: "show", id, uri: `spotify:show:${id}`, name: "Evening Show", images, publisher: "Evening Publisher", description: "News", html_description: "<p>News</p>", explicit: false, external_urls: {}, href: "https://api.spotify.com/v1/shows/example", is_externally_hosted: false, languages: ["en"], media_type: "audio", total_episodes: 3 }] }
    })]);
    const results = await client.search({ query: "evening", types: ["album", "artist", "show"], limit: 10, offset: 0 }, accessToken, new AbortController().signal);
    expect(results).toEqual([
      { id, uri: `spotify:album:${id}`, title: "Evening Album", subtitle: "Evening Artist", kind: "album", artworkUrl: `walltouch-media://spotify/${"a".repeat(64)}` },
      { id, uri: `spotify:artist:${id}`, title: "Evening Artist", subtitle: "Artist", kind: "artist", artworkUrl: `walltouch-media://spotify/${"a".repeat(64)}` },
      { id, uri: `spotify:show:${id}`, title: "Evening Show", subtitle: "Evening Publisher", kind: "show", artworkUrl: `walltouch-media://spotify/${"a".repeat(64)}` }
    ]);
    expect(JSON.stringify(results)).not.toContain("i.scdn.co");
  });

  it.each(["album", "artist", "episode", "playlist", "show", "track"] as const)("rejects a missing requested %s section", async (type) => {
    const { client } = createClient([response({})]);
    await expect(client.search({ query: "evening", types: [type], limit: 10, offset: 0 }, accessToken, new AbortController().signal)).rejects.toMatchObject({ code: "malformed-response" });
  });

  it("accepts empty requested sections and skips unavailable null items", async () => {
    const { client } = createClient([response({ albums: { items: [] }, artists: { items: [null] }, shows: { items: [null] }, tracks: { items: [null] }, episodes: { items: [null] }, playlists: { items: [null] } })]);
    await expect(client.search({ query: "empty", types: ["album", "artist", "show", "track", "episode", "playlist"], limit: 10, offset: 0 }, accessToken, new AbortController().signal)).resolves.toEqual([]);
  });

  it.each(["album", "artist", "show"] as const)("rejects malformed non-null %s search items", async (type) => {
    const { client } = createClient([response({ [`${type}s`]: { items: [{ type, id: "0123456789ABCDEFGHIJKL", name: "Invalid", uri: `spotify:${type}:0123456789ABCDEFGHIJKL`, images: "invalid" }] } })]);
    await expect(client.search({ query: "invalid", types: [type], limit: 10, offset: 0 }, accessToken, new AbortController().signal)).rejects.toMatchObject({ code: "malformed-response" });
  });

  it("does not hide a malformed album identity behind a takedown name", async () => {
    const { client } = createClient([response({ albums: { items: [{ type: "album", id: "invalid", uri: "spotify:album:0123456789ABCDEFGHIJKL", name: "", images: [], artists: [{ name: "Artist" }] }] } })]);
    await expect(client.search({ query: "removed", types: ["album"], limit: 10, offset: 0 }, accessToken, new AbortController().signal)).rejects.toMatchObject({ code: "malformed-response" });
  });

  it("omits documented album takedowns, uses publisher fallback, and bounds each requested type", async () => {
    const id = "0123456789ABCDEFGHIJKL";
    const { client } = createClient([response({
      albums: { items: [{ type: "album", id, uri: `spotify:album:${id}`, name: "", images: [], artists: [{ name: "Artist" }] }] },
      shows: { items: [{ type: "show", id, uri: `spotify:show:${id}`, name: "Show", images: [] }, { type: "show", id, uri: `spotify:show:${id}`, name: "Second Show", images: [] }] },
      tracks: { items: [playerFixture.item] }
    })]);
    await expect(client.search({ query: "show", types: ["album", "show"], limit: 1, offset: 0 }, accessToken, new AbortController().signal)).resolves.toEqual([
      { id, uri: `spotify:show:${id}`, title: "Show", subtitle: "Podcast show", kind: "show", artworkUrl: null }
    ]);
  });
  it("requests a bounded library page and normalizes nullable descriptions", async () => {
    const { client, request } = createClient([response({ items: [{ id: "0123456789ABCDEFGHIJKL", name: "Mix", description: null, uri: "spotify:playlist:0123456789ABCDEFGHIJKL", images: [] }], offset: 24, limit: 24, total: 25, next: null, previous: "https://api.spotify.com/v1/me/playlists?offset=0&limit=24" })]);
    expect(await client.readPlaylists(accessToken, new AbortController().signal, 24)).toMatchObject({ items: [{ subtitle: "" }], offset: 24, total: 25, nextOffset: null, previousOffset: 0 });
    expect(request.mock.calls[0]![0].query.toString()).toBe("limit=24&offset=24");
  });

  it.each([
    { offset: 1 }, { total: -1 }, { limit: 50 },
    { next: "https://evil.test/v1/me/playlists?offset=24&limit=24" },
    { next: "https://api.spotify.com/v1/me/playlists?offset=100001&limit=24" }
  ])("rejects malformed library paging %j", async (invalid) => {
    const { client } = createClient([response({ items: [], offset: 0, limit: 24, total: 30, next: "https://api.spotify.com/v1/me/playlists?offset=24&limit=24", previous: null, ...invalid })]);
    await expect(client.readPlaylists(accessToken, new AbortController().signal)).rejects.toMatchObject({ code: "malformed-response" });
  });

  it("returns safe first-page navigation without following provider links", async () => {
    const { client, request } = createClient([response({ items: [], offset: 0, limit: 24, total: 25, next: "https://api.spotify.com/v1/me/playlists?offset=24&limit=24", previous: null })]);
    expect(await client.readPlaylists(accessToken, new AbortController().signal)).toEqual({ items: [], offset: 0, total: 25, nextOffset: 24, previousOffset: null });
    expect(request).toHaveBeenCalledTimes(1);
    for (const offset of [-1, 0.5, 100001, NaN]) await expect(client.readPlaylists(accessToken, new AbortController().signal, offset)).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("distinguishes a vanished active device from an unavailable provider", async () => {
    const { client } = createClient([response({ error: { status: 404, reason: "NO_ACTIVE_DEVICE", message: "Player command failed: No active device found" } }, 404)]);
    await expect(client.execute({ kind: "pause" }, accessToken, new AbortController().signal)).rejects.toMatchObject({ code: "no-active-device" });
  });
  it("projects a playing track, device capabilities, restrictions, and local artwork only", async () => {
    const { client } = createClient([response(playerFixture)]);

    const snapshot = await client.readPlayer(accessToken, new AbortController().signal);

    expect(snapshot).toMatchObject({
      playbackState: "playing",
      progressSeconds: 61.5,
      volumePercent: 42,
      currentItem: {
        id: "4uLU6hMCjMI75M1A2tKUQC",
        title: "Never Gonna Give You Up",
        subtitle: "Rick Astley",
        kind: "track",
        uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC"
      },
      selectedDevice: { name: "Kitchen PC", active: true, supportsVolume: true },
      restrictions: ["skip-previous"],
      confirmedAt: "2026-09-02T12:00:00.000Z",
      stale: false
    });
    expect(snapshot.currentItem?.artworkUrl).toMatch(/^walltouch-media:\/\/spotify\//);
    expect(JSON.stringify(snapshot)).not.toContain("i.scdn.co");
    expect(JSON.stringify(snapshot)).not.toContain(accessToken);
  });

  it("preserves active playback when Spotify omits the current device ID", async () => {
    const playerWithoutDeviceId = {
      ...playerFixture,
      device: { ...playerFixture.device, id: null }
    };
    const { client } = createClient([response(playerWithoutDeviceId)]);

    const snapshot = await client.readPlayer(accessToken, new AbortController().signal);

    expect(snapshot).toMatchObject({
      playbackState: "playing",
      progressSeconds: 61.5,
      currentItem: {
        id: "4uLU6hMCjMI75M1A2tKUQC",
        title: "Never Gonna Give You Up"
      },
      selectedDevice: {
        id: null,
        name: "Kitchen PC",
        active: true,
        supportsVolume: true
      },
      devices: []
    });
  });

  it("maps 204 to a neutral stopped state and validates malformed payloads", async () => {
    const empty = createClient([response(null, 204)]);
    await expect(empty.client.readPlayer(accessToken, new AbortController().signal)).resolves.toMatchObject({
      currentItem: null,
      playbackState: "stopped",
      selectedDevice: null
    });

    const malformed = createClient([response({ item: { arbitrary: true } })]);
    await expect(malformed.client.readPlayer(accessToken, new AbortController().signal))
      .rejects.toMatchObject({ code: "malformed-response" });
  });

  it("projects episode queue and bounded devices without provider URLs", async () => {
    const devices = {
      devices: [
        playerFixture.device,
        { ...playerFixture.device, id: null, name: "Stale device" },
        { ...playerFixture.device, id: "speaker", name: "Living Room", is_active: false, supports_volume: false }
      ]
    };
    const { client } = createClient([response(queueFixture), response(devices)]);
    const queue = await client.readQueue(accessToken, new AbortController().signal);
    const projectedDevices = await client.readDevices(accessToken, new AbortController().signal);

    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ kind: "episode", title: "The Daily Brief", subtitle: "Morning News" });
    expect(queue[0]?.artworkUrl).toMatch(/^walltouch-media:\/\/spotify\//);
    expect(projectedDevices).toHaveLength(2);
    expect(projectedDevices?.[1]).toMatchObject({ id: "speaker", supportsVolume: false });
  });

  it("uses February 2026 playlist items and caps search to 10 per type", async () => {
    const playlistItems = { items: [{ item: playerFixture.item }] };
    const search = {
      tracks: { items: [playerFixture.item] },
      episodes: { href: "https://api.spotify.com/v1/search?type=episode&q=dinner", limit: 10, next: null, offset: 0, previous: null, total: 1, items: [searchEpisode] },
      playlists: { items: [{ id: "0123456789ABCDEFGHIJKL", name: "Kitchen Mix", description: "Owner mix", uri: "spotify:playlist:0123456789ABCDEFGHIJKL", images: [] }] }
    };
    const { client, request } = createClient([response(playlistItems), response(search)]);

    await expect(client.readPlaylistItems("0123456789ABCDEFGHIJKL", accessToken, new AbortController().signal)).resolves.toHaveLength(1);
    const results = await client.search({ query: "dinner", types: ["track", "episode", "playlist"], limit: 10, offset: 0 }, accessToken, new AbortController().signal);
    expect(results).toMatchObject([
      { kind: "track", title: "Never Gonna Give You Up", subtitle: "Rick Astley" },
      { kind: "episode", title: "The Daily Brief", subtitle: "Podcast episode", uri: "spotify:episode:0ofXAdFIQQRsCYj9754UFx" },
      { kind: "playlist", title: "Kitchen Mix" }
    ]);
    expect(results[1]?.artworkUrl).toMatch(/^walltouch-media:\/\/spotify\//);
    expect(request).toHaveBeenCalledTimes(2);

    expect(request.mock.calls[0]![0].path).toBe("/playlists/0123456789ABCDEFGHIJKL/items");
    expect(request.mock.calls[1]![0].query.get("limit")).toBe("10");
    expect(request.mock.calls[1]![0].query.get("type")).toBe("track,episode,playlist");
  });

  it("still rejects incomplete playback episodes without their show metadata", async () => {
    const { client } = createClient([response({ ...playerFixture, item: searchEpisode })]);
    await expect(client.readPlayer(accessToken, new AbortController().signal))
      .rejects.toMatchObject({ code: "malformed-response" });
  });

  it("still validates simplified episode search fields", async () => {
    const { client } = createClient([response({ episodes: { items: [{ ...searchEpisode, images: "invalid" }] } })]);
    await expect(client.search({ query: "news", types: ["episode"], limit: 10, offset: 0 }, accessToken, new AbortController().signal))
      .rejects.toMatchObject({ code: "malformed-response" });
  });

  it.each([
    [{ kind: "pause" }, "PUT", "/me/player/pause"],
    [{ kind: "next" }, "POST", "/me/player/next"],
    [{ kind: "seek", positionMs: 20_000 }, "PUT", "/me/player/seek"],
    [{ kind: "volume", volumePercent: 35 }, "PUT", "/me/player/volume"],
    [{ kind: "transfer-device", deviceId: "speaker", play: true }, "PUT", "/me/player"]
  ] as const)("prepares %o as a fixed Web API request", (command, method, path) => {
    const { client } = createClient([]);
    const prepared = client.prepare(command as SpotifyCommand);
    expect(prepared).toMatchObject({ method, path });
    expect(JSON.stringify(prepared)).not.toContain(accessToken);
    expect(JSON.stringify(prepared)).not.toContain("https://");
  });

  it.each([
    { error: { status: 403, message: "Forbidden" } },
    { error: { reason: "USER_NOT_REGISTERED", message: "User is not registered in the Developer Dashboard" } },
    { error: { reason: "RESTRICTION_VIOLATED", message: "Player command failed: Restriction violated" } },
    { error: { reason: "INSUFFICIENT_SCOPE" } },
    null,
    { error: { message: ["malformed"] } }
  ])("does not infer a Premium requirement from a forbidden response %j", async (body) => {
    const { client } = createClient([response(body, 403)]);
    await expect(client.readPlayer(accessToken, new AbortController().signal))
      .rejects.toMatchObject({ code: "access-denied" });
  });

  it("recognizes an explicit Premium reason", async () => {
    const { client } = createClient([response({ error: { reason: "PREMIUM_REQUIRED" } }, 403)]);
    await expect(client.readPlayer(accessToken, new AbortController().signal))
      .rejects.toMatchObject({ code: "premium-required" });
  });

  it("distinguishes Premium, normal rate limits, and quota exhaustion", async () => {
    const premium = createClient([response({ error: { message: "Premium required" } }, 403)]);
    await expect(premium.client.readPlayer(accessToken, new AbortController().signal))
      .rejects.toMatchObject({ code: "premium-required" });

    const limited = createClient([response({ error: { message: "slow down" } }, 429, { "retry-after": "12" })]);
    await expect(limited.client.readPlayer(accessToken, new AbortController().signal))
      .rejects.toMatchObject({ code: "rate-limited", retryAfterMs: 12_000 });

    const quota = createClient([response({ error: { reason: "QUOTA_EXCEEDED" } }, 429)]);
    await expect(quota.client.readPlayer(accessToken, new AbortController().signal))
      .rejects.toMatchObject({ code: "quota-exceeded" });
  });

  it.each([undefined, "", " ", "-1", "NaN", "Infinity", "0x10"])(
    "does not turn a missing or invalid Retry-After (%s) into an immediate retry",
    async (header) => {
      const { client } = createClient([response({ error: { message: "slow down" } }, 429,
        header === undefined ? {} : { "retry-after": header })]);
      await expect(client.readPlayer(accessToken, new AbortController().signal))
        .rejects.toMatchObject({ code: "rate-limited", retryAfterMs: 30_000 });
    }
  );

  it.each([
    ["0", 1_000],
    ["7200", 7_200_000],
    ["2147484", 2_147_483_647]
  ])("keeps Retry-After %s safe for the polling timer", async (header, expected) => {
    const { client } = createClient([response({ error: { message: "slow down" } }, 429,
      { "retry-after": String(header) })]);
    await expect(client.readPlayer(accessToken, new AbortController().signal))
      .rejects.toMatchObject({ code: "rate-limited", retryAfterMs: expected });
  });

  it("blocks other endpoints during cooldown and resumes only after Spotify's delay", async () => {
    let clockMs = new Date("2026-09-02T12:00:00.000Z").getTime();
    const { client, request } = createClient([
      response({ error: { message: "slow down" } }, 429, { "retry-after": "7200" }),
      response({ devices: [] })
    ], () => new Date(clockMs));
    const signal = new AbortController().signal;
    await expect(client.readPlayer(accessToken, signal)).rejects.toMatchObject({ code: "rate-limited" });
    clockMs += 900_000; // Coordinator retries and navigation must not bypass the provider delay.
    await expect(client.readDevices(accessToken, signal))
      .rejects.toMatchObject({ code: "rate-limited", retryAfterMs: 6_300_000 });
    await expect(client.execute({ kind: "pause" }, accessToken, signal))
      .rejects.toMatchObject({ code: "rate-limited" });
    await expect(client.search({ query: "morning", types: ["track"], limit: 10, offset: 0 }, accessToken, signal))
      .rejects.toMatchObject({ code: "rate-limited" });
    expect(request).toHaveBeenCalledTimes(1);
    clockMs += 6_300_000;
    await expect(client.readDevices(accessToken, signal)).resolves.toEqual([]);
    expect(request).toHaveBeenCalledTimes(2);
  });
});

