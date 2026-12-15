import { createHash } from "node:crypto";
import { lstat, open, readdir, readFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import { basename, dirname, extname, isAbsolute, join, parse, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import electronViteConfig from "../electron.vite.config.ts";
import { ADDITIONAL_CINEMATIC_SOURCES } from "./theme-cinematic-sources.mjs";
import { validateCinematicMotionRecord } from "./validate-theme-assets.mjs";
import {
  expectedResourceManifestBytes,
  expectedResourceManifestSha256
} from "../src/main/provisioning/resourceManifest.generated.ts";

const PROJECT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const RELEASE_VERSION = JSON.parse(await readFile(join(PROJECT_ROOT, "package.json"), "utf8")).version;
const ARTIFACT_TEMPLATE = "WallTouch-Setup-${version}-UNSIGNED-DEV.${ext}";
const INSTALLER_PATTERN = /^WallTouch-Setup-(.+)-UNSIGNED-DEV\.exe$/;
const MAIN_BUNDLED_DEPENDENCIES = ["@modelcontextprotocol/sdk", "fast-xml-parser", "write-file-atomic", "zod"];
const APPROVED_VENDOR_DEPENDENCY = Object.freeze({
  directPath: "node_modules/fast-xml-parser",
  directVersion: "5.11.1",
  transitivePath: "node_modules/is-unsafe",
  transitiveRange: "^2.0.0",
  transitiveVersion: "2.0.2"
});
const APPROVED_VENDOR_CURL_WGET_BLOCK = String.raw`  {
    id: "shell-curl-wget",
    description: "curl/wget with URL or flags — can exfiltrate data or download payloads",
    // Require a URL scheme (http/https/ftp) or a flag (-) to reduce false positives
    // "curl is a tool" won't match; "curl http://..." or "curl -s ..." will
    pattern: /\b(?:curl|wget)\s+(?:https?:\/\/|ftp:\/\/|-)/i
  }
`;
const APPROVED_VENDOR_CURL_WGET_BLOCK_BYTES = 351;
const APPROVED_VENDOR_CURL_WGET_BLOCK_SHA256 = "286883ac876c9f20da6b615ece9b70a9890abd7d9b6ba88579ac70cc6adafb77";

const RESOURCE_MANIFEST_NAME = "RESOURCE-MANIFEST.json";
const TRAFFIC_PROVENANCE_PATH = "traffic-lab/traffic-lab-manifest.json";
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const RESOURCE_MEDIA_TYPES = new Set([
  "text/css; charset=utf-8",
  "text/html; charset=utf-8",
  "text/javascript; charset=utf-8",
  "image/jpeg",
  "application/json; charset=utf-8",
  "image/png",
  "text/plain; charset=utf-8",
  "image/svg+xml",
  "image/webp",
  "font/woff",
  "font/woff2"
]);
const TRAFFIC_ALLOWED_EXTENSIONS = new Set([".css", ".html", ".js", ".jpeg", ".jpg", ".json", ".png", ".svg", ".webp", ".woff", ".woff2"]);
const ASAR_REQUIRED_FILES = new Set([
  "package.json",
  "dist-release/build-manifest.json",
  "dist-release/main/index.js",
  "dist-release/preload/audio.cjs",
  "dist-release/preload/dock.cjs",
  "dist-release/preload/shell.cjs",
  "dist-release/renderer/audio.html",
  "dist-release/renderer/dock.html",
  "dist-release/renderer/shell.html",
  "dist-release/renderer/tv-share.html"
]);
// Exact approved font provenance is documented in docs/theme-art/fonts/LICENSES.md.
const APPROVED_TTF_FAMILIES = [
  {
    family: "BarlowCondensed",
    licenseSha256: "186d750eb496a4c17a76385f82be6aea2ac1cf2de074a811d63786cf374ea73f",
    faces: {
      ExtraLight: "19e3c4a81dc7fcee8c38ab6be3819fcc45d3f3822f011ac7b4bd550e6502b80f",
      SemiBold: "7b619d14bc2327509a9ef32b0890f709626f7ecc9ff61191c2a4314c5499d2d9"
    }
  },
  {
    family: "ChakraPetch",
    licenseSha256: "13831d02389d917d22fcfa6c79f98f8acbf61d230add0e73a4d4dc5f3bfb9e56",
    faces: { SemiBold: "45264de3204ddbd5fb3e14a2402acd5c630d16650ae5fc221d2c52da46a6734b" }
  }
];
const CINEMATIC_RECORD_SOURCES = [
  ...Object.values(ADDITIONAL_CINEMATIC_SOURCES),
  { loopPath: "living-canopy-cinematic/loop.mp4", renderRecordPath: "docs/theme-art/motion/living-canopy-cinematic/render.json", sourceRelativePath: "living-canopy/environment-v2.webp" },
  { loopPath: "aurora-falls-cinematic/loop.mp4", renderRecordPath: "docs/theme-art/motion/aurora-falls-cinematic/render.json", sourceRelativePath: "aurora-falls-cinematic/environment-v1.webp" }
];

function fontAssetPattern(family, face) {
  return new RegExp(`^dist-release/renderer/assets/${family}-${face}-[A-Za-z0-9_-]+\\.ttf$`);
}

async function validateAsarCinematics(entries) {
  const videos = entries.filter(entry => extname(entry.path) === ".mp4");
  if (!videos.length) return new Set();
  const records = await Promise.all(CINEMATIC_RECORD_SOURCES.map(async authority => ({
    authority,
    record: requireRecord(parseJson(await readFile(join(PROJECT_ROOT, authority.renderRecordPath), "utf8"), "cinematic render record"), "cinematic render record")
  })));
  const approvedPaths = new Set();
  const includedLoops = new Set();
  for (const entry of videos) {
    const digest = sha256(entry.bytes);
    const candidate = records.find(({ authority, record }) => record.sha256 === digest &&
      new RegExp(`^dist-release/renderer/assets/${basename(authority.loopPath, ".mp4")}-[A-Za-z0-9_-]+\\.mp4$`).test(entry.path));
    if (!candidate) fail(`app.asar contains an unapproved cinematic asset: ${entry.path}.`);
    if (includedLoops.has(candidate.authority.loopPath)) fail(`app.asar contains a duplicate cinematic asset: ${entry.path}.`);
    const sourceBytes = await readFile(join(PROJECT_ROOT, "src/renderer/assets/themes", candidate.authority.sourceRelativePath));
    validateCinematicMotionRecord(candidate.record, entry.bytes, sourceBytes);
    includedLoops.add(candidate.authority.loopPath);
    approvedPaths.add(entry.path);
  }
  return approvedPaths;
}

function fail(message) {
  throw new Error(`Package verification failed: ${message}`);
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireRecord(value, label) {
  if (!isRecord(value)) fail(`${label} must be an object.`);
  return value;
}

function sameArray(actual, expected) {
  return Array.isArray(actual) && actual.length === expected.length && actual.every((value, index) => value === expected[index]);
}

function validateExactReleasePipeline(scripts) {
  const packageScript = scripts["package:win"];
  if (typeof packageScript !== "string") fail('scripts["package:win"] must be a string.');
  if (packageScript.includes("npm run package:win")) fail("scripts.package:win must not call itself.");
  if (/\b(?:del|rm|rmdir|remove-item)\b/i.test(packageScript)) fail("scripts.package:win must not delete prior release output.");
  const steps = packageScript.split("&&").map((step) => step.trim());
  const expected = [
    "npm run resources:manifest",
    "npm run check",
    "electron-builder --win nsis --x64",
    "node scripts/verify-package.mjs",
    "node scripts/write-sha256.mjs"
  ];
  if (!sameArray(steps, expected)) fail("scripts.package:win must check, build x64 NSIS, verify resources, then write the checksum.");

  const check = scripts.check;
  if (typeof check !== "string" || !sameArray(check.split("&&").map((step) => step.trim()), [
    "npm run lint",
    "npm run test",
    "npm run validate:display-watch",
    "npm run validate:audio",
    "npm run validate:themes -- --proof-review-policy defer",
    "npm run build:unsigned-dev",
    "npm run smoke:release"
  ])) {
    fail("scripts.check must run lint, tests, resource validators with explicit unsigned-development proof deferral, the unsigned-development release build, and the release startup smoke in order.");
  }
}

export function validatePackageContract(packageJson, viteConfig) {
  const pkg = requireRecord(packageJson, "package.json");
  if (pkg.version !== RELEASE_VERSION) fail(`package version must be ${RELEASE_VERSION}.`);

  const scripts = requireRecord(pkg.scripts, "scripts");
  validateExactReleasePipeline(scripts);

  const build = requireRecord(pkg.build, "build");
  if (build.artifactName !== ARTIFACT_TEMPLATE) fail(`build.artifactName must be ${ARTIFACT_TEMPLATE}.`);
  if (build.asar !== true) fail("build.asar must be true.");
  if (!sameArray(build.files, ["dist-release/**/*", "package.json", "!**/node_modules/**"])) {
    fail("build.files must package only production output and package.json while explicitly excluding node_modules.");
  }

  const config = requireRecord(viteConfig, "electron.vite.config.ts");
  const main = requireRecord(config.main, "electron.vite.config.ts main");
  const mainBuild = requireRecord(main.build, "electron.vite.config.ts main.build");
  const externalizeDeps = requireRecord(mainBuild.externalizeDeps, "electron.vite.config.ts main.build.externalizeDeps");
  if (!sameArray(Object.keys(externalizeDeps).sort(), ["exclude"]) || !sameArray(externalizeDeps.exclude, MAIN_BUNDLED_DEPENDENCIES)) {
    fail(`electron.vite.config.ts must bundle exactly these main dependencies through build.externalizeDeps.exclude: ${MAIN_BUNDLED_DEPENDENCIES.join(", ")}.`);
  }

  const extraResources = build.extraResources;
  const expectedResourceCopy = { from: "resources", to: "resources", filter: ["**/*", "!display-watch/**/*"] };
  const expectedDisplayWatchCopy = { from: "resources/display-watch", to: "display-watch", filter: ["**/*"] };
  if (!Array.isArray(extraResources) || extraResources.length !== 3 || !isRecord(extraResources[0]) || !isRecord(extraResources[1]) ||
      extraResources[0].from !== expectedResourceCopy.from || extraResources[0].to !== expectedResourceCopy.to ||
      !sameArray(extraResources[0].filter, expectedResourceCopy.filter) ||
      extraResources[1].from !== expectedDisplayWatchCopy.from || extraResources[1].to !== expectedDisplayWatchCopy.to ||
      !sameArray(extraResources[1].filter, expectedDisplayWatchCopy.filter) ||
      !isRecord(extraResources[2]) || extraResources[2].from !== "node_modules/playwright-core" ||
      extraResources[2].to !== "browser-automation/playwright-core" || !sameArray(extraResources[2].filter, ["**/*"])) {
    fail("build.extraResources must copy manifested resources and the independently verified display watcher to their runtime paths.");
  }

  const nsis = requireRecord(build.nsis, "build.nsis");
  const requiredNsiValues = {
    oneClick: true,
    perMachine: false,
    runAfterFinish: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: "WallTouch Command Center",
    deleteAppDataOnUninstall: false
  };
  for (const [key, expected] of Object.entries(requiredNsiValues)) {
    if (nsis[key] !== expected) fail(`build.nsis.${key} must be ${JSON.stringify(expected)}.`);
  }
  if (nsis.allowToChangeInstallationDirectory === true) fail("build.nsis.allowToChangeInstallationDirectory cannot be true for one-click install.");

  const win = requireRecord(build.win, "build.win");
  if (!sameArray(win.target, ["nsis"])) fail("build.win.target must be only nsis; the release pipeline supplies --x64.");
  if (win.icon !== "build/icon.png") fail("build.win.icon must be build/icon.png so Windows never falls back to generic Electron branding.");
}

export function validateApprovedVendorDependencyLock(packageLock) {
  const lock = requireRecord(packageLock, "package-lock.json");
  const packages = requireRecord(lock.packages, "package-lock.json packages");
  const parser = requireRecord(packages[APPROVED_VENDOR_DEPENDENCY.directPath], "locked fast-xml-parser package");
  const parserDependencies = requireRecord(parser.dependencies, "locked fast-xml-parser dependencies");
  const unsafe = requireRecord(packages[APPROVED_VENDOR_DEPENDENCY.transitivePath], "locked is-unsafe package");
  if (parser.version !== APPROVED_VENDOR_DEPENDENCY.directVersion ||
      parserDependencies["is-unsafe"] !== APPROVED_VENDOR_DEPENDENCY.transitiveRange ||
      unsafe.version !== APPROVED_VENDOR_DEPENDENCY.transitiveVersion) {
    fail(`locked fast-xml-parser/is-unsafe dependency contract must remain ${APPROVED_VENDOR_DEPENDENCY.directVersion} -> ${APPROVED_VENDOR_DEPENDENCY.transitiveRange} -> ${APPROVED_VENDOR_DEPENDENCY.transitiveVersion}.`);
  }
}

export function defaultReleaseRoot() {
  return join(PROJECT_ROOT, "release");
}

export function assertSafeReleaseRoot(releaseRoot) {
  if (typeof releaseRoot !== "string" || releaseRoot.trim() === "") fail("release root must be a nonempty path.");
  const resolvedRoot = resolve(releaseRoot);
  if (resolvedRoot === parse(resolvedRoot).root) fail("release root cannot be a filesystem root.");
  return resolvedRoot;
}

async function lstatDirectory(path, label, testHooks) {
  let stats;
  try {
    stats = await lstat(path, { bigint: true });
  } catch {
    fail(`${label} is missing: ${path}`);
  }
  if (stats.isSymbolicLink()) fail(`${label} must not be a symlink or reparse point: ${path}`);
  if (!stats.isDirectory()) fail(`${label} must be a directory: ${path}`);
  if (testHooks?.forceDirectoryIdentityUnavailable || typeof stats.mode !== "bigint" || typeof stats.dev !== "bigint" || typeof stats.ino !== "bigint" || stats.dev === 0n || stats.ino === 0n) {
    fail(`${label} lacks stable directory identity: ${path}`);
  }
  return stats;
}

function matchesStableDirectory(initial, current) {
  return current.isDirectory() && !current.isSymbolicLink() && initial.mode === current.mode &&
    initial.dev === current.dev && initial.ino === current.ino;
}

function assertStableDirectory(initial, current, label, path) {
  if (!matchesStableDirectory(initial, current)) fail(`${label} ancestor changed during validation: ${path}`);
}

async function lstatFile(path, label) {
  let stats;
  try {
    stats = await lstat(path, { bigint: true });
  } catch {
    fail(`${label} is missing: ${path}`);
  }
  if (stats.isSymbolicLink()) fail(`${label} must not be a symlink or reparse point: ${path}`);
  if (!stats.isFile()) fail(`${label} must be a regular file: ${path}`);
  if (stats.size === 0n) fail(`${label} must not be empty: ${path}`);
  if (typeof stats.dev !== "bigint" || typeof stats.ino !== "bigint" || typeof stats.mtimeNs !== "bigint" || typeof stats.ctimeNs !== "bigint" || stats.dev === 0n || stats.ino === 0n) {
    fail(`${label} lacks stable file identity metadata: ${path}`);
  }
  return stats;
}

function matchesStableFile(initial, current) {
  return current.isFile() && !current.isSymbolicLink() &&
    initial.dev === current.dev && initial.ino === current.ino && initial.size === current.size &&
    initial.mode === current.mode && initial.mtimeNs === current.mtimeNs && initial.ctimeNs === current.ctimeNs;
}

function assertStableFile(initial, current, label, path) {
  if (!matchesStableFile(initial, current)) fail(`${label} changed during validation: ${path}`);
}

async function openStableFile(path, label, afterLstat) {
  const assertExactLeafPath = async () => {
    const exactPath = await exactChild(dirname(path), basename(path));
    if (exactPath !== path) fail(`${label} exact path changed during validation: ${path}`);
  };
  await assertExactLeafPath();
  const initial = await lstatFile(path, label);
  if (afterLstat) await afterLstat(path);
  await assertExactLeafPath();
  let handle;
  try {
    handle = await open(path, "r");
  } catch {
    fail(`${label} could not be opened: ${path}`);
  }
  try {
    assertStableFile(initial, await handle.stat({ bigint: true }), label, path);
  } catch (error) {
    await handle.close();
    throw error;
  }
  return { handle, initial };
}

async function revalidateOpenFile(path, label, opened) {
  const exactPath = await exactChild(dirname(path), basename(path));
  if (exactPath !== path) fail(`${label} exact path changed during validation: ${path}`);
  assertStableFile(opened.initial, await opened.handle.stat({ bigint: true }), label, path);
  assertStableFile(opened.initial, await lstatFile(path, label), label, path);
}

async function readOpenFileFromStart(path, label, opened) {
  const byteLength = Number(opened.initial.size);
  if (!Number.isSafeInteger(byteLength) || byteLength <= 0) fail(`${label} has an unsafe byte count: ${path}`);
  const bytes = Buffer.allocUnsafe(byteLength);
  let offset = 0;
  while (offset < byteLength) {
    const { bytesRead } = await opened.handle.read(bytes, offset, byteLength - offset, offset);
    if (bytesRead <= 0) fail(`${label} changed while it was read: ${path}`);
    offset += bytesRead;
  }
  await revalidateOpenFile(path, label, opened);
  return bytes;
}

async function readAndRevalidateOpenFile(path, label, opened) {
  try {
    return await readOpenFileFromStart(path, label, opened);
  } finally {
    await opened.handle.close();
  }
}

async function validateStableResourceFile(path, label, parentChain, options) {
  await parentChain.revalidate();
  const opened = await openStableFile(path, label, options.testHooks?.afterResourceLstat);
  return { opened, parentChain, path, label };
}

async function exactChild(parent, childName) {
  const entries = await readdir(parent, { withFileTypes: true });
  const exact = entries.filter((entry) => entry.name === childName);
  if (exact.length === 1) return join(parent, childName);
  if (exact.length > 1) fail(`expected exactly one entry named ${childName} under ${parent}.`);
  const wrongCase = entries.find((entry) => entry.name.toLocaleLowerCase("en-US") === childName.toLocaleLowerCase("en-US"));
  if (wrongCase) fail(`expected exact case ${childName} under ${parent}, found ${wrongCase.name}.`);
  fail(`expected ${childName} under ${parent}.`);
}

async function captureDirectoryChain(root, label, segments = [], testHooks) {
  const target = resolve(root, ...segments);
  const rootPath = parse(target).root;
  if (process.platform === "win32" && (target.startsWith("\\\\") || target.startsWith("\\\\?\\") || !/^[A-Za-z]:\\$/.test(rootPath))) {
    fail(`cannot safely validate a UNC, device, or network root: ${target}`);
  }
  const relativeSegments = relative(rootPath, target).split(/[\\/]+/).filter(Boolean);
  if (relativeSegments.some((segment) => segment === "." || segment === "..")) fail(`unsafe directory ancestry: ${target}`);
  const entries = [{ path: rootPath, name: null, label: `${label}/filesystem-root`, stats: await lstatDirectory(rootPath, `${label}/filesystem-root`, testHooks) }];
  let current = rootPath;
  for (const segment of relativeSegments) {
    current = await exactChild(current, segment);
    entries.push({ path: current, name: segment, label: `${label}/${segment}`, stats: await lstatDirectory(current, `${label}/${segment}`, testHooks) });
  }
  return createDirectoryChain(entries, testHooks);
}

function createDirectoryChain(entries, testHooks) {
  return {
    path: entries.at(-1).path,
    entries,
    testHooks,
    async revalidate() {
      for (let index = 0; index < entries.length; index += 1) {
        const entry = entries[index];
        if (index > 0) {
          const parent = entries[index - 1];
          const exactPath = await exactChild(parent.path, entry.name);
          if (exactPath !== entry.path) fail(`${entry.label} exact path changed during validation.`);
        }
        assertStableDirectory(entry.stats, await lstatDirectory(entry.path, entry.label, testHooks), entry.label, entry.path);
      }
    }
  };
}

async function extendDirectoryChain(chain, label, segments) {
  await chain.revalidate();
  const entries = chain.entries.map((entry) => ({ ...entry }));
  let current = chain.path;
  for (const segment of segments) {
    current = await exactChild(current, segment);
    entries.push({ path: current, name: segment, label: `${label}/${segment}`, stats: await lstatDirectory(current, `${label}/${segment}`, chain.testHooks) });
  }
  return createDirectoryChain(entries, chain.testHooks);
}

async function captureReleaseChain(root, testHooks) {
  return captureDirectoryChain(root, "release root", [], testHooks);
}

async function resolveExactRelativePath(root, relativePath) {
  let current = root;
  for (const component of relativePath.split("/")) current = await exactChild(current, component);
  return current;
}

async function collectResourceFiles(root, current = root, collected = [], directories = new Set([""])) {
  const entries = await readdir(current, { withFileTypes: true });
  for (const entry of entries) {
    const path = join(current, entry.name);
    const relativePath = relative(root, path).split("\\").join("/");
    const stats = await lstat(path);
    if (stats.isSymbolicLink()) fail(`resource tree contains a symlink or reparse point: ${relativePath}`);
    if (stats.isDirectory()) {
      directories.add(relativePath);
      await collectResourceFiles(root, path, collected, directories);
      continue;
    }
    if (!stats.isFile()) fail(`resource tree contains a non-regular entry: ${relativePath}`);
    collected.push(relativePath);
  }
  return { files: collected, directories };
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function assertSafeManifestPath(path, label) {
  if (typeof path !== "string" || path === "" || isAbsolute(path) || path.includes("\\") ||
      path.split("/").some((segment) => segment === "" || segment === "." || segment === ".." || segment.includes(":"))) {
    fail(`${label} contains an unsafe path: ${String(path)}.`);
  }
}

function assertUniqueSortedPaths(paths, label) {
  const seen = new Set();
  for (const path of paths) {
    assertSafeManifestPath(path, label);
    const folded = path.normalize("NFC").toLocaleLowerCase("en-US");
    if (seen.has(folded)) fail(`${label} contains a duplicate case-insensitive path: ${path}.`);
    seen.add(folded);
  }
  if (!sameArray(paths, [...paths].sort())) fail(`${label} paths must be sorted.`);
}

function isForbiddenProductionPath(path) {
  const lower = path.toLocaleLowerCase("en-US");
  const segments = lower.split("/");
  const extension = extname(lower);
  const stem = basename(lower, extension);
  return lower.endsWith(".map") || segments.some((segment) => segment === "src" || segment === "source" || segment === "node_modules" || segment === "test" || segment === "tests") ||
    /(?:^|[-_.])tests?(?:$|[-_.])/.test(stem) || /\.(?:spec|test)\.[^.]+$/i.test(lower);
}

function parseCanonicalJson(bytes, label) {
  let value;
  const text = bytes.toString("utf8");
  try {
    value = JSON.parse(text);
  } catch {
    fail(`${label} must contain valid JSON.`);
  }
  if (`${JSON.stringify(value, null, 2)}\n` !== text) fail(`${label} must be canonical LF JSON.`);
  return value;
}

function parseJson(bytes, label) {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    fail(`${label} must contain valid JSON.`);
  }
}

function parseResourceManifest(bytes, expected) {
  if (!Number.isSafeInteger(expected?.bytes) || expected.bytes <= 0 || !SHA256_PATTERN.test(expected?.sha256 ?? "")) {
    fail("compiled resource manifest expectation is invalid.");
  }
  if (bytes.byteLength !== expected.bytes) fail(`resource manifest byte count does not match the compiled expectation; expected ${expected.bytes}, found ${bytes.byteLength}.`);
  if (sha256(bytes) !== expected.sha256) fail("resource manifest digest does not match the compiled SHA-256 expectation.");
  const manifest = requireRecord(parseCanonicalJson(bytes, "resource manifest"), "resource manifest");
  if (!sameArray(Object.keys(manifest).sort(), ["files", "version"])) fail("resource manifest has unexpected fields.");
  if (manifest.version !== 1 || !Array.isArray(manifest.files) || manifest.files.length === 0) fail("resource manifest schema is invalid.");
  const paths = [];
  for (const entry of manifest.files) {
    const file = requireRecord(entry, "resource manifest file");
    if (!sameArray(Object.keys(file).sort(), ["bytes", "mediaType", "path", "sha256"]) ||
        !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || !RESOURCE_MEDIA_TYPES.has(file.mediaType) || !SHA256_PATTERN.test(file.sha256)) {
      fail("resource manifest file schema is invalid.");
    }
    if (file.path === RESOURCE_MANIFEST_NAME) fail("resource manifest cannot list itself.");
    paths.push(file.path);
  }
  assertUniqueSortedPaths(paths, "resource manifest");
  if (!paths.includes(TRAFFIC_PROVENANCE_PATH)) fail("resource manifest must list Traffic Lab provenance.");
  return manifest;
}

function updateFramedHash(hash, path, bytes) {
  const pathBytes = Buffer.from(path, "utf8");
  const pathLength = Buffer.alloc(4);
  pathLength.writeUInt32BE(pathBytes.byteLength);
  const fileLength = Buffer.alloc(8);
  fileLength.writeBigUInt64BE(BigInt(bytes.byteLength));
  hash.update(pathLength).update(pathBytes).update(fileLength).update(bytes);
}

function verifyTrafficProvenance(bytes, resourceManifest, verifiedBytes) {
  const provenance = requireRecord(parseCanonicalJson(bytes, "Traffic Lab provenance manifest"), "Traffic Lab provenance manifest");
  const expectedKeys = ["bundleSha256", "files", "inputSha256", "nodeVersion", "npmVersion", "owner", "version"].sort();
  if (!sameArray(Object.keys(provenance).sort(), expectedKeys) || provenance.version !== 1 || provenance.owner !== "WallTouch Traffic Lab import" ||
      !SHA256_PATTERN.test(provenance.inputSha256) || !SHA256_PATTERN.test(provenance.bundleSha256) ||
      !/^v\d+\.\d+\.\d+$/.test(provenance.nodeVersion) || !/^\d+\.\d+\.\d+$/.test(provenance.npmVersion) || !Array.isArray(provenance.files)) {
    fail("Traffic Lab provenance manifest schema is invalid.");
  }
  const paths = provenance.files.map((entry) => entry?.path);
  assertUniqueSortedPaths(paths, "Traffic Lab provenance manifest");
  const manifestTrafficPaths = resourceManifest.files.filter((entry) => entry.path.startsWith("traffic-lab/app/")).map((entry) => entry.path.slice("traffic-lab/app/".length));
  if (!sameArray(paths, manifestTrafficPaths)) fail("Traffic Lab provenance files do not match the resource manifest bundle.");
  const bundleHash = createHash("sha256").update("walltouch:traffic-lab-bundle:v1\0", "utf8");
  for (const entry of provenance.files) {
    const file = requireRecord(entry, "Traffic Lab provenance file");
    if (!sameArray(Object.keys(file).sort(), ["bytes", "path", "sha256"]) || !Number.isSafeInteger(file.bytes) || file.bytes <= 0 || !SHA256_PATTERN.test(file.sha256)) {
      fail("Traffic Lab provenance file schema is invalid.");
    }
    if (!TRAFFIC_ALLOWED_EXTENSIONS.has(extname(file.path).toLocaleLowerCase("en-US")) || isForbiddenProductionPath(file.path)) {
      fail(`Traffic Lab bundle contains a forbidden source, test, source-map, or node_modules path: ${file.path}.`);
    }
    const resourcePath = `traffic-lab/app/${file.path}`;
    const contents = verifiedBytes.get(resourcePath);
    if (!contents || contents.byteLength !== file.bytes || sha256(contents) !== file.sha256) fail(`Traffic Lab provenance does not verify ${file.path}.`);
    updateFramedHash(bundleHash, file.path, contents);
  }
  if (bundleHash.digest("hex") !== provenance.bundleSha256) fail("Traffic Lab provenance bundle digest is invalid.");
}

function assertManifestInventory(collected, manifest) {
  const foundFiles = [...collected.files].sort();
  const expectedFiles = [RESOURCE_MANIFEST_NAME, ...manifest.files.map((entry) => entry.path)].sort();
  if (!sameArray(foundFiles, expectedFiles)) fail(`resource tree files must match the complete manifest; found ${foundFiles.join(", ") || "none"}.`);
  const expectedDirectories = new Set([""]);
  for (const path of expectedFiles) {
    const segments = path.split("/").slice(0, -1);
    for (let length = 1; length <= segments.length; length += 1) expectedDirectories.add(segments.slice(0, length).join("/"));
  }
  for (const directory of collected.directories) if (!expectedDirectories.has(directory)) fail(`unexpected resource directory: ${directory}.`);
}

function assertNoProhibitedInstallerCapabilities(text, label) {
  if (/\bRunAs\b|#requires\s+-RunAsAdministrator|Start-Process[^\r\n]*-Verb\s+RunAs/i.test(text)) {
    fail(`${label} contains a prohibited elevation or RunAs capability.`);
  }
  if (/\b(?:Invoke-WebRequest|Invoke-RestMethod|Start-BitsTransfer|bitsadmin)\b|\b(?:curl|wget)(?:\.exe)?\b|\.DownloadFile\s*\(|\bSystem\.Net\.WebClient\b|https?:\/\/[^\s"']+\.exe\b/i.test(text)) {
    fail(`${label} contains a prohibited direct installer download capability.`);
  }
}

export async function validatePackagedResources(releaseRoot = defaultReleaseRoot(), options = {}) {
  const root = assertSafeReleaseRoot(releaseRoot);
  const releaseChain = await captureReleaseChain(root, options.testHooks);
  if (options.testHooks?.afterReleaseRootBaseline) await options.testHooks.afterReleaseRootBaseline(root);
  await releaseChain.revalidate();
  const resourceChain = await extendDirectoryChain(releaseChain, "packaged resources", ["win-unpacked", "resources", "resources"]);
  const resourceRoot = resourceChain.path;
  await resourceChain.revalidate();
  const expectedManifest = options.expectedManifest ?? {
    bytes: expectedResourceManifestBytes,
    sha256: expectedResourceManifestSha256
  };
  const stableFiles = [];
  try {
    const manifestPath = await exactChild(resourceRoot, RESOURCE_MANIFEST_NAME);
    const manifestOpened = await openStableFile(manifestPath, "resource manifest", options.testHooks?.afterManifestLstat);
    stableFiles.push({ path: manifestPath, label: "resource manifest", opened: manifestOpened, parentChain: resourceChain, record: null });
    await resourceChain.revalidate();
    const manifestBytes = await readOpenFileFromStart(manifestPath, "resource manifest", manifestOpened);
    const manifest = parseResourceManifest(manifestBytes, expectedManifest);
    await resourceChain.revalidate();
    assertManifestInventory(await collectResourceFiles(resourceRoot), manifest);
    const verifiedBytes = new Map();
    for (const record of manifest.files) {
      const relativePath = record.path;
      const exactPath = await resolveExactRelativePath(resourceRoot, relativePath);
      const parentSegments = relativePath.split("/").slice(0, -1);
      const parentChain = await extendDirectoryChain(resourceChain, `manifest resource parent ${relativePath}`, parentSegments);
      if (options.testHooks?.afterResourceParentBaseline) await options.testHooks.afterResourceParentBaseline(exactPath, parentChain.path);
      const stableFile = await validateStableResourceFile(exactPath, `manifest resource ${relativePath}`, parentChain, options);
      stableFiles.push({ ...stableFile, record });
      await parentChain.revalidate();
      const bytes = await readOpenFileFromStart(exactPath, stableFile.label, stableFile.opened);
      await parentChain.revalidate();
      if (bytes.byteLength !== record.bytes) fail(`manifest resource ${relativePath} byte count mismatch.`);
      if (sha256(bytes) !== record.sha256) fail(`manifest resource ${relativePath} SHA-256 hash mismatch.`);
      verifiedBytes.set(relativePath, bytes);
    }
    verifyTrafficProvenance(verifiedBytes.get(TRAFFIC_PROVENANCE_PATH), manifest, verifiedBytes);
    const provisioningBytes = verifiedBytes.get("provisioning/walltouch-provision.ps1");
    if (!provisioningBytes) fail("resource manifest must list packaged provisioning PowerShell.");
    assertNoProhibitedInstallerCapabilities(provisioningBytes.toString("utf8"), "packaged provisioning PowerShell");

    for (const stable of stableFiles) {
      await stable.parentChain.revalidate();
      const bytes = await readOpenFileFromStart(stable.path, stable.label, stable.opened);
      if (stable.record) {
        if (bytes.byteLength !== stable.record.bytes || sha256(bytes) !== stable.record.sha256) fail(`${stable.label} changed after verification.`);
      } else if (bytes.byteLength !== expectedManifest.bytes || sha256(bytes) !== expectedManifest.sha256) {
        fail("resource manifest changed after verification.");
      }
    }
    assertManifestInventory(await collectResourceFiles(resourceRoot), manifest);
    for (const stable of stableFiles) {
      await stable.parentChain.revalidate();
      await revalidateOpenFile(stable.path, stable.label, stable.opened);
    }
    await releaseChain.revalidate();
    await resourceChain.revalidate();
    assertManifestInventory(await collectResourceFiles(resourceRoot), manifest);
  } finally {
    await Promise.allSettled(stableFiles.map((stable) => stable.opened.handle.close()));
  }
}

export async function validatePackagedDisplayWatch(releaseRoot = defaultReleaseRoot(), options = {}) {
  const root = assertSafeReleaseRoot(releaseRoot);
  const releaseChain = await captureReleaseChain(root, options.testHooks);
  const displayChain = await extendDirectoryChain(releaseChain, "packaged display watcher", ["win-unpacked", "resources", "display-watch"]);
  const inventory = await collectResourceFiles(displayChain.path);
  if (!sameArray([...inventory.files].sort(), ["WallTouch.DisplayWatch.exe", "manifest.json"]) ||
      !sameArray([...inventory.directories].sort(), [""])) {
    fail("packaged display watcher must contain exactly its executable and manifest.");
  }
  const sourceManifest = requireRecord(parseJson(
    await readFile(join(PROJECT_ROOT, "resources", "display-watch", "manifest.json")),
    "source display watcher manifest"
  ), "source display watcher manifest");
  const manifestPath = await exactChild(displayChain.path, "manifest.json");
  const manifestOpened = await openStableFile(manifestPath, "packaged display watcher manifest");
  const executablePath = await exactChild(displayChain.path, "WallTouch.DisplayWatch.exe");
  const executableOpened = await openStableFile(executablePath, "packaged display watcher executable");
  try {
    const packagedManifestBytes = await readAndRevalidateOpenFile(manifestPath, "packaged display watcher manifest", manifestOpened);
    const packagedManifest = requireRecord(parseJson(packagedManifestBytes, "packaged display watcher manifest"), "packaged display watcher manifest");
    if (JSON.stringify(packagedManifest) !== JSON.stringify(sourceManifest)) fail("packaged display watcher manifest differs from the verified source manifest.");
    if (
      packagedManifest.schemaVersion !== 1 ||
      packagedManifest.protocolVersion !== 1 ||
      packagedManifest.executable !== "WallTouch.DisplayWatch.exe" ||
      !SHA256_PATTERN.test(packagedManifest.executableSha256)
    ) fail("packaged display watcher manifest schema is invalid.");
    const executableBytes = await readAndRevalidateOpenFile(executablePath, "packaged display watcher executable", executableOpened);
    if (sha256(executableBytes) !== packagedManifest.executableSha256) fail("packaged display watcher executable digest mismatch.");
    await displayChain.revalidate();
    await releaseChain.revalidate();
  } finally {
    await Promise.allSettled([manifestOpened.handle.close(), executableOpened.handle.close()]);
  }
}

function parseAsarBytes(bytes) {
  try {
    if (bytes.byteLength < 16 || bytes.readUInt32LE(0) !== 4) fail("app.asar header is invalid.");
    const headerSize = bytes.readUInt32LE(4);
    if (headerSize < 8 || 8 + headerSize > bytes.byteLength) fail("app.asar header size is invalid.");
    const headerBytes = bytes.subarray(8, 8 + headerSize);
    const payloadSize = headerBytes.readUInt32LE(0);
    const jsonLength = headerBytes.readInt32LE(4);
    if (payloadSize > headerSize - 4 || jsonLength <= 0 || 8 + jsonLength > headerSize) fail("app.asar header payload is invalid.");
    const header = requireRecord(JSON.parse(headerBytes.subarray(8, 8 + jsonLength).toString("utf8")), "app.asar header");
    const dataStart = 8 + headerSize;
    const files = new Map();
    const walk = (node, prefix = "") => {
      const directory = requireRecord(node, `app.asar directory ${prefix || "."}`);
      const children = requireRecord(directory.files, `app.asar directory files ${prefix || "."}`);
      for (const [name, rawChild] of Object.entries(children)) {
        if (!name || name === "." || name === ".." || name.includes("/") || name.includes("\\") || name.includes(":")) fail(`app.asar contains an unsafe entry name: ${name}.`);
        const path = prefix ? `${prefix}/${name}` : name;
        const child = requireRecord(rawChild, `app.asar entry ${path}`);
        if (Object.hasOwn(child, "link")) fail(`app.asar contains a prohibited symlink: ${path}.`);
        if (Object.hasOwn(child, "files")) {
          walk(child, path);
          continue;
        }
        if (child.unpacked === true) fail(`app.asar contains an unpacked entry: ${path}.`);
        if (!Number.isSafeInteger(child.size) || child.size < 0 || typeof child.offset !== "string" || !/^\d+$/.test(child.offset)) fail(`app.asar file metadata is invalid: ${path}.`);
        const offset = Number(child.offset);
        if (!Number.isSafeInteger(offset) || dataStart + offset + child.size > bytes.byteLength) fail(`app.asar file bounds are invalid: ${path}.`);
        if (files.has(path.normalize("NFC").toLocaleLowerCase("en-US"))) fail(`app.asar contains a duplicate case-insensitive path: ${path}.`);
        files.set(path.normalize("NFC").toLocaleLowerCase("en-US"), { path, bytes: bytes.subarray(dataStart + offset, dataStart + offset + child.size) });
      }
    };
    walk(header);
    return [...files.values()];
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("Package verification failed:")) throw error;
    fail(`app.asar could not be parsed: ${error instanceof Error ? error.message : String(error)}.`);
  }
}

async function validateAsarLayout(entries) {
  const paths = entries.map((entry) => entry.path).sort();
  assertUniqueSortedPaths(paths, "app.asar");
  for (const required of ASAR_REQUIRED_FILES) if (!paths.includes(required)) fail(`app.asar is missing required application file ${required}.`);
  const cinematicPaths = await validateAsarCinematics(entries);
  for (const path of paths) {
    if (isForbiddenProductionPath(path)) fail(`app.asar contains a prohibited source, test, source-map, or node_modules path: ${path}.`);
    const allowed = ASAR_REQUIRED_FILES.has(path) ||
      APPROVED_TTF_FAMILIES.some(({ family, faces }) => path === `dist-release/renderer/font-licenses/${family}-OFL.txt` ||
        Object.keys(faces).some(face => fontAssetPattern(family, face).test(path))) ||
      cinematicPaths.has(path) ||
      path === "dist-release/renderer/excalidraw/FONT-NOTICES.txt" ||
      /^dist-release\/preload\/[A-Za-z0-9_-]+\.cjs$/.test(path) ||
      /^dist-release\/renderer\/excalidraw\/fonts\/(?:Assistant|Cascadia|ComicShanns|Excalifont|Liberation|Lilita|Nunito|Virgil|Xiaolai)\/[A-Za-z0-9._-]+\.woff2$/.test(path) ||
      /^dist-release\/renderer\/assets\/[^/]+\.(?:css|js|jpe?g|png|svg|wav|webp|woff2?)$/.test(path);
    if (!allowed) fail(`app.asar contains an unexpected application file: ${path}.`);
  }
  for (const { family, faces, licenseSha256 } of APPROVED_TTF_FAMILIES) {
    const license = entries.find(entry => entry.path === `dist-release/renderer/font-licenses/${family}-OFL.txt`);
    let includedFaces = 0;
    for (const [face, digest] of Object.entries(faces)) {
      const fonts = entries.filter(entry => fontAssetPattern(family, face).test(entry.path));
      if (fonts.length > 1) fail(`${family}-${face} font must be packaged exactly once.`);
      if (!fonts.length) continue;
      includedFaces++;
      if (!license) fail(`${family} font must be packaged with its license.`);
      if (sha256(fonts[0].bytes) !== digest) fail(`${family}-${face} font digest does not match the approved bundled font.`);
    }
    if (license && !includedFaces) fail(`${family} font license has no approved bundled font.`);
    if (license && sha256(license.bytes) !== licenseSha256) fail(`${family} font license digest does not match the bundled OFL notice.`);
  }
  if (!paths.some((path) => /^dist-release\/renderer\/assets\/[^/]+\.js$/.test(path)) || !paths.some((path) => /^dist-release\/renderer\/assets\/[^/]+\.css$/.test(path))) {
    fail("app.asar must contain renderer JavaScript and CSS assets.");
  }
}

function entryText(byPath, path) {
  const entry = byPath.get(path);
  if (!entry) fail(`app.asar is missing ${path}.`);
  return entry.bytes.toString("utf8");
}

function assertNoBareMainDependencyImports(main) {
  const importPattern = /(?:^|\n)\s*import\s+(?:[^"'\n]+?\s+from\s+)?["']([^"']+)["']/g;
  for (const match of main.matchAll(importPattern)) {
    const specifier = match[1];
    if (specifier !== "electron" && !isBuiltin(specifier)) {
      fail(`app.asar main bundle contains a bare external dependency import without packaged node_modules: ${specifier}.`);
    }
  }
}

function redactApprovedVendorCapabilityBlock(main) {
  const mainBytes = Buffer.from(main, "utf8");
  const approvedBytes = Buffer.from(APPROVED_VENDOR_CURL_WGET_BLOCK, "utf8");
  if (approvedBytes.byteLength !== APPROVED_VENDOR_CURL_WGET_BLOCK_BYTES ||
      sha256(approvedBytes) !== APPROVED_VENDOR_CURL_WGET_BLOCK_SHA256) {
    fail("internal approved is-unsafe vendor block identity is invalid.");
  }
  const first = mainBytes.indexOf(approvedBytes);
  const second = first < 0 ? -1 : mainBytes.indexOf(approvedBytes, first + approvedBytes.byteLength);
  if (first < 0 || second >= 0) {
    fail(`app.asar main bundle must contain exactly one approved is-unsafe ${APPROVED_VENDOR_DEPENDENCY.transitiveVersion} curl/wget detector block.`);
  }
  const redacted = Buffer.from(mainBytes);
  redacted.fill(0x20, first, first + approvedBytes.byteLength);
  return redacted.toString("utf8");
}

function validateAsarApplicationContract(entries, expectedManifest) {
  const byPath = new Map(entries.map((entry) => [entry.path, entry]));
  const packageJson = requireRecord(parseJson(entryText(byPath, "package.json"), "packaged package.json"), "packaged package.json");
  if (packageJson.name !== "walltouch-command-center" || packageJson.version !== RELEASE_VERSION || packageJson.main !== "dist-release/main/index.js") {
    fail("packaged package.json identity is invalid.");
  }
  const buildManifest = requireRecord(parseJson(entryText(byPath, "dist-release/build-manifest.json"), "packaged build manifest"), "packaged build manifest");
  if (
    buildManifest.schemaVersion !== 1 ||
    buildManifest.profile !== "release" ||
    !SHA256_PATTERN.test(buildManifest.fullBuildInputHash ?? "") ||
    !SHA256_PATTERN.test(buildManifest.bundleSha256 ?? "") ||
    !Array.isArray(buildManifest.bundleFiles) ||
    buildManifest.bundleFiles.length === 0
  ) fail("packaged release build identity is invalid.");
  const main = entryText(byPath, "dist-release/main/index.js");
  assertNoBareMainDependencyImports(main);
  const requiredMainMarkers = [
    "microsoftEdge",
    "chatgptDesktop",
    "trafficResearchLab",
    "applications:launch-chatgpt",
    "Microsoft.DesktopAppInstaller",
    "Microsoft.Edge",
    "9NT1R1C2HH7J",
    "http://127.0.0.1:47831/",
    String(expectedManifest.bytes),
    expectedManifest.sha256
  ];
  for (const marker of requiredMainMarkers) if (!main.includes(marker)) fail(`packaged applications integration marker is missing: ${marker}.`);
  const shellPreload = entryText(byPath, "dist-release/preload/shell.cjs");
  if (!shellPreload.includes("applications:launch-chatgpt")) fail("packaged applications integration marker is missing from the shell preload.");
  const rendererText = entries.filter((entry) => entry.path.startsWith("dist-release/renderer/")).map((entry) => entry.bytes.toString("utf8")).join("\n");
  for (const marker of ["Official applications", "ChatGPT Desktop", "Traffic Research Lab", "Robinhood", "Microsoft Edge"]) {
    if (!rendererText.includes(marker)) fail(`packaged applications integration marker is missing: ${marker}.`);
  }
  for (const label of ["Calendar", "To-do", "News", "Photos", "Recipes", "ChatGPT", "Microsoft Edge", "Traffic Research Lab", "Pokemon", "Robinhood", "Settings"]) {
    if (!rendererText.includes(JSON.stringify(label))) fail(`packaged applications integration marker is missing: ${label}.`);
  }
  const redactedMain = redactApprovedVendorCapabilityBlock(main);
  const allText = entries.filter((entry) => /\.(?:html|js|json|mjs)$/.test(entry.path)).map((entry) => (
    entry.path === "dist-release/main/index.js" ? redactedMain : entry.bytes.toString("utf8")
  )).join("\n");
  assertNoProhibitedInstallerCapabilities(allText, "app.asar");
  if (/trafficLab(?:Fallback)?Port\s*=\s*0\b|TRAFFIC_LAB_RANDOM_PORT_FALLBACK/i.test(main)) fail("app.asar contains a prohibited Traffic Lab random-port fallback.");
  for (const entry of entries.filter((candidate) => candidate.path !== "dist-release/main/index.js")) {
    const text = entry.bytes.toString("utf8");
    if (text.includes("Microsoft.Edge") || text.includes("9NT1R1C2HH7J") || text.includes("Microsoft.DesktopAppInstaller") || /(?:winget|msedge)\.exe/i.test(text)) {
      fail(`app.asar exposes a main-owned package ID or executable path outside main: ${entry.path}.`);
    }
    if (/applications:(?:launch|ensure)(?!-chatgpt)\b/i.test(text)) fail(`app.asar exposes a prohibited arbitrary launch ID capability: ${entry.path}.`);
  }
}

export async function validatePackagedApplication(releaseRoot = defaultReleaseRoot(), options = {}) {
  const root = assertSafeReleaseRoot(releaseRoot);
  const releaseChain = await captureReleaseChain(root, options.testHooks);
  await releaseChain.revalidate();
  const applicationChain = await extendDirectoryChain(releaseChain, "packaged application", ["win-unpacked", "resources"]);
  const asarPath = await exactChild(applicationChain.path, "app.asar");
  const entries = await readdir(applicationChain.path, { withFileTypes: true });
  if (entries.some((entry) => entry.name.toLocaleLowerCase("en-US") === "app.asar.unpacked")) fail("packaged application must not contain app.asar.unpacked.");
  const opened = await openStableFile(asarPath, "app.asar", options.testHooks?.afterAsarLstat);
  await applicationChain.revalidate();
  const bytes = await readAndRevalidateOpenFile(asarPath, "app.asar", opened);
  await applicationChain.revalidate();
  const asarEntries = parseAsarBytes(bytes);
  await validateAsarLayout(asarEntries);
  validateAsarApplicationContract(asarEntries, options.expectedManifest ?? {
    bytes: expectedResourceManifestBytes,
    sha256: expectedResourceManifestSha256
  });
  await applicationChain.revalidate();
}

export async function openExpectedInstaller(releaseRoot = defaultReleaseRoot(), version = RELEASE_VERSION, options = {}) {
  const root = assertSafeReleaseRoot(releaseRoot);
  const releaseChain = await captureReleaseChain(root, options.testHooks);
  await releaseChain.revalidate();
  const entries = await readdir(root, { withFileTypes: true });
  await releaseChain.revalidate();
  const candidates = entries.filter((entry) => INSTALLER_PATTERN.test(entry.name));
  if (candidates.length !== 1) fail(`expected exactly one top-level WallTouch-Setup-*-UNSIGNED-DEV.exe installer, found ${candidates.length}.`);

  const candidate = candidates[0];
  const expectedName = `WallTouch-Setup-${version}-UNSIGNED-DEV.exe`;
  if (candidate.name !== expectedName) fail(`expected installer ${expectedName}, found ${candidate.name}.`);
  const installerPath = join(root, candidate.name);
  await releaseChain.revalidate();
  const opened = await openStableFile(installerPath, "installer", options.testHooks?.afterInstallerLstat);
  await releaseChain.revalidate();
  return {
    path: installerPath,
    handle: opened.handle,
    releaseChain,
    async revalidateInstaller() {
      const exactPath = await exactChild(root, expectedName);
      if (exactPath !== installerPath) fail(`installer exact path changed during validation: ${installerPath}`);
      assertStableFile(opened.initial, await opened.handle.stat({ bigint: true }), "installer", installerPath);
      assertStableFile(opened.initial, await lstatFile(installerPath, "installer"), "installer", installerPath);
    },
    async revalidate() {
      await releaseChain.revalidate();
      await this.revalidateInstaller();
    }
  };
}

export async function findExpectedInstaller(releaseRoot = defaultReleaseRoot(), version = RELEASE_VERSION, options = {}) {
  const installer = await openExpectedInstaller(releaseRoot, version, options);
  try {
    const probe = Buffer.alloc(1);
    const { bytesRead } = await installer.handle.read(probe, 0, 1, 0);
    if (bytesRead !== 1) fail(`installer must be readable and nonempty: ${installer.path}`);
    await installer.revalidate();
    return installer.path;
  } finally {
    await installer.handle.close();
  }
}

export async function readProjectPackage() {
  return JSON.parse(await readFile(join(PROJECT_ROOT, "package.json"), "utf8"));
}

export async function readProjectPackageLock() {
  return JSON.parse(await readFile(join(PROJECT_ROOT, "package-lock.json"), "utf8"));
}

function assertNoCliArguments(argv) {
  if (argv.length !== 0) fail("usage: node scripts/verify-package.mjs");
}

export async function runPackageVerification(releaseRoot = defaultReleaseRoot()) {
  const packageJson = await readProjectPackage();
  const packageLock = await readProjectPackageLock();
  validatePackageContract(packageJson, electronViteConfig);
  validateApprovedVendorDependencyLock(packageLock);
  await validatePackagedResources(releaseRoot);
  await validatePackagedDisplayWatch(releaseRoot);
  await validatePackagedApplication(releaseRoot);
  await validatePackagedBrowserRuntime(releaseRoot);
  await findExpectedInstaller(releaseRoot, packageJson.version);
}

export async function validatePackagedBrowserRuntime(releaseRoot = defaultReleaseRoot()) {
  const root = assertSafeReleaseRoot(releaseRoot);
  const source = join(PROJECT_ROOT, "node_modules", "playwright-core");
  const chain = await captureReleaseChain(root);
  const packaged = await extendDirectoryChain(chain, "browser automation", ["win-unpacked", "resources", "browser-automation", "playwright-core"]);
  const expected = await collectResourceFiles(source);
  const actual = await collectResourceFiles(packaged.path);
  if (!sameArray(expected.files.sort(), actual.files.sort())) fail("Packaged browser runtime has missing or extra files.");
  for (const path of expected.files) {
    if (sha256(await readFile(join(source, path))) !== sha256(await readFile(join(packaged.path, path)))) fail(`Browser runtime differs from the installed dependency: ${path}`);
  }
  await packaged.revalidate();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  Promise.resolve().then(() => {
    assertNoCliArguments(process.argv.slice(2));
    return runPackageVerification();
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
