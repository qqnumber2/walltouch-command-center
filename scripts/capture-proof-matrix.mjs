import { createHash, randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { lstat, mkdir, open, readdir, realpath, rename, rmdir, unlink, writeFile } from "node:fs/promises";
import { relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import sharp from "sharp";
import { parseCaptureArgs, qualificationThemeAuthority, readPngDimensions, reverifyQualificationBuild, runQualificationCapture } from "./capture-ui.mjs";
import { qualificationDisplayGeometry } from "../src/shared/qualificationDisplayGeometry.mjs";

const proofThemes = Object.freeze(qualificationThemeAuthority.map(({ theme }) => theme));
const proofThemeById = Object.freeze(Object.fromEntries(qualificationThemeAuthority.map((entry) => [entry.theme, entry])));
const todayLayoutKindByTheme = Object.freeze({
  "open-house": "gallery-dashboard",
  "gallery-two": "gallery-two-dashboard",
  colorful: "prism-daybook",
  techno: "forge-operations",
  "deep-space": "starfall-command",
  "deep-sea": "abyssal-observatory",
  fantasy: "skykeep-briefing",
  nature: "wildheart-sanctuary",
  "signal-lattice": "lattice-instrument",
  bathysphere: "bathysphere-console",
  "moonlit-archive": "archive-daybook",
  "living-canopy": "canopy-atrium"
});
const todayProofConnectionStateSet = "calendar:live,hue:live,news:live,photos:live,portfolio:live,spotify:live,tasks:live,weather:live";
const layoutFixtures = Object.freeze(["canonical", "sparse", "compact", "resized", "edge-dense"]);
const displayScales = Object.freeze(["100", "125", "150"]);
const textScales = Object.freeze(["100", "200"]);
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_REVIEW_BYTES = 1024 * 1024;
const projectRoot = resolve(import.meta.dirname, "..");
const executeFile = promisify(execFile);
const sha256Pattern = /^[a-f0-9]{64}$/;
const gitCommitPattern = /^[a-f0-9]{40}$/;
const captureRecordKeys = Object.freeze([
  "file", "rawFile", "matrix", "theme", "scheme", "motion", "reducedMotion", "scale", "textScale", "view", "layoutFixture",
  "contentFixture", "proofClockFixture", "proofClockInstant", "locale", "timezone", "fixedPhaseMs", "schedulerId",
  "todayLayoutKind", "connectionStateSet", "visibilityObservation", "maximumObservedScrollTop", "visibleTodayRegions", "maxSurfaceAlpha", "dockActions", "settingsReachable", "mediaReady", "externalLaunchCount",
  "cssViewport", "screenshotClip", "rawPhysicalDimensions", "physicalDimensions", "normalization", "dpr",
  "fullBuildInputHash", "bundleSha256", "rawPngSha256", "pngSha256"
]);
const requiredAssertions = Object.freeze({
  "src/renderer/shell/design/qualificationCapture.test.ts": Object.freeze([
    "qualificationCapture accepts only the complete closed deterministic tuple",
    "qualificationCapture creates a live performance scene without accepting capture fixtures from the caller",
    "qualificationCapture accepts every code-owned finite layout fixture",
    "qualificationCapture fails closed on unknown values, missing fields, and unknown keys"
  ]),
  "src/renderer/shell/design/finiteLayoutMatrix.test.tsx": Object.freeze([
    "proof finite layout matrix publishes one bounded qualification catalog that covers every accepted module span",
    ...proofThemes.flatMap((theme) => displayScales.map((scale) => `proof finite layout matrix drives the ${theme} proof theme at ${scale} percent through every text state and accepted finite layout`)),
    "proof finite layout matrix retains the canonical four-by-twelve arrangement and physical target minima at 100 percent display scale",
    "proof finite layout matrix retains the canonical four-by-twelve arrangement and physical target minima at 125 percent display scale",
    "proof finite layout matrix retains the canonical four-by-twelve arrangement and physical target minima at 150 percent display scale",
    "proof finite layout matrix uses a structural one-column presentation at 200 percent text without rewriting the stored grid",
    "proof finite layout matrix keeps the protected Arrange and dock rail structurally above the theme stage"
  ]),
  "src/renderer/shell/design/accessibilityMatrix.test.tsx": Object.freeze([
    ...["open-house", "colorful", "deep-space"].map((theme) => `proof accessibility matrix qualifies ${theme} across live, stale, disconnected, and offline Today states without invented connection copy`),
    ...qualificationThemeAuthority.map(({ label }) => `proof accessibility matrix keeps '${label}' semantic roles, focus, gesture alternatives, and essential contrast`),
    ...qualificationThemeAuthority.map(({ label }) => `proof accessibility matrix suppresses all '${label}' decorative motion under Reduced Motion`),
    ...qualificationThemeAuthority.map(({ label }) => `proof accessibility matrix uses the structural Forced Colors fallback without mounting '${label}' artwork`),
    ...qualificationThemeAuthority.map(({ label }) => `proof accessibility matrix keeps '${label}' Arrange as a labeled modal with keyboard and button alternatives`)
  ]),
  "src/renderer/shell/design/transitionSequencing.test.tsx": Object.freeze([
    "proof transition sequencing prepares provider return before route commit",
    "proof transition sequencing prepares theme switch route before composition commit",
    "proof transition sequencing never commits after suspend cancellation",
    "proof transition sequencing never commits after renderer-loss cancellation",
    "App lifecycle sequencing retains the active route and content across repeated validated snapshots",
    "App lifecycle sequencing retains route and content without blanking on lock cancellation",
    "App lifecycle sequencing retains route and content without blanking on suspend cancellation",
    "App lifecycle sequencing retains route and content without blanking on renderer-loss cancellation",
    "App lifecycle sequencing acknowledges provider preparation only after restored route commits",
    "App lifecycle sequencing removes stage-owned art before mounting theme-switch composition",
    "App lifecycle sequencing enters explicit Safe Home crash recovery without privacy copy"
  ])
});
const expectedProofTestCount = 108;

export function parseProofThemeSelection(value) {
  if (typeof value !== "string" || value.length === 0 || !/^[a-z0-9-]+(?:,[a-z0-9-]+)*$/.test(value)) {
    throw new Error("Proof theme selection is invalid");
  }
  const themes = value.split(",");
  const seen = new Set();
  for (const theme of themes) {
    if (!proofThemes.includes(theme)) throw new Error(`Proof theme selection contains an unknown canonical theme: ${theme}`);
    if (seen.has(theme)) throw new Error(`Proof theme selection contains a duplicate theme: ${theme}`);
    seen.add(theme);
  }
  return Object.freeze(themes);
}

export function parseProofMatrixArgs(argv) {
  if (!Array.isArray(argv)) throw new Error("Proof matrix arguments are invalid");
  if (argv.length === 0) return proofThemes;
  if (argv.length !== 2 || argv[0] !== "--themes" || typeof argv[1] !== "string") throw new Error("qa:ui:proof accepts only one --themes argument");
  return parseProofThemeSelection(argv[1]);
}

export function buildProofMatrixStates(theme) {
  if (!proofThemes.includes(theme)) throw new Error(`Theme is not a proof theme: ${theme}`);
  const states = [];
  for (const layoutFixture of layoutFixtures) {
    for (const scale of displayScales) {
      for (const textScale of textScales) {
        states.push(Object.freeze({
          matrix: "finite-layout",
          theme,
          scheme: "day",
          motion: "still",
          reducedMotion: false,
          scale,
          textScale,
          view: "today",
          layoutFixture,
          contentFixture: "today-proof-v1",
          proofClockFixture: "proof-clock-v1",
          phaseMs: 0,
          schedulerId: "fixed-v1"
        }));
      }
    }
  }
  return Object.freeze(states);
}

export function parseProofTestReport(candidate) {
  if (!candidate || typeof candidate !== "object" || candidate.success !== true) throw new Error("Proof tests did not pass");
  if (candidate.numTotalTests !== expectedProofTestCount || candidate.numPassedTests !== expectedProofTestCount || candidate.numFailedTests !== 0 || candidate.numPendingTests !== 0 || candidate.numTodoTests !== 0) {
    throw new Error("Proof test counts are not the exact passing contract");
  }
  if (!Array.isArray(candidate.testResults) || candidate.testResults.length !== Object.keys(requiredAssertions).length) throw new Error("Proof test report must contain exactly the current qualification files");

  const files = [];
  const seen = new Set();
  for (const [path, assertions] of Object.entries(requiredAssertions)) {
    const matches = candidate.testResults.filter((result) => normalizedTestPath(result?.name) === path);
    if (matches.length !== 1 || seen.has(path)) throw new Error(`Proof test report does not contain exactly one ${path} file`);
    seen.add(path);
    const result = matches[0];
    if (result.status !== "passed" || !Array.isArray(result.assertionResults) || result.assertionResults.length !== assertions.length) {
      throw new Error(`Proof test file did not pass the exact ${path.includes("transition") ? "transition" : "finite-layout"} contract`);
    }
    const actual = result.assertionResults.map((assertion) => {
      if (!assertion || assertion.status !== "passed" || typeof assertion.fullName !== "string") throw new Error("Proof assertion did not pass");
      return assertion.fullName;
    });
    if (actual.some((name, index) => name !== assertions[index])) {
      throw new Error(`Proof test file did not pass the exact ${path.includes("transition") ? "transition" : "finite-layout"} assertions`);
    }
    files.push(Object.freeze({ path, assertions: Object.freeze([...actual]) }));
  }
  if (candidate.testResults.some((result) => !seen.has(normalizedTestPath(result?.name)))) throw new Error("Proof test report contains an unexpected file");
  const canonical = Object.freeze({ schemaVersion: 1, totalTests: expectedProofTestCount, files: Object.freeze(files) });
  const sha256 = createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
  return Object.freeze({ ...canonical, sha256 });
}

export async function runProofTestSuite({ projectRoot, execute = executeFile }) {
  const root = resolveSafePath(projectRoot, "project root");
  if (typeof execute !== "function") throw new Error("Proof test executor is invalid");
  const vitestPath = resolve(root, "node_modules", "vitest", "vitest.mjs");
  const args = [
    "run",
    "--dir",
    "src",
    "src/renderer/shell/design/qualificationCapture.test.ts",
    "src/renderer/shell/design/finiteLayoutMatrix.test.tsx",
    "src/renderer/shell/design/accessibilityMatrix.test.tsx",
    "src/renderer/shell/design/transitionSequencing.test.tsx",
    "--reporter=json"
  ];
  let result;
  try {
    result = await execute(process.execPath, [vitestPath, ...args], {
      cwd: root,
      windowsHide: true,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" }
    });
  } catch (error) {
    throw new Error("Proof finite-layout and transition tests did not pass", { cause: error });
  }
  if (!result || typeof result.stdout !== "string") throw new Error("Proof test runner returned invalid output");
  let report;
  try { report = JSON.parse(result.stdout); } catch { throw new Error("Proof test runner did not return JSON evidence"); }
  return parseProofTestReport(report);
}

export async function captureProofTheme({ projectRoot, theme, nonce = randomUUID(), runCapture = runQualificationCapture }) {
  const root = resolveSafePath(projectRoot, "project root");
  if (!proofThemes.includes(theme)) throw new Error(`Theme is not a proof theme: ${theme}`);
  if (typeof nonce !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(nonce)) throw new Error("Proof capture nonce is invalid");
  if (typeof runCapture !== "function") throw new Error("Proof capture runner is invalid");
  const output = `artifacts/theme-capture/proof-matrix-${theme}-${nonce}/${theme}.png`;
  const options = parseCaptureArgs([
    "--theme", theme,
    "--reference", proofThemeById[theme].reference,
    "--output", output
  ]);
  const states = buildProofMatrixStates(theme);
  let verifiedFrames = null;
  const result = await runCapture(options, {
    projectRoot: root,
    buildStates: (captureTheme) => {
      if (captureTheme !== theme) throw new Error("Proof capture theme authority changed");
      return states;
    },
    composeComparison: async ({ frames }) => {
      if (verifiedFrames !== null || !Array.isArray(frames)) throw new Error("Verified proof frames are invalid");
      verifiedFrames = frames.map((frame) => Object.freeze({ record: frame.record, rawBytes: Buffer.from(frame.rawBytes), bytes: Buffer.from(frame.bytes) }));
    }
  });
  if (!result || !Array.isArray(result.records) || !result.buildManifest || verifiedFrames === null) throw new Error("Authenticated proof capture was incomplete");
  const capture = Object.freeze({
    theme,
    records: Object.freeze([...result.records]),
    frames: Object.freeze(verifiedFrames),
    buildManifest: result.buildManifest
  });
  validateOneThemeCapture(capture);
  return capture;
}

export function validateCapturedProofMatrix({ captures, themes = proofThemes }) {
  const selectedThemes = normalizeSelectedProofThemes(themes);
  if (!Array.isArray(captures) || captures.length !== selectedThemes.length) throw new Error("Proof matrix capture count does not match the selected themes");
  const normalized = [];
  let build = null;
  const canonicalFrames = [];
  for (let index = 0; index < selectedThemes.length; index += 1) {
    const capture = captures[index];
    if (capture?.theme !== selectedThemes[index]) throw new Error("Proof matrix theme order is invalid");
    const validated = validateOneThemeCapture(capture);
    const currentBuild = selectBuildIdentity(capture.buildManifest);
    if (build === null) build = currentBuild;
    else if (JSON.stringify(build) !== JSON.stringify(currentBuild)) throw new Error("Proof capture qualification build identity or bundle changed between themes");
    normalized.push(validated);
    canonicalFrames.push(...validated.records);
  }
  const evidenceDocument = Object.freeze({ schemaVersion: 1, build, themes: selectedThemes, frames: Object.freeze(canonicalFrames) });
  const evidenceSha256 = createHash("sha256").update(JSON.stringify(evidenceDocument)).digest("hex");
  const rawFramesSha256 = createHash("sha256").update(JSON.stringify({
    schemaVersion: 1,
    themes: selectedThemes,
    frames: canonicalFrames.map((record) => ({ file: record.rawFile, sha256: record.rawPngSha256, dimensions: record.rawPhysicalDimensions }))
  })).digest("hex");
  const normalizedFramesSha256 = createHash("sha256").update(JSON.stringify({
    schemaVersion: 1,
    themes: selectedThemes,
    frames: canonicalFrames.map((record) => ({ file: record.file, sha256: record.pngSha256, dimensions: record.physicalDimensions, normalization: record.normalization }))
  })).digest("hex");
  return Object.freeze({
    schemaVersion: 1,
    themes: selectedThemes,
    captures: Object.freeze(normalized),
    build: Object.freeze(build),
    frameCount: canonicalFrames.length,
    evidenceSha256,
    rawFramesSha256,
    normalizedFramesSha256
  });
}

export async function composeProofMatrixPng({ proof, tests }) {
  assertValidatedProofInputs(proof, tests);
  const width = 1280;
  const margin = 28;
  const headerHeight = 300;
  const themeHeaderHeight = 48;
  const cardWidth = 194;
  const cardHeight = 374;
  const gap = 12;
  const rowsPerTheme = 5;
  const sectionHeight = themeHeaderHeight + rowsPerTheme * cardHeight;
  const height = headerHeight + proof.captures.length * sectionHeight + margin;
  const composites = [];
  composites.push({
    input: Buffer.from(`<svg width="${width}" height="${headerHeight}"><style>.title{font:700 34px system-ui;fill:#f8fafc}.body{font:500 18px system-ui;fill:#cbd5e1}.ok{font:700 18px system-ui;fill:#67e8a5}.mono{font:500 14px monospace;fill:#94a3b8}</style><text x="28" y="54" class="title">WallTouch qualification proof matrix</text><text x="28" y="91" class="body">${proof.frameCount} authenticated frames · ${proof.captures.length} themes · 5 layouts · 3 display scales · 2 text scales</text><rect x="28" y="116" width="1224" height="72" rx="16" fill="#11243a"/><text x="48" y="148" class="ok">Automated qualification authority: ${tests.totalTests}/${tests.totalTests} required assertions passed</text><text x="48" y="176" class="body">Today, accessibility, provider return, theme retirement, route continuity, and cancellation remain ordered.</text><text x="28" y="220" class="mono">build ${escapeXml(proof.build.fullBuildInputHash)}</text><text x="28" y="246" class="mono">frames ${escapeXml(proof.evidenceSha256)}</text><text x="28" y="272" class="mono">tests  ${escapeXml(tests.sha256)}</text></svg>`)
  });

  for (let themeIndex = 0; themeIndex < proof.captures.length; themeIndex += 1) {
    const capture = proof.captures[themeIndex];
    const sectionTop = headerHeight + themeIndex * sectionHeight;
    composites.push({
      input: Buffer.from(`<svg width="${width}" height="${themeHeaderHeight}"><rect width="${width}" height="${themeHeaderHeight}" fill="#0f1b2b"/><text x="28" y="32" style="font:700 22px system-ui;fill:#f8fafc">${escapeXml(themeLabel(capture.theme))}</text></svg>`),
      top: sectionTop,
      left: 0
    });
    for (let frameIndex = 0; frameIndex < capture.frames.length; frameIndex += 1) {
      const frame = capture.frames[frameIndex];
      const column = frameIndex % 6;
      const row = Math.floor(frameIndex / 6);
      const left = margin + column * (cardWidth + gap);
      const top = sectionTop + themeHeaderHeight + row * cardHeight;
      const thumbnail = await sharp(frame.bytes).resize({ width: 174, height: 309, fit: "cover", position: "top" }).png({ compressionLevel: 9, adaptiveFiltering: false }).toBuffer();
      composites.push({
        input: Buffer.from(`<svg width="${cardWidth}" height="${cardHeight}"><rect width="${cardWidth}" height="${cardHeight - 6}" rx="12" fill="#17263a"/><text x="10" y="347" style="font:600 13px system-ui;fill:#f8fafc">${escapeXml(frame.record.layoutFixture)}</text><text x="10" y="366" style="font:500 12px system-ui;fill:#aebdd0">display ${escapeXml(frame.record.scale)}% · text ${escapeXml(frame.record.textScale)}%</text></svg>`),
        top,
        left
      });
      composites.push({ input: thumbnail, top: top + 10, left: left + 10 });
    }
  }

  return sharp({ create: { width, height, channels: 4, background: "#09111d" } })
    .composite(composites)
    .png({ compressionLevel: 9, adaptiveFiltering: false })
    .toBuffer();
}

export function createProofMatrixReview({ proof, tests }) {
  assertValidatedProofInputs(proof, tests);
  return `# WallTouch proof matrix evidence

Evidence status: \`COLLECTED, NOT MASTER-ACCEPTED\`

- Qualification profile: \`${proof.build.profile}\`
- Qualification Git commit: \`${proof.build.gitCommit}\`
- Qualification dirty-patch SHA-256: \`${proof.build.dirtyPatchHash}\`
- Qualification common source-input SHA-256: \`${proof.build.commonSourceInputHash}\`
- Qualification full build-input SHA-256: \`${proof.build.fullBuildInputHash}\`
- Qualification bundle SHA-256: \`${proof.build.bundleSha256}\`
- Captured-frame evidence SHA-256: \`${proof.evidenceSha256}\`
- Retained raw-frame aggregate SHA-256: \`${proof.rawFramesSha256}\`
- Normalized-frame aggregate SHA-256: \`${proof.normalizedFramesSha256}\`
- Automated-test evidence SHA-256: \`${tests.sha256}\`

## Finite-layout visual evidence

The comparison contains ${proof.frameCount} authenticated finite-layout Today frames from the verified qualification bundle. ${formatThemeLabels(proof.themes)} each cover canonical, sparse, compact, resized, and edge-dense layouts at 100, 125, and 150 percent display scale with 100 and 200 percent text. Every frame uses \`today-proof-v1\`, the fixed proof clock, locale, timezone, and still-motion scheduler. Each capture record binds the retained raw PNG and the normalized PNG to separate SHA-256 values and dimensions. At 150 percent, Microsoft Edge produces a 1440 by 2561 raw frame from the shared 960 by 1707 logical viewport. Normalization crops exactly the bottom row to 1440 by 2560 and performs no resize or resampling. The raw file remains in the ignored capture evidence directory.

## Transition-sequencing evidence

The closed automated evidence contains ${tests.totalTests} passing assertions across qualification capture, finite layout, accessibility, and transition sequencing. The transition contract covers provider return, theme-switch retirement, route continuity across lifecycle signals, explicit Safe Home recovery, and cancellation. It rejects any in-flight commit after suspend or renderer loss while keeping useful content mounted.

This artifact records authenticated visual evidence and passing automated frame-order evidence. It does not claim physical touchscreen, N100 performance, accessibility, wake, release-isolation, or final master acceptance. Those gates remain separate.
`;
}

export async function collectProofMatrix({
  projectRoot: requestedRoot = projectRoot,
  themes: requestedThemes = proofThemes,
  runTests = runProofTestSuite,
  captureTheme = captureProofTheme,
  compose = composeProofMatrixPng,
  createReview = createProofMatrixReview,
  publish,
  reverifyBuild = reverifyQualificationBuild,
  createCurrentIdentity,
  verifyBundle
} = {}) {
  const root = resolveSafePath(requestedRoot, "project root");
  const themes = normalizeSelectedProofThemes(requestedThemes);
  const tests = await runTests({ projectRoot: root });
  const captures = [];
  for (const theme of themes) captures.push(await captureTheme({ projectRoot: root, theme }));
  const proof = validateCapturedProofMatrix({ captures, themes });
  const comparisonPng = await compose({ proof, tests });
  const reviewMarkdown = createReview({ proof, tests });
  await reverifyBuild({ projectRoot: root, build: proof.build }, { createCurrentIdentity, verifyBundle });
  const publisher = publish ?? (themes.length === proofThemes.length ? publishCanonicalProofArtifacts : publishGeneratedProofArtifacts);
  const published = await publisher({ projectRoot: root, comparisonPng, reviewMarkdown, themes });
  return Object.freeze({ ...published, proof, tests });
}

export async function publishGeneratedProofArtifacts({ projectRoot, comparisonPng, reviewMarkdown, themes }, dependencies = {}) {
  const root = resolveSafePath(projectRoot, "project root");
  const selectedThemes = normalizeSelectedProofThemes(themes);
  if (!Buffer.isBuffer(comparisonPng) || comparisonPng.byteLength <= pngSignature.byteLength || !comparisonPng.subarray(0, pngSignature.byteLength).equals(pngSignature)) throw new Error("Proof comparison must be non-empty PNG bytes");
  if (typeof reviewMarkdown !== "string" || !reviewMarkdown.startsWith("# ") || reviewMarkdown.includes("\0") || Buffer.byteLength(reviewMarkdown) > MAX_REVIEW_BYTES) throw new Error("Proof review Markdown is invalid");
  const nonce = (dependencies.createNonce ?? randomUUID)();
  if (typeof nonce !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(nonce)) throw new Error("Proof publication nonce is invalid");
  const parent = resolve(root, "artifacts", "theme-capture");
  const directory = resolve(parent, `proof-selection-${selectedThemes.join("-")}-${nonce}`);
  await assertSafeDirectoryAncestry(root, parent);
  await mkdir(parent, { recursive: true });
  await assertSafeDirectoryAncestry(root, parent);
  await mkdir(directory, { recursive: false });
  const comparisonPath = resolve(directory, "comparison.png");
  const reviewPath = resolve(directory, "review.md");
  await writeFile(comparisonPath, comparisonPng, { flag: "wx" });
  await writeFile(reviewPath, reviewMarkdown, { encoding: "utf8", flag: "wx" });
  return Object.freeze({ comparisonPath, reviewPath });
}

export async function publishCanonicalProofArtifacts({ projectRoot, comparisonPng, reviewMarkdown }, dependencies = {}) {
  const root = resolveSafePath(projectRoot, "project root");
  if (!Buffer.isBuffer(comparisonPng) || comparisonPng.byteLength <= pngSignature.byteLength || !comparisonPng.subarray(0, pngSignature.byteLength).equals(pngSignature)) {
    throw new Error("Proof comparison must be non-empty PNG bytes");
  }
  if (typeof reviewMarkdown !== "string" || !reviewMarkdown.startsWith("# ") || reviewMarkdown.includes("\0") || Buffer.byteLength(reviewMarkdown) > MAX_REVIEW_BYTES) {
    throw new Error("Proof review Markdown is invalid");
  }

  const createNonce = dependencies.createNonce ?? randomUUID;
  const openFile = dependencies.openFile ?? open;
  const renameDirectory = dependencies.renameDirectory ?? rename;
  if (typeof createNonce !== "function" || typeof openFile !== "function" || typeof renameDirectory !== "function") throw new Error("Proof publication dependencies are invalid");
  const nonce = createNonce();
  if (typeof nonce !== "string" || !/^[a-z0-9][a-z0-9._-]*$/.test(nonce)) throw new Error("Proof publication nonce is invalid");

  const reviewsParent = resolve(root, "docs", "theme-art", "reviews");
  const canonicalDirectory = resolve(reviewsParent, "proof-matrix");
  const comparisonPath = resolve(canonicalDirectory, "comparison.png");
  const reviewPath = resolve(canonicalDirectory, "review.md");
  const stagingDirectory = resolve(reviewsParent, `.proof-matrix.stage-${nonce}`);
  await assertSafeDirectoryAncestry(root, reviewsParent);
  await mkdir(reviewsParent, { recursive: true });
  await assertSafeDirectoryAncestry(root, reviewsParent);
  const rootRealPath = await realpath(root);
  const reviewsRealPath = resolve(rootRealPath, relative(root, reviewsParent));
  await assertExactRealPath(reviewsParent, reviewsRealPath, "proof reviews parent");
  await assertCanonicalDestinationAbsent(canonicalDirectory);

  let parentHandle;
  let stageHandle;
  const fileHandles = [];
  const fileSnapshots = new Map();
  let stageSnapshot = null;
  try {
    parentHandle = await openFile(reviewsParent, "r");
    const parentSnapshot = await snapshotHandle(parentHandle, "proof reviews parent", "directory");
    await assertPathBinding(reviewsParent, reviewsRealPath, parentSnapshot, "proof reviews parent", "directory");
    await mkdir(stagingDirectory, { recursive: false, mode: 0o700 });
    const stagingRealPath = resolve(reviewsRealPath, `.proof-matrix.stage-${nonce}`);
    await assertExactRealPath(stagingDirectory, stagingRealPath, "proof staging directory");
    stageHandle = await openFile(stagingDirectory, "r");
    stageSnapshot = await snapshotHandle(stageHandle, "proof staging directory", "directory");
    await assertPathBinding(stagingDirectory, stagingRealPath, stageSnapshot, "proof staging directory", "directory");

    for (const [name, bytes] of [["comparison.png", comparisonPng], ["review.md", Buffer.from(reviewMarkdown, "utf8")]]) {
      const path = resolve(stagingDirectory, name);
      const expectedRealPath = resolve(stagingRealPath, name);
      let handle;
      try { handle = await openFile(path, "wx+", 0o600); }
      catch (error) {
        if (error?.code === "EEXIST") throw new Error("Proof staging output already exists; exclusive publication refused", { cause: error });
        throw error;
      }
      fileHandles.push(handle);
      const before = await snapshotHandle(handle, `proof staging ${name}`, "file");
      await assertPathBinding(path, expectedRealPath, before, `proof staging ${name}`, "file");
      fileSnapshots.set(name, Object.freeze({ ...before, complete: false }));
      await handle.writeFile(bytes);
      await handle.sync();
      const after = await snapshotHandle(handle, `proof staging ${name}`, "file");
      if (!sameIdentity(before, after) || after.size !== BigInt(bytes.byteLength) || after.nlink !== 1n) throw new Error(`Proof staging ${name} identity or size changed during write`);
      const readBack = Buffer.alloc(bytes.byteLength);
      let offset = 0;
      while (offset < readBack.byteLength) {
        const { bytesRead } = await handle.read(readBack, offset, readBack.byteLength - offset, offset);
        if (!Number.isSafeInteger(bytesRead) || bytesRead <= 0) throw new Error(`Proof staging ${name} read-back was incomplete`);
        offset += bytesRead;
      }
      if (!readBack.equals(bytes)) throw new Error(`Proof staging ${name} read-back does not match written bytes`);
      await assertPathBinding(path, expectedRealPath, after, `proof staging ${name}`, "file");
      fileSnapshots.set(name, Object.freeze({ ...after, complete: true, bytesSha256: createHash("sha256").update(bytes).digest("hex") }));
    }
    const stagedEntries = await readdir(stagingDirectory, { withFileTypes: true });
    if (stagedEntries.length !== 2 || stagedEntries.some((entry) => !fileSnapshots.has(entry.name) || !entry.isFile())) throw new Error("Proof staging inventory is not exactly the two canonical files");
    await assertHeldPath(parentHandle, reviewsParent, reviewsRealPath, "proof reviews parent", "directory");
    await assertHeldPath(stageHandle, stagingDirectory, resolve(reviewsRealPath, `.proof-matrix.stage-${nonce}`), "proof staging directory", "directory");
    for (const handle of fileHandles) await handle.close();
    fileHandles.length = 0;
    await stageHandle.close();
    stageHandle = undefined;
    await validateClosedPublicationSet({ directory: stagingDirectory, directoryRealPath: resolve(reviewsRealPath, `.proof-matrix.stage-${nonce}`), directorySnapshot: stageSnapshot, fileSnapshots });
    await assertCanonicalDestinationAbsent(canonicalDirectory);
    await renameDirectory(stagingDirectory, canonicalDirectory);
    await assertPathBinding(canonicalDirectory, resolve(reviewsRealPath, "proof-matrix"), stageSnapshot, "canonical proof directory", "directory");
    await validateClosedPublicationSet({ directory: canonicalDirectory, directoryRealPath: resolve(reviewsRealPath, "proof-matrix"), directorySnapshot: stageSnapshot, fileSnapshots });
    await assertHeldPath(parentHandle, reviewsParent, reviewsRealPath, "proof reviews parent", "directory");
    await parentHandle.close();
    parentHandle = undefined;
  } catch (error) {
    const cleanupErrors = [];
    for (const handle of fileHandles) try { await handle.close(); } catch (cleanupError) { cleanupErrors.push(cleanupError); }
    if (stageHandle) try { await stageHandle.close(); } catch (cleanupError) { cleanupErrors.push(cleanupError); }
    if (parentHandle) try { await parentHandle.close(); } catch (cleanupError) { cleanupErrors.push(cleanupError); }
    if (stageSnapshot) {
      try { await cleanupOwnedStagingDirectory(stagingDirectory, resolve(reviewsRealPath, `.proof-matrix.stage-${nonce}`), stageSnapshot, fileSnapshots); }
      catch (cleanupError) { cleanupErrors.push(cleanupError); }
    }
    if (cleanupErrors.length) throw new AggregateError([error, ...cleanupErrors], error instanceof Error ? error.message : "Proof publication failed", { cause: error });
    throw error;
  }
  return Object.freeze({ comparisonPath, reviewPath });
}

function normalizedTestPath(value) {
  if (typeof value !== "string" || value.includes("\0")) return null;
  const normalized = value.replaceAll("\\", "/");
  for (const path of Object.keys(requiredAssertions)) {
    if (normalized === path || normalized.endsWith(`/${path}`)) return path;
  }
  return normalized;
}

function validateOneThemeCapture(capture) {
  if (!capture || typeof capture !== "object" || !proofThemes.includes(capture.theme)) throw new Error("Proof theme capture is invalid");
  const states = buildProofMatrixStates(capture.theme);
  if (!Array.isArray(capture.records) || !Array.isArray(capture.frames) || capture.records.length !== states.length || capture.frames.length !== states.length) {
    throw new Error("Proof theme capture does not contain the exact finite-layout matrix");
  }
  const build = selectBuildIdentity(capture.buildManifest);
  const records = [];
  const frames = [];
  for (let index = 0; index < states.length; index += 1) {
    const state = states[index];
    const record = capture.records[index];
    assertExactKeys(record, captureRecordKeys, "proof capture record");
    if (record.theme !== state.theme || record.matrix !== state.matrix || record.scheme !== state.scheme || record.motion !== state.motion || record.reducedMotion !== state.reducedMotion || record.scale !== state.scale || record.textScale !== state.textScale || record.view !== state.view || record.layoutFixture !== state.layoutFixture || record.contentFixture !== state.contentFixture || record.proofClockFixture !== state.proofClockFixture || record.fixedPhaseMs !== state.phaseMs || record.schedulerId !== state.schedulerId) {
      throw new Error("Proof capture record does not match the authorized matrix state order");
    }
    if (record.proofClockInstant !== "2026-08-31T16:00:00.000Z" || record.locale !== "en-US" || record.timezone !== "America/New_York") throw new Error("Proof capture deterministic fixtures are invalid");
    if (record.todayLayoutKind !== todayLayoutKindByTheme[state.theme] || record.connectionStateSet !== todayProofConnectionStateSet || record.visibilityObservation !== "single-viewport" || record.maximumObservedScrollTop !== 0 || JSON.stringify(record.visibleTodayRegions) !== JSON.stringify(["hero", "now-next", "signals", "living"])) throw new Error("Proof capture Today viewport observation authority is invalid");
    if (typeof record.maxSurfaceAlpha !== "number" || !Number.isFinite(record.maxSurfaceAlpha) || record.maxSurfaceAlpha < 0 || record.maxSurfaceAlpha > 0.48) throw new Error("Proof capture Today surface alpha is invalid");
    if (JSON.stringify(record.dockActions) !== JSON.stringify(["Home", "Media", "Home controls", "Board", "Apps"]) || record.settingsReachable !== true || record.mediaReady !== true || record.externalLaunchCount !== 0) throw new Error("Proof capture Today action, media, or launch authority is invalid");
    if (record.fullBuildInputHash !== build.fullBuildInputHash || record.bundleSha256 !== build.bundleSha256 || !sha256Pattern.test(record.pngSha256 ?? "") || !sha256Pattern.test(record.rawPngSha256 ?? "")) throw new Error("Proof capture record build or PNG identity is invalid");
    if (typeof record.file !== "string" || typeof record.rawFile !== "string" || record.file === record.rawFile || !/^[a-z0-9][a-z0-9._-]*\.png$/.test(record.file) || !/^[a-z0-9][a-z0-9._-]*\.png$/.test(record.rawFile)) throw new Error("Proof capture record file is invalid");
    const display = qualificationDisplayGeometry(state.scale);
    assertExactKeys(record.normalization, ["method", "crop", "removedBottomRows", "resampled"], "proof capture normalization");
    assertExactKeys(record.normalization.crop, ["left", "top", "width", "height"], "proof capture normalization crop");
    if (record.dpr !== display.dpr || JSON.stringify(record.cssViewport) !== JSON.stringify(display.logicalViewport) || JSON.stringify(record.screenshotClip) !== JSON.stringify(display.screenshotClip) || JSON.stringify(record.rawPhysicalDimensions) !== JSON.stringify(display.expectedRawPhysicalDimensions) || JSON.stringify(record.physicalDimensions) !== JSON.stringify(display.normalizedPhysicalDimensions) || JSON.stringify(record.normalization) !== JSON.stringify(display.normalization)) throw new Error("Proof capture dimensions or normalization provenance are invalid");
    const frame = capture.frames[index];
    assertExactKeys(frame, ["record", "rawBytes", "bytes"], "verified proof frame");
    if (!Buffer.isBuffer(frame.rawBytes) || !Buffer.isBuffer(frame.bytes) || JSON.stringify(frame.record) !== JSON.stringify(record)) throw new Error("Verified proof frame record is invalid");
    const actualSha256 = createHash("sha256").update(frame.bytes).digest("hex");
    const actualRawSha256 = createHash("sha256").update(frame.rawBytes).digest("hex");
    if (actualSha256 !== record.pngSha256 || actualRawSha256 !== record.rawPngSha256) throw new Error("Verified proof frame bytes do not match PNG SHA-256");
    const pngDimensions = readPngDimensions(frame.bytes);
    const rawPngDimensions = readPngDimensions(frame.rawBytes);
    if (JSON.stringify(pngDimensions) !== JSON.stringify(display.normalizedPhysicalDimensions) || JSON.stringify(rawPngDimensions) !== JSON.stringify(display.expectedRawPhysicalDimensions)) throw new Error("Verified proof frame PNG IHDR dimensions are invalid");
    records.push(Object.freeze({ ...record }));
    frames.push(Object.freeze({ record: Object.freeze({ ...record }), rawBytes: Buffer.from(frame.rawBytes), bytes: Buffer.from(frame.bytes) }));
  }
  return Object.freeze({ theme: capture.theme, records: Object.freeze(records), frames: Object.freeze(frames) });
}

function selectBuildIdentity(manifest) {
  if (!manifest || typeof manifest !== "object" || manifest.profile !== "qualification" || !gitCommitPattern.test(manifest.gitCommit ?? "")) throw new Error("Proof capture build is not a qualification identity");
  for (const key of ["dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash", "bundleSha256"]) {
    if (!sha256Pattern.test(manifest[key] ?? "")) throw new Error(`Proof capture build has invalid ${key}`);
  }
  return Object.freeze({
    profile: "qualification",
    gitCommit: manifest.gitCommit,
    dirtyPatchHash: manifest.dirtyPatchHash,
    commonSourceInputHash: manifest.commonSourceInputHash,
    fullBuildInputHash: manifest.fullBuildInputHash,
    bundleSha256: manifest.bundleSha256
  });
}

function assertValidatedProofInputs(proof, tests) {
  if (!proof || proof.schemaVersion !== 1 || !Array.isArray(proof.themes) || !Array.isArray(proof.captures) || proof.captures.length !== proof.themes.length || proof.frameCount !== proof.captures.length * 30 || !sha256Pattern.test(proof.evidenceSha256 ?? "") || !sha256Pattern.test(proof.rawFramesSha256 ?? "") || !sha256Pattern.test(proof.normalizedFramesSha256 ?? "")) throw new Error("Validated proof matrix is invalid");
  normalizeSelectedProofThemes(proof.themes);
  if (!tests || tests.schemaVersion !== 1 || tests.totalTests !== expectedProofTestCount || !sha256Pattern.test(tests.sha256 ?? "")) throw new Error("Validated proof tests are invalid");
  selectBuildIdentity(proof.build);
}

function assertExactKeys(value, keys, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.length !== expected.length || actual.some((key, index) => key !== expected[index])) throw new Error(`${label} has invalid fields`);
}

function themeLabel(theme) {
  return proofThemeById[theme]?.label ?? theme;
}

function formatThemeLabels(themes) {
  const labels = themes.map((theme) => themeLabel(theme));
  if (labels.length === 1) return labels[0];
  return `${labels.slice(0, -1).join(", ")}, and ${labels.at(-1)}`;
}

function normalizeSelectedProofThemes(themes) {
  if (!Array.isArray(themes) || themes.length === 0) throw new Error("Proof theme selection is invalid");
  return parseProofThemeSelection(themes.join(","));
}

function escapeXml(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

async function snapshotHandle(handle, label, expectedType) {
  if (!handle || typeof handle.stat !== "function") throw new Error(`${label} handle is invalid`);
  const stats = await handle.stat({ bigint: true });
  return snapshotStats(stats, label, expectedType);
}

function snapshotStats(stats, label, expectedType) {
  if (!stats || typeof stats.dev !== "bigint" || typeof stats.ino !== "bigint" || typeof stats.size !== "bigint" || typeof stats.nlink !== "bigint") throw new Error(`${label} BigInt identity is invalid`);
  if (expectedType === "directory" && !stats.isDirectory()) throw new Error(`${label} is not a directory`);
  if (expectedType === "file" && (!stats.isFile() || stats.isSymbolicLink())) throw new Error(`${label} is not a regular file`);
  return Object.freeze({ dev: stats.dev, ino: stats.ino, size: stats.size, nlink: stats.nlink });
}

function sameIdentity(left, right) {
  return Boolean(left && right && typeof left.dev === "bigint" && typeof left.ino === "bigint" && left.dev === right.dev && left.ino === right.ino);
}

async function assertExactRealPath(path, expected, label) {
  const actual = await realpath(path);
  if (actual !== expected) throw new Error(`${label} exact realpath is invalid`);
  return actual;
}

async function assertPathBinding(path, expectedRealPath, expectedIdentity, label, expectedType) {
  const stats = await lstat(path, { bigint: true });
  if (stats.isSymbolicLink()) throw new Error(`${label} is a symlink or junction`);
  const current = snapshotStats(stats, label, expectedType);
  if (!sameIdentity(current, expectedIdentity)) throw new Error(`${label} identity was swapped`);
  await assertExactRealPath(path, expectedRealPath, label);
  return current;
}

async function assertHeldPath(handle, path, expectedRealPath, label, expectedType) {
  const held = await snapshotHandle(handle, label, expectedType);
  const current = await assertPathBinding(path, expectedRealPath, held, label, expectedType);
  if (!sameIdentity(held, current)) throw new Error(`${label} held identity changed`);
}

async function assertCanonicalDestinationAbsent(path) {
  try {
    const stats = await lstat(path, { bigint: true });
    if (stats.isSymbolicLink()) throw new Error("Canonical proof destination is a symlink or junction");
    throw new Error("Canonical proof destination already exists; exclusive publication refused");
  } catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }
}

async function validateClosedPublicationSet({ directory, directoryRealPath, directorySnapshot, fileSnapshots }) {
  await assertPathBinding(directory, directoryRealPath, directorySnapshot, "proof publication directory", "directory");
  const entries = await readdir(directory, { withFileTypes: true });
  const names = entries.map((entry) => entry.name).sort();
  if (JSON.stringify(names) !== JSON.stringify(["comparison.png", "review.md"]) || entries.some((entry) => !entry.isFile())) throw new Error("Proof publication inventory is not exactly the two canonical files");
  for (const name of names) {
    const expected = fileSnapshots.get(name);
    if (!expected?.complete) throw new Error(`Proof publication ${name} has no complete held identity`);
    const path = resolve(directory, name);
    await assertPathBinding(path, resolve(directoryRealPath, name), expected, `proof publication ${name}`, "file");
    const handle = await open(path, "r");
    try {
      const before = await snapshotHandle(handle, `proof publication ${name}`, "file");
      if (!sameIdentity(before, expected) || before.size !== expected.size || before.nlink !== 1n) throw new Error(`Proof publication ${name} identity or size changed`);
      if (before.size > BigInt(MAX_REVIEW_BYTES * 128)) throw new Error(`Proof publication ${name} is unexpectedly large`);
      const bytes = Buffer.alloc(Number(before.size));
      let offset = 0;
      while (offset < bytes.byteLength) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.byteLength - offset, offset);
        if (!Number.isSafeInteger(bytesRead) || bytesRead <= 0) throw new Error(`Proof publication ${name} stable read was incomplete`);
        offset += bytesRead;
      }
      const after = await snapshotHandle(handle, `proof publication ${name}`, "file");
      if (!sameIdentity(before, after) || after.size !== before.size || createHash("sha256").update(bytes).digest("hex") !== expected.bytesSha256) throw new Error(`Proof publication ${name} bytes or identity changed`);
    } finally {
      await handle.close();
    }
    await assertPathBinding(path, resolve(directoryRealPath, name), expected, `proof publication ${name}`, "file");
  }
  await assertPathBinding(directory, directoryRealPath, directorySnapshot, "proof publication directory", "directory");
}

async function cleanupOwnedStagingDirectory(directory, directoryRealPath, directorySnapshot, fileSnapshots) {
  try { await assertPathBinding(directory, directoryRealPath, directorySnapshot, "proof staging cleanup directory", "directory"); }
  catch (error) {
    if (error?.code === "ENOENT") return;
    throw error;
  }
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const expected = fileSnapshots.get(entry.name);
    if (!expected || !entry.isFile()) throw new Error("Proof staging cleanup refused an unknown entry");
    const path = resolve(directory, entry.name);
    await assertPathBinding(path, resolve(directoryRealPath, entry.name), expected, `proof staging cleanup ${entry.name}`, "file");
    await unlink(path);
  }
  await assertPathBinding(directory, directoryRealPath, directorySnapshot, "proof staging cleanup directory", "directory");
  if ((await readdir(directory)).length !== 0) throw new Error("Proof staging cleanup directory is not empty");
  await rmdir(directory);
}

async function assertSafeDirectoryAncestry(root, target) {
  const relativePath = relative(root, target);
  if (relativePath.startsWith("..") || resolve(root, relativePath) !== target) throw new Error("Canonical proof output escapes the project root");
  let current = root;
  for (const component of ["", ...relativePath.split(sep).filter(Boolean)]) {
    if (component) current = resolve(current, component);
    try {
      const stats = await lstat(current);
      if (stats.isSymbolicLink()) throw new Error("Canonical proof output ancestry contains a symlink or junction");
      if (!stats.isDirectory()) throw new Error("Canonical proof output ancestry is not a directory");
    } catch (error) {
      if (error?.code === "ENOENT") return;
      throw error;
    }
  }
}

function resolveSafePath(value, label) {
  if (typeof value !== "string" || value.length === 0 || value.includes("\0")) throw new Error(`${label} is invalid`);
  return resolve(value);
}

async function main() {
  const themes = parseProofMatrixArgs(process.argv.slice(2));
  const result = await collectProofMatrix({ themes });
  console.log(`Proof matrix comparison: ${result.comparisonPath}`);
  console.log(`Proof matrix review: ${result.reviewPath}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
