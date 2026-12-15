import type { ProviderCoordinatorRefreshApi, ProviderRefreshOutcome } from "./providerCoordinator";

type InformationProviderId = "calendar" | "tasks";

export interface InformationRefreshSchedulerTimers {
  setInterval(handler: () => void, delayMs: number): unknown;
  clearInterval(handle: unknown): void;
  setTimeout(handler: () => void, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface InformationRefreshSchedulerOptions {
  readonly coordinator: Pick<ProviderCoordinatorRefreshApi, "refreshWithOutcome">;
  readonly now?: () => Date;
  readonly timers?: InformationRefreshSchedulerTimers;
  readonly random?: () => number;
  readonly initialForeground?: boolean;
}

export interface InformationRefreshSchedulerPort {
  start(): void;
  setForeground(active: boolean): void;
  notifyResume(): void;
  refreshNow(): Promise<void>;
  stop(): void;
}

const FOREGROUND_REFRESH_MS = 10 * 60 * 1_000;
const RESUME_REFRESH_AGE_MS = 2 * 60 * 1_000;
const MIN_RETRY_MS = 5 * 1_000;
const MAX_RETRY_MS = 5 * 60 * 1_000;
const MAX_RETRY_AFTER_MS = 15 * 60 * 1_000;
const providers: readonly InformationProviderId[] = ["calendar", "tasks"];

/** Coordinates lifecycle-triggered Calendar and Tasks refreshes without initiating authorization. */
export class InformationRefreshScheduler implements InformationRefreshSchedulerPort {
  private readonly now: () => Date;
  private readonly timers: InformationRefreshSchedulerTimers;
  private readonly random: () => number;
  private readonly retryTimers = new Map<InformationProviderId, unknown>();
  private readonly retryFailures = new Map<InformationProviderId, number>();
  private foreground: boolean;
  private started = false;
  private stopped = false;
  private foregroundTimer: unknown = null;
  private inFlight: Promise<void> | null = null;
  private lastRefreshAt: number | null = null;

  constructor(private readonly options: InformationRefreshSchedulerOptions) {
    this.now = options.now ?? (() => new Date());
    this.timers = options.timers ?? globalTimers;
    this.random = options.random ?? Math.random;
    this.foreground = options.initialForeground ?? true;
  }

  start(): void {
    if (this.started || this.stopped) return;
    this.started = true;
    if (this.foreground) {
      this.startForegroundTimer();
      this.refreshIfOverdue();
    }
  }

  setForeground(active: boolean): void {
    if (this.stopped || this.foreground === active) return;
    this.foreground = active;
    if (!active) {
      this.stopForegroundTimer();
      return;
    }
    if (!this.started) return;
    this.startForegroundTimer();
    this.refreshIfOverdue();
  }

  notifyResume(): void {
    if (!this.started || this.stopped || !this.foreground) return;
    this.refreshIfOverdue();
  }

  refreshNow(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    return this.refreshProviders(providers);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.stopForegroundTimer();
    for (const timer of this.retryTimers.values()) this.timers.clearTimeout(timer);
    this.retryTimers.clear();
  }

  dispose(): void {
    this.stop();
  }

  private startForegroundTimer(): void {
    if (this.foregroundTimer !== null) return;
    this.foregroundTimer = this.timers.setInterval(() => {
      if (this.foreground && !this.stopped) void this.refreshProviders(providers);
    }, FOREGROUND_REFRESH_MS);
  }

  private stopForegroundTimer(): void {
    if (this.foregroundTimer === null) return;
    this.timers.clearInterval(this.foregroundTimer);
    this.foregroundTimer = null;
  }

  private refreshIfOverdue(): void {
    const lastRefreshAt = this.lastRefreshAt;
    if (lastRefreshAt === null || this.now().getTime() - lastRefreshAt > RESUME_REFRESH_AGE_MS) {
      void this.refreshProviders(providers);
    }
  }

  private refreshProviders(requested: readonly InformationProviderId[]): Promise<void> {
    if (this.inFlight) return this.inFlight;
    if (this.stopped) return Promise.resolve();
    this.lastRefreshAt = this.now().getTime();
    const operation = Promise.all(requested.map(async (provider) => ({
      provider,
      outcome: await this.refreshProvider(provider)
    }))).then((outcomes) => {
      for (const { provider, outcome } of outcomes) this.scheduleNext(provider, outcome);
    });
    this.inFlight = operation;
    void operation.finally(() => {
      if (this.inFlight === operation) this.inFlight = null;
    });
    return operation;
  }

  private async refreshProvider(provider: InformationProviderId): Promise<ProviderRefreshOutcome | null> {
    try {
      return await this.options.coordinator.refreshWithOutcome(provider);
    } catch {
      return null;
    }
  }

  private scheduleNext(provider: InformationProviderId, outcome: ProviderRefreshOutcome | null): void {
    if (this.stopped) return;
    if (outcome?.status.state === "live" && outcome.retryAfterMs === null) {
      this.retryFailures.delete(provider);
      this.clearRetry(provider);
      return;
    }
    const retryAfterMs = outcome?.retryAfterMs;
    const delayMs = retryAfterMs === null || retryAfterMs === undefined
      ? this.nextBackoff(provider)
      : Math.min(Math.max(0, retryAfterMs), MAX_RETRY_AFTER_MS);
    this.clearRetry(provider);
    const timer = this.timers.setTimeout(() => {
      this.retryTimers.delete(provider);
      if (this.foreground && !this.stopped) void this.refreshProviders([provider]);
    }, delayMs);
    this.retryTimers.set(provider, timer);
  }

  private nextBackoff(provider: InformationProviderId): number {
    const failures = (this.retryFailures.get(provider) ?? 0) + 1;
    this.retryFailures.set(provider, failures);
    const base = Math.min(MIN_RETRY_MS * 2 ** (failures - 1), MAX_RETRY_MS);
    const boundedRandom = Math.min(1, Math.max(0, this.random()));
    return Math.round(base * (0.8 + boundedRandom * 0.4));
  }

  private clearRetry(provider: InformationProviderId): void {
    const timer = this.retryTimers.get(provider);
    if (timer !== undefined) this.timers.clearTimeout(timer);
    this.retryTimers.delete(provider);
  }
}

const globalTimers: InformationRefreshSchedulerTimers = {
  setInterval: (handler, delayMs) => globalThis.setInterval(handler, delayMs),
  clearInterval: (handle) => globalThis.clearInterval(handle as ReturnType<typeof setInterval>),
  setTimeout: (handler, delayMs) => globalThis.setTimeout(handler, delayMs),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>)
};
