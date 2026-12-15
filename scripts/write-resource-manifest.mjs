import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const manifestName = "RESOURCE-MANIFEST.json";
const mediaTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".jpeg", "image/jpeg"],
  [".jpg", "image/jpeg"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".ps1", "text/plain; charset=utf-8"],
  [".cs", "text/plain; charset=utf-8"],
  [".py", "text/x-python; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".webp", "image/webp"],
  [".woff", "font/woff"],
  [".woff2", "font/woff2"]
]);

function portablePath(path) {
  return path.split(sep).join("/");
}

function assertSafePath(path) {
  const segments = path.split("/");
  if (!path || isAbsolute(path) || path.includes("\\") || segments.some((segment) => !segment || segment === "." || segment === ".." || segment.includes(":"))) {
    throw new Error(`Unsafe resource path: ${path}`);
  }
}

function assertUniquePaths(paths) {
  const seen = new Map();
  for (const path of paths) {
    assertSafePath(path);
    const key = path.normalize("NFC").toLowerCase();
    if (seen.has(key)) throw new Error(`Duplicate case-insensitive resource path: ${seen.get(key)} and ${path}`);
    seen.set(key, path);
  }
}

function sameIdentity(first, second) {
  return first.dev === second.dev && first.ino === second.ino && first.size === second.size;
}

function sameDirectoryIdentity(first, second) {
  return first.dev === second.dev && first.ino === second.ino;
}

function assertInside(root, candidate) {
  const child = relative(root, candidate);
  if (child === "" || (!child.startsWith(`..${sep}`) && child !== ".." && !isAbsolute(child))) return;
  throw new Error("Resource path escapes its root");
}

async function collectFiles(root, directory = root, excludedTopLevelDirectories = new Set()) {
  const directoryFacts = await lstat(directory);
  if (directoryFacts.isSymbolicLink()) throw new Error(`${directory} is a symlink or reparse point`);
  if (!directoryFacts.isDirectory()) throw new Error(`${directory} is not a resource directory`);
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === "__pycache__" || entry.name === "test_assistant.py") continue;
    if (directory === root && entry.isDirectory() && excludedTopLevelDirectories.has(entry.name)) continue;
    const path = join(directory, entry.name);
    const relativePath = portablePath(relative(root, path));
    if (entry.isSymbolicLink()) throw new Error(`${relativePath} is a symlink or reparse point`);
    if (relativePath === manifestName) {
      if (!entry.isFile()) throw new Error(`${manifestName} must be a regular file`);
      continue;
    }
    if (entry.isDirectory()) files.push(...await collectFiles(root, path, excludedTopLevelDirectories));
    else if (entry.isFile()) files.push(relativePath);
    else throw new Error(`${relativePath} is not a regular resource`);
  }
  return files;
}

async function readStableResource(rootRealPath, resourcesRoot, relativePath) {
  const extension = extname(relativePath).toLowerCase();
  const mediaType = relativePath === "tv-cast/WallTouch.TvCast.exe"
    ? "application/vnd.microsoft.portable-executable"
    : mediaTypes.get(extension);
  if (!mediaType) throw new Error(`Unsupported resource extension: ${relativePath}`);
  if (extension === ".map") throw new Error(`Source maps are forbidden resources: ${relativePath}`);
  const path = join(resourcesRoot, ...relativePath.split("/"));
  const before = await lstat(path, { bigint: true });
  if (before.isSymbolicLink()) throw new Error(`${relativePath} is a symlink or reparse point`);
  if (!before.isFile()) throw new Error(`${relativePath} is not a regular resource`);
  assertInside(rootRealPath, await realpath(path));
  const handle = await open(path, "r");
  try {
    const opened = await handle.stat({ bigint: true });
    if (!sameIdentity(before, opened)) throw new Error(`${relativePath} changed before it was opened`);
    const bytes = await handle.readFile();
    const after = await handle.stat({ bigint: true });
    const current = await lstat(path, { bigint: true });
    if (!sameIdentity(opened, after) || !sameIdentity(opened, current) || opened.size !== BigInt(bytes.byteLength)) {
      throw new Error(`${relativePath} changed while it was read`);
    }
    return {
      path: relativePath,
      bytes: bytes.byteLength,
      mediaType,
      sha256: createHash("sha256").update(bytes).digest("hex")
    };
  } finally {
    await handle.close();
  }
}

async function replaceFile(path, bytes) {
  const parent = dirname(path);
  await mkdir(parent, { recursive: true });
  const temporary = join(parent, `.${path.split(/[\\/]/).at(-1)}.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, bytes, { flag: "wx" });
    try {
      await rename(temporary, path);
    } catch (error) {
      if (!(error && typeof error === "object" && "code" in error && (error.code === "EEXIST" || error.code === "EPERM"))) throw error;
      const backup = join(parent, `.${path.split(/[\\/]/).at(-1)}.${randomUUID()}.backup`);
      await rename(path, backup);
      try {
        await rename(temporary, path);
      } catch (replacementError) {
        await rename(backup, path);
        throw replacementError;
      }
      await rm(backup);
    }
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function writeResourceManifest({ resourcesRoot, generatedModulePath, excludedTopLevelDirectories = [] }) {
  if (!isAbsolute(resourcesRoot) || !isAbsolute(generatedModulePath)) throw new Error("Resource and generated module paths must be absolute");
  const normalizedRoot = resolve(resourcesRoot);
  const normalizedGenerated = resolve(generatedModulePath);
  const generatedRelative = relative(normalizedRoot, normalizedGenerated);
  if (generatedRelative === "" || (!generatedRelative.startsWith(`..${sep}`) && generatedRelative !== ".." && !isAbsolute(generatedRelative))) {
    throw new Error("Generated module must be outside the resource root");
  }
  const rootFacts = await lstat(normalizedRoot, { bigint: true });
  if (rootFacts.isSymbolicLink()) throw new Error("Resource root is a symlink or reparse point");
  if (!rootFacts.isDirectory()) throw new Error("Resource root is not a directory");
  const rootRealPath = await realpath(normalizedRoot);
  const comparable = (path) => process.platform === "win32" ? path.toLowerCase() : path;
  if (comparable(rootRealPath) !== comparable(normalizedRoot)) {
    throw new Error("Resource root has a symlink or reparse-point ancestor");
  }
  const exclusions = new Set(excludedTopLevelDirectories);
  for (const directory of exclusions) {
    if (typeof directory !== "string" || !directory || directory.includes("/") || directory.includes("\\") || directory === "." || directory === "..") {
      throw new Error(`Unsafe excluded resource directory: ${String(directory)}`);
    }
  }
  const paths = (await collectFiles(normalizedRoot, normalizedRoot, exclusions)).sort();
  assertUniquePaths(paths);
  const files = [];
  for (const path of paths) files.push(await readStableResource(rootRealPath, normalizedRoot, path));
  if (!sameDirectoryIdentity(rootFacts, await lstat(normalizedRoot, { bigint: true }))) throw new Error("Resource root changed while manifest was generated");
  const manifestBytes = Buffer.from(JSON.stringify({ version: 1, files }, null, 2) + "\n", "utf8");
  const sha256 = createHash("sha256").update(manifestBytes).digest("hex");
  const generatedBytes = Buffer.from(
    `export const expectedResourceManifestBytes = ${manifestBytes.byteLength};\n` +
    `export const expectedResourceManifestSha256 = "${sha256}";\n`,
    "utf8"
  );
  await replaceFile(join(normalizedRoot, manifestName), manifestBytes);
  await replaceFile(normalizedGenerated, generatedBytes);
  return { bytes: manifestBytes.byteLength, sha256, files: files.length };
}

async function main() {
  if (process.argv.length !== 2) throw new Error("Usage: npm run resources:manifest");
  const result = await writeResourceManifest({
    resourcesRoot: resolve("resources"),
    generatedModulePath: resolve("src", "main", "provisioning", "resourceManifest.generated.ts"),
    excludedTopLevelDirectories: ["display-watch"]
  });
  process.stdout.write(`Wrote ${result.files} resource entries, ${result.bytes} manifest bytes, ${result.sha256}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
