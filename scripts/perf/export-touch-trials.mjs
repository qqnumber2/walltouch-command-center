import { connect as connectPipe } from "node:net";
import { lstat, mkdir, open, realpath, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertTouchTrialEvidenceShape, validateTouchTrials } from "./validate-touch-trials.mjs";

export const qualificationPipePath = String.raw`\\.\pipe\walltouch-qualification`;
export const trackedTouchEvidencePath = String.raw`docs\hardware\proof-touch-qualification.json`;
const forbiddenKeys = new Set(["coordinate", "coordinates", "path", "paths", "target", "targets", "content", "provider", "providerstate", "freetext", "useridentity"]);

export function parseExportArguments(args) {
  const hasOutput = args.length === 4;
  if ((args.length !== 2 && !hasOutput) || args[0] !== "--pipe" || (hasOutput && args[2] !== "--output")) {
    throw new Error("Usage: export-touch-trials.mjs --pipe \\\\.\\pipe\\walltouch-qualification [--output docs\\hardware\\proof-touch-qualification.json]");
  }
  if (args[1] !== qualificationPipePath) throw new Error("The exact qualification pipe is required");
  if (hasOutput && args[3] !== trackedTouchEvidencePath) throw new Error("The exact tracked output docs\\hardware\\proof-touch-qualification.json is required");
  return { pipePath: args[1], outputPath: hasOutput ? args[3] : undefined };
}

function assertPlainAggregate(value, key = "root") {
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Aggregate evidence contains a non-finite number");
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertPlainAggregate(item, key);
    return;
  }
  if (typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype) throw new Error("Aggregate evidence contains an unsupported value");
  for (const [childKey, childValue] of Object.entries(value)) {
    if (forbiddenKeys.has(childKey.replace(/[^a-z]/gi, "").toLowerCase())) throw new Error(`Aggregate evidence contains forbidden field ${childKey}`);
    assertPlainAggregate(childValue, childKey);
  }
}

export function validateAggregateEnvelope(value) {
  assertPlainAggregate(value);
  try {
    return assertTouchTrialEvidenceShape(value);
  } catch (error) {
    throw new Error(`Pipe response is not strict aggregate touch-trial evidence: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}

function sortDeep(value) {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value !== null && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortDeep(value[key])]));
  return value;
}

export function canonicalStringify(value) {
  return JSON.stringify(sortDeep(value));
}

function samePath(left, right) {
  return resolve(left).localeCompare(resolve(right), undefined, { sensitivity: "accent" }) === 0;
}

async function ensureRealDirectory(directory) {
  try {
    await mkdir(directory);
  } catch (error) {
    if (!error || typeof error !== "object" || !("code" in error) || error.code !== "EEXIST") throw error;
  }
  const info = await lstat(directory, { bigint: true });
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("Tracked touch-evidence directories must be real directories");
}

function identity(stats) {
  return Object.freeze({ dev: stats.dev, ino: stats.ino });
}

function sameIdentity(left, right) {
  return left?.dev === right?.dev && left?.ino === right?.ino;
}

async function readRealDirectoryIdentity(path, label) {
  const stats = await lstat(path, { bigint: true });
  if (!stats.isDirectory() || stats.isSymbolicLink()) throw new Error(`${label} must remain a real directory`);
  return identity(stats);
}

async function assertHeldOutputIdentity({ handle, resolvedOutput, realOutput, directories, openedFileIdentity }) {
  for (const directory of directories) {
    const current = await readRealDirectoryIdentity(directory.path, directory.label);
    if (!sameIdentity(current, directory.identity)) throw new Error(`${directory.label} changed during tracked touch-evidence publication`);
  }
  const pathStats = await lstat(resolvedOutput, { bigint: true });
  const handleStats = await handle.stat({ bigint: true });
  if (!pathStats.isFile() || pathStats.isSymbolicLink() || !handleStats.isFile() || !sameIdentity(identity(pathStats), openedFileIdentity) || !sameIdentity(identity(handleStats), openedFileIdentity)) {
    throw new Error("Tracked touch-evidence output identity changed during publication");
  }
  if (!samePath(await realpath(resolvedOutput), realOutput)) throw new Error("Tracked touch-evidence output escaped the project root");
}

export async function writeTrackedTouchTrialEvidence({ projectRoot, outputPath, evidence, afterOpen }) {
  if (outputPath !== trackedTouchEvidencePath) throw new Error("The exact tracked output docs\\hardware\\proof-touch-qualification.json is required");
  const validated = validateAggregateEnvelope(evidence);
  const qualification = validateTouchTrials(validated);
  if (qualification.verdict !== "PASS") {
    throw new Error(`Aggregate touch evidence does not satisfy qualification thresholds: ${qualification.violations.join("; ")}`);
  }

  const resolvedRoot = resolve(projectRoot);
  const docsDirectory = join(resolvedRoot, "docs");
  const outputDirectory = join(docsDirectory, "hardware");
  const resolvedOutput = join(outputDirectory, "proof-touch-qualification.json");
  const rootIdentity = await readRealDirectoryIdentity(resolvedRoot, "Project root");
  await ensureRealDirectory(docsDirectory);
  await ensureRealDirectory(outputDirectory);
  const realRoot = await realpath(resolvedRoot);
  if (!samePath(realRoot, resolvedRoot)) throw new Error("Tracked touch-evidence project root must not be redirected");
  const realOutputDirectory = await realpath(outputDirectory);
  if (!samePath(realOutputDirectory, join(realRoot, "docs", "hardware"))) throw new Error("Tracked touch-evidence output escaped the project root");
  const directories = Object.freeze([
    Object.freeze({ path: resolvedRoot, label: "Project root", identity: rootIdentity }),
    Object.freeze({ path: docsDirectory, label: "Tracked docs directory", identity: await readRealDirectoryIdentity(docsDirectory, "Tracked docs directory") }),
    Object.freeze({ path: outputDirectory, label: "Tracked hardware directory", identity: await readRealDirectoryIdentity(outputDirectory, "Tracked hardware directory") })
  ]);
  const realOutput = join(realRoot, "docs", "hardware", "proof-touch-qualification.json");

  let handle;
  let openedFileIdentity;
  try {
    handle = await open(resolvedOutput, "wx", 0o600);
    openedFileIdentity = identity(await handle.stat({ bigint: true }));
    if (afterOpen !== undefined) {
      if (typeof afterOpen !== "function") throw new Error("Tracked touch-evidence after-open hook is invalid");
      await afterOpen(Object.freeze({ resolvedOutput, outputDirectory }));
    }
    await assertHeldOutputIdentity({ handle, resolvedOutput, realOutput, directories, openedFileIdentity });
    await handle.writeFile(`${canonicalStringify(validated)}\n`, "utf8");
    await handle.sync();
    await assertHeldOutputIdentity({ handle, resolvedOutput, realOutput, directories, openedFileIdentity });
    await handle.close();
    handle = undefined;
    const finalStats = await lstat(resolvedOutput, { bigint: true });
    if (!finalStats.isFile() || finalStats.isSymbolicLink() || !sameIdentity(identity(finalStats), openedFileIdentity)) throw new Error("Tracked touch-evidence output identity changed after close");
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "EEXIST") {
      throw new Error("Tracked touch evidence already exists; overwrite is refused", { cause: error });
    }
    if (handle) {
      try { await handle.truncate(0); await handle.sync(); } catch { /* best-effort evidence scrubbing after a failed identity check */ }
      try { await handle.close(); } catch { /* best-effort handle cleanup preserves the owning failure */ }
    }
    if (openedFileIdentity) {
      try {
        const current = await lstat(resolvedOutput, { bigint: true });
        if (current.isFile() && !current.isSymbolicLink() && sameIdentity(identity(current), openedFileIdentity)) await rm(resolvedOutput);
      } catch { /* a moved or removed path must not mask the owning publication failure */ }
    }
    throw error;
  }
  return resolvedOutput;
}

export function requestTouchTrialEvidence({ pipePath, connect = connectPipe, timeoutMs = 5_000, maximumResponseBytes = 1_048_576 }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let bytes = 0;
    let body = "";
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve(value);
    };
    const socket = connect(pipePath, () => socket.write('{"schemaVersion":1,"type":"export"}\n'));
    const timer = setTimeout(() => finish(new Error("Touch-trial export timed out")), timeoutMs);
    socket.on("error", (error) => finish(error));
    socket.on("data", (chunk) => {
      bytes += chunk.byteLength;
      if (bytes > maximumResponseBytes) {
        finish(new Error("Touch-trial response is too large"));
        return;
      }
      body += chunk.toString("utf8");
    });
    socket.on("end", () => {
      try {
        const lines = body.split("\n").filter((line) => line.length > 0);
        if (lines.length !== 1) throw new Error("Expected exactly one aggregate response");
        finish(undefined, validateAggregateEnvelope(JSON.parse(lines[0])));
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    });
  });
}

async function main() {
  const { pipePath, outputPath } = parseExportArguments(process.argv.slice(2));
  const evidence = await requestTouchTrialEvidence({ pipePath });
  if (outputPath === undefined) {
    process.stdout.write(`${canonicalStringify(evidence)}\n`);
    return;
  }
  const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
  await writeTrackedTouchTrialEvidence({ projectRoot, outputPath, evidence });
  process.stdout.write(`Validated aggregate touch evidence written to ${trackedTouchEvidencePath}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
