import { z } from "zod";
import { visualThemeIdSchema, type VisualThemeId } from "../../../shared/themeContracts";
import type { AssetRole } from "../../../shared/themeManifest";
import { scenePlanForId } from "./scenePlans";

const unit = z.number().finite().min(0).max(1);
const normalizedPoint = z.strictObject({ x: unit, y: unit });
const normalizedExtent = z.strictObject({ x: unit, y: unit });
const normalizedRect = z.strictObject({ x: unit, y: unit, width: unit.positive(), height: unit.positive() })
  .refine((rect) => rect.x + rect.width <= 1 && rect.y + rect.height <= 1, "Corridor must remain within the stage.");
const assetId = z.string().regex(/^[a-z0-9][a-z0-9-]*$/);
const retainedPackages: Partial<Record<VisualThemeId, { label: string; basePlate: string; midground: readonly string[]; description: string }>> = {
  velvet: { label: "Velvet Hour", basePlate: "velvet-scene-master", midground: [], description: "Velvet jazz club" },
  nightcap: { label: "Nightcap", basePlate: "nightcap-scene-master", midground: [], description: "London speakeasy" },
  jarvis: { label: "JARVIS", basePlate: "jarvis-scene-master", midground: [], description: "original vector command center" },
  regatta: { label: "Regatta", basePlate: "regatta-scene-master", midground: [], description: "approved scene master" },
  rainwild: { label: "Rainwild", basePlate: "rainwild-scene-master", midground: [], description: "approved scene master" },
  edition: { label: "Edition", basePlate: "edition-scene-master", midground: [], description: "approved scene master" },
  spellbound: { label: "Spellbound", basePlate: "spellbound-scene-master", midground: [], description: "approved scene master" },
  mixtape: { label: "Mixtape", basePlate: "mixtape-scene-master", midground: [], description: "approved scene master" },
  patchwork: { label: "Patchwork", basePlate: "patchwork-scene-master", midground: [], description: "approved scene master" },
  voltage: { label: "Voltage", basePlate: "voltage-scene-master", midground: [], description: "approved scene master" },
  stillwater: { label: "Stillwater", basePlate: "stillwater-scene-master", midground: [], description: "approved scene master" },
  playhouse: { label: "Playhouse", basePlate: "playhouse-scene-master", midground: [], description: "approved scene master" },
  solstice: { label: "Solstice", basePlate: "solstice-scene-master", midground: [], description: "approved scene master" },
  orbital: { label: "Orbital", basePlate: "orbital-scene-master", midground: [], description: "approved scene master" },
  studio: { label: "Studio", basePlate: "studio-scene-master", midground: [], description: "approved scene master" },
  "bathysphere": { label: "Bathysphere v2", basePlate: "bathysphere-environment-v2", midground: ["bathysphere-jellyfish-v2"], description: "environment and retained jellyfish" },
  "living-canopy": { label: "Living Canopy v2", basePlate: "canopy-environment-v2", midground: ["canopy-foliage-v2"], description: "environment and retained foliage" },
  "living-canopy-cinematic": { label: "Living Canopy Cinematic", basePlate: "canopy-cinematic-environment-v1", midground: ["canopy-cinematic-foliage-v1"], description: "environment and retained foliage" },
  "aurora-falls-cinematic": { label: "Aurora Falls", basePlate: "aurora-falls-environment-v1", midground: [], description: "cinematic environment" },
  "moonlit-archive": { label: "Moonlit Archive v2", basePlate: "archive-environment-v2", midground: ["archive-astrolabe-v2", "archive-page-v2"], description: "environment and retained astrolabe and page" }
};

const bindingSchema = z.strictObject({
  recipeId: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  assetIds: z.array(assetId).min(1),
  pivot: normalizedPoint,
  overscan: normalizedExtent,
  extent: normalizedExtent,
  corridor: normalizedRect
});

const themeCompositionSchema = z.strictObject({
  themeId: visualThemeIdSchema,
  scenePlanId: z.string().regex(/^scene-v1\/[a-z0-9-]+$/),
  layers: z.strictObject({
    basePlate: assetId,
    header: assetId.nullable(),
    frame: assetId.nullable(),
    midground: z.array(assetId),
    foreground: z.array(assetId)
  }),
  frame: z.strictObject({
    capInsets: z.strictObject({
      top: z.number().int().nonnegative(),
      right: z.number().int().nonnegative(),
      bottom: z.number().int().nonnegative(),
      left: z.number().int().nonnegative()
    }),
    legalSpans: z.array(z.enum(["4x3", "4x2", "2x3", "2x2", "1x2"])).length(5)
  }),
  bindings: z.array(bindingSchema)
}).superRefine((theme, context) => {
  if (theme.scenePlanId !== `scene-v1/${theme.themeId}`) {
    context.addIssue({ code: "custom", path: ["scenePlanId"], message: "Scene plan must match theme." });
  }
  const retained = retainedPackages[theme.themeId];
  if (retained) {
    if (theme.layers.header !== null || theme.layers.frame !== null) context.addIssue({ code: "custom", path: ["layers"], message: `${retained.label} must retire legacy header and frame layers.` });
    if (theme.layers.basePlate !== retained.basePlate || theme.layers.midground.length !== retained.midground.length || theme.layers.midground.some((id, index) => id !== retained.midground[index]) || theme.layers.foreground.length !== 0 || theme.bindings.length !== 0) {
      context.addIssue({ code: "custom", path: ["layers"], message: `${retained.label} must use only its ${retained.description} layers.` });
    }
  } else if (theme.layers.header === null || theme.layers.frame === null) {
    context.addIssue({ code: "custom", path: ["layers"], message: "Only retained v2 packages may omit header and frame layers." });
  }
  const legalSpans = new Set(theme.frame.legalSpans);
  if (legalSpans.size !== 5) context.addIssue({ code: "custom", path: ["frame", "legalSpans"], message: "Legal spans must be unique and complete." });
  const recipeIds = new Set<string>();
  for (const [index, binding] of theme.bindings.entries()) {
    if (recipeIds.has(binding.recipeId)) context.addIssue({ code: "custom", path: ["bindings", index, "recipeId"], message: "Duplicate recipe binding." });
    recipeIds.add(binding.recipeId);
    if (new Set(binding.assetIds).size !== binding.assetIds.length) context.addIssue({ code: "custom", path: ["bindings", index, "assetIds"], message: "Duplicate asset binding." });
  }
});

const runtimeThemeCompositionSchema = z.strictObject({
  schemaVersion: z.literal(1),
  themes: z.array(themeCompositionSchema).min(1)
});

export type RuntimeThemeComposition = z.infer<typeof runtimeThemeCompositionSchema>;
export type RuntimeThemePackage = RuntimeThemeComposition["themes"][number];

export interface CompositionAssetFact {
  readonly id: string;
  readonly themeId: VisualThemeId;
  readonly role: AssetRole;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
  }
  return value;
}

export function parseRuntimeThemeComposition(candidate: unknown, manifestAssets: readonly CompositionAssetFact[]): RuntimeThemeComposition {
  const parsed = runtimeThemeCompositionSchema.safeParse(candidate);
  if (!parsed.success) throw new Error(`Invalid composition: ${parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ")}`);

  const themeIds = new Set<VisualThemeId>();
  const manifestById = new Map<string, CompositionAssetFact>();
  for (const asset of manifestAssets) {
    if (manifestById.has(asset.id)) throw new Error(`Invalid composition: duplicate manifest asset ${asset.id}`);
    manifestById.set(asset.id, asset);
  }
  const referenced = new Set<string>();
  for (const theme of parsed.data.themes) {
    if (themeIds.has(theme.themeId)) throw new Error(`Invalid composition: duplicate theme ${theme.themeId}`);
    themeIds.add(theme.themeId);
    const layerIds = [theme.layers.basePlate, theme.layers.header, theme.layers.frame, ...theme.layers.midground, ...theme.layers.foreground].filter((id): id is string => id !== null);
    if (new Set(layerIds).size !== layerIds.length) throw new Error(`Invalid composition: duplicate layer asset for ${theme.themeId}`);
    const scenePlan = scenePlanForId(theme.scenePlanId);
    const expectedRecipeIds = new Set(scenePlan.recipes.map((recipe) => recipe.id));
    const boundRecipeIds = new Set(theme.bindings.map((binding) => binding.recipeId));
    for (const binding of theme.bindings) {
      const recipe = scenePlan.recipes.find((candidateRecipe) => candidateRecipe.id === binding.recipeId);
      if (!recipe) throw new Error(`Invalid composition: unknown scene recipe ${binding.recipeId}`);
      const expectedAssetCount = recipe.cinematicIds.length;
      if (binding.assetIds.length !== expectedAssetCount) {
        throw new Error(`Invalid composition: recipe ${binding.recipeId} requires exactly ${expectedAssetCount} cinematic asset${expectedAssetCount === 1 ? "" : "s"}`);
      }
    }
    const ownsRetainedLayers = retainedPackages[theme.themeId] !== undefined;
    if (!ownsRetainedLayers && (boundRecipeIds.size !== expectedRecipeIds.size || [...expectedRecipeIds].some((recipeId) => !boundRecipeIds.has(recipeId)))) {
      throw new Error(`Invalid composition: bindings must match the complete production recipe set for ${theme.scenePlanId}`);
    }
    for (const assetIdValue of [...layerIds, ...theme.bindings.flatMap((binding) => binding.assetIds)]) {
      const fact = manifestById.get(assetIdValue);
      if (!fact) throw new Error(`Invalid composition: missing asset ${assetIdValue}`);
      if (fact.themeId !== theme.themeId) throw new Error(`Invalid composition: same-theme binding required for ${assetIdValue}`);
      referenced.add(assetIdValue);
    }
  }
  for (const asset of manifestAssets) {
    if (!referenced.has(asset.id) && asset.role !== "fallback") throw new Error(`Invalid composition: orphan manifest asset ${asset.id}`);
  }
  return deepFreeze(structuredClone(parsed.data));
}

export function packageForTheme(composition: RuntimeThemeComposition, theme: VisualThemeId): RuntimeThemePackage | null {
  return composition.themes.find((entry) => entry.themeId === theme) ?? null;
}
