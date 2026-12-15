import { describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SpotifyTokenStore } from "./spotifyTokenStore";
import {
  spotifyRuntimeSnapshotSchema,
  type SpotifyCommand,
  type SpotifyCollectionRequest,
  type SpotifyDevice,
  type SpotifyMediaSnapshot,
  type SpotifyPlaylistSummary,
  type SpotifyRuntimeSnapshot,
  type SpotifySearchItem
} from "../shared/spotify";
import {
  SpotifyAuthorizationError,
  type SpotifyAuthorizationPort
} from "./spotifyAuthorization";
import { SpotifyClient, SpotifyClientError } from "./spotifyClient";
import { SpotifyArtworkCache } from "./spotifyArtworkCache";
import playerFixture from "./fixtures/spotify-player.json";
import queueFixture from "./fixtures/spotify-queue.json";
import { bindSpotifyRuntime } from "./spotifyRuntimeWiring";
import {
  SpotifyService,
  SpotifyServiceError,
  type SpotifyClientConfigurationPort,
  type SpotifyServiceClient,
  type SpotifyStateCachePort
} from "./spotifyService";
import type {
  SpotifyTokenRecord,
  SpotifyTokenStorePort,
  SpotifyTokenStoreSnapshot
} from "./spotifyTokenStore";

const now = new Date("2026-09-02T18:00:00.000Z");
const clientId = "0123456789abcdef0123456789abcdef";

describe("SpotifyService", () => {
  it("resolves the placeholder account before filtering personal playlists", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    const readAccount = vi.fn(async () => ({ id: "actual-owner", displayName: "Listener" }));
    Object.assign(setup.client, { readAccount });
    try {
      await setup.service.start();
      const loaded = await setup.service.loadSpotifyPlaylists();
      expect(loaded.connection.account).toEqual({ id: "actual-owner", displayName: "Listener" });
      await setup.service.loadSpotifyPlaylists();
      expect(readAccount).toHaveBeenCalledOnce();
    } finally { setup.service.dispose(); }
  });
  it("remembers opened collections and discards a response after disconnect", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    try {
      await setup.service.start();
      setup.client.playlists = [playlist];
      await setup.service.loadSpotifyPlaylists();
      const opened = await setup.service.browseSpotifyCollection({ uri: playlist.uri, offset: 0 });
      expect(opened.collection).toMatchObject({ title: playlist.title, uri: playlist.uri });
      expect(opened.recentSelections).toMatchObject([{ uri: playlist.uri }]);
      const delayed = deferred<{ uri: string; offset: number; total: number; items: SpotifySearchItem[] }>();
      vi.spyOn(setup.client, "readCollection").mockReturnValueOnce(delayed.promise);
      const pending = setup.service.browseSpotifyCollection({ uri: playlist.uri, offset: 24 });
      await Promise.resolve();
      await setup.service.disconnectSpotify();
      delayed.resolve({ uri: playlist.uri, offset: 24, total: 25, items: [] });
      await pending;
      expect(setup.service.snapshot().collection).toBeNull();
      expect(setup.service.snapshot().recentSelections).toEqual([]);
    } finally { setup.service.dispose(); }
  });
  it("remembers successful selections without duplicating them and restores them from cache", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    try {
      await setup.service.start();
      setup.client.searchItems = [searchItem];
      await setup.service.searchSpotify({ query: "home", types: ["track"], limit: 10, offset: 0 });
      await setup.service.command({ kind: "play", uris: [searchItem.uri] });
      await setup.service.command({ kind: "play", uris: [searchItem.uri] });
      expect(setup.service.snapshot().recentSelections).toMatchObject([{ uri: searchItem.uri, title: searchItem.title }]);
      expect(setup.service.snapshot().recentSelections).toHaveLength(1);
      const restored = harness({ configuredClientId: clientId, storedToken: token(), cached: await setup.cache.read() });
      try {
        await restored.service.start();
        expect(restored.service.snapshot().recentSelections).toMatchObject([{ uri: searchItem.uri }]);
        await restored.service.disconnectSpotify();
        expect(restored.service.snapshot().recentSelections).toEqual([]);
      } finally { restored.service.dispose(); }
    } finally { setup.service.dispose(); }
  });
  it("keeps a new queue receipt distinct from commands restored after restart", async () => {
    const restored = { id: "spotify-command-1", kind: "add-to-queue", status: "failed", issuedAt: "2026-09-01T18:00:00.000Z", message: "Previous queue request failed." } as const;
    const setup = harness({ configuredClientId: clientId, storedToken: token(), cached: runtime({ commands: [restored] }) });
    try {
      const before = await setup.service.start();
      const updated = await setup.service.command({ kind: "add-to-queue", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" });
      const receipt = updated.commands.at(-1)!;
      expect(receipt).toMatchObject({ kind: "add-to-queue", status: "succeeded", message: null });
      expect(before.commands.map(command => command.id)).not.toContain(receipt.id);
      expect(updated.commands[0]).toEqual(restored);
      expect(setup.client.executed.map(entry => entry.command)).toEqual([{ kind: "add-to-queue", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" }]);
    } finally {
      setup.service.dispose();
    }
  });

  it("returns a new queue receipt when a concurrent poll is saving its older snapshot", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    const saving = deferred<void>();
    const releaseSave = deferred<void>();
    const acknowledged = deferred<void>();
    let polling: Promise<SpotifyRuntimeSnapshot> | undefined;
    let adding: Promise<SpotifyRuntimeSnapshot> | undefined;
    try {
      await setup.service.start();
      setup.cache.write = async () => { saving.resolve(); await releaseSave.promise; };
      setup.service.subscribe(snapshot => {
        if (snapshot.commands.some(command => command.kind === "add-to-queue" && command.status === "succeeded")) acknowledged.resolve();
      });
      polling = setup.service.refreshSpotify();
      await saving.promise;
      adding = setup.service.command({ kind: "add-to-queue", uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC" });
      await acknowledged.promise;
      releaseSave.resolve();
      const returned = await adding;
      expect(returned.commands.at(-1)).toMatchObject({ kind: "add-to-queue", status: "succeeded", message: null });
      expect(returned.commands).toEqual(setup.service.snapshot().commands);
    } finally {
      releaseSave.resolve();
      await Promise.allSettled([polling, adding]);
      setup.service.dispose();
    }
  });

  it("keeps a completed pause visible until a read begun after the command confirms playback", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    const reading = deferred<void>();
    const oldPlayer = deferred<SpotifyMediaSnapshot>();
    const acknowledged = deferred<void>();
    let polling: Promise<SpotifyRuntimeSnapshot> | undefined;
    let pausing: Promise<SpotifyRuntimeSnapshot> | undefined;
    try {
      await setup.service.start();
      vi.spyOn(setup.client, "readPlayer").mockImplementationOnce(async () => {
        reading.resolve();
        return oldPlayer.promise;
      });
      polling = setup.service.refreshSpotify();
      await reading.promise;
      setup.client.playerDefault = media("paused");
      const playbackUpdates: SpotifyMediaSnapshot["playbackState"][] = [];
      setup.service.subscribe(snapshot => {
        playbackUpdates.push(snapshot.media.playbackState);
        if (snapshot.commands.at(-1)?.status === "succeeded") acknowledged.resolve();
      });
      pausing = setup.service.command({ kind: "pause" });
      await acknowledged.promise;
      oldPlayer.resolve(media("playing"));

      const result = await pausing;
      expect(result.media.playbackState).toBe("paused");
      expect(playbackUpdates.every(state => state === "paused")).toBe(true);
      expect(result.commands.at(-1)).toMatchObject({ kind: "pause", status: "succeeded" });
    } finally {
      oldPlayer.resolve(media("playing"));
      await Promise.allSettled([polling, pausing]);
      setup.service.dispose();
    }
  });

  it("keeps account access connected when the active device disappears during a command", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    setup.client.execute = async () => { throw new SpotifyClientError("no-active-device"); };
    await expect(setup.service.command({ kind: "pause" })).rejects.toMatchObject({ code: "no-active-device" });
    expect(setup.service.snapshot().connection.state).toBe("connected");
    expect(setup.service.snapshot().media.selectedDevice).toBeNull();
    expect(setup.service.snapshot().devices.every(candidate => !candidate.active)).toBe(true);
    expect(await setup.tokenStore.read()).not.toBeNull();
    setup.service.dispose();
  });
  it("reconciles device discovery with the player when playback moves to another device", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    const newDevice = { ...device, id: "device-2", name: "Living room", supportsVolume: false };
    setup.client.playerDefault = { ...media("playing"), selectedDevice: newDevice, devices: [newDevice], restrictions: ["volume"] };
    setup.client.devices = [device];
    const snapshot = await setup.service.start();
    expect(snapshot.devices.filter(candidate => candidate.active).map(candidate => candidate.id)).toEqual(["device-2"]);
    expect(snapshot.media.selectedDevice?.id).toBe("device-2");
    expect(snapshot.media.restrictions).toEqual(["volume"]);
    setup.service.dispose();
  });
  it("keeps credentials and resumes polling after a transient token refresh failure", async () => {
    let clock = new Date(now);
    const setup = harness({ configuredClientId: clientId, storedToken: token(), now: () => clock });
    await setup.service.start();
    setup.service.setSurface("media");
    await setup.service.refreshSpotify();
    clock = new Date("2026-09-04T18:00:00.000Z");
    setup.authorization.refresh = async () => { throw new SpotifyAuthorizationError("provider-unavailable"); };
    const snapshot = await setup.service.refreshSpotify();
    expect(snapshot.connection.state).toBe("offline");
    expect(await setup.tokenStore.read()).not.toBeNull();
    expect(snapshot.media.stale).toBe(true);
    expect(setup.timers.activeDelays()).toEqual([30_000]);
    setup.authorization.refresh = async () => ({ ...token("recovered"), expiresAt: "2026-09-10T18:00:00.000Z" });
    expect((await setup.service.refreshSpotify()).connection.state).toBe("connected");
    setup.service.dispose();
  });

  it("retains live playback when only queue retrieval is temporarily unavailable", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    setup.client.readQueue = async () => { throw new SpotifyClientError("provider-unavailable"); };
    const snapshot = await setup.service.start();
    expect(snapshot.connection.state).toBe("connected");
    expect(snapshot.media.playbackState).toBe("playing");
    expect(snapshot.media.stale).toBe(false);
    expect(snapshot.media.queuePreview).toEqual([]);
    setup.service.dispose();
  });

  it("keeps player and queue metadata connected and polls again after artwork downloads fail", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-spotify-artwork-poll-"));
    let artworkAvailable = false;
    const artwork = new SpotifyArtworkCache({ directoryPath: directory, request: async () => {
      if (!artworkAvailable) throw new TypeError("Artwork CDN is unavailable");
      return new Response(Uint8Array.from([1, 2, 3]), { headers: { "content-type": "image/jpeg" } });
    } });
    const realClient = new SpotifyClient({ artwork, now: () => now, http: { request: async ({ path }) => ({
      status: 200, headers: new Headers(), body: path === "/me/player" ? playerFixture
        : path === "/me/player/devices" ? { devices: [playerFixture.device] } : queueFixture
    }) } });
    const setup = harness({ configuredClientId: clientId, storedToken: token(), client: realClient });
    try {
      setup.service.setSurface("media");
      const snapshot = await setup.service.start();
      expect(snapshot.connection.state).toBe("connected");
      expect(snapshot.media).toMatchObject({ playbackState: "playing", stale: false,
        currentItem: { title: "Never Gonna Give You Up", artworkUrl: null },
        queuePreview: [{ title: "The Daily Brief", artworkUrl: null }] });
      expect(setup.timers.activeDelays()).toEqual([1_500]);

      artworkAvailable = true;
      const recovered = deferred<SpotifyRuntimeSnapshot>();
      setup.service.subscribe(value => { if (value.media.currentItem?.artworkUrl) recovered.resolve(value); });
      expect(setup.timers.fireNext()).toBe(true);
      const refreshed = await recovered.promise;
      expect(refreshed.connection.state).toBe("connected");
      expect(refreshed.media.currentItem?.artworkUrl).toMatch(/^walltouch-media:\/\/spotify\//);
      expect(refreshed.media.queuePreview[0]?.artworkUrl).toMatch(/^walltouch-media:\/\/spotify\//);
      expect(setup.tokenStore.deletes).toBe(0);
    } finally {
      setup.service.dispose();
      await artwork.deleteAll();
      await rm(directory, { recursive: true, force: true });
    }
  });
  it("resumes with rotated credentials already persisted during suspension", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-spotify-refresh-"));
    const saving = deferred<void>();
    const releaseSave = deferred<void>();
    const rotated = { ...token("rotated-access"), refreshToken: "rotated-refresh", expiresAt: "2026-09-10T18:00:00.000Z" };
    const store = new SpotifyTokenStore({ filePath: join(directory, "tokens.json"), encryption: {
      isAvailable: () => true,
      encrypt: async plaintext => {
        if (JSON.parse(plaintext).accessToken === "rotated-access") { saving.resolve(); await releaseSave.promise; }
        return Buffer.from(plaintext);
      },
      decrypt: async ciphertext => ciphertext.toString()
    } });
    let clock = new Date(now);
    const setup = harness({ configuredClientId: clientId, tokenStore: store, now: () => clock });
    let refreshing: Promise<unknown> | undefined;
    try {
      await store.write(token());
      await setup.service.start();
      clock = new Date("2026-09-04T18:00:00.000Z");
      let oldGrantConsumed = false;
      setup.authorization.refresh = async (_id, current) => {
        void _id;
        if (oldGrantConsumed && current.refreshToken === "refresh-token") throw new SpotifyAuthorizationError("authorization-expired");
        oldGrantConsumed = true;
        return rotated;
      };
      refreshing = setup.service.refreshSpotify().catch(() => undefined);
      await saving.promise;
      setup.service.suspend();
      releaseSave.resolve();
      await refreshing;
      expect((await store.read())?.refreshToken).toBe("rotated-refresh");
      expect((await setup.service.resume()).connection.state).toBe("connected");
      expect((await store.read())?.refreshToken).toBe("rotated-refresh");
    } finally { releaseSave.resolve(); await refreshing; setup.service.dispose(); await rm(directory, { recursive: true, force: true }); }
  });

  it.each(["disconnect", "configure", "suspend", "dispose"] as const)("does not restore an obsolete token when refresh finishes after %s", async (action) => {
    let clock = new Date(now);
    const setup = harness({ configuredClientId: clientId, storedToken: token(), now: () => clock });
    await setup.service.start();
    clock = new Date("2026-09-04T18:00:00.000Z");
    const began = deferred<void>();
    const response = deferred<SpotifyTokenRecord>();
    setup.authorization.refresh = async () => { began.resolve(); return response.promise; };
    // Model a response/body decode already in flight when cancellation occurs.
    const refreshing = setup.service.refreshSpotify().catch(() => undefined);
    await began.promise;
    try {
      if (action === "disconnect") await setup.service.disconnectSpotify();
      if (action === "configure") await setup.service.configureSpotifyClient("abcdef0123456789abcdef0123456789");
      if (action === "suspend") setup.service.suspend();
      if (action === "dispose") setup.service.dispose();
      response.resolve({ ...token("obsolete-access"), expiresAt: "2026-09-10T18:00:00.000Z" });
      await refreshing;
      const saved = await setup.tokenStore.read();
      if (action === "disconnect" || action === "configure") {
        expect(saved).toBeNull();
        expect((await setup.service.refreshSpotify()).connection.state).toBe("needs-action");
      } else expect(saved?.accessToken).toBe("access-token");
    } finally { response.resolve(token()); await refreshing; setup.service.dispose(); }
  });

  it("lets a fresh connection refresh immediately without joining the cancelled account refresh", async () => {
    let clock = new Date(now);
    const setup = harness({ configuredClientId: clientId, storedToken: token(), now: () => clock });
    await setup.service.start();
    clock = new Date("2026-09-04T18:00:00.000Z");
    const began = deferred<void>();
    const response = deferred<SpotifyTokenRecord>();
    const newRead = deferred<void>();
    const grantSaved = deferred<void>();
    setup.authorization.refresh = async () => { began.resolve(); return response.promise; };
    const refreshing = setup.service.refreshSpotify().catch(() => undefined);
    await began.promise;
    await setup.service.disconnectSpotify();
    const newGrant = { ...token("new-account-access"), expiresAt: "2026-09-10T18:00:00.000Z" };
    setup.authorization.connectImplementation = async () => newGrant;
    const save = setup.tokenStore.write.bind(setup.tokenStore);
    setup.tokenStore.write = async record => { await save(record); if (record.accessToken === "new-account-access") grantSaved.resolve(); };
    setup.client.readPlayer = async accessToken => { if (accessToken === "new-account-access") newRead.resolve(); return media("playing"); };
    const connecting = setup.service.connectSpotify();
    try {
      await grantSaved.promise;
      // Give the saved grant's continuation a turn, not a network-dependent sleep.
      await new Promise<void>(resolve => setImmediate(resolve));
      let readStarted = false;
      void newRead.promise.then(() => { readStarted = true; });
      await Promise.resolve();
      expect(readStarted).toBe(true);
      expect((await connecting).connection.state).toBe("connected");
      response.resolve({ ...token("obsolete-access"), expiresAt: "2026-09-10T18:00:00.000Z" });
      await refreshing;
      expect((await setup.tokenStore.read())?.accessToken).toBe("new-account-access");
    } finally { response.resolve(token()); await refreshing; await connecting; setup.service.dispose(); }
  });

  it.each(["success", "offline", "shutdown", "shutdown-abort"] as const)("allows runtime startup before a slow Spotify read settles: %s", async (outcome) => {
    const response = deferred<SpotifyMediaSnapshot>();
    const setup = harness({ configuredClientId: clientId, storedToken: token(), cached: runtime({ media: media("paused") }) });
    setup.client.readPlayer = async () => response.promise;
    const binding = bindSpotifyRuntime(setup.service, { register: () => undefined, setStatus: (_id, status) => status });
    const publications: SpotifyRuntimeSnapshot[] = [];
    setup.service.subscribe((snapshot) => publications.push(snapshot));
    let ready = false;
    const starting = binding.start().then(() => { ready = true; });
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      expect(ready).toBe(true);
      expect(setup.service.snapshot().connection.state).toBe("offline");
      expect(setup.service.snapshot().media.stale).toBe(true);
      expect(setup.service.snapshot().media.playbackState).toBe("paused");
      if (outcome.startsWith("shutdown")) binding.dispose();
      const publicationCount = publications.length;
      if (outcome === "shutdown-abort") response.reject(new DOMException("Shutdown", "AbortError"));
      else if (outcome === "offline") response.reject(new SpotifyClientError("provider-unavailable"));
      else response.resolve(media("playing"));
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      if (outcome.startsWith("shutdown")) expect(publications).toHaveLength(publicationCount);
      else {
        expect(setup.service.snapshot().connection.state).toBe(outcome === "success" ? "connected" : "offline");
        expect(setup.service.snapshot().media.playbackState).toBe(outcome === "success" ? "playing" : "paused");
      }
    } finally {
      response.resolve(media("playing"));
      binding.dispose();
      await starting.catch(() => undefined);
    }
  });

  it("starts truthfully as unconfigured or configured-needs-action without making API calls", async () => {
    const unconfigured = harness({ configuredClientId: null });
    expect((await unconfigured.service.start()).connection.state).toBe("unconfigured");
    expect(unconfigured.client.playerReads).toBe(0);
    expect((await unconfigured.service.command({ kind: "pause" })).connection.state).toBe("unconfigured");

    const configured = harness({ configuredClientId: clientId });
    expect((await configured.service.start()).connection).toMatchObject({
      state: "needs-action",
      clientIdConfigured: true,
      account: null
    });
    expect(configured.client.playerReads).toBe(0);
  });

  it("connects explicitly, refreshes confirmed state, and disconnects every Spotify-owned cache", async () => {
    const setup = harness({ configuredClientId: clientId });
    await setup.service.start();

    const connected = await setup.service.connectSpotify();

    expect(setup.authorization.connectCalls).toEqual([clientId]);
    expect(setup.tokenStore.writes).toHaveLength(1);
    expect(connected.connection).toMatchObject({
      state: "connected",
      clientIdConfigured: true,
      account: { id: "spotify-account", displayName: "Spotify account" }
    });
    expect(connected.media.currentItem?.title).toBe("Morning Light");

    const disconnected = await setup.service.disconnectSpotify();
    expect(setup.tokenStore.deletes).toBe(1);
    expect(setup.cache.deletes).toBe(1);
    expect(setup.artworkDeletes).toBe(1);
    expect(disconnected.connection.state).toBe("needs-action");
    expect(disconnected.media.currentItem).toBeNull();
  });

  it("cancels an in-flight authorization without publishing a late connection", async () => {
    const auth = deferred<SpotifyTokenRecord>();
    const setup = harness({ configuredClientId: clientId });
    setup.authorization.connectImplementation = (_id, signal) => abortable(auth.promise, signal);
    await setup.service.start();

    const connecting = setup.service.connectSpotify();
    await nextTurn();
    expect(setup.service.snapshot().connection.state).toBe("authorizing");

    const canceled = await setup.service.cancelSpotifyConnect();
    await expect(connecting).resolves.toMatchObject({ connection: { state: "needs-action" } });
    auth.resolve(token("late-token"));
    await nextTurn();

    expect(canceled.connection.state).toBe("needs-action");
    expect(setup.service.snapshot().connection.state).toBe("needs-action");
    expect(setup.tokenStore.writes).toEqual([]);
  });

  it("serializes optimistic commands and refreshes confirmed playback after settlement", async () => {
    const execution = deferred<void>();
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    setup.client.executeQueue.push(execution.promise);
    setup.client.playerQueue.push(media("playing"), media("paused"));
    const publications: SpotifyRuntimeSnapshot[] = [];
    setup.service.subscribe((snapshot) => publications.push(snapshot));
    await setup.service.start();

    const command = setup.service.command({ kind: "pause" });
    await nextTurn();
    expect(publications.some((snapshot) => (
      snapshot.media.playbackState === "paused"
      && snapshot.commands.some((entry) => entry.kind === "pause" && entry.status === "pending")
    ))).toBe(true);

    execution.resolve();
    const result = await command;

    expect(setup.client.executed).toEqual([{ command: { kind: "pause" }, accessToken: "access-token" }]);
    expect(setup.client.playerReads).toBe(2);
    expect(result.media.playbackState).toBe("paused");
    expect(result.commands.at(-1)?.status).toBe("succeeded");
  });

  it("refreshes an unauthorized access token exactly once and retries the mutation", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    setup.client.executeQueue.push(new SpotifyClientError("unauthorized"));
    setup.authorization.refreshQueue.push(token("refreshed-access"));
    await setup.service.start();

    await setup.service.command({ kind: "next" });

    expect(setup.authorization.refreshCalls).toHaveLength(1);
    expect(setup.client.executed.map((entry) => entry.accessToken)).toEqual(["access-token", "refreshed-access"]);
    expect(setup.tokenStore.writes.at(-1)?.accessToken).toBe("refreshed-access");
  });

  it("returns a typed device-required failure instead of opening Spotify when no device is active", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    setup.client.playerDefault = { ...media("paused"), selectedDevice: null, devices: [] };
    setup.client.devices = [{ ...device, active: false }];
    await setup.service.start();

    await expect(setup.service.command({ kind: "play" })).rejects.toEqual(new SpotifyServiceError("device-required"));

    expect(setup.client.executed).toEqual([]);
    expect(setup.service.snapshot().connection).toMatchObject({ state: "connected", message: "Choose a Spotify device." });
    expect(setup.service.snapshot().commands.at(-1)).toMatchObject({ kind: "play", status: "failed", message: "Choose a Spotify device." });
  });

  it("reuses rotated credentials when an older playback read returns a delayed 401", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    const reading = deferred<void>();
    const oldResponse = deferred<SpotifyMediaSnapshot>();
    const saved = deferred<void>();
    const rotated = { ...token("rotated-access"), refreshToken: "rotated-refresh" };
    let refreshing: Promise<unknown> | undefined;
    let commanding: Promise<unknown> | undefined;
    try {
      await setup.service.start();
      setup.client.readPlayer = async accessToken => {
        if (accessToken === "access-token") { reading.resolve(); return oldResponse.promise; }
        return media("playing");
      };
      const write = setup.tokenStore.write.bind(setup.tokenStore);
      setup.tokenStore.write = async record => { await write(record); saved.resolve(); };
      setup.authorization.refreshQueue.push(rotated, new SpotifyAuthorizationError("authorization-expired"));
      setup.client.executeQueue.push(new SpotifyClientError("unauthorized"));
      refreshing = setup.service.refreshSpotify();
      await reading.promise;
      commanding = setup.service.command({ kind: "next" });
      await saved.promise;
      await new Promise<void>(resolve => setImmediate(resolve));
      oldResponse.reject(new SpotifyClientError("unauthorized"));
      await Promise.all([refreshing, commanding]);
      expect(setup.service.snapshot().connection.state).toBe("connected");
      expect((await setup.tokenStore.read())?.refreshToken).toBe("rotated-refresh");
      expect(setup.authorization.refreshCalls).toHaveLength(1);
      expect(setup.tokenStore.deletes).toBe(0);
    } finally {
      oldResponse.resolve(media("playing"));
      await Promise.allSettled([refreshing, commanding]);
      setup.service.dispose();
    }
  });

  it("blocks provider-restricted controls before dispatch and keeps the connection live", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    setup.client.playerDefault = { ...media("playing"), restrictions: ["skip-next"] };
    await setup.service.start();

    await expect(setup.service.command({ kind: "next" })).rejects.toEqual(new SpotifyServiceError("restricted"));

    expect(setup.client.executed).toEqual([]);
    expect(setup.service.snapshot().connection).toMatchObject({
      state: "connected",
      message: "This action is unavailable on the current Spotify device."
    });
  });

  it("keeps cache-only playback stale and offline after bounded provider backoff", async () => {
    const cached = runtime({ media: media("paused") });
    const setup = harness({ configuredClientId: clientId, storedToken: token(), cached });
    setup.client.playerDefault = new SpotifyClientError("provider-unavailable");

    const snapshot = await setup.service.start();

    expect(setup.waits).toEqual([250, 1_000]);
    expect(setup.client.playerReads).toBe(3);
    expect(snapshot.connection.state).toBe("offline");
    expect(snapshot.media.currentItem?.title).toBe("Morning Light");
    expect(snapshot.media.stale).toBe(true);
  });

  it("keeps authorization for a denied API request and retries access without another sign-in", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    setup.client.playerDefault = new SpotifyClientError("access-denied");
    const denied = await setup.service.start();
    expect(denied.connection).toMatchObject({ state: "access-denied", clientIdConfigured: true });
    expect(denied.connection.message).toMatch(/Users Management/);
    expect(setup.tokenStore.deletes).toBe(0);

    setup.client.playerDefault = media("playing");
    expect((await setup.service.refreshSpotify()).connection.state).toBe("connected");
    expect(setup.authorization.connectCalls).toEqual([]);
  });

  it.each(["today", "media"] as const)("recovers playback after a temporary outage while %s stays visible", async surface => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    try {
      await setup.service.start();
      setup.service.setSurface(surface);
      await setup.service.refreshSpotify();
      setup.client.playerDefault = new SpotifyClientError("provider-unavailable");
      await setup.service.refreshSpotify();
      expect(setup.service.snapshot().connection.state).toBe("offline");
      expect(setup.timers.activeDelays()).toHaveLength(1);
      const [retryDelay] = setup.timers.activeDelays();
      expect(retryDelay).toBeGreaterThanOrEqual(1_000);
      expect(retryDelay).toBeLessThanOrEqual(60_000);
      setup.client.playerDefault = media("playing");
      const recovered = deferred<void>();
      setup.service.subscribe(snapshot => { if (snapshot.connection.state === "connected") recovered.resolve(); });
      expect(setup.timers.fireNext()).toBe(true);
      await recovered.promise;
      expect(setup.service.snapshot().media.stale).toBe(false);
      expect(setup.tokenStore.deletes).toBe(0);
      setup.service.setSurface("hidden");
      expect(setup.timers.activeDelays()).toEqual([]);
    } finally { setup.service.dispose(); }
  });

  it("maps Premium, rate-limit, quota, and expired-authorization failures to typed connection states", async () => {
    const premium = harness({ configuredClientId: clientId, storedToken: token() });
    premium.client.playerDefault = new SpotifyClientError("premium-required");
    expect((await premium.service.start()).connection.state).toBe("premium-required");

    const limited = harness({ configuredClientId: clientId, storedToken: token() });
    await limited.service.start();
    limited.client.playerDefault = new SpotifyClientError("rate-limited", 6_000);
    const limitedOutcome = await limited.service.providerAdapter.refresh(new AbortController().signal);
    expect(limitedOutcome).toMatchObject({ state: "offline", retryAfterMs: 6_000 });

    limited.client.playerDefault = new SpotifyClientError("quota-exceeded");
    expect((await limited.service.refreshSpotify()).connection).toMatchObject({ state: "error", message: "Spotify API quota is exhausted." });

    const expired = harness({ configuredClientId: clientId, storedToken: token() });
    expired.client.playerDefault = new SpotifyClientError("unauthorized");
    expired.authorization.refreshQueue.push(new SpotifyAuthorizationError("authorization-expired"));
    expect((await expired.service.start()).connection.state).toBe("needs-action");
    expect(expired.tokenStore.deletes).toBe(1);
  });

  it("uses 3s Today, 1.5s Media, 8s paused, and no hidden polling", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    expect(setup.timers.activeDelays()).toEqual([]);

    setup.service.setSurface("today");
    await setup.service.refreshSpotify();
    expect(setup.timers.activeDelays()).toEqual([3_000]);

    setup.service.setSurface("media");
    await setup.service.refreshSpotify();
    expect(setup.timers.activeDelays()).toEqual([1_500]);

    setup.client.playerDefault = media("paused");
    await setup.service.refreshSpotify();
    expect(setup.timers.activeDelays()).toEqual([8_000]);

    setup.service.setSurface("hidden");
    expect(setup.timers.activeDelays()).toEqual([]);
  });

  it("waits through a real client's headerless 429 across navigation and coordinator refreshes", async () => {
    let clockMs = now.getTime();
    let requests = 0;
    const realClient = new SpotifyClient({
      now: () => new Date(clockMs),
      artwork: new SpotifyArtworkCache({
        directoryPath: "unused-in-tests",
        request: async () => { throw new Error("No artwork should be fetched during an empty-player retry."); }
      }),
      http: { request: async ({ path }) => {
        requests += 1;
        if (requests === 1) return { status: 429, headers: new Headers(), body: { error: { status: 429, message: "slow down" } } };
        return { status: path === "/me/player" ? 204 : 200, headers: new Headers(), body:
          path === "/me/player/devices" ? { devices: [] } : { currently_playing: null, queue: [] } };
      } }
    });
    const setup = harness({ configuredClientId: clientId, storedToken: token(), client: realClient, now: () => new Date(clockMs) });
    try {
      expect((await setup.service.start()).connection.state).toBe("offline");
      const initialRequests = requests;
      setup.service.setSurface("media");
      await setup.service.refreshSpotify();
      expect(setup.timers.activeDelays()).toEqual([30_000]);
      clockMs += 10_000;
      expect(await setup.service.providerAdapter.refresh(new AbortController().signal))
        .toMatchObject({ state: "offline", retryAfterMs: 20_000 });
      expect(requests).toBe(initialRequests);
      expect(setup.timers.activeDelays()).toEqual([20_000]);
      expect(setup.tokenStore.deletes).toBe(0);
      clockMs += 20_000;
      expect((await setup.service.refreshSpotify()).connection.state).toBe("connected");
      expect(requests).toBe(initialRequests + 3);
      expect(setup.timers.activeDelays()).toEqual([8_000]);
    } finally {
      setup.service.dispose();
    }
  });

  it("loads playlists and search into bounded runtime state", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    setup.client.playlists = [playlist];
    setup.client.searchItems = [searchItem];
    await setup.service.start();

    expect((await setup.service.loadSpotifyPlaylists()).playlists).toEqual([playlist]);
    const searched = await setup.service.searchSpotify({ query: "morning", types: ["track"], limit: 10, offset: 0 });
    expect(searched.search).toMatchObject({ query: "morning", items: [searchItem], updatedAt: now.toISOString() });
  });

  it.each(["access-denied", "malformed-response", "provider-unavailable", "rate-limited"] as const)("isolates %s search failures and clears the error on retry", async (code) => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    setup.client.playlists = [playlist];
    await setup.service.loadSpotifyPlaylists();
    setup.client.searchItems = [searchItem];
    const previous = await setup.service.searchSpotify({ query: "morning", types: ["track"], limit: 10, offset: 0 });
    vi.spyOn(setup.client, "search").mockRejectedValueOnce(new SpotifyClientError(code));
    const failed = await setup.service.searchSpotify({ query: "evening", types: ["album"], limit: 10, offset: 0 });
    expect(failed.connection).toEqual(previous.connection);
    expect(failed.media).toEqual(previous.media);
    expect(failed.playlists).toEqual([playlist]);
    expect(failed.search).toEqual(previous.search);
    expect(failed.searchError).toBeTruthy();
    expect(setup.tokenStore.deletes).toBe(0);
    setup.client.searchItems = [];
    const request = { query: "evening", types: ["album" as const], limit: 10, offset: 0 };
    const retried = await setup.service.searchSpotify(request);
    expect(retried.search).toMatchObject({ query: "evening", items: [], request });
    expect(retried.searchError).toBeNull();
    expect(setup.cache.writes.at(-1)?.search?.request).toEqual(request);
  });

  it("does not clear a player connection warning when search succeeds", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    setup.client.playerDefault = new SpotifyClientError("provider-unavailable");
    const previous = await setup.service.refreshSpotify();
    expect(previous.connection.state).toBe("offline");
    const searched = await setup.service.searchSpotify({ query: "morning", types: ["track"], limit: 10, offset: 0 });
    expect(searched.connection).toEqual(previous.connection);
    expect(searched.media).toEqual(previous.media);
    expect(searched.search?.query).toBe("morning");
  });

  it.each(["unauthorized", "scope-required"] as const)("retains genuine %s authorization failures from search", async (reason) => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    vi.spyOn(setup.client, "search").mockRejectedValue(reason === "unauthorized"
      ? new SpotifyClientError("unauthorized") : new SpotifyAuthorizationError("scope-required"));
    const failed = await setup.service.searchSpotify({ query: "morning", types: ["track"], limit: 10, offset: 0 });
    expect(failed.connection.state).toBe("needs-action");
  });

  it.each(["success", "failure"] as const)("ignores superseded late search %s", async (outcome) => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    const late = deferred<readonly SpotifySearchItem[]>();
    vi.spyOn(setup.client, "search").mockImplementationOnce(() => late.promise);
    const first = setup.service.searchSpotify({ query: "morning", types: ["track"], limit: 10, offset: 0 });
    await nextTurn();
    const newer = await setup.service.searchSpotify({ query: "evening", types: ["album"], limit: 10, offset: 0 });
    if (outcome === "success") late.resolve([searchItem]);
    else late.reject(new SpotifyClientError("access-denied"));
    expect(await first).toEqual(newer);
    expect(setup.service.snapshot()).toEqual(newer);
  });

  it("finishes a shared token rotation when its original search is superseded", async () => {
    let clock = new Date(now);
    const setup = harness({ configuredClientId: clientId, storedToken: token(), now: () => clock });
    const refreshing = deferred<void>();
    const response = deferred<SpotifyTokenRecord>();
    const rotated = { ...token("rotated-access"), refreshToken: "rotated-refresh", expiresAt: "2026-09-10T18:00:00.000Z" };
    let first: Promise<SpotifyRuntimeSnapshot> | undefined;
    let latest: Promise<SpotifyRuntimeSnapshot> | undefined;
    try {
      await setup.service.start();
      clock = new Date("2026-09-04T18:00:00.000Z");
      vi.spyOn(setup.authorization, "refresh").mockImplementation(async () => {
        refreshing.resolve();
        // A server can rotate the grant before its response reaches the client.
        return response.promise;
      });
      setup.client.searchItems = [searchItem];
      first = setup.service.searchSpotify({ query: "morning", types: ["track"], limit: 10, offset: 0 });
      await refreshing.promise;
      latest = setup.service.searchSpotify({ query: "evening", types: ["track"], limit: 10, offset: 0 });
      await nextTurn();
      response.resolve(rotated);

      await expect(latest).resolves.toMatchObject({ search: { query: "evening", items: [searchItem] }, searchError: null });
      await first;
      expect((await setup.tokenStore.read())?.refreshToken).toBe("rotated-refresh");
      expect(setup.authorization.refresh).toHaveBeenCalledTimes(1);
    } finally {
      response.resolve(rotated);
      await Promise.allSettled([first, latest]);
      setup.service.dispose();
    }
  });

  it.each([
    ["disconnect", "success"], ["disconnect", "failure"],
    ["suspend", "success"], ["suspend", "failure"]
  ] as const)("ignores noncooperative search %s/%s responses", async (transition, outcome) => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    const late = deferred<readonly SpotifySearchItem[]>();
    vi.spyOn(setup.client, "search").mockImplementationOnce(() => late.promise);
    const pending = setup.service.searchSpotify({ query: "morning", types: ["track"], limit: 10, offset: 0 });
    await nextTurn();
    if (transition === "disconnect") await setup.service.disconnectSpotify();
    else setup.service.suspend();
    const current = setup.service.snapshot();
    if (outcome === "success") late.resolve([searchItem]);
    else late.reject(new SpotifyClientError("unauthorized"));
    expect(await pending).toEqual(current);
    expect(setup.service.snapshot()).toEqual(current);
  });

  it.each(["replacement", "disconnect", "suspend"] as const)("returns current search state after %s during a cache write", async (transition) => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    const lateWrite = deferred<void>();
    const writeStarted = deferred<void>();
    vi.spyOn(setup.cache, "write").mockImplementationOnce(() => {
      writeStarted.resolve();
      return lateWrite.promise;
    });
    const first = setup.service.searchSpotify({ query: "morning", types: ["track"], limit: 10, offset: 0 });
    await writeStarted.promise;
    if (transition === "replacement") await setup.service.searchSpotify({ query: "evening", types: ["album"], limit: 10, offset: 0 });
    else if (transition === "disconnect") await setup.service.disconnectSpotify();
    else setup.service.suspend();
    const newer = setup.service.snapshot();
    lateWrite.resolve();
    expect(await first).toEqual(newer);
  });

  it("restores legacy search caches without request metadata and defaults the search error", async () => {
    const cached = runtime({ search: { query: "morning", items: [searchItem], updatedAt: now.toISOString() } });
    const setup = harness({ configuredClientId: clientId, storedToken: token(), cached });
    const restored = await setup.service.start();
    expect(restored.search).toEqual(cached.search);
    expect(restored.searchError).toBeNull();
  });

  it.each(["access-denied", "malformed-response", "provider-unavailable", "rate-limited"] as const)("replaces library pages, retains the working page on %s, and retries", async (code) => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    setup.client.playlists = [playlist];
    expect((await setup.service.loadSpotifyPlaylists(24)).playlistPage).toEqual({ offset: 24, total: 25, nextOffset: null, previousOffset: 0 });
    setup.client.playlistFailure = new SpotifyClientError(code);
    const failed = await setup.service.loadSpotifyPlaylists(0);
    expect(failed.playlists).toEqual([playlist]);
    expect(failed.playlistPage?.offset).toBe(24);
    expect(failed.connection.state).toBe("connected");
    expect(failed.media.stale).toBe(false);
    expect(failed.playlistError).toBeTruthy();
    setup.client.playlistFailure = null;
    setup.client.playlists = [];
    const retried = await setup.service.loadSpotifyPlaylists();
    expect(retried.playlists).toEqual([]);
    expect(retried.playlistError).toBeNull();
    expect(retried.playlistPage?.offset).toBe(0);
  });

  it("requires reconnection when a library read has revoked authorization", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    setup.client.playlists = [playlist];
    await setup.service.loadSpotifyPlaylists();
    setup.client.playlistFailure = new SpotifyClientError("unauthorized");
    const result = await setup.service.loadSpotifyPlaylists(24);
    expect(result.connection.state).toBe("needs-action");
    expect(result.playlists).toEqual([playlist]);
    expect(result.playlistPage?.offset).toBe(0);
  });

  it("ignores superseded and disconnected late library responses", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    const late = deferred<Awaited<ReturnType<FakeClient["readPlaylists"]>>>();
    vi.spyOn(setup.client, "readPlaylists").mockImplementationOnce(() => late.promise);
    const first = setup.service.loadSpotifyPlaylists();
    await nextTurn();
    await setup.service.loadSpotifyPlaylists(24);
    late.resolve({ items: [playlist], offset: 0, total: 25, nextOffset: 24, previousOffset: null });
    await first;
    expect(setup.service.snapshot().playlistPage?.offset).toBe(24);
    const disconnected = deferred<Awaited<ReturnType<FakeClient["readPlaylists"]>>>();
    vi.spyOn(setup.client, "readPlaylists").mockImplementationOnce(() => disconnected.promise);
    const pending = setup.service.loadSpotifyPlaylists();
    await nextTurn();
    await setup.service.disconnectSpotify();
    disconnected.resolve({ items: [playlist], offset: 0, total: 1, nextOffset: null, previousOffset: null });
    await pending;
    expect(setup.service.snapshot().playlists).toEqual([]);
  });

  it("restores page metadata from cache without dropping it during player refresh", async () => {
    const page = { offset: 24, total: 25, nextOffset: null, previousOffset: 0 };
    const setup = harness({ configuredClientId: clientId, storedToken: token(), cached: runtime({ playlists: [playlist], playlistPage: page }) });
    expect((await setup.service.start()).playlistPage).toEqual(page);
    expect((await setup.service.refreshSpotify()).playlistPage).toEqual(page);
    expect(setup.cache.writes.at(-1)?.playlistPage).toEqual(page);
    const legacy = harness({ configuredClientId: clientId, storedToken: token(), cached: runtime({ playlists: [playlist] }) });
    expect((await legacy.service.start()).playlistPage).toBeUndefined();
    expect(legacy.service.snapshot().playlists).toEqual([playlist]);
  });

  it.each(["newer-page", "disconnect"] as const)("returns current state after deferred library persistence and %s", async (change) => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    setup.client.playlists = [playlist];
    const persistence = deferred<void>();
    const persisting = deferred<void>();
    vi.spyOn(setup.cache, "write").mockImplementationOnce(() => {
      persisting.resolve();
      return persistence.promise;
    });
    const pending = setup.service.loadSpotifyPlaylists();
    await persisting.promise;
    expect(setup.service.snapshot().playlistPage?.offset).toBe(0);
    if (change === "newer-page") await setup.service.loadSpotifyPlaylists(24);
    else await setup.service.disconnectSpotify();
    persistence.resolve();
    const returned = await pending;
    expect(returned).toEqual(setup.service.snapshot());
    if (change === "newer-page") expect(returned.playlistPage?.offset).toBe(24);
    else expect(returned.playlists).toEqual([]);
  });

  it("suspends polling, refreshes on resume, and disposes idempotently", async () => {
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    await setup.service.start();
    setup.service.setSurface("media");
    await setup.service.refreshSpotify();
    expect(setup.timers.activeDelays()).toEqual([1_500]);

    setup.service.suspend();
    expect(setup.timers.activeDelays()).toEqual([]);
    expect(setup.service.snapshot().connection.state).toBe("offline");
    expect(setup.service.snapshot().media.stale).toBe(true);

    const readsBeforeResume = setup.client.playerReads;
    expect((await setup.service.resume()).connection.state).toBe("connected");
    expect(setup.client.playerReads).toBe(readsBeforeResume + 1);

    setup.service.dispose();
    setup.service.dispose();
    await expect(setup.service.refreshSpotify()).rejects.toThrow("Spotify service is disposed");
    expect(setup.timers.activeDelays()).toEqual([]);
  });

  it("aborts authorization when the app suspends and ignores its late result", async () => {
    const auth = deferred<SpotifyTokenRecord>();
    const setup = harness({ configuredClientId: clientId });
    const authorizationSignals: AbortSignal[] = [];
    setup.authorization.connectImplementation = (_id, signal) => {
      authorizationSignals.push(signal);
      return auth.promise;
    };
    await setup.service.start();

    const connecting = setup.service.connectSpotify();
    await nextTurn();
    setup.service.suspend();
    const wasAborted = authorizationSignals[0]?.aborted ?? false;
    auth.resolve(token("late-token"));
    await connecting;

    expect(wasAborted).toBe(true);
    expect(setup.tokenStore.writes).toEqual([]);
  });

  it("keeps the suspended offline state when an executing command is aborted", async () => {
    const execution = deferred<void>();
    const setup = harness({ configuredClientId: clientId, storedToken: token() });
    setup.client.executeQueue.push(execution.promise);
    await setup.service.start();

    const command = setup.service.command({ kind: "pause" });
    await nextTurn();
    setup.service.suspend();

    await expect(command).rejects.toMatchObject({ name: "AbortError" });
    expect(setup.service.snapshot().connection.state).toBe("offline");
  });
});

class FakeClient implements SpotifyServiceClient {
  async readCollection(request: SpotifyCollectionRequest) {
    return { ...request, total: 1, items: [...this.searchItems] };
  }
  playerDefault: SpotifyMediaSnapshot | Error = media("playing");
  readonly playerQueue: Array<SpotifyMediaSnapshot | Error> = [];
  readonly executeQueue: Array<Promise<void> | Error> = [];
  readonly executed: Array<{ readonly command: SpotifyCommand; readonly accessToken: string }> = [];
  playerReads = 0;
  devices: readonly SpotifyDevice[] = media("playing").devices;
  queue: SpotifyMediaSnapshot["queuePreview"] = [];
  playlists: readonly SpotifyPlaylistSummary[] = [];
  playlistFailure: Error | null = null;
  searchItems: readonly SpotifySearchItem[] = [];

  async readPlayer(accessToken: string): Promise<SpotifyMediaSnapshot> {
    void accessToken;
    this.playerReads += 1;
    return resolveValue(this.playerQueue.shift() ?? this.playerDefault);
  }

  async readDevices(): Promise<readonly SpotifyDevice[]> {
    return this.devices;
  }

  async readQueue(): Promise<SpotifyMediaSnapshot["queuePreview"]> {
    return this.queue;
  }

  async readPlaylists(_token: string, _signal: AbortSignal, offset = 0) {
    if (this.playlistFailure) throw this.playlistFailure;
    return { items: this.playlists, offset, total: 25, nextOffset: offset === 0 ? 24 : null, previousOffset: offset === 0 ? null : 0 };
  }

  async search(): Promise<readonly SpotifySearchItem[]> {
    return this.searchItems;
  }

  async execute(command: SpotifyCommand, accessToken: string, signal: AbortSignal): Promise<void> {
    this.executed.push({ command: structuredClone(command), accessToken });
    const operation = this.executeQueue.shift();
    if (operation instanceof Error) throw operation;
    if (operation) await abortable(operation, signal);
  }
}

class FakeAuthorization implements SpotifyAuthorizationPort {
  readonly connectCalls: string[] = [];
  readonly refreshCalls: SpotifyTokenRecord[] = [];
  readonly refreshQueue: Array<SpotifyTokenRecord | Error> = [];
  connectImplementation: (clientId: string, signal: AbortSignal) => Promise<SpotifyTokenRecord> = async () => token();

  connect(id: string, signal: AbortSignal): Promise<SpotifyTokenRecord> {
    this.connectCalls.push(id);
    return this.connectImplementation(id, signal);
  }

  async refresh(clientId: string, current: SpotifyTokenRecord): Promise<SpotifyTokenRecord> {
    void clientId;
    this.refreshCalls.push(current);
    return resolveValue(this.refreshQueue.shift() ?? token("refreshed-access"));
  }
}

class FakeTokenStore implements SpotifyTokenStorePort {
  readonly writes: SpotifyTokenRecord[] = [];
  deletes = 0;
  private record: SpotifyTokenRecord | null;

  constructor(record: SpotifyTokenRecord | null) {
    this.record = record;
  }

  async initialize(): Promise<SpotifyTokenStoreSnapshot> {
    return this.snapshot();
  }

  snapshot(): SpotifyTokenStoreSnapshot {
    return this.record ? { state: "available" } : { state: "empty" };
  }

  async read(): Promise<SpotifyTokenRecord | null> {
    return this.record ? structuredClone(this.record) : null;
  }

  async write(record: SpotifyTokenRecord): Promise<void> {
    this.record = structuredClone(record);
    this.writes.push(structuredClone(record));
  }

  async delete(): Promise<void> {
    this.record = null;
    this.deletes += 1;
  }
}

class FakeConfiguration implements SpotifyClientConfigurationPort {
  readonly writes: Array<string | null> = [];
  constructor(private value: string | null) {}
  async read(): Promise<string | null> { return this.value; }
  async write(value: string | null): Promise<void> {
    this.value = value;
    this.writes.push(value);
  }
}

class FakeCache implements SpotifyStateCachePort {
  readonly writes: SpotifyRuntimeSnapshot[] = [];
  deletes = 0;
  constructor(private value: SpotifyRuntimeSnapshot | null) {}
  async read(): Promise<SpotifyRuntimeSnapshot | null> { return this.value ? structuredClone(this.value) : null; }
  async write(value: SpotifyRuntimeSnapshot): Promise<void> {
    this.value = structuredClone(value);
    this.writes.push(structuredClone(value));
  }
  async delete(): Promise<void> { this.value = null; this.deletes += 1; }
}

class FakeTimers {
  private nextId = 0;
  private readonly entries = new Map<number, { readonly delay: number; readonly callback: () => void }>();
  set = (callback: () => void, delay: number): number => {
    const id = ++this.nextId;
    this.entries.set(id, { delay, callback });
    return id;
  };
  clear = (id: unknown): void => { this.entries.delete(id as number); };
  activeDelays(): number[] { return [...this.entries.values()].map((entry) => entry.delay); }
  fireNext(): boolean {
    const next = this.entries.entries().next().value;
    if (!next) return false;
    this.entries.delete(next[0]);
    next[1].callback();
    return true;
  }
}

function harness(options: {
  readonly tokenStore?: SpotifyTokenStorePort;
  readonly configuredClientId?: string | null;
  readonly storedToken?: SpotifyTokenRecord | null;
  readonly cached?: SpotifyRuntimeSnapshot | null;
  readonly client?: SpotifyServiceClient;
  readonly now?: () => Date;
} = {}) {
  const client = new FakeClient();
  const authorization = new FakeAuthorization();
  const tokenStore = new FakeTokenStore(options.storedToken ?? null);
  const configuration = new FakeConfiguration(options.configuredClientId ?? null);
  const cache = new FakeCache(options.cached ?? null);
  const timers = new FakeTimers();
  const waits: number[] = [];
  let artworkDeletes = 0;
  let commandId = 0;
  const service = new SpotifyService({
    authorization,
    tokenStore: options.tokenStore ?? tokenStore,
    configuration,
    cache,
    artwork: { deleteAll: async () => { artworkDeletes += 1; } },
    client: options.client ?? client,
    now: options.now ?? (() => new Date(now)),
    wait: async (delayMs, signal) => {
      if (signal.aborted) throw signal.reason;
      waits.push(delayMs);
    },
    setTimer: timers.set,
    clearTimer: timers.clear,
    createCommandId: () => `spotify-command-${++commandId}`
  });
  return {
    service,
    client,
    authorization,
    tokenStore,
    configuration,
    cache,
    timers,
    waits,
    get artworkDeletes() { return artworkDeletes; }
  };
}

function token(accessToken = "access-token"): SpotifyTokenRecord {
  return {
    version: 1,
    accessToken,
    refreshToken: "refresh-token",
    expiresAt: "2026-09-03T18:00:00.000Z",
    refreshTokenExpiresAt: "2027-03-02T18:00:00.000Z",
    grantedScopes: ["user-read-playback-state"],
    authorizedAt: now.toISOString()
  };
}

const device: SpotifyDevice = {
  id: "device-1",
  name: "Kitchen speaker",
  available: true,
  active: true,
  kind: "speaker",
  restricted: false,
  supportsVolume: true,
  volumePercent: 35
};

function media(playbackState: SpotifyMediaSnapshot["playbackState"]): SpotifyMediaSnapshot {
  return {
    currentItem: {
      id: "track-1",
      title: "Morning Light",
      subtitle: "Example Artist",
      artworkUrl: null,
      durationSeconds: 210,
      kind: "track",
      uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC"
    },
    playbackState,
    progressSeconds: 42,
    volumePercent: 35,
    queuePreview: [],
    selectedDevice: device,
    savedContent: [],
    devices: [device],
    shuffle: false,
    repeat: "off",
    restrictions: [],
    confirmedAt: now.toISOString(),
    stale: false
  };
}

const playlist: SpotifyPlaylistSummary = {
  id: "37i9dQZF1DXcBWIGoYBM5M",
  uri: "spotify:playlist:37i9dQZF1DXcBWIGoYBM5M",
  title: "Morning",
  subtitle: "Soft start",
  artworkUrl: null,
  itemCount: 24
};

const searchItem: SpotifySearchItem = {
  id: "4uLU6hMCjMI75M1A2tKUQC",
  uri: "spotify:track:4uLU6hMCjMI75M1A2tKUQC",
  kind: "track",
  title: "Morning Light",
  subtitle: "Example Artist",
  artworkUrl: null
};

function runtime(overrides: Partial<SpotifyRuntimeSnapshot> = {}): SpotifyRuntimeSnapshot {
  return spotifyRuntimeSnapshotSchema.parse({
    connection: {
      state: "connected",
      clientIdConfigured: true,
      account: { id: "spotify-account", displayName: "Spotify account" },
      authorizationExpiresAt: null,
      message: null,
      updatedAt: now.toISOString()
    },
    media: overrides.media ?? media("playing"),
    devices: [device],
    playlists: [],
    search: null,
    commands: [],
    ...overrides
  });
}

async function resolveValue<T>(value: T | Error): Promise<T> {
  if (value instanceof Error) throw value;
  return value;
}

function deferred<T>(): { readonly promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void } {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => reject(signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    void operation.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

async function nextTurn(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

