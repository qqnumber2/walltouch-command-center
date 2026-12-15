import { open, lstat, link, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { assemblePerformanceReport } from "./assemble-performance-report.mjs";

const maximumEvidenceBytes = 16 * 1024 * 1024;
const maximumReportBytes = 32 * 1024 * 1024;

export function parseAssemblyArgs(argv) {
  if (!Array.isArray(argv) || argv.length !== 4) throw new Error("Usage: node assemble-performance-report-cli.mjs --input <evidence.json> --output <report.json>");
  const values = new Map();
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!["--input", "--output"].includes(flag) || values.has(flag) || typeof value !== "string" || value.length === 0 || value.includes("\0") || value.startsWith("--")) throw new Error("Assembly arguments are invalid.");
    values.set(flag, resolve(value));
  }
  if (!values.has("--input") || !values.has("--output")) throw new Error("Assembly input and output are required.");
  if (values.get("--input") === values.get("--output")) throw new Error("Assembly input and output must differ.");
  return Object.freeze({ input: values.get("--input"), output: values.get("--output") });
}

async function readBoundedStableJson(path) {
  const pathStats = await lstat(path);
  if (!pathStats.isFile() || pathStats.isSymbolicLink() || pathStats.size < 2 || pathStats.size > maximumEvidenceBytes) throw new Error("Performance evidence is missing, linked, empty, or oversized.");
  const handle = await open(path, "r");
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size !== pathStats.size) throw new Error("Performance evidence changed before reading.");
    const bytes = Buffer.alloc(before.size);
    const { bytesRead } = await handle.read(bytes, 0, bytes.byteLength, 0);
    const after = await handle.stat();
    if (bytesRead !== bytes.byteLength || after.size !== before.size || after.mtimeMs !== before.mtimeMs) throw new Error("Performance evidence changed while reading.");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return JSON.parse(text);
  } finally {
    await handle.close();
  }
}

async function writeCanonicalExclusive(path, value) {
  const bytes = Buffer.from(`${JSON.stringify(value, null, 2)}\n`, "utf8");
  if (bytes.byteLength > maximumReportBytes) throw new Error("Assembled performance report exceeds its bound.");
  await mkdir(dirname(path), { recursive: true });
  try {
    await lstat(path);
    throw new Error("Performance report output already exists.");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const temporary = `${path}.tmp-${process.pid}-${Date.now()}`;
  try {
    await writeFile(temporary, bytes, { flag: "wx" });
    await link(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function assemblePerformanceReportFile({ input, output }) {
  const evidence = await readBoundedStableJson(input);
  const report = assemblePerformanceReport(evidence);
  await writeCanonicalExclusive(output, report);
  return report;
}

async function main() {
  await assemblePerformanceReportFile(parseAssemblyArgs(process.argv.slice(2)));
  process.stdout.write('{"assembled":true}\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
