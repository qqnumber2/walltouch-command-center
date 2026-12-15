import { createHash } from "node:crypto";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { TextDecoder } from "node:util";
import {
  COMMON_SOURCE_INPUT_HASH_EXCLUSIONS,
  comparePortablePaths,
  createBuildIdentity,
  deriveFullBuildInputHash
} from "../buildIdentity.mjs";

export const qualificationBundleMaximumManifestBytes = 1024 * 1024;
export const qualificationBundleMaximumFileBytes = 64 * 1024 * 1024;
export const qualificationBundleMaximumTotalBytes = 1024 * 1024 * 1024;
export const qualificationBundleMaximumFiles = 4096;

const manifestKeys = new Set([
  "schemaVersion",
  "profile",
  "gitCommit",
  "dirtyPatchHash",
  "commonSourceInputHash",
  "fullBuildInputHash",
  "commonSourceInputHashExclusions",
  "bundleSha256",
  "bundleFiles"
]);
const bundleFileKeys = new Set(["path", "sha256"]);
const sourceIdentityKeys = new Set(["profile", "gitCommit", "dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash", "commonSourceInputHashExclusions"]);
const lowercaseSha256Pattern = /^[a-f0-9]{64}$/;
const lowercaseGitCommitPattern = /^[a-f0-9]{40}$/;
const windowsReservedBasename = /^(?:con|prn|aux|nul|clock\$|com[1-9]|lpt[1-9])(?:\.|$)/i;

export async function verifyQualificationBundle(appDirectory, options = {}, dependencies = {}) {
  if (typeof appDirectory !== "string" || appDirectory.length === 0) fail("Qualification app directory is required.");
  allowedKeys(options, new Set(["expectedBundleSha256", "currentSourceIdentity"]), "Verification options");
  allowedKeys(dependencies, new Set(["readFinalManifest"]), "Verification dependencies");
  if (dependencies.readFinalManifest !== undefined && typeof dependencies.readFinalManifest !== "function") fail("Final manifest reader must be a function.");
  const expectedBundleSha256 = options.expectedBundleSha256;
  if (expectedBundleSha256 !== undefined && !lowercaseSha256Pattern.test(expectedBundleSha256)) {
    fail("Expected pre-launch bundle SHA-256 must be lower-case hexadecimal.");
  }

  const root = resolve(appDirectory);
  const rootStats = await safeLstat(root, "qualification app directory");
  if (rootStats.isSymbolicLink() || !rootStats.isDirectory()) fail("Qualification app directory must be a real directory, not a symlink or reparse point.");
  const realRoot = resolve(await safeRealpath(root, "qualification app directory"));
  if (!samePath(root, realRoot)) fail("Qualification app directory must not resolve through a symlink or reparse point.");

  const initialManifest = await readStableRegularFile(
    root,
    realRoot,
    "build-manifest.json",
    qualificationBundleMaximumManifestBytes,
    "Qualification manifest",
    true
  );
  const manifestBytes = initialManifest.bytes;
  if (manifestBytes.length >= 3 && manifestBytes[0] === 0xef && manifestBytes[1] === 0xbb && manifestBytes[2] === 0xbf) {
    fail("Qualification manifest must be UTF-8 without a byte-order mark.");
  }
  let manifestText;
  try {
    manifestText = new TextDecoder("utf-8", { fatal: true }).decode(manifestBytes);
  } catch {
    fail("Qualification manifest is not strict UTF-8.");
  }
  let rawManifest;
  try {
    rawManifest = JSON.parse(manifestText);
  } catch {
    fail("Qualification manifest is not valid JSON.");
  }
  const manifest = validateManifest(rawManifest);
  const sourceIdentityVerified = options.currentSourceIdentity === undefined
    ? false
    : verifyCurrentSourceIdentity(manifest, options.currentSourceIdentity);

  const firstClosure = await collectBundleClosure(root, realRoot);
  assertExactClosure(firstClosure, manifest.bundleFiles.map((file) => file.path));

  let totalBytes = 0;
  const verifiedFiles = [];
  for (const record of manifest.bundleFiles) {
    const { bytes, identity } = await readStableRegularFile(
      root,
      realRoot,
      record.path,
      qualificationBundleMaximumFileBytes,
      "Bundle file"
    );
    totalBytes += bytes.length;
    if (!Number.isSafeInteger(totalBytes) || totalBytes > qualificationBundleMaximumTotalBytes) {
      fail("Qualification bundle exceeds the total byte limit.");
    }
    const actualSha256 = sha256(bytes);
    if (actualSha256 !== record.sha256) fail(`Bundle file hash mismatch: ${record.path}`);
    verifiedFiles.push({ path: record.path, sha256: actualSha256, identity });
  }

  const secondClosure = await collectBundleClosure(root, realRoot);
  assertExactClosure(secondClosure, firstClosure);
  const finalManifestBytes = dependencies.readFinalManifest
    ? await dependencies.readFinalManifest({ root, realRoot })
    : (await readStableRegularFile(root, realRoot, "build-manifest.json", qualificationBundleMaximumManifestBytes, "Qualification manifest", true)).bytes;
  if ((!Buffer.isBuffer(finalManifestBytes) && !(finalManifestBytes instanceof Uint8Array))
    || !manifestBytes.equals(Buffer.from(finalManifestBytes))) fail("Qualification manifest changed during bundle verification.");

  let finalTotalBytes = 0;
  const finalVerifiedFiles = [];
  for (const record of verifiedFiles) {
    const finalFile = await readStableRegularFile(
      root,
      realRoot,
      record.path,
      qualificationBundleMaximumFileBytes,
      "Bundle file"
    );
    finalTotalBytes += finalFile.bytes.length;
    if (!Number.isSafeInteger(finalTotalBytes) || finalTotalBytes > qualificationBundleMaximumTotalBytes) {
      fail("Qualification bundle exceeds the total byte limit.");
    }
    const finalSha256 = sha256(finalFile.bytes);
    if (!sameFileIdentity(record.identity, finalFile.identity) || !stableMetadata(record.identity, finalFile.identity)) {
      fail(`Bundle file identity changed during verification: ${record.path}`);
    }
    if (finalSha256 !== record.sha256) fail(`Bundle file hash mismatch: ${record.path}`);
    finalVerifiedFiles.push({ path: record.path, sha256: finalSha256 });
  }

  const finalClosure = await collectBundleClosure(root, realRoot);
  assertExactClosure(finalClosure, firstClosure);
  const finalManifest = await readStableRegularFile(
    root,
    realRoot,
    "build-manifest.json",
    qualificationBundleMaximumManifestBytes,
    "Qualification manifest",
    true
  );
  if (!sameFileIdentity(initialManifest.identity, finalManifest.identity)
    || !stableMetadata(initialManifest.identity, finalManifest.identity)
    || !manifestBytes.equals(finalManifest.bytes)) {
    fail("Qualification manifest changed during bundle verification.");
  }

  const aggregate = sha256(finalVerifiedFiles.map((file) => `${file.path}\0${file.sha256}\n`).join(""));
  if (aggregate !== manifest.bundleSha256) fail("Qualification bundle aggregate SHA-256 does not match the manifest.");
  if (expectedBundleSha256 !== undefined && aggregate !== expectedBundleSha256) {
    fail("Qualification bundle does not match the pre-launch bundle identity.");
  }
  return Object.freeze({
    schemaVersion: 1,
    profile: "qualification",
    bundleSha256: aggregate,
    fileCount: finalVerifiedFiles.length,
    ...(sourceIdentityVerified ? { manifestSha256: sha256(manifestBytes), sourceIdentityVerified: true } : {})
  });
}

function verifyCurrentSourceIdentity(manifest, currentIdentity) {
  exactKeys(currentIdentity, sourceIdentityKeys, "Current source identity");
  if (currentIdentity.profile !== "qualification") fail("Current source identity profile must be qualification.");
  requirePattern(currentIdentity.gitCommit, lowercaseGitCommitPattern, "Current source identity Git commit");
  for (const key of ["dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash"]) requirePattern(currentIdentity[key], lowercaseSha256Pattern, `Current source identity ${key}`);
  if (currentIdentity.fullBuildInputHash !== deriveFullBuildInputHash(currentIdentity.commonSourceInputHash, "qualification")
    || !Array.isArray(currentIdentity.commonSourceInputHashExclusions)
    || currentIdentity.commonSourceInputHashExclusions.length !== COMMON_SOURCE_INPUT_HASH_EXCLUSIONS.length
    || currentIdentity.commonSourceInputHashExclusions.some((value, index) => value !== COMMON_SOURCE_INPUT_HASH_EXCLUSIONS[index])) {
    fail("Current source identity is invalid.");
  }
  for (const key of sourceIdentityKeys) {
    if (JSON.stringify(manifest[key]) !== JSON.stringify(currentIdentity[key])) fail("Qualification manifest does not match the current source identity.");
  }
  return true;
}

function validateManifest(candidate) {
  exactKeys(candidate, manifestKeys, "Qualification manifest");
  if (candidate.schemaVersion !== 1) fail("Qualification manifest schema version is unsupported.");
  if (candidate.profile !== "qualification") fail("Qualification manifest profile must be qualification.");
  requirePattern(candidate.gitCommit, lowercaseGitCommitPattern, "Qualification manifest Git commit");
  requirePattern(candidate.dirtyPatchHash, lowercaseSha256Pattern, "Qualification manifest dirty-patch hash");
  requirePattern(candidate.commonSourceInputHash, lowercaseSha256Pattern, "Qualification manifest common-source hash");
  requirePattern(candidate.fullBuildInputHash, lowercaseSha256Pattern, "Qualification manifest full-build hash");
  requirePattern(candidate.bundleSha256, lowercaseSha256Pattern, "Qualification manifest bundle hash");
  if (candidate.fullBuildInputHash !== deriveFullBuildInputHash(candidate.commonSourceInputHash, "qualification")) {
    fail("Qualification manifest full-build hash derivation is invalid.");
  }
  if (!Array.isArray(candidate.commonSourceInputHashExclusions)
    || candidate.commonSourceInputHashExclusions.length !== COMMON_SOURCE_INPUT_HASH_EXCLUSIONS.length
    || candidate.commonSourceInputHashExclusions.some((value, index) => value !== COMMON_SOURCE_INPUT_HASH_EXCLUSIONS[index])) {
    fail("Qualification manifest source exclusions do not match the code-owned authority.");
  }
  if (!Array.isArray(candidate.bundleFiles) || candidate.bundleFiles.length === 0
    || candidate.bundleFiles.length > qualificationBundleMaximumFiles) {
    fail("Qualification manifest bundle file count is outside its limit.");
  }
  const foldedPaths = new Set();
  let priorPath;
  for (const [index, record] of candidate.bundleFiles.entries()) {
    exactKeys(record, bundleFileKeys, `Qualification manifest bundleFiles[${index}]`);
    const path = validatePortableBundlePath(record.path);
    requirePattern(record.sha256, lowercaseSha256Pattern, `Qualification manifest bundleFiles[${index}] SHA-256`);
    const folded = path.toLowerCase();
    if (foldedPaths.has(folded)) fail(`Qualification manifest contains a duplicate bundle path: ${path}`);
    foldedPaths.add(folded);
    if (priorPath !== undefined && comparePortablePaths(priorPath, path) >= 0) {
      fail("Qualification manifest bundle paths must be strictly sorted.");
    }
    priorPath = path;
  }
  return candidate;
}

function validatePortableBundlePath(value, allowManifest = false) {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) fail("Bundle path must be a bounded string.");
  if (!allowManifest && value === "build-manifest.json") fail("The build manifest is the only excluded closure file and cannot declare itself.");
  if (value.startsWith("/") || /^[a-z]:/i.test(value) || value.includes("://") || value.includes("\\")) {
    fail(`Bundle path must be portable and relative: ${value}`);
  }
  if ([...value].some((character) => character.charCodeAt(0) <= 31 || character.charCodeAt(0) === 127)
    || /[:?*"<>|#%]/.test(value)) fail(`Bundle path contains a forbidden character: ${value}`);
  const parts = value.split("/");
  if (parts.some((part) => part === "" || part === "." || part === ".." || part.endsWith(".")
    || part.endsWith(" ") || windowsReservedBasename.test(part)
    || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part))) {
    fail(`Bundle path contains an unsafe segment: ${value}`);
  }
  return value;
}

async function collectBundleClosure(root, realRoot) {
  const files = [];
  async function walk(directory, prefix) {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      fail("Qualification bundle directory could not be enumerated.");
    }
    entries.sort((left, right) => comparePortablePaths(left.name, right.name));
    for (const entry of entries) {
      const portablePath = prefix ? `${prefix}/${entry.name}` : entry.name;
      validatePortableBundlePath(portablePath, portablePath === "build-manifest.json");
      const absolutePath = join(directory, entry.name);
      const stats = await safeLstat(absolutePath, portablePath);
      if (stats.isSymbolicLink()) fail(`Qualification bundle contains a symlink or reparse point: ${portablePath}`);
      const resolvedPath = resolve(await safeRealpath(absolutePath, portablePath));
      const expectedPath = resolve(realRoot, ...portablePath.split("/"));
      if (!isWithin(realRoot, resolvedPath) || !samePath(resolvedPath, expectedPath)) {
        fail(`Qualification bundle contains a symlink or reparse point: ${portablePath}`);
      }
      if (stats.isDirectory()) await walk(absolutePath, portablePath);
      else if (stats.isFile()) {
        if (portablePath !== "build-manifest.json") files.push(portablePath);
      } else fail(`Qualification bundle contains a non-regular entry: ${portablePath}`);
      if (files.length > qualificationBundleMaximumFiles) fail("Qualification bundle file count exceeds its limit.");
    }
  }
  await walk(root, "");
  return files.sort(comparePortablePaths);
}

async function readStableRegularFile(root, realRoot, portablePath, maximumBytes, label, allowManifest = false) {
  validatePortableBundlePath(portablePath, allowManifest);
  const absolutePath = resolve(root, ...portablePath.split("/"));
  if (!isWithin(root, absolutePath)) fail(`${label} path escapes the qualification bundle: ${portablePath}`);
  const pathStats = await safeLstat(absolutePath, portablePath);
  if (pathStats.isSymbolicLink() || !pathStats.isFile()) fail(`${label} is not a regular file: ${portablePath}`);
  const resolvedPath = resolve(await safeRealpath(absolutePath, portablePath));
  const expectedPath = resolve(realRoot, ...portablePath.split("/"));
  if (!isWithin(realRoot, resolvedPath) || !samePath(resolvedPath, expectedPath)) {
    fail(`${label} uses a symlink or reparse point: ${portablePath}`);
  }
  if (!Number.isSafeInteger(pathStats.size) || pathStats.size < 0 || pathStats.size > maximumBytes) {
    fail(`${label} size exceeds its limit: ${portablePath}`);
  }

  let handle;
  try {
    handle = await open(absolutePath, "r");
  } catch {
    fail(`${label} could not be opened: ${portablePath}`);
  }
  try {
    const before = await handle.stat();
    if (!before.isFile() || !sameFileIdentity(pathStats, before) || before.size > maximumBytes) {
      fail(`${label} changed before reading: ${portablePath}`);
    }
    const chunks = [];
    let total = 0;
    for (;;) {
      const remaining = maximumBytes + 1 - total;
      if (remaining <= 0) fail(`${label} size exceeds its limit while reading: ${portablePath}`);
      const buffer = Buffer.allocUnsafe(Math.min(64 * 1024, remaining));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, total);
      if (!Number.isSafeInteger(bytesRead) || bytesRead < 0 || bytesRead > buffer.length) {
        fail(`${label} returned invalid read bounds: ${portablePath}`);
      }
      if (bytesRead === 0) break;
      total += bytesRead;
      chunks.push(buffer.subarray(0, bytesRead));
    }
    if (total > maximumBytes) fail(`${label} size exceeds its limit while reading: ${portablePath}`);
    const after = await handle.stat();
    if (!after.isFile() || !sameFileIdentity(before, after) || before.size !== total || !stableMetadata(before, after)) {
      fail(`${label} changed while being read: ${portablePath}`);
    }
    const finalPathStats = await safeLstat(absolutePath, portablePath);
    if (finalPathStats.isSymbolicLink() || !finalPathStats.isFile() || !sameFileIdentity(after, finalPathStats)
      || !stableMetadata(after, finalPathStats)) {
      fail(`${label} changed after reading: ${portablePath}`);
    }
    return { bytes: Buffer.concat(chunks, total), identity: finalPathStats };
  } finally {
    await handle.close();
  }
}

function assertExactClosure(actual, expected) {
  if (actual.length !== expected.length || actual.some((path, index) => path !== expected[index])) {
    fail("Qualification bundle closure has an unexpected or missing file.");
  }
}

function exactKeys(value, expectedKeys, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail(`${label} must be an object.`);
  const actualKeys = Object.keys(value);
  if (actualKeys.length !== expectedKeys.size || actualKeys.some((key) => !expectedKeys.has(key))) {
    fail(`${label} must contain exactly its registered keys.`);
  }
}

function allowedKeys(value, expectedKeys, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) fail(`${label} must be an object.`);
  if (Object.keys(value).some((key) => !expectedKeys.has(key))) fail(`${label} contains an unsupported key.`);
}

function requirePattern(value, pattern, label) {
  if (typeof value !== "string" || !pattern.test(value)) fail(`${label} is invalid.`);
}

function sameFileIdentity(left, right) {
  return left.dev === right.dev && left.ino === right.ino && left.size === right.size;
}

function stableMetadata(left, right) {
  return left.mtimeMs === right.mtimeMs && left.ctimeMs === right.ctimeMs;
}

function isWithin(root, candidate) {
  const child = relative(root, candidate);
  return child === "" || (!isAbsolute(child) && child !== ".." && !child.startsWith(`..${sep}`));
}

function samePath(left, right) {
  return process.platform === "win32" ? left.toLowerCase() === right.toLowerCase() : left === right;
}

async function safeLstat(path, label) {
  try { return await lstat(path); }
  catch { fail(`Missing or unreadable qualification bundle entry: ${label}`); }
}

async function safeRealpath(path, label) {
  try { return await realpath(path); }
  catch { fail(`Qualification bundle entry cannot be resolved: ${label}`); }
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function fail(message) {
  throw new Error(message);
}

function parseCliArguments(argv) {
  const parsed = {};
  for (let index = 0; index < argv.length; index += 2) {
    const name = argv[index];
    const value = argv[index + 1];
    if ((name !== "--app" && name !== "--expected-bundle-sha256" && name !== "--project-root") || value === undefined || value.startsWith("--")) {
      fail("Usage: node scripts/perf/verify-qualification-bundle.mjs --app <directory> [--expected-bundle-sha256 <sha256>] [--project-root <directory>]");
    }
    const key = name === "--app" ? "app" : name === "--expected-bundle-sha256" ? "expectedBundleSha256" : "projectRoot";
    if (parsed[key] !== undefined) fail(`Duplicate CLI argument: ${name}`);
    parsed[key] = value;
  }
  if (typeof parsed.app !== "string") {
    fail("Usage: node scripts/perf/verify-qualification-bundle.mjs --app <directory> [--expected-bundle-sha256 <sha256>] [--project-root <directory>]");
  }
  return parsed;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    const { app, expectedBundleSha256, projectRoot } = parseCliArguments(process.argv.slice(2));
    const currentSourceIdentity = projectRoot === undefined ? undefined : createBuildIdentity(resolve(projectRoot), "qualification");
    const result = await verifyQualificationBundle(app, { expectedBundleSha256, currentSourceIdentity });
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown verification error.";
    process.stderr.write(`Qualification bundle verification failed: ${message}\n`);
    process.exitCode = 1;
  }
}
