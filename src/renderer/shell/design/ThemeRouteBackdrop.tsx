import type { JSX } from "react";
import type { VisualThemeId } from "../../../shared/themeContracts";
import "./theme-route-backdrop.css";

// Use the same local artwork as Home without waiting for its multi-layer decode.
// Content pages keep a single still image so scrolling never drives scenery.
export const routeArtwork = {
  "open-house": new URL("../../assets/themes/open-house/gallery-environment.webp", import.meta.url).href,
  "gallery-two": new URL("../../assets/themes/gallery-two/gallery-environment.webp", import.meta.url).href,
  "colorful": new URL("../../assets/themes/colorful/daybook-environment.webp", import.meta.url).href,
  "deep-space": new URL("../../assets/themes/deep-space/starfall-environment.webp", import.meta.url).href,
  "techno": new URL("../../assets/themes/techno/base.webp", import.meta.url).href,
  "deep-sea": new URL("../../assets/themes/deep-sea/base.webp", import.meta.url).href,
  "fantasy": new URL("../../assets/themes/fantasy/base.webp", import.meta.url).href,
  "nature": new URL("../../assets/themes/nature/base.webp", import.meta.url).href,
  "signal-lattice": new URL("../../assets/themes/signal-lattice/base.webp", import.meta.url).href,
  "bathysphere": new URL("../../assets/themes/bathysphere/environment-v2.webp", import.meta.url).href,
  "moonlit-archive": new URL("../../assets/themes/moonlit-archive/environment-v2.webp", import.meta.url).href,
  "living-canopy": new URL("../../assets/themes/living-canopy/environment-v2.webp", import.meta.url).href,
  "living-canopy-cinematic": new URL("../../assets/themes/living-canopy-cinematic/environment-v1.webp", import.meta.url).href,
  "aurora-falls-cinematic": new URL("../../assets/themes/aurora-falls-cinematic/environment-v1.webp", import.meta.url).href,
  "solstice": new URL("../../assets/themes/solstice/scene-master.webp", import.meta.url).href,
  "orbital": new URL("../../assets/themes/orbital/scene-master.webp", import.meta.url).href,
  "studio": new URL("../../assets/themes/studio/scene-master.webp", import.meta.url).href,
  "voltage": new URL("../../assets/themes/voltage/scene-master.webp", import.meta.url).href,
  "stillwater": new URL("../../assets/themes/stillwater/scene-master.webp", import.meta.url).href,
  "playhouse": new URL("../../assets/themes/playhouse/scene-master.webp", import.meta.url).href,
  "regatta": new URL("../../assets/themes/regatta/scene-master.webp", import.meta.url).href,
  "rainwild": new URL("../../assets/themes/rainwild/scene-master.webp", import.meta.url).href,
  "edition": new URL("../../assets/themes/edition/scene-master.webp", import.meta.url).href,
  "spellbound": new URL("../../assets/themes/spellbound/scene-master.webp", import.meta.url).href,
  "mixtape": new URL("../../assets/themes/mixtape/scene-master.webp", import.meta.url).href,
  "patchwork": new URL("../../assets/themes/patchwork/scene-master.webp", import.meta.url).href,
  "velvet": new URL("../../assets/themes/velvet/scene-master.webp", import.meta.url).href,
  "nightcap": new URL("../../assets/themes/nightcap/scene-master.webp", import.meta.url).href,
  "jarvis": new URL("../../assets/themes/jarvis/scene-master.webp", import.meta.url).href,
} satisfies Record<VisualThemeId, string>;

export function ThemeRouteBackdrop({ theme }: { readonly theme: VisualThemeId }): JSX.Element {
  return <div className="theme-route-backdrop" aria-hidden="true"><img src={routeArtwork[theme]} alt="" draggable={false} /><div className="theme-route-backdrop-tint" /></div>;
}

