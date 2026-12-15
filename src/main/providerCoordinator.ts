import {
  connectionSnapshotSchema,
  connectionStatusSchema,
  type ConnectionSnapshot
} from "../shared/contracts";

export type ConnectionId = keyof ConnectionSnapshot;
export type ConnectionStatus = ConnectionSnapshot[ConnectionId];

export interface ProviderRefreshResult {
  readonly state: "live" | "stale" | "offline" | "needs-action";
  readonly updatedAt: string | null;
  readonly message?: string;
  readonly reason?: ConnectionStatus["reason"];
  readonly retryAfterMs?: number | null;
}

export interface ProviderRefreshOutcome {
  readonly status: ConnectionStatus;
  readonly retryAfterMs: number | null;
}

export interface ProviderCoordinatorRefreshApi {
  refresh(id: ConnectionId): Promise<ConnectionStatus>;
  refreshWithOutcome(id: ConnectionId): Promise<ProviderRefreshOutcome>;
}

export interface ProviderAdapter {
  readonly id: ConnectionId;
  refresh(signal: AbortSignal): Promise<ProviderRefreshResult>;
}

const connectionIds = Object.freeze(Object.keys(connectionSnapshotSchema.shape) as ConnectionId[]);
const disconnectedStatus: ConnectionStatus = Object.freeze({ state: "disconnected", updatedAt: null });

export class ProviderCoordinator {
  private readonly adapters = new Map<ConnectionId, ProviderAdapter>();
  private readonly controllers = new Map<ConnectionId, AbortController>();
  private readonly inFlight = new Map<ConnectionId, {
    readonly status: Promise<ConnectionStatus>;
    readonly outcome: Promise<ProviderRefreshOutcome>;
  }>();
  private readonly listeners = new Set<(snapshot: ConnectionSnapshot) => void>();
  private state: ConnectionSnapshot = createDisconnectedSnapshot();
  private disposed = false;

  register(adapter: ProviderAdapter): void {
    if (this.disposed) throw new Error("Provider coordinator is disposed");
    if (this.adapters.has(adapter.id)) throw new Error(`Provider already registered: ${adapter.id}`);
    this.adapters.set(adapter.id, adapter);
  }

  refresh(id: ConnectionId): Promise<ConnectionStatus> {
    const active = this.inFlight.get(id);
    if (active) return active.status;

    return this.startRefresh(id).status;
  }

  refreshWithOutcome(id: ConnectionId): Promise<ProviderRefreshOutcome> {
    const active = this.inFlight.get(id);
    if (active) return active.outcome;

    return this.startRefresh(id).outcome;
  }

  setStatus(id: ConnectionId, status: ConnectionStatus): ConnectionStatus {
    if (this.disposed) throw new Error("Provider coordinator is disposed");
    return this.publishStatus(id, status);
  }

  private startRefresh(id: ConnectionId): {
    readonly status: Promise<ConnectionStatus>;
    readonly outcome: Promise<ProviderRefreshOutcome>;
  } {
    const active = this.inFlight.get(id);
    if (active) return active;

    const adapter = this.adapters.get(id);
    if (!adapter || this.disposed) {
      const outcome = Promise.resolve(immutableClone({ status: this.state[id], retryAfterMs: null }));
      return { outcome, status: outcome.then((result) => immutableClone(result.status)) };
    }

    const controller = new AbortController();
    let resolveOperation!: (outcome: ProviderRefreshOutcome) => void;
    const outcome = new Promise<ProviderRefreshOutcome>((resolve) => {
      resolveOperation = resolve;
    });
    const status = outcome.then((result) => immutableClone(result.status));
    const operation = { status, outcome };
    let settled = false;
    const finish = (nextStatus: ConnectionStatus, retryAfterMs: number | null = null): void => {
      if (settled) return;
      settled = true;
      this.controllers.delete(id);
      if (this.inFlight.get(id) === operation) this.inFlight.delete(id);
      resolveOperation(immutableClone({ status: nextStatus, retryAfterMs }));
    };
    const fail = (error: unknown): void => {
      if (this.disposed) {
        finish(this.state[id]);
        return;
      }
      const failedStatus = connectionStatusSchema.parse(isTypedInformationProvider(id)
        ? {
          state: "error",
          updatedAt: this.state[id].updatedAt,
          reason: "provider-unavailable"
        }
        : {
          state: "error",
          updatedAt: this.state[id].updatedAt,
          message: boundedMessage(error instanceof Error ? error.message : "Provider refresh failed")
        });
      this.publishStatus(id, failedStatus);
      finish(failedStatus);
    };

    this.controllers.set(id, controller);
    this.inFlight.set(id, operation);
    this.publishStatus(id, {
      state: "connecting",
      updatedAt: this.state[id].updatedAt
    });

    if (this.disposed || controller.signal.aborted) {
      finish(this.state[id]);
      return operation;
    }

    let adapterResult: Promise<ProviderRefreshResult>;
    try {
      adapterResult = adapter.refresh(controller.signal);
    } catch (error) {
      fail(error);
      return operation;
    }

    void Promise.resolve(adapterResult).then(
      (result) => {
        if (this.disposed) {
          finish(this.state[id]);
          return;
        }
        try {
          const nextStatus = validatedAdapterStatus(id, result);
          this.publishStatus(id, nextStatus);
          finish(nextStatus, validatedRetryAfterMs(result.retryAfterMs));
        } catch (error) {
          fail(error);
        }
      },
      (error) => fail(error)
    );

    return operation;
  }

  snapshot(): ConnectionSnapshot {
    return immutableClone(this.state);
  }

  subscribe(listener: (snapshot: ConnectionSnapshot) => void): () => void {
    if (this.disposed) return () => undefined;
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const controller of this.controllers.values()) controller.abort();
    this.controllers.clear();
    this.listeners.clear();
  }

  private publishStatus(id: ConnectionId, candidate: ConnectionStatus): ConnectionStatus {
    const status = connectionStatusSchema.parse(candidate);
    this.state = connectionSnapshotSchema.parse({ ...this.state, [id]: status });
    const snapshot = immutableClone(this.state);
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot);
      } catch {
        // Observer failures cannot alter validated provider state or block other observers.
      }
    }
    return immutableClone(status);
  }
}

function createDisconnectedSnapshot(): ConnectionSnapshot {
  return connectionSnapshotSchema.parse(Object.fromEntries(
    connectionIds.map((id) => [id, disconnectedStatus])
  ));
}

function validatedAdapterStatus(id: ConnectionId, result: ProviderRefreshResult): ConnectionStatus {
  const candidate = isTypedInformationProvider(id)
    ? {
      state: result.state,
      updatedAt: result.updatedAt,
      ...(result.reason !== undefined
        ? { reason: result.reason }
        : result.message !== undefined
          ? { reason: "provider-unavailable" as const }
          : {})
    }
    : {
      state: result.state,
      updatedAt: result.updatedAt,
      ...(result.message === undefined ? {} : { message: boundedMessage(result.message) })
    };
  const parsed = connectionStatusSchema.safeParse(candidate);
  if (!parsed.success) throw new Error("Provider returned an invalid status");
  return parsed.data;
}

function validatedRetryAfterMs(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null;
  return Math.min(value, 15 * 60 * 1_000);
}

function isTypedInformationProvider(id: ConnectionId): id is "calendar" | "tasks" {
  return id === "calendar" || id === "tasks";
}

function boundedMessage(value: string): string | undefined {
  const bounded = value.trim().slice(0, 160).trim();
  return bounded || undefined;
}

function immutableClone<T>(value: T): T {
  return deepFreeze(structuredClone(value));
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
