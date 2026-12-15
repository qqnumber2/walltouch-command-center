import { useEffect, useState, useSyncExternalStore, type CSSProperties, type JSX } from "react";
import { performanceLatch } from "./performanceLatch";
import { startScenePerformanceSampling } from "./scenePerformanceSampling";
import { ThemeSurfaceLayer, type ThemeSurfaceLayerProps } from "./ThemeSurfaceLayer";
import "./bathysphere-retained-scenery.css";

/** Animate loader-owned pixels; never decode a second copy of the artwork. */
export function BathysphereRetainedScenery({ animated, fixedPhaseMs, ...surfaces }: ThemeSurfaceLayerProps & {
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
    if (running && fixedPhaseMs === undefined) return startScenePerformanceSampling(undefined, "Bathysphere");
  }, [running, fixedPhaseMs]);
  return <div className="bathysphere-stage-life" aria-hidden="true" data-bathysphere-motion={running ? "animated" : "still"}
    data-bathysphere-fixed={fixedPhaseMs !== undefined ? "true" : undefined}
    style={{ pointerEvents: "none", "--bathysphere-phase": `${-(fixedPhaseMs ?? 0)}ms` } as CSSProperties}>
    <ThemeSurfaceLayer {...surfaces} />
  </div>;
}
