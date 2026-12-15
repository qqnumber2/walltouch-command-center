import {
  robinhoodConnectionSnapshotSchema,
  type RobinhoodConnectionSnapshot,
  type RobinhoodPortfolioSummary
} from "../shared/robinhood";
import type { ProviderAdapter, ProviderRefreshResult } from "./providerCoordinator";
import type { RobinhoodTokenStorePort } from "./robinhoodTokenStore";
import { RobinhoodAuthorizationRequiredError } from "./robinhoodOAuthProvider";

const robinhoodAuthorizationTimeoutMs = 120_000;

export interface RobinhoodLoopbackSession {
  readonly redirectUri: string;
  readonly callback: Promise<URL>;
  close(): Promise<void>;
}

export interface RobinhoodLoopback {
  bind(): Promise<RobinhoodLoopbackSession>;
}

export interface RobinhoodSession {
  connect(signal: AbortSignal): Promise<void>;
  finishAuthorization(callback: URL, signal: AbortSignal): Promise<void>;
  loadPortfolio(signal: AbortSignal): Promise<{ readonly accountLabel: string | null; readonly portfolio: RobinhoodPortfolioSummary }>;
  close(): Promise<void>;
}

export interface RobinhoodSessionFactory {
  create(options: { readonly interactive: boolean; readonly redirectUri: string | null; readonly openExternal: (url: string) => Promise<void> }): RobinhoodSession;
}

export interface RobinhoodServiceOptions {
  readonly tokenStore: RobinhoodTokenStorePort;
  readonly sessions: RobinhoodSessionFactory;
  readonly loopback: RobinhoodLoopback;
  readonly openExternal: (url: string) => Promise<void>;
  readonly now?: () => Date;
}

export class RobinhoodServiceError extends Error {
  constructor(readonly reason: "authorization-required" | "authorization-expired" | "provider-unavailable") {
    super(reason);
    this.name = "RobinhoodServiceError";
  }
}

export class RobinhoodService {
  readonly providerAdapter: ProviderAdapter;
  private connection: RobinhoodConnectionSnapshot = Object.freeze({ state: "disconnected", accountLabel: null, updatedAt: null });
  private portfolio: RobinhoodPortfolioSummary | null = null;
  private pendingConnect: Promise<RobinhoodConnectionSnapshot> | null = null;
  private pendingRefresh: Promise<RobinhoodPortfolioSummary> | null = null;
  private readonly listeners = new Set<(snapshot: RobinhoodConnectionSnapshot) => void>();

  constructor(private readonly options: RobinhoodServiceOptions) {
    this.providerAdapter = Object.freeze({ id: "portfolio", refresh: (signal: AbortSignal) => this.refreshProvider(signal) });
  }

  async initialize(): Promise<RobinhoodConnectionSnapshot> {
    const stored = await this.options.tokenStore.initialize();
    const credentials = stored.state === "available" ? await this.options.tokenStore.read() : null;
    this.publish(credentials?.tokens
      ? { state: "stale", accountLabel: null, updatedAt: null }
      : { state: "needs-action", accountLabel: null, updatedAt: null, reason: stored.state === "corrupt" ? "authorization-expired" : "authorization-required" });
    return this.snapshot();
  }

  snapshot(): RobinhoodConnectionSnapshot {
    return Object.freeze(structuredClone(this.connection));
  }

  portfolioSnapshot(): RobinhoodPortfolioSummary | null {
    return this.portfolio ? Object.freeze(structuredClone(this.portfolio)) : null;
  }

  subscribe(listener: (snapshot: RobinhoodConnectionSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  refresh(signal: AbortSignal = new AbortController().signal): Promise<RobinhoodPortfolioSummary> {
    if (this.pendingConnect) {
      return waitForAuthorization(this.pendingConnect, signal).then(() => {
        if (!this.portfolio) throw new RobinhoodServiceError("provider-unavailable");
        return Object.freeze(structuredClone(this.portfolio));
      });
    }
    if (this.pendingRefresh) return waitForAuthorization(this.pendingRefresh, signal);
    const operation = this.refreshPortfolio(signal).finally(() => {
      if (this.pendingRefresh === operation) this.pendingRefresh = null;
    });
    this.pendingRefresh = operation;
    return operation;
  }

  private async refreshPortfolio(signal: AbortSignal): Promise<RobinhoodPortfolioSummary> {
    const credentials = await this.options.tokenStore.read();
    if (!credentials?.tokens) {
      this.publish({ state: "needs-action", accountLabel: this.connection.accountLabel, updatedAt: this.portfolio?.asOf ?? null, reason: "authorization-required" });
      throw new RobinhoodServiceError("authorization-required");
    }
    const session = this.options.sessions.create({ interactive: false, redirectUri: null, openExternal: rejectBackgroundAuthorization });
    try {
      await session.connect(signal);
      const result = await session.loadPortfolio(signal);
      this.portfolio = structuredClone(result.portfolio);
      this.publish({ state: "connected", accountLabel: result.accountLabel, updatedAt: result.portfolio.asOf });
      return Object.freeze(structuredClone(result.portfolio));
    } catch (error) {
      if (error instanceof RobinhoodServiceError) throw error;
      if (error instanceof RobinhoodAuthorizationRequiredError) {
        this.publish({
          state: "needs-action",
          accountLabel: this.connection.accountLabel,
          updatedAt: this.portfolio?.asOf ?? null,
          reason: "authorization-expired"
        });
        throw new RobinhoodServiceError("authorization-expired");
      }
      this.publish(this.portfolio
        ? { state: "stale", accountLabel: this.connection.accountLabel, updatedAt: this.portfolio.asOf, reason: "provider-unavailable" }
        : { state: "error", accountLabel: this.connection.accountLabel, updatedAt: null, reason: "provider-unavailable" });
      throw new RobinhoodServiceError("provider-unavailable");
    } finally {
      await session.close().catch(() => undefined);
    }
  }

  connect(signal: AbortSignal = new AbortController().signal): Promise<RobinhoodConnectionSnapshot> {
    if (this.pendingConnect) return this.pendingConnect;
    const earlierRefresh = this.pendingRefresh;
    const operation = (async () => {
      // Finish the earlier session (including token writes and cleanup) before
      // opening another one against the same account credential store.
      if (earlierRefresh) await earlierRefresh.catch(() => undefined);
      return this.authorize(signal);
    })().finally(() => {
      if (this.pendingConnect === operation) this.pendingConnect = null;
    });
    this.pendingConnect = operation;
    return operation;
  }

  private async authorize(signal: AbortSignal): Promise<RobinhoodConnectionSnapshot> {
    if (signal.aborted) throw new RobinhoodServiceError("provider-unavailable");
    const loopback = await this.options.loopback.bind();
    const session = this.options.sessions.create({
      interactive: true,
      redirectUri: loopback.redirectUri,
      openExternal: this.options.openExternal
    });
    this.publish({ state: "authorizing", accountLabel: this.connection.accountLabel, updatedAt: this.connection.updatedAt });
    try {
      try {
        await session.connect(signal);
      } catch (error) {
        if (!(error instanceof RobinhoodAuthorizationRequiredError)) throw error;
        const callback = await waitForCallback(loopback.callback, signal);
        await session.finishAuthorization(callback, signal);
        await session.connect(signal);
      }
      const result = await session.loadPortfolio(signal);
      this.portfolio = structuredClone(result.portfolio);
      this.publish({ state: "connected", accountLabel: result.accountLabel, updatedAt: result.portfolio.asOf });
      return this.snapshot();
    } catch (error) {
      const reason = authorizationReason(error);
      this.publish({ state: "needs-action", accountLabel: this.connection.accountLabel, updatedAt: this.connection.updatedAt, reason });
      throw new RobinhoodServiceError(reason === "provider-unavailable" ? "provider-unavailable" : "authorization-expired");
    } finally {
      await Promise.all([
        session.close().catch(() => undefined),
        loopback.close().catch(() => undefined)
      ]);
    }
  }

  async disconnect(): Promise<RobinhoodConnectionSnapshot> {
    await this.options.tokenStore.delete();
    this.portfolio = null;
    this.publish({ state: "needs-action", accountLabel: null, updatedAt: null, reason: "authorization-required" });
    return this.snapshot();
  }

  private async refreshProvider(signal: AbortSignal): Promise<ProviderRefreshResult> {
    try {
      const portfolio = await this.refresh(signal);
      return { state: "live", updatedAt: portfolio.asOf };
    } catch (error) {
      // Cancelling a scheduled refresh must not cancel or replace the user's
      // separate interactive authorization state.
      if (this.pendingConnect) {
        return { state: this.portfolio ? "stale" : "needs-action", updatedAt: this.portfolio?.asOf ?? null,
          message: "Finish connecting Robinhood in your browser" };
      }
      if (error instanceof RobinhoodServiceError && error.reason === "authorization-required") {
        this.publish({ state: "needs-action", accountLabel: null, updatedAt: null, reason: "authorization-required" });
        return { state: "needs-action", updatedAt: null, message: "Connect Robinhood in Settings" };
      }
      if (error instanceof RobinhoodServiceError && error.reason === "authorization-expired") {
        return {
          state: "needs-action",
          updatedAt: this.portfolio?.asOf ?? null,
          message: "Reconnect Robinhood in Settings"
        };
      }
      if (this.portfolio) {
        this.publish({ state: "stale", accountLabel: this.connection.accountLabel, updatedAt: this.portfolio.asOf, reason: "provider-unavailable" });
        return { state: "stale", updatedAt: this.portfolio.asOf, message: "Robinhood is temporarily unavailable" };
      }
      this.publish({ state: "error", accountLabel: this.connection.accountLabel, updatedAt: null, reason: "provider-unavailable" });
      return { state: "offline", updatedAt: null, message: "Robinhood is temporarily unavailable" };
    }
  }

  private publish(candidate: RobinhoodConnectionSnapshot): void {
    this.connection = robinhoodConnectionSnapshotSchema.parse(candidate);
    const snapshot = this.snapshot();
    for (const listener of [...this.listeners]) {
      try { listener(snapshot); } catch { /* Observer failures do not alter connection state. */ }
    }
  }
}

async function rejectBackgroundAuthorization(): Promise<void> {
  throw new RobinhoodServiceError("authorization-required");
}

function waitForAuthorization<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new RobinhoodServiceError("provider-unavailable"));
  return new Promise((resolve, reject) => {
    const onAbort = (): void => reject(new RobinhoodServiceError("provider-unavailable"));
    signal.addEventListener("abort", onAbort, { once: true });
    void operation.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

function waitForCallback(callback: Promise<URL>, signal: AbortSignal): Promise<URL> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (operation: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      operation();
    };
    const onAbort = (): void => finish(() => reject(new RobinhoodServiceError("provider-unavailable")));
    const timer = setTimeout(() => finish(() => reject(new RobinhoodServiceError("provider-unavailable"))), robinhoodAuthorizationTimeoutMs);
    signal.addEventListener("abort", onAbort, { once: true });
    void callback.then((url) => finish(() => resolve(url)), () => finish(() => reject(new RobinhoodServiceError("provider-unavailable"))));
  });
}

function authorizationReason(error: unknown): "authorization-expired" | "provider-unavailable" {
  return error instanceof RobinhoodAuthorizationRequiredError
    || (error instanceof RobinhoodServiceError && error.reason === "authorization-expired")
    ? "authorization-expired"
    : "provider-unavailable";
}
