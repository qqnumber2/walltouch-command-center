import { lstat, open, readdir } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const textExtensions = new Set([".json", ".jsonl", ".csv", ".txt", ".log", ".md"]);
const binaryExtensions = new Set([".png", ".webp", ".wav", ".exe", ".dll", ".asar"]);
const forbiddenKeys = /^(?:x|y|left|right|top|bottom|coordinate|coordinates|moduleId|userName|commandLine|executablePath|authenticationToken|controlSecret|hmacSha256|requestNonce|pipeName)$/i;
const absolutePath = /(?:[a-z]:[\\/]|\\\\[^\\\s]+\\)/i;
const maximumFileBytes = 64 * 1024 * 1024;
const maximumSampleStreamBytes = 384 * 1024 * 1024;
const maximumTotalBytes = 512 * 1024 * 1024;
const maximumFiles = 10_000;

function fail(message) { throw new Error(`Performance artifact privacy failure: ${message}`); }
function isObject(value) { return value !== null && typeof value === "object" && !Array.isArray(value); }

function parseArguments(argv) {
  let root;
  const secretEnvironmentNames = [];
  if (!Array.isArray(argv) || argv.length < 2 || argv.length % 2 !== 0) fail("arguments are invalid.");
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (typeof value !== "string" || value.length === 0 || value.includes("\0")) fail("arguments are invalid.");
    if (flag === "--root" && root === undefined) root = resolve(value);
    else if (flag === "--secret-env" && /^[A-Z][A-Z0-9_]{0,127}$/.test(value) && !secretEnvironmentNames.includes(value)) secretEnvironmentNames.push(value);
    else fail("arguments are invalid.");
  }
  if (!root) fail("root is required.");
  return { root, secretEnvironmentNames };
}

function assertPrivateTextAbsent(text, secrets, label) {
  if (absolutePath.test(text)) fail(`${label} contains an absolute local path.`);
  for (const secret of secrets) if (secret.length >= 16 && text.includes(secret)) fail(`${label} contains transient authority.`);
}

function inspectJson(value, secrets, label) {
  if (Array.isArray(value)) {
    for (const entry of value) inspectJson(entry, secrets, label);
    return;
  }
  if (!isObject(value)) {
    if (typeof value === "string") assertPrivateTextAbsent(value, secrets, label);
    return;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (forbiddenKeys.test(key)) fail(`${label} contains forbidden field ${key}.`);
    inspectJson(entry, secrets, label);
  }
}

export function maximumTextArtifactBytes(name) {
  return name === "samples.jsonl" ? maximumSampleStreamBytes : maximumFileBytes;
}

async function readStableText(path, size, name) {
  if ((size === 0 && name !== "transitions.jsonl") || size > maximumTextArtifactBytes(name)) fail("a text artifact is empty or oversized.");
  if (size === 0) return "";
  const handle = await open(path, "r");
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size !== size) fail("an artifact changed before reading.");
    const bytes = Buffer.alloc(size);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    const after = await handle.stat();
    if (bytesRead !== bytes.length || after.size !== before.size || after.mtimeMs !== before.mtimeMs) fail("an artifact changed while reading.");
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } finally { await handle.close(); }
}

export async function scanPerformanceArtifacts(root, secrets = []) {
  const rootStats = await lstat(root);
  if (!rootStats.isDirectory() || rootStats.isSymbolicLink()) fail("root is not a real directory.");
  let scannedFiles = 0;
  let skippedBinaryFiles = 0;
  let totalBytes = 0;
  const pending = [root];
  while (pending.length > 0) {
    const directory = pending.pop();
    const entries = await readdir(directory, { withFileTypes: true });
    entries.sort((left, right) => Buffer.compare(Buffer.from(left.name, "utf8"), Buffer.from(right.name, "utf8")));
    for (const entry of entries) {
      const path = join(directory, entry.name);
      const stats = await lstat(path);
      if (entry.isSymbolicLink() || stats.isSymbolicLink() || (process.platform === "win32" && (stats.mode & 0o170000) === 0o120000)) fail("filesystem links are forbidden.");
      if (entry.isDirectory()) { pending.push(path); continue; }
      if (!entry.isFile() || !stats.isFile()) fail("non-regular artifacts are forbidden.");
      if (++scannedFiles + skippedBinaryFiles > maximumFiles) fail("artifact count exceeds its bound.");
      totalBytes += stats.size;
      if (totalBytes > maximumTotalBytes) fail("artifact bytes exceed their bound.");
      const extension = extname(entry.name).toLowerCase();
      if (binaryExtensions.has(extension)) { skippedBinaryFiles += 1; scannedFiles -= 1; continue; }
      if (!textExtensions.has(extension)) fail(`unsupported artifact extension ${extension || "none"}.`);
      const text = await readStableText(path, stats.size, entry.name);
      assertPrivateTextAbsent(text, secrets, entry.name);
      if (extension === ".json") {
        let value;
        try { value = JSON.parse(text); } catch { fail(`${entry.name} is invalid JSON.`); }
        inspectJson(value, secrets, entry.name);
      } else if (/(^|[,\t])(?:x|y|left|right|top|bottom|coordinate|userName|commandLine|executablePath|authenticationToken|controlSecret|hmacSha256|requestNonce|pipeName)(?=[,\t\r\n])/im.test(text)) {
        fail(`${entry.name} contains a forbidden structured field.`);
      }
    }
  }
  return Object.freeze({ schemaVersion: 1, scannedFiles, skippedBinaryFiles, verdict: "PASS" });
}

async function main() {
  const args = parseArguments(process.argv.slice(2));
  const secrets = args.secretEnvironmentNames.map((name) => process.env[name]).filter((value) => typeof value === "string");
  const result = await scanPerformanceArtifacts(args.root, secrets);
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
