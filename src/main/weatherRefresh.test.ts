import { afterEach, describe, expect, it, vi } from "vitest";
import { WeatherRefresh } from "./weatherRefresh";

afterEach(() => vi.useRealTimers());
describe("automatic weather refresh", () => {
  it("refreshes at startup and every fifteen minutes without an open weather page", async () => {
    vi.useFakeTimers();
    const refresh = vi.fn(async () => ({ state: "live" as const, updatedAt: new Date().toISOString() }));
    const service = new WeatherRefresh({ refresh, isOnline: () => true });
    service.start(); await vi.advanceTimersByTimeAsync(0);
    expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(14 * 60_000); expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000); expect(refresh).toHaveBeenCalledTimes(2);
    service.stop(); await vi.advanceTimersByTimeAsync(30 * 60_000); expect(refresh).toHaveBeenCalledTimes(2);
  });
  it("retries after reconnecting, and retries a failed response without losing the schedule", async () => {
    vi.useFakeTimers(); let online = false;
    const refresh = vi.fn().mockResolvedValueOnce({ state: "stale", updatedAt: null }).mockResolvedValue({ state: "live", updatedAt: null });
    const service = new WeatherRefresh({ refresh, isOnline: () => online });
    service.start(); await vi.advanceTimersByTimeAsync(60_000); expect(refresh).not.toHaveBeenCalled();
    online = true; await vi.advanceTimersByTimeAsync(60_000); expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000); expect(refresh).toHaveBeenCalledTimes(2);
    service.stop();
  });
  it("coalesces manual and scheduled refreshes and refreshes on resume without a focus storm", async () => {
    vi.useFakeTimers();
    let finish!: (value: { state: "live"; updatedAt: null }) => void;
    const refresh = vi.fn(() => new Promise<{ state: "live"; updatedAt: null }>(resolve => { finish = resolve; }));
    const service = new WeatherRefresh({ refresh, isOnline: () => true });
    service.start(); const first = service.refreshNow(); const second = service.refreshNow();
    expect(refresh).toHaveBeenCalledTimes(1);
    finish({ state: "live", updatedAt: null }); await Promise.all([first, second]);
    service.notifyResume(); expect(refresh).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2 * 60_000); service.notifyResume(); expect(refresh).toHaveBeenCalledTimes(2);
    finish({ state: "live", updatedAt: null }); await vi.advanceTimersByTimeAsync(0); service.stop();
  });
  it("recovers from a rejected request and stops retrying after shutdown", async () => {
    vi.useFakeTimers();
    const refresh = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ state: "live", updatedAt: null });
    const service = new WeatherRefresh({ refresh, isOnline: () => true });
    service.start(); await vi.advanceTimersByTimeAsync(60_000);
    expect(refresh).toHaveBeenCalledTimes(2);
    service.stop(); service.notifyResume(); await service.refreshNow();
    await vi.advanceTimersByTimeAsync(60 * 60_000); expect(refresh).toHaveBeenCalledTimes(2);
  });
});
