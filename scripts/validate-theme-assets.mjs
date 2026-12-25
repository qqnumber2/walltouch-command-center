import { VELVET_THEME_ART } from "./velvet-theme-art.mjs";
import { NIGHTCAP_THEME_ART } from "./nightcap-theme-art.mjs";
import { JARVIS_THEME_ART } from "./jarvis-theme-art.mjs";
import { WORLD_THEME_ART } from './world-theme-art.mjs';
import { open as nodeOpen, lstat as nodeLstat, realpath as nodeRealpath, readdir as nodeReaddir } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { ADDITIONAL_CINEMATIC_SOURCES } from "./theme-cinematic-sources.mjs";

export const PRODUCTION_MANIFEST_PATH = "src/renderer/assets/themes/manifest.json";
export const REGISTERED_THEME_IDS = Object.freeze([
  "open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature",
  "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy", "living-canopy-cinematic", "aurora-falls-cinematic",
  "solstice", "orbital", "studio", "voltage", "stillwater", "playhouse", "regatta", "rainwild", "edition", "spellbound", "mixtape", "patchwork", "jarvis", "nightcap", "velvet"
]);

const ASSET_ROLES = new Set(["basePlate", "midground", "foreground", "frame", "fallback"]);
const ASSET_FORMATS = new Set(["webp", "avif", "png"]);
// Exact generated source and optimized runtime bytes from the approved concept task.
// Integrated qualification reviews are pending; these facts do not claim review approval.
const CONCEPT_ART_AUTHORITY = Object.freeze({
  velvet: { width: VELVET_THEME_ART.width, height: VELVET_THEME_ART.height },
  nightcap: { width: NIGHTCAP_THEME_ART.width, height: NIGHTCAP_THEME_ART.height },
  jarvis: { width: 941, height: 1672 },
  ...Object.fromEntries(Object.entries(WORLD_THEME_ART).map(([id, value]) => [id, { width: value.asset.width, height: value.asset.height }])),
  "voltage": {
    "width": 948,
    "height": 1659,
    "png": {
      "sha256": "758b7f749e38c6abe51d3f6c71591aaab9439fb154b1b66943019b1b5d63404b",
      "bytes": 2097312
    },
    "webp": {
      "sha256": "b9609d5d38bc2a0d573fb2fdac26cedb3768dc7465eb5eb3b7cbca05c6d5c852",
      "bytes": 367048
    }
  },
  "stillwater": {
    "width": 948,
    "height": 1659,
    "png": {
      "sha256": "f8caaf9e7d3862cad132ddb6f67344d795e81d33bf0e5eed6980e59e7f7facb6",
      "bytes": 2539644
    },
    "webp": {
      "sha256": "805b77b0a985f1ca25047b3964ccbd681db56ef57095ab05431b7ad9815d7404",
      "bytes": 472412
    }
  },
  "playhouse": {
    "width": 948,
    "height": 1659,
    "png": {
      "sha256": "44cd0e1820847c5b67d7f9e401131edd02dad8a3cf4a1ef7158eba007c7c57ce",
      "bytes": 2425655
    },
    "webp": {
      "sha256": "2ca7ffa01e33feb9c29ce8e8ed1108210fb7241c96586e7110121226a6b616b4",
      "bytes": 361360
    }
  },
  "solstice": {
    "width": 949,
    "height": 1658,
    "png": {
      "sha256": "d5ec349e6cc03f309044b86b00d060477ce3c90a6e762f2695359682028a14be",
      "bytes": 1965226
    },
    "webp": {
      "sha256": "40663c8f632cca5027a70e7a6f75ff98274bcc30ee23439d75d5ca8a0f0ce312",
      "bytes": 227554
    }
  },
  "orbital": {
    "width": 948,
    "height": 1659,
    "png": {
      "sha256": "1698ee9ac9e586ab64752c83dd9626377fd91b049f3840cd1cfed3305fb5988a",
      "bytes": 1715989
    },
    "webp": {
      "sha256": "9e7d1b1f1140422889539f50cb68b646a6cc180fee6423f6a27d1e68e9794226",
      "bytes": 230482
    }
  },
  "studio": {
    "width": 986,
    "height": 1595,
    "png": {
      "sha256": "0f4f28d2a6b10ee52d77bbca33b4ab9ac30b61203c70aa7372a6215b733a3447",
      "bytes": 1660159
    },
    "webp": {
      "sha256": "0112f05b91e7c96b06c2c33c22cd4c20fbca4a43390f8a0223c24fbd0859ae32",
      "bytes": 150912
    }
  }
});
const isConceptTheme = (id) => Object.hasOwn(CONCEPT_ART_AUTHORITY, id);
// Component-only opaque plaster tile, not a scene master or composition layer.
// Authorize exactly the unchanged ImageGen output recorded in its prompt.
const CONCEPT_MATERIAL_ART_AUTHORITY = Object.freeze({
  "playhouse-reference-plaster-v1": Object.freeze({
    id: "playhouse-reference-plaster-v1", themeId: "playhouse", role: "fallback",
    relativePath: "playhouse/reference-plaster-v1.png", width: 1254, height: 1254,
    format: "png", compressedBytes: 3028710, decodedBytes: 6290064,
    sha256: "bfb713e1b91621b93ca5b22956439d19eeed5820ed954049f2fbb8f2ea1bd3e5",
    crop: "none", focalAnchor: { x: 0.5, y: 0.5 },
    safeAreas: [{ x: 0, y: 0, width: 1, height: 1 }], gridAnchors: [],
    foregroundOcclusion: "none",
    ownership: "User-authorized WallTouch project artwork",
    generationMethod: "Built-in ImageGen opaque plaster material generation",
    license: "Authorized for WallTouch project use; no third-party source material",
    promptRecord: "docs/theme-art/prompts/playhouse-reference-plaster-v1.md",
    provenance: "Built-in imagegen exec-6b832f2e-0da8-461a-b82e-27ba9809f85f; copied unchanged into project",
    accessibilityFallback: { kind: "flat-semantic-v1" },
    hasTransparency: false, alphaMin: 1, alphaMax: 1
  })
});
// Component-owned clock sprites use the existing fallback/direct-URL contract,
// as Gallery's component artwork does. They are manifest-budgeted but must not
// be painted a second time as full-stage composition layers.
const CONCEPT_CLOCK_ART_AUTHORITY = Object.freeze({
  "playhouse-clock-face": {
    "themeId": "playhouse",
    "relativePath": "playhouse/clock-face.png",
    "width": 1254,
    "height": 1254,
    "compressedBytes": 2374537,
    "sha256": "54578f1b958d6ddd9fdfe42efa390369c234e9cd9e692c42db86c657430dc891",
    "promptRecord": "docs/theme-art/prompts/playhouse-clock-face.md"
  },
  "playhouse-clock-hand": {
    "themeId": "playhouse",
    "relativePath": "playhouse/clock-hand.png",
    "width": 793,
    "height": 1983,
    "compressedBytes": 419399,
    "sha256": "92144df8e5425c8b936593cb0691eef76e378709dbf72ea117ce9ed56e3cf3e5",
    "promptRecord": "docs/theme-art/prompts/playhouse-clock-hand.md"
  },
  "stillwater-clock-enso": {
    "themeId": "stillwater",
    "relativePath": "stillwater/clock-enso.png",
    "width": 1024,
    "height": 1024,
    "compressedBytes": 466419,
    "sha256": "861a42ae97a0b3fd73d1c3a5021056a837626ddd47bdb98cda37557cd3fbcbce",
    "promptRecord": "docs/theme-art/prompts/stillwater-clock-enso.md"
  }
});
const PRODUCTION_ART_OWNERSHIP = "User-approved WallTouch project artwork";
const PRODUCTION_ART_GENERATION_METHOD = "Built-in ImageGen production generation with local Sharp WebP optimization";
const ILLUSTRATED_ART_GENERATION_METHOD = "Approved WallTouch visualization rasterization with local Sharp WebP optimization";
const PRODUCTION_ART_LICENSE = "Authorized for WallTouch project-internal use and redistribution only; no public or third-party redistribution grant asserted";
const GENERATION_METHOD_BY_THEME = Object.freeze(Object.fromEntries(REGISTERED_THEME_IDS.map((themeId) => [
  themeId,
  ["signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"].includes(themeId)
    ? ILLUSTRATED_ART_GENERATION_METHOD
    : PRODUCTION_ART_GENERATION_METHOD
])));
const REFERENCE_ID_BY_THEME = Object.freeze({
  "open-house": "ref-gallery-cinematic-v1",
  "gallery-two": "ref-gallery-cinematic-v1",
  colorful: "ref-prism-cinematic-v1",
  techno: "ref-neon-forge-cinematic-v1",
  "deep-space": "ref-starfall-cinematic-v1",
  "deep-sea": "ref-abyssal-kingdom-cinematic-v1",
  fantasy: "ref-skykeep-cinematic-v1",
  nature: "ref-wildheart-cinematic-v1",
  "signal-lattice": "ref-signal-lattice-illustrated-v1",
  bathysphere: "ref-bathysphere-illustrated-v1",
  "moonlit-archive": "ref-moonlit-archive-illustrated-v1",
  "living-canopy": "ref-living-canopy-illustrated-v1",
  "living-canopy-cinematic": "ref-living-canopy-illustrated-v1"
});
const PROOF_REFERENCE_ID_BY_THEME = Object.freeze({
  ...REFERENCE_ID_BY_THEME,
  "open-house": "ref-gallery-approved-composition-v1",
  "gallery-two": "ref-gallery-approved-composition-v1",
  colorful: "ref-prism-approved-composition-v1",
  "deep-space": "ref-starfall-approved-composition-v1"
});
const GENERATION_INPUT_ID_BY_THEME = Object.freeze({
  "aurora-falls-cinematic": "source-aurora-falls-environment-v1",
  "deep-space": "source-starfall-wallpaper-v1",
  "deep-sea": "source-abyssal-wallpaper-v1",
  fantasy: "source-skykeep-wallpaper-v1",
  nature: "source-wildheart-wallpaper-v1",
  "signal-lattice": "source-immersive-worlds-scene-v1",
  bathysphere: "source-immersive-worlds-scene-v1",
  "moonlit-archive": "source-immersive-worlds-scene-v1",
  "living-canopy": "source-immersive-worlds-scene-v1"
});
const GENERATION_INPUT_ID_BY_ASSET = Object.freeze({
  "bathysphere-environment-v2": "source-bathysphere-environment-v2",
  "bathysphere-jellyfish-v2": "source-bathysphere-jellyfish-v2",
  "archive-environment-v2": "source-moonlit-archive-environment-v2",
  "archive-astrolabe-v2": "source-moonlit-archive-astrolabe-v2",
  "archive-page-v2": "source-moonlit-archive-page-v2",
  "canopy-environment-v2": "source-living-canopy-environment-v2",
  "canopy-foliage-v2": "source-living-canopy-foliage-v2",
  "canopy-cinematic-environment-v1": "source-living-canopy-environment-v2",
  "canopy-cinematic-foliage-v1": "source-living-canopy-foliage-v2"
});
const GENERATION_METHOD_BY_ASSET = Object.freeze({
  "bathysphere-environment-v2": PRODUCTION_ART_GENERATION_METHOD,
  "bathysphere-jellyfish-v2": PRODUCTION_ART_GENERATION_METHOD,
  "archive-environment-v2": PRODUCTION_ART_GENERATION_METHOD,
  "archive-astrolabe-v2": PRODUCTION_ART_GENERATION_METHOD,
  "archive-page-v2": PRODUCTION_ART_GENERATION_METHOD,
  "canopy-environment-v2": PRODUCTION_ART_GENERATION_METHOD,
  "canopy-foliage-v2": PRODUCTION_ART_GENERATION_METHOD
});
const generationInputIdForAsset = (asset) => GENERATION_INPUT_ID_BY_ASSET[asset.id] ?? GENERATION_INPUT_ID_BY_THEME[asset.themeId];
const ASSET_KEYS = new Set([
  "id", "themeId", "role", "relativePath", "width", "height", "format", "compressedBytes", "decodedBytes",
  "sha256", "crop", "focalAnchor", "safeAreas", "gridAnchors", "foregroundOcclusion", "ownership",
  "generationMethod", "license", "promptRecord", "provenance", "accessibilityFallback", "hasTransparency",
  "alphaMin", "alphaMax"
]);

function fail(message) { throw new Error(message); }
function isRecord(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }
function exactKeys(value, expected, label) {
  if (!isRecord(value)) fail(`${label} must be an object.`);
  for (const key of Object.keys(value)) if (!expected.has(key)) fail(`${label} contains unknown key: ${key}`);
  for (const key of expected) if (!(key in value)) fail(`${label} is missing key: ${key}`);
}
function finiteUnit(value, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) fail(`${label} must be between zero and one.`);
}
function positiveInteger(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) fail(`${label} must be a positive safe integer.`);
}
function validatePoint(value, label) {
  exactKeys(value, new Set(["x", "y"]), label);
  finiteUnit(value.x, `${label}.x`); finiteUnit(value.y, `${label}.y`);
}
function validateRectangle(value, label) {
  exactKeys(value, new Set(["x", "y", "width", "height"]), label);
  finiteUnit(value.x, `${label}.x`); finiteUnit(value.y, `${label}.y`);
  finiteUnit(value.width, `${label}.width`); finiteUnit(value.height, `${label}.height`);
  if (value.width <= 0 || value.height <= 0 || value.x + value.width > 1 || value.y + value.height > 1) fail(`${label} must remain inside the unit canvas.`);
}

const WINDOWS_RESERVED_BASENAME = /^(?:con|prn|aux|nul|clock\$|com[1-9]|lpt[1-9])(?:\.|$)/i;
const MAX_BOUNDED_FILE_BYTES = 67_108_864;

export function validatePortablePath(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) fail("Path must be a bounded string.");
  if (value !== value.toLowerCase()) fail("Path must use lower-case portable spelling.");
  if ([...value].some((character) => character.charCodeAt(0) <= 31 || character.charCodeAt(0) === 127) || /[\\:?*"<>|#%]/.test(value)) fail("Path contains a forbidden Windows or URL character.");
  if (value.startsWith("/") || /^[a-z]:/i.test(value) || value.includes("://")) fail("Path must be repository-relative.");
  const parts = value.split("/");
  if (parts.some((part) => part === "" || part === "." || part === ".." || part.endsWith(".") || part.endsWith(" ") || WINDOWS_RESERVED_BASENAME.test(part))) fail("Path contains an unsafe segment.");
  if (!parts.every((part) => /^[a-z0-9][a-z0-9._-]*$/.test(part))) fail("Path contains non-canonical characters.");
  return value;
}

export const nodeFileSystemAdapter = Object.freeze({
  lstat: nodeLstat,
  realpath: nodeRealpath,
  open: nodeOpen,
  readdir: nodeReaddir
});

function isWithin(root, candidate) {
  const path = relative(root, candidate);
  return path === "" || (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`) && !path.startsWith("../"));
}

async function readBoundedRegularFileInternal(projectRoot, relativePath, maxBytes, io, validatePath) {
  validatePath(relativePath);
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) fail("File size limit must be a positive safe integer.");
  if (maxBytes > MAX_BOUNDED_FILE_BYTES) fail("File size limit exceeds the validator's fixed ceiling.");
  const root = resolve(projectRoot);
  const absolutePath = resolve(root, ...relativePath.split("/"));
  if (!isWithin(root, absolutePath)) fail(`Path escapes project root: ${relativePath}`);
  let component = root;
  for (const part of relativePath.split("/")) {
    component = join(component, part);
    const stats = await io.lstat(component);
    if (stats.isSymbolicLink?.() || stats.isReparsePoint === true) fail(`Path contains a symlink or reparse point: ${relativePath}`);
  }
  const [realRoot, realFile] = await Promise.all([io.realpath(root), io.realpath(absolutePath)]);
  if (!isWithin(resolve(realRoot), resolve(realFile))) fail(`Resolved path escapes project root: ${relativePath}`);
  const handle = await io.open(absolutePath, "r");
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) fail(`Path is not a regular file: ${relativePath}`);
    if (!Number.isSafeInteger(stats.size) || stats.size < 0 || stats.size > maxBytes) fail(`File exceeds size limit: ${relativePath}`);
    const bounded = Buffer.allocUnsafe(maxBytes + 1);
    let total = 0;
    while (total < bounded.length) {
      const result = await handle.read(bounded, total, bounded.length - total, total);
      if (!isRecord(result) || !Number.isSafeInteger(result.bytesRead) || result.bytesRead < 0 || result.bytesRead > bounded.length - total) fail(`File read returned invalid bounds: ${relativePath}`);
      if (result.bytesRead === 0) break;
      total += result.bytesRead;
    }
    if (total > maxBytes) fail(`File exceeds size limit while being read: ${relativePath}`);
    const finalStats = await handle.stat();
    if (!finalStats.isFile() || !Number.isSafeInteger(finalStats.size) || finalStats.size !== stats.size || finalStats.size !== total) fail(`File changed while being read: ${relativePath}`);
    return bounded.subarray(0, total);
  } finally {
    await handle.close();
  }
}

export async function readBoundedRegularFile(projectRoot, relativePath, maxBytes, io = nodeFileSystemAdapter) {
  return readBoundedRegularFileInternal(projectRoot, relativePath, maxBytes, io, validatePortablePath);
}

export function validateManifestDocument(candidate) {
  exactKeys(candidate, new Set(["assets"]), "Theme manifest");
  if (!Array.isArray(candidate.assets) || candidate.assets.length === 0 || candidate.assets.length > 256) fail("Theme manifest assets must contain one through 256 entries.");
  const ids = new Set(); const paths = new Set();
  for (const [index, asset] of candidate.assets.entries()) {
    const label = `assets[${index}]`;
    exactKeys(asset, ASSET_KEYS, label);
    if (typeof asset.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(asset.id)) fail(`${label}.id is invalid.`);
    if (ids.has(asset.id)) fail(`Duplicate asset ID: ${asset.id}`); ids.add(asset.id);
    if (!REGISTERED_THEME_IDS.includes(asset.themeId)) fail(`${label}.themeId is not registered.`);
    if (!ASSET_ROLES.has(asset.role)) fail(`${label}.role is invalid.`);
    validatePortablePath(asset.relativePath);
    const foldedPath = asset.relativePath.toLowerCase();
    if (paths.has(foldedPath)) fail(`Duplicate asset path ignoring case: ${asset.relativePath}`); paths.add(foldedPath);
    if (!ASSET_FORMATS.has(asset.format) || !asset.relativePath.endsWith(`.${asset.format}`)) fail(`${label} extension and format must match.`);
    if (asset.format === "png" && !isConceptTheme(asset.themeId)) fail(`${label} PNG is reserved for registered concept source masters and clock artwork.`);
    positiveInteger(asset.width, `${label}.width`); positiveInteger(asset.height, `${label}.height`);
    positiveInteger(asset.compressedBytes, `${label}.compressedBytes`); positiveInteger(asset.decodedBytes, `${label}.decodedBytes`);
    if (asset.decodedBytes !== asset.width * asset.height * 4 || !Number.isSafeInteger(asset.decodedBytes)) fail(`${label}.decodedBytes must equal width * height * 4.`);
    if (typeof asset.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(asset.sha256)) fail(`${label}.sha256 must be lower-case SHA-256.`);
    if (!["cover", "contain", "none"].includes(asset.crop)) fail(`${label}.crop is invalid.`);
    validatePoint(asset.focalAnchor, `${label}.focalAnchor`);
    if (!Array.isArray(asset.safeAreas) || asset.safeAreas.length === 0) fail(`${label}.safeAreas must not be empty.`);
    asset.safeAreas.forEach((area, areaIndex) => validateRectangle(area, `${label}.safeAreas[${areaIndex}]`));
    if (!Array.isArray(asset.gridAnchors)) fail(`${label}.gridAnchors must be an array.`);
    const anchorIds = new Set();
    asset.gridAnchors.forEach((anchor, anchorIndex) => {
      exactKeys(anchor, new Set(["id", "x", "y"]), `${label}.gridAnchors[${anchorIndex}]`);
      if (typeof anchor.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(anchor.id) || anchorIds.has(anchor.id)) fail(`${label} has an invalid or duplicate grid anchor.`);
      anchorIds.add(anchor.id); finiteUnit(anchor.x, `${label}.gridAnchors.x`); finiteUnit(anchor.y, `${label}.gridAnchors.y`);
    });
    if (!["none", "behind-interface", "peripheral-only"].includes(asset.foregroundOcclusion)) fail(`${label}.foregroundOcclusion is invalid.`);
    for (const key of ["ownership", "generationMethod", "license", "promptRecord", "provenance"]) if (typeof asset[key] !== "string" || asset[key].length === 0 || asset[key].length > 4096) fail(`${label}.${key} is invalid.`);
    const inheritedCanopyId = asset.themeId === "living-canopy-cinematic" ? ({
      "canopy-cinematic-environment-v1": "canopy-environment-v2",
      "canopy-cinematic-foliage-v1": "canopy-foliage-v2"
    })[asset.id] : null;
    const inheritedCanopyAsset = inheritedCanopyId ? candidate.assets.find((candidateAsset) => candidateAsset.id === inheritedCanopyId) : null;
    if (asset.themeId === "living-canopy-cinematic") {
      if (!inheritedCanopyAsset || asset.relativePath !== `living-canopy-cinematic/${asset.id === "canopy-cinematic-environment-v1" ? "environment" : "foliage"}-v1.webp`) fail(`${label} must use its explicitly owned Canopy copy.`);
      for (const key of ASSET_KEYS) {
        if (!["id", "themeId", "relativePath"].includes(key) && JSON.stringify(asset[key]) !== JSON.stringify(inheritedCanopyAsset[key])) fail(`${label}.${key} must preserve its byte-identical Canopy source metadata.`);
      }
    }
    const authorityAsset = inheritedCanopyAsset ?? asset;
    const referenceId = REFERENCE_ID_BY_THEME[authorityAsset.themeId];
    const expectedPromptRecord = `docs/theme-art/prompts/${authorityAsset.themeId}.md`;
    const inputId = generationInputIdForAsset(authorityAsset);
    const expectedInput = inputId ? EXPECTED_GENERATION_INPUTS.find((input) => input.inputId === inputId) : null;
    const inheritedGalleryAsset = ["base", "header", "frame", "daylight", "plant-left", "plant-right", "recipe", "family-photo"].find(suffix => asset.id === `gallery-two-${suffix}`);
    const expectedProvenance = asset.themeId === "aurora-falls-cinematic"
      ? `prompt/aurora-falls-cinematic/v1; generated from ${inputId} SHA-256 ${expectedInput?.sha256}; optimized into bundled runtime WebP`
      : asset.themeId === "gallery-two"
      ? asset.id === "gallery-two-environment"
        ? "prompt/gallery-two/v1 with ref-gallery-approved-composition-v1; ImageGen terrace edit optimized into bundled runtime WebP"
        : inheritedGalleryAsset
          ? `prompt/gallery-two/v1 with ref-gallery-cinematic-v1; byte-identical reuse of gallery-${inheritedGalleryAsset} from prompt/open-house/v1; originally generated source optimized into bundled runtime WebP`
          : null
      : inputId
      ? `prompt/${authorityAsset.themeId}/v1 with ${referenceId}; generated from ${inputId} SHA-256 ${expectedInput?.sha256}; optimized into bundled runtime WebP`
      : `prompt/${authorityAsset.themeId}/v1 with ${referenceId}; generated source optimized into bundled runtime WebP`;
    const expectedGenerationMethod = GENERATION_METHOD_BY_ASSET[authorityAsset.id] ?? GENERATION_METHOD_BY_THEME[authorityAsset.themeId];
    const clockAuthority = CONCEPT_CLOCK_ART_AUTHORITY[asset.id];
    const materialAuthority = CONCEPT_MATERIAL_ART_AUTHORITY[asset.id];
    if (asset.themeId === "velvet") {
      if (Object.keys(VELVET_THEME_ART).some(key => JSON.stringify(VELVET_THEME_ART[key]) !== JSON.stringify(asset[key]))) fail(`${label} Velvet Hour artwork does not match its source record.`);
    } else if (asset.themeId === "nightcap") {
      if (Object.keys(NIGHTCAP_THEME_ART).some(key => JSON.stringify(NIGHTCAP_THEME_ART[key]) !== JSON.stringify(asset[key]))) fail(`${label} Nightcap artwork does not match its source record.`);
    } else if (asset.themeId === "jarvis") {
      if (Object.keys(JARVIS_THEME_ART).some(key => JSON.stringify(JARVIS_THEME_ART[key]) !== JSON.stringify(asset[key]))) fail(`${label} selected-concept provenance does not match authority.`);
    } else if (WORLD_THEME_ART[asset.themeId]) {
      const expected = WORLD_THEME_ART[asset.themeId].asset;
      if (Object.keys(expected).some(key => JSON.stringify(expected[key]) !== JSON.stringify(asset[key]))) fail(`${label} world-theme provenance does not match its frozen authority.`);
    } else if (materialAuthority) {
      if (Object.entries(materialAuthority).some(([key, value]) => JSON.stringify(asset[key]) !== JSON.stringify(value))) fail(`${label} material provenance does not match the code-owned authority.`);
    } else if (clockAuthority) {
      const provenance = `Approved ${clockAuthority.themeId} concept; isolated clock artwork for live PurposeClock; production PNG SHA-256 ${clockAuthority.sha256}`;
      if (Object.entries(clockAuthority).some(([key, value]) => asset[key] !== value) || asset.role !== "fallback" || asset.format !== "png" || asset.ownership !== PRODUCTION_ART_OWNERSHIP || asset.license !== PRODUCTION_ART_LICENSE || asset.generationMethod !== "Built-in ImageGen reference-guided transparent clock artwork" || asset.provenance !== provenance || asset.hasTransparency !== true || asset.alphaMin !== 0 || asset.alphaMax !== 1) fail(`${label} clock provenance does not match the code-owned authority.`);
    } else if (isConceptTheme(asset.themeId)) {
      const authority = CONCEPT_ART_AUTHORITY[asset.themeId];
      const source = asset.format === "png";
      const facts = authority[asset.format];
      const id = `${asset.themeId}-scene-master${source ? "-source" : ""}`;
      const method = `Built-in ImageGen edit of approved concept${source ? "" : " with local Sharp WebP optimization"}`;
      const provenance = `Approved ${asset.themeId} concept; text and controls removed with built-in ImageGen; source SHA-256 ${authority.png.sha256}`;
      if (!facts || asset.id !== id || asset.role !== (source ? "fallback" : "basePlate") || asset.relativePath !== `${asset.themeId}/scene-master.${asset.format}` || asset.width !== authority.width || asset.height !== authority.height || asset.sha256 !== facts.sha256 || asset.compressedBytes !== facts.bytes || asset.ownership !== PRODUCTION_ART_OWNERSHIP || asset.license !== PRODUCTION_ART_LICENSE || asset.generationMethod !== method || asset.promptRecord !== (["voltage", "stillwater", "playhouse"].includes(asset.themeId) ? `docs/theme-art/prompts/${asset.themeId}-scene.md` : "docs/superpowers/specs/2026-09-15-concept-themes.md") || asset.provenance !== provenance) fail(`${label} concept provenance does not match the code-owned authority.`);
    } else if ((!referenceId && asset.themeId !== "aurora-falls-cinematic") || asset.ownership !== PRODUCTION_ART_OWNERSHIP || asset.generationMethod !== expectedGenerationMethod || asset.license !== PRODUCTION_ART_LICENSE || asset.promptRecord !== expectedPromptRecord || asset.provenance !== expectedProvenance) fail(`${label} production provenance does not match the code-owned authority.`);
    exactKeys(asset.accessibilityFallback, new Set(["kind"]), `${label}.accessibilityFallback`);
    if (asset.accessibilityFallback.kind !== "flat-semantic-v1") fail(`${label}.accessibilityFallback is invalid.`);
    if (typeof asset.hasTransparency !== "boolean") fail(`${label}.hasTransparency must be boolean.`);
    finiteUnit(asset.alphaMin, `${label}.alphaMin`); finiteUnit(asset.alphaMax, `${label}.alphaMax`);
    if (asset.alphaMin > asset.alphaMax) fail(`${label} alpha bounds are reversed.`);
    if (!asset.hasTransparency && (asset.alphaMin !== 1 || asset.alphaMax !== 1)) fail(`${label} opaque alpha bounds must equal one.`);
    if (asset.hasTransparency && asset.alphaMin === 1 && asset.alphaMax === 1) fail(`${label} transparency claim is inconsistent.`);
  }
  return candidate;
}

const REFERENCE_KEYS = new Set([
  "referenceId", "repositoryPath", "sourceRelativePath", "originalVisualizationName", "sha256", "bytes", "format",
  "width", "height", "observedCreationTimeUtc", "generationMethod", "projectOwnership", "redistributionLicense",
  "visualReferenceOnly", "runtimeEligible", "status"
]);
const REFERENCE_CORPUS_ID = "codex-visualization/01a04530-de26-74c0-adf2-c3b86fb4ec44";
const REFERENCE_GENERATION_METHOD = "Codex Visualize concept capture from the iterative WallTouch design workflow; exact historical generation prompt unavailable";
const REFERENCE_OWNERSHIP = "User-approved WallTouch project artifact";
const REFERENCE_LICENSE = "Authorized for WallTouch project-internal use and redistribution only; no public or third-party redistribution grant asserted";

export function validateReferenceManifest(candidate, expectedReferences) {
  exactKeys(candidate, new Set(["schemaVersion", "corpusId", "references"]), "Reference manifest");
  if (candidate.schemaVersion !== 1 || candidate.corpusId !== REFERENCE_CORPUS_ID || !Array.isArray(candidate.references)) fail("Reference manifest envelope is invalid.");
  if (!Array.isArray(expectedReferences) || candidate.references.length !== expectedReferences.length) fail("Reference manifest must contain the exact expected corpus.");
  const expectedById = new Map(expectedReferences.map((record) => [record.referenceId, record]));
  if (expectedById.size !== expectedReferences.length) fail("Expected reference authority contains duplicate IDs.");
  const seenPaths = new Set();
  for (const record of candidate.references) {
    exactKeys(record, REFERENCE_KEYS, "Reference record");
    const expected = expectedById.get(record.referenceId);
    if (!expected) fail(`Unknown reference ID: ${record.referenceId}`);
    validatePortablePath(record.repositoryPath); validatePortablePath(record.sourceRelativePath);
    const folded = record.repositoryPath.toLowerCase(); if (seenPaths.has(folded)) fail(`Duplicate reference path: ${record.repositoryPath}`); seenPaths.add(folded);
    for (const key of ["repositoryPath", "sourceRelativePath", "sha256", "bytes", "width", "height", "status"]) if (record[key] !== expected[key]) fail(`Reference ${record.referenceId} does not match frozen ${key}.`);
    if (!/^ref-[a-z0-9-]+-v[0-9]+$/.test(record.referenceId) || !/^[a-f0-9]{64}$/.test(record.sha256)) fail("Reference ID or hash is invalid.");
    positiveInteger(record.bytes, "Reference bytes"); positiveInteger(record.width, "Reference width"); positiveInteger(record.height, "Reference height");
    const extension = record.format === "png" ? ".png" : record.format === "jpg" ? ".jpg" : null;
    if (!extension || !record.repositoryPath.endsWith(extension) || !record.sourceRelativePath.endsWith(extension)) fail("Reference format must be PNG or JPG and match its paths.");
    if (typeof record.originalVisualizationName !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(record.originalVisualizationName)) fail("Reference visualization name is invalid.");
    if (typeof record.observedCreationTimeUtc !== "string" || !record.observedCreationTimeUtc.endsWith("Z") || Number.isNaN(Date.parse(record.observedCreationTimeUtc))) fail("Reference creation time is invalid.");
    if (record.generationMethod !== REFERENCE_GENERATION_METHOD || record.projectOwnership !== REFERENCE_OWNERSHIP || record.redistributionLicense !== REFERENCE_LICENSE) fail("Reference provenance is invalid.");
    if (record.visualReferenceOnly !== true || record.runtimeEligible !== false || !["reserved", "active"].includes(record.status)) fail("Reference eligibility is invalid.");
  }
  if (candidate.references.some((record) => !expectedById.has(record.referenceId)) || candidate.references.length !== expectedById.size) fail("Reference corpus is incomplete.");
  return candidate;
}

export function validateReferenceChecksums(text, expectedReferences) {
  const errors = [];
  try {
    if (typeof text !== "string" || !Array.isArray(expectedReferences)) fail("Reference checksum inputs are invalid.");
    const expectedLines = [...expectedReferences]
      .sort((left, right) => left.repositoryPath < right.repositoryPath ? -1 : left.repositoryPath > right.repositoryPath ? 1 : 0)
      .map((record) => `${record.sha256}  ${record.repositoryPath}`);
    const actualLines = text.replace(/\r\n/g, "\n").split("\n");
    if (actualLines.at(-1) === "") actualLines.pop();
    if (actualLines.length !== expectedLines.length) fail("Reference checksums must contain the exact frozen corpus.");
    for (const [index, line] of actualLines.entries()) {
      const match = /^([a-f0-9]{64}) {2}([a-z0-9][a-z0-9._/-]*)$/.exec(line);
      if (!match) fail("Reference checksum line is malformed.");
      validatePortablePath(match[2]);
      if (line !== expectedLines[index]) fail("Reference checksums must be exact and sorted by path.");
    }
  } catch (error) { errors.push(String(error.message ?? error)); }
  return { success: errors.length === 0, errors };
}

export function validateProofReviewChecksums(text, expectedRecords) {
  const errors = [];
  try {
    if (typeof text !== "string" || !Array.isArray(expectedRecords) || expectedRecords.length !== 2) fail("Proof-review checksum inputs are invalid.");
    const expectedLines = [...expectedRecords]
      .sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0)
      .map((record) => {
        validatePortablePath(record.path);
        if (!/^[a-f0-9]{64}$/.test(record.sha256)) fail("Proof-review checksum hash is invalid.");
        return `${record.sha256}  ${record.path}`;
      });
    const actualLines = text.replace(/\r\n/g, "\n").split("\n");
    if (actualLines.at(-1) === "") actualLines.pop();
    if (actualLines.length !== expectedLines.length) fail("Proof-review checksums must contain comparison.png and review.md exactly.");
    for (const [index, line] of actualLines.entries()) {
      const match = /^([a-f0-9]{64}) {2}([a-z0-9][a-z0-9._/-]*)$/.exec(line);
      if (!match) fail("Proof-review checksum line is malformed.");
      validatePortablePath(match[2]);
      if (line !== expectedLines[index]) fail("Proof-review checksums must be exact and sorted by path.");
    }
  } catch (error) { errors.push(String(error.message ?? error)); }
  return { success: errors.length === 0, errors };
}

const COMPOSITION_KEYS = new Set(["schemaVersion", "themes"]);
const THEME_COMPOSITION_KEYS = new Set(["themeId", "scenePlanId", "layers", "frame", "bindings"]);
const LAYER_KEYS = new Set(["basePlate", "header", "frame", "midground", "foreground"]);
const FRAME_KEYS = new Set(["capInsets", "legalSpans"]);
const CAP_INSET_KEYS = new Set(["top", "right", "bottom", "left"]);
const BINDING_KEYS = new Set(["recipeId", "assetIds", "pivot", "overscan", "extent", "corridor"]);
const LEGAL_SPANS = Object.freeze(["4x3", "4x2", "2x3", "2x2", "1x2"]);
const RETAINED_PACKAGES = Object.freeze({
  regatta: { label: "Regatta", basePlate: "regatta-scene-master", midground: [], description: "approved scene master" },
  rainwild: { label: "Rainwild", basePlate: "rainwild-scene-master", midground: [], description: "approved scene master" },
  edition: { label: "Edition", basePlate: "edition-scene-master", midground: [], description: "approved scene master" },
  spellbound: { label: "Spellbound", basePlate: "spellbound-scene-master", midground: [], description: "approved scene master" },
  mixtape: { label: "Mixtape", basePlate: "mixtape-scene-master", midground: [], description: "approved scene master" },
  velvet: { label: "Velvet Hour", basePlate: "velvet-scene-master", midground: [], description: "Velvet jazz club" },
  nightcap: { label: "Nightcap", basePlate: "nightcap-scene-master", midground: [], description: "London speakeasy" },
  jarvis: { label: "JARVIS", basePlate: "jarvis-scene-master", midground: [], description: "selected Reactor Observatory concept" },
  patchwork: { label: "Patchwork", basePlate: "patchwork-scene-master", midground: [], description: "approved scene master" },
  voltage: { label: "Voltage", basePlate: "voltage-scene-master", midground: [], description: "approved scene master" },
  stillwater: { label: "Stillwater", basePlate: "stillwater-scene-master", midground: [], description: "approved scene master" },
  playhouse: { label: "Playhouse", basePlate: "playhouse-scene-master", midground: [], description: "approved scene master" },
  solstice: { label: "Solstice", basePlate: "solstice-scene-master", midground: [], description: "approved scene master" },
  orbital: { label: "Orbital", basePlate: "orbital-scene-master", midground: [], description: "approved scene master" },
  studio: { label: "Studio", basePlate: "studio-scene-master", midground: [], description: "approved scene master" },
  "bathysphere": { label: "Bathysphere v2", basePlate: "bathysphere-environment-v2", midground: ["bathysphere-jellyfish-v2"], description: "environment and retained jellyfish" },
  "living-canopy": { label: "Living Canopy v2", basePlate: "canopy-environment-v2", midground: ["canopy-foliage-v2"], description: "environment and retained foliage" },
  "living-canopy-cinematic": { label: "Living Canopy Cinematic", basePlate: "canopy-cinematic-environment-v1", midground: ["canopy-cinematic-foliage-v1"], description: "environment and retained foliage" },
  "aurora-falls-cinematic": { label: "Aurora Falls Cinematic", basePlate: "aurora-falls-environment-v1", midground: [], description: "independently generated environment" },
  "moonlit-archive": { label: "Moonlit Archive v2", basePlate: "archive-environment-v2", midground: ["archive-astrolabe-v2", "archive-page-v2"], description: "environment and retained astrolabe and page" }
});
const SCENE_RECIPE_CINEMATIC_CARDINALITY = Object.freeze({
  "scene-v1/open-house": Object.freeze({ "open-house-daylight": 1, "open-house-plant-sway": 2 }),
  "scene-v1/gallery-two": Object.freeze({ "gallery-two-daylight": 1, "gallery-two-plant-sway": 2 }),
  "scene-v1/colorful": Object.freeze({ "colorful-orbits": 4, "colorful-ribbon-pass": 1 }),
  "scene-v1/techno": Object.freeze({ "techno-reactor-breathe": 1, "techno-conduit-pulse": 2, "techno-transport-streak": 1 }),
  "scene-v1/deep-space": Object.freeze({ "deep-space-orbital-rings": 3, "deep-space-stellar-parallax": 1, "deep-space-vessel-passage": 1, "deep-space-meteor": 1 }),
  "scene-v1/deep-sea": Object.freeze({ "deep-sea-current": 1, "deep-sea-fish-passage": 2, "deep-sea-bubbles": 6 }),
  "scene-v1/fantasy": Object.freeze({ "fantasy-cloud-drift": 2, "fantasy-halo-turn": 1, "fantasy-waterfall-flow": 2, "fantasy-creature-passage": 1 }),
  "scene-v1/nature": Object.freeze({ "nature-branch-sway": 2, "nature-waterfall-flow": 2, "nature-mist-drift": 1, "nature-leaf-drift": 2, "nature-fireflies": 3, "nature-wildlife-passage": 1 }),
  "scene-v1/signal-lattice": Object.freeze({ "signal-lattice-ring-turn": 2, "signal-lattice-node-pulse": 4, "signal-lattice-data-pass": 1 }),
  "scene-v1/bathysphere": Object.freeze({ "bathysphere-current": 1, "bathysphere-fish-passage": 2, "bathysphere-bubble-columns": 6 }),
  "scene-v1/moonlit-archive": Object.freeze({ "moonlit-archive-astrolabe-turn": 2, "moonlit-archive-page-drift": 2, "moonlit-archive-rune-glow": 4 }),
  "scene-v1/living-canopy": Object.freeze({ "living-canopy-branch-sway": 2, "living-canopy-leaf-drift": 3, "living-canopy-fireflies": 5 }),
  "scene-v1/living-canopy-cinematic": Object.freeze({}),
  "scene-v1/aurora-falls-cinematic": Object.freeze({}),
  "scene-v1/solstice": Object.freeze({}),
  "scene-v1/orbital": Object.freeze({}),
  "scene-v1/studio": Object.freeze({}),
  "scene-v1/voltage": Object.freeze({}),
  "scene-v1/stillwater": Object.freeze({}),
  "scene-v1/playhouse": Object.freeze({}),
  "scene-v1/regatta": Object.freeze({}),
  "scene-v1/rainwild": Object.freeze({}),
  "scene-v1/edition": Object.freeze({}),
  "scene-v1/spellbound": Object.freeze({}),
  "scene-v1/mixtape": Object.freeze({}),
  "scene-v1/patchwork": Object.freeze({}),
  "scene-v1/velvet": Object.freeze({}),
  "scene-v1/nightcap": Object.freeze({}),
  "scene-v1/jarvis": Object.freeze({})
});

function assetId(value, label) {
  if (typeof value !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(value)) fail(`${label} is not a valid asset ID.`);
}

export function validateCompositionDocument(candidate, manifest) {
  exactKeys(candidate, COMPOSITION_KEYS, "Composition");
  if (candidate.schemaVersion !== 1 || !Array.isArray(candidate.themes) || candidate.themes.length === 0) fail("Composition envelope is invalid.");
  if (!isRecord(manifest) || !Array.isArray(manifest.assets)) fail("Composition requires a validated manifest.");
  const manifestById = new Map();
  const manifestThemeIds = new Set();
  for (const asset of manifest.assets) {
    if (manifestById.has(asset.id)) fail(`Duplicate manifest asset: ${asset.id}`);
    manifestById.set(asset.id, asset);
    manifestThemeIds.add(asset.themeId);
  }
  const seenThemeIds = new Set();
  const referenced = new Set();
  for (const [themeIndex, theme] of candidate.themes.entries()) {
    const label = `themes[${themeIndex}]`;
    exactKeys(theme, THEME_COMPOSITION_KEYS, label);
    if (!REGISTERED_THEME_IDS.includes(theme.themeId) || seenThemeIds.has(theme.themeId)) fail(`${label}.themeId is invalid or duplicate.`);
    seenThemeIds.add(theme.themeId);
    if (theme.scenePlanId !== `scene-v1/${theme.themeId}`) fail(`${label}.scenePlanId must match the theme.`);
    exactKeys(theme.layers, LAYER_KEYS, `${label}.layers`);
    const retained = RETAINED_PACKAGES[theme.themeId];
    if (retained) {
      if (theme.layers.header !== null || theme.layers.frame !== null) fail(`${retained.label} must retire its legacy header and frame layers.`);
    } else if (theme.layers.header === null || theme.layers.frame === null) fail(`${label} may not omit header or frame layers.`);
    if (theme.layers.header !== null) assetId(theme.layers.header, `${label}.layers.header`);
    if (theme.layers.frame !== null) assetId(theme.layers.frame, `${label}.layers.frame`);
    const layerIds = [theme.layers.basePlate, theme.layers.header, theme.layers.frame].filter((id) => id !== null);
    for (const [key, values] of [["midground", theme.layers.midground], ["foreground", theme.layers.foreground]]) {
      if (!Array.isArray(values)) fail(`${label}.layers.${key} must be an array.`);
      layerIds.push(...values);
    }
    layerIds.forEach((value, index) => assetId(value, `${label}.layers[${index}]`));
    if (new Set(layerIds).size !== layerIds.length) fail(`Composition has a duplicate layer asset for ${theme.themeId}.`);
    exactKeys(theme.frame, FRAME_KEYS, `${label}.frame`);
    exactKeys(theme.frame.capInsets, CAP_INSET_KEYS, `${label}.frame.capInsets`);
    for (const key of CAP_INSET_KEYS) if (!Number.isSafeInteger(theme.frame.capInsets[key]) || theme.frame.capInsets[key] < 0) fail(`${label}.frame.capInsets.${key} must be a nonnegative integer.`);
    if (!Array.isArray(theme.frame.legalSpans) || theme.frame.legalSpans.length !== LEGAL_SPANS.length || new Set(theme.frame.legalSpans).size !== LEGAL_SPANS.length || LEGAL_SPANS.some((span) => !theme.frame.legalSpans.includes(span))) fail(`${label}.frame.legalSpans must be exact, unique, and complete.`);
    if (!Array.isArray(theme.bindings)) fail(`${label}.bindings must be an array.`);
    if (retained && (theme.layers.basePlate !== retained.basePlate || theme.layers.midground.length !== retained.midground.length || theme.layers.midground.some((id, index) => id !== retained.midground[index]) || theme.layers.foreground.length !== 0 || theme.bindings.length !== 0)) fail(`${retained.label} must use only its ${retained.description} layers.`);
    const recipeCardinalities = SCENE_RECIPE_CINEMATIC_CARDINALITY[theme.scenePlanId];
    if (!recipeCardinalities) fail(`${label}.scenePlanId has no recipe authority.`);
    const recipeIds = new Set();
    for (const [bindingIndex, binding] of theme.bindings.entries()) {
      const bindingLabel = `${label}.bindings[${bindingIndex}]`;
      exactKeys(binding, BINDING_KEYS, bindingLabel);
      assetId(binding.recipeId, `${bindingLabel}.recipeId`);
      if (recipeIds.has(binding.recipeId)) fail(`Duplicate recipe binding: ${binding.recipeId}`);
      recipeIds.add(binding.recipeId);
      const expectedAssetCount = recipeCardinalities[binding.recipeId];
      if (!Number.isSafeInteger(expectedAssetCount)) fail(`Unknown scene recipe: ${binding.recipeId}`);
      if (!Array.isArray(binding.assetIds) || binding.assetIds.length === 0) fail(`${bindingLabel}.assetIds must be nonempty.`);
      binding.assetIds.forEach((value) => assetId(value, `${bindingLabel}.assetIds`));
      if (new Set(binding.assetIds).size !== binding.assetIds.length) fail(`${bindingLabel}.assetIds contains a duplicate.`);
      if (binding.assetIds.length !== expectedAssetCount) fail(`Scene recipe ${binding.recipeId} requires exactly ${expectedAssetCount} cinematic asset${expectedAssetCount === 1 ? "" : "s"}.`);
      validatePoint(binding.pivot, `${bindingLabel}.pivot`);
      validatePoint(binding.overscan, `${bindingLabel}.overscan`);
      validatePoint(binding.extent, `${bindingLabel}.extent`);
      validateRectangle(binding.corridor, `${bindingLabel}.corridor`);
    }
    if (!retained) for (const expectedRecipeId of Object.keys(recipeCardinalities)) if (!recipeIds.has(expectedRecipeId)) fail(`Scene plan ${theme.scenePlanId} is missing production recipe binding: ${expectedRecipeId}`);
    for (const id of [...layerIds, ...theme.bindings.flatMap((binding) => binding.assetIds)]) {
      const asset = manifestById.get(id);
      if (!asset) fail(`Composition references missing asset: ${id}`);
      if (asset.themeId !== theme.themeId) fail(`Composition requires a same-theme asset binding: ${id}`);
      referenced.add(id);
    }
    const requiredRoles = [[theme.layers.basePlate, "basePlate"], ...(theme.layers.header === null ? [] : [[theme.layers.header, "midground"]]), ...(theme.layers.frame === null ? [] : [[theme.layers.frame, "frame"]])];
    for (const [id, role] of requiredRoles) if (manifestById.get(id)?.role !== role) fail(`Composition layer ${id} must have role ${role}.`);
    for (const id of theme.layers.midground) {
      const asset = manifestById.get(id);
      const isDeclaredMidground = asset?.role === "midground";
      const isProtectedForeground = asset?.role === "foreground" && asset.foregroundOcclusion === "behind-interface";
      if (!isDeclaredMidground && !isProtectedForeground) fail(`Composition midground layer has wrong role: ${id}`);
    }
    for (const id of theme.layers.foreground) if (manifestById.get(id)?.role !== "foreground") fail(`Composition foreground layer has wrong role: ${id}`);
  }
  for (const themeId of manifestThemeIds) if (!seenThemeIds.has(themeId)) fail(`Composition is missing manifest theme: ${themeId}`);
  for (const themeId of seenThemeIds) if (!manifestThemeIds.has(themeId)) fail(`Composition theme has no manifest assets: ${themeId}`);
  for (const asset of manifest.assets) {
    if (!referenced.has(asset.id) && asset.role !== "fallback") fail(`Composition has orphan manifest asset: ${asset.id}`);
  }
  return candidate;
}

export function validateThemePackageRequirements(manifest, requiredThemeIds) {
  const errors = [];
  if (!isRecord(manifest) || !Array.isArray(manifest.assets) || !Array.isArray(requiredThemeIds) || requiredThemeIds.length === 0 || new Set(requiredThemeIds).size !== requiredThemeIds.length || requiredThemeIds.some((id) => !REGISTERED_THEME_IDS.includes(id))) return { success: false, errors: ["Required theme package authority is invalid."] };
  const installed = new Set(manifest.assets.map((asset) => asset.themeId));
  for (const themeId of requiredThemeIds) {
    if (!installed.has(themeId)) errors.push(`Required theme package is missing: ${themeId}`);
    const assets = manifest.assets.filter((asset) => asset.themeId === themeId);
    const bases = assets.filter((asset) => asset.role === "basePlate");
    const frames = assets.filter((asset) => asset.role === "frame");
    if (bases.length !== 1) errors.push(`Theme must have exactly one base plate: ${themeId}`);
    else if ((isConceptTheme(themeId) ? bases[0].width !== CONCEPT_ART_AUTHORITY[themeId].width || bases[0].height !== CONCEPT_ART_AUTHORITY[themeId].height : themeId === "aurora-falls-cinematic" ? bases[0].width !== 900 || bases[0].height !== 1600 : bases[0].width !== 1440 || bases[0].height !== 2560) || bases[0].hasTransparency || bases[0].alphaMin !== 1 || bases[0].alphaMax !== 1) errors.push(`Theme base plate has invalid dimensions or alpha: ${themeId}`);
    const retained = RETAINED_PACKAGES[themeId];
    if (retained ? frames.length !== 0 : frames.length !== 1) errors.push(`Theme has the wrong active frame count: ${themeId}`);
    if (themeId === "bathysphere") {
      const activeAssets = assets.filter((asset) => asset.role !== "fallback");
      const expectedIds = [retained.basePlate, ...retained.midground];
      if (activeAssets.length !== 2 || expectedIds.some((id) => !activeAssets.some((asset) => asset.id === id))) errors.push("Bathysphere v2 must have exactly its two retained assets.");
      const jellyfish = activeAssets.find((asset) => asset.id === "bathysphere-jellyfish-v2");
      if (!jellyfish || jellyfish.role !== "midground" || !jellyfish.hasTransparency || jellyfish.alphaMin !== 0 || jellyfish.alphaMax <= 0 || jellyfish.width !== 640 || jellyfish.height !== 640) errors.push("Bathysphere retained jellyfish must be 640x640 with real transparent alpha.");
    }
    if (themeId === "moonlit-archive") {
      const activeAssets = assets.filter((asset) => asset.role !== "fallback");
      const expectedIds = [retained.basePlate, ...retained.midground];
      if (activeAssets.length !== expectedIds.length || expectedIds.some((id) => !activeAssets.some((asset) => asset.id === id))) errors.push("Moonlit Archive v2 must have exactly its three retained assets.");
      for (const id of retained.midground) {
        const asset = activeAssets.find((candidate) => candidate.id === id);
        if (!asset || asset.role !== "midground" || !asset.hasTransparency || asset.alphaMin !== 0 || asset.alphaMax <= 0) errors.push(`Archive retained motion layer must have real transparent alpha: ${id}`);
      }
    }
  }
  for (const themeId of installed) if (!requiredThemeIds.includes(themeId)) errors.push(`Theme is installed outside this production gate: ${themeId}`);
  return { success: errors.length === 0, errors };
}

const CINEMATIC_AUTHORITIES = Object.freeze({
  "living-canopy-cinematic": Object.freeze({ loopPath: "living-canopy-cinematic/loop.mp4", renderRecordPath: "docs/theme-art/motion/living-canopy-cinematic/render.json", sourceRelativePath: "living-canopy/environment-v2.webp", sourceSha256: "697f9b0a51163e75afdb477caa2150563ea543bd2748e3302939e4879acdacc0", generationMethod: "Local GSAP/Hyperframes render" }),
  "aurora-falls-cinematic": Object.freeze({ loopPath: "aurora-falls-cinematic/loop.mp4", renderRecordPath: "docs/theme-art/motion/aurora-falls-cinematic/render.json", sourceRelativePath: "aurora-falls-cinematic/environment-v1.webp", sourceSha256: "346a02c2f9ed3cc204a31a554cbe782edd10beae7c08f9e7b83c29802520eebc", generationMethod: "Built-in ImageGen artwork with local GSAP/WebGL/Playwright/FFmpeg render" }),
  ...ADDITIONAL_CINEMATIC_SOURCES
});

export function validateCinematicMotionRecord(record, bytes, sourceBytes) {
  exactKeys(record, new Set(["version", "themeId", "relativePath", "sha256", "bytes", "width", "height", "durationSeconds", "fps", "codec", "audio", "sourceRelativePath", "sourceSha256", "generationMethod"]), "Cinematic motion record");
  const authority = CINEMATIC_AUTHORITIES[record.themeId];
  if (record.version !== 1 || !authority || record.relativePath !== authority.loopPath || record.sourceRelativePath !== authority.sourceRelativePath || record.sourceSha256 !== authority.sourceSha256 || record.generationMethod !== authority.generationMethod) fail("Cinematic motion record has an unrecognized path or source authority.");
  if (record.width !== 900 || record.height !== 1600 || record.durationSeconds !== 12 || record.fps !== 24 || record.codec !== "h264" || record.audio !== false) fail("Cinematic motion record must describe the approved silent 900x1600, 12-second, 24fps H.264 render.");
  positiveInteger(record.bytes, "Cinematic motion bytes");
  if (record.bytes > MAX_BOUNDED_FILE_BYTES || !/^[a-f0-9]{64}$/.test(record.sha256)) fail("Cinematic motion record exceeds bounded asset authority.");
  if (!Buffer.isBuffer(bytes) || bytes.length !== record.bytes || sha256(bytes) !== record.sha256) fail("Cinematic motion bytes do not match the rendering record.");
  if (bytes.length < 16 || bytes.toString("ascii", 4, 8) !== "ftyp") fail("Cinematic motion must have an MP4 file-type header.");
  if (!Buffer.isBuffer(sourceBytes) || sha256(sourceBytes) !== record.sourceSha256) fail("Cinematic source bytes do not match the rendering record.");
  return record;
}

export function validateAssetClosure(manifest, actualPaths, cinematicLoopPaths = null) {
  const errors = [];
  if (!isRecord(manifest) || !Array.isArray(manifest.assets) || !Array.isArray(actualPaths)) return { success: false, errors: ["Asset closure inputs are invalid."] };
  const declared = new Set(manifest.assets.map((asset) => asset.relativePath));
  if (cinematicLoopPaths !== null) {
    const loopPaths = Array.isArray(cinematicLoopPaths) ? cinematicLoopPaths : [cinematicLoopPaths];
    for (const cinematicLoopPath of loopPaths) {
      const authority = Object.entries(CINEMATIC_AUTHORITIES).find(([, candidate]) => candidate.loopPath === cinematicLoopPath);
      if (!authority || !manifest.assets.some((asset) => asset.themeId === authority[0])) return { success: false, errors: ["Cinematic loop closure authority is invalid."] };
      declared.add(cinematicLoopPath);
    }
  }
  const actual = new Set();
  const folded = new Set();
  for (const path of actualPaths) {
    try { validatePortablePath(path); } catch (error) { errors.push(`Unsafe asset tree path: ${String(error.message ?? error)}`); continue; }
    const caseKey = path.toLowerCase();
    if (actual.has(path)) errors.push(`Duplicate asset tree path: ${path}`);
    if (folded.has(caseKey)) errors.push(`Case-folded asset tree collision: ${path}`);
    actual.add(path); folded.add(caseKey);
  }
  for (const path of declared) if (!actual.has(path)) errors.push(`Declared asset is missing: ${path}`);
  for (const path of actual) if (!declared.has(path)) errors.push(`Asset tree contains undeclared file: ${path}`);
  return { success: errors.length === 0, errors };
}

function compareClosedFileSet(label, actualPaths, expectedPaths, errors, allowFixed = new Set(), optionalPaths = new Set()) {
  if (!Array.isArray(actualPaths) || actualPaths.some((path) => typeof path !== "string")) { errors.push(`${label} file list is invalid.`); return; }
  const actual = new Set(); const folded = new Set();
  for (const path of actualPaths) {
    try { if (!allowFixed.has(path)) validatePortablePath(path); } catch (error) { errors.push(`${label} contains unsafe path: ${String(error.message ?? error)}`); continue; }
    if (actual.has(path) || folded.has(path.toLowerCase())) errors.push(`${label} contains a duplicate or case-fold collision: ${path}`);
    actual.add(path); folded.add(path.toLowerCase());
  }
  for (const path of expectedPaths) if (!actual.has(path)) errors.push(`${label} is missing: ${path}`);
  for (const path of actual) if (!expectedPaths.has(path) && !optionalPaths.has(path)) errors.push(`${label} contains orphan file: ${path}`);
}

export function validateDocumentationClosure(files, { promptThemeIds, expectedReferences, requiredThemeIds, conceptReferences = [] }) {
  const errors = [];
  if (!isRecord(files) || !Array.isArray(promptThemeIds) || !Array.isArray(expectedReferences) || !Array.isArray(requiredThemeIds)) return { success: false, errors: ["Documentation closure authority is invalid."] };
  const purposePrompts = conceptReferences.flatMap(({ themeId }) => themeId === "playhouse" ? ["playhouse-scene.md", "playhouse-clock-face.md", "playhouse-clock-hand.md", "playhouse-reference-plaster-v1.md"] : themeId === "stillwater" ? ["stillwater-scene.md", "stillwater-clock-enso.md"] : themeId === "voltage" ? ["voltage-scene.md"] : []);
  compareClosedFileSet("Prompt directory", files.promptFiles, new Set([...promptThemeIds.map((themeId) => `${themeId}.md`), ...purposePrompts]), errors);
  const referencePaths = new Set(["SOURCE_MANIFEST.json", "SHA256SUMS.txt", ...expectedReferences.map((record) => record.repositoryPath.split("/").at(-1)), ...conceptReferences.map((record) => record.repositoryPath.replace("docs/theme-art/references/", ""))]);
  compareClosedFileSet("Reference directory", files.referenceFiles, referencePaths, errors, new Set(["SOURCE_MANIFEST.json", "SHA256SUMS.txt"]));
  const reviewPaths = new Set(requiredThemeIds.flatMap((themeId) => [
    `${themeId}/comparison.png`, `${themeId}/review.md`, `${themeId}/SHA256SUMS.txt`
  ]));
  const masterProofPaths = new Set(["proof-matrix/comparison.png", "proof-matrix/review.md"]);
  compareClosedFileSet(
    "Review directory",
    files.reviewFiles,
    reviewPaths,
    errors,
    new Set(requiredThemeIds.map((themeId) => `${themeId}/SHA256SUMS.txt`)),
    new Set([...masterProofPaths, "foundation-today/review.md"])
  );
  if (Array.isArray(files.reviewFiles)) {
    const presentMasterProofPaths = files.reviewFiles.filter((path) => masterProofPaths.has(path));
    if (presentMasterProofPaths.length !== 0 && presentMasterProofPaths.length !== masterProofPaths.size) {
      errors.push("Review directory contains an incomplete master proof matrix.");
    }
  }
  return { success: errors.length === 0, errors };
}

const PROMPT_KEYS = new Set([
  "promptId", "themeId", "requestedLayers", "targetDimensions", "alphaRequirement", "cropMode", "focalAnchor",
  "safeZones", "paletteSignature", "motionPivot", "pathAndSweptBounds", "referenceIds", "sourceFilenames", "sourceHashes"
]);

function parseInlineList(value, label, allowEmpty = false) {
  if (!value.startsWith("[") || !value.endsWith("]")) fail(`${label} must be an inline list.`);
  const items = value.slice(1, -1).split(",").map((item) => item.trim()).filter(Boolean);
  if ((!allowEmpty && items.length === 0) || items.some((item) => item.includes("[") || item.includes("]"))) fail(`${label} must be ${allowEmpty ? "flat" : "nonempty and flat"}.`);
  return items;
}

export function parsePromptRecord(text) {
  if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > 65_536 || !text.startsWith("---\n")) fail("Prompt record must have bounded front matter.");
  const end = text.indexOf("\n---\n", 4);
  if (end < 0) fail("Prompt record front matter is not closed.");
  const metadata = {};
  for (const line of text.slice(4, end).split("\n")) {
    const match = /^([A-Za-z][A-Za-z0-9]*): (.+)$/.exec(line);
    if (!match) fail("Prompt record contains malformed front matter.");
    const [, key, raw] = match;
    if (!PROMPT_KEYS.has(key) || key in metadata) fail(`Prompt record has unknown or duplicate field: ${key}`);
    metadata[key] = raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw;
  }
  for (const key of PROMPT_KEYS) if (!(key in metadata)) fail(`Prompt record is missing field: ${key}`);
  if (!REGISTERED_THEME_IDS.includes(metadata.themeId) || metadata.promptId !== `prompt/${metadata.themeId}/v1`) fail("Prompt ID and theme ID must match exactly.");
  if (!/^\d+x\d+$/.test(metadata.targetDimensions)) fail("Prompt dimensions are invalid.");
  const requestedLayers = parseInlineList(metadata.requestedLayers, "requestedLayers");
  const permitsNoExternalReference = metadata.themeId === "aurora-falls-cinematic";
  const referenceIds = parseInlineList(metadata.referenceIds, "referenceIds", permitsNoExternalReference);
  const sourceFilenames = parseInlineList(metadata.sourceFilenames, "sourceFilenames", permitsNoExternalReference);
  const sourceHashes = parseInlineList(metadata.sourceHashes, "sourceHashes", permitsNoExternalReference);
  if (referenceIds.length !== sourceFilenames.length || referenceIds.length !== sourceHashes.length) fail("Prompt reference arrays must align.");
  referenceIds.forEach((id) => { if (!/^ref-[a-z0-9-]+-v[0-9]+$/.test(id)) fail("Prompt reference ID is invalid."); });
  sourceFilenames.forEach(validatePortablePath);
  sourceHashes.forEach((hash) => { if (!/^[a-f0-9]{64}$/.test(hash)) fail("Prompt source hash is invalid."); });
  if (!/^\{ x: (?:0(?:\.\d+)?|1(?:\.0+)?), y: (?:0(?:\.\d+)?|1(?:\.0+)?) \}$/.test(metadata.focalAnchor)) fail("Prompt focal anchor is invalid.");
  const body = text.slice(end + 5).trim();
  if (body.length === 0 || !body.includes("Composition reference only. Do not reproduce the baked dashboard.")) fail("Prompt record must bind the composition-only reference constraint.");
  const privateAbsolutePath = /(?:file:\/\/\/|(?:^|[\s`"'(])(?:[a-z]:[\\/]|\\\\|\\[a-z0-9._-]+(?:[\\/]|(?=[\s`"')]))|\/[a-z0-9._-]+(?:\/|(?=[\s`"')]))))/im;
  if (privateAbsolutePath.test(body)) fail("Prompt record body contains a private absolute machine path.");
  const negativeLine = body.split("\n").find((line) => line.startsWith("Negative constraints: "))?.toLowerCase();
  const forbiddenSubjects = ["no text", "clocks", "weather", "labels", "controls", "icons", "provider branding", "photos", "faces", "private content", "logos", "trademarks", "characters", "franchise imagery"];
  if (!negativeLine || forbiddenSubjects.some((subject) => !negativeLine.includes(subject))) fail("Prompt record requires the complete negative constraint set.");
  return { ...metadata, requestedLayers, referenceIds, sourceFilenames, sourceHashes, body };
}

const PROOF_MATRIX_COUNTS = Object.freeze({
  "open-house": Object.freeze({ primary: 30, supplemental: 2, total: 32 }),
  "gallery-two": Object.freeze({ primary: 1, supplemental: 0, total: 1 }),
  colorful: Object.freeze({ primary: 30, supplemental: 2, total: 32 }),
  techno: Object.freeze({ primary: 30, supplemental: 3, total: 33 }),
  "deep-space": Object.freeze({ primary: 1, supplemental: 0, total: 1 }),
  "deep-sea": Object.freeze({ primary: 1, supplemental: 0, total: 1 }),
  fantasy: Object.freeze({ primary: 1, supplemental: 0, total: 1 }),
  nature: Object.freeze({ primary: 1, supplemental: 0, total: 1 }),
  "signal-lattice": Object.freeze({ primary: 1, supplemental: 0, total: 1 }),
  bathysphere: Object.freeze({ primary: 1, supplemental: 0, total: 1 }),
  "moonlit-archive": Object.freeze({ primary: 1, supplemental: 0, total: 1 }),
  "living-canopy": Object.freeze({ primary: 1, supplemental: 0, total: 1 }),
  "living-canopy-cinematic": Object.freeze({ primary: 1, supplemental: 0, total: 1 }),
  "aurora-falls-cinematic": Object.freeze({ primary: 1, supplemental: 0, total: 1 })
});

function oneReviewField(text, pattern, label) {
  const matches = [...text.matchAll(pattern)];
  if (matches.length !== 1) fail(`Proof review must contain exactly one ${label}.`);
  return matches[0][1];
}

export function validateProofReviewRecord(text, authority) {
  if (typeof text !== "string" || Buffer.byteLength(text, "utf8") > 65_536 || !text.startsWith("# ")) fail("Proof review must be bounded Markdown with a heading.");
  if (!isRecord(authority) || !PROOF_MATRIX_COUNTS[authority.themeId] || !/^[a-f0-9]{64}$/.test(authority.referenceSha256) || !/^[a-f0-9]{64}$/.test(authority.comparisonSha256)) fail("Proof review authority is invalid.");
  const status = oneReviewField(text, /^Status: ([^.\r\n]+)\.$/gm, "status");
  const themeId = oneReviewField(text, /^- Theme ID: `([^`]+)`$/gm, "theme ID");
  const referenceSha256 = oneReviewField(text, /^- Reference SHA-256: `([a-f0-9]{64})`$/gm, "reference hash");
  const profile = oneReviewField(text, /^- Qualification build profile: `([^`]+)`$/gm, "qualification profile");
  const fullBuildInputSha256 = oneReviewField(text, /^- Full build input SHA-256: `([a-f0-9]{64})`$/gm, "full build identity");
  const bundleSha256 = oneReviewField(text, /^- Bundle SHA-256: `([a-f0-9]{64})`$/gm, "bundle identity");
  const qualifiedAssetManifestSha256 = oneReviewField(text, /^- Qualified asset manifest SHA-256: `([a-f0-9]{64})`$/gm, "qualified asset manifest identity");
  const authenticatedEvidenceSha256 = oneReviewField(text, /^- Authenticated capture evidence SHA-256: `([a-f0-9]{64})`$/gm, "authenticated capture evidence identity");
  const evidenceCoverage = oneReviewField(text, /^- Integrated evidence coverage: `([^`]+)`$/gm, "integrated evidence coverage");
  const primaryFrames = Number(oneReviewField(text, /^- Primary raw frame count: `([0-9]+)`$/gm, "primary raw frame count"));
  const supplementalFrames = Number(oneReviewField(text, /^- Supplemental raw frame count: `([0-9]+)`$/gm, "supplemental raw frame count"));
  const totalFrames = Number(oneReviewField(text, /^- Total raw frame count: `([0-9]+)`$/gm, "total raw frame count"));
  const comparisonSha256 = oneReviewField(text, /^- Comparison SHA-256: `([a-f0-9]{64})`$/gm, "comparison hash");
  const masterVerdict = oneReviewField(text, /^Master verdict: ([A-Z]+)\.$/gm, "master verdict");
  const unresolvedFindings = oneReviewField(text, /^Unresolved findings: ([^.\r\n]+)\.$/gm, "unresolved findings statement");
  const expectedCounts = PROOF_MATRIX_COUNTS[authority.themeId];
  if (status !== "accepted" || masterVerdict !== "READY") fail("Strict review promotion requires an accepted, authenticated integrated UI evidence record.");
  if (themeId !== authority.themeId) fail("Proof review theme does not match its code-owned authority.");
  if (referenceSha256 !== authority.referenceSha256 || comparisonSha256 !== authority.comparisonSha256) fail("Proof review reference or comparison hash does not match exact bytes.");
  if (profile !== "qualification" || fullBuildInputSha256.length !== 64 || bundleSha256.length !== 64) fail("Proof review qualification build identity is invalid.");
  if ([fullBuildInputSha256, bundleSha256, qualifiedAssetManifestSha256, authenticatedEvidenceSha256].some((hash) => /^0{64}$/.test(hash))) fail("Proof review qualification identities and authenticated evidence must be nonzero.");
  if (authority.assetManifestSha256 !== undefined && qualifiedAssetManifestSha256 !== authority.assetManifestSha256) fail("Proof review is not bound to the current qualified asset manifest.");
  if (authority.qualificationFullBuildInputSha256 !== undefined && fullBuildInputSha256 !== authority.qualificationFullBuildInputSha256) fail("Proof review full build identity does not match the current qualification build.");
  if (authority.qualificationBundleSha256 !== undefined && bundleSha256 !== authority.qualificationBundleSha256) fail("Proof review bundle identity does not match the current qualification build.");
  if (evidenceCoverage !== "layout,motion,display-scale-100,display-scale-125,display-scale-150") fail("Proof review requires authenticated integrated layout, motion, and 100/125/150 scale evidence.");
  if (primaryFrames !== expectedCounts.primary || supplementalFrames !== expectedCounts.supplemental || totalFrames !== expectedCounts.total || primaryFrames + supplementalFrames !== totalFrames) fail("Proof review matrix counts are not exact.");
  if (primaryFrames < 3) fail("Proof review requires authenticated integrated UI evidence across all display scales.");
  if (unresolvedFindings !== "none") fail("Proof review has unresolved findings.");
  return { status, themeId, referenceSha256, profile, fullBuildInputSha256, bundleSha256, qualifiedAssetManifestSha256, authenticatedEvidenceSha256, evidenceCoverage, primaryFrames, supplementalFrames, totalFrames, comparisonSha256, masterVerdict, unresolvedFindings };
}

const SOURCE_MAP_COLUMNS = Object.freeze([
  "Runtime asset ID", "Runtime path", "Runtime SHA-256", "Theme ID", "Layer role", "Prompt ID", "Prompt SHA-256",
  "Reference IDs", "Reference SHA-256 values", "Generation input ID", "Generation input SHA-256", "Generation method", "Project ownership", "Project-internal license", "Source and licensing state", "Integrated visual state"
]);

function markdownCells(line) {
  return line.slice(1, -1).split("|").map((cell) => cell.trim().replace(/^`|`$/g, ""));
}

export function validateSourceMapDocument(markdown, { manifest, prompts, references, generationInputs = new Map() }) {
  const errors = [];
  try {
    if (typeof markdown !== "string" || Buffer.byteLength(markdown, "utf8") > 1_048_576) fail("Source map must be bounded text.");
    if (!isRecord(manifest) || !Array.isArray(manifest.assets) || !(prompts instanceof Map) || !(references instanceof Map)) fail("Source map authorities are invalid.");
    // Concept provenance is frozen in CONCEPT_ART_AUTHORITY and the approved spec.
    // The historical proof source map must never imply their integrated acceptance.
    manifest = { ...manifest, assets: manifest.assets.filter((asset) => !isConceptTheme(asset.themeId)) };
    const lines = markdown.replace(/\r\n/g, "\n").split("\n");
    const section = lines.indexOf("## Proof runtime assets");
    if (section < 0) fail("Source map is missing the proof runtime asset section.");
    const headerIndex = lines.findIndex((line, index) => index > section && line.startsWith("| Runtime asset ID |"));
    if (headerIndex < 0 || markdownCells(lines[headerIndex]).join("\u0000") !== SOURCE_MAP_COLUMNS.join("\u0000")) fail("Source map columns are not exact.");
    const separator = markdownCells(lines[headerIndex + 1] ?? "");
    if (separator.length !== SOURCE_MAP_COLUMNS.length || separator.some((cell) => cell !== "---")) fail("Source map separator is invalid.");
    const rows = [];
    for (let index = headerIndex + 2; index < lines.length && lines[index].startsWith("|"); index += 1) {
      const cells = markdownCells(lines[index]);
      if (cells.length !== SOURCE_MAP_COLUMNS.length) fail("Source map row width is invalid.");
      rows.push(cells);
    }
    const manifestById = new Map(manifest.assets.map((asset) => [asset.id, asset]));
    const seen = new Set();
    for (const cells of rows) {
      const [id, path, sha, themeId, role, promptId, promptSha, referenceIdsText, referenceHashesText, generationInputId, generationInputSha256, generationMethod, ownership, license, sourceAndLicensingState, integratedVisualState] = cells;
      if (seen.has(id)) fail(`Duplicate source mapping: ${id}`);
      seen.add(id);
      const asset = manifestById.get(id);
      if (!asset) fail(`Source map contains orphan asset: ${id}`);
      validatePortablePath(path);
      if (path !== asset.relativePath || sha !== asset.sha256 || themeId !== asset.themeId || role !== asset.role || generationMethod !== asset.generationMethod || ownership !== asset.ownership || license !== asset.license || sourceAndLicensingState !== "source-approved" || !["integrated-pending", "integrated-accepted"].includes(integratedVisualState)) fail(`Source map does not match manifest asset: ${id}`);
      const prompt = prompts.get(promptId);
      if (!prompt || prompt.themeId !== themeId || prompt.sha256 !== promptSha || !/^[a-f0-9]{64}$/.test(promptSha)) fail(`Source map prompt authority mismatch: ${id}`);
      const hasNoExternalReference = referenceIdsText === "not-applicable" && referenceHashesText === "not-applicable" && prompt.referenceIds.length === 0 && prompt.sourceHashes.length === 0;
      const referenceIds = hasNoExternalReference ? [] : referenceIdsText.split(",").map((value) => value.trim()).filter(Boolean);
      const referenceHashes = hasNoExternalReference ? [] : referenceHashesText.split(",").map((value) => value.trim()).filter(Boolean);
      if ((!hasNoExternalReference && referenceIds.length === 0) || referenceIds.length !== referenceHashes.length) fail(`Source map reference columns do not align: ${id}`);
      for (let index = 0; index < referenceIds.length; index += 1) {
        const reference = references.get(referenceIds[index]);
        if (!reference || reference.status !== "active" || reference.sha256 !== referenceHashes[index] || !prompt.referenceIds.includes(referenceIds[index]) || !prompt.sourceHashes.includes(referenceHashes[index])) fail(`Source map reference authority mismatch: ${id}`);
        if (referenceHashes[index] === sha) fail(`Runtime asset must not reuse reference bytes: ${id}`);
      }
      const expectedInputId = generationInputIdForAsset(asset);
      if (!expectedInputId) {
        if (generationInputId !== "not-applicable" || generationInputSha256 !== "not-applicable") fail(`Source map generation input must be not-applicable: ${id}`);
      } else {
        const input = generationInputs.get(generationInputId);
        if (generationInputId !== expectedInputId || !input || input.sha256 !== generationInputSha256) fail(`Source map generation input authority mismatch: ${id}`);
      }
    }
    for (const asset of manifest.assets) if (!seen.has(asset.id)) fail(`Source map is missing runtime asset: ${asset.id}`);
    if (rows.length !== manifest.assets.length) fail("Source map must map every runtime asset exactly once.");
  } catch (error) {
    errors.push(String(error.message ?? error));
  }
  return { success: errors.length === 0, errors };
}

export function validateAssetFacts(manifest, facts) {
  const errors = [];
  if (!(facts instanceof Map)) return { success: false, errors: ["Image facts must be a Map."] };
  const declaredPaths = new Set(manifest.assets.map((asset) => asset.relativePath));
  for (const asset of manifest.assets) {
    const fact = facts.get(asset.relativePath);
    if (!fact) { errors.push(`Missing image facts: ${asset.relativePath}`); continue; }
    for (const key of ["format", "width", "height", "compressedBytes", "decodedBytes", "sha256", "hasTransparency", "alphaMin", "alphaMax"]) {
      if (fact[key] !== asset[key]) errors.push(`Image fact mismatch for ${asset.relativePath}: ${key}`);
    }
    if (fact.frameCount !== 1) errors.push(`Animated or multipage image: ${asset.relativePath}`);
    if (fact.orientation !== undefined && fact.orientation !== null && fact.orientation !== 1) errors.push(`Unsupported EXIF orientation: ${asset.relativePath}`);
    if (fact.colorSpace !== "srgb") errors.push(`Unsupported image profile: ${asset.relativePath}`);
    if (fact.truncated) errors.push(`Truncated image: ${asset.relativePath}`);
    if (fact.trailingCorruption) errors.push(`Trailing image corruption: ${asset.relativePath}`);
  }
  for (const path of facts.keys()) if (!declaredPaths.has(path)) errors.push(`Unexpected image facts: ${path}`);
  return { success: errors.length === 0, errors };
}

export const THEME_ASSET_LIMITS = Object.freeze({
  baseBytes: 1_572_864,
  foregroundOrFrameBytes: 768_000,
  // Six additional scene plates increase installed disk art only; residency limits stay fixed.
  totalCompressedBytes: 41_943_040,
  activeDecodedBytes: 67_108_864,
  switchDecodedBytes: 134_217_728,
  maxInputPixels: 16_777_216
});

export function validateThemeBudgets(manifest) {
  const errors = [];
  let totalCompressed = 0;
  const decodedByTheme = new Map();
  for (const asset of manifest.assets) {
    totalCompressed += asset.compressedBytes;
    decodedByTheme.set(asset.themeId, (decodedByTheme.get(asset.themeId) ?? 0) + asset.decodedBytes);
    if (!Number.isSafeInteger(totalCompressed) || !Number.isSafeInteger(decodedByTheme.get(asset.themeId))) errors.push("Theme budget arithmetic overflowed.");
    if (asset.role === "basePlate" && asset.compressedBytes > THEME_ASSET_LIMITS.baseBytes) errors.push(`Base plate exceeds compressed budget: ${asset.id}`);
    if ((asset.role === "foreground" || asset.role === "frame") && asset.compressedBytes > THEME_ASSET_LIMITS.foregroundOrFrameBytes) errors.push(`${asset.role} exceeds compressed budget: ${asset.id}`);
    if (asset.width * asset.height > THEME_ASSET_LIMITS.maxInputPixels) errors.push(`Asset exceeds input pixel limit: ${asset.id}`);
  }
  if (totalCompressed > THEME_ASSET_LIMITS.totalCompressedBytes) errors.push("Runtime art exceeds total compressed budget.");
  for (const [theme, bytes] of decodedByTheme) if (bytes > THEME_ASSET_LIMITS.activeDecodedBytes) errors.push(`Theme exceeds active decoded budget: ${theme}`);
  const largest = [...decodedByTheme.values()].sort((left, right) => right - left).slice(0, 2);
  if (largest.reduce((sum, value) => sum + value, 0) > THEME_ASSET_LIMITS.switchDecodedBytes) errors.push("Installed theme pair exceeds switch decoded budget.");
  return { success: errors.length === 0, errors };
}

export function parseValidateThemeAssetsArgs(argv) {
  if (!Array.isArray(argv) || argv.some((value) => typeof value !== "string")) throw new Error("Arguments must be strings.");
  const parsed = { manifestPath: PRODUCTION_MANIFEST_PATH, theme: null, proofReviewPolicy: "required" };
  const seen = new Set();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    if (flag.includes("\0") || argv[index + 1]?.includes("\0")) throw new Error("NUL is not allowed in arguments.");
    if (!flag.startsWith("--")) throw new Error("Unexpected positional argument.");
    if (flag.includes("=")) throw new Error(`Unknown argument: ${flag}`);
    if (flag !== "--manifest" && flag !== "--theme" && flag !== "--proof-review-policy") throw new Error(`Unknown argument: ${flag}`);
    if (seen.has(flag)) throw new Error(`Duplicate argument: ${flag}`);
    const value = argv[index + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`Missing value for ${flag}.`);
    seen.add(flag);
    if (flag === "--manifest") {
      if (value !== PRODUCTION_MANIFEST_PATH) throw new Error("Use the code-owned production manifest path.");
    } else if (flag === "--theme") {
      if (!REGISTERED_THEME_IDS.includes(value)) throw new Error("Theme must be a registered theme ID.");
      parsed.theme = value;
    } else {
      if (value !== "defer") throw new Error("The proof review policy must be defer when specified.");
      parsed.proofReviewPolicy = value;
    }
  }
  return parsed;
}

const COMPOSITION_PATH = "src/renderer/assets/themes/composition.json";
const SOURCE_MANIFEST_PATH = "docs/theme-art/references/SOURCE_MANIFEST.json";
const REFERENCE_CHECKSUMS_PATH = "docs/theme-art/references/SHA256SUMS.txt";
export const SOURCE_INPUT_MANIFEST_PATH = "docs/theme-art/source-inputs/SOURCE_INPUT_MANIFEST.json";
const QUALIFICATION_BUILD_MANIFEST_PATH = "dist-qualification/build-manifest.json";
const SOURCE_MAP_PATH = "docs/theme-art/ASSET_SOURCE_MAP.md";
const THEMES_ROOT = "src/renderer/assets/themes";
const SCRIPT_PROJECT_ROOT = resolve(import.meta.dirname ?? dirname(fileURLToPath(import.meta.url)), "..");
const PROOF_THEME_IDS = REGISTERED_THEME_IDS;
const FIXED_CONTROL_PATHS = new Set([
  PRODUCTION_MANIFEST_PATH, COMPOSITION_PATH, SOURCE_MANIFEST_PATH, REFERENCE_CHECKSUMS_PATH, SOURCE_INPUT_MANIFEST_PATH, QUALIFICATION_BUILD_MANIFEST_PATH, SOURCE_MAP_PATH,
  ...PROOF_THEME_IDS.map((themeId) => `docs/theme-art/reviews/${themeId}/SHA256SUMS.txt`)
]);

export const EXPECTED_REFERENCES = Object.freeze([
  ["ref-gallery-approved-composition-v1", "approved-gallery-home-dashboard.jpg", "approved-gallery-home-dashboard.jpg", "1d84bf60b534d02e3672290a62fdcc9ac5535b168d43065d7cdd681a565c339f", 78145, 720, 1280, "active"],
  ["ref-prism-approved-composition-v1", "approved-prism-editorial-daybook.jpg", "approved-prism-editorial-daybook.jpg", "47e5d38a26ee649d301568eddafa6f22e5e3b0f6c71620628abc0b1b77b1088a", 83717, 720, 1280, "active"],
  ["ref-starfall-approved-composition-v1", "approved-starfall-command-center.jpg", "approved-starfall-command-center.jpg", "05e55eadece00038d080e2ea2573784848621afb49b918a05cb624f9fca57928", 90031, 720, 1280, "active"],
  ["ref-gallery-cinematic-v1", "cinematic-open-house.png", "cinematic-seven-open-house.png", "81ca1921a7716868a57e08d9bcd7e233136ace6018f2a81364e97b6f6b83139e", 184089, 704, 903, "active"],
  ["ref-prism-cinematic-v1", "cinematic-colorful.png", "cinematic-seven-colorful.png", "239844d9c8c5e3338da90caba730ac31fe69aec501c2f93df91d2a4a77691004", 157743, 704, 903, "active"],
  ["ref-neon-forge-cinematic-v1", "cinematic-techno.png", "cinematic-seven-techno.png", "50054250e0b5cc818c771213f001f6b6adcc69b6f08345245c1d955c0ff6f063", 375718, 704, 903, "active"],
  ["ref-starfall-cinematic-v1", "cinematic-deep-space.png", "cinematic-seven-deep-space.png", "77f2b011bb3341a453fc3014dafc08f52b0d90c034f92afb19bd236ae9fa323a", 367104, 704, 903, "active"],
  ["ref-abyssal-kingdom-cinematic-v1", "cinematic-deep-sea.png", "cinematic-seven-deep-sea.png", "d008bff0ab26264fe9d3db30a9371bfbbc1690e99ffcad2ead9f7de3e2d13687", 420200, 704, 903, "active"],
  ["ref-skykeep-cinematic-v1", "cinematic-fantasy.png", "cinematic-seven-fantasy.png", "93274db927ffdb93d21a960d8ff528919a25e5f6506520024b4d385954178249", 458732, 704, 903, "active"],
  ["ref-wildheart-cinematic-v1", "cinematic-nature.png", "cinematic-seven-nature.png", "51a2ecd2faa63dbf786ae1d3cb9540c0c86c0eb77a549946508eee7abb70d819", 446138, 704, 903, "active"],
  ["ref-signal-lattice-illustrated-v1", "illustrated-techno.png", "immersive-v2/techno.png", "03472463062808f60d70191c227d3a43b5ccd941a9a7434c054db6921bf65112", 357297, 660, 1175, "active"],
  ["ref-bathysphere-illustrated-v1", "illustrated-nautical.png", "immersive-v2/nautical.png", "a916bed6bfa610b3b99e1b48e764d21262c5d0e67b10bb60fbc646a644b9b143", 259586, 660, 1175, "active"],
  ["ref-moonlit-archive-illustrated-v1", "illustrated-fantasy.png", "immersive-v2/fantasy.png", "b2c11e7c895063cc4ce92468547890a8884e79997ccb05fadd2040a0d99d5b26", 319397, 660, 1175, "active"],
  ["ref-living-canopy-illustrated-v1", "illustrated-nature.png", "immersive-v2/nature.png", "fc0572c58665e975719a7d1f2e68858752146c37825aef6a2da62f0aa9d3a187", 394833, 660, 1175, "active"]
].map(([referenceId, filename, sourceRelativePath, sha256, bytes, width, height, status]) => Object.freeze({
  referenceId, repositoryPath: `docs/theme-art/references/${filename}`, sourceRelativePath, sha256, bytes, width, height, status
})));

// Newly approved ImageGen concepts are a separate corpus, not retroactively
// assigned to the historical Visualize provenance in SOURCE_MANIFEST.json.
export const APPROVED_CONCEPT_REFERENCES = Object.freeze([
  ["solstice", "967da381dec3323f953fccd00f3c2f032962fa75392fae432326c7bd0dce61ae", 2215743],
  ["orbital", "1f193f9eaabd37043e0d9bcbe753e147f2a51eef41f2bc476db866b8850f1b2a", 1810146],
  ["studio", "1685736a04df0b80c51845eb6ac16785874ec61a4a1b0aae9501347fccf063f1", 2365278],
  ["voltage", "0060fb8eb9156dc424ca8daf53aa61945d6077a3232b4dceeb95ef513caf68eb", 1985545],
  ["stillwater", "e8d7cf7bf3b0ef9bf6c51e5c51c443598945693bf55c8d7d9bab4e2cd90891b3", 2493444],
  ["playhouse", "5b59d1dc3d0c30034b47b5a61498d0800144fe9ca2333b413ea44e980870fab5", 2434244]
].map(([themeId, sha256, bytes]) => Object.freeze({ themeId, repositoryPath: `docs/theme-art/references/concepts/${themeId}-approved.png`, sha256, bytes, width: themeId === "stillwater" ? 949 : 948, height: themeId === "stillwater" ? 1658 : 1659 })));

export const EXPECTED_GENERATION_INPUTS = Object.freeze([
  ["source-aurora-falls-environment-v1", "aurora-falls-v1/source.png", "78f34df9bc4e3d4b8f3174acee3616bc60f01a1aa184ec07c176b94a39cbbbbf", 2541210, "png", "walltouch-generation-input/aurora-falls-environment/v1"],
  ["source-bathysphere-environment-v2", "bathysphere-v2/environment.png", "76561e9dc51b4f343257735c5a13c71bf6350649ab6b6478a5618793d9820eb2", 2332697, "png", "walltouch-generation-input/bathysphere-environment/v2"],
  ["source-bathysphere-jellyfish-v2", "bathysphere-v2/jellyfish.png", "24fb350e49a536f2f189ee23f344812e50c5174370dbab55bf25eefab60d1db6", 1349188, "png", "walltouch-generation-input/bathysphere-jellyfish/v2"],
  ["source-moonlit-archive-environment-v2", "moonlit-archive-v2/environment.png", "169387dea87fcd69bdbc97ff5040b00266ab8a9ba1eca531b6ccab9e89563c58", 1975054, "png", "walltouch-generation-input/moonlit-archive-environment/v2"],
  ["source-moonlit-archive-astrolabe-v2", "moonlit-archive-v2/astrolabe.png", "a862f97bcddf4db66e1c8ee0e05adaa07cdb5663db40c200222d1133a2f25217", 1830064, "png", "walltouch-generation-input/moonlit-archive-astrolabe/v2"],
  ["source-moonlit-archive-page-v2", "moonlit-archive-v2/page.png", "96dc521b2ee3dd643d65425ecefc3539410f7ec69403e3cffd4e2dfa13c17cab", 1143818, "png", "walltouch-generation-input/moonlit-archive-page/v2"],
  ["source-starfall-wallpaper-v1", "starfall-wallpaper.png", "4db89fb85bef1ce45a102cae778e334f0dae6597d6f42b8a703a49f1affd888c", 2468862, "png", "walltouch-generation-input/starfall/v1"],
  ["source-abyssal-wallpaper-v1", "abyssal-wallpaper.jpg", "5be21b8be7c6b996b54a49a505ec4553a869405d15fd148a4ba40ae1f88c539e", 170667, "jpg", "walltouch-generation-input/abyssal/v1"],
  ["source-skykeep-wallpaper-v1", "skykeep-wallpaper.png", "3d37d9c6ff6473794595aee1db50627b77a89fdfd8e81db9454373c6b5d7fabd", 2812905, "png", "walltouch-generation-input/skykeep/v1"],
  ["source-wildheart-wallpaper-v1", "wildheart-wallpaper.png", "362af0438aef5af0b8f0d71244486efa3a6a2e38962c738094382d4d5a040233", 2918394, "png", "walltouch-generation-input/wildheart/v1"],
  ["source-immersive-worlds-scene-v1", "immersive-worlds-scene.html", "fd09e04bc0fc3f5fa32df2d29814c7d9b28c9fbe2e6ba1afbb2c4866fecce2d8", 48708, "html", "walltouch-generation-input/immersive-worlds/v1"],
  ["source-living-canopy-environment-v2", "living-canopy-v2/environment.png", "1e93c9cefa89be33bee31f3efde3ac709d21ae9caac7e068ccdb92e27b3033b2", 2381406, "png", "walltouch-generation-input/living-canopy-environment/v2"],
  ["source-living-canopy-foliage-v2", "living-canopy-v2/foliage.png", "fa4319a27597bc510d1cfb21697046abe1c67cd1879097c2ec0b0152f9a77a64", 1595905, "png", "walltouch-generation-input/living-canopy-foliage/v2"]
].map(([inputId, relativePath, sha256, bytes, format, acquisitionIdentity]) => Object.freeze({
  inputId, repositoryPath: `docs/theme-art/source-inputs/${relativePath}`, sha256, bytes, format, acquisitionIdentity
})));

const SOURCE_INPUT_KEYS = new Set(["inputId", "repositoryPath", "sha256", "bytes", "format", "acquisitionIdentity"]);
export function validateSourceInputManifest(candidate, expectedInputs = EXPECTED_GENERATION_INPUTS) {
  if (!isRecord(candidate) || candidate.schemaVersion !== 1 || !Array.isArray(candidate.inputs) || candidate.inputs.length !== expectedInputs.length) fail("Generation source corpus manifest is invalid.");
  const expectedById = new Map(expectedInputs.map((record) => [record.inputId, record]));
  if (expectedById.size !== expectedInputs.length) fail("Generation source corpus authority contains duplicate inputs.");
  const seenPaths = new Set();
  for (const record of candidate.inputs) {
    exactKeys(record, SOURCE_INPUT_KEYS, "Generation source input");
    const expected = expectedById.get(record.inputId);
    if (!expected) fail(`Unknown generation source input: ${record.inputId}`);
    validatePortablePath(record.repositoryPath);
    if (!record.repositoryPath.startsWith("docs/theme-art/source-inputs/") || seenPaths.has(record.repositoryPath)) fail("Generation source input must use a unique project-relative corpus path.");
    seenPaths.add(record.repositoryPath);
    if (!/^[a-f0-9]{64}$/.test(record.sha256) || !Number.isSafeInteger(record.bytes) || record.bytes <= 0 || !["png", "jpg", "html"].includes(record.format) || !/^walltouch-generation-input\/[a-z0-9-]+\/v[0-9]+$/.test(record.acquisitionIdentity)) fail("Generation source input facts are invalid.");
    for (const key of SOURCE_INPUT_KEYS) if (record[key] !== expected[key]) fail(`Generation source input does not match frozen authority: ${record.inputId}`);
  }
  return candidate.inputs;
}

function parseJson(bytes, label) {
  try { return JSON.parse(bytes.toString("utf8")); } catch { fail(`${label} is not valid UTF-8 JSON.`); }
}

function sha256(bytes) { return createHash("sha256").update(bytes).digest("hex"); }

function inspectPngReference(bytes) {
  const signature = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
  if (bytes.length < 24 || !bytes.subarray(0, 16).equals(signature)) fail("Reference file is not a PNG with a leading IHDR.");
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

function inspectJpegReference(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) fail("Reference file is not a JPEG.");
  let offset = 2;
  const startOfFrameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  while (offset < bytes.length) {
    while (offset < bytes.length && bytes[offset] === 0xff) offset += 1;
    if (offset >= bytes.length) break;
    const marker = bytes[offset];
    offset += 1;
    if (marker === 0x00 || marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) continue;
    if (offset + 2 > bytes.length) fail("Reference JPEG segment is truncated.");
    const segmentLength = bytes.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > bytes.length) fail("Reference JPEG segment is truncated.");
    if (startOfFrameMarkers.has(marker)) {
      if (segmentLength < 7) fail("Reference JPEG dimensions are truncated.");
      return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
    }
    offset += segmentLength;
  }
  fail("Reference JPEG dimensions are unavailable.");
}

function inspectReferenceImage(bytes, format) {
  return format === "png" ? inspectPngReference(bytes) : inspectJpegReference(bytes);
}

function validateImageContainer(bytes, format) {
  if (format === "png") {
    inspectPngReference(bytes);
    return;
  }
  if (format === "webp") {
    if (bytes.length < 12 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP") fail("WebP magic bytes are invalid.");
    if (bytes.readUInt32LE(4) + 8 !== bytes.length) fail("WebP container has truncation or trailing bytes.");
    return;
  }
  if (bytes.length < 16 || bytes.toString("ascii", 4, 8) !== "ftyp") fail("AVIF magic bytes are invalid.");
  const brands = bytes.toString("ascii", 8, Math.min(bytes.length, 32));
  if (!brands.includes("avif") && !brands.includes("avis")) fail("AVIF brand is invalid.");
  let offset = 0;
  while (offset < bytes.length) {
    if (bytes.length - offset < 8) fail("AVIF has trailing container bytes.");
    let size = bytes.readUInt32BE(offset);
    let header = 8;
    if (size === 1) {
      if (bytes.length - offset < 16) fail("AVIF extended box is truncated.");
      const extended = bytes.readBigUInt64BE(offset + 8);
      if (extended > BigInt(Number.MAX_SAFE_INTEGER)) fail("AVIF box size is unsafe.");
      size = Number(extended); header = 16;
    } else if (size === 0) size = bytes.length - offset;
    if (size < header || offset + size > bytes.length) fail("AVIF box is truncated.");
    offset += size;
  }
  if (offset !== bytes.length) fail("AVIF has trailing container bytes.");
}

export async function inspectImageWithSharp(bytes, asset) {
  validateImageContainer(bytes, asset.format);
  let sharp;
  try { ({ default: sharp } = await import("sharp")); } catch { fail("Image decoder unavailable: install sharp for theme validation."); }
  sharp.cache(false); sharp.concurrency(1);
  const input = sharp(bytes, { animated: false, failOn: "error", limitInputPixels: THEME_ASSET_LIMITS.maxInputPixels, sequentialRead: true });
  const metadata = await input.metadata();
  const frameCount = metadata.pages ?? 1;
  const colorSpace = metadata.space === "srgb" ? "srgb" : metadata.space;
  const stats = await input.toColorspace("srgb").ensureAlpha().stats();
  const alpha = metadata.hasAlpha ? stats.channels.at(-1) : { min: 255, max: 255 };
  return {
    format: metadata.format, width: metadata.width, height: metadata.height, frameCount, orientation: metadata.orientation,
    colorSpace, hasTransparency: Boolean(metadata.hasAlpha && alpha.min < 255), alphaMin: alpha.min / 255, alphaMax: alpha.max / 255,
    truncated: false, trailingCorruption: false
  };
}

async function listThemeFiles(projectRoot, io = nodeFileSystemAdapter) {
  const root = resolve(projectRoot, ...THEMES_ROOT.split("/"));
  const files = [];
  async function walk(directory, prefix) {
    const entries = await io.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolutePath = join(directory, entry.name);
      const stats = await io.lstat(absolutePath);
      if (stats.isSymbolicLink?.() || stats.isReparsePoint === true) fail(`Theme tree contains a symlink or reparse point: ${relativePath}`);
      if (stats.isDirectory?.()) await walk(absolutePath, relativePath);
      else if (stats.isFile?.() && relativePath !== "manifest.json" && relativePath !== "composition.json") files.push(relativePath);
      else if (!stats.isFile?.()) fail(`Theme tree contains a non-regular entry: ${relativePath}`);
    }
  }
  await walk(root, "");
  return files.sort();
}

async function listClosedDirectory(projectRoot, rootRelative, recursive, io = nodeFileSystemAdapter) {
  const root = resolve(projectRoot, ...rootRelative.split("/"));
  const files = [];
  async function walk(directory, prefix) {
    const entries = await io.readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const absolutePath = join(directory, entry.name);
      const stats = await io.lstat(absolutePath);
      if (stats.isSymbolicLink?.() || stats.isReparsePoint === true) fail(`${rootRelative} contains a symlink or reparse point: ${relativePath}`);
      if (stats.isDirectory?.()) {
        if (recursive instanceof Set ? !recursive.has(relativePath) : !recursive) fail(`${rootRelative} contains an unexpected directory: ${relativePath}`);
        await walk(absolutePath, relativePath);
      } else if (stats.isFile?.()) files.push(relativePath);
      else fail(`${rootRelative} contains a non-regular entry: ${relativePath}`);
    }
  }
  await walk(root, "");
  return files.sort();
}

function fixedPathValidator(path) {
  if (!FIXED_CONTROL_PATHS.has(path)) fail("Only a fixed code-owned control path may bypass portable asset spelling.");
}

function createProductionIo(projectRoot = SCRIPT_PROJECT_ROOT) {
  return {
    readFile: (path, maxBytes) => FIXED_CONTROL_PATHS.has(path)
      ? readBoundedRegularFileInternal(projectRoot, path, maxBytes, nodeFileSystemAdapter, fixedPathValidator)
      : readBoundedRegularFile(projectRoot, path, maxBytes),
    listThemeFiles: () => listThemeFiles(projectRoot),
    listPromptFiles: () => listClosedDirectory(projectRoot, "docs/theme-art/prompts", false),
    listReferenceFiles: () => listClosedDirectory(projectRoot, "docs/theme-art/references", new Set(["concepts"])),
    listSourceInputFiles: () => listClosedDirectory(projectRoot, "docs/theme-art/source-inputs", true),
    listReviewFiles: () => listClosedDirectory(projectRoot, "docs/theme-art/reviews", true),
    inspectImage: inspectImageWithSharp
  };
}

export async function validateThemeAssets(options = {}, injectedIo) {
  const io = injectedIo ?? createProductionIo();
  const expectedReferences = options.expectedReferences ?? EXPECTED_REFERENCES;
  const expectedGenerationInputs = options.expectedGenerationInputs ?? EXPECTED_GENERATION_INPUTS;
  const promptThemeIds = options.promptThemeIds ?? REGISTERED_THEME_IDS.filter((id) => !isConceptTheme(id));
  const requiredThemeIds = options.requiredThemeIds ?? PROOF_THEME_IDS;
  const errors = [];
  try {
    if (options.manifestPath !== undefined && options.manifestPath !== PRODUCTION_MANIFEST_PATH) fail("Use the code-owned production manifest path.");
    if (options.theme !== undefined && options.theme !== null && !REGISTERED_THEME_IDS.includes(options.theme)) fail("Theme must be a registered theme ID.");
    const proofReviewPolicy = options.proofReviewPolicy ?? "required";
    if (proofReviewPolicy !== "required" && proofReviewPolicy !== "defer") fail("Proof review policy is invalid.");
    if (!io || ["readFile", "listThemeFiles", "listPromptFiles", "listReferenceFiles", "listSourceInputFiles", "listReviewFiles", "inspectImage"].some((key) => typeof io[key] !== "function")) fail("Validator adapters are incomplete.");
    const manifestBytes = await io.readFile(PRODUCTION_MANIFEST_PATH, 1_048_576);
    const manifestCandidate = parseJson(manifestBytes, "Theme manifest");
    if (options.theme && Array.isArray(manifestCandidate?.assets) && !manifestCandidate.assets.some((asset) => asset?.themeId === options.theme)) fail(`Runtime assets are absent for requested theme: ${options.theme}`);
    const manifest = validateManifestDocument(manifestCandidate);
    for (const asset of manifest.assets.filter(asset => Object.hasOwn(CONCEPT_MATERIAL_ART_AUTHORITY, asset.id))) {
      if ((await io.readFile(asset.promptRecord, 65_536)).length === 0) fail(`Concept material prompt is missing: ${asset.id}`);
    }
    const composition = validateCompositionDocument(parseJson(await io.readFile(COMPOSITION_PATH, 1_048_576), "Theme composition"), manifest);
    const packages = validateThemePackageRequirements(manifest, requiredThemeIds);
    if (!packages.success) fail(packages.errors.join("; "));
    const pendingConceptIds = requiredThemeIds.filter(isConceptTheme);
    const conceptReferences = APPROVED_CONCEPT_REFERENCES.filter((record) => pendingConceptIds.includes(record.themeId));
    if (proofReviewPolicy === "required" && pendingConceptIds.length) fail(`Authenticated integrated qualification reviews are pending for: ${pendingConceptIds.join(", ")}.`);
    const reviewedThemeIds = requiredThemeIds.filter((id) => !isConceptTheme(id));
    if (pendingConceptIds.length) {
      const conceptSpec = await io.readFile("docs/superpowers/specs/2026-09-15-concept-themes.md", 65_536);
      if (conceptSpec.length === 0) fail("Approved concept generation specification is missing.");
      if (pendingConceptIds.some(id => ["voltage", "stillwater", "playhouse"].includes(id))) {
        const spec = await io.readFile("docs/superpowers/specs/2026-09-15-purpose-themes.md", 65_536);
        if (spec.length === 0) fail("Approved purpose theme specification is missing.");
        for (const theme of pendingConceptIds.filter(id => ["voltage", "stillwater", "playhouse"].includes(id))) {
          if ((await io.readFile(`docs/theme-art/prompts/${theme}-scene.md`, 65_536)).length === 0) fail(`Purpose theme prompt is missing: ${theme}`);
        }
      }
      for (const reference of conceptReferences) {
        const bytes = await io.readFile(reference.repositoryPath, reference.bytes);
        const dimensions = inspectPngReference(bytes);
        if (bytes.length !== reference.bytes || sha256(bytes) !== reference.sha256 || dimensions.width !== reference.width || dimensions.height !== reference.height) fail(`Approved concept reference bytes do not match frozen facts: ${reference.themeId}`);
      }
    }
    const budget = validateThemeBudgets(manifest);
    if (!budget.success) fail(budget.errors.join("; "));
    const referenceManifest = validateReferenceManifest(parseJson(await io.readFile(SOURCE_MANIFEST_PATH, 1_048_576), "Reference manifest"), expectedReferences);
    const generationInputs = validateSourceInputManifest(parseJson(await io.readFile(SOURCE_INPUT_MANIFEST_PATH, 1_048_576), "Generation source corpus manifest"), expectedGenerationInputs);
    const expectedSourceInputFiles = new Set(["SOURCE_INPUT_MANIFEST.json", ...generationInputs.map((record) => record.repositoryPath.replace("docs/theme-art/source-inputs/", ""))]);
    for (const world of Object.values(WORLD_THEME_ART)) {
      expectedSourceInputFiles.add(world.source.repositoryPath.replace('docs/theme-art/source-inputs/', ''));
      for (const fact of [world.source, world.reference]) {
        const bytes = await io.readFile(fact.repositoryPath, fact.bytes);
        if (bytes.length !== fact.bytes || sha256(bytes) !== fact.sha256) fail('World-theme source/reference bytes differ: ' + fact.repositoryPath);
      }
    }
    const generationNotes = new Set(["living-canopy-v2/GENERATION.md", "aurora-falls-v1/GENERATION.md"]);
    compareClosedFileSet("Generation source corpus", await io.listSourceInputFiles(), expectedSourceInputFiles, errors, new Set(["SOURCE_INPUT_MANIFEST.json", ...generationNotes]), generationNotes);
    if (errors.length) fail(errors.join("; "));
    for (const input of generationInputs) {
      const bytes = await io.readFile(input.repositoryPath, input.bytes);
      if (bytes.length !== input.bytes || sha256(bytes) !== input.sha256) fail(`Generation source bytes do not match frozen facts: ${input.inputId}`);
    }
    const checksums = validateReferenceChecksums((await io.readFile(REFERENCE_CHECKSUMS_PATH, 1_048_576)).toString("utf8"), expectedReferences);
    if (!checksums.success) fail(checksums.errors.join("; "));
    const references = new Map(referenceManifest.references.map((record) => [record.referenceId, record]));
    const qualificationBuild = proofReviewPolicy === "required"
      ? parseJson(await io.readFile(QUALIFICATION_BUILD_MANIFEST_PATH, 1_048_576), "Qualification build manifest")
      : null;
    if (qualificationBuild && (qualificationBuild.profile !== "qualification" || !/^[a-f0-9]{64}$/.test(qualificationBuild.fullBuildInputHash ?? "") || !/^[a-f0-9]{64}$/.test(qualificationBuild.bundleSha256 ?? ""))) fail("Qualification build manifest does not provide exact nonzero build identities.");
    const documentation = validateDocumentationClosure({
      promptFiles: await io.listPromptFiles(), referenceFiles: await io.listReferenceFiles(), reviewFiles: await io.listReviewFiles()
    }, { promptThemeIds, expectedReferences, requiredThemeIds: reviewedThemeIds, conceptReferences });
    if (!documentation.success) fail(documentation.errors.join("; "));
    for (const themeId of reviewedThemeIds) {
      const reviewPath = `docs/theme-art/reviews/${themeId}/review.md`;
      const comparisonPath = `docs/theme-art/reviews/${themeId}/comparison.png`;
      const reviewBytes = await io.readFile(reviewPath, 65_536);
      if (reviewBytes.length === 0) fail(`Proof-theme review record is empty: ${themeId}`);
      const comparisonBytes = await io.readFile(comparisonPath, 16_777_216);
      inspectPngReference(comparisonBytes);
      const reference = references.get(PROOF_REFERENCE_ID_BY_THEME[themeId]);
      const generatedProofInput = themeId === "aurora-falls-cinematic" ? generationInputs.find((input) => input.inputId === "source-aurora-falls-environment-v1") : null;
      if ((!reference || reference.status !== "active") && !generatedProofInput) fail(`Proof-theme reference authority is missing or inactive: ${themeId}`);
      if (proofReviewPolicy === "required") {
        validateProofReviewRecord(reviewBytes.toString("utf8"), {
          themeId,
          referenceSha256: reference?.sha256 ?? generatedProofInput.sha256,
          comparisonSha256: sha256(comparisonBytes),
          assetManifestSha256: sha256(manifestBytes),
          qualificationFullBuildInputSha256: qualificationBuild.fullBuildInputHash,
          qualificationBundleSha256: qualificationBuild.bundleSha256
        });
      }
      const reviewChecksums = validateProofReviewChecksums(
        (await io.readFile(`docs/theme-art/reviews/${themeId}/SHA256SUMS.txt`, 65_536)).toString("utf8"),
        [{ path: comparisonPath, sha256: sha256(comparisonBytes) }, { path: reviewPath, sha256: sha256(reviewBytes) }]
      );
      if (!reviewChecksums.success) fail(reviewChecksums.errors.join("; "));
    }
    for (const record of referenceManifest.references) {
      const bytes = await io.readFile(record.repositoryPath, record.bytes);
      const dimensions = inspectReferenceImage(bytes, record.format);
      if (bytes.length !== record.bytes || sha256(bytes) !== record.sha256 || dimensions.width !== record.width || dimensions.height !== record.height) fail(`Reference bytes do not match frozen facts: ${record.referenceId}`);
    }
    if (!Array.isArray(promptThemeIds) || new Set(promptThemeIds).size !== promptThemeIds.length || promptThemeIds.some((themeId) => !REGISTERED_THEME_IDS.includes(themeId))) fail("Prompt theme authority is invalid.");
    const prompts = new Map();
    for (const themeId of promptThemeIds) {
      const bytes = await io.readFile(`docs/theme-art/prompts/${themeId}.md`, 65_536);
      const prompt = parsePromptRecord(bytes.toString("utf8"));
      if (prompt.themeId !== themeId || prompts.has(prompt.promptId)) fail(`Prompt record identity mismatch: ${themeId}`);
      prompts.set(prompt.promptId, { ...prompt, sha256: sha256(bytes) });
    }
    const sourceMap = validateSourceMapDocument((await io.readFile(SOURCE_MAP_PATH, 1_048_576)).toString("utf8"), { manifest, prompts, references, generationInputs: new Map(generationInputs.map((input) => [input.inputId, input])) });
    if (!sourceMap.success) fail(sourceMap.errors.join("; "));
    const cinematicLoopPaths = [];
    for (const [themeId, authority] of Object.entries(CINEMATIC_AUTHORITIES)) {
      if (!manifest.assets.some((asset) => asset.themeId === themeId)) continue;
      const record = parseJson(await io.readFile(authority.renderRecordPath, 65_536), "Cinematic motion record");
      const bytes = await io.readFile(`${THEMES_ROOT}/${authority.loopPath}`, MAX_BOUNDED_FILE_BYTES);
      const sourceBytes = await io.readFile(`${THEMES_ROOT}/${authority.sourceRelativePath}`, MAX_BOUNDED_FILE_BYTES);
      validateCinematicMotionRecord(record, bytes, sourceBytes);
      cinematicLoopPaths.push(record.relativePath);
    }
    const closure = validateAssetClosure(manifest, await io.listThemeFiles(), cinematicLoopPaths);
    if (!closure.success) fail(closure.errors.join("; "));
    const facts = new Map();
    for (const asset of manifest.assets) {
      const fullPath = `${THEMES_ROOT}/${asset.relativePath}`;
      const perFileCap = asset.role === "basePlate" ? THEME_ASSET_LIMITS.baseBytes : (asset.role === "foreground" || asset.role === "frame" ? THEME_ASSET_LIMITS.foregroundOrFrameBytes : THEME_ASSET_LIMITS.totalCompressedBytes);
      const bytes = await io.readFile(fullPath, perFileCap);
      if (bytes.length !== asset.compressedBytes) fail(`Compressed byte count mismatch: ${asset.id}`);
      const decoded = await io.inspectImage(bytes, asset);
      facts.set(asset.relativePath, { ...decoded, compressedBytes: bytes.length, decodedBytes: asset.width * asset.height * 4, sha256: sha256(bytes) });
    }
    const factResult = validateAssetFacts(manifest, facts);
    if (!factResult.success) fail(factResult.errors.join("; "));
    void composition;
  } catch (error) {
    errors.push(String(error.message ?? error));
  }
  return { success: errors.length === 0, errors };
}

const invokedAsScript = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (invokedAsScript) {
  try {
    const options = parseValidateThemeAssetsArgs(process.argv.slice(2));
    const result = await validateThemeAssets(options);
    if (!result.success) {
      for (const error of result.errors) process.stderr.write(`theme-assets: ${error}\n`);
      process.exitCode = 1;
    } else process.stdout.write("theme-assets: validation passed\n");
  } catch (error) {
    process.stderr.write(`theme-assets: ${String(error.message ?? error)}\n`);
    process.exitCode = 1;
  }
}
