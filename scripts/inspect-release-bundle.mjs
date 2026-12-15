import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, extname, isAbsolute, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { deriveFullBuildInputHash, hashCommonSourceInputsForTest } from "./buildIdentity.mjs";
import { verifyQualificationBundle } from "./perf/verify-qualification-bundle.mjs";
import { validateReviewReportDocument } from "./perf/create-review-report.mjs";

const require = createRequire(import.meta.url);
const asar = require("@electron/asar");
const hashPattern = /^[a-f0-9]{64}$/;
const textExtensions = new Set([".cjs", ".css", ".html", ".js", ".json", ".mjs"]);
const requiredV2Marker = "data-interface-version";
const forbiddenReleaseMarkers = ["TouchTrialCollector", "walltouchQualificationInput", "walltouchQualificationTrials", "wallTouchQualificationAudioMetrics", "qualification-trials:publish", "TouchTrialEvidenceStore", "data-qualification-diagnostics", "qualification-input", "walltouch-qualification", "walltouch-input-workload", "InputWorkloadTarget", "sendInputEvent"];
const requiredQualificationMarkers = forbiddenReleaseMarkers.filter((marker) => marker !== "sendInputEvent");

function sha256(bytes) { return createHash("sha256").update(bytes).digest("hex"); }
function within(root, candidate) { const path = relative(root, candidate); return path === "" || (!isAbsolute(path) && path !== ".." && !path.startsWith(`..${sep}`)); }

export function inspectReleaseCandidate({ releaseFiles, qualificationFiles, qualificationManifest, qualificationBundleSha256, releaseReport, releaseBinarySha256, currentCommonSourceInputHash }) {
  releaseReport = validateReviewReportDocument(releaseReport);
  if (qualificationManifest?.profile !== "qualification") throw new Error("Qualification manifest profile must be exactly qualification");
  if (releaseReport?.profile !== "release-candidate" || releaseReport.verdict !== "pass") throw new Error("Canonical release-candidate report must pass");
  const qualification = releaseReport.qualificationBuild;
  const release = releaseReport.releaseBuild;
  if (qualification?.profile !== "qualification" || release?.profile !== "release") throw new Error("Review build profiles must be exactly qualification and release");
  for (const value of [qualificationManifest.commonSourceInputHash, qualificationManifest.fullBuildInputHash, qualificationManifest.bundleSha256, qualificationBundleSha256, qualification.commonSourceInputHash, qualification.fullBuildInputHash, qualification.binarySha256, release.commonSourceInputHash, release.fullBuildInputHash, release.binarySha256, releaseBinarySha256, currentCommonSourceInputHash]) {
    if (!hashPattern.test(value ?? "")) throw new Error("Build identity contains an invalid SHA-256");
  }
  if (new Set([qualificationManifest.commonSourceInputHash, qualification.commonSourceInputHash, release.commonSourceInputHash]).size !== 1) throw new Error("Qualification and release common source hashes differ");
  if (currentCommonSourceInputHash !== qualificationManifest.commonSourceInputHash) throw new Error("Current common source input differs from the declared build input");
  if (qualificationManifest.fullBuildInputHash !== deriveFullBuildInputHash(qualificationManifest.commonSourceInputHash, "qualification") || qualification.fullBuildInputHash !== deriveFullBuildInputHash(qualification.commonSourceInputHash, "qualification") || release.fullBuildInputHash !== deriveFullBuildInputHash(release.commonSourceInputHash, "release")) throw new Error("Build full input hash derivation mismatch");
  if (qualification.fullBuildInputHash === release.fullBuildInputHash) throw new Error("Qualification and release full input hashes must differ");
  if (qualificationManifest.bundleSha256 !== qualification.binarySha256) throw new Error("Qualification binary hash does not match its build manifest");
  if (qualificationBundleSha256 !== qualificationManifest.bundleSha256) throw new Error("Verified qualification bundle hash does not match its build manifest");
  if (releaseBinarySha256 !== release.binarySha256) throw new Error("Release binary hash does not match the inspected bundle");
  if (qualification.binarySha256 === release.binarySha256) throw new Error("Qualification and release binary hashes must differ");

  const releaseText = [...releaseFiles.entries()].map(([path, bytes]) => `${path}\n${bytes.toString("utf8")}`).join("\n");
  if (!releaseText.includes(requiredV2Marker)) throw new Error("Release bundle does not contain the V2 interface marker");
  for (const marker of forbiddenReleaseMarkers) if (releaseText.includes(marker)) throw new Error(`Forbidden release instrumentation: ${marker}`);
  for (const [path] of releaseFiles) if (path.split("/").includes("diagnostics")) throw new Error(`Forbidden release instrumentation module path: ${path}`);
  const boardArtifacts = inspectBoardReleaseArtifacts(releaseFiles);

  const qualificationText = [...qualificationFiles.entries()].map(([path, bytes]) => `${path}\n${bytes.toString("utf8")}`).join("\n");
  for (const marker of requiredQualificationMarkers) if (!qualificationText.includes(marker)) throw new Error(`Qualification fixture is missing instrumentation: ${marker}`);
  return Object.freeze({ verdict: "PASS", releaseInterfaceVersion: "2", boardArtifacts, commonSourceInputHash: currentCommonSourceInputHash, qualificationBinarySha256: qualification.binarySha256, releaseBinarySha256 });
}

export function inspectBoardReleaseArtifacts(releaseFiles) {
  if (!(releaseFiles instanceof Map)) throw new Error("Release bundle files are invalid");
  const main = requiredBundleFile(releaseFiles, "main/index.js", "Board main runtime");
  requireMarkers(main.text, [
    "BoardService", "BoardStore", "BoardTransfer",
    "board:get", "board:mutate", "board:scene:get", "board:scene:save",
    "board:flush", "board:retry", "board:export-bundle", "board:export-image", "board:snapshot"
  ], "Board main runtime");

  const preload = requiredBundleFile(releaseFiles, "preload/shell.cjs", "Board preload surface");
  requireMarkers(preload.text, [
    "getBoard", "mutateBoard", "getBoardScene", "saveBoardScene", "flushBoard", "retryBoard",
    "exportBoardBundle", "exportBoardImage", "onBoardSnapshot",
    "boardSnapshotSchema", "boardServiceMutationRequestSchema", "boardSceneLoadRequestSchema",
    "boardSceneSaveRequestSchema", "boardExportBundleRequestSchema", "boardExportImageRequestSchema",
    "board:get", "board:mutate", "board:scene:get", "board:scene:save",
    "board:flush", "board:retry", "board:export-bundle", "board:export-image", "board:snapshot"
  ], "Board preload surface");

  const shellHtml = requiredBundleFile(releaseFiles, "renderer/shell.html", "integrated Board route");
  const shellEntryReference = shellHtml.text.match(/<script\b[^>]*\bsrc=["']\.\/assets\/([^"']+\.js)["'][^>]*>/iu)?.[1];
  if (!shellEntryReference) throw new Error("Release bundle is missing the integrated Board route entry");
  const shellEntry = requiredBundleFile(releaseFiles, `renderer/assets/${shellEntryReference}`, "integrated Board route");
  requireMarkers(shellEntry.text, ["LOCAL HOUSEHOLD CANVAS", "Add to Board", "New note", "New checklist", "Drawing canvas"], "integrated Board route");

  const dynamicJsReferences = [...shellEntry.text.matchAll(/import\(\s*["']\.\/([^"']+\.js)["']\s*\)/gu)].map((match) => match[1]);
  const excalidrawChunk = dynamicJsReferences
    .map((reference) => optionalBundleFile(releaseFiles, `renderer/assets/${reference}`))
    .find((entry) => entry && hasMarkers(entry.text, ["Excalidraw", "excalidrawAPI", "exportToBlob", "exportToSvg"]));
  if (!excalidrawChunk) throw new Error("Release bundle is missing the emitted Excalidraw lazy renderer chunk");

  const cssReferences = [...shellEntry.text.matchAll(/["']\.\/([^"']+\.css)["']/gu)].map((match) => match[1]);
  const excalidrawCss = cssReferences
    .map((reference) => optionalBundleFile(releaseFiles, `renderer/assets/${reference}`))
    .find((entry) => entry && hasMarkers(entry.text, [".excalidraw", ".App-menu", ".ToolIcon", "--color-primary"]));
  if (!excalidrawCss) throw new Error("Release bundle is missing the emitted Excalidraw renderer CSS");

  return Object.freeze({
    main: main.path,
    preload: preload.path,
    route: shellEntry.path,
    excalidrawChunk: excalidrawChunk.path,
    excalidrawCss: excalidrawCss.path
  });
}

function hasMarkers(text, markers) {
  return markers.every((marker) => text.includes(marker));
}

function requireMarkers(text, markers, label) {
  const missing = markers.filter((marker) => !text.includes(marker));
  if (missing.length > 0) throw new Error(`Release bundle ${label} is incomplete or missing: ${missing.join(", ")}`);
}

function optionalBundleFile(files, suffix) {
  const matches = [...files.entries()].filter(([path]) => path === suffix || path.endsWith(`/${suffix}`));
  if (matches.length !== 1) return null;
  const [path, bytes] = matches[0];
  return { path, text: bytes.toString("utf8") };
}

function requiredBundleFile(files, suffix, label) {
  const entry = optionalBundleFile(files, suffix);
  if (!entry) throw new Error(`Release bundle is missing the ${label}`);
  return entry;
}

async function readBoundedRegular(path, maximumBytes = 16 * 1024 * 1024) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > maximumBytes) throw new Error(`Input must be a bounded regular file: ${path}`);
  return readFile(path);
}

export async function loadBundleTextFiles(bundlePath, maximumTotalBytes = 64 * 1024 * 1024) {
  const root = resolve(bundlePath);
  const info = await lstat(root);
  const files = new Map();
  let totalBytes = 0;
  const add = (path, bytes) => {
    totalBytes += bytes.byteLength;
    if (totalBytes > maximumTotalBytes) throw new Error("Bundle text assets exceed the inspection limit");
    if (textExtensions.has(extname(path).toLowerCase())) files.set(path.replaceAll("\\", "/"), bytes);
  };
  if (info.isFile() && extname(root).toLowerCase() === ".asar") {
    for (const entry of asar.listPackage(root)) {
      const extractPath = entry.replace(/^[/\\]+/, "");
      const normalized = extractPath.replaceAll("\\", "/");
      if (!normalized || !textExtensions.has(extname(normalized).toLowerCase())) continue;
      add(normalized, asar.extractFile(root, extractPath));
    }
    return files;
  }
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("Bundle must be a directory or ASAR file");
  const realRoot = await realpath(root);
  async function walk(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = resolve(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Bundle symlink is forbidden: ${path}`);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile() && textExtensions.has(extname(path).toLowerCase())) {
        const real = await realpath(path);
        if (!within(realRoot, real)) throw new Error(`Bundle entry escapes root: ${path}`);
        add(relative(root, path), await readBoundedRegular(path));
      }
    }
  }
  await walk(root);
  return files;
}

export function parseInspectorArguments(argv) {
  const expected = ["--profile", "--asar", "--qualification-manifest", "--release-report", "--output"];
  if (argv.length !== expected.length * 2) throw new Error("Usage: inspect-release-bundle.mjs --profile release --asar <bundle> --qualification-manifest <manifest> --release-report <report> --output <record>");
  const values = {};
  for (let index = 0; index < argv.length; index += 2) {
    if (!expected.includes(argv[index]) || values[argv[index]]) throw new Error(`Unknown or duplicate argument: ${argv[index]}`);
    values[argv[index]] = argv[index + 1];
  }
  if (values["--profile"] !== "release") throw new Error("Inspector profile must be exactly release");
  return { asarPath: values["--asar"], qualificationManifestPath: values["--qualification-manifest"], releaseReportPath: values["--release-report"], outputPath: values["--output"] };
}

async function main() {
  const args = parseInspectorArguments(process.argv.slice(2));
  const projectRoot = resolve(import.meta.dirname, "..");
  const qualificationManifestPath = resolve(args.qualificationManifestPath);
  const qualificationManifest = JSON.parse((await readBoundedRegular(qualificationManifestPath)).toString("utf8"));
  const releaseReport = JSON.parse((await readBoundedRegular(resolve(args.releaseReportPath))).toString("utf8"));
  const releasePath = resolve(args.asarPath);
  const releaseInfo = await lstat(releasePath);
  if (!releaseInfo.isFile() || releaseInfo.isSymbolicLink() || extname(releasePath).toLowerCase() !== ".asar") throw new Error("Release inspection requires one regular ASAR file");
  const qualificationDirectory = dirname(qualificationManifestPath);
  const qualificationVerification = await verifyQualificationBundle(qualificationDirectory, { expectedBundleSha256: qualificationManifest.bundleSha256 });
  const releaseBinarySha256 = sha256(await readBoundedRegular(releasePath, 2 * 1024 * 1024 * 1024));
  const releaseFiles = await loadBundleTextFiles(releasePath);
  const qualificationFiles = await loadBundleTextFiles(qualificationDirectory);
  const qualificationReverification = await verifyQualificationBundle(qualificationDirectory, { expectedBundleSha256: qualificationVerification.bundleSha256 });
  const releaseRecheckSha256 = sha256(await readBoundedRegular(releasePath, 2 * 1024 * 1024 * 1024));
  if (qualificationReverification.bundleSha256 !== qualificationVerification.bundleSha256) throw new Error("Qualification bundle changed during inspection");
  if (releaseRecheckSha256 !== releaseBinarySha256) throw new Error("Release ASAR changed during inspection");
  const result = inspectReleaseCandidate({
    releaseFiles,
    qualificationFiles,
    qualificationManifest,
    qualificationBundleSha256: qualificationVerification.bundleSha256,
    releaseReport,
    releaseBinarySha256,
    currentCommonSourceInputHash: hashCommonSourceInputsForTest(projectRoot)
  });
  const output = resolve(args.outputPath);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(result, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  process.stdout.write(`${JSON.stringify({ verdict: result.verdict, output })}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
