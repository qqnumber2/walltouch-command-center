import { DisplayWatchRecordRouter } from "./displayWatchRecordRouter";
import { WakeGuardCoordinator } from "./wakeGuardCoordinator";
import { WakeGuard } from "../renderer/shared/interaction/WakeGuard";

describe("display watcher main record ordering", () => {
  it("publishes recovered consume-next authority before reporting the watcher healthy", () => {
    const order: string[] = [];
    const wakeGuard = new WakeGuardCoordinator({
      cancelInteractions: () => order.push("cancel"),
      publish: (state) => order.push(`publish:${state.mode}:${state.generation}`)
    });
    wakeGuard.handleState("session", 1);
    wakeGuard.handleState("console", 1);
    wakeGuard.handleState("session", 2);
    wakeGuard.handleState("console", 2);
    wakeGuard.helperFailed();
    const blockedGeneration = wakeGuard.current().generation;
    order.length = 0;

    const router = new DisplayWatchRecordRouter(wakeGuard, () => order.push("health:ok"));
    router.handle({ version: 1, sequence: 0, type: "ready" });
    router.handle({ version: 1, sequence: 1, type: "state", source: "session", value: 1 });
    expect(order).toEqual([]);
    router.handle({ version: 1, sequence: 2, type: "state", source: "console", value: 1 });

    expect(order).toEqual([
      "cancel",
      `publish:consume-next:${blockedGeneration + 1}`,
      "health:ok"
    ]);
  });

  it("consumes exactly the first physical cluster after recovery and rearms on a later low cycle", () => {
    const rendererGuard = new WakeGuard();
    const wakeGuard = new WakeGuardCoordinator({
      cancelInteractions: vi.fn(),
      publish: (state) => rendererGuard.update(state)
    });
    const router = new DisplayWatchRecordRouter(wakeGuard, vi.fn());
    router.handle({ version: 1, sequence: 0, type: "state", source: "session", value: 1 });
    router.handle({ version: 1, sequence: 1, type: "state", source: "console", value: 1 });
    router.handle({ version: 1, sequence: 2, type: "state", source: "session", value: 2 });
    router.handle({ version: 1, sequence: 3, type: "state", source: "console", value: 2 });
    wakeGuard.helperFailed();
    router.handle({ version: 1, sequence: 4, type: "state", source: "session", value: 1 });
    router.handle({ version: 1, sequence: 5, type: "state", source: "console", value: 1 });

    expect(rendererGuard.pointerDown(41, 10, 10)).toBe(false);
    rendererGuard.pointerEnd(41, 10, 10);
    expect(rendererGuard.pointerDown(42, 20, 20)).toBe(true);
    rendererGuard.pointerEnd(42, 20, 20);

    router.handle({ version: 1, sequence: 6, type: "state", source: "session", value: 2 });
    expect(rendererGuard.pointerDown(43, 30, 30)).toBe(false);
  });
});
