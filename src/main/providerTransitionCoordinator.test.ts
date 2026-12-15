import { ProviderTransitionCoordinator } from "./providerTransitionCoordinator";

describe("provider transition choreography", () => {
  it("does not execute provider launch until the current concealment acknowledgement", async () => {
    const order: string[] = [];
    const coordinator = new ProviderTransitionCoordinator({
      sendPrepare: (message) => order.push(`prepare:${message.generation}`),
      setTimer: () => 1,
      clearTimer: () => undefined
    });
    const transition = coordinator.run(
      { kind: "provider-launch", moduleId: "chatgpt", private: true },
      async () => { order.push("launch"); },
      () => order.push("commit")
    );
    expect(order).toEqual(["prepare:1"]);
    expect(coordinator.acknowledge({ generation: 0 })).toBe(false);
    expect(order).toEqual(["prepare:1"]);
    expect(coordinator.acknowledge({ generation: 1 })).toBe(true);
    await expect(transition).resolves.toEqual({ generation: 1, status: "completed" });
    expect(order).toEqual(["prepare:1", "launch", "commit"]);
  });

  it("fails closed on renderer loss, timeout, and stale acknowledgement", async () => {
    let timeout: (() => void) | undefined;
    const execute = vi.fn();
    const coordinator = new ProviderTransitionCoordinator({
      sendPrepare: vi.fn(),
      setTimer: (callback) => { timeout = callback; return 1; },
      clearTimer: () => undefined
    });
    const lost = coordinator.run({ kind: "provider-return", moduleId: "today", private: true }, execute);
    coordinator.rendererLost();
    await expect(lost).resolves.toMatchObject({ status: "cancelled", reason: "renderer-loss" });
    expect(coordinator.acknowledge({ generation: 1 })).toBe(false);

    const timedOut = coordinator.run({ kind: "provider-launch", moduleId: "pokemon", private: false }, execute);
    timeout?.();
    await expect(timedOut).resolves.toMatchObject({ status: "cancelled", reason: "timeout" });
    expect(execute).not.toHaveBeenCalled();
  });

  it("retains generation authority after acknowledgement and invalidates execute on renderer loss", async () => {
    let resolveExecute!: () => void;
    const execute = vi.fn(() => new Promise<void>((resolve) => { resolveExecute = resolve; }));
    const invalidated: string[] = [];
    const coordinator = new ProviderTransitionCoordinator({
      sendPrepare: vi.fn(),
      setTimer: () => 1,
      clearTimer: vi.fn(),
      onExecutingInvalidated: (message) => invalidated.push(`${message.generation}:${message.moduleId}`)
    });
    const commit = vi.fn();
    const transition = coordinator.run(
      { kind: "provider-launch", moduleId: "chatgpt", private: true },
      execute,
      commit
    );
    expect(coordinator.acknowledge({ generation: 1 })).toBe(true);
    await Promise.resolve();
    expect(execute).toHaveBeenCalledTimes(1);

    coordinator.rendererLost();
    await expect(transition).resolves.toEqual({ generation: 1, status: "cancelled", reason: "renderer-loss" });
    expect(invalidated).toEqual(["1:chatgpt"]);
    resolveExecute();
    await Promise.resolve();
    await Promise.resolve();
    expect(commit).not.toHaveBeenCalled();
    expect(invalidated).toEqual(["1:chatgpt"]);
  });

  it("does not begin deferred execute after renderer loss immediately follows acknowledgement", async () => {
    const execute = vi.fn();
    const commit = vi.fn();
    const cleanup = vi.fn();
    const coordinator = new ProviderTransitionCoordinator({
      sendPrepare: vi.fn(),
      setTimer: () => 1,
      clearTimer: vi.fn(),
      onExecutingInvalidated: cleanup
    });
    const transition = coordinator.run(
      { kind: "provider-launch", moduleId: "chatgpt", private: true },
      execute,
      commit
    );
    expect(coordinator.acknowledge({ generation: 1 })).toBe(true);
    coordinator.rendererLost();
    await expect(transition).resolves.toEqual({ generation: 1, status: "cancelled", reason: "renderer-loss" });
    await Promise.resolve();

    expect(execute).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("does not begin deferred execute after supersession immediately follows acknowledgement", async () => {
    const execute = vi.fn();
    const commit = vi.fn();
    const cleanup = vi.fn();
    const coordinator = new ProviderTransitionCoordinator({
      sendPrepare: vi.fn(),
      setTimer: () => 1,
      clearTimer: vi.fn(),
      onExecutingInvalidated: cleanup
    });
    const transition = coordinator.run(
      { kind: "provider-launch", moduleId: "chatgpt", private: true },
      execute,
      commit
    );
    expect(coordinator.acknowledge({ generation: 1 })).toBe(true);
    const replacement = coordinator.run(
      { kind: "provider-return", moduleId: "today", private: false },
      vi.fn()
    );
    await expect(transition).resolves.toEqual({ generation: 1, status: "cancelled", reason: "superseded" });
    await Promise.resolve();

    expect(execute).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledTimes(1);
    coordinator.rendererLost();
    await replacement;
  });

  it("lets an embedded route supersede an executing external launch before its stale commit", async () => {
    let resolveExecute!: () => void;
    const commit = vi.fn();
    const coordinator = new ProviderTransitionCoordinator({
      sendPrepare: vi.fn(),
      setTimer: () => 1,
      clearTimer: vi.fn()
    });
    const transition = coordinator.run(
      { kind: "provider-launch", moduleId: "edge", private: false },
      () => new Promise<void>((resolve) => { resolveExecute = resolve; }),
      commit
    );
    coordinator.acknowledge({ generation: 1 });
    await Promise.resolve();

    coordinator.supersede();
    await expect(transition).resolves.toEqual({ generation: 1, status: "cancelled", reason: "superseded" });
    resolveExecute();
    await Promise.resolve();
    expect(commit).not.toHaveBeenCalled();
  });
});
