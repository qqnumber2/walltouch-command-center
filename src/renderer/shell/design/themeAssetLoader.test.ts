import { afterEach, describe, expect, it, vi } from "vitest";
import { CANDIDATE_DEADLINE_MS, ThemeAssetLoader, type DecodedThemeAsset, type LocalThemeAssetMap } from "./themeAssetLoader";

const asset = (overrides: Record<string, unknown> = {}) => ({
  id: "gallery-base", themeId: "open-house", role: "basePlate", relativePath: "themes/open-house/base.webp",
  width: 1, height: 1, format: "webp", compressedBytes: 1, decodedBytes: 4, sha256: "a".repeat(64),
  crop: "cover", focalAnchor: { x: .5, y: .5 }, safeAreas: [], gridAnchors: [], foregroundOcclusion: "none",
  ownership: "test", generationMethod: "test", license: "test", promptRecord: "test", provenance: "test",
  accessibilityFallback: { kind: "flat-semantic-v1" }, hasTransparency: false, alphaMin: 1, alphaMax: 1,
  ...overrides
});
const fixtureManifest = { assets: [asset()] };
const fixtureMap: LocalThemeAssetMap = { "open-house": [{ id: "gallery-base", relativePath: "themes/open-house/base.webp", source: "bundled/open-house/base.webp" }] };
const decoded = (release = vi.fn(), overrides: Partial<DecodedThemeAsset> = {}): DecodedThemeAsset => {
  const image = document.createElement("img");
  image.src = "blob:decoded-fixture";
  return { width: 1, height: 1, bytes: 4, sha256: "a".repeat(64), release, image, ...overrides };
};
const loader = (overrides: Partial<ConstructorParameters<typeof ThemeAssetLoader>[0]> = {}) => new ThemeAssetLoader({ manifest: fixtureManifest, localAssets: fixtureMap, decode: async () => decoded(), ...overrides });

afterEach(() => vi.useRealTimers());

describe("ThemeAssetLoader", () => {
  it("reports its code-owned cache residency instead of relying on a caller constant", async () => {
    const instance = loader();
    expect(instance.cacheBytes()).toBe(0);
    const handle = await instance.load("open-house");
    expect(instance.cacheBytes()).toBe(0);
    handle.release();
    instance.cancel();
    expect(instance.cacheBytes()).toBe(0);
  });

  it("rejects invalid manifests and missing exact build-owned maps", async () => {
    await expect(loader({ manifest: { assets: [] } }).load("open-house")).rejects.toThrow("manifest");
    await expect(loader({ localAssets: {} }).load("open-house")).rejects.toThrow("local theme map");
  });

  it("excludes fallback assets from exact local mapping, decode, residency, and retained surfaces", async () => {
    const fallback = asset({
      id: "gallery-environment",
      role: "fallback",
      relativePath: "themes/open-house/gallery-environment.webp",
      decodedBytes: 64 * 1024 * 1024 + 1
    });
    const decode = vi.fn(async () => decoded());

    const handle = await loader({ manifest: { assets: [asset(), fallback] }, decode }).load("open-house");

    expect(decode).toHaveBeenCalledTimes(1);
    expect(decode).toHaveBeenCalledWith("bundled/open-house/base.webp", expect.objectContaining({ id: "gallery-base" }), expect.any(AbortSignal));
    expect(handle.decodedBytes).toBe(4);
    expect(handle.sources).toEqual(["bundled/open-house/base.webp"]);
    expect(handle.surfaces.map((surface) => surface.id)).toEqual(["gallery-base"]);
    handle.release();
  });

  it.each([
    ["duplicate manifest ID", { assets: [asset(), asset({ relativePath: "themes/open-house/other.webp" })] }, fixtureMap, /Duplicate.*ID/],
    ["duplicate manifest path", { assets: [asset(), asset({ id: "other" })] }, fixtureMap, /Duplicate.*path/],
    ["unexpected local entry", fixtureManifest, { "open-house": [...fixtureMap["open-house"]!, { id: "other", relativePath: "themes/open-house/other.webp", source: "bundled/other.webp" }] }, /Unexpected/],
    ["mismatched local entry", fixtureManifest, { "open-house": [{ ...fixtureMap["open-house"]![0], relativePath: "themes/open-house/wrong.webp" }] }, /exact local/],
    ["remote local source", fixtureManifest, { "open-house": [{ ...fixtureMap["open-house"]![0], source: "https://example.com/base.webp" }] }, /Unsafe/],
    ["absolute local source", fixtureManifest, { "open-house": [{ ...fixtureMap["open-house"]![0], source: "C:/base.webp" }] }, /Unsafe/],
    ["traversing local source", fixtureManifest, { "open-house": [{ ...fixtureMap["open-house"]![0], source: "../base.webp" }] }, /Unsafe/]
  ])("rejects %s before decode", async (_name, manifest, localAssets, message) => {
    const decode = vi.fn(async () => decoded());
    await expect(loader({ manifest, localAssets: localAssets as LocalThemeAssetMap, decode }).load("open-house")).rejects.toThrow(message as RegExp);
    expect(decode).not.toHaveBeenCalled();
  });

  it("rejects multiple full-frame bases before decode", async () => {
    const second = asset({ id: "gallery-base-two", relativePath: "themes/open-house/two.webp" });
    const localAssets: LocalThemeAssetMap = { "open-house": [...fixtureMap["open-house"]!, { id: "gallery-base-two", relativePath: "themes/open-house/two.webp", source: "bundled/open-house/two.webp" }] };
    const decode = vi.fn(async () => decoded());
    await expect(loader({ manifest: { assets: [asset(), second] }, localAssets, decode }).load("open-house")).rejects.toThrow("base plates");
    expect(decode).not.toHaveBeenCalled();
  });

  it("enforces candidate and combined residency before allocation", async () => {
    const decode = vi.fn(async () => decoded());
    await expect(loader({ manifest: { assets: [asset({ decodedBytes: 64 * 1024 * 1024 + 1 })] }, decode }).load("open-house")).rejects.toThrow("decoded budget");
    await expect(loader({ manifest: { assets: [asset({ decodedBytes: 64 * 1024 * 1024 })] }, decode }).load("open-house", { currentDecodedBytes: 64 * 1024 * 1024 + 1 })).rejects.toThrow("residency");
    expect(decode).not.toHaveBeenCalled();
  });

  it("releases a cancelled generation that completes late", async () => {
    let resolve!: (value: DecodedThemeAsset) => void;
    const release = vi.fn();
    const instance = loader({ decode: () => new Promise((done) => { resolve = done; }) });
    const pending = instance.load("open-house");
    instance.cancel();
    resolve(decoded(release));
    await expect(pending).rejects.toThrow("cancelled");
    await Promise.resolve();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("aborts in-flight decoder work when a generation is cancelled", async () => {
    let signal: AbortSignal | undefined;
    const instance = loader({ decode: (_source, _asset, candidateSignal) => {
      signal = candidateSignal;
      return new Promise(() => undefined);
    } });
    const pending = instance.load("open-house");
    const rejection = expect(pending).rejects.toThrow("cancelled");
    await Promise.resolve();

    instance.cancel();

    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(true);
    await rejection;
  });

  it("releases late work after the exact deadline", async () => {
    vi.useFakeTimers();
    let resolve!: (value: DecodedThemeAsset) => void;
    const release = vi.fn();
    const pending = loader({ decode: () => new Promise((done) => { resolve = done; }) }).load("open-house");
    const rejection = expect(pending).rejects.toThrow("deadline");
    await vi.advanceTimersByTimeAsync(CANDIDATE_DEADLINE_MS);
    await rejection;
    resolve(decoded(release));
    await Promise.resolve();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("accepts completion processed before the deadline callback", async () => {
    vi.useFakeTimers();
    const pending = loader({ decode: async () => decoded() }).load("open-house");
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(CANDIDATE_DEADLINE_MS);
    await expect(pending).resolves.toMatchObject({ theme: "open-house", decodedBytes: 4 });
  });

  it("releases partial siblings when decode fails", async () => {
    const release = vi.fn();
    const manifest = { assets: [asset({ role: "midground" }), asset({ id: "frame", role: "frame", relativePath: "themes/open-house/frame.webp" })] };
    const localAssets: LocalThemeAssetMap = { "open-house": [fixtureMap["open-house"]![0], { id: "frame", relativePath: "themes/open-house/frame.webp", source: "bundled/open-house/frame.webp" }] };
    const decode = vi.fn(async (source: string) => source.endsWith("frame.webp") ? Promise.reject(new Error("decode failed")) : decoded(release));
    await expect(loader({ manifest, localAssets, decode }).load("open-house")).rejects.toThrow("decode failed");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("verifies dimensions and releases retained bitmap, image, object URL, callback, and references once", async () => {
    const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const image = document.createElement("img");
    image.src = "blob:fixture";
    const removeAttribute = vi.spyOn(image, "removeAttribute");
    const bitmapRelease = vi.fn();
    const revokeObjectURL = vi.fn();
    const bitmapHandle = await loader({ decode: async () => decoded(bitmapRelease, { bitmap, image: undefined, objectUrl: "blob:fixture" }), revokeObjectURL }).load("open-house");
    expect(bitmapHandle.sources).toEqual(["bundled/open-house/base.webp"]);
    expect(bitmapHandle.surfaces).toEqual([{ id: "gallery-base", role: "basePlate", sha256: "a".repeat(64), width: 1, height: 1, kind: "bitmap", bitmap }]);
    bitmapHandle.release();
    bitmapHandle.release();
    expect(bitmapHandle.released).toBe(true);
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:fixture");
    expect(bitmapRelease).toHaveBeenCalledTimes(1);

    const imageRelease = vi.fn();
    const imageHandle = await loader({ decode: async () => decoded(imageRelease, { image }) }).load("open-house");
    expect(imageHandle.surfaces[0]).toMatchObject({ kind: "image", image });
    imageHandle.release();
    expect(removeAttribute).toHaveBeenCalledWith("src");
    expect(image).not.toHaveAttribute("src");
    expect(imageRelease).toHaveBeenCalledTimes(1);

    const mismatchRelease = vi.fn();
    await expect(loader({ decode: async () => decoded(mismatchRelease, { width: 2 }) }).load("open-house")).rejects.toThrow("mismatch");
    expect(mismatchRelease).toHaveBeenCalledTimes(1);

    const hashMismatchRelease = vi.fn();
    await expect(loader({ decode: async () => decoded(hashMismatchRelease, { sha256: "b".repeat(64) }) }).load("open-house")).rejects.toThrow("hash mismatch");
    expect(hashMismatchRelease).toHaveBeenCalledTimes(1);
  });

  it("rejects a decoded allocation that has no retained paintable surface", async () => {
    const release = vi.fn();
    await expect(loader({ decode: async () => ({ width: 1, height: 1, bytes: 4, sha256: "a".repeat(64), release }) }).load("open-house")).rejects.toThrow("exactly one paintable");
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("rejects ambiguous decoded surfaces that could hide a second allocation", async () => {
    const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
    const image = document.createElement("img");
    await expect(loader({ decode: async () => decoded(vi.fn(), { bitmap, image }) }).load("open-house")).rejects.toThrow("exactly one paintable");
    expect(bitmap.close).toHaveBeenCalledTimes(1);
    expect(image).not.toHaveAttribute("src");
  });
});
