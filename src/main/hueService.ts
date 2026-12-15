import { smartHomeSnapshotSchema, type SmartHomeSnapshot } from "../shared/contracts";
import {
  hueCommandSchema,
  hueRuntimeSnapshotSchema,
  type HueBridgeCandidate,
  type HueCommand,
  type HueDiscoverRequest,
  type HuePairRequest,
  type HueRuntimeSnapshot
} from "../shared/hue";
import type { HueEventChange, HuePairResult, HuePreparedCommand, HueSubscription } from "./hueClient";
import { HueCommandQueue } from "./hueCommandQueue";
import type { HueDiscovery, HueManualAddressValidation } from "./hueDiscovery";
import type { HueCredentials } from "./hueStore";
import type { HuePeerIdentity } from "./hueTransport";
import type { ProviderAdapter, ProviderRefreshResult } from "./providerCoordinator";

const LINK_BUTTON_WINDOW_MS = 30_000;
const OFFLINE_MESSAGE = "Hue bridge is offline.";

export interface HueServiceClient {
  pair(signal: AbortSignal): Promise<HuePairResult>;
  readSnapshot(signal: AbortSignal): Promise<SmartHomeSnapshot>;
  prepareCommand(command: HueCommand): readonly HuePreparedCommand[];
  sendCommand(command: HuePreparedCommand, signal: AbortSignal): Promise<void>;
  subscribe(subscription: HueSubscription): Promise<void>;
}

export interface HuePairingSession {
  readonly client: HueServiceClient;
  trustedPeer(): HuePeerIdentity | null;
}

export interface HueServiceClientFactory {
  forPairing(candidate: HueBridgeCandidate, peer: HuePeerIdentity | null): HuePairingSession;
  forCredentials(credentials: HueCredentials): HueServiceClient;
}

export interface HueCredentialStorePort {
  read(): Promise<HueCredentials | null>;
  write(credentials: HueCredentials): Promise<void>;
  remove(): Promise<void>;
}

export interface HueCacheStorePort {
  read(): Promise<SmartHomeSnapshot | null>;
  write(snapshot: SmartHomeSnapshot): Promise<void>;
  remove(): Promise<void>;
}

export interface HueServiceOptions {
  readonly discovery: HueDiscovery;
  readonly credentialStore: HueCredentialStorePort;
  readonly cacheStore: HueCacheStorePort;
  readonly clientFactory: HueServiceClientFactory;
  readonly now?: () => Date;
  readonly wait?: (delayMs: number, signal: AbortSignal) => Promise<void>;
  readonly createCommandId?: () => string;
  readonly linkButtonWindowMs?: number;
}

interface RecentCommand {
  readonly id: string;
  readonly summary: string;
  readonly status: "pending" | "succeeded" | "failed";
  readonly issuedAt: string;
}

interface PendingCommand {
  readonly command: HueCommand;
  readonly order: number;
}

interface ActiveOperation {
  readonly controller: AbortController;
  dispose(): void;
}

/** Main-process Hue lifecycle, state reconciliation, optimistic projection, and provider boundary. */
export class HueService {
  readonly providerAdapter: ProviderAdapter;

  private readonly listeners = new Set<(snapshot: HueRuntimeSnapshot) => void>();
  private readonly operations = new Set<AbortController>();
  private readonly manualPeers = new Map<string, HuePeerIdentity>();
  private readonly now: () => Date;
  private readonly linkButtonWindowMs: number;
  private readonly createCommandId: () => string;
  private state: HueRuntimeSnapshot = immutableRuntime({
    connection: {
      state: "unconfigured",
      bridge: null,
      candidates: [],
      linkButtonDeadline: null,
      message: null,
      updatedAt: null
    },
    smartHome: emptySmartHome()
  });
  private confirmedHome: SmartHomeSnapshot = emptySmartHome();
  private recentCommands: RecentCommand[] = [];
  private readonly pendingCommands = new Map<string, PendingCommand>();
  private readonly confirmedPropertyOrders = new Map<string, number>();
  private credentials: HueCredentials | null = null;
  private client: HueServiceClient | null = null;
  private commandQueue: HueCommandQueue | null = null;
  private subscriptionController: AbortController | null = null;
  private started = false;
  private suspended = false;
  private disposed = false;
  private generation = 0;
  private commandSequence = 0;
  private authoritySequence = 0;

  constructor(private readonly options: HueServiceOptions) {
    this.now = options.now ?? (() => new Date());
    this.linkButtonWindowMs = options.linkButtonWindowMs ?? LINK_BUTTON_WINDOW_MS;
    this.createCommandId = options.createCommandId ?? (() => `hue-command-${++this.commandSequence}`);
    this.providerAdapter = Object.freeze({
      id: "hue" as const,
      refresh: (signal: AbortSignal) => this.refreshForProvider(signal)
    });
  }

  async start(options: { readonly backgroundRefresh?: boolean } = {}): Promise<HueRuntimeSnapshot> {
    this.assertUsable();
    if (this.started) return this.snapshot();
    this.started = true;
    const generation = this.generation;
    const [credentials, cached] = await Promise.all([
      this.options.credentialStore.read(),
      this.options.cacheStore.read()
    ]);
    if (!this.isCurrent(generation)) return this.snapshot();

    this.credentials = credentials;
    const restoredCache = credentials !== null && cached !== null && cacheBelongsToBridge(cached, credentials.bridgeId);
    if (restoredCache) this.restoreCached(cached);
    if (!credentials) {
      this.confirmedHome = emptySmartHome();
      this.recentCommands = [];
      return this.publish({
        connection: connection("unconfigured", this.now(), null, [], null, null),
        smartHome: emptySmartHome()
      });
    }

    this.client = this.options.clientFactory.forCredentials(credentials);
    this.publishCurrent(connection("offline", this.now(), bridgeFromCredentials(credentials), [], null,
      restoredCache ? "Showing cached Hue data while reconnecting." : "Connecting to Hue bridge."));
    if (options.backgroundRefresh) {
      // Network failures publish offline state; shutdown cancellation must not escape the background task.
      void this.refreshInternal().catch(() => undefined);
      return this.snapshot();
    }
    return this.refreshInternal();
  }

  snapshot(): HueRuntimeSnapshot {
    return immutableRuntime(this.state);
  }

  subscribe(listener: (snapshot: HueRuntimeSnapshot) => void): () => void {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async getHueConnection(): Promise<HueRuntimeSnapshot> {
    this.assertUsable();
    return this.snapshot();
  }

  async discoverHueBridges(request: HueDiscoverRequest = {}): Promise<HueRuntimeSnapshot> {
    this.assertStarted();
    const operation = this.beginOperation();
    const generation = this.generation;
    this.publishCurrent(connection(
      "discovering",
      this.now(),
      this.state.connection.bridge,
      this.state.connection.candidates,
      null,
      "Searching for Hue bridges."
    ));
    try {
      let candidates: readonly HueBridgeCandidate[];
      if (request.manualAddress !== undefined) {
        const validated = await this.options.discovery.validateManualAddress(request.manualAddress, operation.controller.signal);
        candidates = [validated.candidate];
        this.rememberManualPeer(validated);
      } else {
        candidates = await this.options.discovery.discover(operation.controller.signal);
      }
      if (!this.isCurrent(generation)) return this.snapshot();
      return this.publishCurrent(connection("unconfigured", this.now(), null, candidates, null, null));
    } catch (error) {
      if (isAbort(error) || !this.isCurrent(generation)) throw error;
      this.publishCurrent(connection("error", this.now(), null, [], null, boundedError(error, "Hue discovery failed.")));
      throw error;
    } finally {
      operation.dispose();
    }
  }

  async pairHueBridge(request: HuePairRequest): Promise<HueRuntimeSnapshot> {
    this.assertStarted();
    const selected = this.state.connection.candidates.find((bridge) => bridge.id === request.bridgeId)
      ?? (this.state.connection.bridge?.id === request.bridgeId ? this.state.connection.bridge : null);
    if (!selected) throw new Error("Select a discovered Hue bridge before pairing.");
    const operation = this.beginOperation();
    const generation = this.generation;
    this.publishCurrent(connection("pairing", this.now(), selected, this.state.connection.candidates, null, "Pairing with Hue Bridge."));
    const session = this.options.clientFactory.forPairing(selected, this.manualPeers.get(selected.id) ?? null);
    try {
      const result = await session.client.pair(operation.controller.signal);
      if (!this.isCurrent(generation)) return this.snapshot();
      if (result.status === "link-button-required") {
        return this.publishCurrent(connection(
          "link-button-required",
          this.now(),
          selected,
          this.state.connection.candidates,
          new Date(this.now().getTime() + this.linkButtonWindowMs).toISOString(),
          "Press the Hue Bridge button, then pair again."
        ));
      }

      const peer = session.trustedPeer();
      if (
        !peer?.certificateFingerprint256
        || peer.bridgeId !== selected.id
        || peer.address !== selected.address
        || peer.port !== selected.port
      ) {
        throw new Error("Hue bridge trust could not be pinned after pairing.");
      }
      const credentials: HueCredentials = {
        bridgeId: selected.id,
        bridgeName: selected.name,
        address: selected.address,
        port: selected.port,
        applicationKey: result.applicationKey,
        ...(result.clientKey === undefined ? {} : { clientKey: result.clientKey }),
        certificateFingerprint256: peer.certificateFingerprint256
      };
      await this.options.credentialStore.write(credentials);
      if (!this.isCurrent(generation)) return this.snapshot();
      this.credentials = credentials;
      this.client = this.options.clientFactory.forCredentials(credentials);
      this.manualPeers.clear();
      return this.refreshInternal(operation.controller.signal);
    } catch (error) {
      if (isAbort(error) || !this.isCurrent(generation)) throw error;
      this.publishCurrent(connection("error", this.now(), selected, this.state.connection.candidates, null, boundedError(error, "Hue pairing failed.")));
      throw error;
    } finally {
      operation.dispose();
    }
  }

  async disconnectHue(): Promise<HueRuntimeSnapshot> {
    this.assertStarted();
    this.cancelLiveWork();
    await Promise.all([this.options.credentialStore.remove(), this.options.cacheStore.remove()]);
    this.credentials = null;
    this.client = null;
    this.confirmedHome = emptySmartHome();
    this.recentCommands = [];
    this.pendingCommands.clear();
    this.manualPeers.clear();
    return this.publish({
      connection: connection("unconfigured", this.now(), null, [], null, null),
      smartHome: emptySmartHome()
    });
  }

  async refreshHue(): Promise<HueRuntimeSnapshot> {
    this.assertStarted();
    return this.refreshInternal();
  }

  async sendHueCommand(rawCommand: HueCommand): Promise<HueRuntimeSnapshot> {
    this.assertStarted();
    const client = this.client;
    if (!client || !this.credentials || this.suspended) throw new Error("Hue bridge is not connected.");
    const command = hueCommandSchema.parse(rawCommand);
    const prepared = client.prepareCommand(command);
    const id = this.createCommandId();
    const issuedAt = this.now().toISOString();
    const generation = this.generation;
    const order = ++this.authoritySequence;
    const recentCommand: RecentCommand = {
      id,
      summary: commandSummary(command, this.confirmedHome),
      status: "pending",
      issuedAt
    };
    this.recentCommands = [...this.recentCommands, recentCommand].slice(-20);
    this.pendingCommands.set(id, { command, order });
    this.publishCurrent(this.state.connection);

    try {
      const queue = this.ensureCommandQueue(client);
      await Promise.all(prepared.map((item) => queue.enqueue(item)));
      if (!this.isCurrent(generation)) throw abortError();
      this.applyConfirmedCommand(command, order);
      this.pendingCommands.delete(id);
      this.updateRecentStatus(id, "succeeded");
      this.publishCurrent(connection(
        "connected",
        this.now(),
        bridgeFromCredentials(this.credentials),
        [],
        null,
        null
      ));
      await this.writeCache();
      return this.snapshot();
    } catch (error) {
      this.pendingCommands.delete(id);
      if (this.isCurrent(generation)) {
        this.updateRecentStatus(id, "failed");
        this.publishCurrent(this.state.connection);
      }
      throw error;
    }
  }

  suspend(): void {
    if (this.disposed || !this.started || this.suspended) return;
    this.suspended = true;
    this.abortOperations();
    this.stopSubscription();
    this.stopCommandQueue();
    this.pendingCommands.clear();
    this.failPendingRecentCommands();
    if (this.credentials) {
      this.publishCurrent(connection("offline", this.now(), bridgeFromCredentials(this.credentials), [], null, "Hue refresh is paused."));
    } else if (this.state.connection.state === "discovering" || this.state.connection.state === "pairing") {
      this.publishCurrent(connection(
        "error", this.now(), this.state.connection.bridge, this.state.connection.candidates, null,
        "Hue setup was interrupted when this PC went to sleep. Retry the last step."
      ));
    }
  }

  async resume(): Promise<HueRuntimeSnapshot> {
    this.assertUsable();
    if (!this.started) return this.start();
    this.suspended = false;
    return this.refreshInternal();
  }

  dispose(): void {
    if (this.disposed) return;
    this.cancelLiveWork();
    this.disposed = true;
    this.listeners.clear();
  }

  private async refreshForProvider(signal: AbortSignal): Promise<ProviderRefreshResult> {
    this.assertStarted();
    const snapshot = await this.refreshInternal(signal);
    switch (snapshot.connection.state) {
      case "connected":
        return { state: "live", updatedAt: snapshot.connection.updatedAt };
      case "offline":
        return { state: "offline", updatedAt: snapshot.connection.updatedAt, ...(snapshot.connection.message ? { message: snapshot.connection.message } : {}) };
      case "error":
        throw new Error(snapshot.connection.message ?? "Hue refresh failed.");
      default:
        return { state: "needs-action", updatedAt: snapshot.connection.updatedAt, ...(snapshot.connection.message ? { message: snapshot.connection.message } : {}) };
    }
  }

  private async refreshInternal(parentSignal?: AbortSignal): Promise<HueRuntimeSnapshot> {
    if (!this.credentials || !this.client) {
      // Refresh/resume must not erase an in-progress setup or its recovery prompt.
      return this.snapshot();
    }
    if (this.suspended) return this.snapshot();
    const operation = this.beginOperation(parentSignal);
    const generation = this.generation;
    const credentials = this.credentials;
    const client = this.client;
    const authorityWatermark = this.authoritySequence;
    const protectedProperties = this.pendingPropertyKeys();
    try {
      const projection = await client.readSnapshot(operation.controller.signal);
      if (!this.isCurrent(generation)) return this.snapshot();
      this.acceptFullProjection(projection, authorityWatermark, protectedProperties);
      this.publishCurrent(connection("connected", this.now(), bridgeFromCredentials(credentials), [], null, null));
      await this.writeCache();
      if (this.isCurrent(generation)) this.startSubscription(client, credentials, generation);
      return this.snapshot();
    } catch (error) {
      if (isAbort(error) || !this.isCurrent(generation)) throw error;
      return this.publishCurrent(connection("offline", this.now(), bridgeFromCredentials(credentials), [], null, OFFLINE_MESSAGE));
    } finally {
      operation.dispose();
    }
  }

  private startSubscription(client: HueServiceClient, credentials: HueCredentials, generation: number): void {
    this.stopSubscription();
    const controller = new AbortController();
    this.subscriptionController = controller;
    void client.subscribe({
      signal: controller.signal,
      onSnapshot: (projection, changes) => {
        if (controller.signal.aborted || !this.isCurrent(generation) || this.suspended) return;
        if (changes === undefined) {
          this.acceptFullProjection(projection, this.authoritySequence, this.pendingPropertyKeys());
        } else {
          this.acceptEventProjection(projection, changes);
        }
        this.publishCurrent(connection("connected", this.now(), bridgeFromCredentials(credentials), [], null, null));
        void this.writeCache();
      }
    }).then(
      () => {
        if (!controller.signal.aborted && this.isCurrent(generation) && !this.suspended) {
          this.publishCurrent(connection("offline", this.now(), bridgeFromCredentials(credentials), [], null, OFFLINE_MESSAGE));
        }
      },
      () => {
        if (!controller.signal.aborted && this.isCurrent(generation) && !this.suspended) {
          this.publishCurrent(connection("offline", this.now(), bridgeFromCredentials(credentials), [], null, OFFLINE_MESSAGE));
        }
      }
    );
  }

  private ensureCommandQueue(client: HueServiceClient): HueCommandQueue {
    if (this.commandQueue) return this.commandQueue;
    this.commandQueue = new HueCommandQueue({
      send: (command, signal) => client.sendCommand(command, signal),
      now: () => this.now().getTime(),
      ...(this.options.wait === undefined ? {} : { wait: this.options.wait })
    });
    return this.commandQueue;
  }

  private acceptFullProjection(
    projection: SmartHomeSnapshot,
    authorityWatermark: number,
    protectedProperties: ReadonlySet<string>
  ): void {
    const parsed = smartHomeSnapshotSchema.parse(projection);
    if (this.recentCommands.length === 0 && parsed.recentCommands.length > 0) {
      this.recentCommands = parsed.recentCommands.slice(-20);
    }
    const incoming = smartHomeSnapshotSchema.parse({ ...parsed, recentCommands: [] });
    const preservedValues = new Map(
      [...commandPropertyValues(this.confirmedHome)]
        .filter(([key]) => {
          const currentOrder = this.confirmedPropertyOrders.get(key) ?? 0;
          return protectedProperties.has(key) || currentOrder > authorityWatermark;
        })
    );
    this.confirmedHome = applyPropertyValues(incoming, preservedValues);
    const nextOrders = new Map(
      [...commandPropertyValues(this.confirmedHome).keys()]
        .map((key) => {
          const currentOrder = this.confirmedPropertyOrders.get(key) ?? 0;
          return [key, protectedProperties.has(key) ? currentOrder : Math.max(authorityWatermark, currentOrder)] as const;
        })
    );
    this.confirmedPropertyOrders.clear();
    for (const [key, order] of nextOrders) this.confirmedPropertyOrders.set(key, order);
  }

  private acceptEventProjection(projection: SmartHomeSnapshot, changes: readonly HueEventChange[]): void {
    const parsed = smartHomeSnapshotSchema.parse(projection);
    if (this.recentCommands.length === 0 && parsed.recentCommands.length > 0) {
      this.recentCommands = parsed.recentCommands.slice(-20);
    }
    const incoming = smartHomeSnapshotSchema.parse({ ...parsed, recentCommands: [] });
    const touchedProperties = new Set(changes.flatMap((change) => (
      change.properties.map((property) => propertyKey(change.targetKind, change.targetId, property))
    )));
    const preservedValues = new Map(
      [...commandPropertyValues(this.confirmedHome)].filter(([key]) => !touchedProperties.has(key))
    );
    const confirmed = applyPropertyValues(incoming, preservedValues);
    const eventAuthority = ++this.authoritySequence;
    this.confirmedHome = confirmed;
    const representedProperties = new Set(commandPropertyValues(confirmed).keys());
    for (const key of this.confirmedPropertyOrders.keys()) {
      if (!representedProperties.has(key)) this.confirmedPropertyOrders.delete(key);
    }
    for (const key of touchedProperties) {
      if (representedProperties.has(key)) this.confirmedPropertyOrders.set(key, eventAuthority);
    }
  }

  private pendingPropertyKeys(): ReadonlySet<string> {
    const keys = new Set<string>();
    for (const pending of this.pendingCommands.values()) {
      for (const key of commandPropertyKeys(pending.command, this.confirmedHome)) {
        keys.add(key);
      }
    }
    return keys;
  }

  private applyConfirmedCommand(command: HueCommand, order: number): void {
    const accepted = new Set<string>();
    for (const key of commandPropertyKeys(command, this.confirmedHome)) {
      const confirmedOrder = this.confirmedPropertyOrders.get(key) ?? 0;
      if (order <= confirmedOrder) continue;
      this.confirmedPropertyOrders.set(key, order);
      accepted.add(key);
    }
    this.confirmedHome = applyCommand(this.confirmedHome, command, (key) => accepted.has(key));
  }

  private async writeCache(): Promise<void> {
    const confirmed = smartHomeSnapshotSchema.parse({
      ...this.confirmedHome,
      recentCommands: this.recentCommands.filter((command) => command.status !== "pending")
    });
    await this.options.cacheStore.write(confirmed).catch(() => undefined);
  }

  private restoreCached(cached: SmartHomeSnapshot): void {
    const parsed = smartHomeSnapshotSchema.parse(cached);
    this.recentCommands = parsed.recentCommands.slice(-20);
    this.confirmedHome = smartHomeSnapshotSchema.parse({ ...parsed, recentCommands: [] });
  }

  private publishCurrent(connectionSnapshot: HueRuntimeSnapshot["connection"]): HueRuntimeSnapshot {
    let projection = this.confirmedHome;
    for (const pending of this.pendingCommands.values()) projection = applyCommand(projection, pending.command);
    return this.publish({
      connection: connectionSnapshot,
      smartHome: smartHomeSnapshotSchema.parse({ ...projection, recentCommands: this.recentCommands })
    });
  }

  private publish(candidate: HueRuntimeSnapshot): HueRuntimeSnapshot {
    if (this.disposed) return this.snapshot();
    this.state = immutableRuntime(hueRuntimeSnapshotSchema.parse(candidate));
    const published = this.snapshot();
    for (const listener of [...this.listeners]) {
      try {
        listener(published);
      } catch {
        // Observer failures cannot alter validated Hue state or block other observers.
      }
    }
    return this.snapshot();
  }

  private updateRecentStatus(id: string, status: RecentCommand["status"]): void {
    this.recentCommands = this.recentCommands.map((command) => command.id === id ? { ...command, status } : command);
  }

  private failPendingRecentCommands(): void {
    this.recentCommands = this.recentCommands.map((command) => command.status === "pending" ? { ...command, status: "failed" } : command);
  }

  private rememberManualPeer(validation: HueManualAddressValidation): void {
    this.manualPeers.set(validation.candidate.id, validation.peer);
  }

  private beginOperation(parentSignal?: AbortSignal): ActiveOperation {
    const controller = new AbortController();
    const onAbort = (): void => controller.abort(parentSignal?.reason ?? abortError());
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

  private cancelLiveWork(): void {
    this.generation += 1;
    this.abortOperations();
    this.stopSubscription();
    this.stopCommandQueue();
  }

  private abortOperations(): void {
    this.generation += 1;
    for (const controller of this.operations) controller.abort(abortError());
    this.operations.clear();
  }

  private stopSubscription(): void {
    this.subscriptionController?.abort(abortError());
    this.subscriptionController = null;
  }

  private stopCommandQueue(): void {
    this.commandQueue?.dispose();
    this.commandQueue = null;
  }

  private isCurrent(generation: number): boolean {
    return !this.disposed && generation === this.generation;
  }

  private assertStarted(): void {
    this.assertUsable();
    if (!this.started) throw new Error("Hue service has not started");
  }

  private assertUsable(): void {
    if (this.disposed) throw new Error("Hue service is disposed");
  }
}

function connection(
  state: HueRuntimeSnapshot["connection"]["state"],
  updatedAt: Date,
  bridge: HueBridgeCandidate | null,
  candidates: readonly HueBridgeCandidate[],
  linkButtonDeadline: string | null,
  message: string | null
): HueRuntimeSnapshot["connection"] {
  return { state, bridge, candidates: [...candidates], linkButtonDeadline, message, updatedAt: updatedAt.toISOString() };
}

function bridgeFromCredentials(credentials: HueCredentials): HueBridgeCandidate {
  return {
    id: credentials.bridgeId,
    name: credentials.bridgeName,
    address: credentials.address,
    port: credentials.port
  };
}

function cacheBelongsToBridge(snapshot: SmartHomeSnapshot, bridgeId: string): boolean {
  return snapshot.bridges.some((bridge) => bridge.id === bridgeId);
}

function applyCommand(
  snapshot: SmartHomeSnapshot,
  command: HueCommand,
  shouldApply: (key: string) => boolean = () => true
): SmartHomeSnapshot {
  if (command.kind === "set-light") {
    return smartHomeSnapshotSchema.parse({
      ...snapshot,
      lights: snapshot.lights.map((light) => light.id === command.lightId ? {
        ...light,
        ...(command.on === undefined || !shouldApply(propertyKey("light", light.id, "on")) ? {} : { on: command.on }),
        ...(command.brightnessPercent === undefined || !shouldApply(propertyKey("light", light.id, "brightnessPercent"))
          ? {}
          : { brightnessPercent: command.brightnessPercent }),
        ...(command.colorTemperatureMirek === undefined || !shouldApply(propertyKey("light", light.id, "colorTemperatureMirek"))
          ? {}
          : { colorTemperatureMirek: command.colorTemperatureMirek }),
        ...(command.color === undefined || !shouldApply(propertyKey("light", light.id, "color")) ? {} : { color: command.color })
      } : light)
    });
  }
  if (command.kind === "set-group") {
    const update = <T extends SmartHomeSnapshot["rooms"][number]>(group: T): T => group.id === command.groupId ? {
      ...group,
      ...(command.on === undefined || !shouldApply(propertyKey("group", group.id, "on")) ? {} : { on: command.on }),
      ...(command.brightnessPercent === undefined || !shouldApply(propertyKey("group", group.id, "brightnessPercent"))
        ? {}
        : { brightnessPercent: command.brightnessPercent })
    } : group;
    return smartHomeSnapshotSchema.parse({
      ...snapshot,
      rooms: snapshot.rooms.map(update),
      zones: snapshot.zones.map(update)
    });
  }
  if (command.kind === "all-off") {
    return smartHomeSnapshotSchema.parse({
      ...snapshot,
      rooms: snapshot.rooms.map((room) => shouldApply(propertyKey("group", room.id, "on")) ? { ...room, on: false } : room),
      zones: snapshot.zones.map((zone) => shouldApply(propertyKey("group", zone.id, "on")) ? { ...zone, on: false } : zone),
      lights: snapshot.lights.map((light) => shouldApply(propertyKey("light", light.id, "on")) ? { ...light, on: false } : light)
    });
  }
  return smartHomeSnapshotSchema.parse(snapshot);
}

function commandPropertyKeys(command: HueCommand, snapshot: SmartHomeSnapshot): string[] {
  if (command.kind === "set-light") {
    return [
      ...(command.on === undefined ? [] : [propertyKey("light", command.lightId, "on")]),
      ...(command.brightnessPercent === undefined ? [] : [propertyKey("light", command.lightId, "brightnessPercent")]),
      ...(command.colorTemperatureMirek === undefined ? [] : [propertyKey("light", command.lightId, "colorTemperatureMirek")]),
      ...(command.color === undefined ? [] : [propertyKey("light", command.lightId, "color")])
    ];
  }
  if (command.kind === "set-group") {
    return [
      ...(command.on === undefined ? [] : [propertyKey("group", command.groupId, "on")]),
      ...(command.brightnessPercent === undefined ? [] : [propertyKey("group", command.groupId, "brightnessPercent")])
    ];
  }
  if (command.kind === "all-off") {
    return [
      ...snapshot.rooms.map((room) => propertyKey("group", room.id, "on")),
      ...snapshot.zones.map((zone) => propertyKey("group", zone.id, "on")),
      ...snapshot.lights.map((light) => propertyKey("light", light.id, "on"))
    ];
  }
  return [];
}

function commandPropertyValues(snapshot: SmartHomeSnapshot): Map<string, unknown> {
  const values = new Map<string, unknown>();
  for (const group of [...snapshot.rooms, ...snapshot.zones]) {
    values.set(propertyKey("group", group.id, "on"), group.on);
    values.set(propertyKey("group", group.id, "brightnessPercent"), group.brightnessPercent);
  }
  for (const light of snapshot.lights) {
    values.set(propertyKey("light", light.id, "on"), light.on);
    values.set(propertyKey("light", light.id, "brightnessPercent"), light.brightnessPercent);
    values.set(propertyKey("light", light.id, "colorTemperatureMirek"), light.colorTemperatureMirek);
    values.set(propertyKey("light", light.id, "color"), light.color);
  }
  return values;
}

function applyPropertyValues(snapshot: SmartHomeSnapshot, values: ReadonlyMap<string, unknown>): SmartHomeSnapshot {
  const applyGroup = <T extends SmartHomeSnapshot["rooms"][number]>(group: T): T => {
    const next = { ...group };
    const onKey = propertyKey("group", group.id, "on");
    const brightnessKey = propertyKey("group", group.id, "brightnessPercent");
    if (values.has(onKey)) setOptional(next, "on", values.get(onKey) as boolean | undefined);
    if (values.has(brightnessKey)) setOptional(next, "brightnessPercent", values.get(brightnessKey) as number | undefined);
    return next;
  };
  return smartHomeSnapshotSchema.parse({
    ...snapshot,
    rooms: snapshot.rooms.map(applyGroup),
    zones: snapshot.zones.map(applyGroup),
    lights: snapshot.lights.map((light) => {
      const next = { ...light };
      const onKey = propertyKey("light", light.id, "on");
      const brightnessKey = propertyKey("light", light.id, "brightnessPercent");
      const temperatureKey = propertyKey("light", light.id, "colorTemperatureMirek");
      const colorKey = propertyKey("light", light.id, "color");
      if (values.has(onKey)) next.on = values.get(onKey) as boolean;
      if (values.has(brightnessKey)) next.brightnessPercent = values.get(brightnessKey) as number;
      if (values.has(temperatureKey)) setOptional(next, "colorTemperatureMirek", values.get(temperatureKey) as number | undefined);
      if (values.has(colorKey)) setOptional(next, "color", values.get(colorKey) as SmartHomeSnapshot["lights"][number]["color"]);
      return next;
    })
  });
}

function setOptional<T extends object, K extends keyof T>(target: T, key: K, value: T[K] | undefined): void {
  if (value === undefined) delete target[key];
  else target[key] = value;
}

function propertyKey(kind: "light" | "group", id: string, property: string): string {
  return `${kind}:${id}:${property}`;
}

function commandSummary(command: HueCommand, snapshot: SmartHomeSnapshot): string {
  if (command.kind === "apply-mood") {
    const name = [...snapshot.rooms, ...snapshot.zones].find(group => group.id === command.groupId)?.name ?? command.groupId;
    return `Apply mood to ${name}`;
  }
  if (command.kind === "set-light") {
    const name = snapshot.lights.find((light) => light.id === command.lightId)?.name ?? command.lightId;
    return `Set ${name}`;
  }
  if (command.kind === "set-group") {
    const name = [...snapshot.rooms, ...snapshot.zones].find((group) => group.id === command.groupId)?.name ?? command.groupId;
    return `Set ${name}`;
  }
  if (command.kind === "activate-scene") {
    const name = snapshot.scenes.find((scene) => scene.id === command.sceneId)?.name ?? command.sceneId;
    return `Activate ${name}`;
  }
  return "Turn all lights off";
}

function emptySmartHome(): SmartHomeSnapshot {
  return smartHomeSnapshotSchema.parse({ bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] });
}

function boundedError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  return message.trim().slice(0, 160).trim() || fallback;
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function abortError(): DOMException {
  return new DOMException("The Hue operation was cancelled.", "AbortError");
}

function immutableRuntime(value: HueRuntimeSnapshot): HueRuntimeSnapshot {
  return deepFreeze(structuredClone(value));
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
