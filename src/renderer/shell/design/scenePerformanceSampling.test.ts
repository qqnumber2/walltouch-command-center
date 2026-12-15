import { afterEach, describe, expect, it, vi } from "vitest";
import { performanceLatch } from "./performanceLatch";
import { startScenePerformanceSampling } from "./scenePerformanceSampling";

afterEach(() => { vi.restoreAllMocks(); performanceLatch.resetForDiagnostics(); });

function setup(focused = true) {
  const focus = vi.spyOn(document, "hasFocus").mockReturnValue(focused);
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const frames = new Map<number, FrameRequestCallback>();
  let id = 0;
  const dispose = startScenePerformanceSampling({
    requestFrame: callback => { frames.set(++id, callback); return id; },
    cancelFrame: frame => { frames.delete(frame); }
  });
  const frame = (time: number): void => {
    const entry = frames.entries().next().value;
    expect(entry, "An active window must have a pending sample").toBeDefined();
    frames.delete(entry![0]); entry![1](time);
  };
  return { focus, visibility, frames, dispose, frame };
}

describe("scene performance sampling", () => {
  it("gives a retained sampler a fresh settling period when the route changes", () => {
    performanceLatch.selectScene("settings:colorful");
    const probe = setup();
    try {
      probe.frame(0);
      for (let time = 2_000; time <= 8_000; time += 16) probe.frame(time);
      performanceLatch.selectScene("calendar:colorful");
      probe.frame(8_100);
      expect(performanceLatch.observedFrames).toBe(0);
      probe.frame(10_099);
      expect(performanceLatch.observedFrames).toBe(0);
      probe.frame(10_100);
      expect(performanceLatch.observedFrames).toBe(1);
      // The new scene still has to meet the unchanged five-second guard.
      probe.frame(15_100);
      expect(performanceLatch.isLatched).toBe(true);
    } finally { probe.dispose(); }
  });

  it("does not restart settling when the same scene is selected again", () => {
    performanceLatch.selectScene("settings:colorful");
    const probe = setup();
    try {
      probe.frame(0);
      probe.frame(2_000);
      performanceLatch.selectScene("settings:colorful");
      probe.frame(7_000);
      expect(performanceLatch.isLatched).toBe(true);
    } finally { probe.dispose(); }
  });

  it("excludes launch stalls before assessing settled animation delivery", () => {
    const probe = setup();
    try {
      probe.frame(0); probe.frame(900); probe.frame(1_900);
      for (let time = 2_000; time <= 8_000; time += 16) probe.frame(time);
      expect(performanceLatch.isLatched).toBe(false);
      expect(performanceLatch.observedFrames).toBe(300);
    } finally { probe.dispose(); }
  });

  it("ignores time in another app even when Electron keeps page visibility visible", () => {
    const probe = setup();
    try {
      probe.frame(0);
      probe.focus.mockReturnValue(false);
      window.dispatchEvent(new Event("blur"));
      expect(probe.frames.size).toBe(0);
      probe.focus.mockReturnValue(true);
      window.dispatchEvent(new Event("focus"));
      probe.frame(60_000);
      expect(performanceLatch.isLatched).toBe(false);
      for (let n = 1; n <= 320; n++) probe.frame(60_000 + n * 16);
      expect(performanceLatch.isLatched).toBe(false);
    } finally { probe.dispose(); }
  });

  it("waits for foreground before beginning a sample", () => {
    const probe = setup(false);
    try {
      expect(probe.frames.size).toBe(0);
      probe.focus.mockReturnValue(true);
      window.dispatchEvent(new Event("focus"));
      probe.frame(90_000);
      expect(performanceLatch.isLatched).toBe(false);
    } finally { probe.dispose(); }
  });

  it("still pauses sustained foreground slowness and does not undo that pause on focus", () => {
    const probe = setup();
    try {
      probe.frame(0); probe.frame(2000); probe.frame(7000);
      expect(performanceLatch.isLatched).toBe(true);
      expect(probe.frames.size).toBe(0);
      window.dispatchEvent(new Event("focus"));
      expect(probe.frames.size).toBe(0);
      expect(performanceLatch.isLatched).toBe(true);
    } finally { probe.dispose(); }
  });

  it("cancels samples while hidden and removes lifecycle listeners on disposal", () => {
    const probe = setup();
    probe.visibility.mockReturnValue("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    expect(probe.frames.size).toBe(0);
    probe.dispose();
    probe.visibility.mockReturnValue("visible");
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("focus"));
    expect(probe.frames.size).toBe(0);
  });
});
