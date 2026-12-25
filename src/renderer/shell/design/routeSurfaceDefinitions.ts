import { z } from "zod";
import { visualThemeIds, visualThemeIdSchema, type VisualThemeId } from "../../../shared/themeContracts";

export const displayFamilyByTheme = {
  "open-house": '"WallTouch Manrope"',
  "gallery-two": '"WallTouch Manrope"',
  colorful: '"WallTouch Barlow Condensed"',
  techno: '"WallTouch Space Grotesk"',
  "deep-space": '"WallTouch Manrope"',
  "deep-sea": '"WallTouch Space Grotesk"',
  fantasy: '"WallTouch Cormorant Garamond"',
  nature: '"WallTouch Manrope"',
  "signal-lattice": '"WallTouch Space Grotesk"',
  bathysphere: '"WallTouch Barlow Condensed"',
  "moonlit-archive": '"WallTouch Cormorant Garamond"',
  "living-canopy": '"WallTouch Manrope"',
  "living-canopy-cinematic": '"WallTouch Manrope"',
  "aurora-falls-cinematic": '"WallTouch Manrope"',
  solstice: '"WallTouch Cormorant Garamond"',
  orbital: '"WallTouch Space Grotesk"',
  studio: '"WallTouch Barlow Condensed"',
  voltage: '"WallTouch Space Grotesk"',
  stillwater: '"WallTouch Cormorant Garamond"',
  playhouse: '"WallTouch Manrope"',
  regatta: '"WallTouch Manrope"',
  rainwild: '"WallTouch Manrope"',
  edition: '"WallTouch Cormorant Garamond"',
  spellbound: '"WallTouch Cormorant Garamond"',
  mixtape: '"WallTouch Manrope"',
  velvet: '"WallTouch Cormorant Garamond"',
  nightcap: '"WallTouch Cormorant Garamond"',
  jarvis: '"WallTouch Space Grotesk"',
  patchwork: '"WallTouch Manrope"'
} as const satisfies Record<VisualThemeId, string>;

const displayFamilies = [
  '"WallTouch Manrope"',
  '"WallTouch Barlow Condensed"',
  '"WallTouch Space Grotesk"',
  '"WallTouch Cormorant Garamond"'
] as const;

const cornerFamilies = ["soft", "rounded", "square", "orbital", "archival", "organic"] as const;
const edgeFamilies = ["hairline", "paper-rule", "luminous", "soft"] as const;
const dockFamilies = ["floating", "integrated", "rail"] as const;
const selectionFamilies = ["fill", "underline", "ring"] as const;

export interface RouteSurfaceDefinition {
  readonly themeId: VisualThemeId;
  readonly identity: string;
  readonly surfaceAlpha: number;
  readonly readingAlpha: number;
  readonly blurPx: number;
  readonly cornerFamily: (typeof cornerFamilies)[number];
  readonly displayFamily: (typeof displayFamilies)[number];
  readonly bodyFamily: '"WallTouch Inter"';
  readonly edge: (typeof edgeFamilies)[number];
  readonly dock: (typeof dockFamilies)[number];
  readonly selection: (typeof selectionFamilies)[number];
}

export const routeSurfaceDefinitionSchema = z.strictObject({
  themeId: visualThemeIdSchema,
  identity: z.string().regex(/^[a-z]+(?:-[a-z]+)*$/),
  surfaceAlpha: z.number().min(0.18).max(0.36),
  readingAlpha: z.number().min(0.32).max(0.48),
  blurPx: z.number().int().min(0).max(32),
  cornerFamily: z.enum(cornerFamilies),
  displayFamily: z.enum(displayFamilies),
  bodyFamily: z.literal('"WallTouch Inter"'),
  edge: z.enum(edgeFamilies),
  dock: z.enum(dockFamilies),
  selection: z.enum(selectionFamilies)
}).superRefine((definition, context) => {
  if (definition.readingAlpha < definition.surfaceAlpha) {
    context.addIssue({
      code: "custom",
      path: ["readingAlpha"],
      message: "readingAlpha must not be lower than surfaceAlpha."
    });
  }
  if (definition.displayFamily !== displayFamilyByTheme[definition.themeId]) {
    context.addIssue({
      code: "custom",
      path: ["displayFamily"],
      message: `${definition.themeId} must use its assigned local display family.`
    });
  }
});

const authoredRouteSurfaceDefinitions = [
  { themeId: "open-house", identity: "gallery-glass", surfaceAlpha: 0.24, readingAlpha: 0.38, blurPx: 18, cornerFamily: "soft", displayFamily: displayFamilyByTheme["open-house"], bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "floating", selection: "fill" },
  { themeId: "gallery-two", identity: "gallery-two-glass", surfaceAlpha: 0.24, readingAlpha: 0.38, blurPx: 18, cornerFamily: "soft", displayFamily: displayFamilyByTheme["gallery-two"], bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "floating", selection: "fill" },
  { themeId: "colorful", identity: "prism-paper", surfaceAlpha: 0.22, readingAlpha: 0.36, blurPx: 12, cornerFamily: "rounded", displayFamily: displayFamilyByTheme.colorful, bodyFamily: '"WallTouch Inter"', edge: "paper-rule", dock: "integrated", selection: "underline" },
  { themeId: "techno", identity: "forge-chrome", surfaceAlpha: 0.28, readingAlpha: 0.42, blurPx: 10, cornerFamily: "square", displayFamily: displayFamilyByTheme.techno, bodyFamily: '"WallTouch Inter"', edge: "luminous", dock: "rail", selection: "ring" },
  { themeId: "deep-space", identity: "starfall-glass", surfaceAlpha: 0.2, readingAlpha: 0.34, blurPx: 22, cornerFamily: "orbital", displayFamily: displayFamilyByTheme["deep-space"], bodyFamily: '"WallTouch Inter"', edge: "luminous", dock: "floating", selection: "ring" },
  { themeId: "deep-sea", identity: "abyssal-glass", surfaceAlpha: 0.26, readingAlpha: 0.4, blurPx: 20, cornerFamily: "rounded", displayFamily: displayFamilyByTheme["deep-sea"], bodyFamily: '"WallTouch Inter"', edge: "soft", dock: "floating", selection: "fill" },
  { themeId: "fantasy", identity: "skykeep-vellum", surfaceAlpha: 0.3, readingAlpha: 0.44, blurPx: 14, cornerFamily: "archival", displayFamily: displayFamilyByTheme.fantasy, bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "integrated", selection: "underline" },
  { themeId: "nature", identity: "wildheart-organic", surfaceAlpha: 0.23, readingAlpha: 0.37, blurPx: 16, cornerFamily: "organic", displayFamily: displayFamilyByTheme.nature, bodyFamily: '"WallTouch Inter"', edge: "soft", dock: "floating", selection: "fill" },
  { themeId: "signal-lattice", identity: "lattice-panel", surfaceAlpha: 0.21, readingAlpha: 0.35, blurPx: 8, cornerFamily: "square", displayFamily: displayFamilyByTheme["signal-lattice"], bodyFamily: '"WallTouch Inter"', edge: "luminous", dock: "rail", selection: "ring" },
  { themeId: "bathysphere", identity: "bathysphere-brass", surfaceAlpha: 0.29, readingAlpha: 0.43, blurPx: 18, cornerFamily: "rounded", displayFamily: displayFamilyByTheme.bathysphere, bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "integrated", selection: "ring" },
  { themeId: "moonlit-archive", identity: "archive-vellum", surfaceAlpha: 0.31, readingAlpha: 0.45, blurPx: 12, cornerFamily: "archival", displayFamily: displayFamilyByTheme["moonlit-archive"], bodyFamily: '"WallTouch Inter"', edge: "paper-rule", dock: "integrated", selection: "underline" },
  { themeId: "living-canopy", identity: "canopy-glass", surfaceAlpha: 0.25, readingAlpha: 0.39, blurPx: 18, cornerFamily: "organic", displayFamily: displayFamilyByTheme["living-canopy"], bodyFamily: '"WallTouch Inter"', edge: "soft", dock: "floating", selection: "fill" },
  { themeId: "living-canopy-cinematic", identity: "canopy-cinematic-glass", surfaceAlpha: 0.25, readingAlpha: 0.39, blurPx: 18, cornerFamily: "organic", displayFamily: displayFamilyByTheme["living-canopy-cinematic"], bodyFamily: '"WallTouch Inter"', edge: "soft", dock: "floating", selection: "fill" },
  { themeId: "aurora-falls-cinematic", identity: "aurora-falls-glass", surfaceAlpha: 0.25, readingAlpha: 0.39, blurPx: 18, cornerFamily: "organic", displayFamily: displayFamilyByTheme["aurora-falls-cinematic"], bodyFamily: '"WallTouch Inter"', edge: "soft", dock: "floating", selection: "fill" },
  { themeId: "solstice", identity: "solstice-plaster", surfaceAlpha: 0.3, readingAlpha: 0.44, blurPx: 12, cornerFamily: "soft", displayFamily: displayFamilyByTheme.solstice, bodyFamily: '"WallTouch Inter"', edge: "soft", dock: "integrated", selection: "underline" },
  { themeId: "orbital", identity: "orbital-console", surfaceAlpha: 0.28, readingAlpha: 0.42, blurPx: 18, cornerFamily: "orbital", displayFamily: displayFamilyByTheme.orbital, bodyFamily: '"WallTouch Inter"', edge: "luminous", dock: "integrated", selection: "ring" },
  { themeId: "studio", identity: "studio-paper", surfaceAlpha: 0.3, readingAlpha: 0.44, blurPx: 10, cornerFamily: "rounded", displayFamily: displayFamilyByTheme.studio, bodyFamily: '"WallTouch Inter"', edge: "paper-rule", dock: "integrated", selection: "fill" },
  { themeId: "voltage", identity: "voltage-marble", surfaceAlpha: 0.24, readingAlpha: 0.38, blurPx: 16, cornerFamily: "soft", displayFamily: displayFamilyByTheme.voltage, bodyFamily: '"WallTouch Inter"', edge: "luminous", dock: "integrated", selection: "underline" },
  { themeId: "stillwater", identity: "stillwater-garden", surfaceAlpha: 0.2, readingAlpha: 0.34, blurPx: 12, cornerFamily: "organic", displayFamily: displayFamilyByTheme.stillwater, bodyFamily: '"WallTouch Inter"', edge: "soft", dock: "integrated", selection: "underline" },
  { themeId: "playhouse", identity: "playhouse-paper", surfaceAlpha: 0.3, readingAlpha: 0.44, blurPx: 10, cornerFamily: "rounded", displayFamily: displayFamilyByTheme.playhouse, bodyFamily: '"WallTouch Inter"', edge: "paper-rule", dock: "integrated", selection: "fill" },
  { themeId: "regatta", identity: "regatta-world", surfaceAlpha: 0.26, readingAlpha: 0.4, blurPx: 10, cornerFamily: "soft", displayFamily: displayFamilyByTheme.regatta, bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "integrated", selection: "underline" },
  { themeId: "rainwild", identity: "rainwild-world", surfaceAlpha: 0.26, readingAlpha: 0.4, blurPx: 10, cornerFamily: "soft", displayFamily: displayFamilyByTheme.rainwild, bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "integrated", selection: "underline" },
  { themeId: "edition", identity: "edition-world", surfaceAlpha: 0.26, readingAlpha: 0.4, blurPx: 10, cornerFamily: "square", displayFamily: displayFamilyByTheme.edition, bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "integrated", selection: "underline" },
  { themeId: "spellbound", identity: "spellbound-world", surfaceAlpha: 0.26, readingAlpha: 0.4, blurPx: 10, cornerFamily: "soft", displayFamily: displayFamilyByTheme.spellbound, bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "integrated", selection: "underline" },
  { themeId: "mixtape", identity: "mixtape-world", surfaceAlpha: 0.26, readingAlpha: 0.4, blurPx: 10, cornerFamily: "soft", displayFamily: displayFamilyByTheme.mixtape, bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "integrated", selection: "underline" },
  { themeId: "patchwork", identity: "patchwork-world", surfaceAlpha: 0.26, readingAlpha: 0.4, blurPx: 10, cornerFamily: "soft", displayFamily: displayFamilyByTheme.patchwork, bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "integrated", selection: "underline" },
  { themeId: "jarvis", identity: "jarvis-console", surfaceAlpha: 0.28, readingAlpha: 0.42, blurPx: 18, cornerFamily: "orbital", displayFamily: displayFamilyByTheme.jarvis, bodyFamily: '"WallTouch Inter"', edge: "luminous", dock: "integrated", selection: "ring" },
  { themeId: "nightcap", identity: "nightcap-lounge", surfaceAlpha: 0.26, readingAlpha: 0.4, blurPx: 10, cornerFamily: "archival", displayFamily: displayFamilyByTheme.nightcap, bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "integrated", selection: "underline" },
  { themeId: "velvet", identity: "velvet-stage", surfaceAlpha: 0.26, readingAlpha: 0.4, blurPx: 10, cornerFamily: "archival", displayFamily: displayFamilyByTheme.velvet, bodyFamily: '"WallTouch Inter"', edge: "hairline", dock: "integrated", selection: "underline" },
] as const satisfies readonly RouteSurfaceDefinition[];

export function parseRouteSurfaceDefinitions(candidate: unknown): readonly RouteSurfaceDefinition[] {
  const parsed = z.array(routeSurfaceDefinitionSchema).parse(candidate) as RouteSurfaceDefinition[];
  const ids = parsed.map(({ themeId }) => themeId);
  const duplicate = ids.find((id, index) => ids.indexOf(id) !== index);
  if (duplicate) throw new Error(`Duplicate route surface definition: ${duplicate}`);
  if (ids.length !== visualThemeIds.length || ids.some((id, index) => id !== visualThemeIds[index])) {
    throw new Error(`Route surface coverage must exactly match: ${visualThemeIds.join(", ")}`);
  }
  const identities = parsed.map(({ identity }) => identity);
  const duplicateIdentity = identities.find((identity, index) => identities.indexOf(identity) !== index);
  if (duplicateIdentity) throw new Error(`Duplicate route surface identity: ${duplicateIdentity}`);
  return Object.freeze(parsed.map((definition) => Object.freeze(definition)));
}

export const routeSurfaceDefinitions = parseRouteSurfaceDefinitions(authoredRouteSurfaceDefinitions);

export function routeSurfaceForTheme(id: VisualThemeId): RouteSurfaceDefinition {
  const definition = routeSurfaceDefinitions.find((candidate) => candidate.themeId === id);
  if (!definition) throw new Error(`Unknown route surface theme: ${id}`);
  return definition;
}
