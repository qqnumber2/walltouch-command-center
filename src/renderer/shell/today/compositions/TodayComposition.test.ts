import { describe, expect, test } from "vitest";
import { visualThemeIds } from "../../../../shared/themeContracts";
import { todayCompositionIds } from "./TodayComposition";

describe("Today composition contract", () => {
  test("maps every visual theme to its distinct authored composition", () => {
    expect(Object.keys(todayCompositionIds)).toEqual(visualThemeIds);
    expect(todayCompositionIds).toEqual({
      "open-house": "gallery-dashboard",
      "gallery-two": "gallery-two-dashboard",
      colorful: "prism-daybook",
      techno: "forge-operations",
      "deep-space": "starfall-command",
      "deep-sea": "abyssal-observatory",
      fantasy: "skykeep-briefing",
      nature: "wildheart-sanctuary",
      "signal-lattice": "lattice-instrument",
      bathysphere: "bathysphere-console",
      "moonlit-archive": "archive-daybook",
      "living-canopy": "canopy-atrium",
      "living-canopy-cinematic": "canopy-cinematic-atrium",
      "aurora-falls-cinematic": "aurora-falls-atrium",
      solstice: "solstice-daybook",
      orbital: "orbital-observatory",
      studio: "studio-workspace",
      voltage: "voltage-penthouse",
      stillwater: "stillwater-retreat",
      playhouse: "playhouse-family"
    });
    expect(new Set(Object.values(todayCompositionIds)).size).toBe(20);
  });
});
