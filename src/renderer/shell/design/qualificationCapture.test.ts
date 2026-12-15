import { parseQualificationCaptureState, parseQualificationPerformanceState, qualificationProofClock, qualificationProofLocale, qualificationProofTimeZone } from "./qualificationCapture";

describe("qualificationCapture", () => {
  it("accepts only the complete closed deterministic tuple", () => {
    expect(parseQualificationCaptureState({
      theme: "open-house", scheme: "day", motion: "cinematic", scale: "100", textScale: "100", view: "today",
      layoutFixture: "canonical", contentFixture: "today-proof-v1", proofClockFixture: "proof-clock-v1", phaseMs: 18000
    })).toMatchObject({ theme: "open-house", reducedMotion: false, phaseMs: 18000, runMode: "capture" });
    expect(parseQualificationCaptureState({
      theme: "deep-space", scheme: "night", motion: "still", scale: "125", textScale: "100", view: "today",
      layoutFixture: "canonical", contentFixture: "today-proof-v1", proofClockFixture: "proof-clock-v1", phaseMs: 0
    })).toMatchObject({ theme: "deep-space", motionLevel: "still" });
    expect(qualificationProofClock().toISOString()).toBe("2026-08-31T16:00:00.000Z");
    expect(qualificationProofLocale).toBe("en-US");
    expect(qualificationProofTimeZone).toBe("America/New_York");
  });

  it("creates a live performance scene without accepting capture fixtures from the caller", () => {
    expect(parseQualificationPerformanceState({ theme: "deep-space", motion: "cinematic" })).toMatchObject({
      theme: "deep-space", motion: "cinematic", motionLevel: "cinematic", runMode: "performance"
    });
    expect(() => parseQualificationPerformanceState({ theme: "deep-space", motion: "cinematic", phaseMs: 0 })).toThrow(/performance state/i);
  });

  it("accepts every code-owned finite layout fixture", () => {
    for (const layoutFixture of ["canonical", "sparse", "compact", "resized", "edge-dense"] as const) {
      expect(parseQualificationCaptureState({
        theme: "open-house", scheme: "day", motion: "still", scale: "100", textScale: "100", view: "today",
        layoutFixture, contentFixture: "today-proof-v1", proofClockFixture: "proof-clock-v1", phaseMs: 0
      }).layoutFixture).toBe(layoutFixture);
    }
  });

  it("fails closed on unknown values, missing fields, and unknown keys", () => {
    expect(() => parseQualificationCaptureState({ theme: "unknown" })).toThrow(/invalid qualification capture state/i);
    expect(() => parseQualificationCaptureState({
      theme: "open-house", scheme: "day", motion: "still", scale: "100", textScale: "100", view: "today",
      layoutFixture: "canonical", contentFixture: "today-proof-v1", proofClockFixture: "proof-clock-v1", phaseMs: 0,
      extra: true
    })).toThrow(/invalid qualification capture state/i);
    expect(() => parseQualificationCaptureState({
      theme: "open-house", scheme: "day", motion: "still", scale: "100", textScale: "100", view: "home",
      layoutFixture: "canonical", contentFixture: "proof-v1", proofClockFixture: "proof-clock-v1", phaseMs: 0
    })).toThrow(/invalid qualification capture state/i);
    expect(() => parseQualificationCaptureState({
      theme: "open-house", scheme: "day", motion: "still", scale: "100", textScale: "100", view: "arrange",
      layoutFixture: "canonical", contentFixture: "today-proof-v1", proofClockFixture: "proof-clock-v1", phaseMs: 0
    })).toThrow(/invalid qualification capture state/i);
  });
});
