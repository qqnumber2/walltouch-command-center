import { describe, expect, it } from "vitest";
import { DisplayMetricsTracker, displayScaleAgrees, selectAuthoritativeDisplay } from "./displayMetrics";

const displays = [
  {
    id: 9,
    scaleFactor: 1.25,
    bounds: { x: 0, y: 0, width: 800, height: 600 },
    workArea: { x: 0, y: 0, width: 800, height: 560 }
  },
  {
    id: 3,
    scaleFactor: 1.5,
    bounds: { x: 800, y: 0, width: 800, height: 600 },
    workArea: { x: 800, y: 0, width: 800, height: 560 }
  }
] as const;

describe("authoritative display selection", () => {
  it("catches a selector that compares display origins instead of positive-area DIP intersections", () => {
    expect(selectAuthoritativeDisplay({ x: 700, y: 100, width: 400, height: 300 }, displays, 0)).toEqual({
      displayId: 3,
      scaleFactor: 1.5,
      workArea: { x: 800, y: 0, width: 800, height: 560 },
      layoutVersion: 0
    });
  });

  it("catches a selector that does not choose the greatest intersection area", () => {
    expect(selectAuthoritativeDisplay({ x: 650, y: 50, width: 500, height: 400 }, displays, 4)?.displayId).toBe(3);
  });

  it("catches a nondeterministic tie by selecting the lowest numeric display ID", () => {
    expect(selectAuthoritativeDisplay({ x: 600, y: 0, width: 400, height: 300 }, displays, 2)?.displayId).toBe(3);
  });

  it("catches primary-display fallback by hard-invalidating a window with no positive intersection", () => {
    expect(selectAuthoritativeDisplay({ x: 1600, y: 0, width: 200, height: 200 }, displays, 0)).toBeNull();
    expect(selectAuthoritativeDisplay({ x: 800, y: 600, width: 100, height: 100 }, displays, 0)).toBeNull();
  });

  it("catches malformed selected display metrics escaping validation instead of hard-invalidating", () => {
    expect(selectAuthoritativeDisplay(
      { x: 0, y: 0, width: 100, height: 100 },
      [{ ...displays[0], workArea: { ...displays[0].workArea, width: 799.5 } }],
      0
    )).toBeNull();
  });

  it("catches an exclusive or unbounded DPR agreement comparison at the 0.01 boundary", () => {
    expect(displayScaleAgrees(1.25, 1.26)).toBe(true);
    expect(displayScaleAgrees(1.25, 1.26001)).toBe(false);
    expect(displayScaleAgrees(Number.NaN, 1)).toBe(false);
    expect(displayScaleAgrees(1, 0)).toBe(false);
  });
});

describe("per-window display metrics tracking", () => {
  it("catches a tracker that emits duplicate snapshots without a semantic or layout-generation change", () => {
    const tracker = new DisplayMetricsTracker();
    const bounds = { x: 10, y: 10, width: 300, height: 400 };
    expect(tracker.update("shell", bounds, displays, 0)?.type).toBe("metrics");
    expect(tracker.update("shell", bounds, displays, 0)).toBeNull();
    expect(tracker.update("shell", bounds, displays, 1)).toMatchObject({
      type: "metrics",
      snapshot: { displayId: 9, layoutVersion: 1 }
    });
  });

  it("catches shared or stale window authority by tracking shell and dock independently", () => {
    const tracker = new DisplayMetricsTracker();
    tracker.update("shell", { x: 10, y: 10, width: 300, height: 400 }, displays, 0);
    tracker.update("dock", { x: 900, y: 500, width: 300, height: 80 }, displays, 0);
    expect(tracker.current("shell")?.displayId).toBe(9);
    expect(tracker.current("dock")?.displayId).toBe(3);
  });

  it("catches stale snapshot fallback by deleting authority and emitting one hard invalidation", () => {
    const tracker = new DisplayMetricsTracker();
    tracker.update("shell", { x: 10, y: 10, width: 300, height: 400 }, displays, 0);
    expect(tracker.update("shell", { x: 2000, y: 0, width: 100, height: 100 }, displays, 0)).toEqual({
      type: "invalidated",
      reason: "display-invalidated"
    });
    expect(tracker.current("shell")).toBeNull();
    expect(tracker.update("shell", { x: 2000, y: 0, width: 100, height: 100 }, displays, 0)).toBeNull();
  });
});
