import type { CSSProperties, JSX } from "react";
import "./starfall-light-effects.css";

/** Small compositor surfaces; the full-resolution orbital artwork stays fixed. */
export function StarfallLightEffects({ animated, fixedPhaseMs }: {
  readonly animated: boolean;
  readonly fixedPhaseMs?: number | undefined;
}): JSX.Element {
  return <div className="starfall-light-effects" aria-hidden="true"
    data-light-motion={animated ? "animated" : "still"}
    data-light-fixed={fixedPhaseMs !== undefined ? "true" : undefined}
    style={{ "--light-phase": `${-(fixedPhaseMs ?? 0)}ms` } as CSSProperties}>
    <span className="starfall-light starfall-trail starfall-trail-a" aria-hidden="true" />
    <span className="starfall-light starfall-trail starfall-trail-b" aria-hidden="true" />
    <span className="starfall-light starfall-glint starfall-glint-a" aria-hidden="true" />
    <span className="starfall-light starfall-glint starfall-glint-b" aria-hidden="true" />
    <span className="starfall-light starfall-glint starfall-glint-c" aria-hidden="true" />
  </div>;
}
