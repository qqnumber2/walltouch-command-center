import type { ComponentType } from "react";
import type { VisualThemeId } from "../../../../shared/themeContracts";
import type { TodayInteractions } from "../TodayInteractions";
import type { TodayViewModel } from "../TodayViewModel";
import { todayMotionState } from "../todayMotionState";

export const todayCompositionIds = {
  "open-house": "gallery-dashboard",
  "gallery-two": "gallery-two-dashboard",
  colorful: "prism-daybook",
  techno: "forge-operations",
  "deep-space": "starfall-command",
  "deep-sea": "abyssal-observatory",
  fantasy: "skykeep-briefing",
  nature: "wildheart-sanctuary",
  "signal-lattice": "lattice-instrument",
  bathysphere: "bathysphere-console",
  "moonlit-archive": "archive-daybook",
  "living-canopy": "canopy-atrium",
  "living-canopy-cinematic": "canopy-cinematic-atrium",
  "aurora-falls-cinematic": "aurora-falls-atrium",
  solstice: "solstice-daybook",
  orbital: "orbital-observatory",
  studio: "studio-workspace",
  voltage: "voltage-penthouse",
  stillwater: "stillwater-retreat",
  playhouse: "playhouse-family",
  regatta: "regatta-world",
  rainwild: "rainwild-world",
  edition: "edition-world",
  spellbound: "spellbound-world",
  mixtape: "mixtape-world",
  velvet: "velvet-stage",
  nightcap: "nightcap-lounge",
  jarvis: "jarvis-command-center",
  patchwork: "patchwork-world"
} as const satisfies Record<VisualThemeId, string>;

export interface TodayCompositionProps {
  readonly model: TodayViewModel;
  readonly interactions: TodayInteractions;
  readonly motion: ReturnType<typeof todayMotionState>;
}

export interface TodayCompositionDefinition {
  readonly themeId: VisualThemeId;
  readonly compositionId: (typeof todayCompositionIds)[VisualThemeId];
  readonly maturity: "authored-v2";
  readonly Component: ComponentType<TodayCompositionProps>;
}
