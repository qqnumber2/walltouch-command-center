import { z } from "zod";
import { todayCompositionIds } from "../today/compositions/TodayComposition";
import { visualThemeIds, visualThemeIdSchema, type VisualThemeId } from "../../../shared/themeContracts";

export const todayRegionOrder = ["hero", "now-next", "signals", "living"] as const;

export const dependableDisplayFamilies = [
  '"Segoe UI Variable Display", "Segoe UI", sans-serif',
  '"Bahnschrift SemiCondensed", "Bahnschrift", "Segoe UI", sans-serif',
  '"Bahnschrift", "Segoe UI", sans-serif',
  'Georgia, "Times New Roman", serif',
  '"Segoe UI Variable Text", "Segoe UI", sans-serif'
] as const;

export interface ThemeLayoutDefinition {
  readonly id: VisualThemeId;
  readonly today: {
    readonly kind: (typeof todayCompositionIds)[VisualThemeId];
    readonly maturity: "authored-v2";
    readonly regionOrder: typeof todayRegionOrder;
    readonly heroAnchor: "upper-left" | "masthead" | "orbital-center" | "upper-center";
    readonly emphasis: "weather" | "agenda" | "signals" | "balanced";
    readonly actionPlacement: "semantic-region";
  };
  readonly material: {
    readonly surfaceAlpha: number;
    readonly readingAlpha: number;
    readonly edge: "hairline" | "paper-rule" | "luminous" | "soft";
  };
  readonly typography: {
    readonly displayFamily: (typeof dependableDisplayFamilies)[number];
    readonly clockWeight: 300 | 400 | 500 | 600 | 700;
    readonly headingTrackingEm: number;
  };
}

const regionOrderSchema = z.tuple([
  z.literal("hero"),
  z.literal("now-next"),
  z.literal("signals"),
  z.literal("living")
]);

export const themeLayoutDefinitionSchema = z.strictObject({
  id: visualThemeIdSchema,
  today: z.strictObject({
    kind: z.enum(todayCompositionIds),
    maturity: z.literal("authored-v2"),
    regionOrder: regionOrderSchema,
    heroAnchor: z.enum(["upper-left", "masthead", "orbital-center", "upper-center"]),
    emphasis: z.enum(["weather", "agenda", "signals", "balanced"]),
    actionPlacement: z.literal("semantic-region")
  }),
  material: z.strictObject({
    surfaceAlpha: z.number().min(0.18).max(0.36),
    readingAlpha: z.number().min(0.32).max(0.48),
    edge: z.enum(["hairline", "paper-rule", "luminous", "soft"])
  }),
  typography: z.strictObject({
    displayFamily: z.enum(dependableDisplayFamilies),
    clockWeight: z.union([z.literal(300), z.literal(400), z.literal(500), z.literal(600), z.literal(700)]),
    headingTrackingEm: z.number().min(-0.04).max(0.12)
  })
}).superRefine((definition, context) => {
  const compositionId = todayCompositionIds[definition.id];
  if (definition.today.kind !== compositionId) {
    context.addIssue({ code: "custom", path: ["today", "kind"], message: `${definition.id} must use ${compositionId}.` });
  }
  if (definition.material.readingAlpha < definition.material.surfaceAlpha) {
    context.addIssue({ code: "custom", path: ["material", "readingAlpha"], message: "readingAlpha must not be lower than surfaceAlpha." });
  }
});

export const themeLayoutDefinitions = [
  { id: "open-house", today: { kind: todayCompositionIds["open-house"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-left", emphasis: "weather", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.24, readingAlpha: 0.38, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[0], clockWeight: 300, headingTrackingEm: 0.02 } },
  { id: "gallery-two", today: { kind: todayCompositionIds["gallery-two"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-left", emphasis: "weather", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.24, readingAlpha: 0.38, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[0], clockWeight: 300, headingTrackingEm: 0.02 } },
  { id: "colorful", today: { kind: todayCompositionIds["colorful"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "masthead", emphasis: "agenda", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.22, readingAlpha: 0.36, edge: "paper-rule" }, typography: { displayFamily: dependableDisplayFamilies[1], clockWeight: 700, headingTrackingEm: 0.04 } },
  { id: "techno", today: { kind: todayCompositionIds["techno"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-center", emphasis: "signals", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.28, readingAlpha: 0.42, edge: "luminous" }, typography: { displayFamily: dependableDisplayFamilies[2], clockWeight: 600, headingTrackingEm: 0.08 } },
  { id: "deep-space", today: { kind: todayCompositionIds["deep-space"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "orbital-center", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.2, readingAlpha: 0.34, edge: "luminous" }, typography: { displayFamily: dependableDisplayFamilies[0], clockWeight: 400, headingTrackingEm: 0.1 } },
  { id: "deep-sea", today: { kind: todayCompositionIds["deep-sea"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-center", emphasis: "weather", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.26, readingAlpha: 0.4, edge: "soft" }, typography: { displayFamily: dependableDisplayFamilies[4], clockWeight: 500, headingTrackingEm: 0.03 } },
  { id: "fantasy", today: { kind: todayCompositionIds["fantasy"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-left", emphasis: "agenda", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.3, readingAlpha: 0.44, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[3], clockWeight: 400, headingTrackingEm: 0.01 } },
  { id: "nature", today: { kind: todayCompositionIds["nature"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-left", emphasis: "weather", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.23, readingAlpha: 0.37, edge: "soft" }, typography: { displayFamily: dependableDisplayFamilies[4], clockWeight: 400, headingTrackingEm: 0.025 } },
  { id: "signal-lattice", today: { kind: todayCompositionIds["signal-lattice"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-center", emphasis: "signals", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.21, readingAlpha: 0.35, edge: "luminous" }, typography: { displayFamily: dependableDisplayFamilies[2], clockWeight: 500, headingTrackingEm: 0.09 } },
  { id: "bathysphere", today: { kind: todayCompositionIds["bathysphere"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "orbital-center", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.29, readingAlpha: 0.43, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[1], clockWeight: 500, headingTrackingEm: 0.045 } },
  { id: "moonlit-archive", today: { kind: todayCompositionIds["moonlit-archive"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-left", emphasis: "agenda", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.31, readingAlpha: 0.45, edge: "paper-rule" }, typography: { displayFamily: dependableDisplayFamilies[3], clockWeight: 400, headingTrackingEm: 0.015 } },
  { id: "living-canopy", today: { kind: todayCompositionIds["living-canopy"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-center", emphasis: "weather", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.25, readingAlpha: 0.39, edge: "soft" }, typography: { displayFamily: dependableDisplayFamilies[0], clockWeight: 300, headingTrackingEm: 0.035 } },
  { id: "living-canopy-cinematic", today: { kind: todayCompositionIds["living-canopy-cinematic"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-center", emphasis: "weather", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.25, readingAlpha: 0.39, edge: "soft" }, typography: { displayFamily: dependableDisplayFamilies[0], clockWeight: 300, headingTrackingEm: 0.035 } },
  { id: "aurora-falls-cinematic", today: { kind: todayCompositionIds["aurora-falls-cinematic"], maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-center", emphasis: "weather", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.25, readingAlpha: 0.39, edge: "soft" }, typography: { displayFamily: dependableDisplayFamilies[0], clockWeight: 300, headingTrackingEm: 0.035 } },
  { id: "solstice", today: { kind: todayCompositionIds.solstice, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-center", emphasis: "agenda", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.3, readingAlpha: 0.44, edge: "soft" }, typography: { displayFamily: dependableDisplayFamilies[3], clockWeight: 400, headingTrackingEm: 0.02 } },
  { id: "orbital", today: { kind: todayCompositionIds.orbital, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "orbital-center", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.28, readingAlpha: 0.42, edge: "luminous" }, typography: { displayFamily: dependableDisplayFamilies[2], clockWeight: 400, headingTrackingEm: 0.08 } },
  { id: "studio", today: { kind: todayCompositionIds.studio, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "masthead", emphasis: "agenda", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.3, readingAlpha: 0.44, edge: "paper-rule" }, typography: { displayFamily: dependableDisplayFamilies[1], clockWeight: 700, headingTrackingEm: 0.02 } },
  { id: "voltage", today: { kind: todayCompositionIds.voltage, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-left", emphasis: "signals", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.24, readingAlpha: 0.38, edge: "luminous" }, typography: { displayFamily: dependableDisplayFamilies[2], clockWeight: 600, headingTrackingEm: 0.1 } },
  { id: "stillwater", today: { kind: todayCompositionIds.stillwater, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-left", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.2, readingAlpha: 0.34, edge: "soft" }, typography: { displayFamily: dependableDisplayFamilies[3], clockWeight: 400, headingTrackingEm: 0.035 } },
  { id: "playhouse", today: { kind: todayCompositionIds.playhouse, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "masthead", emphasis: "agenda", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.3, readingAlpha: 0.44, edge: "paper-rule" }, typography: { displayFamily: dependableDisplayFamilies[1], clockWeight: 600, headingTrackingEm: 0.02 } },
  { id: "regatta", today: { kind: todayCompositionIds.regatta, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "masthead", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.26, readingAlpha: 0.4, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[0], clockWeight: 400, headingTrackingEm: 0.02 } },
  { id: "rainwild", today: { kind: todayCompositionIds.rainwild, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "masthead", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.26, readingAlpha: 0.4, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[0], clockWeight: 400, headingTrackingEm: 0.02 } },
  { id: "edition", today: { kind: todayCompositionIds.edition, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "masthead", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.26, readingAlpha: 0.4, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[3], clockWeight: 400, headingTrackingEm: 0.02 } },
  { id: "spellbound", today: { kind: todayCompositionIds.spellbound, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "masthead", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.26, readingAlpha: 0.4, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[3], clockWeight: 400, headingTrackingEm: 0.02 } },
  { id: "mixtape", today: { kind: todayCompositionIds.mixtape, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "masthead", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.26, readingAlpha: 0.4, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[0], clockWeight: 400, headingTrackingEm: 0.02 } },
  { id: "patchwork", today: { kind: todayCompositionIds.patchwork, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "masthead", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.26, readingAlpha: 0.4, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[0], clockWeight: 400, headingTrackingEm: 0.02 } },
  { id: "jarvis", today: { kind: todayCompositionIds.jarvis, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "orbital-center", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.28, readingAlpha: 0.42, edge: "luminous" }, typography: { displayFamily: dependableDisplayFamilies[2], clockWeight: 400, headingTrackingEm: 0.08 } },
  { id: "nightcap", today: { kind: todayCompositionIds.nightcap, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-center", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.26, readingAlpha: 0.4, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[3], clockWeight: 400, headingTrackingEm: 0.02 } },
  { id: "velvet", today: { kind: todayCompositionIds.velvet, maturity: "authored-v2", regionOrder: todayRegionOrder, heroAnchor: "upper-center", emphasis: "balanced", actionPlacement: "semantic-region" }, material: { surfaceAlpha: 0.26, readingAlpha: 0.4, edge: "hairline" }, typography: { displayFamily: dependableDisplayFamilies[3], clockWeight: 400, headingTrackingEm: 0.02 } },
] as const satisfies readonly ThemeLayoutDefinition[];

export function parseThemeLayoutDefinitions(candidate: unknown): readonly ThemeLayoutDefinition[] {
  const parsed = z.array(themeLayoutDefinitionSchema).parse(candidate) as ThemeLayoutDefinition[];
  const ids = parsed.map(({ id }) => id);
  const duplicate = ids.find((id, index) => ids.indexOf(id) !== index);
  if (duplicate) throw new Error(`Duplicate theme layout definition: ${duplicate}`);
  if (ids.length !== visualThemeIds.length || ids.some((id, index) => id !== visualThemeIds[index])) {
    throw new Error(`Theme layout coverage must exactly match: ${visualThemeIds.join(", ")}`);
  }
  return Object.freeze(parsed.map((definition) => Object.freeze(definition)));
}

const validatedThemeLayoutDefinitions = parseThemeLayoutDefinitions(themeLayoutDefinitions);

export function layoutForTheme(id: VisualThemeId): ThemeLayoutDefinition {
  const definition = validatedThemeLayoutDefinitions.find((candidate) => candidate.id === id);
  if (!definition) throw new Error(`Unknown theme layout: ${id}`);
  return definition;
}
