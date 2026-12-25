import { z } from "zod";
import { themeCatalog, visualThemeIdSchema, type ThemeCollection, type VisualThemeId } from "../../../shared/themeContracts";
import { layoutForTheme, themeLayoutDefinitionSchema, type ThemeLayoutDefinition } from "./themeLayoutDefinitions";

export const semanticPaletteRoles = ["canvas", "canvasText", "surface", "surfaceElevated", "surfaceText", "mutedText", "title", "primary", "onPrimary", "secondary", "onSecondary", "accent", "onAccent", "border", "focus", "active", "inactive", "success", "onSuccess", "warning", "onWarning", "danger", "onDanger", "privacy", "onPrivacy", "scrim"] as const;
export type SemanticPaletteRole = (typeof semanticPaletteRoles)[number];
export type SemanticPalette = Record<SemanticPaletteRole, string>;
export interface ThemeDefinition { id: VisualThemeId; label: string; collection: ThemeCollection; palettes: { day: SemanticPalette; night: SemanticPalette }; scenePlanId: `scene-v1/${VisualThemeId}`; artContrastProfileId: `art-contrast-v1/${VisualThemeId}`; fallbackPaint: { kind: "flat-semantic-v1"; canvasRole: "canvas"; surfaceRole: "surface"; elevatedSurfaceRole: "surfaceElevated"; headerSurfaceRole: "surfaceElevated"; borderRole: "border"; texture: "none"; art: "none" }; layout: ThemeLayoutDefinition; }

const paletteSchema = z.strictObject(Object.fromEntries(semanticPaletteRoles.map((role) => [role, z.string()])) as Record<SemanticPaletteRole, z.ZodString>);
export const themeDefinitionSchema = z.strictObject({ id: visualThemeIdSchema, label: z.string(), collection: z.enum(["anchor", "cinematic", "illustrated"]), palettes: z.strictObject({ day: paletteSchema, night: paletteSchema }), scenePlanId: z.string().regex(/^scene-v1\/[a-z-]+$/), artContrastProfileId: z.string().regex(/^art-contrast-v1\/[a-z-]+$/), fallbackPaint: z.strictObject({ kind: z.literal("flat-semantic-v1"), canvasRole: z.literal("canvas"), surfaceRole: z.literal("surface"), elevatedSurfaceRole: z.literal("surfaceElevated"), headerSurfaceRole: z.literal("surfaceElevated"), borderRole: z.literal("border"), texture: z.literal("none"), art: z.literal("none") }), layout: themeLayoutDefinitionSchema }).superRefine((definition, context) => {
  if (definition.scenePlanId !== `scene-v1/${definition.id}`) context.addIssue({ code: "custom", path: ["scenePlanId"], message: "Scene plan must match the visual theme ID." });
  if (definition.artContrastProfileId !== `art-contrast-v1/${definition.id}`) context.addIssue({ code: "custom", path: ["artContrastProfileId"], message: "Contrast profile must match the visual theme ID." });
  if (definition.layout.id !== definition.id) context.addIssue({ code: "custom", path: ["layout", "id"], message: "Layout definition must match the visual theme ID." });
  for (const scheme of ["day", "night"] as const) {
    const result = validatePaletteContrast(definition.palettes[scheme], definition.id, scheme);
    for (const error of result.errors) context.addIssue({ code: "custom", path: ["palettes", scheme], message: error });
  }
});

const fallbackPaint = { kind: "flat-semantic-v1", canvasRole: "canvas", surfaceRole: "surface", elevatedSurfaceRole: "surfaceElevated", headerSurfaceRole: "surfaceElevated", borderRole: "border", texture: "none", art: "none" } as const;

interface PaletteSignature {
  canvas: string;
  surface: string;
  primary: string;
  secondary: string;
  title: string;
  accent: string;
  inactive: string;
}

function hexLuminance(value: string): number {
  const channels = [1, 3, 5]
    .map((index) => Number.parseInt(value.slice(index, index + 2), 16) / 255)
    .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function hexContrast(left: string, right: string): number {
  const [high, low] = [hexLuminance(left), hexLuminance(right)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

function readableOn(background: string): "#000000" | "#FFFFFF" {
  return hexContrast(background, "#000000") >= hexContrast(background, "#FFFFFF") ? "#000000" : "#FFFFFF";
}

function semanticPalette(signature: PaletteSignature): SemanticPalette {
  const onPrimary = readableOn(signature.primary);
  const onSecondary = readableOn(signature.secondary);
  const onAccent = readableOn(signature.accent);
  const onPrivacy = readableOn(signature.title);
  return {
    canvas: signature.canvas,
    canvasText: signature.title,
    surface: signature.surface,
    surfaceElevated: signature.surface,
    surfaceText: signature.title,
    mutedText: hexContrast(signature.inactive, signature.surface) >= 4.5 ? signature.inactive : signature.title,
    title: signature.title,
    primary: signature.primary,
    onPrimary,
    secondary: signature.secondary,
    onSecondary,
    accent: signature.accent,
    onAccent,
    border: signature.inactive,
    focus: signature.primary,
    active: signature.primary,
    inactive: signature.inactive,
    success: signature.primary,
    onSuccess: onPrimary,
    warning: signature.secondary,
    onWarning: onSecondary,
    danger: signature.accent,
    onDanger: onAccent,
    privacy: signature.title,
    onPrivacy,
    scrim: `rgba(${Number.parseInt(signature.canvas.slice(1, 3), 16)}, ${Number.parseInt(signature.canvas.slice(3, 5), 16)}, ${Number.parseInt(signature.canvas.slice(5, 7), 16)}, 0.82)`
  };
}

const rawThemeDefinitions: readonly Omit<ThemeDefinition, "layout">[] = [
  { id: "open-house", label: "Gallery", collection: "anchor", scenePlanId: "scene-v1/open-house", artContrastProfileId: "art-contrast-v1/open-house", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#F2EEE6", surface: "#FFFCF7", primary: "#1F5A52", secondary: "#8B5A36", title: "#173B38", accent: "#B9552D", inactive: "#5C6461" }), night: semanticPalette({ canvas: "#101C1B", surface: "#172826", primary: "#72C9B9", secondary: "#E0AA75", title: "#F3EEE5", accent: "#F08A63", inactive: "#91A09C" }) } },
  { id: "gallery-two", label: "Gallery 2", collection: "anchor", scenePlanId: "scene-v1/gallery-two", artContrastProfileId: "art-contrast-v1/gallery-two", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#F2EEE6", surface: "#FFFCF7", primary: "#1F5A52", secondary: "#8B5A36", title: "#173B38", accent: "#B9552D", inactive: "#5C6461" }), night: semanticPalette({ canvas: "#101C1B", surface: "#172826", primary: "#72C9B9", secondary: "#E0AA75", title: "#F3EEE5", accent: "#F08A63", inactive: "#91A09C" }) } },
  { id: "colorful", label: "Prism", collection: "anchor", scenePlanId: "scene-v1/colorful", artContrastProfileId: "art-contrast-v1/colorful", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#FFF1E8", surface: "#FFFEFC", primary: "#6941C6", secondary: "#00766F", title: "#3A225F", accent: "#B83261", inactive: "#665E70" }), night: semanticPalette({ canvas: "#160F26", surface: "#251A3C", primary: "#B69AFF", secondary: "#55D3C6", title: "#F8EEFF", accent: "#FF88B0", inactive: "#A69BB2" }) } },
  { id: "techno", label: "Neon Forge", collection: "cinematic", scenePlanId: "scene-v1/techno", artContrastProfileId: "art-contrast-v1/techno", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#14313D", surface: "#1D4654", primary: "#4BE4FF", secondary: "#B9FF3F", title: "#E8FBFF", accent: "#FFB44C", inactive: "#9BB2B7" }), night: semanticPalette({ canvas: "#071116", surface: "#0D2028", primary: "#4BE4FF", secondary: "#B9FF3F", title: "#D7F8FF", accent: "#FFB44C", inactive: "#6C858B" }) } },
  { id: "deep-space", label: "Starfall", collection: "cinematic", scenePlanId: "scene-v1/deep-space", artContrastProfileId: "art-contrast-v1/deep-space", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#1C2438", surface: "#233450", primary: "#7ADFFF", secondary: "#B7A5FF", title: "#F4F8FF", accent: "#F5CF7D", inactive: "#8E9DB2" }), night: semanticPalette({ canvas: "#020711", surface: "#0A1724", primary: "#69D9FF", secondary: "#A88BFF", title: "#EDF8FF", accent: "#F1C875", inactive: "#6F8294" }) } },
  { id: "deep-sea", label: "Abyssal Kingdom", collection: "cinematic", scenePlanId: "scene-v1/deep-sea", artContrastProfileId: "art-contrast-v1/deep-sea", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#15313D", surface: "#1A4653", primary: "#5DE2DA", secondary: "#E0B96C", title: "#ECFFFC", accent: "#AE99FF", inactive: "#91AAAD" }), night: semanticPalette({ canvas: "#03131D", surface: "#082B38", primary: "#4DD7D0", secondary: "#D2A85B", title: "#E2FAF7", accent: "#9D83FF", inactive: "#6E8F92" }) } },
  { id: "fantasy", label: "Skykeep", collection: "cinematic", scenePlanId: "scene-v1/fantasy", artContrastProfileId: "art-contrast-v1/fantasy", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#32294E", surface: "#443865", primary: "#D9BBFF", secondary: "#F5D37D", title: "#FFF2FF", accent: "#76E0C4", inactive: "#A497BA" }), night: semanticPalette({ canvas: "#130F25", surface: "#251D42", primary: "#D0A8FF", secondary: "#F0C76A", title: "#F7EBFF", accent: "#67D5BA", inactive: "#847A9E" }) } },
  { id: "nature", label: "Wildheart", collection: "cinematic", scenePlanId: "scene-v1/nature", artContrastProfileId: "art-contrast-v1/nature", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#1F3628", surface: "#2C4A37", primary: "#A5E681", secondary: "#E4C57B", title: "#F6F8E5", accent: "#83D8CA", inactive: "#A1B29A" }), night: semanticPalette({ canvas: "#0D1B14", surface: "#1A3326", primary: "#8FD36B", secondary: "#D6B66B", title: "#F1F5D8", accent: "#70C7BA", inactive: "#82927C" }) } },
  { id: "signal-lattice", label: "Signal Lattice", collection: "illustrated", scenePlanId: "scene-v1/signal-lattice", artContrastProfileId: "art-contrast-v1/signal-lattice", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#142F3A", surface: "#1B4450", primary: "#4BE4FF", secondary: "#B9FF3F", title: "#E8FDFF", accent: "#FFB44C", inactive: "#91AAB0" }), night: semanticPalette({ canvas: "#07151D", surface: "#0B2630", primary: "#4BE4FF", secondary: "#B9FF3F", title: "#DEFBFF", accent: "#FFB44C", inactive: "#789097" }) } },
  { id: "bathysphere", label: "Bathysphere", collection: "illustrated", scenePlanId: "scene-v1/bathysphere", artContrastProfileId: "art-contrast-v1/bathysphere", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#11313C", surface: "#1A4A57", primary: "#67E6DE", secondary: "#DBB86D", title: "#EFFFFC", accent: "#B09EFF", inactive: "#97AFB1" }), night: semanticPalette({ canvas: "#041721", surface: "#0A303B", primary: "#59DED7", secondary: "#CCA45D", title: "#E8FFFC", accent: "#A38BFF", inactive: "#78979A" }) } },
  { id: "moonlit-archive", label: "Moonlit Archive", collection: "illustrated", scenePlanId: "scene-v1/moonlit-archive", artContrastProfileId: "art-contrast-v1/moonlit-archive", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#31274E", surface: "#433666", primary: "#DFC2FF", secondary: "#F2D27F", title: "#FFF5FF", accent: "#7BE3C8", inactive: "#AA9FBE" }), night: semanticPalette({ canvas: "#151027", surface: "#2A2047", primary: "#D6B2FF", secondary: "#EBC66F", title: "#FFF3FF", accent: "#68D8BE", inactive: "#9186AA" }) } },
  { id: "living-canopy", label: "Living Canopy", collection: "illustrated", scenePlanId: "scene-v1/living-canopy", artContrastProfileId: "art-contrast-v1/living-canopy", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#243D2B", surface: "#33523C", primary: "#ADE887", secondary: "#E3C77B", title: "#FAFBEA", accent: "#85D8CA", inactive: "#A7B7A0" }), night: semanticPalette({ canvas: "#102018", surface: "#1D3A2A", primary: "#9ADD72", secondary: "#D5B76C", title: "#F5F8DF", accent: "#73CABC", inactive: "#8C9E86" }) } },
  { id: "living-canopy-cinematic", label: "Living Canopy Cinematic", collection: "cinematic", scenePlanId: "scene-v1/living-canopy-cinematic", artContrastProfileId: "art-contrast-v1/living-canopy-cinematic", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#243D2B", surface: "#33523C", primary: "#ADE887", secondary: "#E3C77B", title: "#FAFBEA", accent: "#85D8CA", inactive: "#A7B7A0" }), night: semanticPalette({ canvas: "#102018", surface: "#1D3A2A", primary: "#9ADD72", secondary: "#D5B76C", title: "#F5F8DF", accent: "#73CABC", inactive: "#8C9E86" }) } },
  { id: "aurora-falls-cinematic", label: "Aurora Falls", collection: "cinematic", scenePlanId: "scene-v1/aurora-falls-cinematic", artContrastProfileId: "art-contrast-v1/aurora-falls-cinematic", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#123743", surface: "#1B4650", primary: "#74EBDD", secondary: "#C3B2ED", title: "#F3FBF9", accent: "#9BD4FF", inactive: "#A4BCBA" }), night: semanticPalette({ canvas: "#061A24", surface: "#0D2A34", primary: "#65DFD1", secondary: "#B5A2E4", title: "#E5F4F1", accent: "#8FCBFF", inactive: "#91AAA9" }) } },
  { id: "solstice", label: "Solstice", collection: "illustrated", scenePlanId: "scene-v1/solstice", artContrastProfileId: "art-contrast-v1/solstice", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#F2E6D2", surface: "#FAF1DF", primary: "#A64724", secondary: "#805334", title: "#302015", accent: "#A64724", inactive: "#79634E" }), night: semanticPalette({ canvas: "#F2E6D2", surface: "#EBDAC0", primary: "#A64724", secondary: "#805334", title: "#302015", accent: "#A64724", inactive: "#79634E" }) } },
  { id: "orbital", label: "Orbital", collection: "illustrated", scenePlanId: "scene-v1/orbital", artContrastProfileId: "art-contrast-v1/orbital", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#041320", surface: "#0B2131", primary: "#8DCEF7", secondary: "#E7AC6E", title: "#F5F1D5", accent: "#E7AC6E", inactive: "#8AA7BC" }), night: semanticPalette({ canvas: "#041320", surface: "#071B29", primary: "#8DCEF7", secondary: "#E7AC6E", title: "#F5F1D5", accent: "#E7AC6E", inactive: "#8AA7BC" }) } },
  { id: "studio", label: "Studio", collection: "illustrated", scenePlanId: "scene-v1/studio", artContrastProfileId: "art-contrast-v1/studio", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#F4ECDC", surface: "#FFF8EB", primary: "#1438A3", secondary: "#375477", title: "#192637", accent: "#AD452F", inactive: "#6E7180" }), night: semanticPalette({ canvas: "#F4ECDC", surface: "#EBDDC5", primary: "#1438A3", secondary: "#375477", title: "#192637", accent: "#AD452F", inactive: "#626574" }) } },
  { id: "voltage", label: "Voltage", collection: "illustrated", scenePlanId: "scene-v1/voltage", artContrastProfileId: "art-contrast-v1/voltage", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#06111C", surface: "#102330", primary: "#7EECFF", secondary: "#C5D8EE", title: "#F0F8FF", accent: "#CEEF70", inactive: "#91AFC2" }), night: semanticPalette({ canvas: "#030A13", surface: "#0A1925", primary: "#69DCEB", secondary: "#B2C7DF", title: "#E0EFF7", accent: "#BEE35F", inactive: "#8AA5BA" }) } },
  { id: "stillwater", label: "Stillwater", collection: "illustrated", scenePlanId: "scene-v1/stillwater", artContrastProfileId: "art-contrast-v1/stillwater", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#17231E", surface: "#24362B", primary: "#C8D8B7", secondary: "#EDC893", title: "#F4F0DF", accent: "#EBC2A0", inactive: "#A8B5A5" }), night: semanticPalette({ canvas: "#101A14", surface: "#19281E", primary: "#B7C7A5", secondary: "#DABA88", title: "#EAE6D6", accent: "#DBB38F", inactive: "#9EAF98" }) } },
  { id: "playhouse", label: "Playhouse", collection: "illustrated", scenePlanId: "scene-v1/playhouse", artContrastProfileId: "art-contrast-v1/playhouse", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#F5ECDC", surface: "#FFF6E6", primary: "#233B58", secondary: "#9B482E", title: "#21354B", accent: "#657844", inactive: "#716E67" }), night: semanticPalette({ canvas: "#F5ECDC", surface: "#EEE0C9", primary: "#233B58", secondary: "#9B482E", title: "#21354B", accent: "#586D38", inactive: "#67645D" }) } },
  { id: "regatta", label: "Regatta", collection: "illustrated", scenePlanId: "scene-v1/regatta", artContrastProfileId: "art-contrast-v1/regatta", fallbackPaint, palettes: { day: semanticPalette({"canvas": "#F8FAFC", "surface": "#FFFFFF", "primary": "#0058A8", "secondary": "#AF3916", "title": "#082849", "accent": "#AF3916", "inactive": "#4C6175"}), night: semanticPalette({"canvas": "#F8FAFC", "surface": "#E6EDF3", "primary": "#0058A8", "secondary": "#AF3916", "title": "#082849", "accent": "#AF3916", "inactive": "#4C6175"}) } },
  { id: "rainwild", label: "Rainwild", collection: "illustrated", scenePlanId: "scene-v1/rainwild", artContrastProfileId: "art-contrast-v1/rainwild", fallbackPaint, palettes: { day: semanticPalette({"canvas": "#09251B", "surface": "#123B2B", "primary": "#AAEC85", "secondary": "#F4DA87", "title": "#F5FFF5", "accent": "#A7DDE1", "inactive": "#ADCCBE"}), night: semanticPalette({"canvas": "#09251B", "surface": "#0C2E21", "primary": "#AAEC85", "secondary": "#F4DA87", "title": "#F5FFF5", "accent": "#A7DDE1", "inactive": "#ADCCBE"}) } },
  { id: "edition", label: "Edition", collection: "illustrated", scenePlanId: "scene-v1/edition", artContrastProfileId: "art-contrast-v1/edition", fallbackPaint, palettes: { day: semanticPalette({"canvas": "#FFFFFF", "surface": "#FFFEFC", "primary": "#A62016", "secondary": "#176349", "title": "#111111", "accent": "#176349", "inactive": "#555555"}), night: semanticPalette({"canvas": "#FFFFFF", "surface": "#F0ECE3", "primary": "#A62016", "secondary": "#176349", "title": "#111111", "accent": "#176349", "inactive": "#555555"}) } },
  { id: "spellbound", label: "Spellbound", collection: "illustrated", scenePlanId: "scene-v1/spellbound", artContrastProfileId: "art-contrast-v1/spellbound", fallbackPaint, palettes: { day: semanticPalette({"canvas": "#201944", "surface": "#362A67", "primary": "#D9C2FF", "secondary": "#F8D6A5", "title": "#FFF7FF", "accent": "#9EE1FF", "inactive": "#C3B8DB"}), night: semanticPalette({"canvas": "#201944", "surface": "#271E51", "primary": "#D9C2FF", "secondary": "#F8D6A5", "title": "#FFF7FF", "accent": "#9EE1FF", "inactive": "#C3B8DB"}) } },
  { id: "mixtape", label: "Mixtape", collection: "illustrated", scenePlanId: "scene-v1/mixtape", artContrastProfileId: "art-contrast-v1/mixtape", fallbackPaint, palettes: { day: semanticPalette({"canvas": "#07339A", "surface": "#123EAA", "primary": "#FFBB79", "secondary": "#FBD078", "title": "#FFFFFF", "accent": "#91E1FC", "inactive": "#C3D8FF"}), night: semanticPalette({"canvas": "#07339A", "surface": "#0B2E88", "primary": "#FFBB79", "secondary": "#FBD078", "title": "#FFFFFF", "accent": "#91E1FC", "inactive": "#C3D8FF"}) } },
  { id: "patchwork", label: "Patchwork", collection: "illustrated", scenePlanId: "scene-v1/patchwork", artContrastProfileId: "art-contrast-v1/patchwork", fallbackPaint, palettes: { day: semanticPalette({"canvas": "#F1E8D7", "surface": "#EEE5CF", "primary": "#133D36", "secondary": "#683659", "title": "#112735", "accent": "#B13932", "inactive": "#526463"}), night: semanticPalette({"canvas": "#F1E8D7", "surface": "#DADCC8", "primary": "#133D36", "secondary": "#683659", "title": "#112735", "accent": "#B13932", "inactive": "#526463"}) } },
  { id: "jarvis", label: "JARVIS", collection: "illustrated", scenePlanId: "scene-v1/jarvis", artContrastProfileId: "art-contrast-v1/jarvis", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#14303D", surface: "#173949", primary: "#97F2FF", secondary: "#FFDBA0", title: "#F0FDFF", accent: "#FFDBA0", inactive: "#A4C4D2" }), night: semanticPalette({ canvas: "#030E18", surface: "#081B28", primary: "#77E9FA", secondary: "#FFC47C", title: "#E5FBFF", accent: "#FFC47C", inactive: "#8AA7BC" }) } },
  { id: "nightcap", label: "Nightcap", collection: "illustrated", scenePlanId: "scene-v1/nightcap", artContrastProfileId: "art-contrast-v1/nightcap", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#193932", surface: "#23463C", primary: "#F3CD89", secondary: "#A8D8C5", title: "#FFF4DC", accent: "#FFB193", inactive: "#B6BBAE" }), night: semanticPalette({ canvas: "#061411", surface: "#0C241E", primary: "#E7C184", secondary: "#98CBB9", title: "#F9ECD3", accent: "#FFA68C", inactive: "#A9AEA1" }) } },
  { id: "velvet", label: "Velvet Hour", collection: "illustrated", scenePlanId: "scene-v1/velvet", artContrastProfileId: "art-contrast-v1/velvet", fallbackPaint, palettes: { day: semanticPalette({ canvas: "#512232", surface: "#5F2C3C", primary: "#FFE0A9", secondary: "#FFC2AD", title: "#FFF4DC", accent: "#FFB193", inactive: "#D8BDC4" }), night: semanticPalette({ canvas: "#160917", surface: "#2E101E", primary: "#F5C886", secondary: "#FFAEAE", title: "#F9ECD3", accent: "#FFA68C", inactive: "#D6B8C1" }) } },
] as const;

interface Rgba { r: number; g: number; b: number; a: number; }
const hex = /^#[0-9A-F]{6}$/;
const rgba = /^rgba\((\d{1,3}), (\d{1,3}), (\d{1,3}), (0(?:\.\d+)?|1(?:\.0+)?)\)$/;
function parseColor(value: string): Rgba | null { if (hex.test(value)) return { r: Number.parseInt(value.slice(1, 3), 16), g: Number.parseInt(value.slice(3, 5), 16), b: Number.parseInt(value.slice(5, 7), 16), a: 1 }; const match = rgba.exec(value); if (!match) return null; const [r, g, b, a] = match.slice(1).map(Number); return r <= 255 && g <= 255 && b <= 255 ? { r, g, b, a } : null; }
function luminance(color: Rgba): number { const channels = [color.r, color.g, color.b].map((channel) => { const normalized = channel / 255; return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4; }); return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]; }
function ratio(a: Rgba, b: Rgba): number { const [high, low] = [luminance(a), luminance(b)].sort((left, right) => right - left); return (high + 0.05) / (low + 0.05); }
function composite(top: Rgba, bottom: Rgba): Rgba { return { r: Math.round(top.r * top.a + bottom.r * (1 - top.a)), g: Math.round(top.g * top.a + bottom.g * (1 - top.a)), b: Math.round(top.b * top.a + bottom.b * (1 - top.a)), a: 1 }; }
export const directlyAdjacentStatePairs: readonly (readonly [SemanticPaletteRole, SemanticPaletteRole])[] = [];
export function validatePaletteContrast(candidate: unknown, theme = "fixture", scheme = "fixture", adjacentStatePairs: readonly (readonly [SemanticPaletteRole, SemanticPaletteRole])[] = directlyAdjacentStatePairs): { success: boolean; errors: string[] } {
  const parsed = paletteSchema.safeParse(candidate); if (!parsed.success) return { success: false, errors: parsed.error.issues.map((issue) => `${theme}/${scheme} ${issue.path.join(".")}: ${issue.message}`) };
  const palette = parsed.data; const colors = {} as Record<SemanticPaletteRole, Rgba>; const errors: string[] = [];
  for (const role of semanticPaletteRoles) { const color = parseColor(palette[role]); if (!color) { errors.push(`${theme}/${scheme} ${role}: invalid deterministic sRGB color`); continue; } if (role === "scrim" ? color.a < 0.72 || color.a > 0.90 : color.a !== 1) errors.push(`${theme}/${scheme} ${role}: prohibited alpha ${color.a}`); colors[role] = color; }
  if (errors.length) return { success: false, errors };
  const require = (foreground: SemanticPaletteRole, background: SemanticPaletteRole, minimum: number) => { const actual = ratio(colors[foreground], colors[background]); if (actual < minimum) errors.push(`${theme}/${scheme} ${foreground}/${background}: ${actual.toFixed(2)} < ${minimum}`); };
  require("canvasText", "canvas", 4.5); for (const text of ["surfaceText", "mutedText", "title"] as const) for (const surface of ["surface", "surfaceElevated"] as const) require(text, surface, 4.5);
  for (const [foreground, background] of [["onPrimary", "primary"], ["onSecondary", "secondary"], ["onAccent", "accent"], ["onSuccess", "success"], ["onWarning", "warning"], ["onDanger", "danger"], ["onPrivacy", "privacy"]] as const) require(foreground, background, 4.5);
  for (const foreground of ["border", "focus", "active", "inactive", "success", "warning", "danger", "privacy"] as const) for (const background of ["canvas", "surface", "surfaceElevated"] as const) require(foreground, background, 3);
  for (const [left, right] of adjacentStatePairs) require(left, right, 3);
  for (const content of ["canvasText", "surfaceText", "title"] as const) for (const surface of ["canvas", "surface", "surfaceElevated"] as const) { const actual = ratio(colors[content], composite(colors.scrim, colors[surface])); if (actual < 4.5) errors.push(`${theme}/${scheme} ${content}/scrim-on-${surface}: ${actual.toFixed(2)} < 4.5`); }
  return { success: errors.length === 0, errors };
}

export const themeDefinitions: readonly ThemeDefinition[] = rawThemeDefinitions.map((definition) => {
  const parsed = themeDefinitionSchema.parse({ ...definition, layout: layoutForTheme(definition.id) }) as ThemeDefinition;
  const catalog = themeCatalog.find((entry) => entry.id === parsed.id);
  if (!catalog || catalog.label !== parsed.label || catalog.collection !== parsed.collection) throw new Error(`Invalid theme catalog identity: ${parsed.id}`);
  return parsed;
});
