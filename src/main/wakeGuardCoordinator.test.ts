import { WakeGuardCoordinator } from "./wakeGuardCoordinator";

describe("main WakeGuard authority", () => {
  it("starts blocked, clears only on both On, and arms once per low-state cycle", () => {
    const published: unknown[] = [];
    const order: string[] = [];
    const coordinator = new WakeGuardCoordinator({
      cancelInteractions: () => order.push("cancel"),
      publish: (state) => { order.push(`publish:${state.mode}:${state.generation}`); published.push(state); }
    });
    expect(coordinator.current()).toEqual({ generation: 0, mode: "block" });
    coordinator.handleState("session", 1);
    expect(coordinator.current().mode).toBe("block");
    coordinator.handleState("console", 1);
    expect(coordinator.current()).toEqual({ generation: 0, mode: "clear" });

    coordinator.handleState("session", 2);
    coordinator.handleState("console", 2);
    expect(coordinator.current()).toEqual({ generation: 2, mode: "consume-next" });
    expect(order.slice(-2)).toEqual(["cancel", "publish:consume-next:2"]);
    coordinator.handleState("session", 0);
    coordinator.handleState("console", 0);
    expect(coordinator.current().generation).toBe(2);

    coordinator.handleState("session", 1);
    coordinator.handleState("console", 1);
    expect(coordinator.current()).toEqual({ generation: 2, mode: "consume-next" });
    coordinator.handleState("session", 2);
    coordinator.handleState("console", 2);
    expect(coordinator.current()).toEqual({ generation: 3, mode: "consume-next" });
    expect(published.length).toBeGreaterThanOrEqual(3);
  });

  it("blocks on disagreement or helper failure and app-owned Off conceals before the fixed command", () => {
    const order: string[] = [];
    const coordinator = new WakeGuardCoordinator({
      cancelInteractions: () => order.push("cancel"),
      publish: (state) => order.push(`publish:${state.mode}`)
    });
    coordinator.handleState("session", 1);
    coordinator.handleState("console", 0);
    expect(coordinator.current().mode).toBe("block");
    coordinator.helperFailed();
    expect(coordinator.current().mode).toBe("block");

    coordinator.armForAppOwnedOff(() => order.push("conceal"), () => order.push("OFF"));
    expect(order.slice(-4)).toEqual(["cancel", "publish:consume-next", "conceal", "OFF"]);
  });

  it("retains one armed generation through low, first On, and both On before a later low rearms", () => {
    const coordinator = new WakeGuardCoordinator({ cancelInteractions: vi.fn(), publish: vi.fn() });
    coordinator.handleState("session", 1);
    coordinator.handleState("console", 1);
    coordinator.handleState("session", 2);
    coordinator.handleState("console", 2);
    const armed = coordinator.current();
    expect(armed.mode).toBe("consume-next");

    coordinator.handleState("session", 1);
    expect(coordinator.current()).toEqual(armed);
    coordinator.handleState("console", 1);
    expect(coordinator.current()).toEqual(armed);

    coordinator.handleState("session", 2);
    expect(coordinator.current()).toEqual({ generation: armed.generation + 1, mode: "consume-next" });
    const rearmed = coordinator.current();
    coordinator.handleState("console", 2);
    expect(coordinator.current()).toEqual(rearmed);
  });

  it("rearms a new consume-next generation after helper recovery before later low cycles", () => {
    const coordinator = new WakeGuardCoordinator({ cancelInteractions: vi.fn(), publish: vi.fn() });
    coordinator.handleState("session", 1);
    coordinator.handleState("console", 1);
    coordinator.handleState("session", 2);
    coordinator.handleState("console", 2);
    const armedBeforeFailure = coordinator.current();
    expect(armedBeforeFailure.mode).toBe("consume-next");

    coordinator.helperFailed();
    const blocked = coordinator.current();
    expect(blocked).toEqual({ generation: armedBeforeFailure.generation + 1, mode: "block" });
    coordinator.handleState("session", 1);
    expect(coordinator.current()).toEqual(blocked);
    coordinator.handleState("console", 1);
    expect(coordinator.current()).toEqual({ generation: blocked.generation + 1, mode: "consume-next" });

    const recovered = coordinator.current();
    coordinator.handleState("session", 2);
    expect(coordinator.current()).toEqual({ generation: recovered.generation + 1, mode: "consume-next" });
    const rearmed = coordinator.current();
    coordinator.handleState("console", 2);
    expect(coordinator.current()).toEqual(rearmed);
  });
});
