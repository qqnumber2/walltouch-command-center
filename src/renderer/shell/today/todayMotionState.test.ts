import { describe, expect, it } from "vitest";
import { todayMotionState } from "./todayMotionState";

describe("todayMotionState", () => {
  it.each([
    ["clear", "clear"],
    ["partly-cloudy", "partly-cloudy"],
    ["cloudy", "cloudy"],
    ["fog", "fog"],
    ["rain", "rain"],
    ["snow", "snow"],
    ["storm", "storm"],
    ["unknown", "static"],
    [null, "static"]
  ] as const)("maps normalized weather %s to bounded motion %s", (weather, weatherMotion) => {
    expect(todayMotionState({
      weather,
      spotify: { hasCurrentItem: false, playbackState: "stopped" },
      refresh: "idle"
    }).weatherMotion).toBe(weatherMotion);
  });

  it.each([
    ["playing", "playing"],
    ["paused", "paused"],
    ["stopped", "stopped"]
  ] as const)("maps real Spotify %s state without accepting audio data", (playbackState, mediaMotion) => {
    expect(todayMotionState({
      weather: "clear",
      spotify: { hasCurrentItem: true, playbackState },
      refresh: "idle"
    }).mediaMotion).toBe(mediaMotion);
  });

  it("never publishes playing motion without a real current item", () => {
    expect(todayMotionState({
      weather: "rain",
      spotify: { hasCurrentItem: false, playbackState: "playing" },
      refresh: "idle"
    })).toEqual({ ambientMotion: "drift", weatherMotion: "rain", mediaMotion: "static", refreshMotion: "idle" });
  });

  it("makes environmental and media loops static for Reduced Motion while retaining the short completion state", () => {
    expect(todayMotionState({
      weather: "snow",
      spotify: { hasCurrentItem: true, playbackState: "playing" },
      refresh: "complete",
      reducedMotion: true
    })).toEqual({ ambientMotion: "static", weatherMotion: "static", mediaMotion: "static", refreshMotion: "complete" });
  });

  it("makes every cue static when the environment is otherwise suppressed", () => {
    expect(todayMotionState({
      weather: "storm",
      spotify: { hasCurrentItem: true, playbackState: "playing" },
      refresh: "complete",
      suppressed: true
    })).toEqual({ ambientMotion: "static", weatherMotion: "static", mediaMotion: "static", refreshMotion: "static" });
  });
});
