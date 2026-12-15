import { describe, expect, it, vi } from "vitest";
import type { ProviderRefreshOutcome } from "./providerCoordinator";
import { InformationRefreshScheduler } from "./informationRefreshScheduler";
import { ProviderCoordinator } from "./providerCoordinator";

type Provider = "calendar" | "tasks";

function outcome(state: ProviderRefreshOutcome["status"]["state"], retryAfterMs: number | null = null): ProviderRefreshOutcome {
  return { status: { state, updatedAt: null }, retryAfterMs };
}

function makeHarness(options: { initialForeground?: boolean; random?: () => number } = {}) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-09-02T12:00:00.000Z"));
  const refreshWithOutcome = vi.fn<(id: Provider) => Promise<ProviderRefreshOutcome>>(async () => outcome("live"));
  const scheduler = new InformationRefreshScheduler({
    coordinator: { refreshWithOutcome },
    now: () => new Date(),
    random: options.random ?? (() => 0.5),
    initialForeground: options.initialForeground ?? true
  });
  return { scheduler, refreshWithOutcome };
}

describe("InformationRefreshScheduler", () => {
  it("restores provider health at startup without waiting for the first interval", async () => {
    vi.useFakeTimers();
    const coordinator = new ProviderCoordinator();
    for (const id of ["calendar", "tasks"] as const) {
      coordinator.register({ id, refresh: async () => ({ state: "live", updatedAt: "2026-09-09T15:00:00.000Z" }) });
    }
    const scheduler = new InformationRefreshScheduler({ coordinator });
    scheduler.start();
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(coordinator.snapshot()).toMatchObject({
      calendar: { state: "live", updatedAt: "2026-09-09T15:00:00.000Z" },
      tasks: { state: "live", updatedAt: "2026-09-09T15:00:00.000Z" }
    });
    scheduler.stop();
    coordinator.dispose();
  });

  it("defers background startup until the first foreground without an artificial freshness delay", async () => {
    const { scheduler, refreshWithOutcome } = makeHarness({ initialForeground: false });
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(refreshWithOutcome).not.toHaveBeenCalled();
    scheduler.setForeground(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(refreshWithOutcome.mock.calls.map(([id]) => id).sort()).toEqual(["calendar", "tasks"]);
    scheduler.stop();
  });

  it("refreshes both information providers every ten foreground minutes", async () => {
    const { scheduler, refreshWithOutcome } = makeHarness();
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    refreshWithOutcome.mockClear();

    await vi.advanceTimersByTimeAsync(10 * 60 * 1_000);

    expect(refreshWithOutcome.mock.calls.map(([id]) => id).sort()).toEqual(["calendar", "tasks"]);
    scheduler.stop();
  });

  it("does not refresh while backgrounded and refreshes once on a sufficiently old resume", async () => {
    const { scheduler, refreshWithOutcome } = makeHarness();
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    refreshWithOutcome.mockClear();
    scheduler.setForeground(false);

    await vi.advanceTimersByTimeAsync(20 * 60 * 1_000);
    expect(refreshWithOutcome).not.toHaveBeenCalled();

    scheduler.setForeground(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(refreshWithOutcome).toHaveBeenCalledTimes(2);
    scheduler.stop();
  });

  it("uses the two-minute age rule for resume notifications", async () => {
    const { scheduler, refreshWithOutcome } = makeHarness();
    scheduler.start();
    await vi.advanceTimersByTimeAsync(0);
    refreshWithOutcome.mockClear();
    await vi.advanceTimersByTimeAsync(10 * 60 * 1_000);
    expect(refreshWithOutcome).toHaveBeenCalledTimes(2);

    scheduler.notifyResume();
    await vi.advanceTimersByTimeAsync(0);
    expect(refreshWithOutcome).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(2 * 60 * 1_000 + 1);
    scheduler.notifyResume();
    await vi.advanceTimersByTimeAsync(0);
    expect(refreshWithOutcome).toHaveBeenCalledTimes(4);
    scheduler.stop();
  });

  it("coalesces overlapping manual refresh triggers into one request per provider", async () => {
    const { scheduler, refreshWithOutcome } = makeHarness();
    const releases: Array<() => void> = [];
    refreshWithOutcome.mockImplementation(() => new Promise((resolve) => {
      releases.push(() => resolve(outcome("live")));
    }));

    const first = scheduler.refreshNow();
    const second = scheduler.refreshNow();
    expect(first).toBe(second);
    expect(refreshWithOutcome).toHaveBeenCalledTimes(2);
    for (const release of releases) release();
    await first;
    scheduler.stop();
  });

  it("retries failed providers with a jittered five-second base delay", async () => {
    const { scheduler, refreshWithOutcome } = makeHarness({ random: () => 1 });
    refreshWithOutcome.mockImplementation(async (provider) => outcome(provider === "calendar" ? "offline" : "live"));

    await scheduler.refreshNow();
    await vi.advanceTimersByTimeAsync(5_999);
    expect(refreshWithOutcome).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(refreshWithOutcome).toHaveBeenCalledTimes(3);
    expect(refreshWithOutcome.mock.calls[2]?.[0]).toBe("calendar");
    scheduler.stop();
  });

  it("caps provider Retry-After delays at fifteen minutes", async () => {
    const { scheduler, refreshWithOutcome } = makeHarness();
    refreshWithOutcome.mockImplementation(async (provider) => provider === "calendar"
      ? outcome("stale", 99 * 60 * 1_000)
      : outcome("live"));

    await scheduler.refreshNow();
    await vi.advanceTimersByTimeAsync(15 * 60 * 1_000 - 1);
    expect(refreshWithOutcome).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(refreshWithOutcome).toHaveBeenCalledTimes(3);
    expect(refreshWithOutcome.mock.calls[2]?.[0]).toBe("calendar");
    scheduler.stop();
  });

  it("stops all future interval and retry work without cancelling an active refresh", async () => {
    const { scheduler, refreshWithOutcome } = makeHarness();
    refreshWithOutcome.mockImplementation(async (provider) => outcome(provider === "calendar" ? "offline" : "live"));
    scheduler.start();
    await scheduler.refreshNow();
    scheduler.stop();

    await vi.advanceTimersByTimeAsync(30 * 60 * 1_000);
    expect(refreshWithOutcome).toHaveBeenCalledTimes(2);
  });
});
