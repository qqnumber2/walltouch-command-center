import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

export const releaseQualificationForbiddenMarkers = Object.freeze([
  "wallTouchQualificationCapture",
  "proof-clock-v1",
  "proof-v1",
  "qualificationProofClock",
  "new Date(0)",
  "2026-08-31T16:00:00.000Z",
  "Qualification capture superseded",
  "walltouchQualificationInput",
  "walltouchQualificationTrials",
  "wallTouchQualificationAudioMetrics",
  "qualification-trials:publish",
  "walltouch-input-workload",
  "walltouch-qualification",
  "TouchTrialEvidenceStore",
  "data-qualification-diagnostics",
  "qualificationRoute",
  "QualificationDiagnostics",
  "Runtime instrumentation is unavailable.",
  "data:image/webp;base64,"
]);

const textExtensions = new Set([".css", ".html", ".js", ".json", ".mjs"]);

export function validateReleaseTextAssets(files) {
  const errors = [];
  for (const [path, bytes] of files) {
    const suffix = path.slice(path.lastIndexOf(".")).toLowerCase();
    if (!textExtensions.has(suffix)) continue;
    const text = Buffer.isBuffer(bytes) ? bytes.toString("utf8") : String(bytes);
    for (const marker of releaseQualificationForbiddenMarkers) {
      if (text.includes(marker)) errors.push(`Release output ${path} contains forbidden qualification marker: ${marker}`);
    }
  }
  return { success: errors.length === 0, errors };
}

export async function validateReleaseQualificationIsolation(outputDirectory) {
  const files = new Map();
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile()) files.set(relative(outputDirectory, path).replaceAll("\\", "/"), await readFile(path));
    }
  }
  await walk(outputDirectory);
  const result = validateReleaseTextAssets(files);
  if (!result.success) throw new Error(result.errors.join("\n"));
  console.log(`Release qualification isolation validated across ${files.size} build files.`);
}
