import type { CSSProperties, JSX } from "react";
import "./prism-light-effects.css";

/** Localized colored light; the large pastel artwork stays stationary. */
export function PrismLightEffects({ animated, fixedPhaseMs }: {
  readonly animated: boolean;
  readonly fixedPhaseMs?: number | undefined;
}): JSX.Element {
  return <div className="prism-light-effects" aria-hidden="true"
    data-light-motion={animated ? "animated" : "still"}
    data-light-fixed={fixedPhaseMs !== undefined ? "true" : undefined}
    style={{ "--prism-light-phase": `${-(fixedPhaseMs ?? 0)}ms` } as CSSProperties}>
    <span className="prism-light prism-light-violet" />
    <span className="prism-light prism-light-coral" />
    <span className="prism-light prism-light-teal" />
    <span className="prism-light prism-light-gold" />
  </div>;
}
