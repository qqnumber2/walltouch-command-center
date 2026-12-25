import { describe, expect, test } from "vitest";
import { themeCatalog, visualThemeIds, visualThemeIdSchema } from "./themeContracts";

describe("theme catalog", () => {
  test.each(["solstice", "orbital", "studio", "voltage", "stillwater", "playhouse"])("accepts the saved approved theme %s", (id) => {
    expect(visualThemeIdSchema.safeParse(id).success).toBe(true);
  });
  test("accepts Cinematic Canopy independently while preserving all original saved theme IDs", () => {
    expect(visualThemeIdSchema.safeParse("living-canopy-cinematic").success).toBe(true);
    expect(visualThemeIdSchema.safeParse("aurora-falls-cinematic").success).toBe(true);
    for (const id of ["open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"]) {
      expect(visualThemeIdSchema.parse(id)).toBe(id);
    }
  });
  test("accepts Gallery 2 as a separate saved theme without changing Gallery", () => {
    expect(visualThemeIdSchema.safeParse("gallery-two").success).toBe(true);
    expect(visualThemeIdSchema.parse("open-house")).toBe("open-house");
  });
  test("publishes the normative ordered visual themes", () => {
    expect(themeCatalog).toEqual([
      { id: "open-house", label: "Gallery", collection: "anchor" },
      { id: "gallery-two", label: "Gallery 2", collection: "anchor" },
      { id: "colorful", label: "Prism", collection: "anchor" },
      { id: "techno", label: "Neon Forge", collection: "cinematic" },
      { id: "deep-space", label: "Starfall", collection: "cinematic" },
      { id: "deep-sea", label: "Abyssal Kingdom", collection: "cinematic" },
      { id: "fantasy", label: "Skykeep", collection: "cinematic" },
      { id: "nature", label: "Wildheart", collection: "cinematic" },
      { id: "signal-lattice", label: "Signal Lattice", collection: "illustrated" },
      { id: "bathysphere", label: "Bathysphere", collection: "illustrated" },
      { id: "moonlit-archive", label: "Moonlit Archive", collection: "illustrated" },
      { id: "living-canopy", label: "Living Canopy", collection: "illustrated" },
      { id: "living-canopy-cinematic", label: "Living Canopy Cinematic", collection: "cinematic" },
      { id: "aurora-falls-cinematic", label: "Aurora Falls", collection: "cinematic" },
      { id: "solstice", label: "Solstice", collection: "illustrated" },
      { id: "orbital", label: "Orbital", collection: "illustrated" },
      { id: "studio", label: "Studio", collection: "illustrated" },
      { id: "voltage", label: "Voltage", collection: "illustrated" },
      { id: "stillwater", label: "Stillwater", collection: "illustrated" },
      { id: "playhouse", label: "Playhouse", collection: "illustrated" },
      { id: "regatta", label: "Regatta", collection: "illustrated" },
      { id: "rainwild", label: "Rainwild", collection: "illustrated" },
      { id: "edition", label: "Edition", collection: "illustrated" },
      { id: "spellbound", label: "Spellbound", collection: "illustrated" },
      { id: "mixtape", label: "Mixtape", collection: "illustrated" },
      { id: "patchwork", label: "Patchwork", collection: "illustrated" },
      { id: "jarvis", label: "JARVIS", collection: "illustrated" },
      { id: "nightcap", label: "Nightcap", collection: "illustrated" },
      { id: "velvet", label: "Velvet Hour", collection: "illustrated" },
    ]);
    expect(visualThemeIds).toEqual(themeCatalog.map(({ id }) => id));
    expect(new Set(themeCatalog.map(({ id }) => id)).size).toBe(29);
    expect(new Set(themeCatalog.map(({ label }) => label)).size).toBe(29);
  });
});
