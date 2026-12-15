import { describe, expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import productionManifest from "../src/renderer/assets/themes/manifest.json";
import { inspectImageWithSharp, validateManifestDocument, validateDocumentationClosure } from "./validate-theme-assets.mjs";

const material = () => structuredClone(productionManifest.assets.find(asset => asset.id === "playhouse-reference-plaster-v1"));

describe("Playhouse reference material authority", () => {
  test("accepts only the recorded opaque component material, not a concept scene master", async () => {
    const asset = material();
    expect(() => validateManifestDocument({ assets: [asset] })).not.toThrow();
    const bytes = await readFile("src/renderer/assets/themes/playhouse/reference-plaster-v1.png");
    expect(bytes.length).toBe(3028710);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe("bfb713e1b91621b93ca5b22956439d19eeed5820ed954049f2fbb8f2ea1bd3e5");
    expect(await inspectImageWithSharp(bytes, asset)).toMatchObject({ width: 1254, height: 1254, hasTransparency: false, alphaMin: 1, alphaMax: 1 });
  });

  test.each([
    { sha256: "f".repeat(64) }, { compressedBytes: 3028711 }, { width: 1255, decodedBytes: 6295080 },
    { role: "midground" }, { themeId: "voltage" }, { relativePath: "playhouse/substituted.png" },
    { ownership: "Unverified artwork" }, { generationMethod: "Unverified generation" },
    { license: "Unverified license" }, { provenance: "Unverified source" },
    { promptRecord: "docs/theme-art/prompts/playhouse-scene.md" },
    { hasTransparency: true, alphaMin: 0 }, { crop: "cover" },
    { safeAreas: [{ x: 0, y: 0, width: .5, height: 1 }] }
  ])("rejects substituted material metadata %j", change => {
    expect(() => validateManifestDocument({ assets: [{ ...material(), ...change }] })).toThrow(/material.*authority/);
  });

  test("unknown component materials still fall through to the strict concept authority", () => {
    expect(() => validateManifestDocument({ assets: [{ ...material(), id: "playhouse-unregistered-material" }] })).toThrow(/concept.*authority/);
  });

  test("requires exactly the registered material prompt and rejects an orphan prompt", () => {
    const authority = { promptThemeIds: [], expectedReferences: [], requiredThemeIds: [], conceptReferences: [{ themeId: "playhouse", repositoryPath: "docs/theme-art/references/concepts/playhouse-approved.png" }] };
    const files = { promptFiles: ["playhouse-scene.md", "playhouse-clock-face.md", "playhouse-clock-hand.md", "playhouse-reference-plaster-v1.md"], referenceFiles: ["SOURCE_MANIFEST.json", "SHA256SUMS.txt", "concepts/playhouse-approved.png"], reviewFiles: [] };
    expect(validateDocumentationClosure(files, authority)).toEqual({ success: true, errors: [] });
    expect(validateDocumentationClosure({ ...files, promptFiles: files.promptFiles.slice(0, -1) }, authority).success).toBe(false);
    expect(validateDocumentationClosure({ ...files, promptFiles: [...files.promptFiles, "playhouse-unregistered-material.md"] }, authority).success).toBe(false);
  });
});
