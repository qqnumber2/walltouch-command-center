import { createHash, randomUUID } from "node:crypto";
import { lstat, open, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertSafeReleaseRoot, defaultReleaseRoot, openExpectedInstaller, readProjectPackage } from "./verify-package.mjs";

const CHECKSUM_FILENAME = "SHA256SUMS.txt";
const CHECKSUM_CONTENT_PATTERN = /^[a-f0-9]{64} {2}[^\\/\r\n]+\.exe\n$/;

function fail(message) {
  throw new Error(`Checksum creation failed: ${message}`);
}

function assertStableRegularStats(stats) {
  if (stats.isSymbolicLink() || !stats.isFile() || stats.size === 0n) fail("installer hash input must be a nonempty regular non-symlink file.");
  if (typeof stats.dev !== "bigint" || typeof stats.ino !== "bigint" || typeof stats.mtimeNs !== "bigint" || stats.dev === 0n || stats.ino === 0n) {
    fail("installer hash input lacks stable file identity metadata.");
  }
}

function sameStableStats(expected, current) {
  return current.isFile() && !current.isSymbolicLink() && expected.dev === current.dev && expected.ino === current.ino &&
    expected.size === current.size && expected.mode === current.mode && expected.mtimeNs === current.mtimeNs;
}

export async function sha256File(filePath) {
  const stats = await lstat(filePath, { bigint: true });
  assertStableRegularStats(stats);
  const handle = await open(filePath, "r");
  try {
    const opened = await handle.stat({ bigint: true });
    if (!sameStableStats(stats, opened)) fail("installer hash input changed before hashing.");
    const hash = createHash("sha256");
    for await (const chunk of handle.createReadStream({ autoClose: false, start: 0 })) hash.update(chunk);
    const completed = await handle.stat({ bigint: true });
    const current = await lstat(filePath, { bigint: true });
    if (!sameStableStats(stats, completed) || !sameStableStats(stats, current)) fail("installer hash input changed during hashing.");
    return hash.digest("hex");
  } finally {
    await handle.close();
  }
}

export function buildChecksumContent(hash, filename) {
  if (!/^[a-f0-9]{64}$/.test(hash)) fail("SHA-256 must be lowercase hexadecimal.");
  if (typeof filename !== "string" || filename !== basename(filename) || filename.length === 0) fail("checksum filename must be a safe basename.");
  return `${hash}  ${filename}\n`;
}

async function syncIfSupported(handle) {
  try {
    await handle.sync();
  } catch (error) {
    if (!(error && typeof error === "object" && ["EINVAL", "ENOTSUP", "EPERM"].includes(error.code))) throw error;
  }
}

function assertChecksumIdentity(stats, label) {
  if (stats.isSymbolicLink() || !stats.isFile() || typeof stats.dev !== "bigint" || typeof stats.ino !== "bigint" || stats.dev === 0n || stats.ino === 0n) {
    fail(`${label} lacks a stable regular-file identity.`);
  }
}

function sameChecksumIdentity(expected, current) {
  return current.isFile() && !current.isSymbolicLink() && expected.dev === current.dev && expected.ino === current.ino &&
    expected.size === current.size && expected.mode === current.mode && expected.mtimeNs === current.mtimeNs;
}

async function lstatChecksum(path, label) {
  const name = basename(path);
  const entries = await readdir(dirname(path), { withFileTypes: true });
  const exact = entries.find((entry) => entry.name === name);
  if (!exact) fail(`${label} exact path is missing: ${path}`);
  const stats = await lstat(path, { bigint: true });
  assertChecksumIdentity(stats, label);
  return stats;
}

export async function writeChecksumAtomically(releaseRoot, contents, options = {}) {
  const root = assertSafeReleaseRoot(releaseRoot);
  const assertSafeDirectory = async () => {
    const rootStats = await lstat(root);
    if (rootStats.isSymbolicLink() || !rootStats.isDirectory()) fail("release root must be a non-symlink directory.");
  };
  await assertSafeDirectory();
  if (typeof contents !== "string" || !CHECKSUM_CONTENT_PATTERN.test(contents)) fail("checksum contents must be one lowercase SHA-256 record with an EXE basename.");
  const targetPath = join(root, CHECKSUM_FILENAME);
  const temporaryPath = join(root, `.${CHECKSUM_FILENAME}.${process.pid}.${randomUUID()}.tmp`);
  const renameFile = options.rename ?? rename;
  let temporaryCreated = false;
  let temporary;
  try {
    temporary = await open(temporaryPath, "wx", 0o600);
    temporaryCreated = true;
    await temporary.writeFile(contents, "ascii");
    await syncIfSupported(temporary);
    const temporaryIdentity = await temporary.stat({ bigint: true });
    assertChecksumIdentity(temporaryIdentity, "checksum temporary file");
    if (options.beforeRename) await options.beforeRename();
    await renameFile(temporaryPath, targetPath);
    temporaryCreated = false;
    const rollbackPublishedChecksum = async () => {
      const currentPathStats = await lstatChecksum(targetPath, "published checksum");
      const currentHandleStats = await temporary.stat({ bigint: true });
      if (!sameChecksumIdentity(temporaryIdentity, currentPathStats) || !sameChecksumIdentity(temporaryIdentity, currentHandleStats)) {
        fail("published checksum ownership cannot be proven for rollback.");
      }
      await rm(targetPath, { force: true });
    };
    try {
      const publishedHandleStats = await temporary.stat({ bigint: true });
      const publishedPathStats = await lstatChecksum(targetPath, "published checksum");
      if (!sameChecksumIdentity(temporaryIdentity, publishedHandleStats) || !sameChecksumIdentity(temporaryIdentity, publishedPathStats)) {
        fail("published checksum ownership cannot be proven after rename.");
      }
      if (options.afterRename) await options.afterRename();
      const postRenameHandleStats = await temporary.stat({ bigint: true });
      const postRenamePathStats = await lstatChecksum(targetPath, "published checksum");
      if (!sameChecksumIdentity(temporaryIdentity, postRenameHandleStats) || !sameChecksumIdentity(temporaryIdentity, postRenamePathStats)) {
        fail("published checksum ownership cannot be proven after post-rename validation.");
      }
    } catch (error) {
      await rollbackPublishedChecksum();
      throw error;
    }
    try {
      const directory = await open(dirname(targetPath), "r");
      try {
        await syncIfSupported(directory);
      } finally {
        await directory.close();
      }
    } catch (error) {
      if (!(error && typeof error === "object" && ["EISDIR", "EPERM", "EINVAL", "ENOTSUP"].includes(error.code))) throw error;
    }
    return targetPath;
  } finally {
    if (temporary) await temporary.close();
    if (temporaryCreated) await rm(temporaryPath, { force: true });
  }
}

export async function writeChecksumForRelease(releaseRoot = defaultReleaseRoot(), version, options = {}) {
  const root = assertSafeReleaseRoot(releaseRoot);
  const installer = await openExpectedInstaller(root, version, options);
  try {
    if (options.testHooks?.beforeInstallerHash) await options.testHooks.beforeInstallerHash(installer.path);
    const hash = createHash("sha256");
    for await (const chunk of installer.handle.createReadStream({ autoClose: false, start: 0 })) hash.update(chunk);
    await installer.revalidate();
    return await writeChecksumAtomically(root, buildChecksumContent(hash.digest("hex"), basename(installer.path)), {
      // Node cannot atomically lock an ancestor chain on Windows. Keep this last validation-to-rename window minimal and fail closed around it.
      beforeRename: async () => {
        if (options.testHooks?.beforeChecksumPublish) await options.testHooks.beforeChecksumPublish(installer.path);
        await installer.releaseChain.revalidate();
        await installer.revalidateInstaller();
      },
      afterRename: async () => {
        if (options.testHooks?.afterChecksumRename) await options.testHooks.afterChecksumRename(installer.path, join(root, CHECKSUM_FILENAME));
        await installer.releaseChain.revalidate();
        await installer.revalidateInstaller();
      }
    });
  } finally {
    await installer.handle.close();
  }
}

function assertNoCliArguments(argv) {
  if (argv.length !== 0) fail("usage: node scripts/write-sha256.mjs");
}

export async function runChecksumCreation(releaseRoot = defaultReleaseRoot()) {
  const packageJson = await readProjectPackage();
  return writeChecksumForRelease(releaseRoot, packageJson.version);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  Promise.resolve().then(() => {
    assertNoCliArguments(process.argv.slice(2));
    return runChecksumCreation();
  }).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
