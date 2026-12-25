import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type JSX, type ReactNode } from "react";
import type { HomeLayoutV1, HomeModuleId } from "../../../shared/homeLayout";
import type { HomeCalendarTarget, HomeTasksMode } from "../../../shared/homeWidgets";
import type { ColorScheme, HomeLayoutState, ModuleId, NewsSnapshot, Recipe, RecipeImageResult, WallTouchSnapshot } from "../../../shared/contracts";
import type { HueCommand } from "../../../shared/hue";
import type { SpotifyCommand, SpotifySurface } from "../../../shared/spotify";
import { buildIdentity, buildProfile } from "../../../shared/buildProfile";
import { applyTheme } from "../design/applyTheme";
import { performanceLatch } from "../design/performanceLatch";
import { retryCinematicPlayback, useCinematicPlaybackFailed } from "../design/CinematicThemeBackground";
import { instrumentationRootAttributes } from "./runtimeInstrumentationAttributes";
import { themeDefinitions } from "../design/themeDefinitions";
import { ThemeStage } from "../design/ThemeStage";
import { ThemeRouteSurface } from "../design/ThemeRouteSurface";
import type { ThemeAssetSurface } from "../design/themeAssetLoader";
import type { RuntimeThemePackage } from "../design/runtimeThemeComposition";
import type { QualificationCaptureState } from "../design/qualificationCapture";
import { qualificationContentFixture, qualificationPhotoAssetUrl, qualificationProofClock } from "../design/qualificationCapture";
import { HomeGrid } from "../home/HomeGrid";
import { ArrangeHome, type ArrangeFailure } from "../home/ArrangeHome";
import { TodayCanvas } from "../today/TodayCanvas";
import type { GridCellSize, GridOrigin, MoveDirection } from "../home/layoutEngine";
import { Pressable } from "../../shared/interaction/Pressable";
import { dockModules, moduleMeta } from "../../shared/moduleMeta";
import { PortraitDock } from "./PortraitDock";
import { QuickSettingsSheet } from "./QuickSettingsSheet";
import { QuickSettingsTrigger } from "./QuickSettingsTrigger";
import { RouteSwipeGesture } from "./RouteSwipeGesture";
import { selectPortraitGeometry, type PortraitGeometry } from "./portraitGeometry";
import "../design/portrait.css";
import { isConceptTheme } from "../../../shared/themeContracts";

export type PortraitOrientation = "pending" | "portrait" | "landscape" | "invalid";

type PortraitQualificationCaptureState = Omit<QualificationCaptureState, "view" | "contentFixture"> & {
  readonly view: QualificationCaptureState["view"] | "home";
  readonly contentFixture: QualificationCaptureState["contentFixture"] | "proof-v1";
};

export interface PortraitShellProps {
  now: Date;
  snapshot: WallTouchSnapshot;
  active: ModuleId;
  news: NewsSnapshot;
  recipes: readonly Recipe[];
  recipeImage?: RecipeImageResult | null;
  orientation: PortraitOrientation;
  qualificationDiagnosticsEnabled: boolean;
  suspended?: boolean;
  themeSurfaces?: readonly ThemeAssetSurface[];
  themeComposition?: RuntimeThemePackage | null;
  appearanceTransition?: ReactNode;
  qualificationCaptureState?: PortraitQualificationCaptureState | null;
  moduleContent?: ReactNode;
  primaryContent?: Partial<Record<ModuleId, ReactNode>>;
  overlayContent?: ReactNode;
  onNavigate(id: ModuleId): Promise<void>;
  onSwipeNavigate?(id: ModuleId): Promise<void>;
  onSelectHeadline?(newsItemId: string): Promise<void>;
  onSelectCalendarItem?(calendarItemId: string): void | Promise<void>;
  onOpenCalendar?(target: HomeCalendarTarget): void | Promise<void>;
  onSelectReminderItem?(reminderId: string): void | Promise<void>;
  onSelectTaskItem?(taskId: string): void | Promise<void>;
  onOpenTasks?(mode: HomeTasksMode, id?: string): void | Promise<void>;
  onSelectRecipeItem?(recipeId: string): void | Promise<void>;
  onToggleTask?(taskId: string): void | Promise<void>;
  onHueCommand?(command: HueCommand): Promise<void>;
  onOpenHueSettings?(): void;
  onOpenSpotify?(section?: "search" | "queue" | "library" | "devices"): void | Promise<void>;
  onRefreshSpotify?(): Promise<void>;
  onRefreshWeather?(): Promise<void>;
  onSpotifyCommand?(command: SpotifyCommand): Promise<void>;
  onSpotifySurface?(surface: SpotifySurface): Promise<void> | void;
  onOpenNewsItem?(newsItemId: string): Promise<void>;
  onQuickSoundChange?(soundFeedback: "off" | "subtle"): Promise<void>;
  onQuickSettingsOpenChange?(open: boolean): void;
  onOpenConnections?(): void | Promise<void>;
  homeLayoutState?: HomeLayoutState;
  arrange?: PortraitArrangeSession | null;
  onArrangeStart?(): void;
  onUndoHomeLayout?(): void;
}

export interface PortraitArrangeSession {
  readonly draft: HomeLayoutV1;
  readonly selectedModuleId: HomeModuleId | null;
  readonly addingModuleId: Exclude<HomeModuleId, "today"> | null;
  readonly legalAddDestinations: readonly GridOrigin[];
  readonly announcement: string;
  readonly failure: ArrangeFailure;
  readonly conflictAvailable: boolean;
  readonly busy: boolean;
  onSelectModule(moduleId: HomeModuleId): void;
  onDragModule(moduleId: HomeModuleId, deltaPhysicalPx: GridOrigin, cellPhysicalPx: GridCellSize): void;
  onMove(direction: MoveDirection): void;
  onSelectMoveDestination(origin: GridOrigin): void;
  onResize(): void;
  onRemove(): void;
  onReset(): void;
  onDone(): void;
  onCancel(): void;
  onRetry(): void;
  onKeepAuthoritative(): void;
  onRestoreConflict(): void;
  onSelectAdd(moduleId: Exclude<HomeModuleId, "today">): void;
  onSelectDestination(origin: GridOrigin): void;
}

export function PortraitShell({ now, snapshot, active, news, recipes, recipeImage = null, orientation, qualificationDiagnosticsEnabled, suspended = false, themeSurfaces = [], themeComposition = null, appearanceTransition, qualificationCaptureState = null, moduleContent, primaryContent, overlayContent, onNavigate, onSwipeNavigate, onSelectHeadline, onSelectCalendarItem, onOpenCalendar, onSelectReminderItem, onSelectTaskItem, onOpenTasks, onSelectRecipeItem, onToggleTask, onHueCommand, onOpenHueSettings, onOpenSpotify, onRefreshSpotify, onRefreshWeather, onSpotifyCommand, onSpotifySurface, onQuickSoundChange, onQuickSettingsOpenChange, onOpenConnections, arrange = null }: PortraitShellProps): JSX.Element {
  const rootRef = useRef<HTMLElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const [geometry, setGeometry] = useState(readPortraitGeometry);
  const [quickSettingsOpen, setQuickSettingsOpen] = useState(false);
  useEffect(() => { onQuickSettingsOpenChange?.(quickSettingsOpen && !arrange && (active !== "fruitNinja" && active !== "dj")); }, [quickSettingsOpen, arrange, active, onQuickSettingsOpenChange]);
  useEffect(() => () => { onQuickSettingsOpenChange?.(false); }, [onQuickSettingsOpenChange]);
  const definition = themeDefinitions.find((entry) => entry.id === snapshot.settings.visualTheme) ?? themeDefinitions[0];
  const cinematicFailed = useCinematicPlaybackFailed(definition.id);
  const scheme = resolveTheme(snapshot.settings.colorScheme, now);
  const motionSceneKey = `${active}:${definition.id}:${scheme}:${snapshot.settings.motionLevel}:${arrange ? "arrange" : "view"}`;
  const motionPaused = useSyncExternalStore(listener => performanceLatch.subscribe(listener), () => performanceLatch.isLatched, () => false);
  useLayoutEffect(() => {
    // A slow settings/preview scene must not suppress a different dashboard.
    // Returning to a paused scene preserves its guard and explicit Retry action.
    performanceLatch.selectScene(motionSceneKey);
  }, [motionSceneKey]);
  const forcedColors = window.matchMedia?.("(forced-colors: active)").matches ?? false;
  const reducedMotion = qualificationCaptureState?.reducedMotion ?? window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const safeMode = new URLSearchParams(window.location.search).get("safe") === "1" || snapshot.recovery !== "none";
  const cinematicRecovery = cinematicFailed && snapshot.settings.motionLevel === "cinematic";
  const canRetryMotion = (motionPaused || cinematicRecovery) && active !== "settings" && !arrange?.busy && !safeMode && !forcedColors && !reducedMotion && !suspended && snapshot.settings.motionLevel !== "still";
  const retryMotion = (): void => {
    retryCinematicPlayback(definition.id);
    performanceLatch.retryMotion();
    const focusTarget = dialogRef.current?.querySelector<HTMLElement>('[data-testid="arrange-home-controls"] button:not(:disabled)')
      ?? rootRef.current?.querySelector<HTMLElement>('[data-portrait-dock] [aria-current="page"]')
      ?? rootRef.current?.querySelector<HTMLElement>('[data-portrait-dock] [data-primary-return="true"]');
    focusTarget?.focus({ preventScroll: true });
  };
  const visibleClock = qualificationCaptureState?.runMode === "capture" ? qualificationProofClock() ?? now : now;
  const hasMiniPlayer = active === "today" && !isConceptTheme(definition.id) && !arrange && snapshot.media.currentItem !== null;
  useLayoutEffect(() => {
    const root = rootRef.current;
    const dock = root?.querySelector<HTMLElement>('[data-portrait-dock]');
    const player = root?.querySelector<HTMLElement>('.today-spotify-mini');
    if (!root || !dock || !player || !hasMiniPlayer) return;
    const measure = (): void => {
      const dockHeight = dock.getBoundingClientRect().height;
      const playerHeight = player.getBoundingClientRect().height;
      if (!dockHeight || !playerHeight) return;
      const bottomMargin = Number.parseFloat(getComputedStyle(dock).marginBottom) || 0;
      root.style.setProperty('--wt-dock-clearance', `${Math.ceil(dockHeight + bottomMargin)}px`);
      root.style.setProperty('--wt-mini-player-height', `${Math.ceil(playerHeight)}px`);
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(dock);
    observer?.observe(player);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
      root.style.removeProperty('--wt-dock-clearance');
      root.style.removeProperty('--wt-mini-player-height');
    };
  }, [hasMiniPlayer, geometry.mode, orientation]);
  useLayoutEffect(() => {
    if (rootRef.current) applyTheme(rootRef.current, definition.palettes[scheme]);
  }, [definition, scheme]);
  useLayoutEffect(() => {
    const updateGeometry = (): void => setGeometry(readPortraitGeometry());
    window.addEventListener("resize", updateGeometry);
    const fontScaleObserver = typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver(updateGeometry);
    fontScaleObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
    return () => {
      window.removeEventListener("resize", updateGeometry);
      fontScaleObserver?.disconnect();
    };
  }, []);
  useLayoutEffect(() => {
    if (!arrange || !dialogRef.current) return;
    const dialog = dialogRef.current;
    const focusable = (): HTMLElement[] => [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
    const selected = dialog.querySelector<HTMLElement>('[aria-pressed="true"]');
    (selected ?? focusable()[0])?.focus();
    const trapFocus = (event: globalThis.KeyboardEvent): void => {
      const target = event.target;
      const delegatedToArrangeControls = target instanceof HTMLElement && target.closest('[data-testid="arrange-home-controls"]') !== null;
      if (event.key === "Escape" && !delegatedToArrangeControls) {
        event.preventDefault();
        arrange.onCancel();
        return;
      }
      const editable = target instanceof HTMLElement && (target.isContentEditable || target.matches("input, textarea, select"));
      if (!editable && !delegatedToArrangeControls) {
        const directions: Partial<Record<string, MoveDirection>> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
        const direction = directions[event.key];
        if (direction && arrange.selectedModuleId && !arrange.busy && !arrange.conflictAvailable) {
          event.preventDefault();
          arrange.onMove(direction);
          return;
        }
        if (event.key.toLowerCase() === "r" && arrange.selectedModuleId && !arrange.busy && !arrange.conflictAvailable) {
          event.preventDefault();
          arrange.onResize();
          return;
        }
        if ((event.key === "Delete" || event.key === "Backspace") && arrange.selectedModuleId && arrange.selectedModuleId !== "today" && !arrange.busy && !arrange.conflictAvailable) {
          event.preventDefault();
          arrange.onRemove();
          return;
        }
      }
      if (event.key !== "Tab") return;
      const controls = focusable();
      if (controls.length === 0) return;
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    dialog.addEventListener("keydown", trapFocus);
    return () => dialog.removeEventListener("keydown", trapFocus);
  }, [arrange]);

  if (orientation === "landscape" || orientation === "invalid") {
    return <main ref={rootRef} className="shell portrait-setup" data-interface-version="2" data-build-profile={buildProfile} data-build-input-hash={buildIdentity.fullBuildInputHash}><h1>Portrait setup required</h1><p>Rotate this display to portrait orientation to use WallTouch.</p><Pressable onClick={() => void onNavigate("today")}>Home</Pressable><Pressable onClick={() => void onNavigate("settings")}>Settings</Pressable></main>;
  }

  const homeContent = (active === "today" || primaryContent)
    ? arrange ? <HomeGrid
      snapshot={snapshot}
      news={news}
      recipes={recipes}
      layout={arrange.draft}
      arrangeActive
      arrangeBusy={Boolean(arrange.busy || arrange.conflictAvailable)}
      selectedModuleId={arrange.selectedModuleId}
      dragEnabled={geometry.mode !== "single-column"}
      compactColumns={geometry.compactColumns}
      onSelectModule={arrange.onSelectModule}
      onDragModule={arrange.onDragModule}
      onNavigate={onNavigate}
    /> : <TodayCanvas
      visualTheme={definition.id}
      now={visibleClock}
      snapshot={snapshot}
      motionLevel={snapshot.settings.motionLevel}
      reducedMotion={reducedMotion}
      cinematicFixedPhaseMs={qualificationDiagnosticsEnabled && qualificationCaptureState?.runMode === "capture" ? qualificationCaptureState.phaseMs : undefined}
      forcedColors={forcedColors}
      safeMode={safeMode}
      suspended={suspended || active !== "today"}
      photoAssetOverride={qualificationCaptureState ? qualificationPhotoAssetUrl() : undefined}
      recipeImage={recipeImage}
      onNavigate={onNavigate}
      onSelectHeadline={onSelectHeadline ?? (async () => onNavigate("news"))}
      onSelectCalendarItem={onSelectCalendarItem}
      onOpenCalendar={onOpenCalendar}
      onSelectReminderItem={onSelectReminderItem}
      onSelectTaskItem={onSelectTaskItem}
      onOpenTasks={onOpenTasks}
      onSelectRecipeItem={onSelectRecipeItem}
      onToggleTask={onToggleTask}
      onHueCommand={onHueCommand}
      onOpenHueSettings={onOpenHueSettings}
      onOpenSpotify={onOpenSpotify}
      onRefreshSpotify={onRefreshSpotify}
      onRefreshWeather={onRefreshWeather}
      onSpotifyCommand={onSpotifyCommand}
      onSpotifySurface={onSpotifySurface}
    />
    : null;
  const themeRoute = (id: ModuleId, content: ReactNode): ReactNode => id === "today"
    ? content
    : <ThemeRouteSurface theme={definition.id} route={id} label={id === "tasks" ? "Tasks & Lists" : moduleMeta[id].label}>
      {(["calendar", "tasks", "news", "photos", "robinhood", "media", "home-control", "chatgpt"] as readonly ModuleId[]).includes(id)
        && <Pressable className="route-back-home" aria-label="Back to Home" onClick={() => { void onNavigate("today"); }}>Back to Home</Pressable>}
      {id === "board" ? <div className="board-page-container"><div className="board-page-swipe-handle" data-route-swipe-handle>↔ Swipe between pages</div>{content}</div> : content}
    </ThemeRouteSurface>;
  const pages = primaryContent && !arrange ? dockModules.map(id => ({ id, content: themeRoute(id, id === "today" ? homeContent : primaryContent[id]) })) : undefined;
  const themedContent = themeRoute(active, active === "today" ? homeContent : moduleContent);
  const stage = <ThemeStage
        visualTheme={definition.id}
        routeBackdrop={active !== "today" && !arrange}
        softenBackdrop={active === "settings"}
      scheme={scheme}
      motionLevel={snapshot.settings.motionLevel}
      // These Today compositions own their motion. Their legacy scene sprites
      // contain rectangular wallpaper copies, not isolated artwork.
      sceneMotionOwner={active === "today" && !arrange ? "content" : "stage"}
      surfaces={themeSurfaces}
      appearanceTransition={appearanceTransition}
      composition={themeComposition}
      reducedMotion={reducedMotion}
      forcedColors={forcedColors}
      safeMode={safeMode}
      suspended={suspended}
      qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled}
      fixedPhaseMs={qualificationCaptureState?.runMode === "capture" ? qualificationCaptureState.phaseMs : undefined}
      layoutFixture={qualificationCaptureState?.layoutFixture}
      contentFixture={qualificationContentFixture(qualificationCaptureState)}
      proofClockFixture={qualificationCaptureState?.proofClockFixture}
    ><RouteSwipeGesture
    active={active}
    pages={pages}
    reducedMotion={reducedMotion}
    disabled={Boolean(arrange || quickSettingsOpen)}
    onNavigate={onSwipeNavigate ?? onNavigate}
    onOpenQuickSettings={() => setQuickSettingsOpen(true)}
  >{themedContent}</RouteSwipeGesture></ThemeStage>;
  const arrangeControls = arrange ? <ArrangeHome
        layout={arrange.draft}
        selectedModuleId={arrange.selectedModuleId}
        addingModuleId={arrange.addingModuleId}
        legalAddDestinations={arrange.legalAddDestinations}
        announcement={arrange.announcement}
        failure={arrange.failure}
        conflictAvailable={arrange.conflictAvailable}
        busy={arrange.busy}
        onMove={arrange.onMove}
        onSelectMoveDestination={arrange.onSelectMoveDestination}
        onResize={arrange.onResize}
        onRemove={arrange.onRemove}
        onReset={arrange.onReset}
        onDone={arrange.onDone}
        onCancel={arrange.onCancel}
        onRetry={arrange.onRetry}
        onKeepAuthoritative={arrange.onKeepAuthoritative}
        onRestoreConflict={arrange.onRestoreConflict}
        onSelectAdd={arrange.onSelectAdd}
        onSelectDestination={arrange.onSelectDestination}
      /> : null;
  const shellContent = (active === "fruitNinja" || active === "dj") ? moduleContent : arrange
    ? <section ref={dialogRef} className="arrange-home-dialog" role="dialog" aria-modal="true" aria-label="Arrange Home">{stage}<section className="arrange-home-controls">{arrangeControls}{canRetryMotion && <Pressable onClick={retryMotion}>Retry motion</Pressable>}</section></section>
    : <>{active === "cocktails" ? moduleContent : stage}
      {!overlayContent && active !== "cocktails" && <QuickSettingsTrigger icon={isConceptTheme(definition.id) ? "settings" : "sliders"} disabled={quickSettingsOpen} onOpen={() => setQuickSettingsOpen(true)} />}
      <PortraitDock active={active} conceptTheme={isConceptTheme(definition.id) ? definition.id : undefined} disabled={quickSettingsOpen} onNavigate={(id) => void onNavigate(id)} onRetryMotion={canRetryMotion ? retryMotion : undefined} />
      {quickSettingsOpen && <QuickSettingsSheet
        soundFeedback={snapshot.settings.soundFeedback}
        media={snapshot.media}
        spotifyConnection={snapshot.connections.spotify}
        onSpotifyCommand={onSpotifyCommand}
        reducedMotion={reducedMotion || snapshot.settings.motionLevel === "still"}
        suspended={suspended}
        onClose={() => setQuickSettingsOpen(false)}
        onNavigate={onNavigate}
        onOpenConnections={onOpenConnections}
        onSoundFeedbackChange={onQuickSoundChange}
      />}
    </>;

  return (
    <main ref={rootRef} className="shell portrait-shell" data-portrait-layout={geometry.mode} data-portrait-rows={geometry.rows} data-portrait-dock-rows={geometry.dockRows} data-theme={scheme} data-visual-theme={definition.id} data-interface-version="2" data-build-profile={buildProfile} data-build-input-hash={buildIdentity.fullBuildInputHash} data-active-module={active} data-route-family={active === "today" ? "today" : active === "settings" ? "settings" : "route"} {...instrumentationRootAttributes(qualificationDiagnosticsEnabled)}>
      {geometry.mode === "single-column" && (active !== "fruitNinja" && active !== "dj")
        ? <section data-portrait-scroll-owner="true" role="region" aria-label="Scrollable WallTouch content" tabIndex={0}>{shellContent}</section>
        : shellContent}
      {overlayContent}
      {(active !== "fruitNinja" && active !== "dj") && cinematicRecovery && canRetryMotion && <p className="notice" role="status" data-touch-effects-exclude>Cinematic background could not play. Use Retry motion to try again.</p>}
    </main>
  );
}

function readPortraitGeometry(): PortraitGeometry {
  const rootFontSize = Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize);
  return selectPortraitGeometry({
    viewportWidth: window.innerWidth,
    viewportHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    textScale: Number.isFinite(rootFontSize) && rootFontSize > 0 ? rootFontSize / 16 : 1
  });
}

function resolveTheme(scheme: ColorScheme, now: Date): "day" | "night" {
  if (scheme !== "auto") return scheme;
  const hour = now.getHours();
  return hour >= 7 && hour < 19 ? "day" : "night";
}
