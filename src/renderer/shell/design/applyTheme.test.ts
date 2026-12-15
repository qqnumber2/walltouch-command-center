import { describe, expect, test } from "vitest";
import { applyTheme } from "./applyTheme";
import { semanticPaletteRoles, themeDefinitions } from "./themeDefinitions";

describe("applyTheme", () => {
  test("maps every validated semantic role to exactly one custom property", () => {
    const root = document.createElement("main");
    const palette = themeDefinitions[0].palettes.day;
    applyTheme(root, palette);
    expect([...root.style].filter((name) => name.startsWith("--wt-"))).toEqual(semanticPaletteRoles.map((role) => `--wt-${role}`));
    for (const role of semanticPaletteRoles) expect(root.style.getPropertyValue(`--wt-${role}`)).toBe(palette[role]);
  });
});
