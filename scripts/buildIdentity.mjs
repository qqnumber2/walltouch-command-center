import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

export const BUILD_PROFILES = Object.freeze(["legacy", "qualification", "release"]);

export const COMMON_SOURCE_INPUT_HASH_EXCLUSIONS = Object.freeze([
  ".git/**",
  "node_modules/**",
  "out/**",
  "dist-qualification/**",
  "dist-release/**",
  "release/**",
  "coverage/**",
  "artifacts/**",
  ".superpowers/**",
  "**/*.log",
  "artifacts-home-*.png",
  ".edge-*-profile*/**",
  "docs/theme-art/reviews/**",
  "docs/performance/reviews/**",
  "docs/verification/INSTALLER-VERIFICATION.json",
  "docs/security/release-bundle-inspection.json",
  "docs/hardware/proof-touch-qualification.json",
  "docs/hardware/proof-wake-qualification.md",
  "docs/hardware/proof-accessibility.md",
  "docs/hardware/touch-qualification.json",
  "docs/hardware/wake-qualification.md",
  "docs/MASTER_REVIEW.md",
  "design-qa.md"
]);

export function assertBuildProfile(profile) {
  if (!BUILD_PROFILES.includes(profile)) throw new Error(`Unsupported build profile: ${profile}`);
  return profile;
}

export function deriveFullBuildInputHash(commonSourceInputHash, profile) {
  assertBuildProfile(profile);
  return createHash("sha256").update(`commonSourceInputHash=${commonSourceInputHash}\nprofile=${profile}\n`).digest("hex");
}

export function createBuildIdentity(projectRoot, profile) {
  return createBuildIdentityWithGit(projectRoot, profile, executeGitCommand);
}

export function createBuildIdentityForTest(projectRoot, profile, runGitCommand) {
  return createBuildIdentityWithGit(projectRoot, profile, runGitCommand);
}

export function hashCommonSourceInputsForTest(projectRoot) {
  return hashCommonSourceInputs(resolve(projectRoot));
}

export function comparePortablePaths(left, right) {
  return Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"));
}

function createBuildIdentityWithGit(projectRoot, profile, runGitCommand) {
  const normalizedProfile = assertBuildProfile(profile);
  const root = resolve(projectRoot);
  const gitCommit = requireGitOutput(root, ["rev-parse", "HEAD"], runGitCommand);
  const context = gitProjectContext(root, runGitCommand);
  const commonSourceInputHash = hashCommonSourceInputs(root);
  return Object.freeze({
    profile: normalizedProfile,
    gitCommit,
    dirtyPatchHash: hashDirtyInputState(root, context, runGitCommand),
    commonSourceInputHash,
    fullBuildInputHash: deriveFullBuildInputHash(commonSourceInputHash, normalizedProfile),
    commonSourceInputHashExclusions: COMMON_SOURCE_INPUT_HASH_EXCLUSIONS
  });
}

export async function hashOutputDirectory(outputDirectory) {
  const root = resolve(outputDirectory);
  const files = await collectFiles(root, (relativePath) => relativePath === "build-manifest.json");
  const records = await Promise.all(files.map(async (absolutePath) => {
    const path = toPortablePath(relative(root, absolutePath));
    return Object.freeze({ path, sha256: sha256(await readFile(absolutePath)) });
  }));
  const orderedFiles = records.sort((left, right) => comparePortablePaths(left.path, right.path));
  const aggregateInput = orderedFiles.map((file) => `${file.path}\0${file.sha256}\n`).join("");
  return Object.freeze({
    bundleSha256: sha256(aggregateInput),
    files: Object.freeze(orderedFiles)
  });
}

export async function writeBuildManifest(outputDirectory, identity) {
  const bundle = await hashOutputDirectory(outputDirectory);
  const manifest = {
    schemaVersion: 1,
    profile: identity.profile,
    gitCommit: identity.gitCommit,
    dirtyPatchHash: identity.dirtyPatchHash,
    commonSourceInputHash: identity.commonSourceInputHash,
    fullBuildInputHash: identity.fullBuildInputHash,
    commonSourceInputHashExclusions: identity.commonSourceInputHashExclusions,
    bundleSha256: bundle.bundleSha256,
    bundleFiles: bundle.files
  };
  await writeFile(join(outputDirectory, "build-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return Object.freeze(manifest);
}

function hashCommonSourceInputs(projectRoot) {
  const files = collectFilesSync(projectRoot, isExcludedInputPath)
    .sort((left, right) => comparePortablePaths(toPortablePath(relative(projectRoot, left)), toPortablePath(relative(projectRoot, right))));
  const hash = createHash("sha256");
  hash.update("walltouch-common-source-input-v1\n");
  hash.update(`toolchain.node=${process.version}\n`);
  for (const absolutePath of files) {
    const path = toPortablePath(relative(projectRoot, absolutePath));
    hash.update(`path=${path}\nsha256=${sha256(readFileSync(absolutePath))}\n`);
  }
  return hash.digest("hex");
}

function collectFilesSync(root, shouldExcludePath) {
  const output = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory, { withFileTypes: true }).sort((left, right) => comparePortablePaths(left.name, right.name))) {
      const absolutePath = join(directory, entry.name);
      const relativePath = toPortablePath(relative(root, absolutePath));
      if (entry.isDirectory()) {
        if (!shouldExcludePath(relativePath)) walk(absolutePath);
      } else if (entry.isFile() && !shouldExcludePath(relativePath)) {
        output.push(absolutePath);
      }
    }
  };
  walk(root);
  return output;
}

async function collectFiles(root, shouldExcludeFile) {
  const output = [];
  const walk = async (directory) => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((left, right) => comparePortablePaths(left.name, right.name))) {
      const absolutePath = join(directory, entry.name);
      const relativePath = toPortablePath(relative(root, absolutePath));
      if (entry.isDirectory()) await walk(absolutePath);
      else if (entry.isFile() && !shouldExcludeFile(relativePath)) output.push(absolutePath);
    }
  };
  await walk(root);
  return output;
}

function executeGitCommand(projectRoot, args) {
  return execFileSync("git", args, { cwd: projectRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
}

function requireGitOutput(projectRoot, args, runGitCommand) {
  const output = runGitOrThrow(projectRoot, args, runGitCommand);
  const normalizedOutput = output.trim();
  if (!normalizedOutput) throw new Error(`Git command failed: git ${args.join(" ")}`);
  return normalizedOutput;
}

function runGitOrThrow(projectRoot, args, runGitCommand) {
  try {
    const output = runGitCommand(projectRoot, args);
    if (typeof output !== "string") throw new Error("non-string output");
    return output;
  } catch {
    throw new Error(`Git command failed: git ${args.join(" ")}`);
  }
}

function hashDirtyInputState(projectRoot, context, runGitCommand) {
  const records = new Map();
  for (const path of gitPathList(context, ["diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", "HEAD", "--"], runGitCommand)) {
    if (!isExcludedInputPath(path)) records.set(path, "tracked");
  }
  for (const path of gitPathList(context, ["ls-files", "--others", "--exclude-standard", "--full-name", "-z", "--"], runGitCommand)) {
    if (!isExcludedInputPath(path) && !records.has(path)) records.set(path, "untracked");
  }

  const hash = createHash("sha256");
  hash.update("walltouch-dirty-input-state-v1\n");
  for (const [path, origin] of [...records.entries()].sort(([left], [right]) => comparePortablePaths(left, right))) {
    const absolutePath = projectPath(projectRoot, path);
    if (!existsSync(absolutePath)) {
      hash.update(`origin=${origin}\0path=${path}\0state=deleted\n`);
      continue;
    }
    const stats = lstatSync(absolutePath);
    if (!stats.isFile()) continue;
    hash.update(`origin=${origin}\0path=${path}\0mode=${stats.mode.toString(8)}\0sha256=${sha256(readFileSync(absolutePath))}\n`);
  }
  return hash.digest("hex");
}

function gitPathList(context, args, runGitCommand) {
  const output = runGitOrThrow(context.repositoryRoot, args, runGitCommand);
  return output
    .split("\0")
    .filter(Boolean)
    .map(normalizeRelativePath)
    .map((path) => toProjectRelativePath(path, context.projectPrefix))
    .filter(Boolean);
}

function gitProjectContext(projectRoot, runGitCommand) {
  const repositoryRoot = requireGitOutput(projectRoot, ["rev-parse", "--show-toplevel"], runGitCommand);
  const projectPrefix = normalizeRelativePath(toPortablePath(relative(repositoryRoot, projectRoot)));
  if (projectPrefix.startsWith("../") || projectPrefix.includes("/../")) throw new Error(`Project root is outside its Git repository: ${projectRoot}`);
  return { repositoryRoot, projectPrefix };
}

function toProjectRelativePath(gitPath, projectPrefix) {
  if (!projectPrefix) return gitPath;
  if (!gitPath.startsWith(`${projectPrefix}/`)) return "";
  return gitPath.slice(projectPrefix.length + 1);
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function toPortablePath(path) {
  return path.split(sep).join("/");
}

function projectPath(projectRoot, relativePath) {
  const absolutePath = resolve(projectRoot, relativePath);
  if (absolutePath !== projectRoot && !absolutePath.startsWith(`${projectRoot}${sep}`)) throw new Error(`Dirty input path escapes project root: ${relativePath}`);
  return absolutePath;
}

function normalizeRelativePath(path) {
  return toPortablePath(path).replace(/^\.\//, "").replace(/\/+$/, "");
}

function isExcludedInputPath(relativePath) {
  const path = normalizeRelativePath(relativePath);
  const rootDirectories = [".git", "node_modules", "out", "dist-qualification", "dist-release", "release", "coverage", "artifacts", ".superpowers"];
  if (rootDirectories.some((directory) => path === directory || path.startsWith(`${directory}/`))) return true;
  if (path === "docs/theme-art/reviews" || path.startsWith("docs/theme-art/reviews/")) return true;
  if (path === "docs/performance/reviews" || path.startsWith("docs/performance/reviews/")) return true;
  if ([
    "docs/verification/INSTALLER-VERIFICATION.json",
    "docs/security/release-bundle-inspection.json",
    "docs/hardware/proof-touch-qualification.json",
    "docs/hardware/proof-wake-qualification.md",
    "docs/hardware/proof-accessibility.md",
    "docs/hardware/touch-qualification.json",
    "docs/hardware/wake-qualification.md",
    "docs/MASTER_REVIEW.md",
    "design-qa.md"
  ].includes(path)) return true;
  return path.endsWith(".log") || /^artifacts-home-.*\.png$/.test(path) || /^\.edge-.*-profile(?:\/|$)/.test(path);
}
