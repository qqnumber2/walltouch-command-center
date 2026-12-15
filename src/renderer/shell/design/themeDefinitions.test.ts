import { describe, expect, test } from "vitest";
import { themeDefinitionSchema, themeDefinitions, validatePaletteContrast } from "./themeDefinitions";
import { layoutForTheme } from "./themeLayoutDefinitions";

const compliantPalette = {
  canvas: "#000000", canvasText: "#FFFFFF", surface: "#000000", surfaceElevated: "#000000", surfaceText: "#FFFFFF", mutedText: "#FFFFFF", title: "#FFFFFF",
  primary: "#FFFFFF", onPrimary: "#000000", secondary: "#FFFFFF", onSecondary: "#000000", accent: "#FFFFFF", onAccent: "#000000",
  border: "#FFFFFF", focus: "#FFFFFF", active: "#FFFFFF", inactive: "#FFFFFF", success: "#FFFFFF", onSuccess: "#000000", warning: "#FFFFFF", onWarning: "#000000", danger: "#FFFFFF", onDanger: "#000000", privacy: "#FFFFFF", onPrivacy: "#000000", scrim: "rgba(0, 0, 0, 0.82)"
};

function expandSignatureV1(seed: { canvas: string; surface: string; primary: string; secondary: string; title: string; accent: string; inactive: string }) {
  const on = (value: string) => ["#000000", "#FFFFFF"].sort((left, right) => contrast(value, right) - contrast(value, left))[0];
  return {
    canvas: seed.canvas, canvasText: seed.title, surface: seed.surface, surfaceElevated: seed.surface, surfaceText: seed.title,
    mutedText: contrast(seed.inactive, seed.surface) >= 4.5 ? seed.inactive : seed.title, title: seed.title,
    primary: seed.primary, onPrimary: on(seed.primary), secondary: seed.secondary, onSecondary: on(seed.secondary), accent: seed.accent, onAccent: on(seed.accent),
    border: seed.inactive, focus: seed.primary, active: seed.primary, inactive: seed.inactive, success: seed.primary, onSuccess: on(seed.primary),
    warning: seed.secondary, onWarning: on(seed.secondary), danger: seed.accent, onDanger: on(seed.accent), privacy: seed.title, onPrivacy: on(seed.title),
    scrim: `rgba(${Number.parseInt(seed.canvas.slice(1, 3), 16)}, ${Number.parseInt(seed.canvas.slice(3, 5), 16)}, ${Number.parseInt(seed.canvas.slice(5, 7), 16)}, 0.82)`
  };
}

function relativeLuminance(value: string): number {
  const rgb = [1, 3, 5].map((index) => Number.parseInt(value.slice(index, index + 2), 16) / 255).map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrast(left: string, right: string): number {
  const [a, b] = [relativeLuminance(left), relativeLuminance(right)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

describe("palette validation", () => {
  test("rejects missing roles, non-scrim alpha, component colors, invalid colors, and failed text contrast", () => {
    expect(validatePaletteContrast({ ...compliantPalette, primary: undefined })).toMatchObject({ success: false });
    expect(validatePaletteContrast({ ...compliantPalette, canvas: "rgba(0, 0, 0, 0.9)" })).toMatchObject({ success: false });
    expect(validatePaletteContrast({ ...compliantPalette, componentButton: "#FFFFFF" })).toMatchObject({ success: false });
    expect(validatePaletteContrast({ ...compliantPalette, canvas: "var(--canvas)" })).toMatchObject({ success: false });
    expect(validatePaletteContrast({ ...compliantPalette, canvasText: "#666666" })).toMatchObject({ success: false });
  });

  test("accepts alpha-bounded scrims after compositing on all permitted surfaces", () => {
    expect(validatePaletteContrast(compliantPalette)).toEqual({ success: true, errors: [] });
    expect(validatePaletteContrast({ ...compliantPalette, scrim: "rgba(0, 0, 0, 0.71)" })).toMatchObject({ success: false });
  });

  test("reports every required contrast matrix mutation and injected adjacent state pair", () => {
    const pairs: [string, string, number][] = [["canvasText", "canvas", 4.5], ...(["surfaceText", "mutedText", "title"] as const).flatMap((foreground) => ["surface", "surfaceElevated"].map((background) => [foreground, background, 4.5] as [string, string, number])), ...[["onPrimary", "primary"], ["onSecondary", "secondary"], ["onAccent", "accent"], ["onSuccess", "success"], ["onWarning", "warning"], ["onDanger", "danger"], ["onPrivacy", "privacy"]].map(([foreground, background]) => [foreground, background, 4.5] as [string, string, number]), ...(["border", "focus", "active", "inactive", "success", "warning", "danger", "privacy"] as const).flatMap((foreground) => ["canvas", "surface", "surfaceElevated"].map((background) => [foreground, background, 3] as [string, string, number]))];
    for (const [foreground, background, minimum] of pairs) {
      const result = validatePaletteContrast({ ...compliantPalette, [foreground]: foreground.startsWith("on") ? "#FFFFFF" : "#000000" }, "theme-x", "day");
      expect(result.success, `${foreground}/${background}`).toBe(false);
      expect(result.errors.some((error) => error.includes(`theme-x/day ${foreground}/${background}:`) && error.endsWith(`< ${minimum}`))).toBe(true);
    }
    expect(validatePaletteContrast(compliantPalette, "theme-x", "day", [["active", "inactive"]])).toMatchObject({ success: false });
  });

  test.each(["canvasText", "surfaceText", "title"] as const)("reports every %s content-over-scrim composite mutation", (foreground) => {
    for (const surface of ["canvas", "surface", "surfaceElevated"] as const) {
      const result = validatePaletteContrast({ ...compliantPalette, [foreground]: "#000000" }, "theme-scrim", "night");
      expect(result.success).toBe(false);
      expect(result.errors.some((error) => error.includes(`theme-scrim/night ${foreground}/scrim-on-${surface}:`) && /\d+\.\d+ < 4\.5$/.test(error))).toBe(true);
    }
  });
});

describe("V1 complete definitions", () => {
  test.each([
    ["unknown ID", { id: "twelfth-theme" }],
    ["mismatched scene ID", { scenePlanId: "scene-v1/colorful" }],
    ["mismatched contrast profile", { artContrastProfileId: "art-contrast-v1/colorful" }],
    ["invalid day palette", { palettes: { ...themeDefinitions[0].palettes, day: { ...themeDefinitions[0].palettes.day, canvasText: "#FFFFFF" } } }],
    ["invalid night palette", { palettes: { ...themeDefinitions[0].palettes, night: { ...themeDefinitions[0].palettes.night, canvasText: themeDefinitions[0].palettes.night.canvas } } }]
  ])("schema rejects %s", (_name, change) => {
    expect(themeDefinitionSchema.safeParse({ ...themeDefinitions[0], ...change }).success).toBe(false);
  });

  test("schema parses every production definition", () => {
    expect(themeDefinitions).toHaveLength(27);
    for (const definition of themeDefinitions) expect(themeDefinitionSchema.safeParse(definition).success).toBe(true);
  });

  test("integrates the single validated layout authority into every complete theme definition", () => {
    for (const definition of themeDefinitions) expect(definition.layout).toEqual(layoutForTheme(definition.id));
  });

  test("every catalog theme has distinct validated day and night palettes", () => {
    for (const definition of themeDefinitions) {
      expect(definition.palettes.day, definition.id).not.toEqual(definition.palettes.night);
      expect(validatePaletteContrast(definition.palettes.day, definition.id, "day")).toEqual({ success: true, errors: [] });
      expect(validatePaletteContrast(definition.palettes.night, definition.id, "night")).toEqual({ success: true, errors: [] });
    }
  });

  test.each(["open-house", "gallery-two", "colorful"])("keeps %s professionally light by day and dark by night", (id) => {
    const definition = themeDefinitions.find((entry) => entry.id === id)!;
    expect(relativeLuminance(definition.palettes.day.canvas)).toBeGreaterThan(0.75);
    expect(relativeLuminance(definition.palettes.night.canvas)).toBeLessThan(0.03);
    expect(contrast(definition.palettes.day.canvas, definition.palettes.night.canvas)).toBeGreaterThan(8);
  });

  test("gives cinematic and illustrated themes distinct dark luminance and tone signatures", () => {
    for (const definition of themeDefinitions.filter((entry) => entry.collection !== "anchor" && !["solstice", "orbital", "studio", "voltage", "stillwater", "playhouse", "regatta", "rainwild", "edition", "spellbound", "mixtape", "patchwork"].includes(entry.id))) {
      const { day, night } = definition.palettes;
      const backgroundContrast = (contrast(day.canvas, night.canvas) + contrast(day.surface, night.surface)) / 2;
      const changedRoles = Object.keys(day).filter((role) => day[role as keyof typeof day] !== night[role as keyof typeof night]);
      expect.soft(relativeLuminance(day.canvas), `${definition.id} day canvas`).toBeLessThan(0.08);
      expect.soft(relativeLuminance(night.canvas), `${definition.id} night canvas`).toBeLessThan(0.08);
      expect.soft(backgroundContrast, `${definition.id} background signature`).toBeGreaterThan(1.35);
      expect.soft(changedRoles.length, `${definition.id} changed roles`).toBeGreaterThanOrEqual(8);
    }
  });

  test.each([
    ["open-house", "Gallery", "anchor", { canvas: "#F2EEE6", surface: "#FFFCF7", primary: "#1F5A52", secondary: "#8B5A36", title: "#173B38", accent: "#B9552D", inactive: "#5C6461" }, { canvas: "#101C1B", surface: "#172826", primary: "#72C9B9", secondary: "#E0AA75", title: "#F3EEE5", accent: "#F08A63", inactive: "#91A09C" }],
    ["gallery-two", "Gallery 2", "anchor", { canvas: "#F2EEE6", surface: "#FFFCF7", primary: "#1F5A52", secondary: "#8B5A36", title: "#173B38", accent: "#B9552D", inactive: "#5C6461" }, { canvas: "#101C1B", surface: "#172826", primary: "#72C9B9", secondary: "#E0AA75", title: "#F3EEE5", accent: "#F08A63", inactive: "#91A09C" }],
    ["colorful", "Prism", "anchor", { canvas: "#FFF1E8", surface: "#FFFEFC", primary: "#6941C6", secondary: "#00766F", title: "#3A225F", accent: "#B83261", inactive: "#665E70" }, { canvas: "#160F26", surface: "#251A3C", primary: "#B69AFF", secondary: "#55D3C6", title: "#F8EEFF", accent: "#FF88B0", inactive: "#A69BB2" }],
    ["techno", "Neon Forge", "cinematic", { canvas: "#14313D", surface: "#1D4654", primary: "#4BE4FF", secondary: "#B9FF3F", title: "#E8FBFF", accent: "#FFB44C", inactive: "#9BB2B7" }, { canvas: "#071116", surface: "#0D2028", primary: "#4BE4FF", secondary: "#B9FF3F", title: "#D7F8FF", accent: "#FFB44C", inactive: "#6C858B" }],
    ["deep-space", "Starfall", "cinematic", { canvas: "#1C2438", surface: "#233450", primary: "#7ADFFF", secondary: "#B7A5FF", title: "#F4F8FF", accent: "#F5CF7D", inactive: "#8E9DB2" }, { canvas: "#020711", surface: "#0A1724", primary: "#69D9FF", secondary: "#A88BFF", title: "#EDF8FF", accent: "#F1C875", inactive: "#6F8294" }],
    ["deep-sea", "Abyssal Kingdom", "cinematic", { canvas: "#15313D", surface: "#1A4653", primary: "#5DE2DA", secondary: "#E0B96C", title: "#ECFFFC", accent: "#AE99FF", inactive: "#91AAAD" }, { canvas: "#03131D", surface: "#082B38", primary: "#4DD7D0", secondary: "#D2A85B", title: "#E2FAF7", accent: "#9D83FF", inactive: "#6E8F92" }],
    ["fantasy", "Skykeep", "cinematic", { canvas: "#32294E", surface: "#443865", primary: "#D9BBFF", secondary: "#F5D37D", title: "#FFF2FF", accent: "#76E0C4", inactive: "#A497BA" }, { canvas: "#130F25", surface: "#251D42", primary: "#D0A8FF", secondary: "#F0C76A", title: "#F7EBFF", accent: "#67D5BA", inactive: "#847A9E" }],
    ["nature", "Wildheart", "cinematic", { canvas: "#1F3628", surface: "#2C4A37", primary: "#A5E681", secondary: "#E4C57B", title: "#F6F8E5", accent: "#83D8CA", inactive: "#A1B29A" }, { canvas: "#0D1B14", surface: "#1A3326", primary: "#8FD36B", secondary: "#D6B66B", title: "#F1F5D8", accent: "#70C7BA", inactive: "#82927C" }],
    ["signal-lattice", "Signal Lattice", "illustrated", { canvas: "#142F3A", surface: "#1B4450", primary: "#4BE4FF", secondary: "#B9FF3F", title: "#E8FDFF", accent: "#FFB44C", inactive: "#91AAB0" }, { canvas: "#07151D", surface: "#0B2630", primary: "#4BE4FF", secondary: "#B9FF3F", title: "#DEFBFF", accent: "#FFB44C", inactive: "#789097" }],
    ["bathysphere", "Bathysphere", "illustrated", { canvas: "#11313C", surface: "#1A4A57", primary: "#67E6DE", secondary: "#DBB86D", title: "#EFFFFC", accent: "#B09EFF", inactive: "#97AFB1" }, { canvas: "#041721", surface: "#0A303B", primary: "#59DED7", secondary: "#CCA45D", title: "#E8FFFC", accent: "#A38BFF", inactive: "#78979A" }],
    ["moonlit-archive", "Moonlit Archive", "illustrated", { canvas: "#31274E", surface: "#433666", primary: "#DFC2FF", secondary: "#F2D27F", title: "#FFF5FF", accent: "#7BE3C8", inactive: "#AA9FBE" }, { canvas: "#151027", surface: "#2A2047", primary: "#D6B2FF", secondary: "#EBC66F", title: "#FFF3FF", accent: "#68D8BE", inactive: "#9186AA" }],
    ["living-canopy", "Living Canopy", "illustrated", { canvas: "#243D2B", surface: "#33523C", primary: "#ADE887", secondary: "#E3C77B", title: "#FAFBEA", accent: "#85D8CA", inactive: "#A7B7A0" }, { canvas: "#102018", surface: "#1D3A2A", primary: "#9ADD72", secondary: "#D5B76C", title: "#F5F8DF", accent: "#73CABC", inactive: "#8C9E86" }]
  ])("provides %s as an explicit complete presentation-only V1 definition", (id, label, collection, daySeed, nightSeed) => {
    const definition = themeDefinitions.find((entry) => entry.id === id);
    expect(definition).toMatchObject({ id, label, collection, scenePlanId: `scene-v1/${id}`, artContrastProfileId: `art-contrast-v1/${id}`, fallbackPaint: { kind: "flat-semantic-v1", texture: "none", art: "none" } });
    expect(definition?.palettes.day).toEqual(expandSignatureV1(daySeed));
    expect(definition?.palettes.night).toEqual(expandSignatureV1(nightSeed));
    expect(validatePaletteContrast(definition?.palettes.day, id, "day")).toEqual({ success: true, errors: [] });
    expect(validatePaletteContrast(definition?.palettes.night, id, "night")).toEqual({ success: true, errors: [] });
  });
});
