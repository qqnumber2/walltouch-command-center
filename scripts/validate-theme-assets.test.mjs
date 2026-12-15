import { describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import productionManifest from "../src/renderer/assets/themes/manifest.json";
import * as themeAssetValidation from "./validate-theme-assets.mjs";
import { scenePlans } from "../src/renderer/shell/design/scenePlans";
import productionComposition from "../src/renderer/assets/themes/composition.json";
import {
  EXPECTED_REFERENCES,
  inspectImageWithSharp,
  parseValidateThemeAssetsArgs,
  parsePromptRecord,
  readBoundedRegularFile,
  validatePortablePath,
  validateManifestDocument,
  validateAssetFacts,
  validateAssetClosure,
  validateCompositionDocument,
  validateDocumentationClosure,
  validateThemeBudgets,
  validateReferenceManifest,
  validateReferenceChecksums,
  validateProofReviewChecksums,
  validateSourceMapDocument,
  validateThemePackageRequirements,
  validateThemeAssets
} from "./validate-theme-assets.mjs";

describe("approved concept runtime packages", () => {
  test.each(["playhouse-clock-face", "playhouse-clock-hand", "stillwater-clock-enso"])("registers and decodes %s as exact component-owned artwork", async id => {
    const asset = productionManifest.assets.find(item => item.id === id);
    expect(asset).toBeDefined();
    expect(asset.role).toBe("fallback");
    const bytes = await readFile(`src/renderer/assets/themes/${asset.relativePath}`);
    const decoded = await inspectImageWithSharp(bytes, asset);
    expect(decoded).toMatchObject({ width: asset.width, height: asset.height, hasTransparency: true, alphaMin: 0, alphaMax: 1 });
    expect(bytes.length).toBe(asset.compressedBytes);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(asset.sha256);
    expect(validateThemeBudgets(productionManifest)).toEqual({ success: true, errors: [] });
    const urls = await readFile("src/renderer/shell/design/runtimeThemeAssetUrls.generated.ts", "utf8");
    expect(urls).toContain(`"themes/${asset.relativePath}"`);
    for (const change of [{ sha256: "f".repeat(64) }, { role: "midground" }, { themeId: "voltage" }, { promptRecord: "docs/theme-art/prompts/playhouse-scene.md" }, { alphaMin: 1 }]) {
      const substituted = structuredClone(productionManifest);
      Object.assign(substituted.assets.find(item => item.id === id), change);
      expect(() => validateManifestDocument(substituted)).toThrow(/authority|provenance/);
    }
  });
  test("includes exactly the new purpose clock prompt records in documentation closure", () => {
    const conceptReferences = ["stillwater", "playhouse"].map(themeId => ({ themeId, repositoryPath: `docs/theme-art/references/concepts/${themeId}-approved.png` }));
    const files = { promptFiles: ["stillwater-scene.md", "playhouse-scene.md", "stillwater-clock-enso.md", "playhouse-clock-face.md", "playhouse-clock-hand.md", "playhouse-reference-plaster-v1.md"], referenceFiles: ["SOURCE_MANIFEST.json", "SHA256SUMS.txt", ...conceptReferences.map(record => record.repositoryPath.replace("docs/theme-art/references/", ""))], reviewFiles: [] };
    const authority = { promptThemeIds: [], expectedReferences: [], requiredThemeIds: [], conceptReferences };
    expect(validateDocumentationClosure(files, authority)).toEqual({ success: true, errors: [] });
    expect(validateDocumentationClosure({ ...files, promptFiles: files.promptFiles.slice(0, -1) }, authority).success).toBe(false);
  });
  test("validates the registered scene masters and rejects substituted artwork provenance", () => {
    expect(() => validateManifestDocument(productionManifest)).not.toThrow();
    expect(() => validateCompositionDocument(productionComposition, productionManifest)).not.toThrow();
    expect(validateThemePackageRequirements(productionManifest, themeAssetValidation.REGISTERED_THEME_IDS).success).toBe(true);
    const substituted = structuredClone(productionManifest);
    substituted.assets.find(asset => asset.id === "orbital-scene-master").sha256 = "f".repeat(64);
    expect(() => validateManifestDocument(substituted)).toThrow(/authority|provenance/);
  });
});

const baseAsset = {
  id: "open-house-base",
  themeId: "open-house",
  role: "basePlate",
  relativePath: "open-house/base.webp",
  width: 1440,
  height: 2560,
  format: "webp",
  compressedBytes: 100,
  decodedBytes: 14_745_600,
  sha256: "a".repeat(64),
  crop: "cover",
  focalAnchor: { x: 0.5, y: 0.5 },
  safeAreas: [{ x: 0, y: 0, width: 1, height: 0.05 }],
  gridAnchors: [{ id: "center", x: 0.5, y: 0.5 }],
  foregroundOcclusion: "none",
  ownership: "User-approved WallTouch project artwork",
  generationMethod: "Built-in ImageGen production generation with local Sharp WebP optimization",
  license: "Authorized for WallTouch project-internal use and redistribution only; no public or third-party redistribution grant asserted",
  promptRecord: "docs/theme-art/prompts/open-house.md",
  provenance: "prompt/open-house/v1 with ref-gallery-cinematic-v1; generated source optimized into bundled runtime WebP",
  accessibilityFallback: { kind: "flat-semantic-v1" },
  hasTransparency: false,
  alphaMin: 1,
  alphaMax: 1
};

const headerAsset = {
  ...baseAsset,
  id: "open-house-header",
  role: "midground",
  relativePath: "open-house/header.webp"
};
const frameAsset = {
  ...baseAsset,
  id: "open-house-frame",
  role: "frame",
  relativePath: "open-house/frame.webp",
  hasTransparency: true,
  alphaMin: 0
};
const composition = {
  schemaVersion: 1,
  themes: [{
    themeId: "open-house",
    scenePlanId: "scene-v1/open-house",
    layers: {
      basePlate: "open-house-base",
      header: "open-house-header",
      frame: "open-house-frame",
      midground: [],
      foreground: []
    },
    frame: {
      capInsets: { top: 1, right: 1, bottom: 1, left: 1 },
      legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"]
    },
    bindings: [
      {
        recipeId: "open-house-daylight",
        assetIds: ["open-house-header"],
        pivot: { x: 0.5, y: 0.5 },
        overscan: { x: 0.1, y: 0 },
        extent: { x: 1, y: 0.1 },
        corridor: { x: 0, y: 0, width: 1, height: 0.1 }
      },
      {
        recipeId: "open-house-plant-sway",
        assetIds: ["open-house-header", "open-house-frame"],
        pivot: { x: 0.5, y: 1 },
        overscan: { x: 0.1, y: 0.1 },
        extent: { x: 0.2, y: 0.4 },
        corridor: { x: 0, y: 0.6, width: 1, height: 0.4 }
      }
    ]
  }]
};

function proofReviewText({
  themeId = "open-house",
  referenceSha256 = "1".repeat(64),
  comparisonSha256 = "2".repeat(64),
  profile = "qualification",
  fullBuildInputSha256 = "3".repeat(64),
  bundleSha256 = "4".repeat(64),
  qualifiedAssetManifestSha256 = "5".repeat(64),
  authenticatedEvidenceSha256 = "6".repeat(64),
  evidenceCoverage = "layout,motion,display-scale-100,display-scale-125,display-scale-150",
  primaryFrames = 30,
  supplementalFrames = 2,
  totalFrames = 32,
  status = "accepted",
  masterVerdict = "READY",
  unresolvedFindings = "none"
} = {}) {
  return `# ${themeId} proof review\n\nStatus: ${status}.\n\n- Theme ID: \`${themeId}\`\n- Reference SHA-256: \`${referenceSha256}\`\n- Qualification build profile: \`${profile}\`\n- Full build input SHA-256: \`${fullBuildInputSha256}\`\n- Bundle SHA-256: \`${bundleSha256}\`\n- Qualified asset manifest SHA-256: \`${qualifiedAssetManifestSha256}\`\n- Authenticated capture evidence SHA-256: \`${authenticatedEvidenceSha256}\`\n- Integrated evidence coverage: \`${evidenceCoverage}\`\n- Primary raw frame count: \`${primaryFrames}\`\n- Supplemental raw frame count: \`${supplementalFrames}\`\n- Total raw frame count: \`${totalFrames}\`\n- Comparison SHA-256: \`${comparisonSha256}\`\n\nMaster verdict: ${masterVerdict}.\n\nUnresolved findings: ${unresolvedFindings}.\n`;
}

describe("validateThemeAssets", () => {
  test("validates one closed fixture from the exact bytes supplied by injected adapters", async () => {
    const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
    const imageBytes = new Map([
      ["open-house/base.webp", Buffer.from("image-base")],
      ["open-house/header.webp", Buffer.from("image-header")],
      ["open-house/frame.webp", Buffer.from("image-frame")]
    ]);
    const cinematicLoopBytes = Buffer.from("000000186674797069736f6d0000020069736f6d6d703432", "hex");
    const cinematicSourceBytes = await readFile("src/renderer/assets/themes/open-house/gallery-environment.webp");
    const cinematicRecord = {
      version: 1,
      themeId: "open-house",
      relativePath: "open-house/cinematic-loop-v1.mp4",
      sha256: digest(cinematicLoopBytes),
      bytes: cinematicLoopBytes.length,
      width: 900,
      height: 1600,
      durationSeconds: 12,
      fps: 24,
      codec: "h264",
      audio: false,
      sourceRelativePath: "open-house/gallery-environment.webp",
      sourceSha256: "a7b8289905ceea5cf1fad406144b521637a1e8d230b0bad878a62117266b7d95",
      generationMethod: "Existing theme artwork with local GSAP/WebGL/Playwright/FFmpeg render"
    };
    const assets = [baseAsset, headerAsset, frameAsset].map((asset) => ({
      ...asset,
      compressedBytes: imageBytes.get(asset.relativePath).length,
      sha256: digest(imageBytes.get(asset.relativePath))
    }));
    const referenceBytes = Buffer.alloc(24);
    Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(referenceBytes);
    referenceBytes.writeUInt32BE(704, 16);
    referenceBytes.writeUInt32BE(903, 20);
    const expectedReference = {
      referenceId: "ref-gallery-cinematic-v1",
      repositoryPath: "docs/theme-art/references/cinematic-open-house.png",
      sourceRelativePath: "cinematic-seven-open-house.png",
      sha256: digest(referenceBytes), bytes: referenceBytes.length, width: 704, height: 903, status: "active"
    };
    const referenceRecord = {
      ...expectedReference,
      originalVisualizationName: "walltouch-cinematic-seven",
      format: "png",
      observedCreationTimeUtc: "2026-08-28T19:05:51.5838511Z",
      generationMethod: "Codex Visualize concept capture from the iterative WallTouch design workflow; exact historical generation prompt unavailable",
      projectOwnership: "User-approved WallTouch project artifact",
      redistributionLicense: "Authorized for WallTouch project-internal use and redistribution only; no public or third-party redistribution grant asserted",
      visualReferenceOnly: true, runtimeEligible: false, status: "active"
    };
    const approvedReferenceBytes = Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x07, 0x08, 0x05, 0x00, 0x02, 0xd0]);
    const expectedApprovedReference = {
      referenceId: "ref-gallery-approved-composition-v1",
      repositoryPath: "docs/theme-art/references/approved-gallery-home-dashboard.jpg",
      sourceRelativePath: "approved-gallery-home-dashboard.jpg",
      sha256: digest(approvedReferenceBytes), bytes: approvedReferenceBytes.length, width: 720, height: 1280, status: "active"
    };
    const approvedReferenceRecord = {
      ...expectedApprovedReference,
      originalVisualizationName: "walltouch-approved-compositions",
      format: "jpg",
      observedCreationTimeUtc: "2026-09-02T17:28:14.000Z",
      generationMethod: "Codex Visualize concept capture from the iterative WallTouch design workflow; exact historical generation prompt unavailable",
      projectOwnership: "User-approved WallTouch project artifact",
      redistributionLicense: "Authorized for WallTouch project-internal use and redistribution only; no public or third-party redistribution grant asserted",
      visualReferenceOnly: true, runtimeEligible: false, status: "active"
    };
    const prompt = `---\npromptId: prompt/open-house/v1\nthemeId: open-house\nrequestedLayers: [base-plate, header-surface, frame]\ntargetDimensions: 1440x2560\nalphaRequirement: opaque-base-with-separate-tight-alpha-components\ncropMode: cover-focal-anchor\nfocalAnchor: { x: 0.5, y: 0.5 }\nsafeZones: protected-stage-regions\npaletteSignature: quiet-warm-palette\nmotionPivot: bottom-root-pivots\npathAndSweptBounds: outside-protected-unions\nreferenceIds: [ref-gallery-cinematic-v1]\nsourceFilenames: [cinematic-seven-open-house.png]\nsourceHashes: [${expectedReference.sha256}]\n---\n\n# Production prompt\n\nCreate original runtime art.\n\nComposition reference only. Do not reproduce the baked dashboard.\n\nNegative constraints: no text, clocks, weather, labels, controls, icons, provider branding, photos, faces, private content, logos, trademarks, characters, or franchise imagery.\n`;
    const promptSha = digest(Buffer.from(prompt));
    const rows = assets.map((asset) => `| ${asset.id} | ${asset.relativePath} | ${asset.sha256} | ${asset.themeId} | ${asset.role} | prompt/open-house/v1 | ${promptSha} | ref-gallery-cinematic-v1 | ${expectedReference.sha256} | not-applicable | not-applicable | ${asset.generationMethod} | ${asset.ownership} | ${asset.license} | source-approved | integrated-pending |`).join("\n");
    const sourceMap = `# Asset Source Map\n\n## Proof runtime assets\n\n| Runtime asset ID | Runtime path | Runtime SHA-256 | Theme ID | Layer role | Prompt ID | Prompt SHA-256 | Reference IDs | Reference SHA-256 values | Generation input ID | Generation input SHA-256 | Generation method | Project ownership | Project-internal license | Source and licensing state | Integrated visual state |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n${rows}\n`;
    const reviewPath = "docs/theme-art/reviews/open-house/review.md";
    const comparisonPath = "docs/theme-art/reviews/open-house/comparison.png";
    const manifestBytes = Buffer.from(JSON.stringify({ assets }));
    const reviewBytes = Buffer.from(proofReviewText({
      referenceSha256: expectedApprovedReference.sha256,
      comparisonSha256: digest(referenceBytes),
      qualifiedAssetManifestSha256: digest(manifestBytes)
    }));
    const reviewChecksums = `${digest(referenceBytes)}  ${comparisonPath}\n${digest(reviewBytes)}  ${reviewPath}\n`;
    const files = new Map([
      ["src/renderer/assets/themes/manifest.json", manifestBytes],
      ["src/renderer/assets/themes/composition.json", Buffer.from(JSON.stringify(composition))],
      ["docs/theme-art/references/SOURCE_MANIFEST.json", Buffer.from(JSON.stringify({ schemaVersion: 1, corpusId: "codex-visualization/01a04530-de26-74c0-adf2-c3b86fb4ec44", references: [referenceRecord, approvedReferenceRecord] }))],
      ["docs/theme-art/references/SHA256SUMS.txt", Buffer.from(`${expectedApprovedReference.sha256}  ${expectedApprovedReference.repositoryPath}\n${expectedReference.sha256}  ${expectedReference.repositoryPath}\n`)],
      ["docs/theme-art/source-inputs/SOURCE_INPUT_MANIFEST.json", Buffer.from(JSON.stringify({ schemaVersion: 1, inputs: [] }))],
      ["dist-qualification/build-manifest.json", Buffer.from(JSON.stringify({ profile: "qualification", fullBuildInputHash: "3".repeat(64), bundleSha256: "4".repeat(64) }))],
      [expectedReference.repositoryPath, referenceBytes],
      [expectedApprovedReference.repositoryPath, approvedReferenceBytes],
      ["docs/theme-art/prompts/open-house.md", Buffer.from(prompt)],
      ["docs/theme-art/ASSET_SOURCE_MAP.md", Buffer.from(sourceMap)],
      ["docs/theme-art/motion/all-themes/render-open-house.json", Buffer.from(JSON.stringify(cinematicRecord))],
      ["src/renderer/assets/themes/open-house/cinematic-loop-v1.mp4", cinematicLoopBytes],
      ["src/renderer/assets/themes/open-house/gallery-environment.webp", cinematicSourceBytes],
      [comparisonPath, referenceBytes],
      [reviewPath, reviewBytes],
      ["docs/theme-art/reviews/open-house/SHA256SUMS.txt", Buffer.from(reviewChecksums)],
      ...[...imageBytes].map(([path, bytes]) => [`src/renderer/assets/themes/${path}`, bytes])
    ]);
    const io = {
      readFile: async (path, maxBytes) => {
        const bytes = files.get(path);
        if (!bytes) throw new Error(`missing ${path}`);
        if (bytes.length > maxBytes) throw new Error(`oversize ${path}`);
        return bytes;
      },
      listThemeFiles: async () => [...imageBytes.keys(), "open-house/cinematic-loop-v1.mp4"],
      listPromptFiles: async () => ["open-house.md"],
      listReferenceFiles: async () => ["SOURCE_MANIFEST.json", "SHA256SUMS.txt", "approved-gallery-home-dashboard.jpg", "cinematic-open-house.png"],
      listSourceInputFiles: async () => ["SOURCE_INPUT_MANIFEST.json"],
      listReviewFiles: async () => ["open-house/SHA256SUMS.txt", "open-house/comparison.png", "open-house/review.md"],
      inspectImage: async (_bytes, asset) => ({
        format: asset.format, width: asset.width, height: asset.height, frameCount: 1, orientation: 1,
        colorSpace: "srgb", hasTransparency: asset.hasTransparency, alphaMin: asset.alphaMin, alphaMax: asset.alphaMax,
        truncated: false, trailingCorruption: false
      })
    };
    await expect(validateThemeAssets({ expectedReferences: [expectedReference, expectedApprovedReference], expectedGenerationInputs: [], promptThemeIds: ["open-house"], requiredThemeIds: ["open-house"] }, io)).resolves.toEqual({ success: true, errors: [] });

    const environmentOnlyFiles = new Map(files);
    environmentOnlyFiles.set("docs/theme-art/references/SOURCE_MANIFEST.json", Buffer.from(JSON.stringify({ schemaVersion: 1, corpusId: "codex-visualization/01a04530-de26-74c0-adf2-c3b86fb4ec44", references: [referenceRecord] })));
    environmentOnlyFiles.set("docs/theme-art/references/SHA256SUMS.txt", Buffer.from(`${expectedReference.sha256}  ${expectedReference.repositoryPath}\n`));
    environmentOnlyFiles.delete(expectedApprovedReference.repositoryPath);
    const environmentOnlyReviewBytes = Buffer.from(proofReviewText({
      referenceSha256: expectedReference.sha256,
      comparisonSha256: digest(referenceBytes),
      qualifiedAssetManifestSha256: digest(manifestBytes)
    }));
    environmentOnlyFiles.set(reviewPath, environmentOnlyReviewBytes);
    environmentOnlyFiles.set("docs/theme-art/reviews/open-house/SHA256SUMS.txt", Buffer.from(`${digest(referenceBytes)}  ${comparisonPath}\n${digest(environmentOnlyReviewBytes)}  ${reviewPath}\n`));
    const environmentOnlyIo = {
      ...io,
      readFile: async (path, maxBytes) => {
        const bytes = environmentOnlyFiles.get(path);
        if (!bytes) throw new Error(`missing ${path}`);
        if (bytes.length > maxBytes) throw new Error(`oversize ${path}`);
        return bytes;
      },
      listReferenceFiles: async () => ["SOURCE_MANIFEST.json", "SHA256SUMS.txt", "cinematic-open-house.png"]
    };
    const missingApproved = await validateThemeAssets({ expectedReferences: [expectedReference], expectedGenerationInputs: [], promptThemeIds: ["open-house"], requiredThemeIds: ["open-house"] }, environmentOnlyIo);
    expect(missingApproved.success).toBe(false);
    expect(missingApproved.errors.join(" ")).toMatch(/approved|proof-theme reference authority/i);
  });

  test("fails closed before decode when the manifest is malformed", async () => {
    let decoded = false;
    const io = {
      readFile: async () => Buffer.from('{"assets":[]}'),
      listThemeFiles: async () => [],
      listPromptFiles: async () => [],
      listReferenceFiles: async () => [],
      listSourceInputFiles: async () => [],
      listReviewFiles: async () => [],
      inspectImage: async () => { decoded = true; }
    };
    const result = await validateThemeAssets({ expectedReferences: [], expectedGenerationInputs: [], promptThemeIds: [] }, io);
    expect(result.success).toBe(false);
    expect(decoded).toBe(false);
  });
});

describe("parseValidateThemeAssetsArgs", () => {
  test("accepts only the fixed production manifest and a registered optional theme", () => {
    expect(parseValidateThemeAssetsArgs([])).toEqual({
      manifestPath: "src/renderer/assets/themes/manifest.json",
      theme: null,
      proofReviewPolicy: "required"
    });
    expect(parseValidateThemeAssetsArgs([
      "--manifest", "src/renderer/assets/themes/manifest.json",
      "--theme", "open-house",
      "--proof-review-policy", "defer"
    ])).toEqual({ manifestPath: "src/renderer/assets/themes/manifest.json", theme: "open-house", proofReviewPolicy: "defer" });
  });

  test.each([
    [["--theme", "unknown"], "registered"],
    [["--theme", "open-house", "--theme", "colorful"], "Duplicate"],
    [["--manifest", "other.json"], "production manifest"],
    [["--proof-review-policy", "skip"], "proof review policy"],
    [["--theme=open-house"], "Unknown"],
    [["open-house"], "positional"],
    [["--unknown", "value"], "Unknown"],
    [["--theme"], "Missing"],
    [["--theme", "open\0house"], "NUL"]
  ])("rejects malformed arguments %#", (argv, message) => {
    expect(() => parseValidateThemeAssetsArgs(argv)).toThrow(message);
  });
});

describe("validatePortablePath", () => {
  test("accepts one normalized lower-case repository path", () => {
    expect(validatePortablePath("open-house/base.webp")).toBe("open-house/base.webp");
  });

  test.each([
    "", ".", "../base.webp", "open-house/../base.webp", "open-house//base.webp", "open-house/./base.webp",
    "/open-house/base.webp", "C:/open-house/base.webp", "C:base.webp", "\\\\server\\share\\base.webp",
    "open-house\\base.webp", "open-house/base.webp:stream", "open-house/base.webp?x=1", "open-house/base.webp#x",
    "open-house/CON.webp", "open-house/base.webp.", "open-house/base.webp ", "Open-House/base.webp", "https://example.test/base.webp"
  ])("rejects unsafe Windows or non-canonical path %s", (value) => {
    expect(() => validatePortablePath(value)).toThrow();
  });
});

describe("validateManifestDocument", () => {
  test("accepts the independently generated Aurora Falls base plate and rejects false inherited provenance", () => {
    const auroraAsset = {
      ...baseAsset,
      id: "aurora-falls-environment-v1",
      themeId: "aurora-falls-cinematic",
      relativePath: "aurora-falls-cinematic/environment-v1.webp",
      width: 900,
      height: 1600,
      compressedBytes: 351646,
      decodedBytes: 5760000,
      sha256: "346a02c2f9ed3cc204a31a554cbe782edd10beae7c08f9e7b83c29802520eebc",
      promptRecord: "docs/theme-art/prompts/aurora-falls-cinematic.md",
      provenance: "prompt/aurora-falls-cinematic/v1; generated from source-aurora-falls-environment-v1 SHA-256 78f34df9bc4e3d4b8f3174acee3616bc60f01a1aa184ec07c176b94a39cbbbbf; optimized into bundled runtime WebP"
    };
    expect(() => validateManifestDocument({ assets: [auroraAsset] })).not.toThrow();
    expect(() => validateManifestDocument({ assets: [{ ...auroraAsset, provenance: "byte-identical reuse of living-canopy" }] })).toThrow("production provenance");
  });

  test("validates each cinematic loop against its own frozen rendering authority", async () => {
    const bytes = Buffer.from("000000186674797069736f6d0000020069736f6d6d703432", "hex");
    const sourceBytes = await readFile("src/renderer/assets/themes/aurora-falls-cinematic/environment-v1.webp");
    const record = { version: 1, themeId: "aurora-falls-cinematic", relativePath: "aurora-falls-cinematic/loop.mp4", sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length, width: 900, height: 1600, durationSeconds: 12, fps: 24, codec: "h264", audio: false, sourceRelativePath: "aurora-falls-cinematic/environment-v1.webp", sourceSha256: "346a02c2f9ed3cc204a31a554cbe782edd10beae7c08f9e7b83c29802520eebc", generationMethod: "Built-in ImageGen artwork with local GSAP/WebGL/Playwright/FFmpeg render" };
    expect(themeAssetValidation.validateCinematicMotionRecord(record, bytes, sourceBytes)).toEqual(record);
    expect(() => themeAssetValidation.validateCinematicMotionRecord({ ...record, sourceRelativePath: "living-canopy/environment-v2.webp" }, bytes, sourceBytes)).toThrow("source authority");
  });

  test("accepts an additive theme loop record at its exact frozen authority", async () => {
    const loopBytes = Buffer.from("000000186674797069736f6d0000020069736f6d6d703432", "hex");
    const sourceBytes = await readFile("src/renderer/assets/themes/open-house/gallery-environment.webp");
    const record = {
      version: 1,
      themeId: "open-house",
      relativePath: "open-house/cinematic-loop-v1.mp4",
      sha256: createHash("sha256").update(loopBytes).digest("hex"),
      bytes: loopBytes.length,
      width: 900,
      height: 1600,
      durationSeconds: 12,
      fps: 24,
      codec: "h264",
      audio: false,
      sourceRelativePath: "open-house/gallery-environment.webp",
      sourceSha256: "a7b8289905ceea5cf1fad406144b521637a1e8d230b0bad878a62117266b7d95",
      generationMethod: "Existing theme artwork with local GSAP/WebGL/Playwright/FFmpeg render"
    };

    expect(themeAssetValidation.validateCinematicMotionRecord(record, loopBytes, sourceBytes)).toEqual(record);
  });

  test("rejects altered additive source identity and source bytes", async () => {
    const loopBytes = Buffer.from("000000186674797069736f6d0000020069736f6d6d703432", "hex");
    const sourceBytes = await readFile("src/renderer/assets/themes/open-house/gallery-environment.webp");
    const record = {
      version: 1,
      themeId: "open-house",
      relativePath: "open-house/cinematic-loop-v1.mp4",
      sha256: createHash("sha256").update(loopBytes).digest("hex"),
      bytes: loopBytes.length,
      width: 900,
      height: 1600,
      durationSeconds: 12,
      fps: 24,
      codec: "h264",
      audio: false,
      sourceRelativePath: "open-house/gallery-environment.webp",
      sourceSha256: "a7b8289905ceea5cf1fad406144b521637a1e8d230b0bad878a62117266b7d95",
      generationMethod: "Existing theme artwork with local GSAP/WebGL/Playwright/FFmpeg render"
    };

    expect(() => themeAssetValidation.validateCinematicMotionRecord({ ...record, sourceRelativePath: "open-house/base.webp" }, loopBytes, sourceBytes)).toThrow("source authority");
    expect(() => themeAssetValidation.validateCinematicMotionRecord({ ...record, sourceSha256: "0".repeat(64) }, loopBytes, sourceBytes)).toThrow("source authority");
    expect(() => themeAssetValidation.validateCinematicMotionRecord(record, loopBytes, Buffer.concat([sourceBytes, Buffer.from("altered")]))).toThrow("source bytes");
    expect(() => themeAssetValidation.validateCinematicMotionRecord(record, loopBytes)).toThrow("source bytes");
  });

  test("validates the single cinematic loop's frozen rendering record and exact bytes", async () => {
    const bytes = Buffer.from("000000186674797069736f6d0000020069736f6d6d703432", "hex");
    const sourceBytes = await readFile("src/renderer/assets/themes/living-canopy/environment-v2.webp");
    const record = { version: 1, themeId: "living-canopy-cinematic", relativePath: "living-canopy-cinematic/loop.mp4", sha256: createHash("sha256").update(bytes).digest("hex"), bytes: bytes.length, width: 900, height: 1600, durationSeconds: 12, fps: 24, codec: "h264", audio: false, sourceRelativePath: "living-canopy/environment-v2.webp", sourceSha256: "697f9b0a51163e75afdb477caa2150563ea543bd2748e3302939e4879acdacc0", generationMethod: "Local GSAP/Hyperframes render" };
    expect(themeAssetValidation.validateCinematicMotionRecord(record, bytes, sourceBytes)).toEqual(record);
    for (const mutation of [{ relativePath: "living-canopy/loop.mp4" }, { audio: true }, { width: 1440 }, { sha256: "0".repeat(64) }, { sourceSha256: "0".repeat(64) }, { extra: true }]) {
      expect(() => themeAssetValidation.validateCinematicMotionRecord({ ...record, ...mutation }, bytes, sourceBytes)).toThrow();
    }
    expect(() => themeAssetValidation.validateCinematicMotionRecord(record, Buffer.concat([bytes, Buffer.from("extra")]), sourceBytes)).toThrow();
  });

  test("includes only the explicitly validated cinematic loop in asset closure", () => {
    const paths = productionManifest.assets.map((asset) => asset.relativePath);
    const loopPath = "living-canopy-cinematic/loop.mp4";
    expect(validateAssetClosure(productionManifest, [...paths, loopPath], loopPath).success).toBe(true);
    expect(validateAssetClosure(productionManifest, [...paths, loopPath]).success).toBe(false);
    expect(validateAssetClosure(productionManifest, [...paths, "living-canopy/loop.mp4"], "living-canopy/loop.mp4").success).toBe(false);
  });

  test("includes only an explicitly validated additive loop in asset closure", () => {
    const paths = productionManifest.assets.map((asset) => asset.relativePath);
    const loopPath = "open-house/cinematic-loop-v1.mp4";
    expect(validateAssetClosure(productionManifest, [...paths, loopPath], loopPath).success).toBe(true);
    expect(validateAssetClosure(productionManifest, [...paths, loopPath]).success).toBe(false);
    expect(validateAssetClosure(productionManifest, [...paths, "open-house/cinematic-loop-v2.mp4"], "open-house/cinematic-loop-v2.mp4").success).toBe(false);
  });
  test("accepts independent Canopy copies but rejects altered source metadata", () => {
    const manifest = structuredClone(productionManifest);
    expect(() => validateManifestDocument(manifest)).not.toThrow();
    const copy = manifest.assets.find((asset) => asset.id === "canopy-cinematic-environment-v1");
    expect(copy).toBeDefined();
    copy.sha256 = "0".repeat(64);
    expect(() => validateManifestDocument(manifest)).toThrow("byte-identical Canopy source metadata");
  });
  test("accepts a strict installed-theme manifest", () => {
    expect(validateManifestDocument({ assets: [baseAsset] })).toEqual({ assets: [baseAsset] });
  });

  test("accepts the approved visualization-raster provenance for an illustrated theme", () => {
    const illustratedAsset = {
      ...baseAsset,
      id: "lattice-base",
      themeId: "signal-lattice",
      relativePath: "signal-lattice/base.webp",
      generationMethod: "Approved WallTouch visualization rasterization with local Sharp WebP optimization",
      promptRecord: "docs/theme-art/prompts/signal-lattice.md",
      provenance: "prompt/signal-lattice/v1 with ref-signal-lattice-illustrated-v1; generated from source-immersive-worlds-scene-v1 SHA-256 fd09e04bc0fc3f5fa32df2d29814c7d9b28c9fbe2e6ba1afbb2c4866fecce2d8; optimized into bundled runtime WebP"
    };

    expect(validateManifestDocument({ assets: [illustratedAsset] })).toEqual({ assets: [illustratedAsset] });
  });

  test.each([
    ["unknown manifest key", { assets: [baseAsset], extra: true }],
    ["unknown asset key", { assets: [{ ...baseAsset, extra: true }] }],
    ["empty safe areas", { assets: [{ ...baseAsset, safeAreas: [] }] }],
    ["duplicate anchor", { assets: [{ ...baseAsset, gridAnchors: [baseAsset.gridAnchors[0], baseAsset.gridAnchors[0]] }] }],
    ["duplicate path ignoring case", { assets: [baseAsset, { ...baseAsset, id: "other", relativePath: "OPEN-HOUSE/base.webp" }] }],
    ["wrong extension", { assets: [{ ...baseAsset, relativePath: "open-house/base.avif" }] }]
  ])("rejects %s", (_name, manifest) => {
    expect(() => validateManifestDocument(manifest)).toThrow();
  });

  test.each([
    ["self-asserted ownership", { ownership: "My project owns this" }],
    ["self-asserted generation method", { generationMethod: "Generated locally" }],
    ["self-asserted license", { license: "Private license" }],
    ["wrong prompt record", { promptRecord: "docs/theme-art/prompts/colorful.md" }],
    ["incomplete provenance", { provenance: "prompt/open-house/v1" }]
  ])("rejects %s instead of the code-owned production provenance", (_name, mutation) => {
    expect(() => validateManifestDocument({ assets: [{ ...baseAsset, ...mutation }] })).toThrow("provenance");
  });
});

describe("validateReferenceManifest", () => {
  const expected = [{
    referenceId: "ref-gallery-cinematic-v1",
    repositoryPath: "docs/theme-art/references/cinematic-open-house.png",
    sourceRelativePath: "cinematic-seven-open-house.png",
    sha256: "1".repeat(64),
    bytes: 184089,
    width: 704,
    height: 903,
    status: "reserved"
  }];
  const record = {
    ...expected[0],
    originalVisualizationName: "walltouch-cinematic-seven",
    format: "png",
    observedCreationTimeUtc: "2026-08-28T19:05:51.5838511Z",
    generationMethod: "Codex Visualize concept capture from the iterative WallTouch design workflow; exact historical generation prompt unavailable",
    projectOwnership: "User-approved WallTouch project artifact",
    redistributionLicense: "Authorized for WallTouch project-internal use and redistribution only; no public or third-party redistribution grant asserted",
    visualReferenceOnly: true,
    runtimeEligible: false,
    status: "reserved"
  };

  test("accepts the exact portable reference record without an absolute path", () => {
    expect(validateReferenceManifest({ schemaVersion: 1, corpusId: "codex-visualization/01a04530-de26-74c0-adf2-c3b86fb4ec44", references: [record] }, expected).references).toEqual([record]);
  });

  test("accepts approved JPEG composition targets while retaining cinematic environment references", () => {
    const approved = {
      referenceId: "ref-gallery-approved-composition-v1",
      repositoryPath: "docs/theme-art/references/approved-gallery-home-dashboard.jpg",
      sourceRelativePath: "approved-gallery-home-dashboard.jpg",
      originalVisualizationName: "walltouch-approved-compositions",
      sha256: "1d84bf60b534d02e3672290a62fdcc9ac5535b168d43065d7cdd681a565c339f",
      bytes: 78145,
      format: "jpg",
      width: 720,
      height: 1280,
      observedCreationTimeUtc: "2026-09-02T17:28:14.000Z",
      generationMethod: "Codex Visualize concept capture from the iterative WallTouch design workflow; exact historical generation prompt unavailable",
      projectOwnership: "User-approved WallTouch project artifact",
      redistributionLicense: "Authorized for WallTouch project-internal use and redistribution only; no public or third-party redistribution grant asserted",
      visualReferenceOnly: true,
      runtimeEligible: false,
      status: "active"
    };

    expect(validateReferenceManifest({
      schemaVersion: 1,
      corpusId: "codex-visualization/01a04530-de26-74c0-adf2-c3b86fb4ec44",
      references: [record, approved]
    }, [expected[0], approved]).references).toEqual([record, approved]);
  });

  test("publishes all three approved composition targets alongside the cinematic corpus", () => {
    expect(EXPECTED_REFERENCES.filter(({ repositoryPath }) => repositoryPath.endsWith(".jpg"))).toEqual([
      expect.objectContaining({ repositoryPath: "docs/theme-art/references/approved-gallery-home-dashboard.jpg", sha256: "1d84bf60b534d02e3672290a62fdcc9ac5535b168d43065d7cdd681a565c339f" }),
      expect.objectContaining({ repositoryPath: "docs/theme-art/references/approved-prism-editorial-daybook.jpg", sha256: "47e5d38a26ee649d301568eddafa6f22e5e3b0f6c71620628abc0b1b77b1088a" }),
      expect.objectContaining({ repositoryPath: "docs/theme-art/references/approved-starfall-command-center.jpg", sha256: "05e55eadece00038d080e2ea2573784848621afb49b918a05cb624f9fca57928" })
    ]);
    expect(EXPECTED_REFERENCES.filter(({ repositoryPath }) => repositoryPath.includes("/cinematic-"))).toHaveLength(7);
  });

  test.each([
    ["unknown key", { ...record, absolutePath: "C:/Users/private/source.png" }],
    ["runtime eligibility", { ...record, runtimeEligible: true }],
    ["wrong hash", { ...record, sha256: "2".repeat(64) }],
    ["remote source", { ...record, sourceRelativePath: "https://example.test/a.png" }]
  ])("rejects %s", (_name, changed) => {
    expect(() => validateReferenceManifest({ schemaVersion: 1, corpusId: "codex-visualization/01a04530-de26-74c0-adf2-c3b86fb4ec44", references: [changed] }, expected)).toThrow();
  });
});

describe("validateReferenceChecksums", () => {
  const expected = [
    { repositoryPath: "docs/theme-art/references/b.png", sha256: "b".repeat(64) },
    { repositoryPath: "docs/theme-art/references/a.png", sha256: "a".repeat(64) }
  ];

  test("accepts one sorted lower-case checksum line per frozen reference", () => {
    expect(validateReferenceChecksums(`${"a".repeat(64)}  docs/theme-art/references/a.png\n${"b".repeat(64)}  docs/theme-art/references/b.png\n`, expected)).toEqual({ success: true, errors: [] });
  });

  test.each([
    ["unsorted", `${"b".repeat(64)}  docs/theme-art/references/b.png\n${"a".repeat(64)}  docs/theme-art/references/a.png\n`],
    ["absolute", `${"a".repeat(64)}  C:/private/a.png\n${"b".repeat(64)}  docs/theme-art/references/b.png\n`],
    ["uppercase", `${"A".repeat(64)}  docs/theme-art/references/a.png\n${"b".repeat(64)}  docs/theme-art/references/b.png\n`]
  ])("rejects %s checksum authority", (_name, text) => {
    expect(validateReferenceChecksums(text, expected).success).toBe(false);
  });
});

describe("validateCompositionDocument", () => {
  const manifest = { assets: [baseAsset, headerAsset, frameAsset] };

  test("requires exactly the Bathysphere environment and real-alpha 640px jellyfish", () => {
    const bathysphere = {
      schemaVersion: 1,
      themes: [{
        themeId: "bathysphere", scenePlanId: "scene-v1/bathysphere",
        layers: { basePlate: "bathysphere-environment-v2", header: null, frame: null, midground: ["bathysphere-jellyfish-v2"], foreground: [] },
        frame: composition.themes[0].frame, bindings: []
      }]
    };
    const assets = [
      { ...baseAsset, id: "bathysphere-environment-v2", themeId: "bathysphere" },
      { ...baseAsset, id: "bathysphere-jellyfish-v2", themeId: "bathysphere", role: "midground", width: 640, height: 640, hasTransparency: true, alphaMin: 0 },
      { ...baseAsset, id: "bathysphere-fish-a", themeId: "bathysphere", role: "fallback" }
    ];
    expect(validateCompositionDocument(bathysphere, { assets })).toEqual(bathysphere);
    expect(validateThemePackageRequirements({ assets }, ["bathysphere"])).toEqual({ success: true, errors: [] });
    const extraLayer = structuredClone(bathysphere);
    extraLayer.themes[0].layers.midground.push("bathysphere-fish-a");
    expect(() => validateCompositionDocument(extraLayer, { assets })).toThrow(/only its environment and retained jellyfish/i);
    for (const mutation of [{ hasTransparency: false, alphaMin: 1 }, { width: 1280 }, { role: "fallback" }]) {
      expect(validateThemePackageRequirements({ assets: assets.map((asset) => asset.id === "bathysphere-jellyfish-v2" ? { ...asset, ...mutation } : asset) }, ["bathysphere"]).success).toBe(false);
    }
    expect(validateThemePackageRequirements({ assets: assets.map((asset) => asset.id === "bathysphere-fish-a" ? { ...asset, role: "midground" } : asset) }, ["bathysphere"]).success).toBe(false);
  });

  test("accepts the exact Archive v2 package and rejects a legacy layer reintroduced as active", () => {
    const archive = {
      schemaVersion: 1,
      themes: [{
        themeId: "moonlit-archive", scenePlanId: "scene-v1/moonlit-archive",
        layers: { basePlate: "archive-environment-v2", header: null, frame: null, midground: ["archive-astrolabe-v2", "archive-page-v2"], foreground: [] },
        frame: composition.themes[0].frame, bindings: []
      }]
    };
    const assets = [
      { ...baseAsset, id: "archive-environment-v2", themeId: "moonlit-archive" },
      { ...baseAsset, id: "archive-astrolabe-v2", themeId: "moonlit-archive", role: "midground", width: 768, height: 768, hasTransparency: true, alphaMin: 0 },
      { ...baseAsset, id: "archive-page-v2", themeId: "moonlit-archive", role: "midground", width: 512, height: 512, hasTransparency: true, alphaMin: 0 }
    ];
    expect(validateCompositionDocument(archive, { assets })).toEqual(archive);
    expect(validateThemePackageRequirements({ assets }, ["moonlit-archive"])).toEqual({ success: true, errors: [] });
    const extraLayer = structuredClone(archive);
    extraLayer.themes[0].layers.midground.push("archive-page-a");
    expect(() => validateCompositionDocument(extraLayer, { assets })).toThrow(/only its environment and retained astrolabe and page/i);
    expect(validateThemePackageRequirements({ assets: assets.map((asset) => asset.id === "archive-page-v2" ? { ...asset, hasTransparency: false, alphaMin: 1 } : asset) }, ["moonlit-archive"]).success).toBe(false);
  });

  test("accepts the strict runtime composition and permits bindings to reuse a layer asset", () => {
    expect(validateCompositionDocument(composition, manifest)).toEqual(composition);
  });

  test("permits a foreground asset behind the interface only when its occlusion contract says so", () => {
    const foreground = {
      ...baseAsset,
      id: "open-house-foreground",
      role: "foreground",
      relativePath: "open-house/foreground.webp",
      foregroundOcclusion: "behind-interface"
    };
    const candidate = {
      ...composition,
      themes: [{
        ...composition.themes[0],
        layers: {
          ...composition.themes[0].layers,
          midground: [foreground.id]
        }
      }]
    };

    expect(validateCompositionDocument(candidate, { assets: [...manifest.assets, foreground] })).toEqual(candidate);
    expect(() => validateCompositionDocument(candidate, {
      assets: [...manifest.assets, { ...foreground, foregroundOcclusion: "peripheral-only" }]
    })).toThrow("Composition midground layer has wrong role");
  });

  test("matches every production scene recipe cinematic cardinality", () => {
    for (const [themeId, scenePlan] of Object.entries(scenePlans)) {
      const baseId = ["solstice", "orbital", "studio", "voltage", "stillwater", "playhouse"].includes(themeId) ? `${themeId}-scene-master` : themeId === "aurora-falls-cinematic" ? "aurora-falls-environment-v1" : themeId === "living-canopy-cinematic" ? "canopy-cinematic-environment-v1" : themeId === "bathysphere" ? "bathysphere-environment-v2" : themeId === "living-canopy" ? "canopy-environment-v2" : themeId === "moonlit-archive" ? "archive-environment-v2" : `${themeId}-base`;
      const headerId = `${themeId}-header`;
      const frameId = `${themeId}-frame`;
      const bindings = scenePlan.recipes.map((recipe) => ({
        recipeId: recipe.id,
        assetIds: recipe.cinematicIds.map((_, index) => `${recipe.id}-asset-${index + 1}`),
        pivot: { x: 0.5, y: 0.5 },
        overscan: { x: 0.1, y: 0 },
        extent: { x: 1, y: 0.1 },
        corridor: { x: 0, y: 0, width: 1, height: 0.1 }
      }));
      const retainedIds = ["solstice", "orbital", "studio", "voltage", "stillwater", "playhouse"].includes(themeId) ? [] : themeId === "aurora-falls-cinematic" ? [] : themeId === "living-canopy-cinematic" ? ["canopy-cinematic-foliage-v1"] : themeId === "bathysphere" ? ["bathysphere-jellyfish-v2"] : themeId === "living-canopy" ? ["canopy-foliage-v2"] : themeId === "moonlit-archive" ? ["archive-astrolabe-v2", "archive-page-v2"] : null;
      const activeBindings = retainedIds ? [] : bindings;
      const motionIds = activeBindings.flatMap((binding) => binding.assetIds);
      const candidate = {
        schemaVersion: 1,
        themes: [{
          themeId,
          scenePlanId: scenePlan.id,
          layers: retainedIds
            ? { basePlate: baseId, header: null, frame: null, midground: retainedIds, foreground: [] }
            : { basePlate: baseId, header: headerId, frame: frameId, midground: motionIds, foreground: [] },
          frame: { capInsets: { top: 1, right: 1, bottom: 1, left: 1 }, legalSpans: ["4x3", "4x2", "2x3", "2x2", "1x2"] },
          bindings: activeBindings
        }]
      };
      const candidateManifest = {
        assets: [
          { id: baseId, themeId, role: "basePlate" },
          ...(retainedIds ? retainedIds.map((id) => ({ id, themeId, role: "midground" })) : [
            { id: headerId, themeId, role: "midground" },
            { id: frameId, themeId, role: "frame" }
          ]),
          ...motionIds.map((id) => ({ id, themeId, role: "midground" }))
        ]
      };

      expect(validateCompositionDocument(candidate, candidateManifest)).toEqual(candidate);
    }
  });

  test("rejects a binding whose recipe is absent from the production scene plan authority", () => {
    const candidate = {
      ...composition,
      themes: [{
        ...composition.themes[0],
        bindings: [{ ...composition.themes[0].bindings[0], recipeId: "open-house-unknown" }]
      }]
    };

    expect(() => validateCompositionDocument(candidate, manifest)).toThrow("Unknown scene recipe");
  });

  test("rejects binding asset cardinality that differs from the recipe cinematic instance count", () => {
    const candidate = {
      ...composition,
      themes: [{
        ...composition.themes[0],
        bindings: [{ ...composition.themes[0].bindings[0], assetIds: ["open-house-header", "open-house-frame"] }]
      }]
    };

    expect(() => validateCompositionDocument(candidate, manifest)).toThrow("requires exactly 1 cinematic asset");
  });

  test("rejects a scene plan with any production recipe binding omitted", () => {
    const candidate = {
      ...composition,
      themes: [{
        ...composition.themes[0],
        bindings: composition.themes[0].bindings.slice(0, 1)
      }]
    };

    expect(() => validateCompositionDocument(candidate, manifest)).toThrow("missing production recipe binding");
  });

  test.each([
    ["unknown key", { ...composition, extra: true }],
    ["wrong scene plan", { ...composition, themes: [{ ...composition.themes[0], scenePlanId: "scene-v1/colorful" }] }],
    ["incomplete spans", { ...composition, themes: [{ ...composition.themes[0], frame: { ...composition.themes[0].frame, legalSpans: ["4x3", "4x2", "2x3", "2x2", "2x2"] } }] }],
    ["duplicate layer", { ...composition, themes: [{ ...composition.themes[0], layers: { ...composition.themes[0].layers, header: "open-house-base" } }] }],
    ["unknown asset", { ...composition, themes: [{ ...composition.themes[0], bindings: [{ ...composition.themes[0].bindings[0], assetIds: ["missing"] }] }] }],
    ["invalid corridor", { ...composition, themes: [{ ...composition.themes[0], bindings: [{ ...composition.themes[0].bindings[0], corridor: { x: 0.9, y: 0, width: 0.2, height: 1 } }] }] }]
  ])("rejects %s", (_name, candidate) => {
    expect(() => validateCompositionDocument(candidate, manifest)).toThrow();
  });

  test("rejects a same-ID binding to an asset owned by another theme", () => {
    const manifestWithCrossTheme = { assets: [baseAsset, headerAsset, { ...frameAsset, themeId: "colorful" }] };
    expect(() => validateCompositionDocument(composition, manifestWithCrossTheme)).toThrow("same-theme");
  });

  test("permits a direct-authored fallback asset outside the painted composition", () => {
    const fallback = { ...headerAsset, id: "open-house-direct-authored", role: "fallback", relativePath: "open-house/direct-authored.webp" };

    expect(validateCompositionDocument(composition, { assets: [...manifest.assets, fallback] })).toEqual(composition);
  });

  test("rejects any painted manifest asset not reachable from the composition", () => {
    const orphan = { ...headerAsset, id: "open-house-orphan", relativePath: "open-house/orphan.webp" };
    expect(() => validateCompositionDocument(composition, { assets: [...manifest.assets, orphan] })).toThrow("orphan");
  });
});

describe("validateThemePackageRequirements", () => {
  test("accepts exactly one opaque 1440x2560 base and a frame for each required theme", () => {
    expect(validateThemePackageRequirements({ assets: [baseAsset, headerAsset, frameAsset] }, ["open-house"])).toEqual({ success: true, errors: [] });
  });

  test.each([
    ["missing proof theme", [baseAsset, headerAsset, frameAsset], ["open-house", "colorful"]],
    ["future theme installed", [baseAsset, headerAsset, frameAsset, { ...baseAsset, id: "deep-space-base", themeId: "deep-space", relativePath: "deep-space/base.webp" }], ["open-house"]],
    ["dual base", [baseAsset, { ...baseAsset, id: "second", relativePath: "open-house/second.webp" }, frameAsset], ["open-house"]],
    ["wrong base dimensions", [{ ...baseAsset, width: 100 }, frameAsset], ["open-house"]],
    ["transparent base", [{ ...baseAsset, hasTransparency: true, alphaMin: 0 }, frameAsset], ["open-house"]],
    ["missing frame", [baseAsset, headerAsset], ["open-house"]]
  ])("rejects %s", (_name, assets, required) => {
    expect(validateThemePackageRequirements({ assets }, required).success).toBe(false);
  });
});

describe("validateAssetClosure", () => {
  const manifest = { assets: [baseAsset, headerAsset, frameAsset] };
  const paths = manifest.assets.map((asset) => asset.relativePath);

  test("accepts exactly the files owned by the manifest", () => {
    expect(validateAssetClosure(manifest, paths)).toEqual({ success: true, errors: [] });
  });

  test.each([
    ["undeclared file", [...paths, "open-house/debug.png"]],
    ["missing declared file", paths.slice(1)],
    ["case-fold collision", [...paths, "OPEN-HOUSE/base.webp"]],
    ["duplicate spelling", [...paths, paths[0]]],
    ["traversal", [...paths, "../escape.webp"]]
  ])("rejects %s", (_name, actualPaths) => {
    expect(validateAssetClosure(manifest, actualPaths).success).toBe(false);
  });
});

describe("validateDocumentationClosure", () => {
  const authority = {
    promptThemeIds: ["open-house"],
    expectedReferences: [{ repositoryPath: "docs/theme-art/references/cinematic-open-house.png" }],
    requiredThemeIds: ["open-house"]
  };
  const files = {
    promptFiles: ["open-house.md"],
    referenceFiles: ["SOURCE_MANIFEST.json", "SHA256SUMS.txt", "cinematic-open-house.png"],
    reviewFiles: ["open-house/comparison.png", "open-house/review.md", "open-house/SHA256SUMS.txt"]
  };

  test("accepts exact prompt, reference, and proof-review file sets", () => {
    expect(validateDocumentationClosure(files, authority)).toEqual({ success: true, errors: [] });
  });

  test("accepts the complete master proof matrix as an atomic optional review set", () => {
    const candidate = {
      ...files,
      reviewFiles: [
        ...files.reviewFiles,
        "proof-matrix/comparison.png",
        "proof-matrix/review.md"
      ]
    };

    expect(validateDocumentationClosure(candidate, authority)).toEqual({ success: true, errors: [] });
  });

  test("accepts the Foundation and Today Stage 1 review record", () => {
    const candidate = {
      ...files,
      reviewFiles: [...files.reviewFiles, "foundation-today/review.md"]
    };

    expect(validateDocumentationClosure(candidate, authority)).toEqual({ success: true, errors: [] });
  });

  test.each([
    "proof-matrix/comparison.png",
    "proof-matrix/review.md"
  ])("rejects an incomplete master proof matrix containing only %s", (proofFile) => {
    const candidate = { ...files, reviewFiles: [...files.reviewFiles, proofFile] };

    expect(validateDocumentationClosure(candidate, authority).success).toBe(false);
  });

  test.each([
    ["orphan prompt", { ...files, promptFiles: [...files.promptFiles, "orphan.md"] }],
    ["missing reference", { ...files, referenceFiles: files.referenceFiles.slice(0, 2) }],
    ["orphan review", { ...files, reviewFiles: [...files.reviewFiles, "colorful/review.md"] }],
    ["review traversal", { ...files, reviewFiles: ["../review.md"] }]
  ])("rejects %s", (_name, candidate) => {
    expect(validateDocumentationClosure(candidate, authority).success).toBe(false);
  });
});

describe("validateProofReviewChecksums", () => {
  const records = [
    { path: "docs/theme-art/reviews/open-house/comparison.png", sha256: "a".repeat(64) },
    { path: "docs/theme-art/reviews/open-house/review.md", sha256: "b".repeat(64) }
  ];

  test("accepts the exact sorted proof-review checksum set", () => {
    const text = `${records[0].sha256}  ${records[0].path}\n${records[1].sha256}  ${records[1].path}\n`;
    expect(validateProofReviewChecksums(text, records)).toEqual({ success: true, errors: [] });
  });

  test.each([
    ["missing", `${records[0].sha256}  ${records[0].path}\n`],
    ["unsorted", `${records[1].sha256}  ${records[1].path}\n${records[0].sha256}  ${records[0].path}\n`],
    ["uppercase", `${"A".repeat(64)}  ${records[0].path}\n${records[1].sha256}  ${records[1].path}\n`]
  ])("rejects a %s proof-review checksum set", (_name, text) => {
    expect(validateProofReviewChecksums(text, records).success).toBe(false);
  });
});

describe("validateProofReviewRecord", () => {
  test("accepts only an accepted qualification review bound to exact proof bytes and matrix counts", async () => {
    const { validateProofReviewRecord } = await import("./validate-theme-assets.mjs");
    expect(typeof validateProofReviewRecord).toBe("function");
    expect(validateProofReviewRecord(proofReviewText(), {
      themeId: "open-house",
      referenceSha256: "1".repeat(64),
      comparisonSha256: "2".repeat(64)
    }).masterVerdict).toBe("READY");
  });

  test("rejects a one-frame base-only future-theme review", async () => {
    const { validateProofReviewRecord } = await import("./validate-theme-assets.mjs");
    expect(() => validateProofReviewRecord(proofReviewText({
      themeId: "deep-space",
      primaryFrames: 1,
      supplementalFrames: 0,
      totalFrames: 1
    }), {
      themeId: "deep-space",
      referenceSha256: "1".repeat(64),
      comparisonSha256: "2".repeat(64)
    })).toThrow(/integrated|authenticated|scale/i);
  });

  test("rejects all-zero qualification identities even when the status text claims acceptance", async () => {
    const { validateProofReviewRecord } = await import("./validate-theme-assets.mjs");
    expect(() => validateProofReviewRecord(proofReviewText({
      fullBuildInputSha256: "0".repeat(64),
      bundleSha256: "0".repeat(64)
    }), {
      themeId: "open-house",
      referenceSha256: "1".repeat(64),
      comparisonSha256: "2".repeat(64)
    })).toThrow(/nonzero/i);
  });

  test("rejects a one-frame base-only future-theme review even when the status text claims readiness", async () => {
    const { validateProofReviewRecord } = await import("./validate-theme-assets.mjs");
    expect(() => validateProofReviewRecord(proofReviewText({
      themeId: "deep-space",
      primaryFrames: 1,
      supplementalFrames: 0,
      totalFrames: 1
    }), {
      themeId: "deep-space",
      referenceSha256: "1".repeat(64),
      comparisonSha256: "2".repeat(64)
    })).toThrow(/integrated|authenticated|scale/i);
  });

  test.each([
    ["pending status", { status: "candidate passed" }],
    ["non-master verdict", { masterVerdict: "PENDING" }],
    ["wrong reference hash", { referenceSha256: "a".repeat(64) }],
    ["wrong comparison hash", { comparisonSha256: "b".repeat(64) }],
    ["release profile", { profile: "release" }],
    ["malformed full build identity", { fullBuildInputSha256: "not-a-hash" }],
    ["malformed bundle identity", { bundleSha256: "not-a-hash" }],
    ["wrong primary matrix count", { primaryFrames: 29, totalFrames: 31 }],
    ["wrong supplemental matrix count", { supplementalFrames: 3, totalFrames: 33 }],
    ["wrong total matrix count", { totalFrames: 31 }],
    ["unresolved finding", { unresolvedFindings: "master visual gate pending" }]
  ])("rejects %s", async (_name, mutation) => {
    const { validateProofReviewRecord } = await import("./validate-theme-assets.mjs");
    expect(() => validateProofReviewRecord(proofReviewText(mutation), {
      themeId: "open-house",
      referenceSha256: "1".repeat(64),
      comparisonSha256: "2".repeat(64)
    })).toThrow();
  });
});

describe("prompt and source-map schemas", () => {
  const promptText = `---\npromptId: prompt/open-house/v1\nthemeId: open-house\nrequestedLayers: [base-plate, header-surface, frame]\ntargetDimensions: 1440x2560\nalphaRequirement: opaque-base-with-separate-tight-alpha-components\ncropMode: cover-focal-anchor\nfocalAnchor: { x: 0.5, y: 0.5 }\nsafeZones: protected-stage-regions\npaletteSignature: quiet-warm-palette\nmotionPivot: bottom-root-pivots\npathAndSweptBounds: outside-protected-unions\nreferenceIds: [ref-gallery-cinematic-v1]\nsourceFilenames: [cinematic-open-house.png]\nsourceHashes: [${"1".repeat(64)}]\n---\n\n# Production prompt\n\nCreate original runtime art without private content.\n\nComposition reference only. Do not reproduce the baked dashboard.\n\nNegative constraints: no text, clocks, weather, labels, controls, icons, provider branding, photos, faces, private content, logos, trademarks, characters, or franchise imagery.\n`;

  test("parses exact bounded prompt front matter and required negative constraints", () => {
    const parsed = parsePromptRecord(promptText);
    expect(parsed.promptId).toBe("prompt/open-house/v1");
    expect(parsed.referenceIds).toEqual(["ref-gallery-cinematic-v1"]);
  });

  test.each([
    ["unknown field", promptText.replace("themeId: open-house", "themeId: open-house\nextra: value")],
    ["remote source", promptText.replace("cinematic-open-house.png", "https://example.test/a.png")],
    ["missing negative constraints", promptText.replace("Negative constraints:", "Avoid:")],
    ["mismatched ID", promptText.replace("prompt/open-house/v1", "prompt/colorful/v1")]
  ])("rejects %s", (_name, text) => {
    expect(() => parsePromptRecord(text)).toThrow();
  });

  test.each([
    ["Windows drive path", "C:\\Users\\private\\source.png"],
    ["UNC path", "\\\\server\\share\\source.png"],
    ["POSIX home path", "/home/private/source.png"],
    ["file URL", "file:///C:/Users/private/source.png"]
  ])("rejects a private absolute %s in the prompt body", (_name, privatePath) => {
    const text = promptText.replace("Create original runtime art without private content.", `Create original runtime art from \`${privatePath}\` without private content.`);
    expect(() => parsePromptRecord(text)).toThrow("absolute machine path");
  });

  const sourceMapHeader = `# Asset Source Map\n\n## Proof runtime assets\n\n| Runtime asset ID | Runtime path | Runtime SHA-256 | Theme ID | Layer role | Prompt ID | Prompt SHA-256 | Reference IDs | Reference SHA-256 values | Generation input ID | Generation input SHA-256 | Generation method | Project ownership | Project-internal license | Source and licensing state | Integrated visual state |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |\n`;
  const mappingRow = `| open-house-base | open-house/base.webp | ${"a".repeat(64)} | open-house | basePlate | prompt/open-house/v1 | ${"b".repeat(64)} | ref-gallery-cinematic-v1 | ${"1".repeat(64)} | not-applicable | not-applicable | ${baseAsset.generationMethod} | ${baseAsset.ownership} | ${baseAsset.license} | source-approved | integrated-pending |\n`;
  const sourceInputs = {
    manifest: { assets: [baseAsset] },
    prompts: new Map([["prompt/open-house/v1", { promptId: "prompt/open-house/v1", themeId: "open-house", sha256: "b".repeat(64), referenceIds: ["ref-gallery-cinematic-v1"], sourceHashes: ["1".repeat(64)] }]]),
    references: new Map([["ref-gallery-cinematic-v1", { sha256: "1".repeat(64), status: "active" }]])
  };

  test("accepts one exact source mapping per runtime asset", () => {
    expect(validateSourceMapDocument(sourceMapHeader + mappingRow, sourceInputs)).toEqual({ success: true, errors: [] });
  });

  test("accepts generation-input-only provenance without inventing an external reference", () => {
    const asset = {
      ...baseAsset,
      id: "aurora-falls-environment-v1",
      themeId: "aurora-falls-cinematic",
      relativePath: "aurora-falls-cinematic/environment-v1.webp",
      promptRecord: "docs/theme-art/prompts/aurora-falls-cinematic.md"
    };
    const row = `| ${asset.id} | ${asset.relativePath} | ${asset.sha256} | ${asset.themeId} | ${asset.role} | prompt/aurora-falls-cinematic/v1 | ${"b".repeat(64)} | not-applicable | not-applicable | source-aurora-falls-environment-v1 | ${"c".repeat(64)} | ${asset.generationMethod} | ${asset.ownership} | ${asset.license} | source-approved | integrated-pending |\n`;
    expect(validateSourceMapDocument(sourceMapHeader + row, {
      manifest: { assets: [asset] },
      prompts: new Map([["prompt/aurora-falls-cinematic/v1", { promptId: "prompt/aurora-falls-cinematic/v1", themeId: "aurora-falls-cinematic", sha256: "b".repeat(64), referenceIds: [], sourceHashes: [] }]]),
      references: new Map(),
      generationInputs: new Map([["source-aurora-falls-environment-v1", { sha256: "c".repeat(64) }]])
    })).toEqual({ success: true, errors: [] });
  });

  test("accepts an Aurora prompt with no external visual reference", () => {
    const prompt = promptText
      .replaceAll("open-house", "aurora-falls-cinematic")
      .replace("[ref-gallery-cinematic-v1]", "[]")
      .replace("[cinematic-aurora-falls-cinematic.png]", "[]")
      .replace(`[${"1".repeat(64)}]`, "[]");
    expect(parsePromptRecord(prompt).referenceIds).toEqual([]);
  });

  test("accepts the v2 Canopy environment's asset-specific generation input", () => {
    const inputHash = "c".repeat(64);
    const canopyAsset = { ...baseAsset, id: "canopy-environment-v2", themeId: "living-canopy", relativePath: "living-canopy/environment-v2.webp" };
    const canopyRow = `| canopy-environment-v2 | living-canopy/environment-v2.webp | ${"a".repeat(64)} | living-canopy | basePlate | prompt/living-canopy/v1 | ${"b".repeat(64)} | ref-living-canopy-illustrated-v1 | ${"1".repeat(64)} | source-living-canopy-environment-v2 | ${inputHash} | ${canopyAsset.generationMethod} | ${canopyAsset.ownership} | ${canopyAsset.license} | source-approved | integrated-pending |\n`;
    const canopyInputs = {
      manifest: { assets: [canopyAsset] },
      prompts: new Map([["prompt/living-canopy/v1", { promptId: "prompt/living-canopy/v1", themeId: "living-canopy", sha256: "b".repeat(64), referenceIds: ["ref-living-canopy-illustrated-v1"], sourceHashes: ["1".repeat(64)] }]]),
      references: new Map([["ref-living-canopy-illustrated-v1", { sha256: "1".repeat(64), status: "active" }]]),
      generationInputs: new Map([["source-living-canopy-environment-v2", { sha256: inputHash }]])
    };

    expect(validateSourceMapDocument(sourceMapHeader + canopyRow, canopyInputs)).toEqual({ success: true, errors: [] });
  });

  test.each([
    ["orphan row", mappingRow + mappingRow.replace("open-house-base", "unknown")],
    ["prompt hash mismatch", mappingRow.replace("b".repeat(64), "c".repeat(64))],
    ["reference hash mismatch", mappingRow.replace("1".repeat(64), "2".repeat(64))],
    ["remote runtime path", mappingRow.replace("open-house/base.webp", "https://example.test/base.webp")],
    ["unapproved source state", mappingRow.replace("source-approved", "pending")]
  ])("rejects %s", (_name, rows) => {
    expect(validateSourceMapDocument(sourceMapHeader + rows, sourceInputs).success).toBe(false);
  });

  test("rejects a runtime mapping that cites a still-reserved reference", () => {
    const references = new Map([["ref-gallery-cinematic-v1", { sha256: "1".repeat(64), status: "reserved" }]]);
    expect(validateSourceMapDocument(sourceMapHeader + mappingRow, { ...sourceInputs, references }).success).toBe(false);
  });
});

describe("generation source corpus", () => {
  test("accepts only project-relative, hash-locked generation inputs", async () => {
    const { validateSourceInputManifest } = await import("./validate-theme-assets.mjs");
    const record = {
      inputId: "source-starfall-wallpaper-v1",
      repositoryPath: "docs/theme-art/source-inputs/starfall-wallpaper.png",
      sha256: "a".repeat(64),
      bytes: 123,
      format: "png",
      acquisitionIdentity: "walltouch-generation-input/starfall/v1"
    };
    expect(typeof validateSourceInputManifest).toBe("function");
    expect(validateSourceInputManifest({ schemaVersion: 1, inputs: [record] }, [record])).toEqual([record]);
  });

  test("rejects a source input record that points outside the project corpus", async () => {
    const { validateSourceInputManifest } = await import("./validate-theme-assets.mjs");
    const record = {
      inputId: "source-starfall-wallpaper-v1",
      repositoryPath: "docs/theme-art/source-inputs/starfall-wallpaper.png",
      sha256: "a".repeat(64),
      bytes: 123,
      format: "png",
      acquisitionIdentity: "walltouch-generation-input/starfall/v1"
    };
    expect(typeof validateSourceInputManifest).toBe("function");
    expect(() => validateSourceInputManifest({ schemaVersion: 1, inputs: [{ ...record, repositoryPath: "C:/private/starfall.png" }] }, [record])).toThrow(/lower-case|project-relative|corpus/i);
  });
});

describe("validateAssetFacts", () => {
  const facts = new Map([[baseAsset.relativePath, {
    format: "webp", width: 1440, height: 2560, compressedBytes: 100, decodedBytes: 14_745_600,
    sha256: "a".repeat(64), hasTransparency: false, alphaMin: 1, alphaMax: 1,
    frameCount: 1, orientation: 1, colorSpace: "srgb", truncated: false, trailingCorruption: false
  }]]);

  test("accepts decoder facts that exactly match the declared static image", () => {
    expect(validateAssetFacts({ assets: [baseAsset] }, facts)).toEqual({ success: true, errors: [] });
  });

  test.each([
    ["format spoof", { format: "avif" }],
    ["dimension mismatch", { width: 999 }],
    ["hash mismatch", { sha256: "b".repeat(64) }],
    ["animated image", { frameCount: 2 }],
    ["EXIF orientation", { orientation: 6 }],
    ["unsupported profile", { colorSpace: "cmyk" }],
    ["false alpha", { hasTransparency: true, alphaMin: 0 }],
    ["truncation", { truncated: true }],
    ["trailing corruption", { trailingCorruption: true }]
  ])("rejects %s", (_name, change) => {
    const invalid = new Map([[baseAsset.relativePath, { ...facts.get(baseAsset.relativePath), ...change }]]);
    expect(validateAssetFacts({ assets: [baseAsset] }, invalid).success).toBe(false);
  });
});

describe("inspectImageWithSharp container admission", () => {
  test("reports an image without an alpha channel as fully opaque", async () => {
    const { default: sharp } = await import("sharp");
    const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: { r: 20, g: 40, b: 60 } } }).webp({ lossless: true }).toBuffer();

    await expect(inspectImageWithSharp(bytes, { format: "webp" })).resolves.toEqual(expect.objectContaining({
      hasTransparency: false,
      alphaMin: 1,
      alphaMax: 1
    }));
  });

  test("rejects extension spoofing before loading the optional decoder", async () => {
    await expect(inspectImageWithSharp(Buffer.from("not-webp"), { format: "webp" })).rejects.toThrow("magic");
  });

  test("rejects a WebP RIFF length that leaves trailing bytes", async () => {
    const bytes = Buffer.alloc(16);
    bytes.write("RIFF", 0, "ascii"); bytes.writeUInt32LE(4, 4); bytes.write("WEBP", 8, "ascii");
    await expect(inspectImageWithSharp(bytes, { format: "webp" })).rejects.toThrow("trailing");
  });

  test("rejects a truncated AVIF top-level box before decode", async () => {
    const bytes = Buffer.alloc(16);
    bytes.writeUInt32BE(32, 0); bytes.write("ftyp", 4, "ascii"); bytes.write("avif", 8, "ascii");
    await expect(inspectImageWithSharp(bytes, { format: "avif" })).rejects.toThrow("truncated");
  });
});

describe("validateThemeBudgets", () => {
  test("accepts exact compressed and decoded ceilings", () => {
    const manifest = { assets: [
      { ...baseAsset, compressedBytes: 1_572_864, decodedBytes: 33_554_432, width: 4096, height: 2048 },
      { ...baseAsset, id: "frame", role: "frame", relativePath: "open-house/frame.webp", compressedBytes: 768_000, decodedBytes: 33_554_432, width: 4096, height: 2048, hasTransparency: true, alphaMin: 0, alphaMax: 1 }
    ] };
    expect(validateThemeBudgets(manifest)).toEqual({ success: true, errors: [] });
  });

  test.each([
    ["base", [{ ...baseAsset, compressedBytes: 1_572_865 }]],
    ["frame", [{ ...baseAsset, role: "frame", compressedBytes: 768_001 }]],
    ["active", [{ ...baseAsset, decodedBytes: 67_108_865 }]],
    ["switch", [{ ...baseAsset, decodedBytes: 67_108_864 }, { ...baseAsset, id: "colorful-base", themeId: "colorful", relativePath: "colorful/base.webp", decodedBytes: 67_108_865 }]],
    ["total", [{ ...baseAsset, role: "midground", compressedBytes: 31_457_281 }]]
  ])("rejects %s budget at limit plus one", (_name, assets) => {
    expect(validateThemeBudgets({ assets }).success).toBe(false);
  });
});

describe("readBoundedRegularFile", () => {
  function io(overrides = {}) {
    const source = Buffer.from("safe");
    return {
      lstat: async () => ({ isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false, isReparsePoint: false }),
      realpath: async (path) => path,
      open: async () => ({
        stat: async () => ({ size: 4, isFile: () => true }),
        read: async (target, offset, length, position) => {
          const bytesRead = Math.max(0, Math.min(length, source.length - position));
          source.copy(target, offset, position, position + bytesRead);
          return { bytesRead, buffer: target };
        },
        readFile: async () => Buffer.from("safe"),
        close: async () => undefined
      }),
      ...overrides
    };
  }

  test("returns bytes read from the one validated file descriptor", async () => {
    await expect(readBoundedRegularFile("C:/repo", "assets/base.webp", 4, io())).resolves.toEqual(Buffer.from("safe"));
  });

  test("rejects a reparse component before opening the file", async () => {
    const adapter = io({ lstat: async (path) => ({ isFile: () => path.endsWith("base.webp"), isDirectory: () => !path.endsWith("base.webp"), isSymbolicLink: () => path.endsWith("assets"), isReparsePoint: path.endsWith("assets") }) });
    await expect(readBoundedRegularFile("C:/repo", "assets/base.webp", 4, adapter)).rejects.toThrow("reparse");
  });

  test("rejects a realpath escape", async () => {
    await expect(readBoundedRegularFile("C:/repo", "assets/base.webp", 4, io({ realpath: async (path) => path.endsWith("base.webp") ? "C:/outside/base.webp" : path }))).rejects.toThrow("escapes");
  });

  test("rejects size over the cap before reading", async () => {
    const adapter = io({ open: async () => ({ stat: async () => ({ size: 5, isFile: () => true }), read: async () => { throw new Error("must not read"); }, readFile: async () => { throw new Error("must not read"); }, close: async () => undefined }) });
    await expect(readBoundedRegularFile("C:/repo", "assets/base.webp", 4, adapter)).rejects.toThrow("size limit");
  });

  test("rejects a caller-supplied cap above the validator's fixed read ceiling before allocation", async () => {
    let opened = false;
    const adapter = io({ open: async () => { opened = true; throw new Error("must not open"); } });
    await expect(readBoundedRegularFile("C:/repo", "assets/base.webp", 67_108_865, adapter)).rejects.toThrow("fixed ceiling");
    expect(opened).toBe(false);
  });

  test("bounds the descriptor read itself when a file grows after the initial fstat", async () => {
    const growing = Buffer.from("unsafe");
    let statCalls = 0;
    let largestRequestedRead = 0;
    const adapter = io({
      open: async () => ({
        stat: async () => ({ size: statCalls++ === 0 ? 4 : growing.length, isFile: () => true }),
        read: async (target, offset, length, position) => {
          largestRequestedRead = Math.max(largestRequestedRead, target.length);
          const bytesRead = Math.max(0, Math.min(length, growing.length - position));
          growing.copy(target, offset, position, position + bytesRead);
          return { bytesRead, buffer: target };
        },
        readFile: async () => { throw new Error("unbounded readFile must not be used"); },
        close: async () => undefined
      })
    });

    await expect(readBoundedRegularFile("C:/repo", "assets/base.webp", 4, adapter)).rejects.toThrow("size limit");
    expect(largestRequestedRead).toBe(5);
  });
});
