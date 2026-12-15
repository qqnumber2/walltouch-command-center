import { createHash, randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  stat,
  writeFile
} from "node:fs/promises";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const MAX_FILE_BYTES = 32 * 1024 * 1024;
const MAX_BUNDLE_BYTES = 256 * 1024 * 1024;
const allowedOutputExtensions = new Set([
  ".html", ".js", ".css", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".json", ".woff", ".woff2"
]);
const requiredRootFiles = [
  "package-lock.json",
  "package.json",
  "tsconfig.base.json",
  "tsconfig.json",
  "vitest.config.ts"
];
const requiredWebFiles = [
  "apps/web/index.html",
  "apps/web/package.json",
  "apps/web/tsconfig.json",
  "apps/web/vite.config.ts"
];
const packageNames = ["analytics", "scenario-schema", "shared", "simulation-core"];
const forbiddenBundleSegments = new Set(["__tests__", "node_modules", "source", "src", "test", "tests"]);
const excludedWebArtifactDirectories = new Set([".vite", "coverage", "dist", "node_modules"]);
const excludedWebArtifactNames = new Set([".DS_Store", "Thumbs.db"]);
const sha256Pattern = /^[a-f0-9]{64}$/;
const backupNamePattern = /^\.traffic-lab\.backup-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const backupMarkerSuffix = ".owner.json";

function portableKey(path) {
  return path.normalize("NFC").toLowerCase();
}

function assertSafeRelativePath(path) {
  const segments = path.split("/");
  if (
    !path ||
    isAbsolute(path) ||
    path.includes("\\") ||
    segments.some((segment) => !segment || segment === "." || segment === ".." || segment.includes(":")) ||
    [...path].some((character) => character.charCodeAt(0) < 0x20)
  ) throw new Error(`Unsafe relative path: ${path}`);
}

export function assertUniquePortablePaths(paths) {
  const keys = new Map();
  for (const path of paths) {
    assertSafeRelativePath(path);
    const key = portableKey(path);
    const previous = keys.get(key);
    if (previous !== undefined) throw new Error(`Duplicate case-insensitive path: ${previous} and ${path}`);
    keys.set(key, path);
  }
}

function assertVersion(label, value, pattern) {
  if (typeof value !== "string" || !pattern.test(value)) throw new Error(`Invalid ${label} version metadata`);
}

function sameIdentity(first, second) {
  return first.dev === second.dev && first.ino === second.ino && first.size === second.size;
}

function sameDirectoryIdentity(first, second) {
  return first.dev === second.dev && first.ino === second.ino;
}

function assertInside(root, candidate, label) {
  const child = relative(root, candidate);
  if (child === "" || (!child.startsWith(`..${sep}`) && child !== ".." && !isAbsolute(child))) return;
  throw new Error(`${label} escapes its root`);
}

async function inspectDirectory(path, label) {
  const facts = await lstat(path, { bigint: true });
  if (facts.isSymbolicLink()) throw new Error(`${label} is a symlink or reparse point`);
  if (!facts.isDirectory()) throw new Error(`${label} is not a directory`);
  return facts;
}

async function readStableFile(rootRealPath, absolutePath, relativePath, maximumBytes = MAX_FILE_BYTES) {
  const before = await lstat(absolutePath, { bigint: true });
  if (before.isSymbolicLink()) throw new Error(`${relativePath} is a symlink or reparse point`);
  if (!before.isFile()) throw new Error(`${relativePath} is not a regular file`);
  if (before.size > BigInt(maximumBytes)) throw new Error(`${relativePath} exceeds 32 MiB`);
  const resolvedFile = await realpath(absolutePath);
  assertInside(rootRealPath, resolvedFile, relativePath);
  const handle = await open(absolutePath, "r");
  try {
    const opened = await handle.stat({ bigint: true });
    if (!sameIdentity(before, opened)) throw new Error(`${relativePath} changed before it was opened`);
    const bytes = await handle.readFile();
    const after = await handle.stat({ bigint: true });
    const current = await lstat(absolutePath, { bigint: true });
    if (!sameIdentity(opened, after) || !sameIdentity(opened, current) || BigInt(bytes.byteLength) !== opened.size) {
      throw new Error(`${relativePath} changed while it was read`);
    }
    return { bytes, identity: opened, absolutePath };
  } finally {
    await handle.close();
  }
}

async function collectTree(root, relativeDirectory, options = {}) {
  const absoluteDirectory = join(root, ...relativeDirectory.split("/"));
  const directoryFacts = await inspectDirectory(absoluteDirectory, relativeDirectory);
  const entries = await readdir(absoluteDirectory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relativePath = `${relativeDirectory}/${entry.name}`;
    if (entry.isSymbolicLink()) throw new Error(`${relativePath} is a symlink or reparse point`);
    if (entry.isDirectory()) {
      if (options.excludeDirectories?.has(entry.name)) continue;
      files.push(...(await collectTree(root, relativePath, options)).files);
    } else if (entry.isFile()) {
      if (options.excludeFiles?.(entry.name)) continue;
      if (options.extensions && !options.extensions.has(extname(entry.name).toLowerCase())) {
        throw new Error(`Unexpected extension in ${relativePath}`);
      }
      files.push(relativePath);
    } else {
      throw new Error(`${relativePath} is not a regular file or directory`);
    }
  }
  return { files, directoryFacts };
}

function updateFramedHash(hash, path, bytes) {
  const pathBytes = Buffer.from(path, "utf8");
  const pathLength = Buffer.alloc(4);
  pathLength.writeUInt32BE(pathBytes.byteLength);
  const fileLength = Buffer.alloc(8);
  fileLength.writeBigUInt64BE(BigInt(bytes.byteLength));
  hash.update(pathLength).update(pathBytes).update(fileLength).update(bytes);
}

function hashFiles(files, domain) {
  const hash = createHash("sha256").update(`walltouch:${domain}:v1\0`, "utf8");
  for (const file of files) updateFramedHash(hash, file.path, file.bytes);
  return hash.digest("hex");
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

async function collectSourceInputs(sourceRoot, sourceRealPath) {
  const paths = [...requiredRootFiles, ...requiredWebFiles];
  paths.push(...(await collectTree(sourceRoot, "apps/web", {
    excludeDirectories: excludedWebArtifactDirectories,
    excludeFiles: (name) => excludedWebArtifactNames.has(name) || name.endsWith(".log") || name.endsWith(".tsbuildinfo")
  })).files);
  for (const packageName of packageNames) {
    paths.push(`packages/${packageName}/package.json`, `packages/${packageName}/tsconfig.json`);
    paths.push(...(await collectTree(sourceRoot, `packages/${packageName}/src`)).files);
  }
  paths.push(...(await collectTree(sourceRoot, "packages/scenario-schema/schema")).files);
  const sortedPaths = [...new Set(paths)].sort();
  assertUniquePortablePaths(sortedPaths);
  const files = [];
  for (const path of sortedPaths) {
    try {
      const file = await readStableFile(sourceRealPath, join(sourceRoot, ...path.split("/")), path);
      files.push({ path, ...file });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") {
        throw new Error(`Required workspace file is missing: ${path}`, { cause: error });
      }
      throw error;
    }
  }
  return files;
}

async function collectBundle(sourceRoot, sourceRealPath) {
  const distRoot = join(sourceRoot, "apps", "web", "dist");
  const { files: discovered } = await collectTree(sourceRoot, "apps/web/dist", { extensions: allowedOutputExtensions });
  const relativePaths = discovered.map((path) => path.slice("apps/web/dist/".length)).sort();
  assertUniquePortablePaths(relativePaths);
  if (!relativePaths.includes("index.html")) throw new Error("Required production output is missing: apps/web/dist/index.html");
  for (const path of relativePaths) {
    const segments = path.toLowerCase().split("/");
    const extension = extname(path);
    const stem = basename(path, extension).toLowerCase();
    if (
      segments.some((segment) => forbiddenBundleSegments.has(segment)) ||
      /(?:^|[-_.])tests?(?:$|[-_.])/.test(stem) ||
      /\.(?:spec|test)\.[^.]+$/i.test(path)
    ) {
      throw new Error(`Forbidden source or test path in production output: ${path}`);
    }
    if (extname(path) !== extname(path).toLowerCase()) throw new Error(`Production extensions must be lowercase: ${path}`);
  }
  const files = [];
  let totalBytes = 0;
  for (const path of relativePaths) {
    const file = await readStableFile(sourceRealPath, join(distRoot, ...path.split("/")), `apps/web/dist/${path}`);
    totalBytes += file.bytes.byteLength;
    if (totalBytes > MAX_BUNDLE_BYTES) throw new Error("Traffic Lab production bundle exceeds 256 MiB");
    files.push({ path, ...file });
  }
  return files;
}

async function revalidateFiles(files) {
  for (const file of files) {
    const current = await lstat(file.absolutePath, { bigint: true });
    if (!sameIdentity(file.identity, current) || current.isSymbolicLink() || !current.isFile()) {
      throw new Error(`${file.path} changed before destination replacement`);
    }
  }
}

function manifestFor(sourceFiles, bundleFiles, nodeVersion, npmVersion) {
  return {
    version: 1,
    owner: "WallTouch Traffic Lab import",
    inputSha256: hashFiles(sourceFiles, "traffic-lab-input"),
    bundleSha256: hashFiles(bundleFiles, "traffic-lab-bundle"),
    nodeVersion,
    npmVersion,
    files: bundleFiles.map((file) => ({
      path: file.path,
      bytes: file.bytes.byteLength,
      sha256: sha256(file.bytes)
    }))
  };
}

function parseOwnedManifest(bytes) {
  const text = bytes.toString("utf8");
  const value = JSON.parse(text);
  if (JSON.stringify(value, null, 2) + "\n" !== text) throw new Error("Existing Traffic Lab manifest is not canonical LF JSON");
  const topLevelKeys = value && typeof value === "object" ? Object.keys(value).sort() : [];
  const requiredKeys = ["bundleSha256", "files", "inputSha256", "nodeVersion", "npmVersion", "owner", "version"].sort();
  if (
    !value ||
    value.version !== 1 ||
    value.owner !== "WallTouch Traffic Lab import" ||
    topLevelKeys.join("\0") !== requiredKeys.join("\0") ||
    !sha256Pattern.test(value.inputSha256) ||
    !sha256Pattern.test(value.bundleSha256) ||
    !/^v\d+\.\d+\.\d+$/.test(value.nodeVersion) ||
    !/^\d+\.\d+\.\d+$/.test(value.npmVersion) ||
    !Array.isArray(value.files)
  ) throw new Error("Existing destination is not owned by WallTouch");
  for (const file of value.files) {
    if (
      !file ||
      typeof file !== "object" ||
      Object.keys(file).sort().join("\0") !== ["bytes", "path", "sha256"].join("\0") ||
      typeof file.path !== "string" ||
      !Number.isSafeInteger(file.bytes) ||
      file.bytes < 0 ||
      !sha256Pattern.test(file.sha256)
    ) throw new Error("Existing destination ownership manifest is invalid");
  }
  const paths = value.files.map((file) => file?.path);
  if (paths.some((path) => typeof path !== "string")) throw new Error("Existing destination manifest is invalid");
  assertUniquePortablePaths(paths);
  if (paths.join("\0") !== [...paths].sort().join("\0")) throw new Error("Existing destination manifest is unsorted");
  return value;
}

async function verifyOwnedDestination(destinationRoot) {
  await inspectDirectory(destinationRoot, "Existing Traffic Lab destination");
  const entries = await readdir(destinationRoot, { withFileTypes: true });
  if (entries.some((entry) => entry.isSymbolicLink())) throw new Error("Existing Traffic Lab destination contains a symlink or reparse point");
  const expectedTopLevel = entries.map((entry) => entry.name).sort();
  if (expectedTopLevel.join("\0") !== ["app", "traffic-lab-manifest.json"].join("\0")) {
    throw new Error("Existing Traffic Lab destination is not an owned layout");
  }
  const manifestBytes = await readFile(join(destinationRoot, "traffic-lab-manifest.json"));
  const manifest = parseOwnedManifest(manifestBytes);
  const appFiles = (await collectTree(destinationRoot, "app", { extensions: allowedOutputExtensions })).files
    .map((path) => path.slice("app/".length)).sort();
  if (appFiles.join("\0") !== manifest.files.map((file) => file.path).join("\0")) {
    throw new Error("Existing Traffic Lab destination files do not match its manifest");
  }
  const verifiedFiles = [];
  for (const file of manifest.files) {
    const path = join(destinationRoot, "app", ...file.path.split("/"));
    const facts = await stat(path);
    const bytes = await readFile(path);
    if (facts.size !== file.bytes || sha256(bytes) !== file.sha256) {
      throw new Error(`Existing Traffic Lab destination failed verification: ${file.path}`);
    }
    verifiedFiles.push({ path: file.path, bytes });
  }
  if (hashFiles(verifiedFiles, "traffic-lab-bundle") !== manifest.bundleSha256) {
    throw new Error("Existing Traffic Lab destination bundle digest is invalid");
  }
}

async function pathExists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}

async function removeOwnedTemporary(path, expectedParent) {
  if (dirname(path) !== expectedParent || !basename(path).startsWith(".traffic-lab.")) {
    throw new Error("Refusing to remove an unowned temporary path");
  }
  await rm(path, { recursive: true, force: true });
}

function backupMarkerBytes(backupName, destinationName) {
  return Buffer.from(JSON.stringify({
    version: 1,
    owner: "WallTouch Traffic Lab backup",
    backupName,
    destinationName
  }, null, 2) + "\n", "utf8");
}

function parseBackupMarker(bytes, markerName, destinationName) {
  const text = bytes.toString("utf8");
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (
    !value ||
    typeof value !== "object" ||
    Object.keys(value).sort().join("\0") !== ["backupName", "destinationName", "owner", "version"].join("\0") ||
    value.version !== 1 ||
    value.owner !== "WallTouch Traffic Lab backup" ||
    typeof value.backupName !== "string" ||
    !backupNamePattern.test(value.backupName) ||
    value.destinationName !== destinationName ||
    markerName !== `${value.backupName}${backupMarkerSuffix}` ||
    !text.endsWith("\n") ||
    JSON.stringify(value, null, 2) + "\n" !== text
  ) return null;
  return value.backupName;
}

async function allocateBackupPaths(parent) {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const backupName = `.traffic-lab.backup-${randomUUID()}`;
    const backup = join(parent, backupName);
    const marker = join(parent, `${backupName}${backupMarkerSuffix}`);
    if (!(await pathExists(backup)) && !(await pathExists(marker))) return { backup, backupName, marker };
  }
  throw new Error("Unable to allocate an unused owned Traffic Lab backup path");
}

async function removeOwnedBackupMarker(marker, expectedParent) {
  const markerName = basename(marker);
  if (dirname(marker) !== expectedParent || !markerName.endsWith(backupMarkerSuffix)) {
    throw new Error("Refusing to remove an unowned Traffic Lab backup marker");
  }
  const facts = await lstat(marker);
  if (facts.isSymbolicLink() || !facts.isFile()) throw new Error("Traffic Lab backup marker is not a regular file");
  await rm(marker);
}

async function collectOwnedBackupRemnants(parent, parentRealPath, destinationName) {
  const entries = await readdir(parent, { withFileTypes: true });
  const markerEntries = entries
    .filter((entry) => entry.name.startsWith(".traffic-lab.backup-") && entry.name.endsWith(backupMarkerSuffix))
    .sort((left, right) => left.name.localeCompare(right.name));
  const records = [];
  for (const entry of markerEntries) {
    if (entry.isSymbolicLink() || !entry.isFile()) continue;
    const marker = join(parent, entry.name);
    let backupName;
    try {
      const markerFile = await readStableFile(parentRealPath, marker, entry.name, 4096);
      backupName = parseBackupMarker(markerFile.bytes, entry.name, destinationName);
    } catch {
      continue;
    }
    if (backupName === null) continue;
    const backup = join(parent, backupName);
    if (!(await pathExists(backup))) {
      throw new Error(`Traffic Lab backup is unverified or incomplete: ${backupName}`);
    }
    const facts = await lstat(backup);
    if (facts.isSymbolicLink() || !facts.isDirectory()) {
      throw new Error(`Traffic Lab backup is unverified or incomplete: ${backupName}`);
    }
    try {
      await verifyOwnedDestination(backup);
    } catch (cause) {
      throw new Error(`Traffic Lab backup is unverified or incomplete: ${backupName}`, { cause });
    }
    records.push({ backup, marker });
  }
  return records;
}

async function reconcileOwnedBackupRemnants(parent, parentRealPath, destinationRoot) {
  const records = await collectOwnedBackupRemnants(parent, parentRealPath, basename(destinationRoot));
  if (records.length === 0) return "complete";

  if (await pathExists(destinationRoot)) {
    try {
      await verifyOwnedDestination(destinationRoot);
    } catch (cause) {
      throw new Error("Traffic Lab destination conflict: an unverified destination exists beside a verified backup", { cause });
    }
    let pending = false;
    for (const record of records) {
      try {
        await removeOwnedTemporary(record.backup, parent);
        if (await pathExists(record.backup)) throw new Error("Owned Traffic Lab backup cleanup did not remove the backup");
        await removeOwnedBackupMarker(record.marker, parent);
      } catch {
        pending = true;
        break;
      }
    }
    return pending ? "pending" : "complete";
  }

  if (records.length !== 1) {
    throw new Error("Traffic Lab backup recovery is ambiguous: multiple verified backups exist without a destination");
  }
  const [record] = records;
  await rename(record.backup, destinationRoot);
  try {
    await verifyOwnedDestination(destinationRoot);
  } catch (cause) {
    await rename(destinationRoot, record.backup);
    throw new Error("Traffic Lab backup restoration failed verification", { cause });
  }
  await removeOwnedBackupMarker(record.marker, parent);
  return "complete";
}

export async function importTrafficLab({ sourceRoot, destinationRoot, nodeVersion, npmVersion, testHooks }) {
  if (!isAbsolute(sourceRoot) || !isAbsolute(destinationRoot)) throw new Error("Source and destination roots must be absolute");
  assertVersion("Node", nodeVersion, /^v\d+\.\d+\.\d+$/);
  assertVersion("npm", npmVersion, /^\d+\.\d+\.\d+$/);
  const normalizedSource = resolve(sourceRoot);
  const normalizedDestination = resolve(destinationRoot);
  const destinationParent = dirname(normalizedDestination);
  if (normalizedSource === normalizedDestination) throw new Error("Source and destination roots must differ");
  const sourceIdentity = await inspectDirectory(normalizedSource, "Traffic Lab source root");
  const destinationParentIdentity = await inspectDirectory(destinationParent, "Traffic Lab destination parent");
  const sourceRealPath = await realpath(normalizedSource);
  const destinationParentRealPath = await realpath(destinationParent);
  const comparable = (path) => process.platform === "win32" ? path.toLowerCase() : path;
  if (comparable(sourceRealPath) !== comparable(normalizedSource)) throw new Error("Traffic Lab source root has a reparse-point ancestor");
  if (resolve(destinationParentRealPath, basename(normalizedDestination)) !== normalizedDestination) {
    throw new Error("Traffic Lab destination escapes its verified parent");
  }
  let backupCleanup = await reconcileOwnedBackupRemnants(
    destinationParent,
    destinationParentRealPath,
    normalizedDestination
  );

  const sourceFiles = await collectSourceInputs(normalizedSource, sourceRealPath);
  const bundleFiles = await collectBundle(normalizedSource, sourceRealPath);
  const manifest = manifestFor(sourceFiles, bundleFiles, nodeVersion, npmVersion);
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8");
  const stage = join(destinationParent, `.traffic-lab.stage-${randomUUID()}`);
  const allocatedBackup = await allocateBackupPaths(destinationParent);
  const { backup, backupName, marker: backupMarker } = allocatedBackup;
  let stageExists = false;
  let backupExists = false;
  let backupMarkerExists = false;
  let stagePromoted = false;
  try {
    await mkdir(join(stage, "app"), { recursive: true });
    stageExists = true;
    for (const file of bundleFiles) {
      const destination = join(stage, "app", ...file.path.split("/"));
      await mkdir(dirname(destination), { recursive: true });
      await writeFile(destination, file.bytes, { flag: "wx" });
    }
    await writeFile(join(stage, "traffic-lab-manifest.json"), manifestBytes, { flag: "wx" });
    await verifyOwnedDestination(stage);
    await revalidateFiles([...sourceFiles, ...bundleFiles]);
    if (!sameDirectoryIdentity(sourceIdentity, await lstat(normalizedSource, { bigint: true }))) throw new Error("Traffic Lab source root changed");
    if (!sameDirectoryIdentity(destinationParentIdentity, await lstat(destinationParent, { bigint: true }))) throw new Error("Traffic Lab destination parent changed");

    if (await pathExists(normalizedDestination)) {
      await verifyOwnedDestination(normalizedDestination);
      await writeFile(
        backupMarker,
        backupMarkerBytes(backupName, basename(normalizedDestination)),
        { flag: "wx" }
      );
      backupMarkerExists = true;
      await rename(normalizedDestination, backup);
      backupExists = true;
    }
    await rename(stage, normalizedDestination);
    stageExists = false;
    stagePromoted = true;
    await testHooks?.beforePostSwapVerification?.();
    await verifyOwnedDestination(normalizedDestination);
  } catch (error) {
    if (stagePromoted) {
      await rename(normalizedDestination, stage);
      stageExists = true;
    }
    if (backupExists) {
      await rename(backup, normalizedDestination);
      backupExists = false;
    }
    if (backupMarkerExists) {
      await removeOwnedBackupMarker(backupMarker, destinationParent);
    }
    throw error;
  } finally {
    if (stageExists) await removeOwnedTemporary(stage, destinationParent);
    if (backupExists && !(await pathExists(normalizedDestination))) await rename(backup, normalizedDestination);
  }
  if (backupExists) {
    try {
      await verifyOwnedDestination(backup);
      if (testHooks?.removeBackup) await testHooks.removeBackup(backup);
      else await removeOwnedTemporary(backup, destinationParent);
      if (await pathExists(backup)) throw new Error("Owned Traffic Lab backup cleanup did not remove the backup");
      backupExists = false;
      await removeOwnedBackupMarker(backupMarker, destinationParent);
    } catch {
      backupCleanup = "pending";
    }
  }
  return {
    inputSha256: manifest.inputSha256,
    bundleSha256: manifest.bundleSha256,
    files: manifest.files.length,
    bytes: manifest.files.reduce((sum, file) => sum + file.bytes, 0),
    backupCleanup
  };
}

function npmVersionFromEnvironment() {
  const match = /^npm\/(\d+\.\d+\.\d+)(?:\s|$)/.exec(process.env.npm_config_user_agent ?? "");
  if (!match) throw new Error("Unable to determine npm version from npm_config_user_agent");
  return match[1];
}

async function main() {
  if (process.argv.length !== 3) throw new Error("Usage: npm run import:traffic-lab -- <absolute-or-relative-source-root>");
  const result = await importTrafficLab({
    sourceRoot: resolve(process.argv[2]),
    destinationRoot: resolve("resources", "traffic-lab"),
    nodeVersion: process.version,
    npmVersion: npmVersionFromEnvironment()
  });
  process.stdout.write(`Imported ${result.files} Traffic Lab files (${result.bytes} bytes), bundle ${result.bundleSha256}\n`);
  if (result.backupCleanup === "pending") {
    process.stderr.write("Traffic Lab import committed; owned backup cleanup is pending and will be retried.\n");
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
