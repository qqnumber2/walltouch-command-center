import { describe, expect, test } from "vitest";
import { themeManifestSchema, validateThemeManifest } from "./themeManifest";

const asset = {
  id: "open-house-base", themeId: "open-house", role: "basePlate", relativePath: "themes/open-house/base.webp",
  width: 1440, height: 2560, format: "webp", compressedBytes: 200_000, decodedBytes: 14_745_600,
  sha256: "a".repeat(64), crop: "cover", focalAnchor: { x: 0.5, y: 0.5 },
  safeAreas: [{ x: 0, y: 0, width: 1, height: 1 }], gridAnchors: [{ id: "base", x: 0.5, y: 0.5 }],
  foregroundOcclusion: "none", ownership: "WallTouch Project", generationMethod: "original",
  license: "WallTouch proprietary", promptRecord: "local-record", provenance: "source-record",
  accessibilityFallback: { kind: "flat-semantic-v1" }, hasTransparency: false, alphaMin: 1, alphaMax: 1
};

describe("theme manifest", () => {
  test("validates local manifest metadata against injected file facts without filesystem access", () => {
    const manifest = { assets: [asset] };
    const facts = new Map([[asset.relativePath, { relativePath: asset.relativePath, format: "webp" as const, compressedBytes: 200_000, decodedBytes: 14_745_600, sha256: "a".repeat(64), width: 1440, height: 2560, hasTransparency: false, alphaMin: 1, alphaMax: 1 }]]);
    expect(themeManifestSchema.safeParse(manifest).success).toBe(true);
    expect(validateThemeManifest(manifest, facts)).toEqual({ success: true, errors: [] });
  });

  test("rejects paths, file fact mismatches, unsafe alpha, and unsanitized SVG facts", () => {
    const invalid = { assets: [{ ...asset, relativePath: "../base.svg", format: "svg", hasTransparency: true, alphaMin: -0.1, alphaMax: 1.1 }] };
    const facts = new Map([["../base.svg", { relativePath: "../base.svg", format: "svg" as const, compressedBytes: 1, decodedBytes: 1, sha256: "b".repeat(64), width: 1, height: 1, hasTransparency: true, alphaMin: 0, alphaMax: 1, svgSafety: { sanitized: false, inert: false, hasScripts: true, hasEventHandlers: false, hasExternalReferences: false, hasLinks: false, hasFonts: false, hasAnimation: false, hasForeignObject: false, hasUnsupportedFilters: false } }]]);
    expect(themeManifestSchema.safeParse(invalid).success).toBe(false);
    expect(validateThemeManifest(invalid, facts)).toMatchObject({ success: false });
  });

  test.each([
    ["non-normalized path", { relativePath: "themes//./base.webp" }],
    ["zero compressed bytes", { compressedBytes: 0 }],
    ["opaque transparency claim", { hasTransparency: true, alphaMin: 1, alphaMax: 1 }],
    ["out-of-bounds safe area", { safeAreas: [{ x: 0.8, y: 0.8, width: 0.3, height: 0.3 }] }]
  ])("rejects %s", (_name, change) => {
    expect(themeManifestSchema.safeParse({ assets: [{ ...asset, ...change }] }).success).toBe(false);
  });

  test("rejects a declared format whose path extension does not match", () => {
    expect(themeManifestSchema.safeParse({ assets: [{ ...asset, format: "avif" }] }).success).toBe(false);
  });

  test("rejects injected facts that identify a different relative path", () => {
    const manifest = { assets: [asset] };
    const facts = new Map([[asset.relativePath, { relativePath: "themes/open-house/other.webp", format: "webp" as const, compressedBytes: asset.compressedBytes, decodedBytes: asset.decodedBytes, sha256: asset.sha256, width: asset.width, height: asset.height, hasTransparency: false, alphaMin: 1, alphaMax: 1 }]]);
    expect(validateThemeManifest(manifest, facts)).toMatchObject({ success: false, errors: [expect.stringContaining("File fact path mismatch")] });
  });
});
