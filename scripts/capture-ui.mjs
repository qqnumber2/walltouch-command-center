import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { randomUUID } from "node:crypto";
import { copyFile, lstat, mkdir, open, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, relative, resolve, sep } from "node:path";
import { crc32 } from "node:zlib";
import { chromium } from "playwright-core";
import sharp from "sharp";
import { createBuildIdentity } from "./buildIdentity.mjs";
import { verifyQualificationBundle } from "./perf/verify-qualification-bundle.mjs";
import { startQualificationCaptureServer } from "./qualification-capture-server.mjs";
import { qualificationDisplayGeometry } from "../src/shared/qualificationDisplayGeometry.mjs";

const projectRoot = resolve(import.meta.dirname, "..");
const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

export const qualificationThemeAuthority = Object.freeze([
  Object.freeze({ theme: "open-house", label: "Gallery", reference: "docs/theme-art/references/approved-gallery-home-dashboard.jpg", referenceSha256: "1d84bf60b534d02e3672290a62fdcc9ac5535b168d43065d7cdd681a565c339f", trackedOutput: "docs/theme-art/reviews/open-house/comparison.png" }),
  Object.freeze({ theme: "gallery-two", label: "Gallery 2", reference: "docs/theme-art/references/approved-gallery-home-dashboard.jpg", referenceSha256: "1d84bf60b534d02e3672290a62fdcc9ac5535b168d43065d7cdd681a565c339f", trackedOutput: "docs/theme-art/reviews/gallery-two/comparison.png" }),
  Object.freeze({ theme: "colorful", label: "Prism", reference: "docs/theme-art/references/approved-prism-editorial-daybook.jpg", referenceSha256: "47e5d38a26ee649d301568eddafa6f22e5e3b0f6c71620628abc0b1b77b1088a", trackedOutput: "docs/theme-art/reviews/colorful/comparison.png" }),
  Object.freeze({ theme: "techno", label: "Neon Forge", reference: "docs/theme-art/references/cinematic-techno.png", referenceSha256: "50054250e0b5cc818c771213f001f6b6adcc69b6f08345245c1d955c0ff6f063", trackedOutput: "docs/theme-art/reviews/techno/comparison.png" }),
  Object.freeze({ theme: "deep-space", label: "Starfall", reference: "docs/theme-art/references/approved-starfall-command-center.jpg", referenceSha256: "05e55eadece00038d080e2ea2573784848621afb49b918a05cb624f9fca57928", trackedOutput: "docs/theme-art/reviews/deep-space/comparison.png" }),
  Object.freeze({ theme: "deep-sea", label: "Abyssal Kingdom", reference: "docs/theme-art/references/cinematic-deep-sea.png", referenceSha256: "d008bff0ab26264fe9d3db30a9371bfbbc1690e99ffcad2ead9f7de3e2d13687", trackedOutput: "docs/theme-art/reviews/deep-sea/comparison.png" }),
  Object.freeze({ theme: "fantasy", label: "Skykeep", reference: "docs/theme-art/references/cinematic-fantasy.png", referenceSha256: "93274db927ffdb93d21a960d8ff528919a25e5f6506520024b4d385954178249", trackedOutput: "docs/theme-art/reviews/fantasy/comparison.png" }),
  Object.freeze({ theme: "nature", label: "Wildheart", reference: "docs/theme-art/references/cinematic-nature.png", referenceSha256: "51a2ecd2faa63dbf786ae1d3cb9540c0c86c0eb77a549946508eee7abb70d819", trackedOutput: "docs/theme-art/reviews/nature/comparison.png" }),
  Object.freeze({ theme: "signal-lattice", label: "Signal Lattice", reference: "docs/theme-art/references/illustrated-techno.png", referenceSha256: "03472463062808f60d70191c227d3a43b5ccd941a9a7434c054db6921bf65112", trackedOutput: "docs/theme-art/reviews/signal-lattice/comparison.png" }),
  Object.freeze({ theme: "bathysphere", label: "Bathysphere", reference: "docs/theme-art/references/illustrated-nautical.png", referenceSha256: "a916bed6bfa610b3b99e1b48e764d21262c5d0e67b10bb60fbc646a644b9b143", trackedOutput: "docs/theme-art/reviews/bathysphere/comparison.png" }),
  Object.freeze({ theme: "moonlit-archive", label: "Moonlit Archive", reference: "docs/theme-art/references/illustrated-fantasy.png", referenceSha256: "b2c11e7c895063cc4ce92468547890a8884e79997ccb05fadd2040a0d99d5b26", trackedOutput: "docs/theme-art/reviews/moonlit-archive/comparison.png" }),
  Object.freeze({ theme: "living-canopy", label: "Living Canopy", reference: "docs/theme-art/references/illustrated-nature.png", referenceSha256: "fc0572c58665e975719a7d1f2e68858752146c37825aef6a2da62f0aa9d3a187", trackedOutput: "docs/theme-art/reviews/living-canopy/comparison.png" })
]);

const themeAuthorityById = Object.freeze(Object.fromEntries(qualificationThemeAuthority.map((entry) => [entry.theme, entry])));

export function referenceForTheme(theme) {
  return themeAuthorityById[theme]?.reference;
}

export function validateSingleViewport({ documentOverflowY, shellOverflowY, todayOverflowY } = {}) {
  const overflows = { documentOverflowY, shellOverflowY, todayOverflowY };
  const errors = Object.entries(overflows)
    .filter(([, value]) => typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 0)
    .map(([name, value]) => `${name} must be exactly zero (received ${String(value)})`);
  return errors.length ? { success: false, errors } : { success: true };
}

const todayLayoutKindByTheme = Object.freeze({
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
  "living-canopy": "canopy-atrium"
});
const todayProofConnectionStateSet = "calendar:live,hue:live,news:live,photos:live,portfolio:live,spotify:live,tasks:live,weather:live";

export const qualificationRecipeCardinalities = Object.freeze({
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
  "scene-v1/living-canopy": Object.freeze({ "living-canopy-branch-sway": 2, "living-canopy-leaf-drift": 3, "living-canopy-fireflies": 5 })
});

const registeredThemes = new Set(qualificationThemeAuthority.map(({ theme }) => theme));

const acceptedFlags = new Set(["--theme", "--reference", "--compare-theme", "--output"]);
const rawOutputPattern = /^artifacts\/theme-capture\/[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*\.png$/;
const MAX_REFERENCE_BYTES = 32 * 1024 * 1024;
const MAX_CAPTURE_FRAME_BYTES = 64 * 1024 * 1024;
const MAX_CAPTURE_JSON_BYTES = 1024 * 1024;
const DEFAULT_CAPTURE_DEADLINE_MS = 5 * 60 * 1000;
const sha256Pattern = /^[a-f0-9]{64}$/;
const gitCommitPattern = /^[a-f0-9]{40}$/;
const bundlePathPattern = /^(?!\/)(?!.*(?:^|\/)\.\.?(?:\/|$))(?!.*\/\/)[A-Za-z0-9._/-]+$/;
const manifestKeys = [
  "schemaVersion", "profile", "gitCommit", "dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash",
  "commonSourceInputHashExclusions", "bundleSha256", "bundleFiles"
];
const identityKeys = [
  "profile", "gitCommit", "dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash", "commonSourceInputHashExclusions"
];
const hardenedVerificationKeys = [
  "schemaVersion", "profile", "bundleSha256", "fileCount", "manifestSha256", "sourceIdentityVerified"
];

export function parseCaptureArgs(argv) {
  if (!Array.isArray(argv)) throw new Error("Capture arguments must be an array");
  const values = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (typeof flag !== "string" || !acceptedFlags.has(flag) || flag.includes("=")) throw new Error("Unknown or positional capture argument");
    if (values.has(flag)) throw new Error(`Duplicate capture argument: ${flag}`);
    if (typeof value !== "string" || value.length === 0 || value.includes("\0") || value.startsWith("--")) throw new Error(`Missing or invalid value for ${flag}`);
    values.set(flag, value);
  }

  for (const required of ["--theme", "--reference", "--output"]) {
    if (!values.has(required)) throw new Error(`Missing required capture argument: ${required}`);
  }

  const theme = values.get("--theme");
  const authority = themeAuthorityById[theme];
  if (!authority) throw new Error(`Theme is not a proof theme: ${theme}`);
  const reference = values.get("--reference");
  if (reference !== authority.reference) throw new Error(`Reference is not approved for ${theme}`);
  const compareTheme = values.get("--compare-theme") ?? null;
  if (compareTheme !== null && !registeredThemes.has(compareTheme)) throw new Error(`Compare theme is not registered: ${compareTheme}`);

  const output = values.get("--output");
  const outputKind = output === authority.trackedOutput ? "tracked" : rawOutputPattern.test(output) ? "raw" : null;
  if (!outputKind) throw new Error(`Output is not authorized for ${theme}`);

  return Object.freeze({ theme, reference, compareTheme, output, outputKind });
}

export function verifyQualificationBuildIdentity({ manifest, currentIdentity, bundle }) {
  verifyQualificationManifestIdentity({ manifest, currentIdentity });
  if (!bundle || typeof bundle !== "object" || bundle.containsSymlink === true) {
    if (bundle?.containsSymlink === true) throw new Error("Qualification bundle contains a symlink");
    throw new Error("Qualification bundle inspection is invalid");
  }
  if (!sha256Pattern.test(bundle.bundleSha256)) throw new Error("Qualification bundle hash is invalid");
  assertBundleFiles(bundle.files, "actual bundle");
  if (manifest.bundleSha256 !== bundle.bundleSha256 || JSON.stringify(manifest.bundleFiles) !== JSON.stringify(bundle.files)) {
    throw new Error("Qualification bundle does not match its manifest");
  }
  return Object.freeze(manifest);
}

function verifyQualificationManifestIdentity({ manifest, currentIdentity }) {
  assertExactObject(manifest, manifestKeys, "build manifest");
  if (manifest.schemaVersion !== 1 || manifest.profile !== "qualification") throw new Error("Build manifest is not a qualification build");
  assertIdentity(manifest, "build manifest");
  assertIdentity(currentIdentity, "current build identity");
  if (identityKeys.some((key) => JSON.stringify(manifest[key]) !== JSON.stringify(currentIdentity[key]))) {
    throw new Error("Qualification build identity does not match current source state");
  }
  assertBundleFiles(manifest.bundleFiles, "build manifest bundle");
  return Object.freeze(manifest);
}

export async function loadQualificationBuild(projectRoot, dependencies = {}) {
  const root = resolveRequiredPath(projectRoot, "project root");
  const outputDirectory = resolve(root, "dist-qualification");
  const read = dependencies.readFile ?? ((path) => readBoundedFile(path, {
    maxBytes: MAX_CAPTURE_JSON_BYTES,
    openFile: open,
    label: "Build manifest"
  }));
  const createCurrentIdentity = dependencies.createCurrentIdentity ?? createBuildIdentity;
  const verifyBundle = dependencies.verifyBundle ?? verifyQualificationBundle;
  const currentIdentity = await createCurrentIdentity(root, "qualification");
  const verification = await verifyBundle(outputDirectory, { currentSourceIdentity: currentIdentity });
  const bytes = await read(resolve(outputDirectory, "build-manifest.json"));
  if (!Buffer.isBuffer(bytes) && !(bytes instanceof Uint8Array)) throw new Error("Build manifest reader returned invalid bytes");
  if (bytes.byteLength > MAX_CAPTURE_JSON_BYTES) throw new Error("Build manifest exceeds 1 MiB");
  let manifest;
  try { manifest = JSON.parse(Buffer.from(bytes).toString("utf8")); } catch { throw new Error("Build manifest is not valid JSON"); }
  const verifiedManifest = verifyQualificationManifestIdentity({ manifest, currentIdentity });
  const boundVerification = bindHardenedVerification({
    verification,
    manifestBytes: Buffer.from(bytes),
    manifest: verifiedManifest
  });
  return Object.freeze({
    outputDirectory,
    manifest: verifiedManifest,
    verification: boundVerification
  });
}

export async function reverifyQualificationBuild({ projectRoot, build }, dependencies = {}) {
  const root = resolveRequiredPath(projectRoot, "project root");
  const outputDirectory = resolve(root, "dist-qualification");
  if (!build || typeof build !== "object") throw new Error("Captured qualification build is invalid");
  if (build.outputDirectory !== undefined && resolveRequiredPath(build.outputDirectory, "qualification output directory") !== outputDirectory) {
    throw new Error("Captured qualification output directory changed");
  }
  const expectedIdentity = build.manifest ?? build;
  assertCapturedQualificationIdentity(expectedIdentity);
  if (!sha256Pattern.test(expectedIdentity.bundleSha256 ?? "")) throw new Error("Captured qualification bundle hash is invalid");
  const createCurrentIdentity = dependencies.createCurrentIdentity ?? createBuildIdentity;
  const currentIdentity = await createCurrentIdentity(root, "qualification");
  assertIdentity(currentIdentity, "current post-capture build identity");
  if (identityKeys.some((key) => Object.hasOwn(expectedIdentity, key) && JSON.stringify(expectedIdentity[key]) !== JSON.stringify(currentIdentity[key]))) {
    throw new Error("Qualification source identity changed after capture");
  }
  const verifyBundle = dependencies.verifyBundle ?? verifyQualificationBundle;
  const verification = await verifyBundle(outputDirectory, {
    expectedBundleSha256: expectedIdentity.bundleSha256,
    currentSourceIdentity: currentIdentity
  });
  return assertHardenedVerification(verification, {
    expectedBundleSha256: expectedIdentity.bundleSha256,
    expectedManifestSha256: build.verification?.manifestSha256,
    expectedFileCount: build.manifest?.bundleFiles?.length
  });
}

function assertCapturedQualificationIdentity(identity) {
  if (!identity || typeof identity !== "object" || identity.profile !== "qualification" || !gitCommitPattern.test(identity.gitCommit ?? "")) {
    throw new Error("Captured qualification build identity is invalid");
  }
  for (const key of ["dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash"]) {
    if (!sha256Pattern.test(identity[key] ?? "")) throw new Error(`Captured qualification build identity has invalid ${key}`);
  }
  if (Object.hasOwn(identity, "commonSourceInputHashExclusions")) assertIdentity(identity, "captured qualification build identity");
}

function bindHardenedVerification({ verification, manifestBytes, manifest }) {
  const bound = assertHardenedVerification(verification, {
    expectedBundleSha256: manifest.bundleSha256,
    expectedManifestSha256: createHash("sha256").update(manifestBytes).digest("hex"),
    expectedFileCount: manifest.bundleFiles.length
  });
  return Object.freeze({ ...bound });
}

function assertHardenedVerification(verification, { expectedBundleSha256, expectedManifestSha256, expectedFileCount }) {
  assertExactObject(verification, hardenedVerificationKeys, "hardened qualification verification");
  if (verification.schemaVersion !== 1 || verification.profile !== "qualification" || verification.sourceIdentityVerified !== true) {
    throw new Error("Hardened qualification verification did not authenticate the source identity");
  }
  if (!sha256Pattern.test(verification.bundleSha256 ?? "") || verification.bundleSha256 !== expectedBundleSha256) {
    throw new Error("Hardened qualification verification returned the wrong bundle identity");
  }
  if (!sha256Pattern.test(verification.manifestSha256 ?? "") || (expectedManifestSha256 !== undefined && verification.manifestSha256 !== expectedManifestSha256)) {
    throw new Error("Hardened qualification verification returned the wrong manifest identity");
  }
  if (!Number.isSafeInteger(verification.fileCount) || verification.fileCount < 1 || (expectedFileCount !== undefined && verification.fileCount !== expectedFileCount)) {
    throw new Error("Hardened qualification verification returned the wrong file count");
  }
  return Object.freeze({ ...verification });
}

export function buildProofStates(theme) {
  if (!themeAuthorityById[theme]) throw new Error(`Theme is not a proof theme: ${theme}`);
  const states = [];
  for (const motion of ["still", "ambient", "cinematic", "reduced-motion"]) {
    for (const scale of ["100", "125", "150"]) {
      for (const textScale of ["100", "200"]) states.push(proofState({ matrix: "primary", theme, motion, scale, textScale, view: "today" }));
    }
  }
  for (const layoutFixture of ["sparse", "resized"]) {
    states.push(proofState({ matrix: "supplemental", theme, motion: "still", scale: "100", textScale: "100", view: "today", layoutFixture }));
  }
  states.push(proofState({ matrix: "supplemental", theme, motion: "still", scale: "100", textScale: "100", view: "today", scheme: "night" }));
  states.push(proofState({ matrix: "supplemental", theme, motion: "cinematic", scale: "100", textScale: "100", view: "today", phaseMs: 18_000 }));
  return Object.freeze(states);
}

export function deriveExpectedThemeAuthority({ manifest, composition, theme }) {
  if (!themeAuthorityById[theme]) throw new Error(`Theme is not a proof theme: ${theme}`);
  if (!manifest || typeof manifest !== "object" || !Array.isArray(manifest.assets)) throw new Error("Production manifest is invalid");
  assertExactObject(composition, ["schemaVersion", "themes"], "composition");
  if (composition.schemaVersion !== 1 || !Array.isArray(composition.themes)) throw new Error("Composition authority is invalid");
  const matchingThemes = composition.themes.filter((entry) => entry?.themeId === theme);
  if (matchingThemes.length !== 1) throw new Error("Composition must contain exactly one proof theme binding");
  const definition = matchingThemes[0];
  assertExactObject(definition, ["themeId", "scenePlanId", "layers", "frame", "bindings"], "composition theme");
  if (definition.scenePlanId !== `scene-v1/${theme}` || !definition.layers || typeof definition.layers !== "object" || !Array.isArray(definition.bindings)) throw new Error("Composition theme binding is invalid");
  assertExactObject(definition.layers, ["basePlate", "header", "frame", "midground", "foreground"], "composition layers");
  if (!Array.isArray(definition.layers.midground) || !Array.isArray(definition.layers.foreground)) throw new Error("Composition layers are invalid");
  const expectedRecipeCardinalities = qualificationRecipeCardinalities[definition.scenePlanId];
  if (!expectedRecipeCardinalities) throw new Error("Composition scene plan has no production recipe authority");

  const assets = manifest.assets.filter((asset) => asset?.themeId === theme);
  if (!assets.length) throw new Error("Production manifest does not contain the proof theme");
  const byId = new Map();
  for (const asset of assets) {
    if (!asset || typeof asset.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(asset.id) || !sha256Pattern.test(asset.sha256 ?? "") || byId.has(asset.id)) throw new Error("Production manifest asset authority is invalid");
    byId.set(asset.id, asset);
  }
  const referencedIds = [definition.layers.basePlate, definition.layers.header, definition.layers.frame, ...definition.layers.midground, ...definition.layers.foreground];
  const boundRecipeIds = new Set();
  for (const binding of definition.bindings) {
    if (!binding || typeof binding.recipeId !== "string" || !Array.isArray(binding.assetIds) || boundRecipeIds.has(binding.recipeId)) throw new Error("Composition recipe binding is invalid");
    const expectedAssetCount = expectedRecipeCardinalities[binding.recipeId];
    if (!Number.isSafeInteger(expectedAssetCount) || binding.assetIds.length !== expectedAssetCount) throw new Error("Composition recipe binding does not match production recipe authority");
    boundRecipeIds.add(binding.recipeId);
    referencedIds.push(...binding.assetIds);
  }
  const expectedRecipeIds = Object.keys(expectedRecipeCardinalities);
  if (boundRecipeIds.size !== expectedRecipeIds.length || expectedRecipeIds.some((recipeId) => !boundRecipeIds.has(recipeId))) throw new Error("Composition does not bind the complete production recipe set");
  if (referencedIds.some((id) => typeof id !== "string" || !byId.has(id))) throw new Error("Composition references an unknown same-theme asset");
  if (new Set(referencedIds).size !== byId.size) throw new Error("Composition does not bind every proof-theme asset");
  const assetSet = [...byId.values()]
    .sort((left, right) => Buffer.compare(Buffer.from(left.id, "utf8"), Buffer.from(right.id, "utf8")))
    .map((asset) => `${asset.id}:${asset.sha256}`)
    .join(",");
  const requiredSurfaceIds = new Set([definition.layers.basePlate, definition.layers.header]);
  const requiredSurfaceAssetSet = [...byId.values()]
    .filter((asset) => requiredSurfaceIds.has(asset.id))
    .sort((left, right) => Buffer.compare(Buffer.from(left.id, "utf8"), Buffer.from(right.id, "utf8")))
    .map((asset) => `${asset.id}:${asset.sha256}`)
    .join(",");
  const recipeSet = [...boundRecipeIds].sort((left, right) => Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"))).join(",");
  return Object.freeze({ theme, layoutKind: todayLayoutKindByTheme[theme], scenePlanId: definition.scenePlanId, recipeSet, assetSet, requiredSurfaceAssetSet });
}

function authenticateLiveSurfaceAssetSet(actualValue, authorizedValue, requiredValue) {
  const claims = (value, label) => {
    if (typeof value !== "string" || value.length === 0) throw new Error(`Qualification ${label} is invalid`);
    const entries = value.split(",");
    const canonical = [...entries].sort((left, right) => Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8")));
    if (new Set(entries).size !== entries.length || entries.some((entry, index) => entry !== canonical[index])) throw new Error(`Qualification ${label} is not canonical`);
    return entries;
  };
  const actual = claims(actualValue, "live-surface asset set");
  const authorized = new Set(claims(authorizedValue, "authorized asset set"));
  const required = claims(requiredValue, "required live-surface asset set");
  if (actual.some((entry) => !authorized.has(entry)) || required.some((entry) => !actual.includes(entry))) throw new Error("Qualification live-surface asset authority is invalid");
}

export function authenticateQualificationMarkers({ markers, authority, state, fullBuildInputHash }) {
  if (!markers || typeof markers !== "object" || !markers.shell || !markers.header || !markers.stage || !markers.today) throw new Error("Qualification markers are missing");
  const shell = markers.shell;
  if (shell.interfaceVersion !== "2" || shell.buildProfile !== "qualification" || shell.buildInputHash !== fullBuildInputHash) throw new Error("Qualification shell identity is invalid");
  if (markers.header.proofClockInstant !== "2026-08-31T16:00:00.000Z") throw new Error("Qualification header clock does not match the fixed proof fixture.");
  const stage = markers.stage;
  const expected = {
    visualTheme: state.theme,
    themeScheme: state.scheme,
    assetsReady: "true",
    surfaceOwner: "stage",
    assetSet: authority.assetSet,
    scenePlanId: authority.scenePlanId,
    sceneRecipeSet: authority.recipeSet,
    sceneMotion: state.motion,
    layoutFixture: state.layoutFixture,
    contentFixture: state.contentFixture,
    proofClockFixture: state.proofClockFixture,
    sceneRuntimeMounted: true,
    transitionOwnerMounted: false
  };
  for (const [key, value] of Object.entries(expected)) {
    if (stage[key] !== value) throw new Error(`Qualification stage marker mismatch: ${key}; expected ${JSON.stringify(value)}, received ${JSON.stringify(stage[key])}`);
  }
  authenticateLiveSurfaceAssetSet(stage.surfaceAssetSet, authority.assetSet, authority.requiredSurfaceAssetSet);
  const today = markers.today;
  if (today.activeModule !== "today" || state.view !== "today") throw new Error("Qualification Today route identity is invalid");
  if (today.layoutKind !== (authority.layoutKind ?? todayLayoutKindByTheme[state.theme])) throw new Error("Qualification Today layout identity is invalid");
  if (today.connectionStateSet !== todayProofConnectionStateSet) throw new Error("Qualification Today connection fixture is invalid");
  if (today.visibilityObservation !== "single-viewport" || today.maximumObservedScrollTop !== 0) throw new Error("Qualification Today viewport observation authority is invalid");
  if (JSON.stringify(today.visibleRegions) !== JSON.stringify(["hero", "now-next", "signals", "living"])) throw new Error("Qualification Today visible-region authority is invalid");
  if (typeof today.maxSurfaceAlpha !== "number" || !Number.isFinite(today.maxSurfaceAlpha) || today.maxSurfaceAlpha < 0 || today.maxSurfaceAlpha > 0.48) throw new Error("Qualification Today surface alpha exceeds the accepted bound");
  if (JSON.stringify(today.dockActions) !== JSON.stringify(["Home", "Media", "Home controls", "Board", "Apps"])) throw new Error("Qualification Today dock authority is invalid");
  if (today.settingsReachable !== true) throw new Error("Qualification Settings action is unavailable");
  if (today.mediaReady !== true) throw new Error("Qualification Today media is incomplete or not decoded");
  if (today.oldHomeCardGridMounted !== false) throw new Error("Qualification mounted the old Home card grid");
  if (today.privacyMarkersMounted !== false) throw new Error("Qualification mounted removed privacy markers");
  if (today.externalLaunchCount !== 0) throw new Error("Qualification controller caused an external launch");
  return markers;
}

export async function captureQualificationMatrix({ browser, origin, directory, states, authority, buildManifest, signal }) {
  if (!browser || typeof browser.newContext !== "function" || !Array.isArray(states) || !states.length) throw new Error("Qualification capture inputs are invalid");
  const records = [];
  for (let index = 0; index < states.length; index += 1) {
    throwIfCaptureAborted(signal);
    const state = states[index];
    const display = qualificationDisplayGeometry(state.scale);
    const { dpr, logicalViewport: cssViewport, screenshotClip } = display;
    const context = await awaitCaptureOperation(signal, () => browser.newContext({
      viewport: cssViewport,
      deviceScaleFactor: dpr,
      reducedMotion: state.reducedMotion ? "reduce" : "no-preference",
      locale: "en-US",
      timezoneId: "America/New_York"
    }));
    try {
      const page = await awaitCaptureOperation(signal, () => context.newPage());
      await awaitCaptureOperation(signal, () => page.goto(`${origin}/shell.html`, { waitUntil: "networkidle" }));
      const markers = await awaitCaptureOperation(signal, () => page.evaluate(readQualificationMarkers, controllerState(state)));
      authenticateQualificationMarkers({ markers, authority, state, fullBuildInputHash: buildManifest.fullBuildInputHash });
      const file = frameFileName(index, state);
      const rawFile = rawFrameFileName(file);
      const rawPath = resolve(directory, rawFile);
      const path = resolve(directory, file);
      await awaitCaptureOperation(signal, () => page.screenshot(qualificationScreenshotOptions(rawPath, display)));
      const rawPngBytes = await awaitCaptureOperation(signal, () => readBoundedFile(rawPath, { maxBytes: MAX_CAPTURE_FRAME_BYTES, openFile: open, label: "Raw captured frame" }));
      const rawPngDimensions = readPngDimensions(rawPngBytes);
      if (JSON.stringify(rawPngDimensions) !== JSON.stringify(display.expectedRawPhysicalDimensions)) throw new Error("Raw captured frame PNG IHDR does not match the qualified Edge geometry");
      const pngBytes = await awaitCaptureOperation(signal, () => normalizeQualificationFrame({ rawBytes: rawPngBytes, geometry: display }));
      await awaitCaptureOperation(signal, () => writeFile(path, pngBytes, { flag: "wx" }));
      const pngDimensions = readPngDimensions(pngBytes);
      if (JSON.stringify(pngDimensions) !== JSON.stringify(display.normalizedPhysicalDimensions)) throw new Error("Normalized captured frame PNG IHDR must be exactly 1440 by 2560");
      const pngSha256 = createHash("sha256").update(pngBytes).digest("hex");
      records.push(Object.freeze({
        file,
        rawFile,
        matrix: state.matrix,
        theme: state.theme,
        scheme: state.scheme,
        motion: state.motion === "reduced-motion" ? "cinematic" : state.motion,
        reducedMotion: state.reducedMotion,
        scale: state.scale,
        textScale: state.textScale,
        view: state.view,
        layoutFixture: state.layoutFixture,
        contentFixture: state.contentFixture,
        proofClockFixture: state.proofClockFixture,
        proofClockInstant: "2026-08-31T16:00:00.000Z",
        locale: "en-US",
        timezone: "America/New_York",
        fixedPhaseMs: state.phaseMs,
        schedulerId: state.schedulerId,
        todayLayoutKind: markers.today.layoutKind,
        connectionStateSet: markers.today.connectionStateSet,
        visibilityObservation: markers.today.visibilityObservation,
        maximumObservedScrollTop: markers.today.maximumObservedScrollTop,
        visibleTodayRegions: markers.today.visibleRegions,
        maxSurfaceAlpha: markers.today.maxSurfaceAlpha,
        dockActions: markers.today.dockActions,
        settingsReachable: markers.today.settingsReachable,
        mediaReady: markers.today.mediaReady,
        externalLaunchCount: markers.today.externalLaunchCount,
        cssViewport,
        screenshotClip,
        rawPhysicalDimensions: display.expectedRawPhysicalDimensions,
        physicalDimensions: display.normalizedPhysicalDimensions,
        normalization: display.normalization,
        dpr,
        fullBuildInputHash: buildManifest.fullBuildInputHash,
        bundleSha256: buildManifest.bundleSha256,
        rawPngSha256: createHash("sha256").update(rawPngBytes).digest("hex"),
        pngSha256
      }));
    } finally {
      await context.close();
    }
  }
  return Object.freeze(records);
}

export function qualificationScreenshotOptions(path, geometry) {
  if (typeof path !== "string" || path.length === 0 || path.includes("\0")) throw new Error("Qualification screenshot path is invalid");
  const qualified = qualificationDisplayGeometry(geometry?.scale);
  if (geometry !== qualified) throw new Error("Qualification screenshot geometry must be the shared contract instance");
  return Object.freeze({ path, clip: qualified.screenshotClip, captureBeyondViewport: false });
}

export async function normalizeQualificationFrame({ rawBytes, geometry } = {}) {
  const qualified = qualificationDisplayGeometry(geometry?.scale);
  if (geometry !== qualified) throw new Error("Qualification normalization geometry must be the shared contract instance");
  const dimensions = readPngDimensions(rawBytes);
  if (JSON.stringify(dimensions) !== JSON.stringify(qualified.expectedRawPhysicalDimensions)) throw new Error("Raw qualification frame dimensions are invalid");
  if (qualified.normalization.method === "identity") return Buffer.from(rawBytes);
  if (qualified.normalization.method !== "crop-bottom-row" || qualified.normalization.removedBottomRows !== 1 || qualified.normalization.resampled !== false) throw new Error("Qualification frame normalization is invalid");
  const normalized = await sharp(Buffer.from(rawBytes), { failOn: "error", limitInputPixels: 1440 * 2561 })
    .extract(qualified.normalization.crop)
    .png()
    .toBuffer();
  const normalizedDimensions = readPngDimensions(normalized);
  if (JSON.stringify(normalizedDimensions) !== JSON.stringify(qualified.normalizedPhysicalDimensions)) throw new Error("Normalized qualification frame dimensions are invalid");
  return normalized;
}

export function readPngDimensions(value) {
  if (!Buffer.isBuffer(value) && !(value instanceof Uint8Array)) throw new Error("PNG bytes are invalid");
  const bytes = Buffer.from(value);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (bytes.byteLength < 45 || !bytes.subarray(0, signature.byteLength).equals(signature)) throw new Error("PNG signature or structure is invalid");
  let offset = signature.byteLength;
  let dimensions = null;
  let sawIdat = false;
  let sawIend = false;
  let chunkIndex = 0;
  while (offset < bytes.byteLength) {
    if (bytes.byteLength - offset < 12) throw new Error("PNG chunk structure is truncated");
    const length = bytes.readUInt32BE(offset);
    const typeStart = offset + 4;
    const dataStart = typeStart + 4;
    const dataEnd = dataStart + length;
    const chunkEnd = dataEnd + 4;
    if (!Number.isSafeInteger(length) || length > MAX_CAPTURE_FRAME_BYTES || chunkEnd > bytes.byteLength) throw new Error("PNG chunk structure is invalid");
    const typeBytes = bytes.subarray(typeStart, dataStart);
    const type = typeBytes.toString("ascii");
    if (!/^[A-Za-z]{4}$/.test(type)) throw new Error("PNG chunk type is invalid");
    const expectedCrc = bytes.readUInt32BE(dataEnd);
    const actualCrc = Number(crc32(bytes.subarray(typeStart, dataEnd))) >>> 0;
    if (actualCrc !== expectedCrc) throw new Error(`PNG ${type} CRC is invalid`);
    if (chunkIndex === 0 && type !== "IHDR") throw new Error("PNG IHDR must be the first chunk");
    if (type === "IHDR") {
      if (chunkIndex !== 0 || dimensions !== null || length !== 13) throw new Error("PNG IHDR is invalid");
      const width = bytes.readUInt32BE(dataStart);
      const height = bytes.readUInt32BE(dataStart + 4);
      const bitDepth = bytes[dataStart + 8];
      const colorType = bytes[dataStart + 9];
      const allowedDepths = ({ 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] })[colorType];
      if (width < 1 || height < 1 || !allowedDepths?.includes(bitDepth) || bytes[dataStart + 10] !== 0 || bytes[dataStart + 11] !== 0 || ![0, 1].includes(bytes[dataStart + 12])) throw new Error("PNG IHDR data is invalid");
      dimensions = Object.freeze({ width, height });
    } else if (type === "IDAT") {
      if (dimensions === null || sawIend) throw new Error("PNG IDAT order is invalid");
      sawIdat = true;
    } else if (type === "IEND") {
      if (length !== 0 || !sawIdat || sawIend || chunkEnd !== bytes.byteLength) throw new Error("PNG IEND is invalid");
      sawIend = true;
    } else if (sawIend) {
      throw new Error("PNG contains data after IEND");
    }
    offset = chunkEnd;
    chunkIndex += 1;
  }
  if (dimensions === null || !sawIdat || !sawIend) throw new Error("PNG is missing required chunks");
  return dimensions;
}

function controllerState(state) {
  return Object.freeze({
    theme: state.theme,
    scheme: state.scheme,
    motion: state.motion,
    scale: state.scale,
    textScale: state.textScale,
    view: state.view,
    layoutFixture: state.layoutFixture,
    contentFixture: state.contentFixture,
    proofClockFixture: state.proofClockFixture,
    phaseMs: state.phaseMs
  });
}

export function canonicalizeSurfaceAssetClaims(claims) {
  if (!Array.isArray(claims)) throw new Error("Qualification live-surface asset claims are invalid");
  const hashesById = new Map();
  for (const claim of claims) {
    if (!claim || typeof claim !== "object" || typeof claim.id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(claim.id) || !sha256Pattern.test(claim.sha256 ?? "")) {
      throw new Error("Qualification live-surface asset claims are invalid");
    }
    const previous = hashesById.get(claim.id);
    if (previous !== undefined && previous !== claim.sha256) throw new Error(`Qualification live-surface asset hashes disagree for ${claim.id}`);
    hashesById.set(claim.id, claim.sha256);
  }
  return [...hashesById.entries()]
    .sort(([left], [right]) => Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8")))
    .map(([id, sha256]) => `${id}:${sha256}`)
    .join(",");
}

async function readQualificationMarkers(state) {
  const controller = globalThis.wallTouchQualificationCapture;
  if (!controller || typeof controller.apply !== "function") throw new Error("Qualification capture controller is unavailable");
  let externalLaunchCount = 0;
  const originalWindowOpen = globalThis.open;
  globalThis.open = () => { externalLaunchCount += 1; return null; };
  try {
    await controller.apply({
      theme: state.theme,
      scheme: state.scheme,
      motion: state.motion,
      scale: state.scale,
      textScale: state.textScale,
      view: state.view,
      layoutFixture: state.layoutFixture,
      contentFixture: state.contentFixture,
      proofClockFixture: state.proofClockFixture,
      phaseMs: state.phaseMs
    });
  } finally {
    globalThis.open = originalWindowOpen;
  }
  const shell = document.querySelector("[data-interface-version]");
  const stage = document.querySelector("[data-theme-stage]");
  const today = document.querySelector("[data-today-canvas]");
  const todayClock = today?.querySelector("[data-testid='today-clock']");
  if (!(shell instanceof HTMLElement) || !(stage instanceof HTMLElement) || !(todayClock instanceof HTMLTimeElement) || !(today instanceof HTMLElement)) throw new Error("Qualification shell markers are unavailable");
  const hashesById = new Map();
  for (const node of shell.querySelectorAll("[data-theme-asset-id][data-theme-asset-sha256]")) {
    const id = node.getAttribute("data-theme-asset-id");
    const sha256 = node.getAttribute("data-theme-asset-sha256");
    if (!id || !sha256 || !/^[a-z0-9][a-z0-9-]*$/.test(id) || !/^[a-f0-9]{64}$/.test(sha256)) throw new Error("Qualification live-surface asset claims are invalid");
    const previous = hashesById.get(id);
    if (previous !== undefined && previous !== sha256) throw new Error(`Qualification live-surface asset hashes disagree for ${id}`);
    hashesById.set(id, sha256);
  }
  const surfaceAssetSet = [...hashesById.entries()]
    .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    .map(([id, sha256]) => `${id}:${sha256}`)
    .join(",");
  const connectionClaims = [...today.querySelectorAll(".today-connection-status")].map((node) => {
    const label = node.querySelector(".visually-hidden")?.textContent?.replace(/:\s*$/, "").trim().toLowerCase() ?? "";
    const stateClass = [...node.classList].find((name) => name.startsWith("today-connection-") && name !== "today-connection-status");
    const connectionState = stateClass?.slice("today-connection-".length) ?? "";
    if (!/^[a-z-]+$/.test(label) || !/^[a-z-]+$/.test(connectionState)) throw new Error("Qualification Today connection claims are invalid");
    return `${label}:${connectionState}`;
  }).sort((left, right) => left < right ? -1 : left > right ? 1 : 0);
  const paint = () => new Promise((resolvePaint) => requestAnimationFrame(() => requestAnimationFrame(resolvePaint)));
  const documentOverflowY = Math.max(
    document.documentElement.scrollHeight - document.documentElement.clientHeight,
    document.body?.scrollHeight - document.body?.clientHeight || 0
  );
  const shellOverflowY = shell.scrollHeight - shell.clientHeight;
  const todayOverflowY = today.scrollHeight - today.clientHeight;
  const overflows = { documentOverflowY, shellOverflowY, todayOverflowY };
  const viewportErrors = Object.entries(overflows)
    .filter(([, value]) => typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 0)
    .map(([name, value]) => `${name} must be exactly zero (received ${String(value)})`);
  const viewportValidation = viewportErrors.length ? { success: false, errors: viewportErrors } : { success: true };
  if (!viewportValidation.success) throw new Error(`Qualification single-viewport contract failed: ${viewportValidation.errors.join("; ")}`);
  const observeInCapturedViewport = async (node) => {
    if (!(node instanceof HTMLElement)) return false;
    await paint();
    const style = getComputedStyle(node);
    const rect = node.getBoundingClientRect();
    if (style.display === "none" || style.visibility === "hidden" || Number.parseFloat(style.opacity || "1") <= 0 || rect.width <= 0 || rect.height <= 0) return false;
    const left = Math.max(0, rect.left);
    const right = Math.min(innerWidth, rect.right);
    const top = Math.max(0, rect.top);
    const bottom = Math.min(innerHeight, rect.bottom);
    if (right <= left || bottom <= top) return false;
    const x = Math.min(right - 1, Math.max(left, (left + right) / 2));
    const y = Math.min(bottom - 1, Math.max(top, (top + bottom) / 2));
    const hit = document.elementFromPoint(x, y);
    return hit instanceof Element && (hit === node || node.contains(hit));
  };
  const visibleRegions = [];
  for (const node of today.querySelectorAll("[data-testid='today-region']")) {
    if (await observeInCapturedViewport(node)) visibleRegions.push(node.getAttribute("data-today-region"));
  }
  const computedToday = getComputedStyle(today);
  const alphaClaims = ["--wt-today-surface-alpha", "--wt-today-reading-alpha"].map((property) => Number.parseFloat(computedToday.getPropertyValue(property)));
  if (alphaClaims.some((value) => !Number.isFinite(value))) throw new Error("Qualification Today surface alpha claims are invalid");
  const dockActions = [];
  for (const button of shell.querySelectorAll("[data-portrait-dock] button")) {
    if (await observeInCapturedViewport(button)) dockActions.push(button.getAttribute("aria-label"));
  }
  const settings = shell.querySelector("button[aria-label='Settings']");
  const settingsReachable = settings instanceof HTMLButtonElement && !settings.disabled && await observeInCapturedViewport(settings);
  const images = [...today.querySelectorAll("img")];
  await Promise.all(images.map((image) => image.decode().catch(() => undefined)));
  const mediaReady = images.every((image) => image.complete && image.naturalWidth > 0 && image.naturalHeight > 0);
  await paint();
  return {
    shell: {
      interfaceVersion: shell.dataset.interfaceVersion ?? null,
      buildProfile: shell.dataset.buildProfile ?? null,
      buildInputHash: shell.dataset.buildInputHash ?? null
    },
    header: {
      proofClockInstant: todayClock.dateTime || null
    },
    today: {
      activeModule: shell.dataset.activeModule ?? null,
      layoutKind: today.dataset.todayLayout ?? null,
      connectionStateSet: connectionClaims.join(","),
      visibilityObservation: "single-viewport",
      maximumObservedScrollTop: 0,
      visibleRegions,
      maxSurfaceAlpha: Math.max(...alphaClaims),
      dockActions,
      settingsReachable,
      mediaReady,
      oldHomeCardGridMounted: shell.querySelector("[data-home-customizable-grid]") !== null,
      privacyMarkersMounted: shell.querySelector("[data-owner-locked], [data-privacy-shield], [data-private-content]") !== null,
      externalLaunchCount
    },
    stage: {
      visualTheme: stage.dataset.visualTheme ?? null,
      themeScheme: stage.dataset.themeScheme ?? null,
      assetsReady: stage.dataset.themeAssetsReady ?? null,
      surfaceOwner: stage.dataset.themeSurfaceOwner ?? null,
      assetSet: stage.dataset.themeAssetSet ?? null,
      surfaceAssetSet,
      scenePlanId: stage.dataset.scenePlanId ?? null,
      sceneRecipeSet: stage.dataset.sceneRecipeSet ?? null,
      sceneMotion: stage.dataset.sceneMotion ?? null,
      layoutFixture: stage.dataset.layoutFixture ?? null,
      contentFixture: stage.dataset.contentFixture ?? null,
      proofClockFixture: stage.dataset.proofClockFixture ?? null,
      sceneRuntimeMounted: stage.querySelector("[data-scene-runtime]") !== null,
      transitionOwnerMounted: document.querySelector('[data-theme-surface-owner="transition"]') !== null
    }
  };
}

function frameFileName(index, state) {
  return `${String(index + 1).padStart(2, "0")}-${state.matrix}-${state.view}-${state.layoutFixture}-${state.motion}-${state.scale}-${state.textScale}-${state.phaseMs}.png`;
}

function rawFrameFileName(file) {
  return `${file.slice(0, -4)}-raw.png`;
}

export async function runCaptureLifecycle({ projectRoot, runDirectory, signal }, dependencies) {
  const root = resolveRequiredPath(projectRoot, "project root");
  const directory = resolveRequiredPath(runDirectory, "run directory");
  const parent = resolve(root, "artifacts", "theme-capture");
  if (dirname(directory) !== parent || !/^[a-z0-9][a-z0-9._-]*$/.test(basename(directory))) throw new Error("Run directory must be one new capture nonce");
  await assertSafeExistingAncestry(root, parent);
  await mkdir(parent, { recursive: true });
  await assertSafeExistingAncestry(root, parent);
  try {
    await mkdir(directory, { recursive: false });
  } catch (error) {
    if (error?.code === "EEXIST") throw new Error("Run directory must be a new nonce", { cause: error });
    throw error;
  }

  let server;
  let browser;
  let result;
  let operationError;
  try {
    server = await awaitCaptureOperation(signal, () => dependencies.startServer({ signal }));
    browser = await awaitCaptureOperation(signal, () => dependencies.launchBrowser({ signal }));
    throwIfCaptureAborted(signal);
    const records = await dependencies.capture({ directory, origin: server.origin, browser, signal });
    if (!Array.isArray(records)) throw new Error("Capture did not return frame records");
    const recordsAuthorityJson = JSON.stringify(records);
    await writeFile(resolve(directory, "frames.json"), `${JSON.stringify({ frames: records }, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    result = Object.freeze({ directory, records: Object.freeze([...records]), recordsAuthorityJson });
  } catch (error) {
    operationError = error;
  }
  const cleanupErrors = [];
  if (browser) {
    try { await browser.close(); } catch (error) { cleanupErrors.push(error); }
  }
  if (server) {
    try { await server.close(); } catch (error) { cleanupErrors.push(error); }
  }
  if (cleanupErrors.length) {
    const cleanupError = new AggregateError(operationError ? [operationError, ...cleanupErrors] : cleanupErrors, "Qualification capture cleanup failed");
    cleanupError.preserveRawEvidence = true;
    throw cleanupError;
  }
  if (operationError) {
    await rm(directory, { recursive: true, force: true });
    throw operationError;
  }
  return result;
}

export async function runQualificationCapture(options, dependencies = {}) {
  const root = resolveRequiredPath(dependencies.projectRoot ?? projectRoot, "project root");
  const nonce = (dependencies.createNonce ?? randomUUID)();
  if (typeof nonce !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(nonce)) throw new Error("Capture nonce is invalid");
  const runDirectory = options.outputKind === "raw"
    ? resolve(root, dirname(options.output))
    : resolve(root, "artifacts", "theme-capture", nonce);
  const output = resolve(root, options.output);
  const loadBuild = dependencies.loadBuild ?? loadQualificationBuild;
  const loadAuthority = dependencies.loadAuthority ?? loadThemeAuthority;
  const build = await loadBuild(root);
  const authority = await loadAuthority(root, options.theme);
  const buildStates = dependencies.buildStates ?? buildProofStates;
  const states = buildStates(options.theme);
  if (!Array.isArray(states) || states.length === 0) throw new Error("Qualification capture states are invalid");
  const startServer = dependencies.startServer ?? (() => startQualificationCaptureServer({
    rendererRoot: resolve(build.outputDirectory, "renderer"),
    bundleFiles: build.manifest.bundleFiles
  }));
  const launchBrowser = dependencies.launchBrowser ?? launchQualificationBrowser;
  const captureMatrix = dependencies.captureMatrix ?? captureQualificationMatrix;
  const composeComparison = dependencies.composeComparison ?? composeComparisonSheet;
  const verifyBuildAfterCapture = dependencies.verifyBuildAfterCapture ?? ((request) => reverifyQualificationBuild(request, {
    createCurrentIdentity: dependencies.createCurrentIdentity,
    verifyBundle: dependencies.verifyBundle
  }));
  const deadline = createCaptureDeadline(dependencies.captureDeadlineMs ?? DEFAULT_CAPTURE_DEADLINE_MS);
  let captured;
  try {
    captured = await runCaptureLifecycle({ projectRoot: root, runDirectory, signal: deadline.signal }, {
      startServer,
      launchBrowser,
      capture: ({ directory, origin, browser, signal }) => captureMatrix({ browser, origin, directory, states, authority, buildManifest: build.manifest, signal })
    });
    const frames = await awaitCaptureOperation(deadline.signal, () => readVerifiedRawFrames({ runDirectory, recordsAuthorityJson: captured.recordsAuthorityJson, signal: deadline.signal }));
    await awaitCaptureOperation(deadline.signal, () => verifyBuildAfterCapture({ projectRoot: root, build }));
    await awaitCaptureOperation(deadline.signal, () => composeComparison({
      projectRoot: root,
      output,
      reference: resolve(root, options.reference),
      referenceSha256: themeAuthorityById[options.theme].referenceSha256,
      runDirectory,
      records: frames.map((frame) => frame.record),
      frames,
      theme: options.theme,
      compareTheme: options.compareTheme,
      signal: deadline.signal
    }));
    if (options.outputKind === "tracked") {
      const retainedComparison = resolve(runDirectory, "comparison.png");
      await awaitCaptureOperation(deadline.signal, () => copyFile(output, retainedComparison));
      return Object.freeze({ output, retainedComparison, runDirectory, records: captured.records, buildManifest: build.manifest });
    }
    return Object.freeze({ output, runDirectory, records: captured.records, buildManifest: build.manifest });
  } catch (error) {
    if (error?.preserveRawEvidence !== true) await rm(runDirectory, { recursive: true, force: true });
    throw error;
  } finally {
    deadline.cancel();
  }
}

async function loadThemeAuthority(root, theme) {
  const themeRoot = resolve(root, "src", "renderer", "assets", "themes");
  const manifest = await readBoundedJson(resolve(themeRoot, "manifest.json"));
  const composition = await readBoundedJson(resolve(themeRoot, "composition.json"));
  return deriveExpectedThemeAuthority({ manifest, composition, theme });
}

export async function readBoundedJson(path, { maxBytes = MAX_CAPTURE_JSON_BYTES, openFile = open } = {}) {
  const bytes = await readBoundedFile(path, { maxBytes, openFile, label: "Capture authority" });
  try { return JSON.parse(bytes.toString("utf8")); } catch { throw new Error("Capture authority is not valid JSON"); }
}

async function readBoundedFile(path, { maxBytes, openFile, label }) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1 || typeof openFile !== "function") throw new Error(`${label} read limit is invalid`);
  const file = await openFile(path, "r");
  const buffer = Buffer.allocUnsafe(maxBytes + 1);
  let offset = 0;
  try {
    while (offset < buffer.byteLength) {
      const result = await file.read(buffer, offset, buffer.byteLength - offset, offset);
      const bytesRead = result?.bytesRead;
      if (!Number.isSafeInteger(bytesRead) || bytesRead < 0 || bytesRead > buffer.byteLength - offset) throw new Error(`${label} reader returned invalid bytes`);
      if (bytesRead === 0) break;
      offset += bytesRead;
    }
  } finally {
    await file.close();
  }
  if (offset > maxBytes) throw new Error(`${label} exceeds ${Math.floor(maxBytes / 1024 / 1024) || 1} MiB`);
  return Buffer.from(buffer.subarray(0, offset));
}

async function readVerifiedRawFrames({ runDirectory, recordsAuthorityJson, signal }) {
  throwIfCaptureAborted(signal);
  const directory = resolveRequiredPath(runDirectory, "raw capture directory");
  const frameManifest = await readBoundedJson(resolve(directory, "frames.json"));
  assertExactObject(frameManifest, ["frames"], "raw frame manifest");
  if (!Array.isArray(frameManifest.frames)) throw new Error("Raw frame manifest is invalid");
  if (typeof recordsAuthorityJson !== "string" || JSON.stringify(frameManifest.frames) !== recordsAuthorityJson) throw new Error("Raw frame manifest no longer matches the captured record authority");
  const frames = [];
  for (const record of frameManifest.frames) {
    throwIfCaptureAborted(signal);
    if (!record || typeof record !== "object" || typeof record.file !== "string" || typeof record.rawFile !== "string" || record.file === record.rawFile || !/^[a-z0-9][a-z0-9._-]*\.png$/.test(record.file) || !/^[a-z0-9][a-z0-9._-]*\.png$/.test(record.rawFile) || !sha256Pattern.test(record.pngSha256 ?? "") || !sha256Pattern.test(record.rawPngSha256 ?? "")) {
      throw new Error("Raw frame manifest is invalid");
    }
    const path = resolve(directory, record.file);
    const rawPath = resolve(directory, record.rawFile);
    if (dirname(path) !== directory || dirname(rawPath) !== directory) throw new Error("Raw frame path escapes capture directory");
    const [stats, rawStats] = await Promise.all([lstat(path), lstat(rawPath)]);
    if (!stats.isFile() || stats.isSymbolicLink() || !rawStats.isFile() || rawStats.isSymbolicLink()) throw new Error("Raw or normalized frame is not a regular file");
    const [bytes, rawBytes] = await Promise.all([
      readBoundedFile(path, { maxBytes: MAX_CAPTURE_FRAME_BYTES, openFile: open, label: "Normalized frame" }),
      readBoundedFile(rawPath, { maxBytes: MAX_CAPTURE_FRAME_BYTES, openFile: open, label: "Raw frame" })
    ]);
    const actualSha256 = createHash("sha256").update(bytes).digest("hex");
    const actualRawSha256 = createHash("sha256").update(rawBytes).digest("hex");
    if (actualSha256 !== record.pngSha256 || actualRawSha256 !== record.rawPngSha256) throw new Error("Raw or normalized frame bytes do not match frames.json PNG SHA-256");
    if (JSON.stringify(readPngDimensions(bytes)) !== JSON.stringify(record.physicalDimensions) || JSON.stringify(readPngDimensions(rawBytes)) !== JSON.stringify(record.rawPhysicalDimensions)) throw new Error("Raw or normalized frame dimensions do not match frames.json");
    frames.push(Object.freeze({ record: Object.freeze({ ...record }), rawBytes, bytes }));
  }
  return Object.freeze(frames);
}

function launchQualificationBrowser() {
  return chromium.launch({ executablePath: edgePath, headless: true });
}

export async function readVerifiedReferenceBytes({ reference, expectedSha256 } = {}) {
  if (!sha256Pattern.test(expectedSha256 ?? "")) throw new Error("Frozen approved reference SHA-256 is invalid");
  const bytes = await readBoundedFile(resolveRequiredPath(reference, "approved reference"), { maxBytes: MAX_REFERENCE_BYTES, openFile: open, label: "Approved reference" });
  if ((!Buffer.isBuffer(bytes) && !(bytes instanceof Uint8Array)) || bytes.byteLength === 0 || bytes.byteLength > MAX_REFERENCE_BYTES) {
    throw new Error("Approved reference bytes are invalid");
  }
  const verifiedBytes = Buffer.from(bytes);
  const actualSha256 = createHash("sha256").update(verifiedBytes).digest("hex");
  if (actualSha256 !== expectedSha256) throw new Error("Approved reference bytes do not match frozen SHA-256");
  return verifiedBytes;
}

async function composeComparisonSheet({ projectRoot: root, output, reference, referenceSha256, frames, theme, compareTheme, signal }) {
  throwIfCaptureAborted(signal);
  await assertAuthorizedFinalOutput(root, output);
  const parent = dirname(output);
  await mkdir(parent, { recursive: true });
  await assertAuthorizedFinalOutput(root, output);
  const referenceBytes = await awaitCaptureOperation(signal, () => readVerifiedReferenceBytes({ reference, expectedSha256: referenceSha256 }));
  const browser = await awaitCaptureOperation(signal, () => launchQualificationBrowser());
  const temporary = resolve(parent, `.${basename(output)}.${randomUUID()}.tmp.png`);
  let context;
  let operationError;
  const cleanupErrors = [];
  try {
    context = await awaitCaptureOperation(signal, () => browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, locale: "en-US", timezoneId: "America/New_York" }));
    {
      const page = await awaitCaptureOperation(signal, () => context.newPage());
      const referenceData = `data:image/png;base64,${referenceBytes.toString("base64")}`;
      const tiles = [];
      if (!Array.isArray(frames) || frames.length === 0) throw new Error("Verified comparison frames are unavailable");
      const verifiedFrames = frames;
      for (const frame of verifiedFrames) {
        const { record, bytes } = frame;
        tiles.push({ label: `${record.matrix} ${record.view} ${record.layoutFixture} ${record.motion} ${record.scale}/${record.textScale}`, source: `data:image/png;base64,${bytes.toString("base64")}` });
      }
      await awaitCaptureOperation(signal, () => page.setContent(comparisonHtml({ theme, compareTheme, referenceData, tiles }), { waitUntil: "load" }));
      await awaitCaptureOperation(signal, () => page.screenshot({ path: temporary, fullPage: true }));
    }
  } catch (error) {
    operationError = error;
  }
  if (context) {
    try { await context.close(); } catch (error) { cleanupErrors.push(error); }
  }
  try { await browser.close(); } catch (error) { cleanupErrors.push(error); }
  try {
    if (operationError) throw operationError;
    if (cleanupErrors.length) throw new AggregateError(cleanupErrors, "Comparison cleanup failed");
    throwIfCaptureAborted(signal);
    await assertAuthorizedFinalOutput(root, output);
    await rename(temporary, output);
  } finally {
    await rm(temporary, { force: true });
  }
}

function createCaptureDeadline(deadlineMs) {
  if (!Number.isSafeInteger(deadlineMs) || deadlineMs < 1) throw new Error("Capture deadline is invalid");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Qualification capture deadline exceeded")), deadlineMs);
  return Object.freeze({ signal: controller.signal, cancel: () => clearTimeout(timer) });
}

function throwIfCaptureAborted(signal) {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new Error("Qualification capture was aborted");
}

async function awaitCaptureOperation(signal, operation) {
  throwIfCaptureAborted(signal);
  if (!signal) return operation();
  return new Promise((resolveOperation, rejectOperation) => {
    const abort = () => rejectOperation(signal.reason instanceof Error ? signal.reason : new Error("Qualification capture was aborted"));
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve().then(operation).then(
      (value) => { signal.removeEventListener("abort", abort); resolveOperation(value); },
      (error) => { signal.removeEventListener("abort", abort); rejectOperation(error); }
    );
  });
}

function comparisonHtml({ theme, compareTheme, referenceData, tiles }) {
  const tileHtml = tiles.map((tile) => `<figure><img src="${tile.source}" alt=""><figcaption>${escapeHtml(tile.label)}</figcaption></figure>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>html{background:#111;color:#fff;font:18px system-ui}body{margin:24px}h1{font-size:28px}.grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}figure{margin:0;background:#222;padding:10px}img{display:block;width:100%;height:auto}figcaption{padding-top:8px;overflow-wrap:anywhere}.reference{max-width:704px;margin-bottom:24px}</style></head><body><h1>${escapeHtml(theme)} production proof${compareTheme ? `, distinction label ${escapeHtml(compareTheme)}` : ""}</h1><figure class="reference"><img src="${referenceData}" alt=""><figcaption>Immutable approved reference</figcaption></figure><section class="grid">${tileHtml}</section></body></html>`;
}

function escapeHtml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

async function assertAuthorizedFinalOutput(root, output) {
  const normalized = relative(root, output).split(sep).join("/");
  const authorized = qualificationThemeAuthority.some((entry) => entry.trackedOutput === normalized) || rawOutputPattern.test(normalized);
  if (!authorized) throw new Error("Final capture output is not authorized");
  let current = root;
  for (const component of normalized.split("/")) {
    current = resolve(current, component);
    try {
      const stats = await lstat(current);
      if (stats.isSymbolicLink()) throw new Error("Final capture output ancestry contains a symlink or junction");
      if (current !== output && !stats.isDirectory()) throw new Error("Final capture output ancestry is invalid");
      if (current === output && !stats.isFile()) throw new Error("Final capture output is not a regular file");
    } catch (error) {
      if (error?.code === "ENOENT") return;
      throw error;
    }
  }
}

function proofState({ matrix, theme, motion, scale, textScale, view, scheme = "day", layoutFixture = "canonical", phaseMs = 0 }) {
  return Object.freeze({
    matrix,
    theme,
    scheme,
    motion,
    reducedMotion: motion === "reduced-motion",
    scale,
    textScale,
    view,
    layoutFixture,
    contentFixture: "today-proof-v1",
    proofClockFixture: "proof-clock-v1",
    phaseMs,
    schedulerId: "fixed-v1"
  });
}

function assertExactObject(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) throw new Error(`${label} has invalid fields`);
}

function assertIdentity(value, label) {
  if (!value || typeof value !== "object") throw new Error(`${label} is invalid`);
  if (value.profile !== "qualification" || !gitCommitPattern.test(value.gitCommit ?? "")) throw new Error(`${label} is not qualification identity`);
  for (const key of ["dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash"]) {
    if (!sha256Pattern.test(value[key] ?? "")) throw new Error(`${label} has invalid ${key}`);
  }
  if (!Array.isArray(value.commonSourceInputHashExclusions) || !value.commonSourceInputHashExclusions.every((entry) => typeof entry === "string")) {
    throw new Error(`${label} has invalid exclusions`);
  }
}

function assertBundleFiles(files, label) {
  if (!Array.isArray(files)) throw new Error(`${label} files are invalid`);
  let previous = null;
  for (const file of files) {
    assertExactObject(file, ["path", "sha256"], `${label} file`);
    if (typeof file.path !== "string" || !bundlePathPattern.test(file.path) || !sha256Pattern.test(file.sha256 ?? "")) throw new Error(`${label} file is invalid`);
    if (previous !== null && Buffer.compare(Buffer.from(previous, "utf8"), Buffer.from(file.path, "utf8")) >= 0) throw new Error(`${label} paths are duplicate or unsorted`);
    previous = file.path;
  }
}

async function assertSafeExistingAncestry(root, target) {
  const relativePath = relative(root, target);
  if (relativePath.startsWith("..") || resolve(root, relativePath) !== target) throw new Error("Run directory escapes project root");
  let current = root;
  for (const component of ["", ...relativePath.split(sep).filter(Boolean)]) {
    if (component) current = resolve(current, component);
    try {
      const stats = await lstat(current);
      if (stats.isSymbolicLink()) throw new Error("Run directory ancestry contains a symlink or junction");
      if (!stats.isDirectory()) throw new Error("Run directory ancestry is not a directory");
    } catch (error) {
      if (error?.code === "ENOENT") return;
      throw error;
    }
  }
}

function resolveRequiredPath(value, label) {
  if (typeof value !== "string" || value.includes("\0")) throw new Error(`${label} is invalid`);
  return resolve(value);
}

async function main() {
  const options = parseCaptureArgs(process.argv.slice(2));
  const result = await runQualificationCapture(options);
  console.log(`Qualification comparison: ${result.output}`);
  console.log(`Raw evidence: ${result.runDirectory}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
