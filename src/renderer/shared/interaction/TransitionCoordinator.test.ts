import { TransitionCoordinator } from "./TransitionCoordinator";

describe("TransitionCoordinator", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it.each([
    ["route", 180],
    ["provider", 180],
    ["sheet", 220],
    ["shield", 220]
  ] as const)("commits a %s transition at exactly %d ms", async (kind, duration) => {
    const order: string[] = [];
    const coordinator = new TransitionCoordinator({
      requestFrame: (callback) => window.setTimeout(() => callback(0), 0),
      cancelFrame: (handle) => window.clearTimeout(handle)
    });
    const result = coordinator.transition({ kind, conceal: () => order.push("conceal"), frame: () => order.push("frame"), commit: () => order.push("commit") });

    expect(order).toEqual(["conceal"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(order).toEqual(["conceal", "frame"]);
    await vi.advanceTimersByTimeAsync(duration - 1);
    expect(order).not.toContain("commit");
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toEqual({ status: "completed" });
    expect(order).toEqual(["conceal", "frame", "commit"]);
  });

  it("supersedes an older transition and cancels on lifecycle loss", async () => {
    const coordinator = new TransitionCoordinator();
    const firstCommit = vi.fn();
    const first = coordinator.transition({ kind: "route", conceal: vi.fn(), commit: firstCommit });
    const second = coordinator.transition({ kind: "sheet", conceal: vi.fn(), commit: vi.fn() });
    await expect(first).resolves.toEqual({ status: "cancelled", reason: "superseded" });
    coordinator.cancel("renderer-loss");
    await expect(second).resolves.toEqual({ status: "cancelled", reason: "renderer-loss" });
    expect(firstCommit).not.toHaveBeenCalled();
  });

  it.each(["reduced-motion", "safe-mode"] as const)("uses a conceal-first direct cut for %s", async (mode) => {
    const order: string[] = [];
    const coordinator = new TransitionCoordinator();
    await expect(coordinator.transition({
      kind: "shield",
      conceal: () => order.push("conceal"),
      frame: () => order.push("frame"),
      commit: () => order.push("commit"),
      reducedMotion: mode === "reduced-motion",
      safeMode: mode === "safe-mode"
    })).resolves.toEqual({ status: "completed" });
    expect(order).toEqual(["conceal", "commit"]);
  });
});
