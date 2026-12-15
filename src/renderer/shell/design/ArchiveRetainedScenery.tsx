import { useEffect, useState, useSyncExternalStore, type CSSProperties, type JSX } from "react";
import { performanceLatch } from "./performanceLatch";
import { startScenePerformanceSampling } from "./scenePerformanceSampling";
import { ThemeSurfaceLayer, type ThemeSurfaceLayerProps } from "./ThemeSurfaceLayer";
import "./archive-retained-scenery.css";

/** Owns motion only; the theme loader remains the sole owner of decoded art. */
export function ArchiveRetainedScenery({ animated, fixedPhaseMs, ...surfaces }: ThemeSurfaceLayerProps & {
  readonly animated: boolean;
  readonly fixedPhaseMs?: number | undefined;
}): JSX.Element {
  const [visible, setVisible] = useState(() => document.visibilityState !== "hidden");
  const latched = useSyncExternalStore(listener => performanceLatch.subscribe(listener), () => performanceLatch.isLatched, () => false);
  useEffect(() => {
    const update = (): void => setVisible(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  const running = animated && visible && !latched;
  useEffect(() => {
    if (!running) performanceLatch.clearRollingSamples();
    if (running && fixedPhaseMs === undefined) return startScenePerformanceSampling(undefined, "Moonlit Archive");
  }, [running, fixedPhaseMs]);
  return <div className="archive-stage-ornaments" aria-hidden="true" data-archive-motion={running ? "animated" : "still"}
    data-archive-fixed={fixedPhaseMs !== undefined ? "true" : undefined}
    style={{ pointerEvents: "none", "--archive-phase": `${-(fixedPhaseMs ?? 0)}ms` } as CSSProperties}>
    <ThemeSurfaceLayer {...surfaces} />
  </div>;
}
