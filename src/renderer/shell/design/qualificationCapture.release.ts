import type { VisualThemeId } from "../../../shared/themeContracts";
import type { QualificationLayoutFixtureId } from "../../../shared/homeLayout";

export interface QualificationCaptureState {
  readonly runMode: "capture" | "performance";
  readonly theme: VisualThemeId;
  readonly scheme: "day" | "night";
  readonly motion: "still" | "ambient" | "cinematic" | "reduced-motion";
  readonly motionLevel: "still" | "ambient" | "cinematic";
  readonly reducedMotion: boolean;
  readonly scale: "100" | "125" | "150";
  readonly textScale: "100" | "200";
  readonly view: "home" | "arrange";
  readonly layoutFixture: QualificationLayoutFixtureId;
  readonly contentFixture: "proof-v1";
  readonly proofClockFixture: "proof-clock-v1";
  readonly phaseMs: number;
}

export function qualificationProofClock(): undefined {
  return undefined;
}

export function qualificationPhotoAssetUrl(): undefined {
  return undefined;
}

export function qualificationTodaySnapshot(): undefined {
  return undefined;
}

type FixtureCandidate = { readonly contentFixture?: string } | null | undefined;

export function isTodayProofFixture(_state: FixtureCandidate): boolean {
  void _state;
  return false;
}

export function qualificationContentFixture(_state: FixtureCandidate): undefined {
  void _state;
  return undefined;
}

export function parseQualificationCaptureState(): QualificationCaptureState {
  throw new Error("Capture controls are unavailable in this build profile");
}

export function parseQualificationPerformanceState(): QualificationCaptureState {
  throw new Error("Performance controls are unavailable in this build profile");
}

export async function afterTwoAnimationFrames(): Promise<void> {
  throw new Error("Capture controls are unavailable in this build profile");
}
