import { z } from "zod";
import { visualThemeIdSchema } from "../../../shared/themeContracts";
import { qualificationLayoutFixtureIds } from "../../../shared/homeLayout";
import { todayProofSnapshot } from "../today/TodayProofFixture";
import qualificationPhotoUrl from "../../assets/themes/nature/base.webp";

export function qualificationProofClock(): Date {
  return new Date("2026-08-31T16:00:00.000Z");
}

export function qualificationPhotoAssetUrl(): string {
  return qualificationPhotoUrl;
}
export const qualificationProofLocale = "en-US";
export const qualificationProofTimeZone = "America/New_York";
export const qualificationProofClockFixture = "proof-clock-v1" as const;
export function qualificationTodaySnapshot() {
  return todayProofSnapshot;
}

type FixtureCandidate = { readonly contentFixture?: string } | null | undefined;

export function isTodayProofFixture(state: FixtureCandidate): boolean {
  return state?.contentFixture === "today-proof-v1";
}

export function qualificationContentFixture(state: FixtureCandidate): QualificationCaptureState["contentFixture"] | undefined {
  return isTodayProofFixture(state) ? "today-proof-v1" : undefined;
}

const captureStateSchema = z.strictObject({
  runMode: z.literal("capture").default("capture"),
  theme: visualThemeIdSchema,
  scheme: z.enum(["day", "night"]),
  motion: z.enum(["still", "ambient", "cinematic", "reduced-motion"]),
  scale: z.enum(["100", "125", "150"]),
  textScale: z.enum(["100", "200"]),
  view: z.enum(["today", "arrange"]).refine((view) => view === "today", { message: "Qualification capture is Today-only" }),
  layoutFixture: z.enum(qualificationLayoutFixtureIds),
  contentFixture: z.literal("today-proof-v1"),
  proofClockFixture: z.literal(qualificationProofClockFixture),
  phaseMs: z.number().int().min(0).max(120_000)
});

const performanceStateSchema = z.strictObject({
  theme: visualThemeIdSchema,
  motion: z.enum(["still", "ambient", "cinematic"])
});

export type QualificationCaptureState = Omit<z.infer<typeof captureStateSchema>, "runMode" | "view"> & {
  readonly runMode: "capture" | "performance";
  readonly view: "today" | "arrange";
  readonly motionLevel: "still" | "ambient" | "cinematic";
  readonly reducedMotion: boolean;
};

export function parseQualificationCaptureState(candidate: unknown): QualificationCaptureState {
  const parsed = captureStateSchema.safeParse(candidate);
  if (!parsed.success) throw new Error(`Invalid qualification capture state: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`);
  return Object.freeze({
    ...parsed.data,
    motionLevel: parsed.data.motion === "reduced-motion" ? "cinematic" : parsed.data.motion,
    reducedMotion: parsed.data.motion === "reduced-motion"
  });
}

export function parseQualificationPerformanceState(candidate: unknown): QualificationCaptureState {
  const parsed = performanceStateSchema.safeParse(candidate);
  if (!parsed.success) throw new Error(`Invalid qualification performance state: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`);
  return Object.freeze({
    runMode: "performance" as const,
    theme: parsed.data.theme,
    scheme: "day" as const,
    motion: parsed.data.motion,
    motionLevel: parsed.data.motion,
    reducedMotion: false,
    scale: "100" as const,
    textScale: "100" as const,
    view: "today" as const,
    layoutFixture: "canonical" as const,
    contentFixture: "today-proof-v1" as const,
    proofClockFixture: qualificationProofClockFixture,
    phaseMs: 0
  });
}

export async function afterTwoAnimationFrames(): Promise<void> {
  await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}
