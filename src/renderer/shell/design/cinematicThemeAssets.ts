import { type VisualThemeId } from "../../../shared/themeContracts";

export type MotionLevel = "still" | "ambient" | "cinematic";

export interface CinematicThemeAsset {
  readonly loop: string;
  readonly poster: string;
  readonly legacyVariant: boolean;
}

export const cinematicThemeAssets: Readonly<Partial<Record<VisualThemeId, CinematicThemeAsset>>> = Object.freeze({
  voltage: { loop: new URL("../../assets/themes/voltage/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/voltage/scene-master.webp", import.meta.url).href, legacyVariant: false },
  stillwater: { loop: new URL("../../assets/themes/stillwater/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/stillwater/scene-master.webp", import.meta.url).href, legacyVariant: false },
  playhouse: { loop: new URL("../../assets/themes/playhouse/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/playhouse/scene-master.webp", import.meta.url).href, legacyVariant: false },
  solstice: { loop: new URL("../../assets/themes/solstice/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/solstice/scene-master.webp", import.meta.url).href, legacyVariant: false },
  orbital: { loop: new URL("../../assets/themes/orbital/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/orbital/scene-master.webp", import.meta.url).href, legacyVariant: false },
  studio: { loop: new URL("../../assets/themes/studio/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/studio/scene-master.webp", import.meta.url).href, legacyVariant: false },
  "open-house": { loop: new URL("../../assets/themes/open-house/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/open-house/gallery-environment.webp", import.meta.url).href, legacyVariant: false },
  "gallery-two": { loop: new URL("../../assets/themes/gallery-two/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/gallery-two/gallery-environment.webp", import.meta.url).href, legacyVariant: false },
  colorful: { loop: new URL("../../assets/themes/colorful/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/colorful/daybook-environment.webp", import.meta.url).href, legacyVariant: false },
  techno: { loop: new URL("../../assets/themes/techno/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/techno/base.webp", import.meta.url).href, legacyVariant: false },
  "deep-space": { loop: new URL("../../assets/themes/deep-space/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/deep-space/starfall-environment.webp", import.meta.url).href, legacyVariant: false },
  "deep-sea": { loop: new URL("../../assets/themes/deep-sea/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/deep-sea/base.webp", import.meta.url).href, legacyVariant: false },
  fantasy: { loop: new URL("../../assets/themes/fantasy/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/fantasy/base.webp", import.meta.url).href, legacyVariant: false },
  nature: { loop: new URL("../../assets/themes/nature/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/nature/base.webp", import.meta.url).href, legacyVariant: false },
  "signal-lattice": { loop: new URL("../../assets/themes/signal-lattice/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/signal-lattice/base.webp", import.meta.url).href, legacyVariant: false },
  bathysphere: { loop: new URL("../../assets/themes/bathysphere/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/bathysphere/environment-v2.webp", import.meta.url).href, legacyVariant: false },
  "moonlit-archive": { loop: new URL("../../assets/themes/moonlit-archive/cinematic-loop-v1.mp4", import.meta.url).href, poster: new URL("../../assets/themes/moonlit-archive/environment-v2.webp", import.meta.url).href, legacyVariant: false },
  "living-canopy": { loop: new URL("../../assets/themes/living-canopy-cinematic/loop.mp4", import.meta.url).href, poster: new URL("../../assets/themes/living-canopy/environment-v2.webp", import.meta.url).href, legacyVariant: false },
  "living-canopy-cinematic": { loop: new URL("../../assets/themes/living-canopy-cinematic/loop.mp4", import.meta.url).href, poster: new URL("../../assets/themes/living-canopy-cinematic/environment-v1.webp", import.meta.url).href, legacyVariant: true },
  "aurora-falls-cinematic": { loop: new URL("../../assets/themes/aurora-falls-cinematic/loop.mp4", import.meta.url).href, poster: new URL("../../assets/themes/aurora-falls-cinematic/environment-v1.webp", import.meta.url).href, legacyVariant: true }
} satisfies Readonly<Partial<Record<VisualThemeId, CinematicThemeAsset>>>);

/** New themes opt in only at Cinematic; dedicated variants retain their existing Still/Ambient mounting behavior. */
export function shouldMountCinematicThemeBackground(themeId: VisualThemeId, motionLevel: MotionLevel): boolean {
  const asset = cinematicThemeAssets[themeId];
  return Boolean(asset && (asset.legacyVariant || motionLevel === "cinematic"));
}

export function isLegacyCinematicTheme(themeId: VisualThemeId): boolean {
  return cinematicThemeAssets[themeId]?.legacyVariant ?? false;
}
