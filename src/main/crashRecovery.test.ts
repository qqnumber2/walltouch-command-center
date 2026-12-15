import { afterShellCrash, afterStableRun, canMarkShellStable, crashStateSchema, defaultCrashState } from "./crashRecovery";

describe("shell crash recovery", () => {
  it("permits two bounded reloads and enters safe mode on the third crash", () => {
    const one = afterShellCrash(defaultCrashState, new Date("2026-08-27T12:00:00Z"));
    const two = afterShellCrash(one, new Date("2026-08-27T12:00:01Z"));
    const three = afterShellCrash(two, new Date("2026-08-27T12:00:02Z"));
    expect(one.safeMode).toBe(false);
    expect(two.safeMode).toBe(false);
    expect(three).toMatchObject({ consecutiveShellCrashes: 3, safeMode: true });
  });

  it("clears the marker only after a stable run", () => {
    expect(afterStableRun()).toEqual(defaultCrashState);
  });

  it("does not clear recovery state after a safe-mode boot or an intervening crash", () => {
    expect(canMarkShellStable(true, 0, 0)).toBe(false);
    expect(canMarkShellStable(false, 0, 1)).toBe(false);
    expect(canMarkShellStable(false, 0, 0)).toBe(true);
  });

  it("rejects malformed and unbounded persisted crash timestamps", () => {
    expect(crashStateSchema.safeParse({ ...defaultCrashState, lastCrashAt: "yesterday" }).success).toBe(false);
    expect(crashStateSchema.safeParse({
      ...defaultCrashState,
      lastCrashAt: `2026-08-30T00:00:00.${"0".repeat(1_000)}Z`
    }).success).toBe(false);
  });
});
