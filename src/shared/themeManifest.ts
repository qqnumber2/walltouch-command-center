import { z } from "zod";
import { visualThemeIdSchema, type VisualThemeId } from "./themeContracts";

const unitInterval = z.number().finite().min(0).max(1);
const relativePath = z.string().regex(/^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))(?!.*\/\/)(?!.*(?:^|\/)\.(?:\/|$))[A-Za-z0-9._/-]+$/, "Use a local normalized relative path.");
const hash = z.string().regex(/^[a-f0-9]{64}$/i, "Use a SHA-256 hash.");
const geometry = z.strictObject({ x: unitInterval, y: unitInterval });
const rectangle = z.strictObject({ x: unitInterval, y: unitInterval, width: unitInterval.positive(), height: unitInterval.positive() }).refine((value) => value.x + value.width <= 1 && value.y + value.height <= 1, "Rectangle must remain within the unit canvas.");
const fallback = z.strictObject({ kind: z.literal("flat-semantic-v1") });

export const assetFormatSchema = z.enum(["webp", "avif", "svg", "png"]);
export type AssetFormat = z.infer<typeof assetFormatSchema>;
export const assetRoleSchema = z.enum(["basePlate", "midground", "foreground", "frame", "fallback"]);
export type AssetRole = z.infer<typeof assetRoleSchema>;

export const themeAssetSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]*$/), themeId: visualThemeIdSchema, role: assetRoleSchema,
  relativePath, width: z.number().int().positive(), height: z.number().int().positive(), format: assetFormatSchema,
  compressedBytes: z.number().int().positive(), decodedBytes: z.number().int().positive(), sha256: hash,
  crop: z.enum(["cover", "contain", "none"]), focalAnchor: geometry, safeAreas: z.array(rectangle),
  gridAnchors: z.array(z.strictObject({ id: z.string().min(1), x: unitInterval, y: unitInterval })),
  foregroundOcclusion: z.enum(["none", "behind-interface", "peripheral-only"]),
  ownership: z.string().min(1), generationMethod: z.string().min(1), license: z.string().min(1),
  promptRecord: z.string().min(1), provenance: z.string().min(1), accessibilityFallback: fallback,
  hasTransparency: z.boolean(), alphaMin: unitInterval, alphaMax: unitInterval
}).superRefine((asset, context) => {
  if (asset.alphaMin > asset.alphaMax) context.addIssue({ code: "custom", message: "alphaMin must not exceed alphaMax." });
  if (!asset.hasTransparency && (asset.alphaMin !== 1 || asset.alphaMax !== 1)) context.addIssue({ code: "custom", message: "Opaque assets require alpha bounds of 1." });
  if (asset.hasTransparency && asset.alphaMin === 1 && asset.alphaMax === 1) context.addIssue({ code: "custom", message: "Transparent assets require a non-opaque alpha bound." });
  if (!asset.relativePath.endsWith(`.${asset.format}`)) context.addIssue({ code: "custom", message: "Path extension must match format." });
});

export const themeManifestSchema = z.strictObject({ assets: z.array(themeAssetSchema).min(1) });
export type ThemeManifest = z.infer<typeof themeManifestSchema>;

export interface SvgSafetyFacts {
  sanitized: boolean; inert: boolean; hasScripts: boolean; hasEventHandlers: boolean; hasExternalReferences: boolean;
  hasLinks: boolean; hasFonts: boolean; hasAnimation: boolean; hasForeignObject: boolean; hasUnsupportedFilters: boolean;
}
export interface InjectedFileFact {
  relativePath: string; format: AssetFormat; compressedBytes: number; decodedBytes: number; sha256: string;
  width: number; height: number; hasTransparency: boolean; alphaMin: number; alphaMax: number; svgSafety?: SvgSafetyFacts;
}
export type FileFacts = ReadonlyMap<string, InjectedFileFact>;
export interface ThemeManifestValidationResult { success: boolean; errors: string[]; }

export function validateThemeManifest(candidate: unknown, facts: FileFacts): ThemeManifestValidationResult {
  const parsed = themeManifestSchema.safeParse(candidate);
  if (!parsed.success) return { success: false, errors: parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) };
  const errors: string[] = [];
  const assetIds = new Set<string>();
  const paths = new Set<string>();
  for (const asset of parsed.data.assets) {
    if (assetIds.has(asset.id)) errors.push(`Duplicate asset ID: ${asset.id}`); else assetIds.add(asset.id);
    if (paths.has(asset.relativePath)) errors.push(`Duplicate asset path: ${asset.relativePath}`); else paths.add(asset.relativePath);
    const fact = facts.get(asset.relativePath);
    if (!fact) { errors.push(`Missing injected file facts: ${asset.relativePath}`); continue; }
    if (fact.relativePath !== asset.relativePath) errors.push(`File fact path mismatch: ${asset.relativePath}`);
    for (const key of ["format", "compressedBytes", "decodedBytes", "sha256", "width", "height", "hasTransparency", "alphaMin", "alphaMax"] as const) {
      if (asset[key] !== fact[key]) errors.push(`File fact mismatch for ${asset.relativePath}: ${key}`);
    }
    if (asset.format === "svg") {
      const safety = fact.svgSafety;
      if (!safety || !safety.sanitized || !safety.inert || safety.hasScripts || safety.hasEventHandlers || safety.hasExternalReferences || safety.hasLinks || safety.hasFonts || safety.hasAnimation || safety.hasForeignObject || safety.hasUnsupportedFilters) errors.push(`Unsafe SVG: ${asset.relativePath}`);
    }
  }
  return { success: errors.length === 0, errors };
}

export type ThemeAsset = z.infer<typeof themeAssetSchema>;
export type ThemeAssetThemeId = VisualThemeId;
