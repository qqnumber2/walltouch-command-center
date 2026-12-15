import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { inspectBoardReleaseArtifacts, loadBundleTextFiles } from "./inspect-release-bundle.mjs";

const execFileAsync = promisify(execFile);
const projectRoot = resolve(import.meta.dirname, "..");
const extractionPrefix = "walltouch-board-old-release-";

const argumentsMap = parseArguments(process.argv.slice(2));
const currentAsar = resolve(argumentsMap["--current-asar"]);
const oldInstaller = resolve(argumentsMap["--old-installer"]);
const output = resolve(argumentsMap["--output"]);
const sevenZip = await resolveSevenZip();
const extraction = await mkdtemp(join(tmpdir(), extractionPrefix));
let evidence;

try {
  const { stdout: sevenZipInfo } = await execFileAsync(sevenZip, ["i"], { windowsHide: true, timeout: 15_000, maxBuffer: 1024 * 1024 });
  const sevenZipVersion = sevenZipInfo.match(/7-Zip \(a\) ([0-9.]+)/u)?.[1];
  if (!sevenZipVersion) throw new Error("Could not determine 7-Zip version");
  await assertBoundedRegularFile(currentAsar, 2 * 1024 * 1024 * 1024);
  await assertBoundedRegularFile(oldInstaller, 512 * 1024 * 1024);
  await execFileAsync(sevenZip, ["x", "-y", `-o${extraction}`, oldInstaller], {
    windowsHide: true,
    timeout: 120_000,
    maxBuffer: 4 * 1024 * 1024
  });
  const oldAsar = join(extraction, "resources", "app.asar");
  await assertBoundedRegularFile(oldAsar, 2 * 1024 * 1024 * 1024);

  const [currentBytes, currentFiles, installerBytes, oldAsarBytes, oldFiles] = await Promise.all([
    readFile(currentAsar),
    loadBundleTextFiles(currentAsar),
    readFile(oldInstaller),
    readFile(oldAsar),
    loadBundleTextFiles(oldAsar)
  ]);
  const resolvedArtifacts = inspectBoardReleaseArtifacts(currentFiles);
  const currentVersion = readEmbeddedVersion(currentFiles);
  const oldVersion = readEmbeddedVersion(oldFiles);
  const buildManifest = JSON.parse(requiredFile(currentFiles, "dist-release/build-manifest.json").toString("utf8"));
  let preBoardReason = "";
  try {
    inspectBoardReleaseArtifacts(oldFiles);
  } catch (error) {
    preBoardReason = error instanceof Error ? error.message : String(error);
  }
  if (!/Board main runtime/iu.test(preBoardReason)) throw new Error("Preserved installer did not reproduce the expected missing Board main runtime failure");

  evidence = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sourceBaseRevision: buildManifest.gitCommit,
    invocation: { currentAsar: repoRelativeOrBasename(currentAsar), oldInstaller: repoRelativeOrBasename(oldInstaller), output: repoRelativeOrBasename(output) },
    tool: {
      nodeVersion: process.version,
      sevenZipName: basename(sevenZip),
      sevenZipVersion,
      sevenZipInvocation: "7za x -y -o<owned-temp> <old-installer>"
    },
    current: {
      result: "PASS",
      version: currentVersion,
      asarPath: repoRelative(currentAsar),
      asarSha256: sha256(currentBytes),
      buildIdentity: {
        profile: buildManifest.profile,
        dirtyPatchHash: buildManifest.dirtyPatchHash,
        commonSourceInputHash: buildManifest.commonSourceInputHash,
        fullBuildInputHash: buildManifest.fullBuildInputHash,
        bundleSha256: buildManifest.bundleSha256
      },
      resolvedArtifacts,
      files: Object.entries(resolvedArtifacts).map(([role, path]) => ({ role, path, sha256: sha256(requiredFile(currentFiles, path)) }))
    },
    preBoard: {
      result: "FAIL",
      version: oldVersion,
      installerPath: repoRelative(oldInstaller),
      installerSha256: sha256(installerBytes),
      extractedAsarSha256: sha256(oldAsarBytes),
      reason: preBoardReason,
      extractionTemporaryDirectoryRemoved: true
    }
  };
} finally {
  await removeOwnedExtraction(extraction);
}

await mkdir(dirname(output), { recursive: true });
const serialized = `${JSON.stringify(evidence, null, 2)}\n`;
if (Buffer.byteLength(serialized) > 64 * 1024) throw new Error("Board release inspection record exceeds 64 KiB");
await writeFile(output, serialized, "utf8");
process.stdout.write(`${JSON.stringify({ result: evidence.current.result, output: repoRelativeOrBasename(output) })}\n`);

function parseArguments(argv) {
  const expected = ["--current-asar", "--old-installer", "--output"];
  if (argv.length !== expected.length * 2) throw new Error(`Usage: ${expected.map((flag) => `${flag} <path>`).join(" ")}`);
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!expected.includes(flag) || Object.hasOwn(values, flag) || !value) throw new Error(`Unknown, duplicate, or empty argument: ${String(flag)}`);
    values[flag] = value;
  }
  return values;
}

async function resolveSevenZip() {
  const candidates = [
    process.env.WALLTOUCH_7ZA_EXECUTABLE?.trim(),
    join(projectRoot, "node_modules", "7zip-bin", "win", "x64", "7za.exe"),
    join(projectRoot, "node_modules", "7zip-bin", "win", "ia32", "7za.exe")
  ].filter(Boolean);
  for (const candidate of candidates) {
    try { await assertBoundedRegularFile(resolve(candidate), 16 * 1024 * 1024); return resolve(candidate); } catch { /* try next */ }
  }
  throw new Error("7za.exe not found; set WALLTOUCH_7ZA_EXECUTABLE to electron-builder's 7-Zip tool");
}

async function assertBoundedRegularFile(path, maximumBytes) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size <= 0 || info.size > maximumBytes) throw new Error(`Expected a bounded regular file: ${path}`);
}

function readEmbeddedVersion(files) {
  const entries = [...files.entries()].filter(([path]) => path === "package.json" || path.endsWith("/package.json"));
  if (entries.length !== 1) throw new Error("ASAR must contain exactly one package.json");
  const version = JSON.parse(entries[0][1].toString("utf8")).version;
  if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/u.test(version)) throw new Error("ASAR package version is invalid");
  return version;
}

function requiredFile(files, path) {
  const bytes = files.get(path);
  if (!bytes) throw new Error(`Resolved Board artifact disappeared: ${path}`);
  return bytes;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function repoRelative(path) {
  const child = relative(projectRoot, path);
  if (child === "" || isAbsolute(child) || child === ".." || child.startsWith(`..${sep}`)) throw new Error(`Artifact must be inside the repository: ${path}`);
  return child.replaceAll("\\", "/");
}

function repoRelativeOrBasename(path) {
  try { return repoRelative(path); } catch { return basename(path); }
}

async function removeOwnedExtraction(path) {
  const root = resolve(tmpdir());
  const child = relative(root, resolve(path));
  if (!basename(path).startsWith(extractionPrefix) || child === "" || child === ".." || child.startsWith(`..${sep}`)) {
    throw new Error("Refusing to remove an unowned installer extraction directory");
  }
  await rm(path, { recursive: true, force: true });
}
