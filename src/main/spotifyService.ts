import { randomUUID } from "node:crypto";
import {
  spotifyClientIdSchema,
  spotifyCommandSchema,
  spotifyRuntimeSnapshotSchema,
  spotifyPlaylistOffsetSchema,
  type SpotifyPlaylistResult,
  spotifySearchRequestSchema,
  spotifyCollectionRequestSchema,
  type SpotifyCollectionRequest,
  type SpotifyCollection,
  spotifySurfaceSchema,
  type SpotifyCommand,
  type SpotifyConnectionSnapshot,
  type SpotifyDevice,
  type SpotifyMediaSnapshot,
  type SpotifyPlaylistSummary,
  type SpotifyRuntimeSnapshot,
  type SpotifySearchItem,
  type SpotifySearchRequest,
  type SpotifySurface
} from "../shared/spotify";
import type { ProviderAdapter, ProviderRefreshResult } from "./providerCoordinator";
import {
  SpotifyAuthorizationError,
  spotifyOAuthCallbackTimeoutMs,
  type SpotifyAuthorizationPort
} from "./spotifyAuthorization";
import { SpotifyClientError } from "./spotifyClient";
import { SpotifyCommandQueue } from "./spotifyCommandQueue";
import type { SpotifyTokenRecord, SpotifyTokenStorePort } from "./spotifyTokenStore";

const PLAYING_MEDIA_REFRESH_MS = 1_500;
const PLAYING_TODAY_REFRESH_MS = 3_000;
const PAUSED_VISIBLE_REFRESH_MS = 8_000;
const OFFLINE_VISIBLE_REFRESH_MS = 30_000;
const PROVIDER_RETRY_DELAYS_MS = [250, 1_000] as const;

export interface SpotifyServiceClient {
  readAccount?(accessToken: string, signal: AbortSignal): Promise<NonNullable<SpotifyConnectionSnapshot["account"]>>;
  readCollection?(request: SpotifyCollectionRequest, accessToken: string, signal: AbortSignal): Promise<Omit<SpotifyCollection, "title">>;
  readPlayer(accessToken: string, signal: AbortSignal): Promise<SpotifyMediaSnapshot>;
  readDevices(accessToken: string, signal: AbortSignal): Promise<readonly SpotifyDevice[]>;
  readQueue(accessToken: string, signal: AbortSignal): Promise<SpotifyMediaSnapshot["queuePreview"]>;
  readPlaylists(accessToken: string, signal: AbortSignal, offset?: number): Promise<SpotifyPlaylistResult>;
  search(request: SpotifySearchRequest, accessToken: string, signal: AbortSignal): Promise<readonly SpotifySearchItem[]>;
  execute(command: SpotifyCommand, accessToken: string, signal: AbortSignal): Promise<void>;
}

export interface SpotifyClientConfigurationPort {
  read(): Promise<string | null>;
  write(clientId: string | null): Promise<void>;
}

export interface SpotifyStateCachePort {
  read(): Promise<SpotifyRuntimeSnapshot | null>;
  write(snapshot: SpotifyRuntimeSnapshot): Promise<void>;
  delete(): Promise<void>;
}

export interface SpotifyArtworkLifecyclePort {
  deleteAll(): Promise<void>;
}

export interface SpotifyServiceOptions {
  readonly authorization: SpotifyAuthorizationPort;
  readonly tokenStore: SpotifyTokenStorePort;
  readonly configuration: SpotifyClientConfigurationPort;
  readonly cache: SpotifyStateCachePort;
  readonly artwork: SpotifyArtworkLifecyclePort;
  readonly client: SpotifyServiceClient;
  readonly now?: () => Date;
  readonly wait?: (delayMs: number, signal: AbortSignal) => Promise<void>;
  readonly setTimer?: (callback: () => void, delayMs: number) => unknown;
  readonly clearTimer?: (handle: unknown) => void;
  readonly createCommandId?: () => string;
}

export interface SpotifyServicePort {
  snapshot(): SpotifyRuntimeSnapshot;
  subscribe(listener: (snapshot: SpotifyRuntimeSnapshot) => void): () => void;
  command(command: SpotifyCommand): Promise<SpotifyRuntimeSnapshot>;
  setSurface(surface: SpotifySurface): void;
}

export type SpotifyServiceErrorCode = "device-required" | "restricted";

export class SpotifyServiceError extends Error {
  constructor(readonly code: SpotifyServiceErrorCode) {
    super(code);
    this.name = "SpotifyServiceError";
  }
}

interface ActiveOperation {
  readonly controller: AbortController;
  dispose(): void;
}

/** Main-process Spotify authorization, confirmed-state reconciliation, commands, and adaptive polling. */
export class SpotifyService implements SpotifyServicePort {
  readonly providerAdapter: ProviderAdapter;

  private readonly listeners = new Set<(snapshot: SpotifyRuntimeSnapshot) => void>();
  private readonly operations = new Set<AbortController>();
  private readonly now: () => Date;
  private readonly wait: (delayMs: number, signal: AbortSignal) => Promise<void>;
  private readonly setTimer: (callback: () => void, delayMs: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private readonly createCommandId: () => string;
  private state: SpotifyRuntimeSnapshot;
  private confirmedMedia: SpotifyMediaSnapshot;
  private devices: readonly SpotifyDevice[] = [];
  private playlists: readonly SpotifyPlaylistSummary[] = [];
  private playlistPage: SpotifyRuntimeSnapshot["playlistPage"];
  private playlistError: string | null = null;
  private playlistSequence = 0;
  private playlistController: AbortController | null = null;
  private search: SpotifyRuntimeSnapshot["search"] = null;
  private searchError: string | null = null;
  private recentSelections: SpotifySearchItem[] = [];
  private collection: SpotifyCollection | null = null;
  private collectionError: string | null = null;
  private collectionSequence = 0;
  private collectionController: AbortController | null = null;
  private searchSequence = 0;
  private searchController: AbortController | null = null;
  private commands: SpotifyRuntimeSnapshot["commands"] = [];
  private readonly pendingCommands = new Map<string, SpotifyCommand>();
  private clientId: string | null = null;
  private token: SpotifyTokenRecord | null = null;
  private account: SpotifyConnectionSnapshot["account"] = null;
  private surface: SpotifySurface = "hidden";
  private commandQueue: SpotifyCommandQueue | null = null;
  private authorizationController: AbortController | null = null;
  private pollTimer: unknown = null;
  private refreshInFlight: Promise<SpotifyRuntimeSnapshot> | null = null;
  private tokenRefreshInFlight: Promise<SpotifyTokenRecord> | null = null;
  private started = false;
  private suspended = false;
  private disposed = false;
  private generation = 0;
  private commandSequence = 0;
  private lastRetryAfterMs: number | null = null;

  constructor(private readonly options: SpotifyServiceOptions) {
    this.now = options.now ?? (() => new Date());
    this.wait = options.wait ?? waitForDelay;
    this.setTimer = options.setTimer ?? ((callback, delayMs) => setTimeout(callback, delayMs));
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as NodeJS.Timeout));
    this.createCommandId = options.createCommandId ?? (() => `spotify-command-${++this.commandSequence}`);
    this.confirmedMedia = emptyMedia(this.now());
    this.state = immutableRuntime({
      connection: emptyConnection(),
      media: this.confirmedMedia,
      devices: [],
      playlists: [],
      search: null,
      commands: []
    });
    this.providerAdapter = Object.freeze({
      id: "spotify" as const,
      refresh: (signal: AbortSignal) => this.refreshForProvider(signal)
    });
  }

  async start(options: { readonly backgroundRefresh?: boolean } = {}): Promise<SpotifyRuntimeSnapshot> {
    this.assertUsable();
    if (this.started) return this.snapshot();
    this.started = true;
    const [rawClientId, tokenState, cached] = await Promise.all([
      this.options.configuration.read(),
      this.options.tokenStore.initialize(),
      this.options.cache.read()
    ]);
    this.clientId = rawClientId === null ? null : spotifyClientIdSchema.parse(rawClientId);
    this.token = await this.options.tokenStore.read();

    if (tokenState.state === "corrupt") {
      await this.options.tokenStore.delete().catch(() => undefined);
      this.token = null;
    }
    if (!this.clientId) {
      if (this.token) await this.options.tokenStore.delete().catch(() => undefined);
      this.token = null;
      return this.resetRuntime(connectionFor("unconfigured", false, null, null, null));
    }

    if (this.token && cached) this.restoreCache(cached);
    if (!this.token) {
      return this.publishCurrent(connectionFor(
        "needs-action",
        true,
        this.account,
        tokenState.state === "corrupt" ? "Reconnect Spotify." : "Connect Spotify to continue.",
        this.now()
      ));
    }

    this.publishCurrent(connectionFor("offline", true, this.account,
      cached ? "Showing cached Spotify data." : "Connecting to Spotify.", this.now()));
    if (options.backgroundRefresh) {
      // Refresh publishes provider failures itself; cancellation is expected during shutdown.
      void this.refreshSpotify().catch(() => undefined);
      return this.snapshot();
    }
    return this.refreshSpotify();
  }

  snapshot(): SpotifyRuntimeSnapshot {
    return immutableRuntime(this.state);
  }

  subscribe(listener: (snapshot: SpotifyRuntimeSnapshot) => void): () => void {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async getSpotifyConnection(): Promise<SpotifyRuntimeSnapshot> {
    this.assertUsable();
    return this.snapshot();
  }

  async configureSpotifyClient(rawClientId: string | null): Promise<SpotifyRuntimeSnapshot> {
    this.assertStarted();
    const clientId = rawClientId === null ? null : spotifyClientIdSchema.parse(rawClientId);
    if (clientId === this.clientId) return this.snapshot();
    this.cancelLiveWork();
    await Promise.all([
      this.options.configuration.write(clientId),
      this.options.tokenStore.delete(),
      this.options.cache.delete(),
      this.options.artwork.deleteAll()
    ]);
    this.clientId = clientId;
    this.token = null;
    this.account = null;
    return this.resetRuntime(clientId
      ? connectionFor("needs-action", true, null, "Connect Spotify to continue.", this.now())
      : connectionFor("unconfigured", false, null, null, null));
  }

  async connectSpotify(): Promise<SpotifyRuntimeSnapshot> {
    this.assertStarted();
    if (!this.clientId) return this.snapshot();
    if (this.authorizationController) return this.snapshot();
    const controller = new AbortController();
    this.authorizationController = controller;
    const generation = this.generation;
    const deadline = new Date(this.now().getTime() + spotifyOAuthCallbackTimeoutMs).toISOString();
    this.publishCurrent(connectionFor(
      "authorizing",
      true,
      this.account,
      "Finish signing in to Spotify.",
      this.now(),
      deadline
    ));
    try {
      const token = await this.options.authorization.connect(this.clientId, controller.signal);
      if (!this.isCurrent(generation) || controller.signal.aborted) return this.snapshot();
      await this.options.tokenStore.write(token);
      if (!this.isCurrent(generation) || controller.signal.aborted) return this.snapshot();
      this.token = token;
      this.account ??= fallbackAccount();
      return this.refreshSpotify();
    } catch (error) {
      if (!this.isCurrent(generation) || controller.signal.aborted) return this.snapshot();
      return this.publishFailure(error);
    } finally {
      if (this.authorizationController === controller) this.authorizationController = null;
    }
  }

  async cancelSpotifyConnect(): Promise<SpotifyRuntimeSnapshot> {
    this.assertStarted();
    if (!this.authorizationController) return this.snapshot();
    this.generation += 1;
    this.authorizationController.abort(abortError("Spotify authorization was cancelled."));
    this.authorizationController = null;
    return this.publishCurrent(connectionFor("needs-action", true, this.account, "Spotify connection was canceled.", this.now()));
  }

  async disconnectSpotify(): Promise<SpotifyRuntimeSnapshot> {
    this.assertStarted();
    this.cancelLiveWork();
    await Promise.all([
      this.options.tokenStore.delete(),
      this.options.cache.delete(),
      this.options.artwork.deleteAll()
    ]);
    this.token = null;
    this.account = null;
    return this.resetRuntime(this.clientId
      ? connectionFor("needs-action", true, null, "Spotify is disconnected.", this.now())
      : connectionFor("unconfigured", false, null, null, null));
  }

  async refreshSpotify(parentSignal?: AbortSignal): Promise<SpotifyRuntimeSnapshot> {
    this.assertStarted();
    if (this.refreshInFlight) return this.refreshInFlight;
    const refresh = this.performRefresh(parentSignal);
    this.refreshInFlight = refresh;
    try {
      return await refresh;
    } finally {
      if (this.refreshInFlight === refresh) this.refreshInFlight = null;
    }
  }

  async sendSpotifyCommand(command: SpotifyCommand): Promise<SpotifyRuntimeSnapshot> {
    return this.command(command);
  }

  async command(rawCommand: SpotifyCommand): Promise<SpotifyRuntimeSnapshot> {
    this.assertStarted();
    const command = spotifyCommandSchema.parse(rawCommand);
    const selectionGeneration = this.generation;
    const selectedUri = command.kind === "play" ? command.contextUri ?? command.uris?.[0] : undefined;
    const selection = selectedUri ? this.findSelection(selectedUri) : undefined;
    if (!this.token || !this.clientId) {
      return this.publishCurrent(this.actionRequiredConnection("Connect Spotify to use playback controls."));
    }
    const proposedId = this.createCommandId();
    // Restarted sequences can overlap persisted receipts. Keep old outcomes intact
    // and give this request a fresh identity for renderer confirmation.
    const id = this.commands.some(command => command.id === proposedId)
      ? `spotify-command-${randomUUID()}`
      : proposedId;
    this.commands = [...this.commands, {
      id,
      kind: command.kind,
      status: "pending" as const,
      issuedAt: this.now().toISOString(),
      message: null
    }].slice(-20);
    this.pendingCommands.set(id, command);
    this.publishCurrent(this.state.connection);

    try {
      await this.ensureCommandQueue().enqueue(command);
      if (selection && this.isCurrent(selectionGeneration)) this.rememberSelection(selection);
      this.updateCommand(id, "succeeded", null);
      this.publishCurrent(this.state.connection);
      // An existing poll may still return playback from before this mutation.
      // Keep the optimistic value until a subsequent read can confirm it.
      if (this.refreshInFlight) await this.refreshInFlight;
      await this.refreshSpotify();
      this.pendingCommands.delete(id);
      return this.publishCurrent(this.state.connection);
    } catch (error) {
      this.pendingCommands.delete(id);
      this.updateCommand(id, "failed", commandFailureMessage(error));
      if (isAbort(error)) {
        this.publishCurrent(this.state.connection);
        throw error;
      }
      this.publishFailure(error);
      throw error;
    }
  }

  async searchSpotify(rawRequest: SpotifySearchRequest): Promise<SpotifyRuntimeSnapshot> {
    this.assertStarted();
    const request = spotifySearchRequestSchema.parse(rawRequest);
    const generation = this.generation;
    const sequence = ++this.searchSequence;
    this.searchController?.abort(abortError("Spotify search was superseded."));
    const operation = this.beginOperation();
    this.searchController = operation.controller;
    try {
      const items = await this.withAccessToken(
        (accessToken) => this.options.client.search(request, accessToken, operation.controller.signal),
        operation.controller.signal
      );
      if (!this.isCurrent(generation) || sequence !== this.searchSequence || operation.controller.signal.aborted) return this.snapshot();
      this.search = { query: request.query, items: [...items], updatedAt: this.now().toISOString(), request };
      this.searchError = null;
      this.publishCurrent(this.state.connection);
      await this.writeCache();
      // A replacement query or disconnect can complete during persistence.
      return this.snapshot();
    } catch (error) {
      if (!this.isCurrent(generation) || sequence !== this.searchSequence || operation.controller.signal.aborted) return this.snapshot();
      if (isAbort(error)) throw error;
      if (error instanceof SpotifyClientError && error.code === "unauthorized"
        || error instanceof SpotifyAuthorizationError && ["authorization-expired", "scope-required"].includes(error.reason)) return this.publishFailure(error);
      this.searchError = "Spotify search could not be completed. Your previous results are unchanged. Try again.";
      return this.publishCurrent(this.state.connection);
    } finally {
      if (this.searchController === operation.controller) this.searchController = null;
      operation.dispose();
    }
  }

  private findSelection(uri: string): SpotifySearchItem | undefined {
    return [...(this.search?.items ?? []), ...(this.collection?.items ?? []), ...this.recentSelections,
      ...this.playlists.map(playlist => ({ id: playlist.id, uri: playlist.uri, title: playlist.title, subtitle: playlist.subtitle, artworkUrl: playlist.artworkUrl, kind: "playlist" as const }))].find(item => item.uri === uri);
  }

  private rememberSelection(item: SpotifySearchItem): void {
    this.recentSelections = [item, ...this.recentSelections.filter(previous => previous.uri !== item.uri)].slice(0, 24);
  }

  async browseSpotifyCollection(raw: SpotifyCollectionRequest): Promise<SpotifyRuntimeSnapshot> {
    this.assertStarted();
    const request = spotifyCollectionRequestSchema.parse(raw);
    const generation = this.generation;
    const sequence = ++this.collectionSequence;
    const parent = this.findSelection(request.uri);
    this.collectionController?.abort(abortError("Spotify collection request superseded."));
    const operation = this.beginOperation();
    this.collectionController = operation.controller;
    try {
      const page = await this.withAccessToken(accessToken => {
        if (!this.options.client.readCollection) throw new Error("Collection browsing unavailable");
        return this.options.client.readCollection(request, accessToken, operation.controller.signal);
      }, operation.controller.signal);
      if (!this.isCurrent(generation) || sequence !== this.collectionSequence || operation.controller.signal.aborted) return this.snapshot();
      this.collection = { ...page, title: parent?.title ?? "Selected collection" };
      this.collectionError = null;
      if (parent) this.rememberSelection(parent);
      this.publishCurrent(this.state.connection);
      await this.writeCache();
      return this.snapshot();
    } catch (error) {
      if (!this.isCurrent(generation) || sequence !== this.collectionSequence || operation.controller.signal.aborted) return this.snapshot();
      if (error instanceof SpotifyClientError && error.code === "unauthorized"
        || error instanceof SpotifyAuthorizationError && ["authorization-expired", "scope-required"].includes(error.reason)) return this.publishFailure(error);
      this.collectionError = error instanceof SpotifyClientError && error.code === "access-denied" && request.uri.startsWith("spotify:playlist:")
        ? "Spotify limits this playlist to its owner and collaborators. You can still use its Play button."
        : "Spotify could not load this collection. Try again.";
      return this.publishCurrent(this.state.connection);
    } finally {
      if (this.collectionController === operation.controller) this.collectionController = null;
      operation.dispose();
    }
  }

  async loadSpotifyPlaylists(rawOffset = 0): Promise<SpotifyRuntimeSnapshot> {
    this.assertStarted();
    const offset = spotifyPlaylistOffsetSchema.parse(rawOffset);
    const generation = this.generation;
    const sequence = ++this.playlistSequence;
    this.playlistController?.abort(abortError("Spotify library request was superseded."));
    const operation = this.beginOperation();
    this.playlistController = operation.controller;
    try {
      const { page, account } = await this.withAccessToken(async accessToken => {
        const [page, account] = await Promise.all([
          this.options.client.readPlaylists(accessToken, operation.controller.signal, offset),
          (!this.account || this.account.id === "spotify-account") && this.options.client.readAccount
            ? this.options.client.readAccount(accessToken, operation.controller.signal)
            : Promise.resolve(this.account)
        ]);
        return { page, account };
      }, operation.controller.signal);
      if (!this.isCurrent(generation) || sequence !== this.playlistSequence || operation.controller.signal.aborted) return this.snapshot();
      if (account) this.account = account;
      this.playlists = [...page.items];
      this.playlistPage = { offset: page.offset, total: page.total, nextOffset: page.nextOffset, previousOffset: page.previousOffset };
      this.playlistError = null;
      this.confirmedMedia = withSavedContent(this.confirmedMedia, this.playlists);
      this.publishCurrent(connectedConnection(this.account, this.now()));
      await this.writeCache();
      // Persistence may outlive a replacement page request or disconnect.
      // IPC callers must receive the current state, never the pre-write page.
      return this.snapshot();
    } catch (error) {
      if (!this.isCurrent(generation) || sequence !== this.playlistSequence || operation.controller.signal.aborted) return this.snapshot();
      if (isAbort(error)) throw error;
      if (error instanceof SpotifyClientError && error.code === "unauthorized"
        || error instanceof SpotifyAuthorizationError && ["authorization-expired", "scope-required"].includes(error.reason)) return this.publishFailure(error);
      this.playlistError = "Spotify playlists could not be loaded. Retry the library.";
      return this.publishCurrent(this.state.connection);
    } finally {
      if (this.playlistController === operation.controller) this.playlistController = null;
      operation.dispose();
    }
  }

  setSpotifySurface(surface: SpotifySurface): void {
    this.setSurface(surface);
  }

  setSurface(rawSurface: SpotifySurface): void {
    this.assertUsable();
    const surface = spotifySurfaceSchema.parse(rawSurface);
    if (surface === this.surface) return;
    this.surface = surface;
    this.clearPolling();
    if (surface !== "hidden" && this.started && !this.suspended && this.token) {
      void this.refreshSpotify().catch(() => undefined);
    }
  }

  suspend(): void {
    this.assertUsable();
    if (this.suspended) return;
    this.suspended = true;
    this.abortOperations();
    this.clearPolling();
    const authorizationWasActive = this.authorizationController !== null;
    this.authorizationController?.abort(abortError("Spotify authorization was cancelled."));
    this.authorizationController = null;
    this.commandQueue?.dispose();
    this.commandQueue = null;
    if (this.token && this.clientId) {
      this.confirmedMedia = markMediaStale(this.confirmedMedia);
      this.publishCurrent(connectionFor("offline", true, this.account, "Spotify refresh is paused.", this.now()));
    } else if (authorizationWasActive) {
      this.publishCurrent(this.actionRequiredConnection("Spotify connection was paused."));
    }
  }

  async resume(): Promise<SpotifyRuntimeSnapshot> {
    this.assertUsable();
    if (!this.started) return this.start();
    this.suspended = false;
    return this.refreshSpotify();
  }

  dispose(): void {
    if (this.disposed) return;
    this.cancelLiveWork();
    this.disposed = true;
    this.listeners.clear();
  }

  private async performRefresh(parentSignal?: AbortSignal): Promise<SpotifyRuntimeSnapshot> {
    if (!this.clientId) return this.resetRuntime(connectionFor("unconfigured", false, null, null, null));
    if (!this.token) return this.publishCurrent(connectionFor("needs-action", true, this.account, "Connect Spotify to continue.", this.now()));
    if (this.suspended) return this.snapshot();
    this.clearPolling();
    const operation = this.beginOperation(parentSignal);
    const generation = this.generation;
    try {
      let attempt = 0;
      while (true) {
        try {
          const projection = await this.withAccessToken(async (accessToken) => {
            const [media, devices, queue] = await Promise.all([
              this.options.client.readPlayer(accessToken, operation.controller.signal),
              this.options.client.readDevices(accessToken, operation.controller.signal),
              this.options.client.readQueue(accessToken, operation.controller.signal).catch(error => {
                // Queue availability is independent of the player and active device.
                // Do not discard fresh playback because this optional endpoint failed.
                if (isProviderUnavailable(error) || error instanceof SpotifyClientError && error.code === "no-active-device") return [];
                throw error;
              })
            ]);
            return { media, devices, queue };
          }, operation.controller.signal);
          if (!this.isCurrent(generation)) return this.snapshot();
          this.devices = [...projection.devices];
          const selectedDevice = projection.media.selectedDevice
            ?? this.devices.find((device) => device.active)
            ?? null;
          if (projection.media.selectedDevice) {
            // Player and discovery are independent snapshots. Keep device controls
            // consistent with the device that supplied the current playback state.
            this.devices = this.devices.map(device => ({ ...device, active: device.id === selectedDevice?.id && selectedDevice.active }));
            if (selectedDevice?.id) {
              const current = { ...selectedDevice, id: selectedDevice.id };
              this.devices = [current, ...this.devices.filter(device => device.id !== current.id)].slice(0, 16);
            }
          }
          this.confirmedMedia = withSavedContent({
            ...projection.media,
            devices: [...this.devices],
            selectedDevice,
            queuePreview: [...projection.queue],
            stale: false
          }, this.playlists);
          this.account ??= fallbackAccount();
          this.lastRetryAfterMs = null;
          const snapshot = this.publishCurrent(connectedConnection(this.account, this.now()));
          await this.writeCache();
          return snapshot;
        } catch (error) {
          if (isProviderUnavailable(error) && attempt < PROVIDER_RETRY_DELAYS_MS.length) {
            await this.wait(PROVIDER_RETRY_DELAYS_MS[attempt]!, operation.controller.signal);
            attempt += 1;
            continue;
          }
          if (isAbort(error) || !this.isCurrent(generation)) throw error;
          return this.publishFailure(error);
        }
      }
    } finally {
      operation.dispose();
      if (this.isCurrent(generation)) this.schedulePolling();
    }
  }

  private async withAccessToken<T>(
    operation: (accessToken: string) => Promise<T>,
    signal: AbortSignal
  ): Promise<T> {
    let token = await this.freshToken(signal);
    try {
      return await operation(token.accessToken);
    } catch (error) {
      if (!(error instanceof SpotifyClientError) || error.code !== "unauthorized") throw error;
      // Another request may have rotated this grant while the old request was
      // in flight. Reuse the saved replacement before attempting a refresh.
      const current = await this.freshToken(signal);
      token = current.accessToken === token.accessToken ? await this.refreshToken(current, signal) : current;
      if (signal.aborted) throw abortError("Spotify operation was cancelled.");
      return operation(token.accessToken);
    }
  }

  private async freshToken(signal: AbortSignal): Promise<SpotifyTokenRecord> {
    const generation = this.generation;
    // A rotation already being saved when sleep begins can finish on disk
    // without updating memory. Read through the store's serialized writes.
    const persisted = await this.options.tokenStore.read();
    if (!this.isCurrent(generation) || signal.aborted) throw abortError("Spotify token read was cancelled.");
    this.token = persisted;
    if (!this.token) throw new SpotifyAuthorizationError("authorization-expired");
    const expiresSoon = new Date(this.token.expiresAt).getTime() <= this.now().getTime() + 60_000;
    const fresh = expiresSoon ? await this.refreshToken(this.token, signal) : this.token;
    if (!this.isCurrent(generation) || signal.aborted) throw abortError("Spotify token read was cancelled.");
    return fresh;
  }

  private async refreshToken(token: SpotifyTokenRecord, signal: AbortSignal): Promise<SpotifyTokenRecord> {
    if (signal.aborted) throw abortError("Spotify token refresh was cancelled.");
    if (!this.clientId) throw new SpotifyAuthorizationError("authorization-expired");
    if (this.tokenRefreshInFlight) return this.tokenRefreshInFlight;
    const generation = this.generation;
    const clientId = this.clientId;
    // The grant belongs to the account, not the search or poll that first needs
    // it. Superseding one request must not discard a rotated refresh token.
    const operation = this.beginOperation();
    const refreshSignal = operation.controller.signal;
    const refresh = (async () => {
      const refreshed = await this.options.authorization.refresh(clientId, token, refreshSignal);
      // A provider response may finish after abort. Never enqueue an obsolete
      // credential write behind a disconnect or a replacement client ID.
      if (!this.isCurrent(generation) || refreshSignal.aborted) throw abortError("Spotify token refresh was cancelled.");
      await this.options.tokenStore.write(refreshed);
      // The store serializes an already-enqueued write before delete. Its late
      // completion must not restore this service's in-memory account either.
      if (!this.isCurrent(generation) || refreshSignal.aborted) throw abortError("Spotify token refresh was cancelled.");
      this.token = refreshed;
      return refreshed;
    })();
    this.tokenRefreshInFlight = refresh;
    try {
      return await refresh;
    } finally {
      operation.dispose();
      if (this.tokenRefreshInFlight === refresh) this.tokenRefreshInFlight = null;
    }
  }

  private ensureCommandQueue(): SpotifyCommandQueue {
    if (this.commandQueue) return this.commandQueue;
    this.commandQueue = new SpotifyCommandQueue({
      send: (command, signal) => {
        if (command.kind !== "transfer-device" && !this.confirmedMedia.selectedDevice?.active) {
          throw new SpotifyServiceError("device-required");
        }
        if (this.confirmedMedia.restrictions.includes(commandRestriction(command))) {
          throw new SpotifyServiceError("restricted");
        }
        return this.withAccessToken(
          (accessToken) => this.options.client.execute(command, accessToken, signal),
          signal
        );
      }
    });
    return this.commandQueue;
  }

  private async refreshForProvider(signal: AbortSignal): Promise<ProviderRefreshResult> {
    const snapshot = await this.refreshSpotify(signal);
    const updatedAt = snapshot.connection.updatedAt;
    if (snapshot.connection.state === "connected") return { state: "live", updatedAt };
    if (snapshot.connection.state === "offline") {
      return {
        state: "offline",
        updatedAt,
        ...(snapshot.connection.message ? { message: snapshot.connection.message } : {}),
        retryAfterMs: this.lastRetryAfterMs
      };
    }
    return {
      state: "needs-action",
      updatedAt,
      ...(snapshot.connection.message ? { message: snapshot.connection.message } : {})
    };
  }

  private publishFailure(error: unknown): SpotifyRuntimeSnapshot {
    if (error instanceof SpotifyServiceError) {
      const message = error.code === "device-required"
        ? "Choose a Spotify device."
        : "This action is unavailable on the current Spotify device.";
      return this.publishCurrent(connectionFor("connected", true, this.account ?? fallbackAccount(), message, this.now()));
    }
    this.confirmedMedia = markMediaStale(this.confirmedMedia);
    if (error instanceof SpotifyAuthorizationError) {
      if (error.reason === "provider-unavailable" && this.token) {
        return this.publishCurrent(connectionFor("offline", true, this.account, "Spotify authorization is temporarily unavailable. Retrying automatically.", this.now()));
      }
      if (["authorization-expired", "scope-required"].includes(error.reason)) {
        this.token = null;
        void this.options.tokenStore.delete().catch(() => undefined);
        return this.publishCurrent(this.actionRequiredConnection("Reconnect Spotify."));
      }
      if (error.reason === "cancelled") {
        return this.publishCurrent(this.actionRequiredConnection("Spotify connection was canceled."));
      }
      return this.publishCurrent(this.clientId
        ? connectionFor("error", true, this.account, "Spotify authorization failed.", this.now())
        : connectionFor("unconfigured", false, null, null, null));
    }
    if (error instanceof SpotifyClientError) {
      switch (error.code) {
        case "no-active-device":
          this.devices = this.devices.map(device => ({ ...device, active: false }));
          this.confirmedMedia = { ...this.confirmedMedia, selectedDevice: null, devices: [...this.devices], playbackState: "stopped" };
          return this.publishCurrent(connectionFor("connected", true, this.account ?? fallbackAccount(), "Spotify is connected. Choose an available playback device.", this.now()));
        case "premium-required":
          return this.publishCurrent(connectionFor("premium-required", true, this.account, "Spotify Premium is required for playback control.", this.now()));
        case "access-denied":
          return this.publishCurrent(connectionFor("access-denied", true, this.account, "Spotify denied API access. Check app Users Management and permissions, then retry.", this.now()));
        case "rate-limited":
          this.lastRetryAfterMs = error.retryAfterMs;
          return this.publishCurrent(connectionFor("offline", true, this.account, "Spotify is rate limiting updates.", this.now()));
        case "quota-exceeded":
          return this.publishCurrent(connectionFor("error", true, this.account, "Spotify API quota is exhausted.", this.now()));
        case "malformed-response":
          return this.publishCurrent(connectionFor("error", true, this.account, "Spotify returned an invalid response.", this.now()));
        case "provider-unavailable":
          return this.publishCurrent(connectionFor("offline", true, this.account, "Spotify is unavailable.", this.now()));
        case "unauthorized":
          return this.publishCurrent(connectionFor("needs-action", true, this.account, "Reconnect Spotify.", this.now()));
      }
    }
    return this.publishCurrent(this.clientId
      ? connectionFor("error", true, this.account, boundedMessage(error, "Spotify operation failed."), this.now())
      : connectionFor("unconfigured", false, null, null, null));
  }

  private actionRequiredConnection(message: string): SpotifyConnectionSnapshot {
    return this.clientId
      ? connectionFor("needs-action", true, this.account, message, this.now())
      : connectionFor("unconfigured", false, null, null, null);
  }

  private publishCurrent(connection: SpotifyConnectionSnapshot): SpotifyRuntimeSnapshot {
    let media = this.confirmedMedia;
    for (const command of this.pendingCommands.values()) media = applyOptimisticCommand(media, command, this.devices);
    return this.publish({
      connection,
      media,
      devices: [...this.devices],
      playlists: [...this.playlists],
      ...(this.playlistPage ? { playlistPage: this.playlistPage } : {}),
      playlistError: this.playlistError,
      searchError: this.searchError,
      search: this.search,
      recentSelections: this.recentSelections,
      collection: this.collection,
      collectionError: this.collectionError,
      commands: [...this.commands]
    });
  }

  private publish(candidate: SpotifyRuntimeSnapshot): SpotifyRuntimeSnapshot {
    if (this.disposed) return this.snapshot();
    this.state = immutableRuntime(spotifyRuntimeSnapshotSchema.parse(candidate));
    const snapshot = this.snapshot();
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot);
      } catch {
        // Observer failures cannot alter validated Spotify state.
      }
    }
    return this.snapshot();
  }

  private resetRuntime(connection: SpotifyConnectionSnapshot): SpotifyRuntimeSnapshot {
    this.recentSelections = [];
    this.collection = null;
    this.collectionError = null;
    this.confirmedMedia = emptyMedia(this.now());
    this.devices = [];
    this.playlists = [];
    this.playlistPage = undefined;
    this.playlistError = null;
    this.search = null;
    this.searchError = null;
    this.commands = [];
    this.pendingCommands.clear();
    this.lastRetryAfterMs = null;
    return this.publishCurrent(connection);
  }

  private restoreCache(raw: SpotifyRuntimeSnapshot): void {
    const cached = spotifyRuntimeSnapshotSchema.parse(raw);
    this.recentSelections = cached.recentSelections ?? [];
    this.collection = cached.collection ?? null;
    this.collectionError = null;
    this.account = cached.connection.account;
    this.confirmedMedia = markMediaStale(cached.media);
    this.devices = cached.devices;
    this.playlists = cached.playlists;
    this.playlistPage = cached.playlistPage;
    this.playlistError = cached.playlistError ?? null;
    this.search = cached.search;
    this.searchError = cached.searchError ?? null;
    this.commands = cached.commands.filter((command) => command.status !== "pending").slice(-20);
  }

  private async writeCache(): Promise<void> {
    const cached = spotifyRuntimeSnapshotSchema.parse({
      ...this.state,
      media: this.confirmedMedia,
      commands: this.commands.filter((command) => command.status !== "pending")
    });
    await this.options.cache.write(cached).catch(() => undefined);
  }

  private updateCommand(id: string, status: "succeeded" | "failed", message: string | null): void {
    this.commands = this.commands.map((command) => command.id === id ? { ...command, status, message } : command);
  }

  private schedulePolling(): void {
    this.clearPolling();
    if (this.disposed || this.suspended || this.surface === "hidden" || !this.token) return;
    let delay: number | null = null;
    if (this.state.connection.state === "connected") {
      delay = this.confirmedMedia.playbackState === "playing"
        ? this.surface === "media" ? PLAYING_MEDIA_REFRESH_MS : PLAYING_TODAY_REFRESH_MS
        : PAUSED_VISIBLE_REFRESH_MS;
    } else if (this.state.connection.state === "offline") {
      delay = this.lastRetryAfterMs ?? OFFLINE_VISIBLE_REFRESH_MS;
    }
    if (delay === null) return;
    this.pollTimer = this.setTimer(() => {
      this.pollTimer = null;
      void this.refreshSpotify().catch(() => undefined);
    }, delay);
  }

  private clearPolling(): void {
    if (this.pollTimer === null) return;
    this.clearTimer(this.pollTimer);
    this.pollTimer = null;
  }

  private beginOperation(parentSignal?: AbortSignal): ActiveOperation {
    const controller = new AbortController();
    const onAbort = (): void => controller.abort(parentSignal?.reason ?? abortError("Spotify operation was cancelled."));
    if (parentSignal?.aborted) onAbort();
    else parentSignal?.addEventListener("abort", onAbort, { once: true });
    this.operations.add(controller);
    return {
      controller,
      dispose: () => {
        this.operations.delete(controller);
        parentSignal?.removeEventListener("abort", onAbort);
      }
    };
  }

  private abortOperations(): void {
    this.generation += 1;
    // New connections/resume must not join work belonging to the old session.
    // Each old finally block already clears only its own promise identity.
    this.refreshInFlight = null;
    this.tokenRefreshInFlight = null;
    for (const controller of this.operations) controller.abort(abortError("Spotify operation was cancelled."));
    this.operations.clear();
  }

  private cancelLiveWork(): void {
    this.abortOperations();
    this.clearPolling();
    this.authorizationController?.abort(abortError("Spotify authorization was cancelled."));
    this.authorizationController = null;
    this.commandQueue?.dispose();
    this.commandQueue = null;
    this.pendingCommands.clear();
    this.commands = this.commands.map((command) => command.status === "pending"
      ? { ...command, status: "failed", message: "Spotify operation was canceled." }
      : command);
  }

  private isCurrent(generation: number): boolean {
    return !this.disposed && generation === this.generation;
  }

  private assertStarted(): void {
    this.assertUsable();
    if (!this.started) throw new Error("Spotify service has not started");
  }

  private assertUsable(): void {
    if (this.disposed) throw new Error("Spotify service is disposed");
  }
}

function emptyConnection(): SpotifyConnectionSnapshot {
  return {
    state: "unconfigured",
    clientIdConfigured: false,
    account: null,
    authorizationExpiresAt: null,
    message: null,
    updatedAt: null
  };
}

function connectionFor(
  state: SpotifyConnectionSnapshot["state"],
  clientIdConfigured: boolean,
  account: SpotifyConnectionSnapshot["account"],
  message: string | null,
  updatedAt: Date | null,
  authorizationExpiresAt: string | null = null
): SpotifyConnectionSnapshot {
  return {
    state,
    clientIdConfigured,
    account,
    authorizationExpiresAt,
    message,
    updatedAt: updatedAt?.toISOString() ?? null
  };
}

function connectedConnection(account: SpotifyConnectionSnapshot["account"], now: Date): SpotifyConnectionSnapshot {
  return connectionFor("connected", true, account ?? fallbackAccount(), null, now);
}

function fallbackAccount(): NonNullable<SpotifyConnectionSnapshot["account"]> {
  return { id: "spotify-account", displayName: "Spotify account" };
}

function emptyMedia(now: Date): SpotifyMediaSnapshot {
  return {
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
    confirmedAt: now.toISOString(),
    stale: false
  };
}

function markMediaStale(media: SpotifyMediaSnapshot): SpotifyMediaSnapshot {
  return { ...media, stale: true };
}

function withSavedContent(media: SpotifyMediaSnapshot, playlists: readonly SpotifyPlaylistSummary[]): SpotifyMediaSnapshot {
  return {
    ...media,
    savedContent: playlists.map((playlist) => ({
      id: playlist.id,
      title: playlist.title,
      kind: "playlist" as const,
      subtitle: playlist.subtitle
    })).slice(0, 24)
  };
}

function applyOptimisticCommand(
  media: SpotifyMediaSnapshot,
  command: SpotifyCommand,
  devices: readonly SpotifyDevice[]
): SpotifyMediaSnapshot {
  switch (command.kind) {
    case "play": return { ...media, playbackState: "playing" };
    case "pause": return { ...media, playbackState: "paused" };
    case "seek": return { ...media, progressSeconds: command.positionMs / 1_000 };
    case "volume": return { ...media, volumePercent: command.volumePercent };
    case "shuffle": return { ...media, shuffle: command.enabled };
    case "repeat": return { ...media, repeat: command.mode };
    case "transfer-device": {
      const selected = devices.find((device) => device.id === command.deviceId) ?? media.selectedDevice;
      return {
        ...media,
        selectedDevice: selected,
        playbackState: command.play ? "playing" : media.playbackState,
        devices: devices.map((device) => ({ ...device, active: device.id === command.deviceId }))
      };
    }
    default: return media;
  }
}

function commandFailureMessage(error: unknown): string {
  if (error instanceof SpotifyServiceError) {
    return error.code === "device-required"
      ? "Choose a Spotify device."
      : "This action is unavailable on the current Spotify device.";
  }
  if (error instanceof SpotifyClientError) {
    switch (error.code) {
      case "no-active-device": return "Spotify is connected. Choose an available playback device.";
      case "premium-required": return "Spotify Premium is required.";
      case "access-denied": return "Spotify denied this action. Review Spotify setup and device restrictions.";
      case "rate-limited": return "Spotify is rate limiting commands.";
      case "quota-exceeded": return "Spotify API quota is exhausted.";
      case "unauthorized": return "Reconnect Spotify.";
      default: return "Spotify command failed.";
    }
  }
  return boundedMessage(error, "Spotify command failed.");
}

function commandRestriction(command: SpotifyCommand): SpotifyMediaSnapshot["restrictions"][number] {
  switch (command.kind) {
    case "next": return "skip-next";
    case "previous": return "skip-previous";
    case "add-to-queue": return "queue";
    case "transfer-device": return "transfer-device";
    default: return command.kind;
  }
}

function boundedMessage(error: unknown, fallback: string): string {
  const value = error instanceof Error ? error.message : fallback;
  return value.trim().slice(0, 160).trim() || fallback;
}

function isProviderUnavailable(error: unknown): boolean {
  return error instanceof SpotifyClientError && error.code === "provider-unavailable";
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function abortError(message: string): DOMException {
  return new DOMException(message, "AbortError");
}

function waitForDelay(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason ?? abortError("Spotify operation was cancelled."));
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(finish, delayMs);
    const onAbort = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      reject(signal.reason ?? abortError("Spotify operation was cancelled."));
    };
    function finish(): void {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function immutableRuntime(value: SpotifyRuntimeSnapshot): SpotifyRuntimeSnapshot {
  return deepFreeze(structuredClone(spotifyRuntimeSnapshotSchema.parse(value)));
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
