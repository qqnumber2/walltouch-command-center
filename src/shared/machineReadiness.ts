import { z } from "zod";

export const machineErrorCodes = [
  "os-query-failed",
  "edge-signature-query-failed",
  "winget-query-failed",
  "user-query-failed",
  "ac-sleep-query-failed",
  "defender-query-failed",
  "firewall-query-failed",
  "secure-boot-query-failed",
  "bitlocker-query-failed",
  "windows-hello-query-failed",
  "display-query-failed",
  "touch-query-failed",
  "display-scale-query-failed"
] as const;

const nullableBoolean = z.boolean().nullable();

export const machineReadinessSchema = z.strictObject({
  version: z.literal(1),
  os: z.strictObject({
    caption: z.string().trim().min(1).max(120).nullable(),
    build: z.string().regex(/^\d{1,10}$/).nullable(),
    architecture: z.enum(["x64", "x86", "arm64", "unknown"]),
    isWindows11Pro: nullableBoolean
  }),
  edge: z.strictObject({
    installed: z.boolean(),
    pathKind: z.enum(["programFilesX86", "programFiles", "none"]),
    publisherVerified: z.boolean()
  }),
  wingetAvailable: z.boolean(),
  sleepDisabledOnAc: nullableBoolean,
  user: z.strictObject({
    isAdministrator: nullableBoolean
  }),
  security: z.strictObject({
    defenderRealtime: nullableBoolean,
    firewallEnabled: nullableBoolean,
    secureBoot: nullableBoolean,
    bitLocker: z.enum(["on", "off", "unknown"]),
    windowsHelloConfigured: nullableBoolean
  }),
  display: z.strictObject({
    width: z.number().int().positive().nullable(),
    height: z.number().int().positive().nullable(),
    portrait: nullableBoolean,
    touchDetected: nullableBoolean,
    scalePercent: z.number().int().min(100).max(500).nullable(),
    primary: nullableBoolean,
    targetDisplayIsPrimary: nullableBoolean,
    displayCount: z.number().int().min(1).max(32).nullable()
  }),
  errors: z.array(z.enum(machineErrorCodes)).max(machineErrorCodes.length)
});

export type MachineReadiness = z.infer<typeof machineReadinessSchema>;
