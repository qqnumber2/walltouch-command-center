import { describe, expect, test } from "vitest";
import { visualThemeIds } from "../../../shared/themeContracts";
import {
  layoutForTheme,
  parseThemeLayoutDefinitions,
  themeLayoutDefinitions
} from "./themeLayoutDefinitions";

function changedFirst(change: Record<string, unknown>): unknown[] {
  return [{ ...themeLayoutDefinitions[0], ...change }, ...themeLayoutDefinitions.slice(1)];
}

describe("theme layout definition authority", () => {
  test("parses one explicit definition for every visual theme in canonical order", () => {
    const parsed = parseThemeLayoutDefinitions(themeLayoutDefinitions);
    expect(parsed.map(({ id }) => id)).toEqual(visualThemeIds);
    expect(new Set(parsed.map(({ id }) => id)).size).toBe(27);
  });

  test.each([
    ["open-house", "gallery-dashboard", "authored-v2", "upper-left", "weather"],
    ["gallery-two", "gallery-two-dashboard", "authored-v2", "upper-left", "weather"],
    ["colorful", "prism-daybook", "authored-v2", "masthead", "agenda"],
    ["techno", "forge-operations", "authored-v2", "upper-center", "signals"],
    ["deep-space", "starfall-command", "authored-v2", "orbital-center", "balanced"],
    ["deep-sea", "abyssal-observatory", "authored-v2", "upper-center", "weather"],
    ["fantasy", "skykeep-briefing", "authored-v2", "upper-left", "agenda"],
    ["nature", "wildheart-sanctuary", "authored-v2", "upper-left", "weather"],
    ["signal-lattice", "lattice-instrument", "authored-v2", "upper-center", "signals"],
    ["bathysphere", "bathysphere-console", "authored-v2", "orbital-center", "balanced"],
    ["moonlit-archive", "archive-daybook", "authored-v2", "upper-left", "agenda"],
    ["living-canopy", "canopy-atrium", "authored-v2", "upper-center", "weather"]
  ] as const)("gives %s its explicit composition identity", (id, kind, maturity, heroAnchor, emphasis) => {
    expect(layoutForTheme(id)).toMatchObject({
      id,
      today: {
        kind,
        maturity,
        regionOrder: ["hero", "now-next", "signals", "living"],
        heroAnchor,
        emphasis,
        actionPlacement: "semantic-region"
      }
    });
  });

  test.each([
    ["surfaceAlpha below the translucent band", { material: { ...themeLayoutDefinitions[0].material, surfaceAlpha: 0.17 } }, /surfaceAlpha/i],
    ["surfaceAlpha above the translucent band", { material: { ...themeLayoutDefinitions[0].material, surfaceAlpha: 0.37 } }, /surfaceAlpha/i],
    ["readingAlpha below the readable band", { material: { ...themeLayoutDefinitions[0].material, readingAlpha: 0.31 } }, /readingAlpha/i],
    ["readingAlpha above the readable band", { material: { ...themeLayoutDefinitions[0].material, readingAlpha: 0.49 } }, /readingAlpha/i]
  ])("rejects %s", (_name, change, message) => {
    expect(() => parseThemeLayoutDefinitions(changedFirst(change))).toThrow(message);
  });

  test("rejects duplicate, missing, and unknown identities", () => {
    expect(() => parseThemeLayoutDefinitions([...themeLayoutDefinitions, themeLayoutDefinitions[0]])).toThrow(/duplicate/i);
    expect(() => parseThemeLayoutDefinitions(themeLayoutDefinitions.slice(1))).toThrow(/coverage/i);
    expect(() => parseThemeLayoutDefinitions(changedFirst({ id: "unknown-theme" }))).toThrow(/id/i);
  });

  test("rejects incomplete, duplicate, or reordered semantic regions", () => {
    for (const regionOrder of [
      ["hero", "now-next", "signals"],
      ["hero", "now-next", "signals", "signals"],
      ["hero", "signals", "now-next", "living"]
    ]) {
      const today = { ...themeLayoutDefinitions[0].today, regionOrder };
      expect(() => parseThemeLayoutDefinitions(changedFirst({ today }))).toThrow(/regionOrder/i);
    }
  });

  test("rejects unsafe action placement and non-system display typography", () => {
    expect(() => parseThemeLayoutDefinitions(changedFirst({
      today: { ...themeLayoutDefinitions[0].today, actionPlacement: "floating-overlay" }
    }))).toThrow(/actionPlacement/i);
    expect(() => parseThemeLayoutDefinitions(changedFirst({
      typography: { ...themeLayoutDefinitions[0].typography, displayFamily: "Remote Display Font" }
    }))).toThrow(/displayFamily/i);
  });

  test("rejects authored identity masquerading and unknown lookups", () => {
    expect(() => parseThemeLayoutDefinitions(changedFirst({
      today: { ...themeLayoutDefinitions[0].today, maturity: "foundation" }
    }))).toThrow(/authored-v2/i);
    expect(() => layoutForTheme("unknown-theme" as never)).toThrow(/unknown theme layout/i);
  });

  test.each(visualThemeIds)("rejects another theme's composition identity for %s", (id) => {
    const candidate = themeLayoutDefinitions.map((definition) => definition.id === id
      ? { ...definition, today: { ...definition.today, kind: id === "open-house" ? "prism-daybook" : "gallery-dashboard", maturity: "authored-v2" } }
      : definition);
    expect(() => parseThemeLayoutDefinitions(candidate)).toThrow(`${id} must use`);
  });
});
