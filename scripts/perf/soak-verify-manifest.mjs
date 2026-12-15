import { lstat, readFile, readdir } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyHashedRunManifest } from "./soak-finalize.mjs";

export { verifyHashedRunManifest };

function fail(message) { throw new Error(message); }

export async function verifySoakManifestDirectory(directory) {
  const root = resolve(directory);
  const rootStats = await lstat(root);
  if (!rootStats.isDirectory() || rootStats.isSymbolicLink()) fail("Soak artifact root must be a real directory.");
  const manifestPath = resolve(root, "run-manifest.json");
  const manifestStats = await lstat(manifestPath);
  if (!manifestStats.isFile() || manifestStats.isSymbolicLink() || manifestStats.size < 2 || manifestStats.size > 256 * 1024 * 1024) fail("Run manifest is not a bounded regular file.");
  let manifest;
  try { manifest = JSON.parse(await readFile(manifestPath, "utf8")); } catch { fail("Run manifest is not valid JSON."); }
  if (!Array.isArray(manifest?.artifacts)) fail("Run manifest artifact list is missing.");
  const artifacts = new Map();
  for (const record of manifest.artifacts) {
    if (!record || typeof record.path !== "string") fail("Run manifest artifact record is invalid.");
    if (record.path !== basename(record.path)) fail("Run manifest artifacts must use the flat soak artifact directory.");
    const artifactPath = resolve(root, record.path);
    if (!artifactPath.startsWith(`${root}\\`) && artifactPath !== root) fail("Run manifest artifact path escapes its root.");
    const stats = await lstat(artifactPath);
    if (!stats.isFile() || stats.isSymbolicLink() || stats.size > 512 * 1024 * 1024) fail(`Run manifest artifact is not a bounded regular file: ${record.path}`);
    artifacts.set(record.path, await readFile(artifactPath));
  }
  const expectedNames = [...artifacts.keys(), "run-manifest.json"].sort();
  const actualNames = (await readdir(root)).sort();
  if (actualNames.length !== expectedNames.length || actualNames.some((name, index) => name !== expectedNames[index])) fail("Run manifest artifact set contains an unhashed or missing artifact.");
  verifyHashedRunManifest(manifest, artifacts);
  return Object.freeze({ schemaVersion: 1, valid: true, artifactCount: artifacts.size });
}

function parse(argv) {
  if (argv.length !== 2 || argv[0] !== "--directory" || typeof argv[1] !== "string" || argv[1].length === 0) fail("Usage: node soak-verify-manifest.mjs --directory <artifact-directory>");
  return argv[1];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  verifySoakManifestDirectory(parse(process.argv.slice(2))).then((result) => process.stdout.write(`${JSON.stringify(result)}\n`)).catch((error) => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
}
