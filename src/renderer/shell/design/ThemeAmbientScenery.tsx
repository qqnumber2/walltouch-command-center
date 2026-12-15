import { useEffect, useState, useSyncExternalStore, type CSSProperties, type JSX } from "react";
import type { VisualThemeId } from "../../../shared/themeContracts";
import orbitUrl from "../../assets/themes/deep-space/starfall-orbit-overlay.webp";
import galleryRoomUrl from "../../assets/themes/open-house/gallery-environment.webp";
import galleryTerraceUrl from "../../assets/themes/gallery-two/gallery-environment.webp";
import { performanceLatch } from "./performanceLatch";
import { startScenePerformanceSampling } from "./scenePerformanceSampling";
import { StarfallLightEffects } from "./StarfallLightEffects";
import { PrismLightEffects } from "./PrismLightEffects";
import "./theme-ambient-scenery.css";

type AuthoredSceneTheme = "open-house" | "gallery-two" | "colorful" | "deep-space" | "deep-sea" | "nature" | "fantasy";

export function hasAuthoredScenery(theme: VisualThemeId): theme is AuthoredSceneTheme {
  return theme === "open-house" || theme === "gallery-two" || theme === "colorful" || theme === "deep-space" || theme === "deep-sea" || theme === "nature" || theme === "fantasy";
}

export function ThemeAmbientScenery({ theme, animated, fixedPhaseMs }: {
  readonly theme: AuthoredSceneTheme;
  readonly animated: boolean;
  readonly fixedPhaseMs?: number | undefined;
}): JSX.Element {
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  const latched = useSyncExternalStore((listener) => performanceLatch.subscribe(listener), () => performanceLatch.isLatched, () => false);
  useEffect(() => {
    const update = (): void => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  const running = animated && visible && !latched;
  useEffect(() => { if (!running) performanceLatch.clearRollingSamples(); }, [running]);
  useEffect(() => {
    if (!running || fixedPhaseMs !== undefined) return;
    return startScenePerformanceSampling();
  }, [running, fixedPhaseMs]);
  const style = {
    pointerEvents: "none",
    "--scenery-orbit": `url(${orbitUrl})`,
    "--scenery-phase": `${-(fixedPhaseMs ?? 0)}ms`
  } as CSSProperties;
  return <div className={`theme-ambient-scenery scenery-${theme}`} data-authored-scenery={theme}
    data-scenery-motion={running ? "animated" : "still"} data-scenery-fixed={fixedPhaseMs !== undefined ? "true" : undefined}
    aria-hidden="true" style={style}>
    {theme === "open-house" && <img className="scenery-gallery-room" src={galleryRoomUrl} alt="" draggable={false} />}
    {theme === "gallery-two" && <img className="scenery-gallery-room" src={galleryTerraceUrl} alt="" draggable={false} />}
    {theme !== "colorful" && <span className="scenery-atmosphere" />}
    {theme === "colorful" && <PrismLightEffects animated={running} fixedPhaseMs={fixedPhaseMs} />}
    {theme === "deep-space" && <StarfallLightEffects animated={running} fixedPhaseMs={fixedPhaseMs} />}
    {theme !== "deep-space" && theme !== "colorful" && <><span className="scenery-accent scenery-accent-a" /><span className="scenery-accent scenery-accent-b" /><span className="scenery-accent scenery-accent-c" /></>}
  </div>;
}
