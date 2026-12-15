import { describe, expect, it } from "vitest";
import { PerformanceLatch } from "./performanceLatch";

describe("PerformanceLatch", () => {
  it("keeps pauses and retries local to each scene", () => {
    const latch = new PerformanceLatch();
    latch.selectScene("settings:gallery");
    latch.record({ atMs: 5000, presentedFrames: 200 });
    const settingsPause = latch.pauseDiagnostic;
    latch.selectScene("today:gallery");
    expect(latch.isLatched).toBe(false);
    latch.record({ atMs: 5000, presentedFrames: 287 });
    expect(latch.isLatched).toBe(true);
    latch.selectScene("settings:gallery");
    expect(latch.pauseDiagnostic).toEqual(settingsPause);
    latch.retryMotion();
    latch.selectScene("today:gallery");
    expect(latch.isLatched).toBe(true);
    latch.selectScene("settings:gallery");
    expect(latch.isLatched).toBe(false);
  });

  it("does not erase sustained slow sampling on same-scene updates", () => {
    const latch = new PerformanceLatch();
    latch.selectScene("settings:gallery");
    for (let at = 0; at <= 5000; at += 20) {
      latch.selectScene("settings:gallery");
      latch.observeFrame(at);
    }
    expect(latch.isLatched).toBe(true);
    latch.selectScene("today:gallery");
    expect(latch.observedFrames).toBe(0);
    latch.resetForDiagnostics();
    latch.selectScene("settings:gallery");
    expect(latch.isLatched).toBe(false);
  });

  it("retains callback diagnostics across scene cleanup until an explicit retry", () => {
    const latch = new PerformanceLatch();
    for (let at = 0; at <= 5_000; at += 20) latch.observeFrame(at, "Today");
    latch.clearRollingSamples();
    expect(latch.pauseDiagnostic).toEqual({ callbackCount: 251, windowMs: 5_000, longestGapMs: 20, source: "Today" });
    latch.retryMotion();
    expect(latch.pauseDiagnostic).toBeNull();
  });

  it("keeps the stalled callback gap even after its preceding timestamp leaves the window", () => {
    const latch = new PerformanceLatch();
    for (let at = 0; at <= 5_000; at += 10) latch.observeFrame(at);
    latch.observeFrame(11_000);
    expect(latch.pauseDiagnostic).toMatchObject({ callbackCount: 1, longestGapMs: 6_000 });
  });

  it("does not report a made-up gap for an aggregate sample or overwrite the first pause", () => {
    const latch = new PerformanceLatch();
    latch.record({ atMs: 5_000, presentedFrames: 200 });
    latch.record({ atMs: 10_000, presentedFrames: 100 });
    expect(latch.pauseDiagnostic).toMatchObject({ callbackCount: 200, longestGapMs: null });
  });

  it("does not latch at exactly twelve missed frames in the five-second 300-frame window", () => {
    const latch = new PerformanceLatch();
    latch.record({ atMs: 5_000, presentedFrames: 288 });
    expect(latch.isLatched).toBe(false);
  });

  it("latches permanently at thirteen missed frames until the explicit diagnostics reset", () => {
    const latch = new PerformanceLatch();
    latch.record({ atMs: 5_000, presentedFrames: 287 });
    expect(latch.isLatched).toBe(true);
    latch.record({ atMs: 10_000, presentedFrames: 300 });
    expect(latch.isLatched).toBe(true);
    latch.resetForDiagnostics();
    expect(latch.isLatched).toBe(false);
  });

  it("waits for a full active visible five-second window and caps observations at 300", () => {
    const latch = new PerformanceLatch();
    for (let frame = 0; frame < 287; frame += 1) latch.observeFrame(frame * 16);
    expect(latch.isLatched).toBe(false);
    latch.observeFrame(5_000);
    expect(latch.isLatched).toBe(false);
    latch.clearRollingSamples();
    for (let frame = 0; frame < 400; frame += 1) latch.observeFrame(frame * 16);
    expect(latch.observedFrames).toBe(300);
  });

  it("ignores invalid or regressing observations and clears the active window on suppression", () => {
    const latch = new PerformanceLatch();
    latch.observeFrame(0); latch.observeFrame(Number.NaN); latch.observeFrame(-1); latch.observeFrame(1_000); latch.observeFrame(500);
    expect(latch.observedFrames).toBe(2);
    latch.clearRollingSamples();
    expect(latch.observedFrames).toBe(0);
  });

  it("re-evaluates a later rolling window and rejects equal timestamps", () => {
    const latch = new PerformanceLatch();
    for (let frame = 0; frame < 300; frame += 1) latch.observeFrame(frame * 16);
    latch.observeFrame(5_000);
    expect(latch.isLatched).toBe(false);
    latch.observeFrame(10_001);
    expect(latch.isLatched).toBe(true);
    const equal = new PerformanceLatch();
    equal.observeFrame(0); equal.observeFrame(0); equal.observeFrame(5_000);
    expect(equal.observedFrames).toBe(2);
  });

  it("does not treat time before the first active callback as part of its window", () => {
    const latch = new PerformanceLatch();
    latch.observeFrame(100_000);
    expect(latch.isLatched).toBe(false);
  });
});
