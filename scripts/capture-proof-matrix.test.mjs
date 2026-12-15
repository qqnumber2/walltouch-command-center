import { createHash } from "node:crypto";
import { access, mkdir, mkdtemp, open, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  buildProofMatrixStates,
  captureProofTheme,
  collectProofMatrix,
  composeProofMatrixPng,
  createProofMatrixReview,
  parseProofMatrixArgs,
  parseProofThemeSelection,
  parseProofTestReport,
  publishCanonicalProofArtifacts,
  runProofTestSuite,
  validateCapturedProofMatrix
} from "./capture-proof-matrix.mjs";
import sharp from "sharp";
import { qualificationDisplayGeometry } from "../src/shared/qualificationDisplayGeometry.mjs";
import { COMMON_SOURCE_INPUT_HASH_EXCLUSIONS, deriveFullBuildInputHash } from "./buildIdentity.mjs";

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

const allThemes = [
  "open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature",
  "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"
];
const themeLabels = ["Gallery", "Gallery 2", "Prism", "Neon Forge", "Starfall", "Abyssal Kingdom", "Skykeep", "Wildheart", "Signal Lattice", "Bathysphere", "Moonlit Archive", "Living Canopy"];
const todayLayoutKinds = ["gallery-dashboard", "gallery-two-dashboard", "prism-daybook", "forge-operations", "starfall-command", "abyssal-observatory", "skykeep-briefing", "wildheart-sanctuary", "lattice-instrument", "bathysphere-console", "archive-daybook", "canopy-atrium"];
const qualificationAssertions = [
  "qualificationCapture accepts only the complete closed deterministic tuple",
  "qualificationCapture creates a live performance scene without accepting capture fixtures from the caller",
  "qualificationCapture accepts every code-owned finite layout fixture",
  "qualificationCapture fails closed on unknown values, missing fields, and unknown keys"
];
const finiteAssertions = [
  "proof finite layout matrix publishes one bounded qualification catalog that covers every accepted module span",
  ...allThemes.flatMap((theme) => ["100", "125", "150"].map((scale) => `proof finite layout matrix drives the ${theme} proof theme at ${scale} percent through every text state and accepted finite layout`)),
  "proof finite layout matrix retains the canonical four-by-twelve arrangement and physical target minima at 100 percent display scale",
  "proof finite layout matrix retains the canonical four-by-twelve arrangement and physical target minima at 125 percent display scale",
  "proof finite layout matrix retains the canonical four-by-twelve arrangement and physical target minima at 150 percent display scale",
  "proof finite layout matrix uses a structural one-column presentation at 200 percent text without rewriting the stored grid",
  "proof finite layout matrix keeps the protected Arrange and dock rail structurally above the theme stage"
];

const transitionAssertions = [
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
];
const accessibilityAssertions = [
  ...["open-house", "colorful", "deep-space"].map((theme) => `proof accessibility matrix qualifies ${theme} across live, stale, disconnected, and offline Today states without invented connection copy`),
  ...themeLabels.map((label) => `proof accessibility matrix keeps '${label}' semantic roles, focus, gesture alternatives, and essential contrast`),
  ...themeLabels.map((label) => `proof accessibility matrix suppresses all '${label}' decorative motion under Reduced Motion`),
  ...themeLabels.map((label) => `proof accessibility matrix uses the structural Forced Colors fallback without mounting '${label}' artwork`),
  ...themeLabels.map((label) => `proof accessibility matrix keeps '${label}' Arrange as a labeled modal with keyboard and button alternatives`)
];

function result(path, assertions) {
  return {
    name: `C:/work/WallTouch/${path}`,
    status: "passed",
    assertionResults: assertions.map((fullName) => ({ fullName, status: "passed", duration: 7, failureMessages: [] }))
  };
}

function passingReport() {
  return {
    success: true,
    numTotalTests: 108,
    numPassedTests: 108,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    startTime: 123456,
    testResults: [
      result("src/renderer/shell/design/qualificationCapture.test.ts", qualificationAssertions),
      result("src/renderer/shell/design/finiteLayoutMatrix.test.tsx", finiteAssertions),
      result("src/renderer/shell/design/accessibilityMatrix.test.tsx", accessibilityAssertions),
      result("src/renderer/shell/design/transitionSequencing.test.tsx", transitionAssertions)
    ]
  };
}

async function pngFixture(background) {
  const [normalized, raw150] = await Promise.all([
    sharp({ create: { width: 1440, height: 2560, channels: 4, background } }).png().toBuffer(),
    sharp({ create: { width: 1440, height: 2561, channels: 4, background } }).png().toBuffer()
  ]);
  return { normalized, raw150 };
}

async function writeHardenedQualificationFixture(root) {
  const outputDirectory = join(root, "dist-qualification");
  const bundlePath = join(outputDirectory, "main", "index.js");
  const bundleBytes = Buffer.from("export const qualification = true;\n");
  const fileSha256 = createHash("sha256").update(bundleBytes).digest("hex");
  const bundleSha256 = createHash("sha256").update(`main/index.js\0${fileSha256}\n`).digest("hex");
  const commonSourceInputHash = "3".repeat(64);
  const identity = Object.freeze({
    profile: "qualification",
    gitCommit: "1".repeat(40),
    dirtyPatchHash: "2".repeat(64),
    commonSourceInputHash,
    fullBuildInputHash: deriveFullBuildInputHash(commonSourceInputHash, "qualification"),
    commonSourceInputHashExclusions: COMMON_SOURCE_INPUT_HASH_EXCLUSIONS
  });
  const manifest = Object.freeze({
    schemaVersion: 1,
    ...identity,
    bundleSha256,
    bundleFiles: [{ path: "main/index.js", sha256: fileSha256 }]
  });
  await mkdir(join(outputDirectory, "main"), { recursive: true });
  await writeFile(bundlePath, bundleBytes);
  await writeFile(join(outputDirectory, "build-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return Object.freeze({ bundlePath, identity, manifest });
}

function captureFixture(theme, pngs, { fullBuildInputHash = "a".repeat(64), bundleSha256 = "b".repeat(64) } = {}) {
  const states = buildProofMatrixStates(theme);
  const records = states.map((state, index) => {
    const display = qualificationDisplayGeometry(state.scale);
    const rawBytes = state.scale === "150" ? pngs.raw150 : pngs.normalized;
    const file = `${String(index + 1).padStart(2, "0")}-finite-layout-${state.layoutFixture}-${state.scale}-${state.textScale}.png`;
    return {
      file,
      rawFile: file.replace(/\.png$/, "-raw.png"),
      matrix: state.matrix,
      theme: state.theme,
      scheme: state.scheme,
      motion: state.motion,
      reducedMotion: state.reducedMotion,
      scale: state.scale,
      textScale: state.textScale,
      view: state.view,
      layoutFixture: state.layoutFixture,
      contentFixture: state.contentFixture,
      proofClockFixture: state.proofClockFixture,
      proofClockInstant: "2026-08-31T16:00:00.000Z",
      locale: "en-US",
      timezone: "America/New_York",
      fixedPhaseMs: state.phaseMs,
      schedulerId: state.schedulerId,
      todayLayoutKind: todayLayoutKinds[allThemes.indexOf(theme)],
      connectionStateSet: "calendar:live,hue:live,news:live,photos:live,portfolio:live,spotify:live,tasks:live,weather:live",
      visibilityObservation: "single-viewport",
      maximumObservedScrollTop: 0,
      visibleTodayRegions: ["hero", "now-next", "signals", "living"],
      maxSurfaceAlpha: 0.38,
      dockActions: ["Home", "Media", "Home controls", "Board", "Apps"],
      settingsReachable: true,
      mediaReady: true,
      externalLaunchCount: 0,
      cssViewport: display.logicalViewport,
      screenshotClip: display.screenshotClip,
      rawPhysicalDimensions: display.expectedRawPhysicalDimensions,
      physicalDimensions: display.normalizedPhysicalDimensions,
      normalization: display.normalization,
      dpr: display.dpr,
      fullBuildInputHash,
      bundleSha256,
      rawPngSha256: createHash("sha256").update(rawBytes).digest("hex"),
      pngSha256: createHash("sha256").update(pngs.normalized).digest("hex")
    };
  });
  return {
    theme,
    records,
    frames: records.map((record) => ({ record, rawBytes: record.scale === "150" ? pngs.raw150 : pngs.normalized, bytes: pngs.normalized })),
    buildManifest: {
      schemaVersion: 1,
      profile: "qualification",
      gitCommit: "1".repeat(40),
      dirtyPatchHash: "2".repeat(64),
      commonSourceInputHash: "3".repeat(64),
      fullBuildInputHash,
      commonSourceInputHashExclusions: ["artifacts/**"],
      bundleSha256,
      bundleFiles: []
    }
  };
}

describe("proof matrix state authority", () => {
  it("parses only ordered, unique, canonical proof-theme selections and rejects malformed CLI input", () => {
    expect(parseProofThemeSelection("open-house,colorful,deep-space")).toEqual(["open-house", "colorful", "deep-space"]);
    expect(parseProofMatrixArgs([])).toEqual(allThemes);
    expect(parseProofMatrixArgs(["--themes", "deep-space,open-house"])).toEqual(["deep-space", "open-house"]);
    for (const value of ["", "open-house,", ",open-house", "open-house,,colorful", "open-house,unknown", "open-house,open-house", "Open-house", "open-house, colorful"]) {
      expect(() => parseProofThemeSelection(value)).toThrow(/theme|selection|canonical|duplicate|invalid/i);
    }
    for (const argv of [["--themes"], ["--themes=open-house"], ["--themes", "open-house", "--extra", "colorful"], ["open-house"], ["--themes", "open-house", "--themes", "colorful"]]) {
      expect(() => parseProofMatrixArgs(argv)).toThrow(/argument|themes|flag|invalid/i);
    }
  });

  it("builds every proof theme across all five layouts, three display scales, and two text scales", () => {
    for (const theme of allThemes) {
      const states = buildProofMatrixStates(theme);
      expect(states).toHaveLength(30);
      expect(new Set(states.map((state) => state.layoutFixture))).toEqual(new Set(["canonical", "sparse", "compact", "resized", "edge-dense"]));
      expect(new Set(states.map((state) => state.scale))).toEqual(new Set(["100", "125", "150"]));
      expect(new Set(states.map((state) => state.textScale))).toEqual(new Set(["100", "200"]));
      expect(new Set(states.map((state) => `${state.layoutFixture}:${state.scale}:${state.textScale}`)).size).toBe(30);
      expect(new Set(states.map((state) => `${state.theme}:${state.motion}:${state.view}:${state.contentFixture}:${state.proofClockFixture}`)))
        .toEqual(new Set([`${theme}:still:today:today-proof-v1:proof-clock-v1`]));
    }
    expect(() => buildProofMatrixStates("unknown-theme")).toThrow(/proof theme/i);
  });
});

describe("proof test evidence", () => {
  it("reduces the exact passing finite-layout and transition suites to deterministic evidence", () => {
    const evidence = parseProofTestReport(passingReport());
    expect(evidence).toEqual({
      schemaVersion: 1,
      totalTests: 108,
      files: [
        { path: "src/renderer/shell/design/qualificationCapture.test.ts", assertions: qualificationAssertions },
        { path: "src/renderer/shell/design/finiteLayoutMatrix.test.tsx", assertions: finiteAssertions },
        { path: "src/renderer/shell/design/accessibilityMatrix.test.tsx", assertions: accessibilityAssertions },
        { path: "src/renderer/shell/design/transitionSequencing.test.tsx", assertions: transitionAssertions }
      ],
      sha256: createHash("sha256").update(JSON.stringify({
        schemaVersion: 1,
        totalTests: 108,
        files: [
          { path: "src/renderer/shell/design/qualificationCapture.test.ts", assertions: qualificationAssertions },
          { path: "src/renderer/shell/design/finiteLayoutMatrix.test.tsx", assertions: finiteAssertions },
          { path: "src/renderer/shell/design/accessibilityMatrix.test.tsx", assertions: accessibilityAssertions },
          { path: "src/renderer/shell/design/transitionSequencing.test.tsx", assertions: transitionAssertions }
        ]
      })).digest("hex")
    });
  });

  it("fails closed for a failed, missing, renamed, duplicated, or unexpected test", () => {
    const failed = passingReport();
    failed.success = false;
    expect(() => parseProofTestReport(failed)).toThrow(/pass/i);

    const missing = passingReport();
    missing.testResults[3].assertionResults.pop();
    expect(() => parseProofTestReport(missing)).toThrow(/exact|transition/i);

    const renamed = passingReport();
    renamed.testResults[3].assertionResults[0].fullName = "transition still looks okay";
    expect(() => parseProofTestReport(renamed)).toThrow(/exact|transition/i);

    const renamedFiniteLayout = passingReport();
    renamedFiniteLayout.testResults[1].assertionResults[10].fullName = "finite layout still looks okay";
    expect(() => parseProofTestReport(renamedFiniteLayout)).toThrow(/exact|finite-layout/i);

    const duplicated = passingReport();
    duplicated.testResults.push(result("src/renderer/shell/design/transitionSequencing.test.tsx", transitionAssertions));
    expect(() => parseProofTestReport(duplicated)).toThrow(/exact|file/i);

    const unexpected = passingReport();
    unexpected.testResults.push(result("src/provider/secret.test.ts", []));
    expect(() => parseProofTestReport(unexpected)).toThrow(/exact|file/i);
  });
});

describe("proof test runner", () => {
  it("runs only the four closed proof suites through the local Vitest entrypoint", async () => {
    const calls = [];
    const evidence = await runProofTestSuite({
      projectRoot: "C:/work/WallTouch",
      execute: async (file, args, options) => {
        calls.push({ file: file.replaceAll("\\", "/"), args, options });
        return { stdout: JSON.stringify(passingReport()), stderr: "" };
      }
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].file).toBe(process.execPath.replaceAll("\\", "/"));
    expect(calls[0].args).toEqual([
      resolve("C:/work/WallTouch/node_modules/vitest/vitest.mjs"),
      "run",
      "--dir",
      "src",
      "src/renderer/shell/design/qualificationCapture.test.ts",
      "src/renderer/shell/design/finiteLayoutMatrix.test.tsx",
      "src/renderer/shell/design/accessibilityMatrix.test.tsx",
      "src/renderer/shell/design/transitionSequencing.test.tsx",
      "--reporter=json"
    ]);
    expect({ ...calls[0].options, cwd: calls[0].options.cwd.replaceAll("\\", "/") }).toMatchObject({ cwd: "C:/work/WallTouch", windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
    expect(evidence.totalTests).toBe(108);
  });
});

describe("qualification proof capture adapter", () => {
  it("uses the existing authenticated capture lifecycle with the complete finite-layout states", async () => {
    const pngs = await pngFixture("#123456");
    const fixture = captureFixture("open-house", pngs);
    const calls = [];
    const capture = await captureProofTheme({
      projectRoot: "C:/work/WallTouch",
      theme: "open-house",
      nonce: "fixed-nonce",
      runCapture: async (options, dependencies) => {
        calls.push({ options, dependencies });
        expect(dependencies.buildStates("open-house")).toEqual(buildProofMatrixStates("open-house"));
        await dependencies.composeComparison({ frames: fixture.frames });
        return { records: fixture.records, buildManifest: fixture.buildManifest, runDirectory: "C:/work/WallTouch/artifacts/theme-capture/proof-matrix-open-house-fixed-nonce" };
      }
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].options).toEqual({
      theme: "open-house",
      reference: "docs/theme-art/references/approved-gallery-home-dashboard.jpg",
      compareTheme: null,
      output: "artifacts/theme-capture/proof-matrix-open-house-fixed-nonce/open-house.png",
      outputKind: "raw"
    });
    expect(capture.frames).toHaveLength(30);
    expect(capture.buildManifest.profile).toBe("qualification");
  });

  it("rejects invalid theme and nonce before invoking capture", async () => {
    const runCapture = async () => { throw new Error("must not run"); };
    await expect(captureProofTheme({ projectRoot: "C:/work", theme: "unknown-theme", nonce: "ok", runCapture })).rejects.toThrow(/proof theme/i);
    await expect(captureProofTheme({ projectRoot: "C:/work", theme: "open-house", nonce: "../escape", runCapture })).rejects.toThrow(/nonce/i);
  });
});

describe("captured proof matrix authority", () => {
  it("collects and publishes exactly the requested ordered Stage 1 subset without Neon Forge", async () => {
    const pngs = await pngFixture("#224466");
    const capturedThemes = [];
    let publishedThemes = null;
    const selected = ["open-house", "colorful", "deep-space"];
    const result = await collectProofMatrix({
      projectRoot: "C:/work/WallTouch",
      themes: selected,
      runTests: async () => parseProofTestReport(passingReport()),
      captureTheme: async ({ theme }) => { capturedThemes.push(theme); return captureFixture(theme, pngs); },
      compose: async () => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
      createReview: () => "# Stage 1 evidence\n",
      reverifyBuild: async () => undefined,
      publish: async ({ themes }) => { publishedThemes = themes; return { comparisonPath: "C:/proof/comparison.png", reviewPath: "C:/proof/review.md" }; }
    });
    expect(capturedThemes).toEqual(selected);
    expect(publishedThemes).toEqual(selected);
    expect(result.proof.themes).toEqual(selected);
    expect(result.proof.frameCount).toBe(90);
    expect(capturedThemes).not.toContain("techno");
  });

  it("admits exactly 360 authenticated frames in the exact twelve-theme order under one qualification identity", async () => {
    const pngs = await pngFixture("#234567");
    const validated = validateCapturedProofMatrix({ captures: allThemes.map((theme) => captureFixture(theme, pngs)) });
    expect(validated.frameCount).toBe(360);
    expect(validated.captures.map(({ theme }) => theme)).toEqual(allThemes);
    expect(validated.build).toEqual({
      profile: "qualification",
      gitCommit: "1".repeat(40),
      dirtyPatchHash: "2".repeat(64),
      commonSourceInputHash: "3".repeat(64),
      fullBuildInputHash: "a".repeat(64),
      bundleSha256: "b".repeat(64)
    });
    expect(validated.evidenceSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(validated.rawFramesSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(validated.normalizedFramesSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(validated.captures[1].records.every((record) => record.todayLayoutKind === "gallery-two-dashboard")).toBe(true);
    expect(validated.captures[0].records.find((record) => record.scale === "150")).toMatchObject({
      cssViewport: { width: 960, height: 1707 },
      rawPhysicalDimensions: { width: 1440, height: 2561 },
      physicalDimensions: { width: 1440, height: 2560 },
      normalization: { method: "crop-bottom-row", removedBottomRows: 1, resampled: false }
    });
  });

  it("rejects identity drift, unverified bytes, forbidden fields, and state reordering", async () => {
    const pngs = await pngFixture("#345678");
    const identityDrift = allThemes.map((theme, index) => captureFixture(theme, pngs, index === allThemes.length - 1 ? { bundleSha256: "c".repeat(64) } : undefined));
    expect(() => validateCapturedProofMatrix({ captures: identityDrift })).toThrow(/identity|bundle/i);

    const tampered = allThemes.map((theme) => captureFixture(theme, pngs));
    tampered[0].frames[0] = { ...tampered[0].frames[0], bytes: Buffer.from("tampered") };
    expect(() => validateCapturedProofMatrix({ captures: tampered })).toThrow(/SHA-256|bytes/i);

    const forbidden = allThemes.map((theme) => captureFixture(theme, pngs));
    forbidden[0].records[0] = { ...forbidden[0].records[0], providerContent: "secret" };
    forbidden[0].frames[0] = { ...forbidden[0].frames[0], record: forbidden[0].records[0] };
    expect(() => validateCapturedProofMatrix({ captures: forbidden })).toThrow(/field|record/i);

    const reordered = allThemes.map((theme) => captureFixture(theme, pngs));
    [reordered[0].records[0], reordered[0].records[1]] = [reordered[0].records[1], reordered[0].records[0]];
    [reordered[0].frames[0], reordered[0].frames[1]] = [reordered[0].frames[1], reordered[0].frames[0]];
    expect(() => validateCapturedProofMatrix({ captures: reordered })).toThrow(/state|order|matrix/i);

    const reorderedThemes = allThemes.map((theme) => captureFixture(theme, pngs));
    [reorderedThemes[0], reorderedThemes[1]] = [reorderedThemes[1], reorderedThemes[0]];
    expect(() => validateCapturedProofMatrix({ captures: reorderedThemes })).toThrow(/theme order/i);

    const wrongGalleryVariant = allThemes.map((theme) => captureFixture(theme, pngs));
    wrongGalleryVariant[1].records[0] = { ...wrongGalleryVariant[1].records[0], todayLayoutKind: "gallery-dashboard" };
    wrongGalleryVariant[1].frames[0] = { ...wrongGalleryVariant[1].frames[0], record: wrongGalleryVariant[1].records[0] };
    expect(() => validateCapturedProofMatrix({ captures: wrongGalleryVariant })).toThrow(/Today viewport observation authority/i);
  });

  it("rejects a hash-consistent malformed or non-native captured PNG", async () => {
    const small = await sharp({ create: { width: 8, height: 12, channels: 4, background: "#345678" } }).png().toBuffer();
    const smallCaptures = allThemes.map((theme) => captureFixture(theme, { normalized: small, raw150: small }));
    expect(() => validateCapturedProofMatrix({ captures: smallCaptures })).toThrow(/1440|2560|IHDR|dimension/i);

    const pngs = await pngFixture("#345678");
    const native = pngs.normalized;
    const malformed = Buffer.from(native);
    malformed[29] ^= 0xff;
    const malformedCaptures = allThemes.map((theme) => captureFixture(theme, pngs));
    const replacementSha256 = createHash("sha256").update(malformed).digest("hex");
    const replacementRecord = { ...malformedCaptures[0].records[0], pngSha256: replacementSha256 };
    malformedCaptures[0].records[0] = replacementRecord;
    malformedCaptures[0].frames[0] = { record: replacementRecord, rawBytes: malformedCaptures[0].frames[0].rawBytes, bytes: malformed };
    expect(() => validateCapturedProofMatrix({ captures: malformedCaptures })).toThrow(/PNG|CRC|IHDR/i);
  });
});

describe("proof matrix artifacts", () => {
  it("renders a deterministic contact sheet and a non-acceptance review bound to both evidence digests", async () => {
    const pngs = await pngFixture("#456789");
    const validated = validateCapturedProofMatrix({ captures: allThemes.map((theme) => captureFixture(theme, pngs)) });
    const tests = parseProofTestReport(passingReport());
    const comparison = await composeProofMatrixPng({ proof: validated, tests });
    const metadata = await sharp(comparison).metadata();
    expect(metadata).toMatchObject({ format: "png", width: 1280 });
    expect(metadata.height).toBeGreaterThan(5000);

    const review = createProofMatrixReview({ proof: validated, tests });
    expect(review).toContain("Evidence status: `COLLECTED, NOT MASTER-ACCEPTED`");
    expect(review).toContain(`Qualification full build-input SHA-256: \`${validated.build.fullBuildInputHash}\``);
    expect(review).toContain(`Captured-frame evidence SHA-256: \`${validated.evidenceSha256}\``);
    expect(review).toContain(`Retained raw-frame aggregate SHA-256: \`${validated.rawFramesSha256}\``);
    expect(review).toContain(`Normalized-frame aggregate SHA-256: \`${validated.normalizedFramesSha256}\``);
    expect(review).toContain(`Automated-test evidence SHA-256: \`${tests.sha256}\``);
    expect(review).toContain("360 authenticated finite-layout Today frames");
    expect(review).toContain("Gallery, Gallery 2, Prism, Neon Forge, Starfall, Abyssal Kingdom, Skykeep, Wildheart, Signal Lattice, Bathysphere, Moonlit Archive, and Living Canopy");
    expect(review).toContain("1440 by 2561 raw frame");
    expect(review).toContain("crops exactly the bottom row");
    expect(review).toContain("no resize or resampling");
    expect(review).toContain("keeping useful content mounted");
    expect(review).not.toMatch(/[A-Z]:[\\/]|duration|startTime|providerContent/i);
  }, 60_000);
});

describe("canonical proof publication", () => {
  it("re-verifies the captured bundle and source immediately before canonical publication", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-proof-post-capture-"));
    roots.push(root);
    const pngs = await pngFixture("#123456");
    const fixture = await writeHardenedQualificationFixture(root);
    let published = 0;
    await expect(collectProofMatrix({
      projectRoot: root,
      createCurrentIdentity: () => fixture.identity,
      runTests: async () => parseProofTestReport(passingReport()),
      captureTheme: async ({ theme }) => {
        const capture = captureFixture(theme, pngs, {
          fullBuildInputHash: fixture.manifest.fullBuildInputHash,
          bundleSha256: fixture.manifest.bundleSha256
        });
        capture.buildManifest = fixture.manifest;
        if (theme === allThemes.at(-1)) await writeFile(fixture.bundlePath, "mutated after all captures completed");
        return capture;
      },
      compose: async () => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
      createReview: () => "# Review\n",
      publish: async () => { published += 1; return {}; }
    })).rejects.toThrow(/bundle|hash|pre-launch/i);
    expect(published).toBe(0);
    await expect(access(join(root, "docs", "theme-art", "reviews", "proof-matrix"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("refuses canonical publication when the source identity changes after capture", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-proof-source-drift-"));
    roots.push(root);
    const pngs = await pngFixture("#234567");
    const fixture = await writeHardenedQualificationFixture(root);
    let published = 0;
    await expect(collectProofMatrix({
      projectRoot: root,
      createCurrentIdentity: () => ({ ...fixture.identity, dirtyPatchHash: "4".repeat(64) }),
      runTests: async () => parseProofTestReport(passingReport()),
      captureTheme: async ({ theme }) => {
        const capture = captureFixture(theme, pngs, {
          fullBuildInputHash: fixture.manifest.fullBuildInputHash,
          bundleSha256: fixture.manifest.bundleSha256
        });
        capture.buildManifest = fixture.manifest;
        return capture;
      },
      compose: async () => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
      createReview: () => "# Review\n",
      publish: async () => { published += 1; return {}; }
    })).rejects.toThrow(/source identity changed/i);
    expect(published).toBe(0);
    await expect(access(join(root, "docs", "theme-art", "reviews", "proof-matrix"))).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("exclusively writes only comparison.png and review.md under the tracked proof-matrix directory", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-proof-publish-"));
    roots.push(root);
    const comparisonPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const reviewMarkdown = "# WallTouch proof matrix\n\nVerdict: evidence collected\n";

    const published = await publishCanonicalProofArtifacts({ projectRoot: root, comparisonPng, reviewMarkdown });
    expect(published.comparisonPath.replaceAll("\\", "/")).toBe(`${root.replaceAll("\\", "/")}/docs/theme-art/reviews/proof-matrix/comparison.png`);
    expect(published.reviewPath.replaceAll("\\", "/")).toBe(`${root.replaceAll("\\", "/")}/docs/theme-art/reviews/proof-matrix/review.md`);
    expect(await readFile(published.comparisonPath)).toEqual(comparisonPng);
    expect(await readFile(published.reviewPath, "utf8")).toBe(reviewMarkdown);
    await expect(access(join(root, "docs/theme-art/reviews/proof-matrix"))).resolves.toBeUndefined();
  });

  it("refuses overwrite, malformed PNG bytes, unsafe ancestry, and partial publication", async () => {
    const occupiedRoot = await mkdtemp(join(tmpdir(), "walltouch-proof-occupied-"));
    roots.push(occupiedRoot);
    const comparison = join(occupiedRoot, "docs/theme-art/reviews/proof-matrix/comparison.png");
    await import("node:fs/promises").then(({ mkdir }) => mkdir(join(occupiedRoot, "docs/theme-art/reviews/proof-matrix"), { recursive: true }));
    await writeFile(comparison, "existing", { flag: "wx" });
    await expect(publishCanonicalProofArtifacts({
      projectRoot: occupiedRoot,
      comparisonPng: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
      reviewMarkdown: "# Review\n"
    })).rejects.toThrow(/exist|exclusive/i);
    expect(await readFile(comparison, "utf8")).toBe("existing");
    await expect(access(join(occupiedRoot, "docs/theme-art/reviews/proof-matrix/review.md"))).rejects.toMatchObject({ code: "ENOENT" });

    const malformedRoot = await mkdtemp(join(tmpdir(), "walltouch-proof-malformed-"));
    roots.push(malformedRoot);
    await expect(publishCanonicalProofArtifacts({ projectRoot: malformedRoot, comparisonPng: Buffer.from("not png"), reviewMarkdown: "# Review\n" }))
      .rejects.toThrow(/PNG/i);

    const unsafeRoot = await mkdtemp(join(tmpdir(), "walltouch-proof-unsafe-"));
    roots.push(unsafeRoot);
    const outside = await mkdtemp(join(tmpdir(), "walltouch-proof-outside-"));
    roots.push(outside);
    await import("node:fs/promises").then(({ mkdir, symlink }) => mkdir(join(unsafeRoot, "docs/theme-art/reviews"), { recursive: true })
      .then(() => symlink(outside, join(unsafeRoot, "docs/theme-art/reviews/proof-matrix"), "junction")));
    await expect(publishCanonicalProofArtifacts({
      projectRoot: unsafeRoot,
      comparisonPng: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]),
      reviewMarkdown: "# Review\n"
    })).rejects.toThrow(/symlink|junction/i);
  });

  it("removes its sibling staging directory when the second exclusive file creation fails", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-proof-partial-"));
    roots.push(root);
    const comparisonPng = await sharp({ create: { width: 16, height: 24, channels: 4, background: "#456789" } }).png().toBuffer();
    await expect(publishCanonicalProofArtifacts({ projectRoot: root, comparisonPng, reviewMarkdown: "# Review\n" }, {
      createNonce: () => "partial-write",
      openFile: async (path, flags) => {
        if (path.endsWith("review.md")) throw Object.assign(new Error("simulated second output failure"), { code: "EIO" });
        return open(path, flags);
      }
    })).rejects.toThrow(/second output failure/i);
    await expect(access(join(root, "docs/theme-art/reviews/proof-matrix"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readdir(join(root, "docs/theme-art/reviews"))).toEqual([]);
  });

  it("records a staging file identity before write so a partial write failure removes only its owned file", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-proof-partial-bytes-"));
    roots.push(root);
    const comparisonPng = await sharp({ create: { width: 16, height: 24, channels: 4, background: "#456789" } }).png().toBuffer();
    await expect(publishCanonicalProofArtifacts({ projectRoot: root, comparisonPng, reviewMarkdown: "# Review\n" }, {
      createNonce: () => "partial-bytes",
      openFile: async (path, flags, mode) => {
        const handle = await open(path, flags, mode);
        if (!path.endsWith("comparison.png")) return handle;
        return {
          stat: (...args) => handle.stat(...args),
          close: (...args) => handle.close(...args),
          sync: (...args) => handle.sync(...args),
          read: (...args) => handle.read(...args),
          writeFile: async (bytes) => {
            await handle.write(bytes.subarray(0, 9), 0, 9, 0);
            throw Object.assign(new Error("simulated partial write failure"), { code: "EIO" });
          }
        };
      }
    })).rejects.toThrow(/partial write failure/i);
    await expect(access(join(root, "docs/theme-art/reviews/proof-matrix"))).rejects.toMatchObject({ code: "ENOENT" });
    expect(await readdir(join(root, "docs/theme-art/reviews"))).toEqual([]);
  });

  it("detects a staging-directory identity swap before exposing an attacker-owned canonical set", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-proof-swap-"));
    roots.push(root);
    const comparisonPng = await sharp({ create: { width: 16, height: 24, channels: 4, background: "#56789a" } }).png().toBuffer();
    const stolen = join(root, "docs/theme-art/reviews/.stolen-owned-stage");
    await expect(publishCanonicalProofArtifacts({ projectRoot: root, comparisonPng, reviewMarkdown: "# Review\n" }, {
      createNonce: () => "swap",
      renameDirectory: async (staging, canonical) => {
        await rename(staging, stolen);
        await mkdir(staging);
        await writeFile(join(staging, "comparison.png"), "attacker comparison", { flag: "wx" });
        await writeFile(join(staging, "review.md"), "attacker review", { flag: "wx" });
        await rename(staging, canonical);
      }
    })).rejects.toThrow(/identity|swapped/i);
    expect(await readFile(join(root, "docs/theme-art/reviews/proof-matrix/comparison.png"), "utf8")).toBe("attacker comparison");
    expect(await readFile(join(stolen, "review.md"), "utf8")).toBe("# Review\n");
  });
});
