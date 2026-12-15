import { describe, expect, it, vi } from "vitest";
import { themeCatalog } from "../../../shared/themeContracts";
import manifestJson from "../../assets/themes/manifest.json";
import compositionJson from "../../assets/themes/composition.json";
import { createRuntimeThemeAssetLoader, installedRuntimeThemeIds } from "./runtimeThemeAssets";

describe("runtimeThemeAssets", () => {
  it("loads Cinematic Canopy as an independent retained package without replacing Canopy", async () => {
    const decode = vi.fn(async (_source: string, asset: (typeof manifestJson.assets)[number]) => ({
      width: asset.width, height: asset.height, bytes: asset.decodedBytes, sha256: asset.sha256, image: document.createElement("img")
    }));
    const loader = createRuntimeThemeAssetLoader({ decode });
    const cinematic = await loader.load("living-canopy-cinematic");
    const original = await loader.load("living-canopy");
    expect(cinematic.theme).toBe("living-canopy-cinematic");
    expect(cinematic.surfaces.map((surface) => surface.id)).toEqual(["canopy-cinematic-environment-v1", "canopy-cinematic-foliage-v1"]);
    expect(original.theme).toBe("living-canopy");
    expect(original.surfaces.map((surface) => surface.id)).toEqual(["canopy-environment-v2", "canopy-foliage-v2"]);
    cinematic.release();
    original.release();
  });
  it("installs every catalog theme with a complete manifest and composition package", () => {
    const catalogIds = themeCatalog.map((theme) => theme.id);
    expect(installedRuntimeThemeIds).toEqual(catalogIds);
    expect(new Set(manifestJson.assets.map((asset) => asset.themeId))).toEqual(new Set(catalogIds));
    expect(compositionJson.themes.map((theme) => theme.themeId)).toEqual(catalogIds);
    expect(() => createRuntimeThemeAssetLoader()).not.toThrow();
  });

  it("creates a loader whose decoder receives only build-owned bundled URLs", async () => {
    const decode = vi.fn(async () => ({ width: 1440, height: 2560, bytes: 14_745_600, sha256: "a".repeat(64), image: document.createElement("img") }));
    const loader = createRuntimeThemeAssetLoader({
      manifest: { assets: [{
        id: "gallery-base", themeId: "open-house", role: "basePlate", relativePath: "open-house/base.webp",
        width: 1440, height: 2560, format: "webp", compressedBytes: 1, decodedBytes: 14_745_600,
        sha256: "a".repeat(64), crop: "cover", focalAnchor: { x: 0.5, y: 0.5 }, safeAreas: [], gridAnchors: [],
        foregroundOcclusion: "none", ownership: "WallTouch", generationMethod: "ImageGen", license: "Project internal",
        promptRecord: "prompt/open-house/v1", provenance: "generated", accessibilityFallback: { kind: "flat-semantic-v1" },
        hasTransparency: false, alphaMin: 1, alphaMax: 1
      }] },
      localAssets: { "open-house": [{ id: "gallery-base", relativePath: "open-house/base.webp", source: "bundled/gallery-base.webp" }] },
      decode
    });

    await loader.load("open-house");
    expect(decode).toHaveBeenCalledWith("bundled/gallery-base.webp", expect.objectContaining({ id: "gallery-base" }), expect.any(AbortSignal));
  });

  it("retains only painted Gallery assets while fallback files stay manifest-owned and bundled", async () => {
    const decode = vi.fn(async (_source: string, asset: (typeof manifestJson.assets)[number]) => ({
      width: asset.width,
      height: asset.height,
      bytes: asset.decodedBytes,
      sha256: asset.sha256,
      image: document.createElement("img")
    }));
    const loader = createRuntimeThemeAssetLoader({ decode });

    const handle = await loader.load("open-house");

    const expectedIds = ["gallery-base", "gallery-header", "gallery-frame", "gallery-daylight", "gallery-plant-left", "gallery-plant-right"];
    expect(decode).toHaveBeenCalledTimes(6);
    expect(decode.mock.calls.map(([, asset]) => asset.id)).toEqual(expectedIds);
    expect(handle.surfaces.map((surface) => surface.id)).toEqual(expectedIds);
    expect(handle.decodedBytes).toBe(27_231_744);
    expect(manifestJson.assets.filter((asset) => asset.themeId === "open-house" && asset.role === "fallback").map((asset) => asset.id)).toEqual([
      "gallery-environment", "gallery-recipe", "gallery-family-photo"
    ]);
    handle.release();
  });

  it("loads only the v2 Canopy environment and foliage into its decoded-byte budget", async () => {
    const decode = vi.fn(async (_source: string, asset: (typeof manifestJson.assets)[number]) => ({
      width: asset.width, height: asset.height, bytes: asset.decodedBytes, sha256: asset.sha256, image: document.createElement("img")
    }));
    const handle = await createRuntimeThemeAssetLoader({ decode }).load("living-canopy");

    expect(handle.surfaces.map((surface) => surface.id)).toEqual(["canopy-environment-v2", "canopy-foliage-v2"]);
    expect(handle.decodedBytes).toBe(21_037_056);
    expect(manifestJson.assets.filter((asset) => asset.themeId === "living-canopy" && asset.role !== "fallback").map((asset) => asset.id)).toEqual([
      "canopy-environment-v2", "canopy-foliage-v2"
    ]);
    handle.release();
  });

  it("decodes only the three retained Archive v2 layers while all eleven legacy assets stay unloaded", async () => {
    const decode = vi.fn(async (_source: string, asset: (typeof manifestJson.assets)[number]) => ({
      width: asset.width, height: asset.height, bytes: asset.decodedBytes, sha256: asset.sha256, image: document.createElement("img")
    }));
    const handle = await createRuntimeThemeAssetLoader({ decode }).load("moonlit-archive");

    const retainedIds = ["archive-environment-v2", "archive-astrolabe-v2", "archive-page-v2"];
    expect(decode.mock.calls.map(([, asset]) => asset.id)).toEqual(retainedIds);
    expect(handle.surfaces.map((surface) => surface.id)).toEqual(retainedIds);
    expect(handle.decodedBytes).toBe(18_153_472);
    expect(manifestJson.assets.filter((asset) => asset.themeId === "moonlit-archive" && asset.role === "fallback")).toHaveLength(11);
    handle.release();
  });
});
