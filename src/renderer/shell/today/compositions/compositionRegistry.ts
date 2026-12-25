import { velvetTodayComposition } from "./velvet/VelvetTodayComposition";
import { nightcapTodayComposition } from "./nightcap/NightcapTodayComposition";
import { jarvisTodayComposition } from "./jarvis/JarvisTodayComposition";
import type { VisualThemeId } from "../../../../shared/themeContracts";
import type { TodayCompositionDefinition } from "./TodayComposition";
import { galleryTodayComposition, galleryTwoTodayComposition } from "./open-house/GalleryTodayComposition";
import { prismTodayComposition } from "./colorful/PrismTodayComposition";
import { neonForgeTodayComposition } from "./techno/NeonForgeTodayComposition";
import { starfallTodayComposition } from "./deep-space/StarfallTodayComposition";
import { abyssalKingdomTodayComposition } from "./deep-sea/AbyssalKingdomTodayComposition";
import { skykeepTodayComposition } from "./fantasy/SkykeepTodayComposition";
import { wildheartTodayComposition } from "./nature/WildheartTodayComposition";
import { signalLatticeTodayComposition } from "./signal-lattice/SignalLatticeTodayComposition";
import { bathysphereTodayComposition } from "./bathysphere/BathysphereTodayComposition";
import { moonlitArchiveTodayComposition } from "./moonlit-archive/MoonlitArchiveTodayComposition";
import { auroraFallsTodayComposition, livingCanopyTodayComposition, livingCanopyCinematicTodayComposition } from "./living-canopy/LivingCanopyTodayComposition";
import { solsticeTodayComposition, orbitalTodayComposition, studioTodayComposition } from "./concepts/ConceptTodayComposition";

import { voltageTodayComposition, stillwaterTodayComposition, playhouseTodayComposition } from "./concepts/PurposeTodayComposition";

import { worldTodayCompositions } from "./worlds/WorldTodayComposition";

export const todayCompositionRegistry = Object.freeze({
  "open-house": galleryTodayComposition,
  "gallery-two": galleryTwoTodayComposition,
  colorful: prismTodayComposition,
  techno: neonForgeTodayComposition,
  "deep-space": starfallTodayComposition,
  "deep-sea": abyssalKingdomTodayComposition,
  fantasy: skykeepTodayComposition,
  nature: wildheartTodayComposition,
  "signal-lattice": signalLatticeTodayComposition,
  bathysphere: bathysphereTodayComposition,
  "moonlit-archive": moonlitArchiveTodayComposition,
  "living-canopy": livingCanopyTodayComposition,
  "living-canopy-cinematic": livingCanopyCinematicTodayComposition,
  "aurora-falls-cinematic": auroraFallsTodayComposition,
  solstice: solsticeTodayComposition,
  orbital: orbitalTodayComposition,
  studio: studioTodayComposition,
  voltage: voltageTodayComposition,
  stillwater: stillwaterTodayComposition,
  playhouse: playhouseTodayComposition,
  ...worldTodayCompositions,
  jarvis: jarvisTodayComposition,
  velvet: velvetTodayComposition,
  nightcap: nightcapTodayComposition
} satisfies Record<VisualThemeId, TodayCompositionDefinition>);
