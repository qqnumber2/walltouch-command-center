import { z } from "zod";

export const visualThemeIds = [
  "open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature",
  "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy", "living-canopy-cinematic", "aurora-falls-cinematic",
  "solstice", "orbital", "studio", "voltage", "stillwater", "playhouse", "regatta", "rainwild", "edition", "spellbound", "mixtape", "patchwork", "jarvis", "nightcap", "velvet"
] as const;

export const visualThemeIdSchema = z.enum(visualThemeIds);
export type VisualThemeId = z.infer<typeof visualThemeIdSchema>;

export type PurposeThemeId = "voltage" | "stillwater" | "playhouse";
export const worldThemeIds = ["regatta", "rainwild", "edition", "spellbound", "mixtape", "patchwork"] as const;
export type WorldThemeId = (typeof worldThemeIds)[number];
export function isWorldTheme(id: string): id is WorldThemeId { return (worldThemeIds as readonly string[]).includes(id); }
export type ConceptThemeId = "velvet" | "nightcap" | "jarvis" | "solstice" | "orbital" | "studio" | PurposeThemeId | WorldThemeId;
export function isPurposeTheme(id: string): id is PurposeThemeId {
  return id === "voltage" || id === "stillwater" || id === "playhouse";
}
export function isConceptTheme(id: string): id is ConceptThemeId {
  return id === "velvet" || id === "nightcap" || id === "jarvis" || id === "solstice" || id === "orbital" || id === "studio" || isPurposeTheme(id) || isWorldTheme(id);
}

export type ThemeCollection = "anchor" | "cinematic" | "illustrated";
export interface ThemeCatalogEntry {
  readonly id: VisualThemeId;
  readonly label: string;
  readonly collection: ThemeCollection;
}

export const themeCatalog = [
  { id: "open-house", label: "Gallery", collection: "anchor" },
  { id: "gallery-two", label: "Gallery 2", collection: "anchor" },
  { id: "colorful", label: "Prism", collection: "anchor" },
  { id: "techno", label: "Neon Forge", collection: "cinematic" },
  { id: "deep-space", label: "Starfall", collection: "cinematic" },
  { id: "deep-sea", label: "Abyssal Kingdom", collection: "cinematic" },
  { id: "fantasy", label: "Skykeep", collection: "cinematic" },
  { id: "nature", label: "Wildheart", collection: "cinematic" },
  { id: "signal-lattice", label: "Signal Lattice", collection: "illustrated" },
  { id: "bathysphere", label: "Bathysphere", collection: "illustrated" },
  { id: "moonlit-archive", label: "Moonlit Archive", collection: "illustrated" },
  { id: "living-canopy", label: "Living Canopy", collection: "illustrated" },
  { id: "living-canopy-cinematic", label: "Living Canopy Cinematic", collection: "cinematic" },
  { id: "aurora-falls-cinematic", label: "Aurora Falls", collection: "cinematic" },
  { id: "solstice", label: "Solstice", collection: "illustrated" },
  { id: "orbital", label: "Orbital", collection: "illustrated" },
  { id: "studio", label: "Studio", collection: "illustrated" },
  { id: "voltage", label: "Voltage", collection: "illustrated" },
  { id: "stillwater", label: "Stillwater", collection: "illustrated" },
  { id: "playhouse", label: "Playhouse", collection: "illustrated" },
  { id: "regatta", label: "Regatta", collection: "illustrated" },
  { id: "rainwild", label: "Rainwild", collection: "illustrated" },
  { id: "edition", label: "Edition", collection: "illustrated" },
  { id: "spellbound", label: "Spellbound", collection: "illustrated" },
  { id: "mixtape", label: "Mixtape", collection: "illustrated" },
  { id: "patchwork", label: "Patchwork", collection: "illustrated" },
  { id: "jarvis", label: "JARVIS", collection: "illustrated" },
  { id: "nightcap", label: "Nightcap", collection: "illustrated" },
  { id: "velvet", label: "Velvet Hour", collection: "illustrated" },
] as const satisfies readonly ThemeCatalogEntry[];
