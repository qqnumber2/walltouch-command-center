import { createContext, useContext } from "react";
import type { WallTouchSnapshot } from "../../../../../shared/contracts";
import type { HueCommand } from "../../../../../shared/hue";
import type { SpotifyCommand } from "../../../../../shared/spotify";

export interface ConceptRuntime {
  snapshot: WallTouchSnapshot;
  now: Date;
  onHueCommand?: (command: HueCommand) => Promise<void>;
  onSpotifyCommand?: (command: SpotifyCommand) => Promise<void>;
  suspended?: boolean;
  cinematicMotionAllowed?: boolean;
  cinematicFixedPhaseMs?: number | undefined;
}
export const ConceptRuntimeContext = createContext<ConceptRuntime | null>(null);
export function useConceptRuntime(): ConceptRuntime {
  const runtime = useContext(ConceptRuntimeContext);
  if (!runtime) throw new Error("Concept themes need the live Today runtime");
  return runtime;
}
