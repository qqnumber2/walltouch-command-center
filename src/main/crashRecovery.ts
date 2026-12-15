import { z } from "zod";

export const crashStateSchema = z.strictObject({
  version: z.literal(1),
  consecutiveShellCrashes: z.number().int().min(0).max(1000),
  lastCrashAt: z.string().max(35).datetime({ offset: true }).nullable(),
  safeMode: z.boolean()
});

export type CrashState = z.infer<typeof crashStateSchema>;

export const defaultCrashState: CrashState = {
  version: 1,
  consecutiveShellCrashes: 0,
  lastCrashAt: null,
  safeMode: false
};

export function afterShellCrash(previous: CrashState, now = new Date()): CrashState {
  const consecutiveShellCrashes = previous.consecutiveShellCrashes + 1;
  return {
    version: 1,
    consecutiveShellCrashes,
    lastCrashAt: now.toISOString(),
    safeMode: consecutiveShellCrashes >= 3
  };
}

export function afterStableRun(): CrashState {
  return { ...defaultCrashState };
}

export function canMarkShellStable(startedInSafeMode: boolean, crashGenerationAtStart: number, currentCrashGeneration: number): boolean {
  return !startedInSafeMode && crashGenerationAtStart === currentCrashGeneration;
}
