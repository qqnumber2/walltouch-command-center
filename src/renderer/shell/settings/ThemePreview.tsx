import { useMemo, useRef, useSyncExternalStore, type CSSProperties } from "react";
import type { ColorScheme } from "../../../shared/contracts";
import { isConceptTheme, themeCatalog, type VisualThemeId } from "../../../shared/themeContracts";
import { SceneRuntime } from "../design/SceneRuntime";
import { hasAuthoredScenery, ThemeAmbientScenery } from "../design/ThemeAmbientScenery";
import { performanceLatch } from "../design/performanceLatch";
import { projectNormalizedRect } from "../design/protectedRegions";
import type { RuntimeThemePackage } from "../design/runtimeThemeComposition";
import type { ThemeAssetHandle, ThemeAssetSurface } from "../design/themeAssetLoader";
import { semanticPaletteRoles, themeDefinitions } from "../design/themeDefinitions";
import { cloneThemeSurfaceForPreview, PreviewBaseSurface } from "./PreviewThemeSurface";
import { Pressable } from "../../shared/interaction/Pressable";
import { CinematicThemeBackground, retryCinematicPlayback, useCinematicPlaybackFailed } from "../design/CinematicThemeBackground";
import { isLegacyCinematicTheme, shouldMountCinematicThemeBackground } from "../design/cinematicThemeAssets";

export interface ReadyThemePreviewPackage {
  readonly theme: VisualThemeId;
  readonly generation: number;
  readonly composition: RuntimeThemePackage;
  readonly handle: ThemeAssetHandle;
}

export interface ThemePreviewProps {
  readonly visualTheme: VisualThemeId;
  readonly colorScheme: ColorScheme;
  readonly motionLevel: "still" | "ambient" | "cinematic";
  readonly candidate?: ReadyThemePreviewPackage | null;
  readonly now?: Date;
  readonly reducedMotion?: boolean;
  readonly forcedColors?: boolean;
  readonly safeMode?: boolean;
  readonly performanceLatched?: boolean;
  readonly suspended?: boolean;
}

const syntheticFixture = Object.freeze({ eyebrow: "Saturday", title: "House overview", detail: "3 moments ahead", action: "Open calendar" });
const syntheticPreviewStage = Object.freeze({ width: 900, height: 1600 });

export function previewScheme(colorScheme: ColorScheme, now: Date): "day" | "night" {
  if (colorScheme !== "auto") return colorScheme;
  const hour = now.getHours();
  return hour >= 7 && hour < 19 ? "day" : "night";
}

function previewPackageFor(candidate: ReadyThemePreviewPackage | null | undefined, visualTheme: VisualThemeId): ReadyThemePreviewPackage | null {
  if (!candidate || candidate.theme !== visualTheme || candidate.handle.theme !== visualTheme || candidate.handle.released || candidate.composition.themeId !== visualTheme) return null;
  const declaredIds = [
    candidate.composition.layers.basePlate,
    candidate.composition.layers.header,
    candidate.composition.layers.frame,
    ...candidate.composition.layers.midground,
    ...candidate.composition.layers.foreground,
    ...candidate.composition.bindings.flatMap((binding) => binding.assetIds)
  ].filter((id): id is string => id !== null);
  const declared = new Set(declaredIds);
  const surfaceIds = candidate.handle.surfaces.map((surface) => surface.id);
  if (declared.size !== surfaceIds.length || new Set(surfaceIds).size !== surfaceIds.length) return null;
  if (surfaceIds.some((id) => !declared.has(id))) return null;
  return candidate;
}

export function ThemePreview({ visualTheme, colorScheme, motionLevel, candidate, now = new Date(), reducedMotion, forcedColors, safeMode, performanceLatched, suspended = false }: ThemePreviewProps) {
  const previewRef = useRef<HTMLElement>(null);
  const playbackFailed = useCinematicPlaybackFailed(visualTheme);
  const runtimeLatched = useSyncExternalStore((listener) => performanceLatch.subscribe(listener), () => performanceLatch.isLatched, () => false);
  const scheme = previewScheme(colorScheme, now);
  const definition = themeDefinitions.find((theme) => theme.id === visualTheme)!;
  const label = themeCatalog.find((theme) => theme.id === visualTheme)!.label;
  const palette = definition.palettes[scheme];
  const readyPackage = previewPackageFor(candidate, visualTheme);
  const previewSurfaces = useMemo(() => readyPackage?.handle.surfaces.map(cloneThemeSurfaceForPreview) ?? [], [readyPackage]);
  const surfaceById = useMemo(() => new Map(previewSurfaces.map((surface) => [surface.id, surface])), [previewSurfaces]);
  const baseSurface = readyPackage ? surfaceById.get(readyPackage.composition.layers.basePlate) : undefined;
  const surfaceBindings = useMemo(() => Object.fromEntries((readyPackage?.composition.bindings ?? []).map((binding) => [binding.recipeId, binding.assetIds.map((id) => surfaceById.get(id)).filter((surface): surface is ThemeAssetSurface => Boolean(surface))])), [readyPackage, surfaceById]);
  const recipeSweptBounds = useMemo(() => Object.fromEntries((readyPackage?.composition.bindings ?? []).map((binding) => [binding.recipeId, projectNormalizedRect(binding.corridor, syntheticPreviewStage)])), [readyPackage]);
  const style = Object.fromEntries(semanticPaletteRoles.map((role) => [`--wt-${role}`, palette[role]])) as CSSProperties;
  const prefersReducedMotion = reducedMotion ?? window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const usesForcedColors = forcedColors ?? window.matchMedia?.("(forced-colors: active)").matches ?? false;
  const inSafeMode = safeMode ?? new URLSearchParams(window.location.search).get("safe") === "1";
  const latched = performanceLatched ?? runtimeLatched;
  const cinematicBackdropRequested = shouldMountCinematicThemeBackground(visualTheme, motionLevel);
  const legacyCinematicBackdrop = isLegacyCinematicTheme(visualTheme);
  const cinematicBackdropMounted = Boolean(readyPackage && cinematicBackdropRequested && !usesForcedColors);
  const pauseDiagnostic = runtimeLatched ? performanceLatch.pauseDiagnostic : null;
  const videoSuppressed = prefersReducedMotion || usesForcedColors || inSafeMode || suspended || motionLevel === "still";
  const sceneSuppressed = videoSuppressed || latched;
  const suppressed = videoSuppressed || (!cinematicBackdropRequested && latched);
  const retryUnavailable = prefersReducedMotion || usesForcedColors || inSafeMode || suspended || motionLevel === "still" || performanceLatched === true;
  const retryMotion = (): void => {
    if (retryUnavailable) return;
    performanceLatch.retryMotion();
    previewRef.current?.focus({ preventScroll: true });
  };
  return (
    <>
    <section
      ref={previewRef}
      tabIndex={-1}
      className="theme-preview"
      data-testid="theme-preview"
      data-preview-theme={visualTheme}
      data-preview-scheme={scheme}
      data-preview-motion={motionLevel}
      data-preview-status={readyPackage ? "ready" : "unavailable"}
      data-preview-suppressed={suppressed}
      data-cinematic-backdrop-active={cinematicBackdropMounted ? "true" : undefined}
      aria-label={`Theme preview: ${label}`}
      style={style}
    >
      {readyPackage && baseSurface && !usesForcedColors && visualTheme !== "open-house" && visualTheme !== "gallery-two" && (!cinematicBackdropMounted || legacyCinematicBackdrop) && <PreviewBaseSurface surface={baseSurface} />}
      {cinematicBackdropMounted && <CinematicThemeBackground themeId={visualTheme} animated={!videoSuppressed} />}
      {readyPackage && !isConceptTheme(visualTheme) && !legacyCinematicBackdrop && visualTheme !== "living-canopy" && (hasAuthoredScenery(visualTheme)
        ? !usesForcedColors && <ThemeAmbientScenery theme={visualTheme} animated={!sceneSuppressed} />
        : <SceneRuntime theme={visualTheme} motionLevel={motionLevel} reducedMotion={prefersReducedMotion} forcedColors={usesForcedColors} safeMode={inSafeMode} performanceLatched={latched} fixedTestSchedules surfaceBindings={surfaceBindings} protectedGeometryReady recipeSweptBounds={recipeSweptBounds} />)}
      {!readyPackage && <p className="theme-preview-unavailable">Preview artwork is loading.</p>}
      <div className="theme-preview-card">
        <span>{syntheticFixture.eyebrow}</span>
        <strong>{syntheticFixture.title}</strong>
        <small>{syntheticFixture.detail}</small>
        <button type="button" tabIndex={-1} aria-hidden="true">{syntheticFixture.action}</button>
      </div>
    </section>
    {cinematicBackdropMounted && playbackFailed && <div className="theme-motion-recovery" role="status"><p>Cinematic playback could not start. The original artwork is still available.</p><Pressable type="button" className="secondary-button" disabled={videoSuppressed} onClick={() => retryCinematicPlayback(visualTheme)}>Retry cinematic playback</Pressable></div>}
    {latched && !cinematicBackdropRequested && <div className="theme-motion-recovery">
      <p role="status">Motion paused to keep WallTouch responsive. {retryUnavailable
        ? "Motion is also disabled by the current motion, accessibility, or recovery settings."
        : "Try again when the app has settled. It will pause again if performance drops."}</p>
      <Pressable type="button" className="secondary-button" disabled={retryUnavailable} onClick={retryMotion}>Retry motion</Pressable>
      {pauseDiagnostic && <p className="theme-motion-diagnostic">
        {pauseDiagnostic.source}: {pauseDiagnostic.callbackCount} animation callbacks in {pauseDiagnostic.windowMs / 1_000} seconds.
        {pauseDiagnostic.longestGapMs !== null && <> Longest delay: {Math.round(pauseDiagnostic.longestGapMs)} ms.</>}
        {" "}Callback timing, not displayed frame rate.
      </p>}
    </div>}
    </>
  );
}
