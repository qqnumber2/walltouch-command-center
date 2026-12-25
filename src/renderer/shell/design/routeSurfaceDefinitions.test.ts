import { describe, expect, test } from "vitest";
import { visualThemeIds } from "../../../shared/themeContracts";
import {
  displayFamilyByTheme,
  parseRouteSurfaceDefinitions,
  routeSurfaceDefinitions,
  routeSurfaceForTheme
} from "./routeSurfaceDefinitions";

describe("route surface definition authority", () => {
  test("gives every visual theme a distinct, frozen material identity", () => {
    expect(visualThemeIds.map((id) => routeSurfaceForTheme(id).identity)).toHaveLength(29);
    expect(new Set(visualThemeIds.map((id) => routeSurfaceForTheme(id).identity)).size).toBe(29);
    expect(Object.isFrozen(routeSurfaceDefinitions)).toBe(true);
    expect(routeSurfaceDefinitions.every((definition) => Object.isFrozen(definition))).toBe(true);
  });

  test.each([
    ["open-house", "gallery-glass", 0.24, 0.38, 18, "soft", '"WallTouch Manrope"', "hairline", "floating", "fill"],
    ["gallery-two", "gallery-two-glass", 0.24, 0.38, 18, "soft", '"WallTouch Manrope"', "hairline", "floating", "fill"],
    ["colorful", "prism-paper", 0.22, 0.36, 12, "rounded", '"WallTouch Barlow Condensed"', "paper-rule", "integrated", "underline"],
    ["techno", "forge-chrome", 0.28, 0.42, 10, "square", '"WallTouch Space Grotesk"', "luminous", "rail", "ring"],
    ["deep-space", "starfall-glass", 0.2, 0.34, 22, "orbital", '"WallTouch Manrope"', "luminous", "floating", "ring"],
    ["deep-sea", "abyssal-glass", 0.26, 0.4, 20, "rounded", '"WallTouch Space Grotesk"', "soft", "floating", "fill"],
    ["fantasy", "skykeep-vellum", 0.3, 0.44, 14, "archival", '"WallTouch Cormorant Garamond"', "hairline", "integrated", "underline"],
    ["nature", "wildheart-organic", 0.23, 0.37, 16, "organic", '"WallTouch Manrope"', "soft", "floating", "fill"],
    ["signal-lattice", "lattice-panel", 0.21, 0.35, 8, "square", '"WallTouch Space Grotesk"', "luminous", "rail", "ring"],
    ["bathysphere", "bathysphere-brass", 0.29, 0.43, 18, "rounded", '"WallTouch Barlow Condensed"', "hairline", "integrated", "ring"],
    ["moonlit-archive", "archive-vellum", 0.31, 0.45, 12, "archival", '"WallTouch Cormorant Garamond"', "paper-rule", "integrated", "underline"],
    ["living-canopy", "canopy-glass", 0.25, 0.39, 18, "organic", '"WallTouch Manrope"', "soft", "floating", "fill"]
  ] as const)("freezes %s material tokens", (themeId, identity, surfaceAlpha, readingAlpha, blurPx, cornerFamily, displayFamily, edge, dock, selection) => {
    expect(routeSurfaceForTheme(themeId)).toEqual({
      themeId,
      identity,
      surfaceAlpha,
      readingAlpha,
      blurPx,
      cornerFamily,
      displayFamily,
      bodyFamily: '"WallTouch Inter"',
      edge,
      dock,
      selection
    });
  });

  test("keeps the accepted local display and body font contracts without generic fallbacks", () => {
    expect(displayFamilyByTheme).toEqual({
      "aurora-falls-cinematic": '"WallTouch Manrope"',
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
      velvet: '"WallTouch Cormorant Garamond"',
      nightcap: '"WallTouch Cormorant Garamond"',
      "living-canopy": '"WallTouch Manrope"',
      "living-canopy-cinematic": '"WallTouch Manrope"',
      solstice: '"WallTouch Cormorant Garamond"',
      orbital: '"WallTouch Space Grotesk"',
      studio: '"WallTouch Barlow Condensed"',
      voltage: '"WallTouch Space Grotesk"',
      stillwater: '"WallTouch Cormorant Garamond"',
      playhouse: '"WallTouch Manrope"',
      regatta: '"WallTouch Manrope"', rainwild: '"WallTouch Manrope"',
      edition: '"WallTouch Cormorant Garamond"', spellbound: '"WallTouch Cormorant Garamond"',
      jarvis: '"WallTouch Space Grotesk"', mixtape: '"WallTouch Manrope"', patchwork: '"WallTouch Manrope"'
    });
    for (const themeId of visualThemeIds) {
      const definition = routeSurfaceForTheme(themeId);
      expect(definition.displayFamily).not.toMatch(/(?:sans-serif|serif)/i);
      expect(definition.bodyFamily).toBe('"WallTouch Inter"');
    }
  });

  test("rejects unsafe numeric and enumerated material tokens", () => {
    const first = routeSurfaceDefinitions[0];
    for (const replacement of [
      { surfaceAlpha: 0.17 },
      { readingAlpha: 0.49 },
      { blurPx: -1 },
      { cornerFamily: "roundish" },
      { edge: "hard" },
      { dock: "bottom" },
      { selection: "glow" }
    ]) {
      expect(() => parseRouteSurfaceDefinitions([{ ...first, ...replacement }, ...routeSurfaceDefinitions.slice(1)])).toThrow();
    }
  });

  test("rejects missing, duplicate, and unknown theme coverage", () => {
    expect(() => parseRouteSurfaceDefinitions(routeSurfaceDefinitions.slice(1))).toThrow(/coverage/i);
    expect(() => parseRouteSurfaceDefinitions([...routeSurfaceDefinitions, routeSurfaceDefinitions[0]])).toThrow(/duplicate/i);
    expect(() => parseRouteSurfaceDefinitions([
      { ...routeSurfaceDefinitions[0], themeId: "unknown-theme" },
      ...routeSurfaceDefinitions.slice(1)
    ])).toThrow(/themeId/i);
  });
});
