import { createHash } from "node:crypto";
import { lstat, open, readdir, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const traceSessionPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const hashPattern = /^[a-f0-9]{64}$/;
const expectedTables = Object.freeze([
  Object.freeze({ fileName: "PointerEvents.csv", header: "ProcessId,QpcTimestamp" }),
  Object.freeze({ fileName: "CompositorPresents.csv", header: "EmitterProcessId,ClientProcessId,QpcTimestamp" })
]);
const expectedArtifactPaths = Object.freeze([
  "electron-marks.json", "input-latency.etl", "wpa-input-latency/CompositorPresents.csv", "wpa-input-latency/PointerEvents.csv"
]);

function fail(message) { throw new Error(message); }
function exactKeys(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${label} must be an object.`);
  const actual = Object.keys(value).sort(); const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) fail(`${label} has unknown or missing fields.`);
}
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function validateSoakTraceProvenance(value) {
  exactKeys(value, ["schemaVersion", "traceSessionId", "expectedTables", "rawArtifacts"], "Trace provenance");
  if (value.schemaVersion !== "walltouch-soak-trace-provenance-v1" || !traceSessionPattern.test(value.traceSessionId)) fail("Trace provenance identity is invalid.");
  if (!Array.isArray(value.expectedTables) || JSON.stringify(value.expectedTables) !== JSON.stringify(expectedTables)) fail("Trace provenance table identities are invalid.");
  if (!Array.isArray(value.rawArtifacts) || value.rawArtifacts.length !== expectedArtifactPaths.length) fail("Trace provenance raw artifact closure is invalid.");
  value.rawArtifacts.forEach((record, index) => {
    exactKeys(record, ["path", "byteLength", "sha256"], `Trace provenance rawArtifacts[${index}]`);
    if (record.path !== expectedArtifactPaths[index] || !Number.isSafeInteger(record.byteLength) || record.byteLength < 1 || !hashPattern.test(record.sha256)) fail("Trace provenance raw artifact record is invalid.");
  });
  return value;
}

function isWithin(root, path) { const child = relative(root, path); return child === "" || (child !== ".." && !child.startsWith(`..${sep}`)); }
async function readStableRegular(path, maximumBytes) {
  const beforePath = await lstat(path);
  if (!beforePath.isFile() || beforePath.isSymbolicLink() || beforePath.size < 1 || beforePath.size > maximumBytes) fail("A raw trace artifact is not a bounded regular file.");
  const handle = await open(path, "r");
  try {
    const before = await handle.stat(); const bytes = Buffer.alloc(before.size); const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0); const after = await handle.stat();
    if (bytesRead !== bytes.length || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) fail("A raw trace artifact changed while hashing.");
    return bytes;
  } finally { await handle.close(); }
}

export async function createSoakTraceProvenance({ root, trace, marks, wpa, traceSessionId, output }) {
  const absoluteRoot = resolve(root); const absoluteTrace = resolve(trace); const absoluteMarks = resolve(marks); const absoluteWpa = resolve(wpa); const absoluteOutput = resolve(output);
  const rootStats = await lstat(absoluteRoot);
  if (!rootStats.isDirectory() || rootStats.isSymbolicLink()) fail("Trace provenance root must be a real directory.");
  if (absoluteTrace !== join(absoluteRoot, "input-latency.etl") || absoluteMarks !== join(absoluteRoot, "electron-marks.json") || absoluteWpa !== join(absoluteRoot, "wpa-input-latency") || absoluteOutput !== join(absoluteRoot, "trace-provenance.json") || !isWithin(absoluteRoot, absoluteOutput)) fail("Trace provenance paths do not match the canonical run closure.");
  if (!traceSessionPattern.test(traceSessionId)) fail("Trace provenance session identity is invalid.");
  const wpaStats = await lstat(absoluteWpa);
  if (!wpaStats.isDirectory() || wpaStats.isSymbolicLink()) fail("WPA provenance input must be a real directory.");
  const wpaEntries = await readdir(absoluteWpa);
  if (wpaEntries.length !== 2 || !expectedTables.every(({ fileName }) => wpaEntries.includes(fileName))) fail("WPA provenance closure must contain exactly the expected tables.");
  const sources = [
    ["electron-marks.json", absoluteMarks, 64 * 1024 * 1024],
    ["input-latency.etl", absoluteTrace, 512 * 1024 * 1024],
    ["wpa-input-latency/CompositorPresents.csv", join(absoluteWpa, "CompositorPresents.csv"), 256 * 1024 * 1024],
    ["wpa-input-latency/PointerEvents.csv", join(absoluteWpa, "PointerEvents.csv"), 256 * 1024 * 1024]
  ];
  const artifacts = [];
  const sourceBytes = new Map();
  for (const [path, absolutePath, maximumBytes] of sources) {
    if (!isWithin(absoluteRoot, absolutePath)) fail("A raw trace artifact escapes the run root.");
    const bytes = await readStableRegular(absolutePath, maximumBytes);
    sourceBytes.set(path, bytes);
    artifacts.push(Object.freeze({ path, byteLength: bytes.byteLength, sha256: sha256(bytes) }));
  }
  for (const table of expectedTables) {
    const bytes = sourceBytes.get(`wpa-input-latency/${table.fileName}`);
    const firstLine = bytes.toString("utf8").split(/\r?\n/, 1)[0];
    if (firstLine !== table.header) fail(`WPA table header is not the expected identity: ${table.fileName}`);
  }
  const provenance = Object.freeze({ schemaVersion: "walltouch-soak-trace-provenance-v1", traceSessionId, expectedTables, rawArtifacts: Object.freeze(artifacts) });
  validateSoakTraceProvenance(provenance);
  await writeFile(absoluteOutput, `${JSON.stringify(provenance, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  return provenance;
}

function parseArguments(argv) {
  const allowed = new Set(["--root", "--trace", "--marks", "--wpa", "--trace-session-id", "--output"]); const values = {};
  for (let index = 0; index < argv.length; index += 2) { const key = argv[index]; const value = argv[index + 1]; if (!allowed.has(key) || key in values || typeof value !== "string" || value.length === 0 || value.startsWith("--") || value.includes("\0")) fail("Trace provenance arguments are invalid."); values[key] = value; }
  if (Object.keys(values).length !== allowed.size) fail("Trace provenance requires its exact input closure.");
  return { root: values["--root"], trace: values["--trace"], marks: values["--marks"], wpa: values["--wpa"], traceSessionId: values["--trace-session-id"], output: values["--output"] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  createSoakTraceProvenance(parseArguments(process.argv.slice(2))).then((value) => process.stdout.write(`${JSON.stringify({ schemaVersion: 1, valid: true, rawArtifactCount: value.rawArtifacts.length })}\n`)).catch((error) => { process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
}
