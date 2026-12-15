import { useCallback, useLayoutEffect, useMemo, useRef, useState, type JSX, type ReactNode } from "react";
import { isConceptTheme, type VisualThemeId } from "../../../shared/themeContracts";
import type { QualificationLayoutFixtureId } from "../../../shared/homeLayout";
import type { LiveHomeGeometryFrame } from "../home/liveHomeGeometry";
import { SceneRuntime } from "./SceneRuntime";
import { hasAuthoredScenery, ThemeAmbientScenery } from "./ThemeAmbientScenery";
import { measureLiveProtectedGeometry, projectNormalizedRect, type LiveProtectedGeometry, type Rect } from "./protectedRegions";
import type { RuntimeThemePackage } from "./runtimeThemeComposition";
import { ThemeSurfaceLayer } from "./ThemeSurfaceLayer";
import type { ThemeAssetSurface } from "./themeAssetLoader";
import { routeSurfaceForTheme } from "./routeSurfaceDefinitions";
import { ArchiveRetainedScenery } from "./ArchiveRetainedScenery";
import { BathysphereRetainedScenery } from "./BathysphereRetainedScenery";
import { CinematicThemeBackground } from "./CinematicThemeBackground";
import { ThemeRouteBackdrop } from "./ThemeRouteBackdrop";
import { isLegacyCinematicTheme, shouldMountCinematicThemeBackground } from "./cinematicThemeAssets";

export interface ThemeStageProps {
  children: ReactNode;
  appearanceTransition?: ReactNode;
  softenBackdrop?: boolean;
  routeBackdrop?: boolean;
  homeGeometryFrame?: LiveHomeGeometryFrame;
  visualTheme?: VisualThemeId;
  scheme?: "day" | "night";
  motionLevel?: "still" | "ambient" | "cinematic";
  sceneMotionOwner?: "stage" | "content";
  surfaces?: readonly ThemeAssetSurface[];
  composition?: RuntimeThemePackage | null;
  reducedMotion?: boolean;
  forcedColors?: boolean;
  safeMode?: boolean;
  suspended?: boolean;
  qualificationDiagnosticsEnabled?: boolean;
  fixedPhaseMs?: number;
  layoutFixture?: QualificationLayoutFixtureId;
  contentFixture?: "today-proof-v1";
  proofClockFixture?: "proof-clock-v1";
}

const layerZIndex = { "base-plate": 0, midground: 1, "interface-integration": 2, interface: 3, "foreground-ornament": 4 } as const;

interface ObservedProtectedGeometry extends LiveProtectedGeometry { readonly ready: boolean; readonly version: number; readonly dpr: number; }
const initialProtectedGeometry: ObservedProtectedGeometry = { ready: false, version: 0, dpr: 0, stageSize: { width: 0, height: 0 }, regions: [] };

function sameRect(left: Rect, right: Rect): boolean { return left.x === right.x && left.y === right.y && left.width === right.width && left.height === right.height; }
function sameGeometry(left: ObservedProtectedGeometry, right: LiveProtectedGeometry): boolean {
  return left.stageSize.width === right.stageSize.width && left.stageSize.height === right.stageSize.height && left.regions.length === right.regions.length && left.regions.every((region, index) => sameRect(region, right.regions[index]));
}

export function drawNineSlice(context: CanvasRenderingContext2D, source: CanvasImageSource, sourceWidth: number, sourceHeight: number, destinationWidth: number, destinationHeight: number, insets: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }): void {
  const horizontalScale = Math.min(1, destinationWidth / Math.max(1, insets.left + insets.right));
  const verticalScale = Math.min(1, destinationHeight / Math.max(1, insets.top + insets.bottom));
  const destinationLeft = insets.left * horizontalScale;
  const destinationRight = insets.right * horizontalScale;
  const destinationTop = insets.top * verticalScale;
  const destinationBottom = insets.bottom * verticalScale;
  const sourceColumns = [0, insets.left, sourceWidth - insets.right, sourceWidth];
  const sourceRows = [0, insets.top, sourceHeight - insets.bottom, sourceHeight];
  const destinationColumns = [0, destinationLeft, destinationWidth - destinationRight, destinationWidth];
  const destinationRows = [0, destinationTop, destinationHeight - destinationBottom, destinationHeight];
  for (let row = 0; row < 3; row += 1) {
    for (let column = 0; column < 3; column += 1) {
      context.drawImage(source,
        sourceColumns[column], sourceRows[row], sourceColumns[column + 1] - sourceColumns[column], sourceRows[row + 1] - sourceRows[row],
        destinationColumns[column], destinationRows[row], destinationColumns[column + 1] - destinationColumns[column], destinationRows[row + 1] - destinationRows[row]);
    }
  }
}

function FrameCanvas({ surface, rect, capInsets, qualificationDiagnosticsEnabled }: { readonly surface: ThemeAssetSurface; readonly rect: { x: number; y: number; width: number; height: number }; readonly capInsets: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number }; readonly qualificationDiagnosticsEnabled: boolean }): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    drawNineSlice(context, surface.kind === "bitmap" ? surface.bitmap : surface.image, surface.width, surface.height, canvas.width, canvas.height, capInsets);
  }, [capInsets, surface]);
  const markers = qualificationDiagnosticsEnabled ? { "data-theme-surface-owner": "stage", "data-theme-asset-id": surface.id, "data-theme-asset-sha256": surface.sha256 } : {};
  return <canvas ref={canvasRef} width={Math.max(1, Math.round(rect.width))} height={Math.max(1, Math.round(rect.height))} aria-hidden="true" data-decoded-theme-surface={surface.id} {...markers} />;
}

function DecorativeLayer({ layer, homeGeometryFrame = [], frameSurface, frameCapInsets, qualificationDiagnosticsEnabled = false, children }: {
  readonly layer: Exclude<keyof typeof layerZIndex, "interface">;
  readonly homeGeometryFrame?: LiveHomeGeometryFrame;
  readonly frameSurface?: ThemeAssetSurface;
  readonly frameCapInsets?: { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number };
  readonly qualificationDiagnosticsEnabled?: boolean;
  readonly children?: ReactNode;
}): JSX.Element {
  const consumesHomeGeometry = layer === "interface-integration" || layer === "foreground-ornament";
  return (
    <div aria-hidden="true" data-theme-layer={layer} style={{ pointerEvents: "none", zIndex: layerZIndex[layer] }} tabIndex={-1}>
      {children}
      {consumesHomeGeometry && homeGeometryFrame.map((entry) => (
        <span key={entry.moduleId} data-theme-frame-for={entry.moduleId} data-grid-anchor={`${entry.anchor.x},${entry.anchor.y}`} data-grid-span={`${entry.span.width},${entry.span.height}`} style={{ position: "absolute", left: entry.rect.x, top: entry.rect.y, width: entry.rect.width, height: entry.rect.height, pointerEvents: "none" }}>
          {layer === "interface-integration" && frameSurface && frameCapInsets && <FrameCanvas surface={frameSurface} rect={entry.rect} capInsets={frameCapInsets} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} />}
        </span>
      ))}
    </div>
  );
}

export function ThemeStage({ children, appearanceTransition, softenBackdrop = false, routeBackdrop = false, homeGeometryFrame = [], visualTheme = "open-house", scheme = "day", motionLevel = "still", sceneMotionOwner = "stage", surfaces = [], composition = null, reducedMotion = false, forcedColors = false, safeMode = false, suspended = false, qualificationDiagnosticsEnabled = false, fixedPhaseMs, layoutFixture, contentFixture, proofClockFixture }: ThemeStageProps): JSX.Element {
  const stageRef = useRef<HTMLElement>(null);
  const interfaceRef = useRef<HTMLDivElement>(null);
  const [protectedGeometry, setProtectedGeometry] = useState<ObservedProtectedGeometry>(initialProtectedGeometry);
  const updateProtectedGeometry = useCallback(() => {
    const stage = stageRef.current;
    const interfaceRoot = interfaceRef.current;
    if (!stage || !interfaceRoot) return;
    const dpr = window.devicePixelRatio || 1;
    const measured = measureLiveProtectedGeometry(stage, interfaceRoot, dpr);
    const ready = measured.stageSize.width > 0 && measured.stageSize.height > 0;
    setProtectedGeometry((current) => current.ready === ready && current.dpr === dpr && sameGeometry(current, measured) ? current : {
      ...measured, ready, dpr,
      // Reconstruct physical motion only when the coordinate space changes.
      // Moving controls need new cutouts, not restarted animation timelines.
      version: current.version + Number(current.dpr !== dpr || current.stageSize.width !== measured.stageSize.width || current.stageSize.height !== measured.stageSize.height)
    });
  }, []);
  // Only SceneRuntime consumes these bounds. Today owns its own scenery, and
  // authored ambient scenery does not need per-element collision geometry.
  const cinematicBackdropRequested = shouldMountCinematicThemeBackground(visualTheme, motionLevel);
  const legacyCinematicBackdrop = isLegacyCinematicTheme(visualTheme);
  const retainedScenery = legacyCinematicBackdrop || isConceptTheme(visualTheme) || visualTheme === "living-canopy" || visualTheme === "moonlit-archive" || visualTheme === "bathysphere";
  const needsProtectedGeometry = !routeBackdrop && sceneMotionOwner === "stage" && composition !== null && !forcedColors && !hasAuthoredScenery(visualTheme) && !retainedScenery;
  useLayoutEffect(() => { if (needsProtectedGeometry) updateProtectedGeometry(); });
  useLayoutEffect(() => {
    if (!needsProtectedGeometry) return;
    const stage = stageRef.current;
    const interfaceRoot = interfaceRef.current;
    if (!stage || !interfaceRoot) return;
    let scrollFrame: number | null = null;
    const updateAfterScroll = () => {
      if (scrollFrame !== null) return;
      scrollFrame = window.requestAnimationFrame(() => {
        scrollFrame = null;
        updateProtectedGeometry();
      });
    };
    const resizeObserver = typeof ResizeObserver === "function" ? new ResizeObserver(updateProtectedGeometry) : null;
    const observeRenderedContent = () => {
      resizeObserver?.disconnect();
      resizeObserver?.observe(stage);
      resizeObserver?.observe(interfaceRoot);
      for (const element of interfaceRoot.querySelectorAll("*")) resizeObserver?.observe(element);
    };
    observeRenderedContent();
    const mutationObserver = typeof MutationObserver === "function" ? new MutationObserver(() => { observeRenderedContent(); updateProtectedGeometry(); }) : null;
    mutationObserver?.observe(interfaceRoot, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["class", "style", "hidden", "aria-hidden", "aria-disabled", "tabindex"] });
    // Native route panels scroll independently of the stationary artwork.
    // Scroll does not bubble, so observe descendants in the capture phase.
    interfaceRoot.addEventListener("scroll", updateAfterScroll, { capture: true, passive: true });
    window.addEventListener("resize", updateProtectedGeometry);
    window.visualViewport?.addEventListener("resize", updateProtectedGeometry);
    document.fonts?.addEventListener("loadingdone", updateProtectedGeometry);
    return () => {
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      interfaceRoot.removeEventListener("scroll", updateAfterScroll, true);
      if (scrollFrame !== null) window.cancelAnimationFrame(scrollFrame);
      window.removeEventListener("resize", updateProtectedGeometry);
      window.visualViewport?.removeEventListener("resize", updateProtectedGeometry);
      document.fonts?.removeEventListener("loadingdone", updateProtectedGeometry);
    };
  }, [needsProtectedGeometry, updateProtectedGeometry]);
  const decorativeSurfaces = useMemo(() => forcedColors || routeBackdrop ? [] : surfaces, [forcedColors, routeBackdrop, surfaces]);
  const decorativeComposition = forcedColors || routeBackdrop ? null : composition;
  const surfaceById = useMemo(() => new Map(decorativeSurfaces.map((surface) => [surface.id, surface])), [decorativeSurfaces]);
  const boundIds = useMemo(() => new Set(decorativeComposition?.bindings.flatMap((binding) => binding.assetIds) ?? []), [decorativeComposition]);
  const bindings = useMemo(() => Object.fromEntries((decorativeComposition?.bindings ?? []).map((binding) => [binding.recipeId, binding.assetIds.map((id) => surfaceById.get(id)).filter((surface): surface is ThemeAssetSurface => Boolean(surface))])), [decorativeComposition, surfaceById]);
  const recipeSweptBounds = useMemo(() => {
    if (protectedGeometry.stageSize.width <= 0 || protectedGeometry.stageSize.height <= 0) return {};
    return Object.fromEntries((decorativeComposition?.bindings ?? []).map((binding) => [binding.recipeId, projectNormalizedRect(binding.corridor, protectedGeometry.stageSize)]));
  }, [decorativeComposition, protectedGeometry.stageSize]);
  // Gallery now shares Today's room image. Do not stack the old room/header
  // and photographed plant rectangles underneath its authored scenery.
  const galleryRoomOwnsBackdrop = (visualTheme === "open-house" || visualTheme === "gallery-two") && sceneMotionOwner === "stage" && decorativeComposition !== null;
  // Canopy's v2 base is a complete glasshouse environment. Its only retained
  // companion is the transparent, loader-accounted foliage layer.
  const canopyOwnsRetainedFoliage = visualTheme === "living-canopy";
  const declaredIds = decorativeComposition ? [decorativeComposition.layers.basePlate, decorativeComposition.layers.header, decorativeComposition.layers.frame, ...decorativeComposition.layers.midground, ...decorativeComposition.layers.foreground].filter((id): id is string => id !== null) : [];
  const assetsReady = Boolean(decorativeComposition && declaredIds.length === decorativeSurfaces.length && declaredIds.every((id) => surfaceById.has(id)));
  const cinematicBackdropMounted = cinematicBackdropRequested && assetsReady && !forcedColors && !(isConceptTheme(visualTheme) && sceneMotionOwner === "content");
  const additionalCinematicBackdropMounted = cinematicBackdropMounted && !legacyCinematicBackdrop;
  const contentOwnsScene = isConceptTheme(visualTheme) && sceneMotionOwner === "content";
  const baseIds = decorativeComposition && !contentOwnsScene && !galleryRoomOwnsBackdrop && !additionalCinematicBackdropMounted ? [decorativeComposition.layers.basePlate] : [];
  // Authored Home compositions already supply their hero treatment. A second
  // cropped header underneath creates a horizontal edge through the artwork.
  const contentOwnsHeader = sceneMotionOwner === "content";
  const headerAssetId = decorativeComposition?.layers.header;
  const headerIds = decorativeComposition && headerAssetId && !galleryRoomOwnsBackdrop && !contentOwnsHeader && !boundIds.has(headerAssetId) ? [headerAssetId] : [];
  const midgroundIds = decorativeComposition && !galleryRoomOwnsBackdrop
    ? decorativeComposition.layers.midground
      .filter((id, index, ids) => !boundIds.has(id) && !headerIds.includes(id) && !(contentOwnsHeader && id === headerAssetId) && ids.indexOf(id) === index)
    : [];
  const foregroundIds = galleryRoomOwnsBackdrop ? [] : decorativeComposition?.layers.foreground.filter((id) => !boundIds.has(id)) ?? [];
  const frameSurface = decorativeComposition?.layers.frame ? surfaceById.get(decorativeComposition.layers.frame) : undefined;
  const backdropBlurPx = softenBackdrop && assetsReady && !galleryRoomOwnsBackdrop ? routeSurfaceForTheme(visualTheme).blurPx : 0;
  const assetSet = [...decorativeSurfaces].sort((left, right) => left.id.localeCompare(right.id)).map((surface) => `${surface.id}:${surface.sha256}`).join(",");
  const markers = qualificationDiagnosticsEnabled ? {
    "data-visual-theme": visualTheme,
    "data-theme-scheme": scheme,
    "data-theme-assets-ready": String(assetsReady),
    "data-theme-surface-owner": "stage",
    "data-theme-asset-set": assetSet,
    "data-scene-plan-id": decorativeComposition?.scenePlanId ?? "",
    "data-scene-recipe-set": [...(decorativeComposition?.bindings ?? [])].map((binding) => binding.recipeId).sort().join(","),
    "data-scene-motion": reducedMotion ? "reduced-motion" : motionLevel,
    "data-scene-motion-owner": sceneMotionOwner,
    "data-scene-suspended": String(suspended),
    "data-layout-fixture": layoutFixture,
    "data-content-fixture": contentFixture,
    "data-proof-clock-fixture": proofClockFixture
  } : {};
  return (
    <section ref={stageRef} className={`theme-stage theme-stage-${visualTheme}`} data-theme-stage data-route-backdrop={routeBackdrop ? "true" : undefined} data-baked-backdrop={backdropBlurPx > 0 ? "true" : undefined} data-cinematic-backdrop-active={cinematicBackdropMounted ? "true" : undefined} style={{ zIndex: 0 }} {...markers}>
      <DecorativeLayer layer="base-plate">
        {routeBackdrop && !forcedColors && <ThemeRouteBackdrop theme={visualTheme} />}
        <ThemeSurfaceLayer surfaces={decorativeSurfaces} assetIds={baseIds} blurPx={backdropBlurPx} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} />
        {cinematicBackdropMounted && <CinematicThemeBackground themeId={visualTheme} animated={motionLevel !== "still" && !reducedMotion && !safeMode && !suspended} fixedPhaseMs={qualificationDiagnosticsEnabled ? fixedPhaseMs : undefined} />}
      </DecorativeLayer>
      <DecorativeLayer layer="midground">
        <ThemeSurfaceLayer surfaces={decorativeSurfaces} assetIds={headerIds} blurPx={backdropBlurPx} className="theme-stage-header-surface" qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} />
        {legacyCinematicBackdrop || (cinematicBackdropMounted && visualTheme === "living-canopy") ? null : visualTheme === "bathysphere"
          ? <BathysphereRetainedScenery surfaces={decorativeSurfaces} assetIds={midgroundIds} blurPx={backdropBlurPx} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} animated={assetsReady && motionLevel !== "still" && !reducedMotion && !safeMode && !suspended} fixedPhaseMs={qualificationDiagnosticsEnabled ? fixedPhaseMs : undefined} />
          : visualTheme === "moonlit-archive"
          ? <ArchiveRetainedScenery surfaces={decorativeSurfaces} assetIds={midgroundIds} blurPx={backdropBlurPx} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} animated={assetsReady && motionLevel !== "still" && !reducedMotion && !safeMode && !suspended} fixedPhaseMs={qualificationDiagnosticsEnabled ? fixedPhaseMs : undefined} />
          : <ThemeSurfaceLayer surfaces={decorativeSurfaces} assetIds={midgroundIds} blurPx={backdropBlurPx} className={canopyOwnsRetainedFoliage ? `canopy-stage-foliage${motionLevel !== "still" && !reducedMotion && !safeMode && !suspended ? " canopy-stage-foliage-animated" : ""}` : ""} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} />}
        {decorativeComposition && sceneMotionOwner === "stage" && !retainedScenery && (hasAuthoredScenery(visualTheme)
          ? <ThemeAmbientScenery theme={visualTheme} animated={motionLevel !== "still" && !reducedMotion && !safeMode && !suspended} fixedPhaseMs={qualificationDiagnosticsEnabled ? fixedPhaseMs : undefined} />
          : <SceneRuntime theme={visualTheme} motionLevel={motionLevel} reducedMotion={reducedMotion} forcedColors={forcedColors} safeMode={safeMode} suspended={suspended} surfaceBindings={bindings} protectedGeometryReady={protectedGeometry.ready} protectedRegions={protectedGeometry.regions} recipeSweptBounds={recipeSweptBounds} layoutVersion={protectedGeometry.version} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} fixedTestSchedules={qualificationDiagnosticsEnabled && fixedPhaseMs !== undefined} fixedPhaseMs={fixedPhaseMs} />)}
      </DecorativeLayer>
      <DecorativeLayer layer="interface-integration" homeGeometryFrame={homeGeometryFrame} frameSurface={frameSurface} frameCapInsets={composition?.frame.capInsets} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} />
      {appearanceTransition}
      <div ref={interfaceRef} data-theme-layer="interface" style={{ zIndex: layerZIndex.interface }}>{children}</div>
      <DecorativeLayer layer="foreground-ornament" homeGeometryFrame={homeGeometryFrame}><ThemeSurfaceLayer surfaces={decorativeSurfaces} assetIds={foregroundIds} qualificationDiagnosticsEnabled={qualificationDiagnosticsEnabled} /></DecorativeLayer>
    </section>
  );
}
