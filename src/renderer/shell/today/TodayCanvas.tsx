import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type JSX } from "react";
import type { ModuleId, RecipeImageResult, WallTouchSnapshot } from "../../../shared/contracts";
import type { HueCommand } from "../../../shared/hue";
import type { VisualThemeId } from "../../../shared/themeContracts";
import type { HomeCalendarTarget, HomeTasksMode } from "../../../shared/homeWidgets";
import { performanceLatch } from "../design/performanceLatch";
import { startScenePerformanceSampling } from "../design/scenePerformanceSampling";
import { todayCompositionRegistry } from "./compositions/compositionRegistry";
import { createTodayInteractions } from "./TodayInteractions";
import { buildTodayViewModel } from "./TodayViewModel";
import { todayMotionState } from "./todayMotionState";
import { TodaySpotifyMiniPlayer } from "./TodaySpotifyMiniPlayer";
import { HomeWidgets } from "../home/HomeWidgets";
import { WeatherDetails } from "../weather/WeatherDetails";
import { isConceptTheme, isWorldTheme } from "../../../shared/themeContracts";
import { ConceptRuntimeContext } from "./compositions/concepts/ConceptRuntimeContext";
import { CinematicThemeBackground } from "../design/CinematicThemeBackground";
import { HomeSpotifyDialog } from "./HomeSpotifyDialog";

export interface TodayCanvasProps {
  readonly visualTheme: VisualThemeId;
  readonly now: Date;
  readonly snapshot: WallTouchSnapshot;
  readonly motionLevel?: "still" | "ambient" | "cinematic";
  readonly cinematicFixedPhaseMs?: number | undefined;
  readonly reducedMotion?: boolean;
  readonly forcedColors?: boolean;
  readonly safeMode?: boolean;
  readonly suspended?: boolean;
  readonly photoAssetOverride?: string;
  readonly recipeImage?: RecipeImageResult | null;
  readonly onNavigate: (id: ModuleId) => void | Promise<void>;
  readonly onSelectHeadline: (newsItemId: string) => void | Promise<void>;
  readonly onSelectCalendarItem?: (calendarItemId: string) => void | Promise<void>;
  readonly onOpenCalendar?: (target: HomeCalendarTarget) => void | Promise<void>;
  readonly onSelectTaskItem?: (taskItemId: string) => void | Promise<void>;
  readonly onOpenTasks?: (mode: HomeTasksMode, id?: string) => void | Promise<void>;
  readonly onSelectRecipeItem?: (recipeId: string) => void | Promise<void>;
  readonly onSelectReminderItem?: (reminderId: string) => void | Promise<void>;
  readonly onToggleTask?: (taskItemId: string) => void | Promise<void>;
  readonly onHueCommand?: (command: HueCommand) => Promise<void>;
  readonly onOpenHueSettings?: () => void;
  readonly onOpenSpotify?: (section?: "search" | "queue" | "library" | "devices") => void | Promise<void>;
  readonly onRefreshSpotify?: () => Promise<void>;
  readonly onRefreshWeather?: () => Promise<void>;
  readonly onSpotifyCommand?: (command: import("../../../shared/spotify").SpotifyCommand) => Promise<void>;
  readonly onSpotifySurface?: (surface: import("../../../shared/spotify").SpotifySurface) => Promise<void> | void;
}

const subscribePerformanceLatch = (listener: () => void): (() => void) => performanceLatch.subscribe(listener);
const readPerformanceLatch = (): boolean => performanceLatch.isLatched;
const readServerPerformanceLatch = (): boolean => false;

export function TodayCanvas({ visualTheme, now, snapshot, motionLevel = "ambient", cinematicFixedPhaseMs, reducedMotion = false, forcedColors: forcedColorsOverride, safeMode = false, suspended = false, photoAssetOverride, recipeImage, onNavigate, onSelectHeadline, onSelectCalendarItem, onOpenCalendar, onSelectTaskItem, onOpenTasks, onSelectRecipeItem, onSelectReminderItem, onToggleTask, onHueCommand, onOpenHueSettings, onOpenSpotify, onRefreshSpotify, onRefreshWeather, onSpotifyCommand, onSpotifySurface }: TodayCanvasProps): JSX.Element {
  const forcedColors = forcedColorsOverride ?? window.matchMedia?.("(forced-colors: active)").matches ?? false;
  const [documentVisible, setDocumentVisible] = useState(() => document.visibilityState !== "hidden");
  const [refreshCue, setRefreshCue] = useState<"idle" | "complete">("idle");
  const [weatherOpen, setWeatherOpen] = useState(false);
  const [spotifyOpen, setSpotifyOpen] = useState(false);
  const previousGeneratedAt = useRef(snapshot.today.generatedAt);
  const runtimeLatched = useSyncExternalStore(subscribePerformanceLatch, readPerformanceLatch, readServerPerformanceLatch);
  const motionSuppressed = weatherOpen || forcedColors || safeMode || suspended || !documentVisible || runtimeLatched || motionLevel === "still";
  const cinematicMotionAllowed = motionLevel === "cinematic" && !weatherOpen && !forcedColors && !safeMode && !suspended && documentVisible && !reducedMotion;

  useEffect(() => {
    // Every Today composition owns its animation. Sample here so its frame-rate
    // fallback does not require a second decorative renderer behind the content.
    performanceLatch.clearRollingSamples();
    if (motionSuppressed || reducedMotion) return;
    return startScenePerformanceSampling(undefined, "Today");
  }, [motionSuppressed, reducedMotion]);

  useEffect(() => {
    const updateVisibility = (): void => setDocumentVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", updateVisibility);
    return () => document.removeEventListener("visibilitychange", updateVisibility);
  }, []);

  useEffect(() => {
    if (!onSpotifySurface) return;
    void onSpotifySurface("today");
    return () => {
      void onSpotifySurface("hidden");
    };
  }, [onSpotifySurface]);

  useEffect(() => {
    const previousTime = Date.parse(previousGeneratedAt.current);
    const nextTime = Date.parse(snapshot.today.generatedAt);
    const isNewer = nextTime > previousTime;
    if (isNewer) previousGeneratedAt.current = snapshot.today.generatedAt;
    if (motionSuppressed || !isNewer) {
      setRefreshCue("idle");
      return;
    }
    setRefreshCue("complete");
    const timer = globalThis.setTimeout(() => setRefreshCue("idle"), 800);
    return () => globalThis.clearTimeout(timer);
  }, [motionSuppressed, snapshot.today.generatedAt]);

  const model = useMemo(() => buildTodayViewModel({ now, snapshot, photoAssetOverride, recipeImage }), [now, photoAssetOverride, recipeImage, snapshot]);
  const interactions = useMemo(() => createTodayInteractions({
    openRoute: (id) => { void onNavigate(id); },
    openWeather: () => setWeatherOpen(true),
    openCalendar: (target) => { if (onOpenCalendar) void onOpenCalendar(target); else void onNavigate("calendar"); },
    openTasks: (mode, id) => { if (onOpenTasks) void onOpenTasks(mode, id); else void onNavigate("tasks"); },
    openSpotify: (section) => {
      if (section === undefined) { setSpotifyOpen(true); return; }
      if (onOpenSpotify) void onOpenSpotify(section); else void onNavigate("media");
    },
    selectCalendarItem: (id) => { if (onSelectCalendarItem) void onSelectCalendarItem(id); else void onNavigate("calendar"); },
    selectTaskItem: (id) => { if (onSelectTaskItem) void onSelectTaskItem(id); else void onNavigate("tasks"); },
    selectRecipeItem: (id) => { if (onSelectRecipeItem) void onSelectRecipeItem(id); else void onNavigate("recipes"); },
    selectReminderItem: (id) => { if (onSelectReminderItem) void onSelectReminderItem(id); else void onNavigate("tasks"); },
    selectHeadline: (id) => { void onSelectHeadline(id); },
    toggleTask: (id) => { if (onToggleTask) void onToggleTask(id); },
    selectQuickControl: (id) => {
      const item = model.quickControls.items.find((candidate) => candidate.id === id);
      if (!item) return;
      if (item.action.kind === "activate-scene") {
        if (onHueCommand) void onHueCommand({ kind: "activate-scene", sceneId: item.action.sceneId }).catch(() => undefined);
        else void onNavigate("home-control");
        return;
      }
      if (item.action.route === "settings" && onOpenHueSettings) onOpenHueSettings();
      else void onNavigate(item.action.route);
    }
  }), [model.quickControls.items, onHueCommand, onOpenHueSettings, onOpenSpotify, onNavigate, onOpenCalendar, onSelectCalendarItem, onSelectHeadline, onSelectTaskItem, onOpenTasks, onSelectRecipeItem, onSelectReminderItem, onToggleTask]);
  const motion = todayMotionState({
    weather: snapshot.today.weather?.category ?? null,
    spotify: { hasCurrentItem: snapshot.media.currentItem !== null, playbackState: snapshot.media.playbackState },
    refresh: refreshCue,
    reducedMotion,
    suppressed: motionSuppressed
  });
  const definition = todayCompositionRegistry[visualTheme];
  const Composition = definition.Component;

  return <section
    className="today-canvas"
    aria-label="Portrait Home"
    data-today-canvas="authored"
    data-today-layout={definition.compositionId}
    data-today-layout-maturity={definition.maturity}
    data-weather-motion={motion.weatherMotion}
    data-media-motion={motion.mediaMotion}
    data-refresh-motion={motion.refreshMotion}
  >
    <ConceptRuntimeContext.Provider value={{ now, snapshot, onHueCommand, onSpotifyCommand, suspended: motionSuppressed, cinematicMotionAllowed, cinematicFixedPhaseMs }}>
    <HomeWidgets key={visualTheme} api={typeof window.wallTouch?.getHomeWidgets === "function" ? window.wallTouch : undefined} visualTheme={visualTheme} model={model} snapshot={snapshot} interactions={interactions} onSpotifyCommand={onSpotifyCommand} onRefreshSpotify={onRefreshSpotify} reducedMotion={reducedMotion} suspended={suspended || !documentVisible}
      customBackdrop={isConceptTheme(visualTheme) && visualTheme !== "velvet" && visualTheme !== "nightcap" && visualTheme !== "jarvis" && !isWorldTheme(visualTheme) && motionLevel === "cinematic" ? <div className="concept-custom-cinematic-scene"><CinematicThemeBackground themeId={visualTheme} animated={cinematicMotionAllowed} fixedPhaseMs={cinematicFixedPhaseMs} /></div> : undefined}>
      <Composition model={model} interactions={interactions} motion={motion} />
      {!isConceptTheme(visualTheme) && visualTheme !== "living-canopy" && visualTheme !== "living-canopy-cinematic" && <TodaySpotifyMiniPlayer media={snapshot.media} connection={snapshot.connections.spotify} onOpen={() => interactions.openSpotify?.()} onCommand={onSpotifyCommand} reducedMotion={reducedMotion} suspended={motionSuppressed} />}
    </HomeWidgets>
    </ConceptRuntimeContext.Provider>
    {weatherOpen && <WeatherDetails weather={snapshot.today.weather} now={now} onRefresh={onRefreshWeather} onClose={() => setWeatherOpen(false)} onChooseLocation={() => { setWeatherOpen(false); void onNavigate("settings"); }} />}
    {spotifyOpen && <HomeSpotifyDialog media={snapshot.media} connection={snapshot.connections.spotify} onCommand={onSpotifyCommand} onRefresh={onRefreshSpotify} reducedMotion={reducedMotion} suspended={suspended || !documentVisible} onClose={() => setSpotifyOpen(false)} onOpen={(section) => { if (onOpenSpotify) void onOpenSpotify(section); else void onNavigate("media"); }} />}
  </section>;
}
