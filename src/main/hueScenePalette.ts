import { hueSceneSwatchSchema, type SmartHomeSnapshot } from "../shared/contracts";

type Swatch = NonNullable<SmartHomeSnapshot["scenes"][number]["palette"]>[number];
const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const entries = (value: unknown): unknown[] => Array.isArray(value) ? value.slice(0, 128) : [];

/** Saved scene colors only; never infer a scene from the room's current lights. */
export function hueScenePalette(scene: Record<string, unknown>): Swatch[] {
  const colors: Swatch[] = [];
  const seen = new Set<string>();
  const add = (candidate: unknown) => {
    const parsed = hueSceneSwatchSchema.safeParse(candidate);
    if (!parsed.success || ("xy" in parsed.data && parsed.data.xy.y === 0)) return false;
    const key = JSON.stringify(parsed.data);
    if (!seen.has(key) && colors.length < 10) { seen.add(key); colors.push(parsed.data); }
    return true;
  };
  const readColor = (value: unknown) => add({ xy: record(record(value).color).xy });
  const palette = record(scene.palette);
  for (const color of entries(palette.color)) readColor(color);
  for (const white of entries(palette.color_temperature)) add({ mirek: record(record(white).color_temperature).mirek });
  if (colors.length) return colors;
  for (const item of entries(scene.actions)) {
    const action = record(record(item).action);
    if (record(action.on).on === false) continue;
    // A valid mirek is the active white setting; color.xy may be retained but inactive.
    if (add({ mirek: record(action.color_temperature).mirek })) continue;
    const points = entries(record(action.gradient).points);
    const hasGradient = points.map(readColor).some(Boolean);
    if (!hasGradient) readColor(action);
  }
  return colors;
}
