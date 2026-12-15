import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { VisualThemeId } from "../../../shared/themeContracts";
import { performanceLatch } from "./performanceLatch";
import { startScenePerformanceSampling } from "./scenePerformanceSampling";
import { resolveProtectedUnion, type ProtectedConflict, type Rect } from "./protectedRegions";
import { fixedTestSchedule, occasionalSchedule, scenePlansForTheme, type SceneInstance, type SceneKeyframe, type SceneMotionLevel } from "./scenePlans";
import { RetainedThemeSurface } from "./ThemeSurfaceLayer";
import type { ThemeAssetSurface } from "./themeAssetLoader";

const rendererProcessSeed = Math.floor(Math.random() * Number.MAX_SAFE_INTEGER);

export interface SceneAnimation { cancel(): void; }
export interface SceneRuntimeDriver {
  readonly animate: (instance: SceneInstance, initialPhaseMs: number, element?: HTMLElement, keyframes?: readonly SceneKeyframe[]) => SceneAnimation;
  readonly setTimeout: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  readonly clearTimeout: (timer: ReturnType<typeof setTimeout>) => void;
  readonly requestFrame: (callback: (time: number) => void) => number;
  readonly cancelFrame: (frame: number) => void;
  readonly visibilityState: () => DocumentVisibilityState;
  readonly devicePixelRatio: () => number;
}

const browserDriver: SceneRuntimeDriver = {
  animate: (instance, initialPhaseMs, element, keyframes = instance.keyframes) => {
    const animation = element?.animate?.(Array.from(keyframes) as unknown as Keyframe[], { duration: instance.removeAfterDuration ? instance.durationMs : instance.repeatMs, iterations: instance.removeAfterDuration ? 1 : Infinity, direction: "normal", easing: instance.easing, fill: instance.removeAfterDuration ? "none" : "both" });
    if (animation) animation.currentTime = initialPhaseMs;
    return { cancel: () => animation?.cancel() };
  },
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (timer) => globalThis.clearTimeout(timer),
  requestFrame: (callback) => typeof window.requestAnimationFrame === "function" ? window.requestAnimationFrame(callback) : 0,
  cancelFrame: (frame) => { if (frame && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(frame); },
  visibilityState: () => typeof document === "undefined" ? "visible" : document.visibilityState,
  devicePixelRatio: () => typeof window === "undefined" ? 1 : window.devicePixelRatio || 1
};

export function resolveSceneKeyframes(instance: SceneInstance, dpr: number, motionLevel: SceneMotionLevel = "cinematic"): readonly SceneKeyframe[] { if (!Number.isFinite(dpr) || dpr <= 0) throw new Error("DPR must be positive"); const physical = instance.recipeId === "deep-sea-current" && motionLevel === "ambient" ? instance.keyframes.map((frame) => ({ ...frame, transform: frame.transform?.replace(/6px/g, "3px") })) : instance.keyframes; return physical.map((frame) => ({ ...frame, transform: frame.transform?.replace(/(-?\d+(?:\.\d+)?)px/g, (_match, pixels: string) => `${Number(pixels) / dpr}px`) })); }

export interface SceneRuntimeProps {
  readonly theme: VisualThemeId;
  readonly motionLevel: SceneMotionLevel;
  readonly reducedMotion?: boolean;
  readonly forcedColors?: boolean;
  readonly safeMode?: boolean;
  readonly suspended?: boolean;
  readonly documentVisible?: boolean;
  readonly performanceLatched?: boolean;
  readonly driver?: SceneRuntimeDriver;
  readonly processSeed?: number;
  readonly fixedTestSchedules?: boolean;
  readonly fixedPhaseMs?: number;
  readonly layoutVersion?: number;
  readonly surfaceBindings?: Readonly<Record<string, readonly ThemeAssetSurface[]>>;
  readonly protectedGeometryReady?: boolean;
  readonly protectedRegions?: readonly Rect[];
  readonly recipeSweptBounds?: Readonly<Record<string, Rect>>;
  readonly qualificationDiagnosticsEnabled?: boolean;
}

export function SceneRuntime({ theme, motionLevel, reducedMotion = false, forcedColors = false, safeMode = false, suspended = false, documentVisible, performanceLatched = false, driver = browserDriver, processSeed = rendererProcessSeed, fixedTestSchedules = false, fixedPhaseMs, layoutVersion = 0, surfaceBindings = {}, protectedGeometryReady = false, protectedRegions = [], recipeSweptBounds = {}, qualificationDiagnosticsEnabled = false }: SceneRuntimeProps) {
  const [observedVisibility, setObservedVisibility] = useState(() => driver.visibilityState() !== "hidden");
  const latched = useSyncExternalStore((listener) => performanceLatch.subscribe(listener), () => performanceLatch.isLatched, () => false);
  useEffect(() => { if (documentVisible !== undefined) return; const update = () => setObservedVisibility(driver.visibilityState() !== "hidden"); document.addEventListener("visibilitychange", update); return () => document.removeEventListener("visibilitychange", update); }, [documentVisible, driver]);
  const visible = documentVisible ?? observedVisibility;
  const suppressed = reducedMotion || forcedColors || safeMode || suspended || !visible || performanceLatched || latched || motionLevel === "still";
  useEffect(() => { if (suppressed) performanceLatch.clearRollingSamples(); }, [suppressed]);
  if (suppressed || !protectedGeometryReady) return <StaticScene theme={theme} surfaceBindings={surfaceBindings} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} fixedPhaseMs={fixedPhaseMs} />;
  return <ActiveScene key={`${theme}:${motionLevel}:${layoutVersion}:${fixedPhaseMs ?? "live"}`} theme={theme} motionLevel={motionLevel} driver={driver} processSeed={processSeed} fixedTestSchedules={fixedTestSchedules} fixedPhaseMs={fixedPhaseMs} surfaceBindings={surfaceBindings} protectedRegions={protectedRegions} recipeSweptBounds={recipeSweptBounds} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} />;
}

function phaseFor(instance: SceneInstance, fixedPhaseMs: number | undefined): number {
  return fixedPhaseMs === undefined ? instance.phase * instance.repeatMs : fixedPhaseMs % instance.repeatMs;
}

function boundSurfaceFor(instance: SceneInstance, instances: readonly SceneInstance[], surfaceBindings: Readonly<Record<string, readonly ThemeAssetSurface[]>>): ThemeAssetSurface | undefined {
  const recipeInstances = instances.filter((candidate) => candidate.recipeId === instance.recipeId);
  const index = recipeInstances.findIndex((candidate) => candidate.id === instance.id);
  return surfaceBindings[instance.recipeId]?.[index];
}

function StaticScene({ theme, surfaceBindings = {}, qualificationDiagnosticsEnabled, fixedPhaseMs }: Pick<SceneRuntimeProps, "theme" | "surfaceBindings" | "qualificationDiagnosticsEnabled" | "fixedPhaseMs">) {
  const instances = scenePlansForTheme(theme).instances("cinematic");
  return <div aria-hidden="true" data-scene-runtime="true" data-fixed-scene-phase={fixedPhaseMs} style={{ pointerEvents: "none" }}>
    {instances.map((instance) => {
      const surface = boundSurfaceFor(instance, instances, surfaceBindings);
      // Keep the authored layout selectors when motion is disabled or paused.
      return surface && <span key={instance.id} data-scene-id={instance.id} data-scene-recipe={instance.recipeId} data-scene-static="true" aria-hidden="true" tabIndex={-1}><RetainedThemeSurface surface={surface} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} /></span>;
    })}
  </div>;
}

function maskStyle(mask: readonly Rect[], dpr: number): CSSProperties {
  const layers = mask.map(() => "linear-gradient(#000 0 0)").join(", ");
  const positions = mask.map((piece) => `${piece.x / dpr}px ${piece.y / dpr}px`).join(", ");
  const sizes = mask.map((piece) => `${piece.width / dpr}px ${piece.height / dpr}px`).join(", ");
  return { position: "absolute", inset: 0, pointerEvents: "none", maskImage: layers, maskPosition: positions, maskSize: sizes, maskRepeat: "no-repeat", WebkitMaskImage: layers, WebkitMaskPosition: positions, WebkitMaskSize: sizes, WebkitMaskRepeat: "no-repeat" };
}

function ActiveScene({ theme, motionLevel, driver, processSeed, fixedTestSchedules, fixedPhaseMs, surfaceBindings = {}, protectedRegions = [], recipeSweptBounds = {}, qualificationDiagnosticsEnabled = false }: Pick<SceneRuntimeProps, "theme" | "motionLevel" | "processSeed" | "fixedTestSchedules" | "fixedPhaseMs" | "surfaceBindings" | "protectedRegions" | "recipeSweptBounds" | "qualificationDiagnosticsEnabled"> & { readonly driver: SceneRuntimeDriver }) {
  const { renderInstances, enabled } = useMemo(() => {
    const plan = scenePlansForTheme(theme);
    const enabled = new Set(plan.instances(motionLevel).map((instance) => instance.id));
    const all = plan.instances("cinematic").map((instance) => instance.schedule ? { ...instance, schedule: fixedTestSchedules ? fixedTestSchedule(theme, instance.recipeId, instance.durationMs) : occasionalSchedule(theme, instance.recipeId, processSeed ?? rendererProcessSeed, instance.durationMs) } : instance);
    return { renderInstances: all, enabled };
  }, [fixedTestSchedules, motionLevel, processSeed, theme]);
  const protectionByRecipe = useMemo(() => {
    const enabledRecipes = new Set(renderInstances.filter((instance) => enabled.has(instance.id)).map((instance) => instance.recipeId));
    const decisions = new Map<string, ProtectedConflict>();
    for (const recipeId of enabledRecipes) {
      const bounds = recipeSweptBounds[recipeId];
      if (bounds) decisions.set(recipeId, resolveProtectedUnion(bounds, protectedRegions, recipeId));
    }
    return decisions;
  }, [enabled, renderInstances, protectedRegions, recipeSweptBounds]);
  useEffect(() => startScenePerformanceSampling(driver), [driver]);
  if (performanceLatch.isLatched) return <div aria-hidden="true" data-scene-runtime="true" style={{ pointerEvents: "none" }} />;
  return <div aria-hidden="true" data-scene-runtime="true" data-scene-schedule-mode={fixedTestSchedules ? "fixed" : "live"} data-fixed-scene-phase={fixedPhaseMs} style={{ pointerEvents: "none" }}>
    {renderInstances.map((instance) => {
      const surface = boundSurfaceFor(instance, renderInstances, surfaceBindings);
      const protection = protectionByRecipe.get(instance.recipeId);
      const animationEnabled = enabled.has(instance.id) && protection?.action !== "disable-recipe";
      // An interrupted occasional passage starts a fresh idle schedule when it
      // becomes safe again; unrelated sprites retain their existing timelines.
      return <SceneSprite key={`${instance.id}:${animationEnabled}`} instance={instance} animationEnabled={animationEnabled} protection={protection} surface={surface} driver={driver} motionLevel={motionLevel} fixedPhaseMs={fixedPhaseMs} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} />;
    })}
  </div>;
}

function SceneSprite({ instance, animationEnabled, protection, surface, driver, motionLevel, fixedPhaseMs, qualificationDiagnosticsEnabled }: {
  instance: SceneInstance; animationEnabled: boolean; protection?: ProtectedConflict; surface?: ThemeAssetSurface; driver: SceneRuntimeDriver; motionLevel: SceneMotionLevel; fixedPhaseMs?: number; qualificationDiagnosticsEnabled: boolean;
}) {
  const element = useRef<HTMLSpanElement>(null);
  const fixedOccasionalActive = fixedPhaseMs !== undefined && !!instance.schedule && fixedPhaseMs >= instance.schedule.firstMs && fixedPhaseMs < instance.schedule.firstMs + instance.durationMs;
  const [occasionalActive, setOccasionalActive] = useState(fixedOccasionalActive);
  useEffect(() => {
    if (!animationEnabled) return;
    let animation: SceneAnimation | undefined;
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const start = () => { animation = driver.animate(instance, phaseFor(instance, fixedPhaseMs), element.current ?? undefined, resolveSceneKeyframes(instance, driver.devicePixelRatio(), motionLevel)); };
    const schedule = (delayMs: number, intervalIndex: number) => {
      const timer = driver.setTimeout(() => {
        timers.delete(timer);
        setOccasionalActive(true);
        start();
        const remove = driver.setTimeout(() => { timers.delete(remove); animation?.cancel(); animation = undefined; setOccasionalActive(false); }, instance.durationMs);
        timers.add(remove);
        const intervals = instance.schedule?.intervalsMs ?? [];
        if (intervals.length) schedule(intervals[intervalIndex % intervals.length], intervalIndex + 1);
      }, delayMs);
      timers.add(timer);
    };
    if (!instance.schedule || fixedOccasionalActive) start();
    else if (fixedPhaseMs === undefined) schedule(instance.schedule.firstMs, 0);
    return () => { animation?.cancel(); for (const timer of timers) driver.clearTimeout(timer); };
  }, [animationEnabled, driver, fixedOccasionalActive, fixedPhaseMs, instance, motionLevel]);
  const visible = !animationEnabled || !instance.schedule || occasionalActive;
  const masked = protection?.action === "mask" && protection.mask;
  // Keep one stable element across mask changes so its timeline is not replaced.
  return <span data-scene-protection={masked ? "masked" : undefined} aria-hidden="true" tabIndex={-1} style={masked ? maskStyle(masked, driver.devicePixelRatio()) : { display: "contents", pointerEvents: "none" }}>
    <span ref={element} data-testid="scene-instance" data-scene-id={instance.id} data-scene-recipe={instance.recipeId} data-scene-animation={animationEnabled ? "animated" : "static"} data-scene-occasional={animationEnabled && instance.schedule ? occasionalActive ? "active" : "idle" : "none"} aria-hidden="true" tabIndex={-1} style={{ position: "absolute", pointerEvents: "none", visibility: visible ? "visible" : "hidden" }}>{surface && <RetainedThemeSurface surface={surface} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} />}</span>
  </span>;
}
