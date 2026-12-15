import { describe, expect, it, vi } from "vitest";
import { installQualificationAudioMetrics } from "./qualificationAudioMetrics";

describe("qualification audio metrics", () => {
  it("publishes only the current live audio-node count and removes the surface on cleanup", () => {
    const liveNodeCount = vi.fn(() => 3);

    const cleanup = installQualificationAudioMetrics({ liveNodeCount });

    expect(window.wallTouchQualificationAudioMetrics).toBeDefined();
    expect(Object.keys(window.wallTouchQualificationAudioMetrics!)).toEqual(["sample"]);
    expect(window.wallTouchQualificationAudioMetrics!.sample()).toEqual({ liveAudioNodeCount: 3 });
    expect(liveNodeCount).toHaveBeenCalledOnce();

    cleanup();
    expect(window.wallTouchQualificationAudioMetrics).toBeUndefined();
  });

  it("does not remove a replacement owner during stale cleanup", () => {
    const firstCleanup = installQualificationAudioMetrics({ liveNodeCount: () => 1 });
    const secondCleanup = installQualificationAudioMetrics({ liveNodeCount: () => 2 });

    firstCleanup();
    expect(window.wallTouchQualificationAudioMetrics!.sample()).toEqual({ liveAudioNodeCount: 2 });

    secondCleanup();
    expect(window.wallTouchQualificationAudioMetrics).toBeUndefined();
  });
});
