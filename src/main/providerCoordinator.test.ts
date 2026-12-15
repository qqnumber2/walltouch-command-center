import type { ConnectionSnapshot } from "../shared/contracts";
import {
  ProviderCoordinator,
  type ConnectionId,
  type ProviderAdapter,
  type ProviderRefreshResult
} from "./providerCoordinator";

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function adapter(
  id: ConnectionId,
  refresh: ProviderAdapter["refresh"]
): ProviderAdapter {
  return { id, refresh };
}

describe("ProviderCoordinator", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-01T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("publishes disconnected, connecting, and validated live transitions", async () => {
    const pending = deferred<ProviderRefreshResult>();
    const coordinator = new ProviderCoordinator();
    const published: ConnectionSnapshot[] = [];
    coordinator.register(adapter("weather", () => pending.promise));
    coordinator.subscribe((snapshot) => published.push(snapshot));

    expect(coordinator.snapshot().weather.state).toBe("disconnected");
    const refresh = coordinator.refresh("weather");
    expect(coordinator.snapshot().weather.state).toBe("connecting");
    pending.resolve({ state: "live", updatedAt: "2026-09-01T12:00:00.000Z" });

    await expect(refresh).resolves.toEqual({
      state: "live",
      updatedAt: "2026-09-01T12:00:00.000Z"
    });
    expect(coordinator.snapshot().weather).toEqual({
      state: "live",
      updatedAt: "2026-09-01T12:00:00.000Z"
    });
    expect(published.map((snapshot) => snapshot.weather.state)).toEqual(["connecting", "live"]);
  });

  it("turns throwing and explicitly offline adapters into bounded terminal states", async () => {
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("weather", async () => {
      throw new Error("weather failed");
    }));
    coordinator.register(adapter("news", async () => ({
      state: "offline",
      updatedAt: null,
      message: ` unavailable ${"x".repeat(300)} `
    })));

    await expect(coordinator.refresh("weather")).resolves.toEqual({
      state: "error",
      updatedAt: null,
      message: "weather failed"
    });
    const news = await coordinator.refresh("news");
    expect(news.state).toBe("offline");
    expect(news.message).toHaveLength(160);
  });

  it("shares one in-flight refresh per adapter", async () => {
    const pending = deferred<ProviderRefreshResult>();
    const refreshAdapter = vi.fn(() => pending.promise);
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("weather", refreshAdapter));

    const first = coordinator.refresh("weather");
    const second = coordinator.refresh("weather");

    expect(second).toBe(first);
    expect(refreshAdapter).toHaveBeenCalledTimes(1);
    pending.resolve({ state: "live", updatedAt: "2026-09-01T12:00:00.000Z" });
    await first;
  });

  it("shares the exact promise when connecting publication reenters the same provider", async () => {
    const pending = deferred<ProviderRefreshResult>();
    const refreshAdapter = vi.fn(() => pending.promise);
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("weather", refreshAdapter));
    let nested: Promise<ConnectionSnapshot["weather"]> | undefined;
    let reentered = false;
    coordinator.subscribe((snapshot) => {
      if (snapshot.weather.state === "connecting" && !reentered) {
        reentered = true;
        nested = coordinator.refresh("weather");
      }
    });

    const outer = coordinator.refresh("weather");

    expect(nested).toBe(outer);
    expect(refreshAdapter).toHaveBeenCalledTimes(1);
    pending.resolve({ state: "live", updatedAt: "2026-09-01T12:00:00.000Z" });
    await outer;
  });

  it("does not invoke an adapter after connecting publication disposes the coordinator", async () => {
    const refreshAdapter = vi.fn(async () => ({
      state: "live" as const,
      updatedAt: "2026-09-01T12:00:00.000Z"
    }));
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("weather", refreshAdapter));
    coordinator.subscribe((snapshot) => {
      if (snapshot.weather.state === "connecting") coordinator.dispose();
    });

    const refresh = coordinator.refresh("weather");

    await refresh;
    expect(refreshAdapter).not.toHaveBeenCalled();
  });

  it("contains a throwing listener and continues delivering to later listeners", async () => {
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("weather", async () => ({
      state: "live",
      updatedAt: "2026-09-01T12:00:00.000Z"
    })));
    const laterStates: string[] = [];
    coordinator.subscribe(() => {
      throw new Error("observer failed");
    });
    coordinator.subscribe((snapshot) => laterStates.push(snapshot.weather.state));

    let refresh: Promise<ConnectionSnapshot["weather"]> | undefined;
    expect(() => {
      refresh = coordinator.refresh("weather");
    }).not.toThrow();
    await expect(refresh).resolves.toEqual({
      state: "live",
      updatedAt: "2026-09-01T12:00:00.000Z"
    });
    expect(laterStates).toEqual(["connecting", "live"]);
  });

  it("publishes over a stable listener set when a listener unsubscribes and subscribes", async () => {
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("weather", async () => ({
      state: "live",
      updatedAt: "2026-09-01T12:00:00.000Z"
    })));
    const calls: string[] = [];
    let changed = false;
    let unsubscribeSecond: () => void = () => undefined;
    coordinator.subscribe((snapshot) => {
      calls.push(`first:${snapshot.weather.state}`);
      if (!changed) {
        changed = true;
        unsubscribeSecond();
        coordinator.subscribe((next) => calls.push(`added:${next.weather.state}`));
      }
    });
    unsubscribeSecond = coordinator.subscribe((snapshot) => calls.push(`second:${snapshot.weather.state}`));

    await coordinator.refresh("weather");

    expect(calls).toEqual([
      "first:connecting",
      "second:connecting",
      "first:live",
      "added:live"
    ]);
  });

  it("lets news complete while weather fails", async () => {
    const weather = deferred<ProviderRefreshResult>();
    const news = deferred<ProviderRefreshResult>();
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("weather", () => weather.promise));
    coordinator.register(adapter("news", () => news.promise));

    const weatherRefresh = coordinator.refresh("weather");
    const newsRefresh = coordinator.refresh("news");
    weather.reject(new Error("offline"));
    news.resolve({ state: "live", updatedAt: "2026-09-01T12:00:00.000Z" });

    await Promise.all([weatherRefresh, newsRefresh]);
    expect(coordinator.snapshot().weather.state).toBe("error");
    expect(coordinator.snapshot().news.state).toBe("live");
  });

  it("rejects duplicate registration and leaves unregistered providers disconnected", async () => {
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("weather", async () => ({ state: "live", updatedAt: null })));

    expect(() => coordinator.register(adapter("weather", async () => ({ state: "live", updatedAt: null })))).toThrow(
      "Provider already registered: weather"
    );
    await expect(coordinator.refresh("portfolio")).resolves.toEqual({ state: "disconnected", updatedAt: null });
  });

  it("rejects malformed adapter results without publishing them", async () => {
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("weather", async () => ({
      state: "live",
      updatedAt: "not-a-date"
    })));

    const result = await coordinator.refresh("weather");

    expect(result.state).toBe("error");
    expect(coordinator.snapshot().weather.state).toBe("error");
  });

  it("protects internal state from snapshot and subscriber mutation", async () => {
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("weather", async () => ({
      state: "live",
      updatedAt: "2026-09-01T12:00:00.000Z"
    })));
    coordinator.subscribe((snapshot) => {
      expect(() => {
        (snapshot.weather as { state: string }).state = "offline";
      }).toThrow();
    });

    await coordinator.refresh("weather");
    const snapshot = coordinator.snapshot();
    expect(() => {
      (snapshot.weather as { state: string }).state = "offline";
    }).toThrow();
    expect(coordinator.snapshot().weather.state).toBe("live");
  });

  it("aborts active adapters and suppresses late publications after disposal", async () => {
    const pending = deferred<ProviderRefreshResult>();
    let receivedSignal: AbortSignal | undefined;
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("weather", (signal) => {
      receivedSignal = signal;
      return pending.promise;
    }));
    const published: ConnectionSnapshot[] = [];
    coordinator.subscribe((snapshot) => published.push(snapshot));

    const refresh = coordinator.refresh("weather");
    coordinator.dispose();
    expect(receivedSignal?.aborted).toBe(true);
    pending.resolve({ state: "live", updatedAt: "2026-09-01T12:00:00.000Z" });

    await refresh;
    expect(published.map((snapshot) => snapshot.weather.state)).toEqual(["connecting"]);
    expect(coordinator.snapshot().weather.state).toBe("connecting");
  });

  it("publishes only validated statuses through the explicit internal lifecycle setter", () => {
    const coordinator = new ProviderCoordinator();

    expect(coordinator.setStatus("calendar", {
      state: "needs-action",
      updatedAt: "2026-09-01T12:00:00.000Z",
      reason: "scope-required"
    })).toEqual({
      state: "needs-action",
      updatedAt: "2026-09-01T12:00:00.000Z",
      reason: "scope-required"
    });
    expect(coordinator.snapshot().calendar).toEqual({
      state: "needs-action",
      updatedAt: "2026-09-01T12:00:00.000Z",
      reason: "scope-required"
    });
    expect(() => coordinator.setStatus("calendar", {
      state: "live",
      updatedAt: "not-a-timestamp"
    })).toThrow();
  });

  it("shares one adapter operation between refresh APIs and keeps Retry-After main-only and clamped", async () => {
    const pending = deferred<ProviderRefreshResult>();
    const refreshAdapter = vi.fn(() => pending.promise);
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("calendar", refreshAdapter));

    const status = coordinator.refresh("calendar");
    const outcome = coordinator.refreshWithOutcome("calendar");
    const repeatedStatus = coordinator.refresh("calendar");
    const repeatedOutcome = coordinator.refreshWithOutcome("calendar");
    pending.resolve({
      state: "offline",
      updatedAt: "2026-09-01T12:00:00.000Z",
      reason: "rate-limited",
      retryAfterMs: 2_000_000
    });

    expect(repeatedStatus).toBe(status);
    expect(repeatedOutcome).toBe(outcome);
    await expect(outcome).resolves.toEqual({
      status: {
        state: "offline",
        updatedAt: "2026-09-01T12:00:00.000Z",
        reason: "rate-limited"
      },
      retryAfterMs: 900_000
    });
    await expect(status).resolves.toEqual({
      state: "offline",
      updatedAt: "2026-09-01T12:00:00.000Z",
      reason: "rate-limited"
    });
    expect(refreshAdapter).toHaveBeenCalledTimes(1);
    expect(coordinator.snapshot().calendar).not.toHaveProperty("retryAfterMs");
  });

  it("drops invalid Retry-After values rather than exposing unsafe scheduler delays", async () => {
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("tasks", async () => ({
      state: "offline",
      updatedAt: null,
      reason: "rate-limited",
      retryAfterMs: -1
    })));

    await expect(coordinator.refreshWithOutcome("tasks")).resolves.toMatchObject({ retryAfterMs: null });
  });

  it("uses typed reasons for Calendar and Tasks failures while preserving bounded legacy messages", async () => {
    const coordinator = new ProviderCoordinator();
    coordinator.register(adapter("calendar", async () => {
      throw new Error("raw OAuth response with access_token=secret");
    }));
    coordinator.register(adapter("tasks", async () => ({
      state: "needs-action",
      updatedAt: null,
      message: "Reconnect using secret provider details"
    })));
    coordinator.register(adapter("weather", async () => ({
      state: "stale",
      updatedAt: null,
      message: "Cached forecast"
    })));

    await expect(coordinator.refresh("calendar")).resolves.toEqual({
      state: "error",
      updatedAt: null,
      reason: "provider-unavailable"
    });
    await expect(coordinator.refresh("tasks")).resolves.toEqual({
      state: "needs-action",
      updatedAt: null,
      reason: "provider-unavailable"
    });
    await expect(coordinator.refresh("weather")).resolves.toEqual({
      state: "stale",
      updatedAt: null,
      message: "Cached forecast"
    });
  });
});
