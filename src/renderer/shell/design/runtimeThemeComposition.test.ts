import { parseRuntimeThemeComposition } from "./runtimeThemeComposition";

const fixture = {
  schemaVersion: 1,
  themes: [{
    themeId: "open-house",
    scenePlanId: "scene-v1/open-house",
    layers: {
      basePlate: "gallery-base",
      header: "gallery-header",
      frame: "gallery-frame",
      midground: ["gallery-daylight"],
      foreground: ["gallery-plant-left", "gallery-plant-right"]
    },
    frame: { capInsets: { top: 96, right: 96, bottom: 96, left: 96 }, legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"] },
    bindings: [
      { recipeId: "open-house-daylight", assetIds: ["gallery-daylight"], pivot: { x: 0.5, y: 0.5 }, overscan: { x: 0.12, y: 0 }, extent: { x: 0.12, y: 0 }, corridor: { x: 0, y: 0.08, width: 1, height: 0.22 } },
      { recipeId: "open-house-plant-sway", assetIds: ["gallery-plant-left", "gallery-plant-right"], pivot: { x: 0.5, y: 1 }, overscan: { x: 0.02, y: 0.02 }, extent: { x: 0.02, y: 0.02 }, corridor: { x: 0, y: 0.55, width: 1, height: 0.45 } }
    ]
  }]
} as const;

const manifestAssets = [
  { id: "gallery-base", themeId: "open-house", role: "basePlate" },
  { id: "gallery-header", themeId: "open-house", role: "midground" },
  { id: "gallery-frame", themeId: "open-house", role: "frame" },
  { id: "gallery-daylight", themeId: "open-house", role: "midground" },
  { id: "gallery-plant-left", themeId: "open-house", role: "foreground" },
  { id: "gallery-plant-right", themeId: "open-house", role: "foreground" }
] as const;

describe("runtimeThemeComposition", () => {
  it("accepts the retained Bathysphere pair and rejects legacy artwork or motion bindings", () => {
    const bathysphere = {
      schemaVersion: 1,
      themes: [{
        themeId: "bathysphere", scenePlanId: "scene-v1/bathysphere",
        layers: { basePlate: "bathysphere-environment-v2", header: null, frame: null, midground: ["bathysphere-jellyfish-v2"], foreground: [] },
        frame: fixture.themes[0].frame, bindings: []
      }]
    };
    const assets = [
      { id: "bathysphere-environment-v2", themeId: "bathysphere", role: "basePlate" },
      { id: "bathysphere-jellyfish-v2", themeId: "bathysphere", role: "midground" },
      { id: "bathysphere-fish-a", themeId: "bathysphere", role: "fallback" }
    ] as const;
    expect(parseRuntimeThemeComposition(bathysphere, assets).themes[0].layers.midground).toEqual(["bathysphere-jellyfish-v2"]);
    const extraLayer = structuredClone(bathysphere);
    extraLayer.themes[0].layers.midground.push("bathysphere-fish-a");
    expect(() => parseRuntimeThemeComposition(extraLayer, assets)).toThrow(/only its environment and retained jellyfish/i);
    expect(() => parseRuntimeThemeComposition({
      ...bathysphere, themes: [{ ...bathysphere.themes[0], bindings: fixture.themes[0].bindings }]
    }, assets)).toThrow(/only its environment and retained jellyfish/i);
    expect(() => parseRuntimeThemeComposition({
      ...bathysphere, themes: [{ ...bathysphere.themes[0], layers: { ...bathysphere.themes[0].layers, header: "bathysphere-header" } }]
    }, assets)).toThrow(/retire legacy header and frame/i);
  });

  it("accepts exactly the retained Archive layers and rejects legacy layers or bindings", () => {
    const archive = {
      schemaVersion: 1,
      themes: [{
        themeId: "moonlit-archive", scenePlanId: "scene-v1/moonlit-archive",
        layers: { basePlate: "archive-environment-v2", header: null, frame: null, midground: ["archive-astrolabe-v2", "archive-page-v2"], foreground: [] },
        frame: fixture.themes[0].frame,
        bindings: []
      }]
    };
    const assets = [
      { id: "archive-environment-v2", themeId: "moonlit-archive", role: "basePlate" },
      { id: "archive-astrolabe-v2", themeId: "moonlit-archive", role: "midground" },
      { id: "archive-page-v2", themeId: "moonlit-archive", role: "midground" },
      { id: "archive-page-a", themeId: "moonlit-archive", role: "fallback" }
    ] as const;

    expect(parseRuntimeThemeComposition(archive, assets).themes[0].layers.midground).toEqual(["archive-astrolabe-v2", "archive-page-v2"]);
    const extraLayer = structuredClone(archive);
    extraLayer.themes[0].layers.midground.push("archive-page-a");
    expect(() => parseRuntimeThemeComposition(extraLayer, assets)).toThrow(/only its environment and retained astrolabe and page/i);
    expect(() => parseRuntimeThemeComposition({
      ...archive,
      themes: [{ ...archive.themes[0], bindings: fixture.themes[0].bindings }]
    }, assets)).toThrow(/only its environment and retained astrolabe and page/i);
  });

  it("accepts a closed same-theme composition and returns immutable records", () => {
    const parsed = parseRuntimeThemeComposition(fixture, manifestAssets);

    expect(parsed.themes).toHaveLength(1);
    expect(parsed.themes[0].themeId).toBe("open-house");
    expect(Object.isFrozen(parsed.themes[0])).toBe(true);
  });

  it("permits a direct-authored fallback asset outside the painted composition", () => {
    const parsed = parseRuntimeThemeComposition(fixture, [
      ...manifestAssets,
      { id: "gallery-environment", themeId: "open-house", role: "fallback" }
    ]);

    expect(parsed.themes[0].themeId).toBe("open-house");
  });

  it("rejects a painted manifest asset outside the composition", () => {
    expect(() => parseRuntimeThemeComposition(fixture, [
      ...manifestAssets,
      { id: "gallery-orphan", themeId: "open-house", role: "midground" }
    ])).toThrow(/orphan manifest asset gallery-orphan/i);
  });

  it("rejects cross-theme, duplicate, missing, or unknown asset bindings", () => {
    expect(() => parseRuntimeThemeComposition(fixture, [
      { id: "gallery-base", themeId: "techno", role: "basePlate" }
    ])).toThrow(/same-theme|missing/i);
    expect(() => parseRuntimeThemeComposition({ ...fixture, extra: true }, [])).toThrow(/invalid composition/i);
  });

  it("rejects a binding whose recipe is absent from the production scene plan", () => {
    const candidate = {
      ...fixture,
      themes: [{
        ...fixture.themes[0],
        bindings: [{ ...fixture.themes[0].bindings[0], recipeId: "open-house-unknown" }]
      }]
    };

    expect(() => parseRuntimeThemeComposition(candidate, manifestAssets)).toThrow(/unknown scene recipe/i);
  });

  it("rejects a composition that omits a production scene recipe", () => {
    const candidate = {
      ...fixture,
      themes: [{ ...fixture.themes[0], bindings: fixture.themes[0].bindings.slice(0, 1) }]
    };

    expect(() => parseRuntimeThemeComposition(candidate, manifestAssets)).toThrow(/complete production recipe set/i);
  });

  it("rejects binding asset cardinality that differs from the recipe cinematic instance count", () => {
    const candidate = {
      ...fixture,
      themes: [{
        ...fixture.themes[0],
        bindings: [{ ...fixture.themes[0].bindings[0], assetIds: ["gallery-daylight", "gallery-plant-left"] }]
      }]
    };

    expect(() => parseRuntimeThemeComposition(candidate, manifestAssets)).toThrow(/requires exactly 1 cinematic asset/i);
  });

  it("rejects legacy bindings from the exact authored Canopy v2 layer tuple", () => {
    const canopy = {
      schemaVersion: 1,
      themes: [{
        themeId: "living-canopy", scenePlanId: "scene-v1/living-canopy",
        layers: { basePlate: "canopy-environment-v2", header: null, frame: null, midground: ["canopy-foliage-v2"], foreground: [] },
        frame: { capInsets: { top: 96, right: 96, bottom: 96, left: 96 }, legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"] },
        bindings: [{ recipeId: "living-canopy-branch-sway", assetIds: ["canopy-branch-a", "canopy-branch-b"], pivot: { x: 0.5, y: 1 }, overscan: { x: 0.04, y: 0.04 }, extent: { x: 0.02, y: 0.02 }, corridor: { x: 0, y: 0, width: 1, height: 0.5 } }]
      }]
    };
    const assets = [
      { id: "canopy-environment-v2", themeId: "living-canopy", role: "basePlate" },
      { id: "canopy-foliage-v2", themeId: "living-canopy", role: "midground" },
      { id: "canopy-branch-a", themeId: "living-canopy", role: "fallback" },
      { id: "canopy-branch-b", themeId: "living-canopy", role: "fallback" }
    ] as const;

    expect(() => parseRuntimeThemeComposition(canopy, assets)).toThrow(/only its environment and retained foliage/i);
  });
});
