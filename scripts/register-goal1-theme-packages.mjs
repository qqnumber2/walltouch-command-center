import { createHash } from "node:crypto";
import { readFile, readdir, stat, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import sharp from "sharp";

const projectRoot = process.cwd();
const themesRoot = join(projectRoot, "src", "renderer", "assets", "themes");
const manifestPath = join(themesRoot, "manifest.json");
const compositionPath = join(themesRoot, "composition.json");
const referenceManifestPath = join(projectRoot, "docs", "theme-art", "references", "SOURCE_MANIFEST.json");
const sourceInputManifestPath = join(projectRoot, "docs", "theme-art", "source-inputs", "SOURCE_INPUT_MANIFEST.json");
const sourceMapPath = join(projectRoot, "docs", "theme-art", "ASSET_SOURCE_MAP.md");
const runtimeUrlsPath = join(projectRoot, "src", "renderer", "shell", "design", "runtimeThemeAssetUrls.generated.ts");
const requestedThemeIndex = process.argv.indexOf("--theme");
const requestedThemeId = requestedThemeIndex >= 0 ? process.argv[requestedThemeIndex + 1] : null;

const ownership = "User-approved WallTouch project artwork";
const imageGenMethod = "Built-in ImageGen production generation with local Sharp WebP optimization";
const illustratedMethod = "Approved WallTouch visualization rasterization with local Sharp WebP optimization";
const license = "Authorized for WallTouch project-internal use and redistribution only; no public or third-party redistribution grant asserted";
const legalSpans = ["4x3", "4x2", "2x3", "2x2", "1x2"];

const p = (x, y) => ({ x, y });
const r = (x, y, width, height) => ({ x, y, width, height });
const binding = (recipeId, files, pivot, overscan, extent, corridor) => ({ recipeId, files, pivot, overscan, extent, corridor });

const themeConfigs = [
  {
    id: "deep-space", prefix: "starfall", referenceId: "ref-starfall-cinematic-v1", method: imageGenMethod,
    bindings: [
      binding("deep-space-orbital-rings", ["ring-a.webp", "ring-b.webp", "ring-c.webp"], p(.5, .5), p(.02, .02), p(.02, .02), r(.18, .18, .64, .62)),
      binding("deep-space-stellar-parallax", ["parallax-a.webp"], p(.5, .5), p(.04, .04), p(.01, .01), r(0, 0, 1, 1)),
      binding("deep-space-vessel-passage", ["vessel-a.webp"], p(.5, .5), p(.2, .04), p(1, .15), r(0, .08, 1, .28)),
      binding("deep-space-meteor", ["meteor-a.webp"], p(.5, .5), p(.2, .04), p(1, .12), r(0, .02, 1, .22))
    ]
  },
  {
    id: "deep-sea", prefix: "abyssal", referenceId: "ref-abyssal-kingdom-cinematic-v1", method: imageGenMethod,
    bindings: [
      binding("deep-sea-current", ["current-a.webp"], p(.5, .5), p(.08, 0), p(.02, .01), r(0, 0, 1, 1)),
      binding("deep-sea-fish-passage", ["fish-a.webp", "fish-b.webp"], p(.5, .5), p(.2, .04), p(1, .12), r(0, .12, 1, .72)),
      binding("deep-sea-bubbles", ["bubble-a.webp", "bubble-b.webp", "bubble-c.webp", "bubble-d.webp", "bubble-e.webp", "bubble-f.webp"], p(.5, .5), p(.04, .16), p(.04, 1), r(0, .18, 1, .82))
    ]
  },
  {
    id: "fantasy", prefix: "skykeep", referenceId: "ref-skykeep-cinematic-v1", method: imageGenMethod,
    bindings: [
      binding("fantasy-cloud-drift", ["cloud-a.webp", "cloud-b.webp"], p(.5, .5), p(.08, .04), p(.02, .02), r(0, 0, 1, .38)),
      binding("fantasy-halo-turn", ["halo-a.webp"], p(.5, .5), p(.02, .02), p(.02, .02), r(.18, .04, .64, .42)),
      binding("fantasy-waterfall-flow", ["fall-a.webp", "fall-b.webp"], p(.5, .5), p(.04, .08), p(.02, .04), r(.05, .24, .9, .72)),
      binding("fantasy-creature-passage", ["creature-a.webp"], p(.5, .5), p(.2, .04), p(1, .12), r(0, .04, 1, .3))
    ]
  },
  {
    id: "nature", prefix: "wildheart", referenceId: "ref-wildheart-cinematic-v1", method: imageGenMethod,
    bindings: [
      binding("nature-branch-sway", ["branch-a.webp", "branch-b.webp"], p(.5, 1), p(.04, .04), p(.02, .02), r(0, 0, 1, .5)),
      binding("nature-waterfall-flow", ["fall-a.webp", "fall-b.webp"], p(.5, .5), p(.04, .08), p(.02, .04), r(.05, .12, .9, .72)),
      binding("nature-mist-drift", ["mist-a.webp"], p(.5, .5), p(.12, .02), p(.06, .02), r(0, .18, 1, .62)),
      binding("nature-leaf-drift", ["leaf-a.webp", "leaf-b.webp"], p(.5, .5), p(.12, .08), p(.12, .08), r(0, .08, 1, .84)),
      binding("nature-fireflies", ["firefly-a.webp", "firefly-b.webp", "firefly-c.webp"], p(.5, .5), p(.04, .04), p(.04, .04), r(0, .12, 1, .86)),
      binding("nature-wildlife-passage", ["wildlife-a.webp"], p(.5, .5), p(.2, .04), p(1, .12), r(0, .08, 1, .34))
    ]
  },
  {
    id: "signal-lattice", prefix: "lattice", referenceId: "ref-signal-lattice-illustrated-v1", method: illustratedMethod,
    bindings: [
      binding("signal-lattice-ring-turn", ["instrument-a.webp", "instrument-b.webp"], p(.5, .5), p(.03, .03), p(.02, .02), r(.08, .08, .84, .72)),
      binding("signal-lattice-node-pulse", ["node-a.webp", "node-b.webp", "node-c.webp", "node-d.webp"], p(.5, .5), p(.04, .04), p(.04, .04), r(0, .08, 1, .84)),
      binding("signal-lattice-data-pass", ["packet-a.webp"], p(.5, .5), p(.2, .04), p(1, .12), r(0, .18, 1, .62))
    ]
  },
  {
    id: "bathysphere", prefix: "bathysphere", referenceId: "ref-bathysphere-illustrated-v1", method: illustratedMethod,
    baseFile: "environment-v2.webp",
    supplementalFiles: ["environment-v2.webp", "jellyfish-v2.webp"],
    headerFile: null,
    frameFile: null,
    staticMidgroundFiles: ["jellyfish-v2.webp"],
    omitSceneBindings: true,
    fallbackFiles: ["base.webp", "header.webp", "frame.webp", "current-a.webp", "fish-a.webp", "fish-b.webp", "bubble-a.webp", "bubble-b.webp", "bubble-c.webp", "bubble-d.webp", "bubble-e.webp", "bubble-f.webp"],
    generationInputByFile: {
      "environment-v2.webp": "source-bathysphere-environment-v2",
      "jellyfish-v2.webp": "source-bathysphere-jellyfish-v2"
    },
    generationMethodByFile: {
      "environment-v2.webp": imageGenMethod,
      "jellyfish-v2.webp": imageGenMethod
    },
    bindings: [
      binding("bathysphere-current", ["current-a.webp"], p(.5, .5), p(.08, 0), p(.02, .01), r(0, 0, 1, 1)),
      binding("bathysphere-fish-passage", ["fish-a.webp", "fish-b.webp"], p(.5, .5), p(.2, .04), p(1, .12), r(0, .12, 1, .72)),
      binding("bathysphere-bubble-columns", ["bubble-a.webp", "bubble-b.webp", "bubble-c.webp", "bubble-d.webp", "bubble-e.webp", "bubble-f.webp"], p(.5, .5), p(.04, .16), p(.04, 1), r(0, .18, 1, .82))
    ]
  },
  {
    id: "moonlit-archive", prefix: "archive", referenceId: "ref-moonlit-archive-illustrated-v1", method: illustratedMethod,
    baseFile: "environment-v2.webp",
    supplementalFiles: ["environment-v2.webp", "astrolabe-v2.webp", "page-v2.webp"],
    headerFile: null,
    frameFile: null,
    staticMidgroundFiles: ["astrolabe-v2.webp", "page-v2.webp"],
    omitSceneBindings: true,
    fallbackFiles: ["base.webp", "header.webp", "frame.webp", "astrolabe-a.webp", "astrolabe-b.webp", "page-a.webp", "page-b.webp", "rune-a.webp", "rune-b.webp", "rune-c.webp", "rune-d.webp"],
    generationInputByFile: {
      "environment-v2.webp": "source-moonlit-archive-environment-v2",
      "astrolabe-v2.webp": "source-moonlit-archive-astrolabe-v2",
      "page-v2.webp": "source-moonlit-archive-page-v2"
    },
    generationMethodByFile: {
      "environment-v2.webp": imageGenMethod,
      "astrolabe-v2.webp": imageGenMethod,
      "page-v2.webp": imageGenMethod
    },
    bindings: [
      binding("moonlit-archive-astrolabe-turn", ["astrolabe-a.webp", "astrolabe-b.webp"], p(.5, .5), p(.03, .03), p(.02, .02), r(.08, .06, .84, .66)),
      binding("moonlit-archive-page-drift", ["page-a.webp", "page-b.webp"], p(.5, .5), p(.14, .04), p(.16, .08), r(0, .08, 1, .72)),
      binding("moonlit-archive-rune-glow", ["rune-a.webp", "rune-b.webp", "rune-c.webp", "rune-d.webp"], p(.5, .5), p(.04, .04), p(.04, .04), r(0, .08, 1, .84))
    ]
  },
  {
    id: "living-canopy", prefix: "canopy", referenceId: "ref-living-canopy-illustrated-v1", method: illustratedMethod,
    baseFile: "environment-v2.webp",
    supplementalFiles: ["environment-v2.webp", "foliage-v2.webp"],
    headerFile: null,
    frameFile: null,
    staticMidgroundFiles: ["foliage-v2.webp"],
    omitSceneBindings: true,
    fallbackFiles: ["base.webp", "header.webp", "frame.webp", "branch-a.webp", "branch-b.webp", "leaf-a.webp", "leaf-b.webp", "leaf-c.webp", "firefly-a.webp", "firefly-b.webp", "firefly-c.webp", "firefly-d.webp", "firefly-e.webp"],
    generationInputByFile: {
      "environment-v2.webp": "source-living-canopy-environment-v2",
      "foliage-v2.webp": "source-living-canopy-foliage-v2"
    },
    generationMethodByFile: {
      "environment-v2.webp": imageGenMethod,
      "foliage-v2.webp": imageGenMethod
    },
    bindings: [
      binding("living-canopy-branch-sway", ["branch-a.webp", "branch-b.webp"], p(.5, 1), p(.04, .04), p(.02, .02), r(0, 0, 1, .5)),
      binding("living-canopy-leaf-drift", ["leaf-a.webp", "leaf-b.webp", "leaf-c.webp"], p(.5, .5), p(.12, .08), p(.12, .08), r(0, .08, 1, .84)),
      binding("living-canopy-fireflies", ["firefly-a.webp", "firefly-b.webp", "firefly-c.webp", "firefly-d.webp", "firefly-e.webp"], p(.5, .5), p(.04, .04), p(.04, .04), r(0, .12, 1, .86))
    ]
  }
];

const generationInputIdByTheme = new Map([
  ["deep-space", "source-starfall-wallpaper-v1"], ["deep-sea", "source-abyssal-wallpaper-v1"], ["fantasy", "source-skykeep-wallpaper-v1"], ["nature", "source-wildheart-wallpaper-v1"],
  ["signal-lattice", "source-immersive-worlds-scene-v1"], ["bathysphere", "source-immersive-worlds-scene-v1"], ["moonlit-archive", "source-immersive-worlds-scene-v1"], ["living-canopy", "source-immersive-worlds-scene-v1"]
]);
const sourceInputManifest = JSON.parse(await readFile(sourceInputManifestPath, "utf8"));
const sourceInputsById = new Map(sourceInputManifest.inputs.map((input) => [input.inputId, input]));

const selectedThemeConfigs = requestedThemeId === null ? themeConfigs : themeConfigs.filter((theme) => theme.id === requestedThemeId);
if (requestedThemeId !== null && selectedThemeConfigs.length !== 1) throw new Error("Unknown theme package: " + requestedThemeId);
const generatedThemeIds = new Set(selectedThemeConfigs.map((theme) => theme.id));
const stem = (file) => basename(file, extname(file));
const assetId = (theme, file) => theme.prefix + "-" + stem(file);
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function inspectAsset(theme, file) {
  const relativePath = theme.id + "/" + file;
  const absolutePath = join(themesRoot, theme.id, file);
  const bytes = await readFile(absolutePath);
  const metadata = await sharp(bytes, { limitInputPixels: 40_000_000, animated: false }).metadata();
  const stats = await sharp(bytes, { limitInputPixels: 40_000_000, animated: false }).ensureAlpha().stats();
  const alpha = metadata.hasAlpha ? stats.channels.at(-1) : { min: 255, max: 255 };
  if (!metadata.width || !metadata.height || metadata.format !== "webp" || !alpha) throw new Error("Invalid runtime asset: " + relativePath);
  const hasTransparency = Boolean(metadata.hasAlpha && alpha.min < 255);
  const baseFile = theme.baseFile ?? "base.webp";
  const isFallback = theme.fallbackFiles?.includes(file) ?? false;
  const baseLike = file === baseFile || file === "header.webp" || file === "frame.webp" || isFallback;
  const generationInputId = theme.generationInputByFile?.[file] ?? generationInputIdByTheme.get(theme.id);
  const generationMethod = theme.generationMethodByFile?.[file] ?? theme.method;
  return {
    id: assetId(theme, file),
    themeId: theme.id,
    role: isFallback ? "fallback" : file === baseFile ? "basePlate" : file === "frame.webp" ? "frame" : "midground",
    relativePath,
    width: metadata.width,
    height: metadata.height,
    format: "webp",
    compressedBytes: bytes.byteLength,
    decodedBytes: metadata.width * metadata.height * 4,
    sha256: sha256(bytes),
    crop: file === baseFile || file === "header.webp" ? "cover" : "contain",
    focalAnchor: p(.5, .5),
    safeAreas: [r(.02, .02, .96, .96)],
    gridAnchors: [{ id: "stage-center", x: .5, y: .5 }],
    foregroundOcclusion: baseLike ? "none" : "behind-interface",
    ownership,
    generationMethod,
    license,
    promptRecord: "docs/theme-art/prompts/" + theme.id + ".md",
    provenance: "prompt/" + theme.id + "/v1 with " + theme.referenceId + "; generated from " + generationInputId + " SHA-256 " + sourceInputsById.get(generationInputId)?.sha256 + "; optimized into bundled runtime WebP",
    accessibilityFallback: { kind: "flat-semantic-v1" },
    hasTransparency,
    alphaMin: hasTransparency ? alpha.min / 255 : 1,
    alphaMax: alpha.max / 255
  };
}

async function buildThemePackage(theme) {
  const files = (await readdir(join(themesRoot, theme.id), { withFileTypes: true }))
    .filter((entry) => entry.isFile() && entry.name.endsWith(".webp"))
    .map((entry) => entry.name);
  const ordered = ["base.webp", "header.webp", "frame.webp", ...files.filter((file) => !["base.webp", "header.webp", "frame.webp"].includes(file)).sort()];
  const supplementalFiles = new Set(theme.supplementalFiles ?? []);
  const expectedMotionFiles = theme.bindings.flatMap((entry) => entry.files).sort();
  const actualMotionFiles = ordered.slice(3).filter((file) => !supplementalFiles.has(file)).sort();
  if (JSON.stringify(expectedMotionFiles) !== JSON.stringify(actualMotionFiles)) throw new Error("Motion file closure mismatch for " + theme.id);
  const assets = [];
  for (const file of ordered) assets.push(await inspectAsset(theme, file));
  return {
    assets,
    composition: {
      themeId: theme.id,
      scenePlanId: "scene-v1/" + theme.id,
      layers: {
        basePlate: assetId(theme, theme.baseFile ?? "base.webp"),
        header: theme.headerFile === null ? null : assetId(theme, theme.headerFile ?? "header.webp"),
        frame: theme.frameFile === null ? null : assetId(theme, theme.frameFile ?? "frame.webp"),
        midground: [...actualMotionFiles.filter((file) => !(theme.fallbackFiles?.includes(file) ?? false)), ...(theme.staticMidgroundFiles ?? [])].map((file) => assetId(theme, file)),
        foreground: []
      },
      frame: { capInsets: { top: 96, right: 96, bottom: 96, left: 96 }, legalSpans },
      bindings: (theme.omitSceneBindings ? [] : theme.bindings).map((entry) => ({
        recipeId: entry.recipeId,
        assetIds: entry.files.map((file) => assetId(theme, file)),
        pivot: entry.pivot,
        overscan: entry.overscan,
        extent: entry.extent,
        corridor: entry.corridor
      }))
    }
  };
}

const oldManifest = JSON.parse(await readFile(manifestPath, "utf8"));
const oldComposition = JSON.parse(await readFile(compositionPath, "utf8"));
const packages = [];
for (const theme of selectedThemeConfigs) packages.push(await buildThemePackage(theme));

const themeOrder = ["open-house", "gallery-two", "colorful", "techno", ...themeConfigs.map((theme) => theme.id)];
const assets = [
  ...oldManifest.assets.filter((asset) => !generatedThemeIds.has(asset.themeId)),
  ...packages.flatMap((entry) => entry.assets)
].sort((left, right) => themeOrder.indexOf(left.themeId) - themeOrder.indexOf(right.themeId));
const themes = [
  ...oldComposition.themes.filter((theme) => !generatedThemeIds.has(theme.themeId)),
  ...packages.map((entry) => entry.composition)
].sort((left, right) => themeOrder.indexOf(left.themeId) - themeOrder.indexOf(right.themeId));
await writeFile(manifestPath, JSON.stringify({ assets }, null, 2) + "\n", "utf8");
await writeFile(compositionPath, JSON.stringify({ schemaVersion: 1, themes }, null, 2) + "\n", "utf8");

const referenceManifest = JSON.parse(await readFile(referenceManifestPath, "utf8"));
for (const reference of referenceManifest.references) {
  if (selectedThemeConfigs.some((theme) => theme.referenceId === reference.referenceId)) reference.status = "active";
}
await writeFile(referenceManifestPath, JSON.stringify(referenceManifest, null, 2) + "\n", "utf8");

const promptFacts = new Map();
for (const themeId of [...new Set(assets.map((asset) => asset.themeId))]) {
  const bytes = await readFile(join(projectRoot, "docs", "theme-art", "prompts", themeId + ".md"));
  promptFacts.set(themeId, { id: "prompt/" + themeId + "/v1", sha256: sha256(bytes) });
}
const referenceById = new Map(referenceManifest.references.map((reference) => [reference.referenceId, reference]));
const referenceIdByTheme = new Map([
  ["open-house", "ref-gallery-cinematic-v1"],
  ["gallery-two", "ref-gallery-cinematic-v1"],
  ["colorful", "ref-prism-cinematic-v1"],
  ["techno", "ref-neon-forge-cinematic-v1"],
  ...themeConfigs.map((theme) => [theme.id, theme.referenceId])
]);
const lines = [
  "# Asset Source Map",
  "",
  "This document is the strict provenance crosswalk for every installed WallTouch runtime theme asset.",
  "",
  "## Proof runtime assets",
  "",
  "| Runtime asset ID | Runtime path | Runtime SHA-256 | Theme ID | Layer role | Prompt ID | Prompt SHA-256 | Reference IDs | Reference SHA-256 values | Generation input ID | Generation input SHA-256 | Generation method | Project ownership | Project-internal license | Source and licensing state | Integrated visual state |",
  "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |"
];
for (const asset of assets) {
  const prompt = promptFacts.get(asset.themeId);
  const referenceId = asset.id === "gallery-two-environment"
    ? "ref-gallery-approved-composition-v1"
    : referenceIdByTheme.get(asset.themeId);
  const reference = referenceById.get(referenceId);
  if (!prompt || !reference || reference.status !== "active") throw new Error("Missing active provenance for " + asset.id);
  const assetTheme = themeConfigs.find((theme) => theme.id === asset.themeId);
  const inputId = assetTheme?.generationInputByFile?.[basename(asset.relativePath)] ?? generationInputIdByTheme.get(asset.themeId) ?? "not-applicable";
  const inputSha256 = inputId === "not-applicable" ? "not-applicable" : sourceInputsById.get(inputId)?.sha256;
  if (!inputSha256) throw new Error("Missing frozen generation input for " + asset.id);
  lines.push("| " + [asset.id, asset.relativePath, asset.sha256, asset.themeId, asset.role, prompt.id, prompt.sha256, referenceId, reference.sha256, inputId, inputSha256, asset.generationMethod, asset.ownership, asset.license, "source-approved", "integrated-pending"].join(" | ") + " |");
}
await writeFile(sourceMapPath, lines.join("\n") + "\n", "utf8");

const urlLines = [
  "export const runtimeAssetUrls = Object.freeze({",
  ...assets.map((asset) => "  \"themes/" + asset.relativePath + "\": new URL(\"../../assets/themes/" + asset.relativePath + "\", import.meta.url).href,"),
  "} satisfies Readonly<Record<string, string>>);",
  ""
];
await writeFile(runtimeUrlsPath, urlLines.join("\n"), "utf8");

const totalBytes = (await Promise.all(assets.map((asset) => stat(join(themesRoot, asset.relativePath))))).reduce((sum, facts) => sum + facts.size, 0);
console.log(JSON.stringify({ themes: themes.length, assets: assets.length, compressedBytes: totalBytes }, null, 2));
