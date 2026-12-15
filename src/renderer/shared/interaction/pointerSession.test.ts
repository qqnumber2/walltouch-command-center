import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { interactionDefinition } from "./definition";
import { applyEdgeResistance, idlePointerSession, reducePointerSession, sampleReleaseVelocity } from "./pointerSession";
import { usePointerSession } from "./usePointerSession";
import type { ShellApi } from "../../../shared/contracts";

const authority = {
  displayId: 7,
  scaleFactor: 1.25,
  workArea: { x: 0, y: 0, width: 1440, height: 2520 },
  layoutVersion: 0
};

function down(overrides: Record<string, unknown> = {}) {
  return {
    type: "pointer-down" as const,
    pointerId: 1,
    pointerType: "touch" as const,
    primary: true,
    button: 0,
    kind: "press" as const,
    clientX: 100,
    clientY: 100,
    devicePixelRatio: 1.25,
    authority,
    contentWidthCssPx: 400,
    ...overrides
  };
}

describe("interaction definition", () => {
  it("catches any mutation of the frozen cross-theme physical interaction contract", () => {
    expect(interactionDefinition).toEqual({
      tapSlopPhysicalPx: 10,
      releaseHitSlopPhysicalPx: 6,
      axisLockPhysicalPx: 14,
      horizontalDominanceRatio: 1.35,
      swipeTravelRatio: 0.22,
      swipeVelocityPhysicalPxPerMs: 0.55,
      velocityCommitMinTravelPhysicalPx: 32,
      edgeResistanceRangePhysicalPx: 96,
      pressDepthPhysicalPx: 3,
      pressedScale: 0.995,
      pressResponseMs: 33,
      releaseSettleMs: 120,
      routeTransitionMs: 180,
      sheetTransitionMs: 220,
      focusRingPhysicalPx: 4,
      asyncSuccessHoldMs: 650,
      failureAnnouncementDebounceMs: 500
    });
  });
});

describe("release velocity sampling", () => {
  it("catches missing coalesced expansion or a duplicate dispatch append", () => {
    const result = sampleReleaseVelocity([{
      timeStamp: 32,
      clientX: 16,
      clientY: 4,
      getCoalescedEvents: () => [
        { timeStamp: 0, clientX: 0, clientY: 4 },
        { timeStamp: 16, clientX: 8, clientY: 4 },
        { timeStamp: 32, clientX: 16, clientY: 4 }
      ]
    }], 1);
    expect(result.samples).toEqual([
      { timeStamp: 0, physicalX: 0 },
      { timeStamp: 16, physicalX: 8 },
      { timeStamp: 32, physicalX: 16 }
    ]);
  });

  it("catches dispatch correlation that compares only timestamp instead of timestamp and both coordinates", () => {
    const result = sampleReleaseVelocity([{
      timeStamp: 20,
      clientX: 10,
      clientY: 3,
      getCoalescedEvents: () => [{ timeStamp: 20, clientX: 9, clientY: 3 }]
    }], 1);
    expect(result.samples).toEqual([{ timeStamp: 20, physicalX: 9 }]);
  });

  it("catches unstable ordering or keeping later equal and non-increasing timestamps", () => {
    const result = sampleReleaseVelocity([
      { timeStamp: 40, clientX: 40, clientY: 0 },
      { timeStamp: 0, clientX: 0, clientY: 0 },
      { timeStamp: 20, clientX: 20, clientY: 0 },
      { timeStamp: 20, clientX: 999, clientY: 0 }
    ], 1);
    expect(result.samples).toEqual([
      { timeStamp: 0, physicalX: 0 },
      { timeStamp: 20, physicalX: 20 },
      { timeStamp: 40, physicalX: 40 }
    ]);
  });

  it("catches an 80 ms window or 16 ms comparison-age boundary implemented exclusively", () => {
    const result = sampleReleaseVelocity([
      { timeStamp: 0, clientX: -100, clientY: 0 },
      { timeStamp: 20, clientX: 0, clientY: 0 },
      { timeStamp: 84, clientX: 32, clientY: 0 },
      { timeStamp: 100, clientX: 40, clientY: 0 }
    ], 1.5);
    expect(result.samples).toEqual([
      { timeStamp: 20, physicalX: 0 },
      { timeStamp: 84, physicalX: 48 },
      { timeStamp: 100, physicalX: 60 }
    ]);
    expect(result).toMatchObject({ velocityPhysicalPxPerMs: 0.75, travelPhysicalPx: 60, comparisonAgeMs: 80 });
  });

  it("catches extrapolation or velocity invention when no sample is at least 16 ms old", () => {
    expect(sampleReleaseVelocity([
      { timeStamp: 90, clientX: 0, clientY: 0 },
      { timeStamp: 100, clientX: 100, clientY: 0 }
    ], 1)).toMatchObject({ velocityPhysicalPxPerMs: null, travelPhysicalPx: 0, comparisonAgeMs: null });
  });
});

describe("swipe edge resistance", () => {
  it("catches linear or theme-specific overscroll instead of the fixed 96 px resistance curve", () => {
    expect(applyEdgeResistance(0)).toBe(0);
    expect(applyEdgeResistance(96)).toBe(48);
    expect(applyEdgeResistance(-96)).toBe(-48);
    expect(applyEdgeResistance(192)).toBe(64);
  });
});

describe("React pointer-session adapter", () => {
  it("catches an adapter that performs a React render for each of 100 pointer moves", async () => {
    let renderCount = 0;
    window.wallTouch = {
      getDisplayMetrics: () => Promise.resolve(authority),
      onDisplayMetrics: () => () => undefined,
      onInteractionCancellation: () => () => undefined
    } as unknown as ShellApi;
    Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1.25 });
    Object.defineProperty(HTMLElement.prototype, "setPointerCapture", { configurable: true, value: vi.fn() });

    function Harness() {
      renderCount += 1;
      const session = usePointerSession({ kind: "press", disabled: false, onCommit: vi.fn() });
      return createElement("button", { "data-testid": "target", ...session.bind }, "Target");
    }

    const view = render(createElement(Harness));
    await act(async () => Promise.resolve());
    const target = view.getByTestId("target");
    fireEvent.pointerDown(target, { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, clientX: 100, clientY: 100 });
    expect(HTMLElement.prototype.setPointerCapture).toHaveBeenCalledWith(1);
    const afterDown = renderCount;
    act(() => {
      for (let index = 0; index < 100; index += 1) {
        fireEvent.pointerMove(target, { pointerId: 1, pointerType: "touch", clientX: 100 + index / 100, clientY: 100 });
      }
    });
    expect(renderCount).toBe(afterDown);
    cleanup();
    delete window.wallTouch;
  });
});

describe("pointer-session reducer", () => {
  it("catches a reducer that arms an invalid down or delays immediate capture for a press target", () => {
    const invalid = reducePointerSession(idlePointerSession, down({ primary: false }));
    expect(invalid).toEqual({ state: idlePointerSession });

    const result = reducePointerSession(idlePointerSession, down());
    expect(result.state).toMatchObject({ status: "armed", pointerId: 1, inside: true });
    expect(result.effect).toEqual({ type: "capture", pointerId: 1 });
  });

  it("catches keyboard or assistive activation that does not grant one commit from idle", () => {
    expect(reducePointerSession(idlePointerSession, { type: "activate", source: "keyboard" })).toEqual({
      state: idlePointerSession,
      effect: { type: "commit" }
    });
    expect(reducePointerSession(idlePointerSession, { type: "activate", source: "assistive" })).toEqual({
      state: idlePointerSession,
      effect: { type: "commit" }
    });
  });

  it("catches a move branch that uses axis distance instead of Euclidean tap slop", () => {
    const armed = reducePointerSession(idlePointerSession, down({ devicePixelRatio: 1 })).state;
    const result = reducePointerSession(armed, {
      type: "pointer-move",
      pointerId: 1,
      clientX: 108,
      clientY: 108,
      inside: true
    });
    expect(result).toEqual({ state: idlePointerSession, effect: { type: "cancel", reason: "tap-slop" } });
  });

  it("catches leave and re-entry that fail to clear and restore pressed state within tap slop", () => {
    const armed = reducePointerSession(idlePointerSession, down({ devicePixelRatio: 1 })).state;
    const left = reducePointerSession(armed, { type: "pointer-move", pointerId: 1, clientX: 104, clientY: 103, inside: false });
    expect(left.state).toMatchObject({ status: "armed", inside: false, clientX: 104, clientY: 103 });
    const reentered = reducePointerSession(left.state, { type: "pointer-move", pointerId: 1, clientX: 106, clientY: 105, inside: true });
    expect(reentered.state).toMatchObject({ status: "armed", inside: true, clientX: 106, clientY: 105 });
  });

  it("catches a valid in-bounds press release that does not emit one terminal commit and reset", () => {
    const armed = reducePointerSession(idlePointerSession, down({ devicePixelRatio: 1 })).state;
    const result = reducePointerSession(armed, {
      type: "pointer-up",
      pointerId: 1,
      clientX: 106,
      clientY: 106,
      insideReleaseBounds: true
    });
    expect(result).toEqual({ state: idlePointerSession, effect: { type: "commit" } });
    expect(reducePointerSession(result.state, {
      type: "pointer-up", pointerId: 1, clientX: 106, clientY: 106, insideReleaseBounds: true
    })).toEqual({ state: idlePointerSession });
  });

  it("catches an out-of-bounds or beyond-slop release that leaves a stale armed session", () => {
    const armed = reducePointerSession(idlePointerSession, down({ devicePixelRatio: 1 })).state;
    expect(reducePointerSession(armed, {
      type: "pointer-up", pointerId: 1, clientX: 105, clientY: 105, insideReleaseBounds: false
    })).toEqual({ state: idlePointerSession, effect: { type: "cancel", reason: "invalid-release" } });
    expect(reducePointerSession(armed, {
      type: "pointer-up", pointerId: 1, clientX: 111, clientY: 100, insideReleaseBounds: true
    })).toEqual({ state: idlePointerSession, effect: { type: "cancel", reason: "invalid-release" } });
  });

  it("catches an axis-lock branch that excludes equality or uses Euclidean distance", () => {
    const armed = reducePointerSession(idlePointerSession, down({ kind: "swipe", devicePixelRatio: 1 })).state;
    const result = reducePointerSession(armed, {
      type: "pointer-move", pointerId: 1, clientX: 114, clientY: 100 + 14 / 1.35, inside: true
    });
    expect(result.state).toMatchObject({ status: "dragging", clientX: 114 });
    expect(result.effect).toEqual({ type: "capture", pointerId: 1 });
  });

  it("catches ambiguous or vertical intent that captures instead of yielding after the axis threshold", () => {
    const armed = reducePointerSession(idlePointerSession, down({ kind: "swipe", devicePixelRatio: 1 })).state;
    expect(reducePointerSession(armed, {
      type: "pointer-move", pointerId: 1, clientX: 113, clientY: 111, inside: true
    }).state.status).toBe("armed");
    expect(reducePointerSession(armed, {
      type: "pointer-move", pointerId: 1, clientX: 114, clientY: 111, inside: true
    })).toEqual({ state: idlePointerSession, effect: { type: "cancel", reason: "axis-yield" } });
  });

  it("catches a swipe pointer-up before axis lock that leaves the reducer armed", () => {
    const armed = reducePointerSession(idlePointerSession, down({ kind: "swipe", devicePixelRatio: 1 })).state;
    expect(reducePointerSession(armed, {
      type: "pointer-up", pointerId: 1, clientX: 106, clientY: 103, insideReleaseBounds: true
    })).toEqual({ state: idlePointerSession, effect: { type: "cancel", reason: "axis-not-locked" } });
  });

  it("catches a dragging move that fails to expose one-to-one physical displacement", () => {
    const armed = reducePointerSession(idlePointerSession, down({ kind: "swipe", devicePixelRatio: 1.25 })).state;
    const dragging = reducePointerSession(armed, {
      type: "pointer-move", pointerId: 1, clientX: 120, clientY: 100, inside: true
    }).state;
    const result = reducePointerSession(dragging, {
      type: "pointer-move", pointerId: 1, clientX: 132, clientY: 102, inside: true
    });
    expect(result.state).toMatchObject({ status: "dragging", clientX: 132, clientY: 102 });
    expect(result.effect).toEqual({ type: "drag", deltaPhysicalPx: { x: 40, y: 2.5 } });
  });

  it("catches a swipe release that ignores the pointer-down width snapshot or excludes distance equality", () => {
    const armed = reducePointerSession(idlePointerSession, down({ kind: "swipe", devicePixelRatio: 1.25 })).state;
    const dragging = reducePointerSession(armed, {
      type: "pointer-move", pointerId: 1, clientX: 80, clientY: 100, inside: true
    }).state;
    expect(reducePointerSession(dragging, {
      type: "pointer-up", pointerId: 1, clientX: 12, clientY: 100, insideReleaseBounds: true
    })).toEqual({ state: idlePointerSession, effect: { type: "commit", direction: 1 } });
  });

  it("catches a velocity commit that omits the minimum velocity-travel gate or excludes equality", () => {
    const armed = reducePointerSession(idlePointerSession, down({ kind: "swipe", devicePixelRatio: 1 })).state;
    const dragging = reducePointerSession(armed, {
      type: "pointer-move", pointerId: 1, clientX: 84, clientY: 100, inside: true
    }).state;
    expect(reducePointerSession(dragging, {
      type: "pointer-up",
      pointerId: 1,
      clientX: 60,
      clientY: 100,
      insideReleaseBounds: true,
      velocityPhysicalPxPerMs: 0.55,
      velocityTravelPhysicalPx: 32
    })).toEqual({ state: idlePointerSession, effect: { type: "commit", direction: 1 } });
  });

  it("catches an insufficient swipe release that fails to cancel and reset for visual settling", () => {
    const armed = reducePointerSession(idlePointerSession, down({ kind: "swipe", devicePixelRatio: 1 })).state;
    const dragging = reducePointerSession(armed, {
      type: "pointer-move", pointerId: 1, clientX: 80, clientY: 100, inside: true
    }).state;
    expect(reducePointerSession(dragging, {
      type: "pointer-up", pointerId: 1, clientX: 70, clientY: 100, insideReleaseBounds: true,
      velocityPhysicalPxPerMs: 0.54, velocityTravelPhysicalPx: 60
    })).toEqual({ state: idlePointerSession, effect: { type: "cancel", reason: "insufficient-swipe" } });
  });

  it("catches a second pointer that does not cancel before either pointer can commit", () => {
    const armed = reducePointerSession(idlePointerSession, down()).state;
    expect(reducePointerSession(armed, down({ pointerId: 2, primary: false }))).toEqual({
      state: idlePointerSession,
      effect: { type: "cancel", reason: "second-pointer" }
    });
  });

  it("catches any required lifecycle cancellation that leaves stale session state", () => {
    for (const reason of ["pointercancel", "lost-capture", "blur", "visibility", "lock", "suspend", "display-invalidated"] as const) {
      const armed = reducePointerSession(idlePointerSession, down()).state;
      expect(reducePointerSession(armed, { type: "cancel", reason })).toEqual({
        state: idlePointerSession,
        effect: { type: "cancel", reason }
      });
    }
  });

  it("catches display, scale, work-area, DPR, or layout changes that fail to invalidate the snapshot", () => {
    const changes = [
      { authority: { ...authority, displayId: 8 }, devicePixelRatio: 1.25 },
      { authority: { ...authority, scaleFactor: 1.5 }, devicePixelRatio: 1.25 },
      { authority: { ...authority, workArea: { ...authority.workArea, height: 2500 } }, devicePixelRatio: 1.25 },
      { authority: { ...authority, layoutVersion: 1 }, devicePixelRatio: 1.25 },
      { authority, devicePixelRatio: 1.5 }
    ];
    for (const change of changes) {
      const armed = reducePointerSession(idlePointerSession, down()).state;
      expect(reducePointerSession(armed, { type: "authority-changed", ...change })).toEqual({
        state: idlePointerSession,
        effect: { type: "cancel", reason: "authority-changed" }
      });
    }
  });

  it("catches an explicit arrange handle that delays capture or rejects primary mouse dragging", () => {
    const result = reducePointerSession(idlePointerSession, down({ kind: "arrange", pointerType: "mouse" }));
    expect(result.state).toMatchObject({ status: "dragging", kind: "arrange", pointerType: "mouse" });
    expect(result.effect).toEqual({ type: "capture", pointerId: 1 });
  });

  it("catches an arrange release that loses the physical delta supplied to its parent", () => {
    const dragging = reducePointerSession(idlePointerSession, down({
      kind: "arrange", pointerType: "mouse", devicePixelRatio: 1.5
    })).state;
    expect(reducePointerSession(dragging, {
      type: "pointer-up", pointerId: 1, clientX: 120, clientY: 90, insideReleaseBounds: true
    })).toEqual({
      state: idlePointerSession,
      effect: { type: "commit", deltaPhysicalPx: { x: 30, y: -15 } }
    });
  });

  it("catches an ordinary swipe surface that starts a mouse swipe session", () => {
    expect(reducePointerSession(idlePointerSession, down({ kind: "swipe", pointerType: "mouse" }))).toEqual({
      state: idlePointerSession
    });
  });

  it("catches any reducer path that recommits within 1,200 deterministic mixed sessions", () => {
    let seed = 0x5eed1234;
    const next = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
    const coverage = { press: 0, swipe: 0, arrange: 0, move: 0, up: 0, cancel: 0, authority: 0, second: 0 };

    for (let sequence = 0; sequence < 1_200; sequence += 1) {
      const kind = (["press", "swipe", "arrange"] as const)[sequence % 3];
      coverage[kind] += 1;
      let state = reducePointerSession(idlePointerSession, down({ kind, pointerType: "touch" })).state;
      let commits = 0;

      for (let step = 0; step < 12; step += 1) {
        const branch = next() % 5;
        const offsetX = Number(next() % 151) - 75;
        const offsetY = Number(next() % 81) - 40;
        const event = branch === 0
          ? (coverage.move += 1, { type: "pointer-move" as const, pointerId: 1, clientX: 100 + offsetX, clientY: 100 + offsetY, inside: (next() & 1) === 0 })
          : branch === 1
            ? (coverage.up += 1, { type: "pointer-up" as const, pointerId: 1, clientX: 100 + offsetX, clientY: 100 + offsetY, insideReleaseBounds: (next() & 1) === 0, velocityPhysicalPxPerMs: Number(next() % 90) / 100, velocityTravelPhysicalPx: Number(next() % 80) })
            : branch === 2
              ? (coverage.cancel += 1, { type: "cancel" as const, reason: "blur" as const })
              : branch === 3
                ? (coverage.authority += 1, { type: "authority-changed" as const, authority: { ...authority, layoutVersion: next() % 2 }, devicePixelRatio: 1.25 })
                : (coverage.second += 1, down({ pointerId: 2, primary: false }));
        const before = state;
        const result = reducePointerSession(state, event);
        if (result.effect?.type === "commit") {
          commits += 1;
          expect(before.status).not.toBe("idle");
          expect(event.type).toBe("pointer-up");
        }
        state = result.state;
      }
      expect(commits).toBeLessThanOrEqual(1);
    }

    expect(coverage.press).toBe(400);
    expect(coverage.swipe).toBe(400);
    expect(coverage.arrange).toBe(400);
    expect(coverage.move + coverage.up + coverage.cancel + coverage.authority + coverage.second).toBe(14_400);
    expect(Math.min(coverage.move, coverage.up, coverage.cancel, coverage.authority, coverage.second)).toBeGreaterThan(0);
  });
});
