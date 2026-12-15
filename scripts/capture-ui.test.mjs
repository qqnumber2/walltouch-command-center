import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { authenticateQualificationMarkers, buildProofStates, captureQualificationMatrix, deriveExpectedThemeAuthority, loadQualificationBuild, parseCaptureArgs, readPngDimensions, referenceForTheme, runCaptureLifecycle, runQualificationCapture, validateSingleViewport, verifyQualificationBuildIdentity } from "./capture-ui.mjs";
import * as captureUi from "./capture-ui.mjs";
import { COMMON_SOURCE_INPUT_HASH_EXCLUSIONS, deriveFullBuildInputHash } from "./buildIdentity.mjs";
import { scenePlans } from "../src/renderer/shell/design/scenePlans.ts";

const gallery = [
  "--theme", "open-house",
  "--reference", "docs/theme-art/references/approved-gallery-home-dashboard.jpg",
  "--output", "docs/theme-art/reviews/open-house/comparison.png"
];

const expectedQualificationThemeAuthority = [
  { theme: "open-house", label: "Gallery", reference: "docs/theme-art/references/approved-gallery-home-dashboard.jpg", referenceSha256: "1d84bf60b534d02e3672290a62fdcc9ac5535b168d43065d7cdd681a565c339f", trackedOutput: "docs/theme-art/reviews/open-house/comparison.png" },
  { theme: "gallery-two", label: "Gallery 2", reference: "docs/theme-art/references/approved-gallery-home-dashboard.jpg", referenceSha256: "1d84bf60b534d02e3672290a62fdcc9ac5535b168d43065d7cdd681a565c339f", trackedOutput: "docs/theme-art/reviews/gallery-two/comparison.png" },
  { theme: "colorful", label: "Prism", reference: "docs/theme-art/references/approved-prism-editorial-daybook.jpg", referenceSha256: "47e5d38a26ee649d301568eddafa6f22e5e3b0f6c71620628abc0b1b77b1088a", trackedOutput: "docs/theme-art/reviews/colorful/comparison.png" },
  { theme: "techno", label: "Neon Forge", reference: "docs/theme-art/references/cinematic-techno.png", referenceSha256: "50054250e0b5cc818c771213f001f6b6adcc69b6f08345245c1d955c0ff6f063", trackedOutput: "docs/theme-art/reviews/techno/comparison.png" },
  { theme: "deep-space", label: "Starfall", reference: "docs/theme-art/references/approved-starfall-command-center.jpg", referenceSha256: "05e55eadece00038d080e2ea2573784848621afb49b918a05cb624f9fca57928", trackedOutput: "docs/theme-art/reviews/deep-space/comparison.png" },
  { theme: "deep-sea", label: "Abyssal Kingdom", reference: "docs/theme-art/references/cinematic-deep-sea.png", referenceSha256: "d008bff0ab26264fe9d3db30a9371bfbbc1690e99ffcad2ead9f7de3e2d13687", trackedOutput: "docs/theme-art/reviews/deep-sea/comparison.png" },
  { theme: "fantasy", label: "Skykeep", reference: "docs/theme-art/references/cinematic-fantasy.png", referenceSha256: "93274db927ffdb93d21a960d8ff528919a25e5f6506520024b4d385954178249", trackedOutput: "docs/theme-art/reviews/fantasy/comparison.png" },
  { theme: "nature", label: "Wildheart", reference: "docs/theme-art/references/cinematic-nature.png", referenceSha256: "51a2ecd2faa63dbf786ae1d3cb9540c0c86c0eb77a549946508eee7abb70d819", trackedOutput: "docs/theme-art/reviews/nature/comparison.png" },
  { theme: "signal-lattice", label: "Signal Lattice", reference: "docs/theme-art/references/illustrated-techno.png", referenceSha256: "03472463062808f60d70191c227d3a43b5ccd941a9a7434c054db6921bf65112", trackedOutput: "docs/theme-art/reviews/signal-lattice/comparison.png" },
  { theme: "bathysphere", label: "Bathysphere", reference: "docs/theme-art/references/illustrated-nautical.png", referenceSha256: "a916bed6bfa610b3b99e1b48e764d21262c5d0e67b10bb60fbc646a644b9b143", trackedOutput: "docs/theme-art/reviews/bathysphere/comparison.png" },
  { theme: "moonlit-archive", label: "Moonlit Archive", reference: "docs/theme-art/references/illustrated-fantasy.png", referenceSha256: "b2c11e7c895063cc4ce92468547890a8884e79997ccb05fadd2040a0d99d5b26", trackedOutput: "docs/theme-art/reviews/moonlit-archive/comparison.png" },
  { theme: "living-canopy", label: "Living Canopy", reference: "docs/theme-art/references/illustrated-nature.png", referenceSha256: "fc0572c58665e975719a7d1f2e68858752146c37825aef6a2da62f0aa9d3a187", trackedOutput: "docs/theme-art/reviews/living-canopy/comparison.png" }
];

const expectedQualificationRecipeCardinalities = {
  "scene-v1/open-house": { "open-house-daylight": 1, "open-house-plant-sway": 2 },
  "scene-v1/gallery-two": { "gallery-two-daylight": 1, "gallery-two-plant-sway": 2 },
  "scene-v1/colorful": { "colorful-orbits": 4, "colorful-ribbon-pass": 1 },
  "scene-v1/techno": { "techno-reactor-breathe": 1, "techno-conduit-pulse": 2, "techno-transport-streak": 1 },
  "scene-v1/deep-space": { "deep-space-orbital-rings": 3, "deep-space-stellar-parallax": 1, "deep-space-vessel-passage": 1, "deep-space-meteor": 1 },
  "scene-v1/deep-sea": { "deep-sea-current": 1, "deep-sea-fish-passage": 2, "deep-sea-bubbles": 6 },
  "scene-v1/fantasy": { "fantasy-cloud-drift": 2, "fantasy-halo-turn": 1, "fantasy-waterfall-flow": 2, "fantasy-creature-passage": 1 },
  "scene-v1/nature": { "nature-branch-sway": 2, "nature-waterfall-flow": 2, "nature-mist-drift": 1, "nature-leaf-drift": 2, "nature-fireflies": 3, "nature-wildlife-passage": 1 },
  "scene-v1/signal-lattice": { "signal-lattice-ring-turn": 2, "signal-lattice-node-pulse": 4, "signal-lattice-data-pass": 1 },
  "scene-v1/bathysphere": { "bathysphere-current": 1, "bathysphere-fish-passage": 2, "bathysphere-bubble-columns": 6 },
  "scene-v1/moonlit-archive": { "moonlit-archive-astrolabe-turn": 2, "moonlit-archive-page-drift": 2, "moonlit-archive-rune-glow": 4 },
  "scene-v1/living-canopy": { "living-canopy-branch-sway": 2, "living-canopy-leaf-drift": 3, "living-canopy-fireflies": 5 }
};

describe("qualification theme authority", () => {
  it("maps anchor themes to their approved composition targets", () => {
    expect(referenceForTheme("open-house")).toBe("docs/theme-art/references/approved-gallery-home-dashboard.jpg");
    expect(referenceForTheme("gallery-two")).toBe("docs/theme-art/references/approved-gallery-home-dashboard.jpg");
    expect(referenceForTheme("colorful")).toBe("docs/theme-art/references/approved-prism-editorial-daybook.jpg");
    expect(referenceForTheme("deep-space")).toBe("docs/theme-art/references/approved-starfall-command-center.jpg");
  });

  it("publishes the exact ordered reference, SHA-256, and tracked output binding for all twelve themes", async () => {
    expect(captureUi.qualificationThemeAuthority).toEqual(expectedQualificationThemeAuthority);
    expect(Object.isFrozen(captureUi.qualificationThemeAuthority)).toBe(true);
    expect(captureUi.qualificationThemeAuthority.every(Object.isFrozen)).toBe(true);
    for (const entry of captureUi.qualificationThemeAuthority) {
      const bytes = await readFile(resolve(import.meta.dirname, "..", entry.reference));
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(entry.referenceSha256);
    }
  });

  it("binds every real runtime scene recipe to its exact cinematic asset cardinality", () => {
    expect(captureUi.qualificationRecipeCardinalities).toEqual(expectedQualificationRecipeCardinalities);
    expect(Object.isFrozen(captureUi.qualificationRecipeCardinalities)).toBe(true);
    expect(Object.values(captureUi.qualificationRecipeCardinalities).every(Object.isFrozen)).toBe(true);
    for (const { theme } of expectedQualificationThemeAuthority) {
      const plan = scenePlans[theme];
      expect(captureUi.qualificationRecipeCardinalities[plan.id]).toEqual(Object.fromEntries(
        plan.recipes.map((recipe) => [recipe.id, recipe.cinematicIds.length])
      ));
    }
  });

  it("derives complete same-theme asset and recipe authority from every tracked runtime composition", async () => {
    const themeRoot = resolve(import.meta.dirname, "..", "src", "renderer", "assets", "themes");
    const [manifest, composition] = await Promise.all([
      readFile(join(themeRoot, "manifest.json"), "utf8").then(JSON.parse),
      readFile(join(themeRoot, "composition.json"), "utf8").then(JSON.parse)
    ]);
    const derived = expectedQualificationThemeAuthority.map(({ theme }) => deriveExpectedThemeAuthority({ manifest, composition, theme }));
    expect(derived.find(({ theme }) => theme === "gallery-two")?.layoutKind).toBe("gallery-two-dashboard");
    expect(derived.map(({ theme, scenePlanId }) => ({ theme, scenePlanId }))).toEqual(
      expectedQualificationThemeAuthority.map(({ theme }) => ({ theme, scenePlanId: `scene-v1/${theme}` }))
    );
    for (const authority of derived) {
      expect(authority.recipeSet.split(",")).toEqual(Object.keys(expectedQualificationRecipeCardinalities[authority.scenePlanId]).sort());
      expect(authority.assetSet).not.toBe("");
    }
  });
});

describe("single-viewport capture contract", () => {
  it("accepts a viewport with no document, shell, or Today overflow", () => {
    expect(validateSingleViewport({ documentOverflowY: 0, shellOverflowY: 0, todayOverflowY: 0 })).toEqual({ success: true });
  });

  it.each(["documentOverflowY", "shellOverflowY", "todayOverflowY"])("rejects positive %s", (key) => {
    expect(validateSingleViewport({ documentOverflowY: 0, shellOverflowY: 0, todayOverflowY: 0, [key]: 1 }).success).toBe(false);
  });
});

describe("parseCaptureArgs", () => {
  it.each(expectedQualificationThemeAuthority)("accepts only the approved $theme reference and tracked output mapping", ({ theme, reference, trackedOutput }) => {
    expect(parseCaptureArgs(["--theme", theme, "--reference", reference, "--output", trackedOutput])).toEqual({
      theme,
      reference,
      compareTheme: null,
      output: trackedOutput,
      outputKind: "tracked"
    });
  });

  it.each([
    { label: "unknown flag", args: [...gallery, "--browser", "edge"] },
    { label: "duplicate flag", args: [...gallery, "--theme", "open-house"] },
    { label: "equals syntax", args: ["--theme=open-house", ...gallery.slice(2)] },
    { label: "positional argument", args: [...gallery, "extra"] },
    { label: "missing value", args: [...gallery, "--compare-theme"] },
    { label: "non-string value", args: [...gallery, 7] },
    { label: "NUL-bearing value", args: [...gallery.slice(0, 1), "open-house\0bad", ...gallery.slice(2)] }
  ])("rejects $label", ({ args }) => {
    expect(() => parseCaptureArgs(args)).toThrow();
  });

  it("rejects a reference belonging to another theme", () => {
    expect(() => parseCaptureArgs([
      "--theme", "open-house",
      "--reference", "docs/theme-art/references/cinematic-colorful.png",
      "--output", "docs/theme-art/reviews/open-house/comparison.png"
    ])).toThrow(/reference/i);
  });

  it("rejects a tracked output belonging to another theme", () => {
    expect(() => parseCaptureArgs([
      "--theme", "open-house",
      "--reference", "docs/theme-art/references/approved-gallery-home-dashboard.jpg",
      "--output", "docs/theme-art/reviews/colorful/comparison.png"
    ])).toThrow(/output/i);
  });

  it.each([["open-house", "gallery-two"], ["gallery-two", "open-house"]])("keeps %s comparison output separate from %s despite the shared approved reference", (theme, otherTheme) => {
    expect(() => parseCaptureArgs([
      "--theme", theme,
      "--reference", "docs/theme-art/references/approved-gallery-home-dashboard.jpg",
      "--output", `docs/theme-art/reviews/${otherTheme}/comparison.png`
    ])).toThrow(/output/i);
  });

  it("accepts a new ignored raw output under one nonce directory", () => {
    expect(parseCaptureArgs([
      "--theme", "techno",
      "--reference", "docs/theme-art/references/cinematic-techno.png",
      "--compare-theme", "deep-space",
      "--output", "artifacts/theme-capture/run-20260831/techno-home.png"
    ])).toEqual({
      theme: "techno",
      reference: "docs/theme-art/references/cinematic-techno.png",
      compareTheme: "deep-space",
      output: "artifacts/theme-capture/run-20260831/techno-home.png",
      outputKind: "raw"
    });
  });

  it.each([
    "artifacts/theme-capture/../escape.png",
    "artifacts/theme-capture/run/file/too-deep.png",
    "artifacts/theme-capture/run",
    "C:/artifacts/theme-capture/run/frame.png",
    "docs/theme-art/reviews/open-house/review.md"
  ])("rejects unauthorized output %s", (output) => {
    expect(() => parseCaptureArgs([...gallery.slice(0, 4), "--output", output])).toThrow(/output/i);
  });
});

const hashA = "a".repeat(64);
const hashB = "b".repeat(64);
const hashC = "c".repeat(64);
const openHouseRecipeSet = "open-house-daylight,open-house-plant-sway";
const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

function browserQualificationHtml({ permanentlyOffViewport = false, brokenImage = false, positiveOverflow = null } = {}) {
  const connection = (label) => `<p class="today-connection-status today-connection-live"><span class="visually-hidden">${label}: </span>Live</p>`;
  const hidden = permanentlyOffViewport ? "permanently-offviewport" : "";
  const shellOverflowProbe = positiveOverflow === "shell" ? '<span class="shell-overflow-probe"></span>' : "";
  const todayOverflowProbe = positiveOverflow === "today" ? '<span class="today-overflow-probe"></span>' : "";
  const documentOverflowProbe = positiveOverflow === "document" ? '<span class="document-overflow-probe"></span>' : "";
  const shellClass = positiveOverflow === "shell" ? "shell-overflow" : "";
  return `<!doctype html><html><head><style>
    html,body{margin:0;height:100%;overflow:hidden} main{height:100%;display:flex;flex-direction:column;overflow:hidden;position:relative} .visually-hidden{position:absolute;clip:rect(0 0 0 0)}
    #scroll{flex:1;min-height:0;overflow:hidden} [data-today-canvas]{--wt-today-surface-alpha:.32;--wt-today-reading-alpha:.38;position:relative;overflow:hidden}
    [data-testid='today-region']{height:100px} [data-portrait-dock]{height:90px}
    .permanently-offviewport{position:fixed!important;top:3000px!important;left:0!important;width:300px!important;height:100px!important}
    main.shell-overflow{display:block} main.shell-overflow #scroll{height:100%}
    .document-overflow-probe{display:block;height:1px}.shell-overflow-probe,.today-overflow-probe{position:absolute;top:100%;height:1px;width:1px}
  </style></head><body>
    <main class="${shellClass}" data-interface-version="2" data-build-profile="qualification" data-build-input-hash="${hashC}" data-active-module="today">
      <header><time data-testid="portrait-time" datetime="2025-01-01T00:00:00.000Z">obsolete</time><button aria-label="Settings">Settings</button></header>
      <div id="scroll" data-portrait-scroll-owner>
        <section data-theme-stage data-visual-theme="open-house" data-theme-scheme="day" data-theme-assets-ready="true" data-theme-surface-owner="stage"
          data-theme-asset-set="gallery-base:${hashB}" data-scene-plan-id="scene-v1/open-house" data-scene-recipe-set="${openHouseRecipeSet}"
          data-scene-motion="still" data-layout-fixture="canonical" data-content-fixture="today-proof-v1" data-proof-clock-fixture="proof-clock-v1">
          <span data-theme-asset-id="gallery-base" data-theme-asset-sha256="${hashB}"></span><span data-scene-runtime></span>
          <section data-today-canvas data-today-layout="gallery-dashboard">
            <time data-testid="today-clock" datetime="2026-08-31T16:00:00.000Z">12:00</time>
            <section data-testid="today-region" data-today-region="hero">Hero</section>
            <section data-testid="today-region" data-today-region="now-next">Now</section>
            <section data-testid="today-region" data-today-region="signals">Signals</section>
            <section class="${hidden}" data-testid="today-region" data-today-region="living">Living${brokenImage ? '<img src="walltouch-media://photo/unresolved" alt="broken">' : ""}</section>
            ${["Calendar", "Hue", "News", "Photos", "Portfolio", "Spotify", "Tasks", "Weather"].map(connection).join("")}
            ${todayOverflowProbe}
          </section>
        </section>
        <nav class="${hidden}" data-portrait-dock>${["Home", "Media", "Home controls", "Board", "Apps"].map((label) => `<button aria-label="${label}">${label === "Home controls" ? "Controls" : label}</button>`).join("")}</nav>
      </div>
      ${shellOverflowProbe}
    </main>${documentOverflowProbe}<script>globalThis.wallTouchQualificationCapture={apply:async()=>undefined};</script>
  </body></html>`;
}

async function withRealEdgeCapturePage(html, action) {
  const realBrowser = await chromium.launch({ executablePath: edgePath, headless: true });
  const browser = {
    newContext: async (options) => {
      const context = await realBrowser.newContext(options);
      await context.route("**/shell.html", (route) => route.fulfill({ status: 200, contentType: "text/html", body: html }));
      return context;
    }
  };
  try {
    return await action(browser);
  } finally {
    await realBrowser.close();
  }
}
const validIdentity = Object.freeze({
  profile: "qualification",
  gitCommit: "1".repeat(40),
  dirtyPatchHash: hashA,
  commonSourceInputHash: hashB,
  fullBuildInputHash: hashC,
  commonSourceInputHashExclusions: ["artifacts/**"]
});
const validBundle = Object.freeze({
  bundleSha256: hashA,
  files: [
    { path: "main/index.js", sha256: hashB },
    { path: "renderer/shell.html", sha256: hashC }
  ],
  containsSymlink: false
});
const validManifest = Object.freeze({
  schemaVersion: 1,
  ...validIdentity,
  bundleSha256: validBundle.bundleSha256,
  bundleFiles: validBundle.files
});

function hardenedVerificationFor(manifest, bytes = Buffer.from(JSON.stringify(manifest))) {
  return {
    schemaVersion: 1,
    profile: "qualification",
    bundleSha256: manifest.bundleSha256,
    fileCount: manifest.bundleFiles.length,
    manifestSha256: createHash("sha256").update(bytes).digest("hex"),
    sourceIdentityVerified: true
  };
}

const acceptPostCaptureVerification = async () => undefined;

async function writeVerifiedFramePair(directory) {
  const bytes = await sharp({ create: { width: 1440, height: 2560, channels: 4, background: "#123456" } }).png().toBuffer();
  const file = "frame.png";
  const rawFile = "frame-raw.png";
  await Promise.all([writeFile(join(directory, file), bytes), writeFile(join(directory, rawFile), bytes)]);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return {
    file,
    rawFile,
    pngSha256: sha256,
    rawPngSha256: sha256,
    physicalDimensions: { width: 1440, height: 2560 },
    rawPhysicalDimensions: { width: 1440, height: 2560 }
  };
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
  await mkdir(dirname(bundlePath), { recursive: true });
  await writeFile(bundlePath, bundleBytes);
  await writeFile(join(outputDirectory, "build-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return Object.freeze({ outputDirectory, bundlePath, identity, manifest });
}

describe("verifyQualificationBuildIdentity", () => {
  it("accepts an exact qualification manifest, current identity, and canonical bundle", () => {
    expect(verifyQualificationBuildIdentity({
      manifest: validManifest,
      currentIdentity: validIdentity,
      bundle: validBundle
    })).toEqual(validManifest);
  });

  it("accepts build-owned Vite filenames with mixed-case content hashes", () => {
    const files = [{ path: "renderer/assets/shell-CQl3ZFGI.js", sha256: hashB }];
    expect(verifyQualificationBuildIdentity({
      manifest: { ...validManifest, bundleFiles: files },
      currentIdentity: validIdentity,
      bundle: { ...validBundle, files, bundleSha256: validManifest.bundleSha256 }
    }).bundleFiles).toEqual(files);
  });

  it("rejects an unknown manifest field", () => {
    expect(() => verifyQualificationBuildIdentity({
      manifest: { ...validManifest, trusted: true },
      currentIdentity: validIdentity,
      bundle: validBundle
    })).toThrow(/manifest/i);
  });

  it("rejects a release build", () => {
    expect(() => verifyQualificationBuildIdentity({
      manifest: { ...validManifest, profile: "release" },
      currentIdentity: validIdentity,
      bundle: validBundle
    })).toThrow(/qualification/i);
  });

  it("rejects a stale current Git or source identity", () => {
    expect(() => verifyQualificationBuildIdentity({
      manifest: validManifest,
      currentIdentity: { ...validIdentity, gitCommit: "2".repeat(40) },
      bundle: validBundle
    })).toThrow(/identity/i);
  });

  it("rejects a missing, extra, changed, or reordered bundle file", () => {
    for (const files of [
      validBundle.files.slice(1),
      [...validBundle.files, { path: "renderer/extra.js", sha256: hashA }],
      [{ ...validBundle.files[0], sha256: hashC }, validBundle.files[1]],
      [...validBundle.files].reverse()
    ]) {
      expect(() => verifyQualificationBuildIdentity({
        manifest: validManifest,
        currentIdentity: validIdentity,
        bundle: { ...validBundle, files }
      })).toThrow(/bundle/i);
    }
  });

  it("rejects symlinks and unsafe or duplicate bundle paths", () => {
    expect(() => verifyQualificationBuildIdentity({
      manifest: validManifest,
      currentIdentity: validIdentity,
      bundle: { ...validBundle, containsSymlink: true }
    })).toThrow(/symlink/i);
    for (const bundleFiles of [
      [{ path: "../escape.js", sha256: hashB }],
      [{ path: "renderer/shell.html", sha256: hashB }, { path: "renderer/shell.html", sha256: hashC }]
    ]) {
      expect(() => verifyQualificationBuildIdentity({
        manifest: { ...validManifest, bundleFiles },
        currentIdentity: validIdentity,
        bundle: { ...validBundle, files: bundleFiles }
      })).toThrow(/bundle/i);
    }
  });
});

describe("loadQualificationBuild", () => {
  it("starts by invoking the hardened verifier and binds the loaded manifest to its result", async () => {
    const events = [];
    const manifestBytes = Buffer.from(JSON.stringify(validManifest));
    const manifestSha256 = createHash("sha256").update(manifestBytes).digest("hex");
    const loaded = await loadQualificationBuild("C:/project", {
      createCurrentIdentity: () => validIdentity,
      verifyBundle: async (path, options) => {
        events.push("verify");
        expect(path.replaceAll("\\", "/")).toBe("C:/project/dist-qualification");
        expect(options).toEqual({ currentSourceIdentity: validIdentity });
        return {
          schemaVersion: 1,
          profile: "qualification",
          bundleSha256: validManifest.bundleSha256,
          fileCount: validManifest.bundleFiles.length,
          manifestSha256,
          sourceIdentityVerified: true
        };
      },
      readFile: async () => {
        events.push("read");
        return manifestBytes;
      }
    });
    expect(events).toEqual(["verify", "read"]);
    expect(loaded.verification).toMatchObject({ manifestSha256, sourceIdentityVerified: true });
  });

  it("loads and verifies the one code-owned qualification manifest", async () => {
    const loaded = await loadQualificationBuild("C:/project", {
      readFile: async (path) => {
        expect(path.replaceAll("\\", "/")).toBe("C:/project/dist-qualification/build-manifest.json");
        return Buffer.from(JSON.stringify(validManifest));
      },
      createCurrentIdentity: () => validIdentity,
      verifyBundle: async (path) => {
        expect(path.replaceAll("\\", "/")).toBe("C:/project/dist-qualification");
        return hardenedVerificationFor(validManifest);
      }
    });
    expect(loaded.manifest).toEqual(validManifest);
    expect(loaded.outputDirectory.replaceAll("\\", "/")).toBe("C:/project/dist-qualification");
  });

  it("rejects an oversized or malformed build manifest before capture", async () => {
    const common = {
      createCurrentIdentity: () => validIdentity,
      verifyBundle: async () => hardenedVerificationFor(validManifest)
    };
    await expect(loadQualificationBuild("C:/project", {
      ...common,
      readFile: async () => Buffer.alloc(1024 * 1024 + 1)
    })).rejects.toThrow(/1 MiB/i);
    await expect(loadQualificationBuild("C:/project", {
      ...common,
      readFile: async () => Buffer.from("{not-json")
    })).rejects.toThrow(/JSON/i);
  });
});

describe("buildProofStates", () => {
  it("builds only deterministic Today states from the current proof fixture", () => {
    const states = buildProofStates("open-house");
    expect(states.filter((state) => state.matrix === "primary" && state.view === "today")).toHaveLength(24);
    expect(states.every((state) => state.view === "today")).toBe(true);
    expect(states.filter((state) => state.matrix === "supplemental").map((state) => `${state.scheme}:${state.motion}:${state.layoutFixture}:${state.phaseMs}`)).toEqual([
      "day:still:sparse:0", "day:still:resized:0", "night:still:canonical:0", "day:cinematic:canonical:18000"
    ]);
    expect(new Set(states.map((state) => state.proofClockFixture))).toEqual(new Set(["proof-clock-v1"]));
    expect(new Set(states.map((state) => state.contentFixture))).toEqual(new Set(["today-proof-v1"]));
  });

  it("adds exact night and fixed cinematic proof states", () => {
    const states = buildProofStates("techno");
    expect(states).toHaveLength(28);
    expect(states.at(-1)).toEqual({
      matrix: "supplemental",
      theme: "techno",
      scheme: "day",
      motion: "cinematic",
      reducedMotion: false,
      scale: "100",
      textScale: "100",
      view: "today",
      layoutFixture: "canonical",
      contentFixture: "today-proof-v1",
      proofClockFixture: "proof-clock-v1",
      phaseMs: 18_000,
      schedulerId: "fixed-v1"
    });
  });
});

describe("qualification marker authority", () => {
  const authority = deriveExpectedThemeAuthority({
    theme: "open-house",
    manifest: {
      assets: [
        { id: "gallery-base", themeId: "open-house", sha256: hashB },
        { id: "gallery-daylight", themeId: "open-house", sha256: hashA },
        { id: "gallery-frame", themeId: "open-house", sha256: hashA },
        { id: "gallery-header", themeId: "open-house", sha256: hashC },
        { id: "gallery-plant-left", themeId: "open-house", sha256: hashB },
        { id: "gallery-plant-right", themeId: "open-house", sha256: hashC }
      ]
    },
    composition: {
      schemaVersion: 1,
      themes: [{
        themeId: "open-house",
        scenePlanId: "scene-v1/open-house",
        layers: { basePlate: "gallery-base", header: "gallery-header", frame: "gallery-frame", midground: ["gallery-daylight"], foreground: ["gallery-plant-left", "gallery-plant-right"] },
        frame: { capInsets: { top: 1, right: 1, bottom: 1, left: 1 }, legalSpans: ["4x3"] },
        bindings: [
          { recipeId: "open-house-daylight", assetIds: ["gallery-daylight"] },
          { recipeId: "open-house-plant-sway", assetIds: ["gallery-plant-left", "gallery-plant-right"] }
        ]
      }]
    }
  });
  const state = buildProofStates("open-house")[0];
  const markers = {
    shell: { interfaceVersion: "2", buildProfile: "qualification", buildInputHash: hashC },
    header: { proofClockInstant: "2026-08-31T16:00:00.000Z" },
    today: {
      activeModule: "today",
      layoutKind: "gallery-dashboard",
      connectionStateSet: "calendar:live,hue:live,news:live,photos:live,portfolio:live,spotify:live,tasks:live,weather:live",
      visibilityObservation: "single-viewport",
      maximumObservedScrollTop: 0,
      visibleRegions: ["hero", "now-next", "signals", "living"],
      maxSurfaceAlpha: 0.38,
      dockActions: ["Home", "Media", "Home controls", "Board", "Apps"],
      settingsReachable: true,
      mediaReady: true,
      oldHomeCardGridMounted: false,
      privacyMarkersMounted: false,
      externalLaunchCount: 0
    },
    stage: {
      visualTheme: "open-house",
      themeScheme: "day",
      assetsReady: "true",
      surfaceOwner: "stage",
      assetSet: `gallery-base:${hashB},gallery-daylight:${hashA},gallery-frame:${hashA},gallery-header:${hashC},gallery-plant-left:${hashB},gallery-plant-right:${hashC}`,
      surfaceAssetSet: `gallery-base:${hashB},gallery-daylight:${hashA},gallery-header:${hashC}`,
      scenePlanId: "scene-v1/open-house",
      sceneRecipeSet: openHouseRecipeSet,
      sceneMotion: "still",
      layoutFixture: "canonical",
      contentFixture: "today-proof-v1",
      proofClockFixture: "proof-clock-v1",
      sceneRuntimeMounted: true,
      transitionOwnerMounted: false
    }
  };

  it("derives expected asset and scene authority from manifest and composition", () => {
    expect(authority).toEqual({
      theme: "open-house",
      layoutKind: "gallery-dashboard",
      scenePlanId: "scene-v1/open-house",
      recipeSet: openHouseRecipeSet,
      assetSet: `gallery-base:${hashB},gallery-daylight:${hashA},gallery-frame:${hashA},gallery-header:${hashC},gallery-plant-left:${hashB},gallery-plant-right:${hashC}`,
      requiredSurfaceAssetSet: `gallery-base:${hashB},gallery-header:${hashC}`
    });
  });

  it("accepts only exact production-stage markers", () => {
    expect(authenticateQualificationMarkers({ markers, authority, state, fullBuildInputHash: hashC })).toEqual(markers);
  });

  it("rejects non-Today layout, connection, region, surface, dock, Settings, legacy-card, privacy, or launch evidence", () => {
    const mutations = [
      { ...markers.today, activeModule: "home" },
      { ...markers.today, layoutKind: "foundation" },
      { ...markers.today, connectionStateSet: "calendar:stale" },
      { ...markers.today, visibilityObservation: "dom-presence" },
      { ...markers.today, maximumObservedScrollTop: -1 },
      { ...markers.today, visibleRegions: ["hero", "signals", "living"] },
      { ...markers.today, maxSurfaceAlpha: 0.49 },
      { ...markers.today, dockActions: ["Home", "Media", "Home controls", "Board"] },
      { ...markers.today, dockActions: ["Home", "Media", "Today", "Board", "Apps"] },
      { ...markers.today, settingsReachable: false },
      { ...markers.today, mediaReady: false },
      { ...markers.today, oldHomeCardGridMounted: true },
      { ...markers.today, privacyMarkersMounted: true },
      { ...markers.today, externalLaunchCount: 1 }
    ];
    for (const today of mutations) {
      expect(() => authenticateQualificationMarkers({ markers: { ...markers, today }, authority, state, fullBuildInputHash: hashC })).toThrow(/Today|layout|connection|region|surface|dock|Settings|Home|privacy|launch/i);
    }
  });

  it("rejects self-asserted readiness, wrong assets, preview ownership, or a missing scene runtime", () => {
    for (const stage of [
      { ...markers.stage, assetsReady: "false" },
      { ...markers.stage, assetSet: `gallery-base:${hashB}` },
      { ...markers.stage, surfaceAssetSet: `gallery-base:${hashB}` },
      { ...markers.stage, surfaceAssetSet: `gallery-base:${hashB},gallery-header:${hashC},unknown:${hashA}` },
      { ...markers.stage, surfaceAssetSet: `gallery-base:${hashB},gallery-daylight:${hashB},gallery-header:${hashC}` },
      { ...markers.stage, surfaceOwner: "transition", transitionOwnerMounted: true },
      { ...markers.stage, sceneRuntimeMounted: false }
    ]) {
      expect(() => authenticateQualificationMarkers({ markers: { ...markers, stage }, authority, state, fullBuildInputHash: hashC })).toThrow(/qualification|asset|stage|scene/i);
    }
  });

  it("rejects malformed composition bindings before trusting the DOM", () => {
    expect(() => deriveExpectedThemeAuthority({
      theme: "open-house",
      manifest: { assets: [{ id: "gallery-base", themeId: "open-house", sha256: hashB }] },
      composition: { schemaVersion: 1, themes: [{ themeId: "open-house", scenePlanId: "scene-v1/open-house", layers: { basePlate: "missing", header: "gallery-base", frame: "gallery-base", midground: [], foreground: [] }, frame: {}, bindings: [] }] }
    })).toThrow(/composition/i);
  });

  it("rejects a missing or mis-sized production recipe before trusting the DOM", () => {
    const manifest = { assets: [
      { id: "gallery-base", themeId: "open-house", sha256: hashB },
      { id: "gallery-header", themeId: "open-house", sha256: hashC },
      { id: "gallery-frame", themeId: "open-house", sha256: hashA },
      { id: "gallery-daylight", themeId: "open-house", sha256: hashA },
      { id: "gallery-plant-left", themeId: "open-house", sha256: hashB },
      { id: "gallery-plant-right", themeId: "open-house", sha256: hashC }
    ] };
    const baseTheme = {
      themeId: "open-house", scenePlanId: "scene-v1/open-house",
      layers: { basePlate: "gallery-base", header: "gallery-header", frame: "gallery-frame", midground: ["gallery-daylight"], foreground: ["gallery-plant-left", "gallery-plant-right"] },
      frame: {},
      bindings: [
        { recipeId: "open-house-daylight", assetIds: ["gallery-daylight"] },
        { recipeId: "open-house-plant-sway", assetIds: ["gallery-plant-left", "gallery-plant-right"] }
      ]
    };
    expect(() => deriveExpectedThemeAuthority({ theme: "open-house", manifest, composition: { schemaVersion: 1, themes: [{ ...baseTheme, bindings: baseTheme.bindings.slice(0, 1) }] } })).toThrow(/complete production recipe set/i);
    expect(() => deriveExpectedThemeAuthority({ theme: "open-house", manifest, composition: { schemaVersion: 1, themes: [{ ...baseTheme, bindings: [{ ...baseTheme.bindings[0], assetIds: ["gallery-daylight", "gallery-plant-left"] }, baseTheme.bindings[1]] }] } })).toThrow(/production recipe authority/i);
  });
});

describe("capture proof byte authority", () => {
  it("uses one canonical claim for repeated live-surface instances and rejects conflicting hashes", async () => {
    const captureUi = await import("./capture-ui.mjs");
    expect(captureUi.canonicalizeSurfaceAssetClaims).toBeTypeOf("function");
    expect(captureUi.canonicalizeSurfaceAssetClaims([
      { id: "gallery-frame", sha256: hashA },
      { id: "gallery-base", sha256: hashB },
      { id: "gallery-frame", sha256: hashA }
    ])).toBe(`gallery-base:${hashB},gallery-frame:${hashA}`);
    expect(() => captureUi.canonicalizeSurfaceAssetClaims([
      { id: "gallery-frame", sha256: hashA },
      { id: "gallery-frame", sha256: hashB }
    ])).toThrow(/disagree/i);
  });

  it("rejects approved-reference bytes that differ from the frozen theme hash before embedding", async () => {
    const captureUi = await import("./capture-ui.mjs");
    expect(captureUi.readVerifiedReferenceBytes).toBeTypeOf("function");
    const directory = await mkdtemp(join(tmpdir(), "walltouch-reference-bytes-"));
    const reference = join(directory, "reference.png");
    try {
      await writeFile(reference, "changed-reference");
      await expect(captureUi.readVerifiedReferenceBytes({
        reference,
        expectedSha256: createHash("sha256").update("approved-reference").digest("hex")
      })).rejects.toThrow(/frozen|reference|SHA-256/i);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("rejects raw frame and frames.json replacement after capture cleanup and before comparison composition", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-capture-reauth-"));
    const options = parseCaptureArgs(gallery);
    const runDirectory = join(projectRoot, "artifacts", "theme-capture", "nonce-reauth");
    let rawFrame;
    let composed = 0;
    try {
      await expect(runQualificationCapture(options, {
        projectRoot,
        createNonce: () => "nonce-reauth",
        loadBuild: async () => ({ outputDirectory: join(projectRoot, "dist-qualification"), manifest: validManifest }),
        verifyBuildAfterCapture: acceptPostCaptureVerification,
        loadAuthority: async () => ({ theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}` }),
        startServer: async () => ({
          origin: "http://127.0.0.1:43123",
          close: async () => {
            const replacement = "tampered-after-capture";
            await writeFile(rawFrame, replacement);
            await writeFile(join(dirname(rawFrame), "frames.json"), `${JSON.stringify({ frames: [{ file: "frame.png", pngSha256: createHash("sha256").update(replacement).digest("hex") }] }, null, 2)}\n`);
          }
        }),
        launchBrowser: async () => ({ close: async () => undefined }),
        captureMatrix: async ({ directory }) => {
          rawFrame = join(directory, "frame.png");
          await writeFile(rawFrame, "authenticated-frame");
          return [{ file: "frame.png", pngSha256: createHash("sha256").update("authenticated-frame").digest("hex") }];
        },
        composeComparison: async () => { composed += 1; }
      })).rejects.toThrow(/raw frame|SHA-256|capture/i);
      expect(composed).toBe(0);
      await expect(access(runDirectory)).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("bounds the authority read buffer even if the opened JSON grows", async () => {
    const captureUi = await import("./capture-ui.mjs");
    expect(captureUi.readBoundedJson).toBeTypeOf("function");
    const readBuffers = [];
    const file = {
      read: async (buffer) => {
        readBuffers.push(buffer.byteLength);
        return { bytesRead: buffer.byteLength, buffer };
      },
      close: async () => undefined
    };
    await expect(captureUi.readBoundedJson("C:/authority.json", {
      maxBytes: 1024,
      openFile: async () => file
    })).rejects.toThrow(/exceeds/i);
    expect(readBuffers).toEqual([1025]);
  });
});

describe("runCaptureLifecycle", () => {
  it("retains complete raw frames and records after success while closing resources", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-capture-lifecycle-"));
    const runDirectory = join(projectRoot, "artifacts", "theme-capture", "proof-run");
    let serverClosed = 0;
    let browserClosed = 0;
    try {
      const result = await runCaptureLifecycle({ projectRoot, runDirectory }, {
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => { serverClosed += 1; } }),
        launchBrowser: async () => ({ close: async () => { browserClosed += 1; } }),
        capture: async ({ directory }) => {
          await writeFile(join(directory, "frame.png"), "png");
          return [{ file: "frame.png", sha256: hashA }];
        }
      });

      expect(result.records).toHaveLength(1);
      expect(JSON.parse(await readFile(join(runDirectory, "frames.json"), "utf8"))).toEqual({ frames: result.records });
      await expect(access(join(runDirectory, "frame.png"))).resolves.toBeUndefined();
      expect(serverClosed).toBe(1);
      expect(browserClosed).toBe(1);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("removes only the incomplete nonce directory on failure and closes resources", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-capture-lifecycle-"));
    const parent = join(projectRoot, "artifacts", "theme-capture");
    const runDirectory = join(parent, "failed-run");
    let serverClosed = 0;
    let browserClosed = 0;
    try {
      await expect(runCaptureLifecycle({ projectRoot, runDirectory }, {
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => { serverClosed += 1; } }),
        launchBrowser: async () => ({ close: async () => { browserClosed += 1; } }),
        capture: async ({ directory }) => {
          await writeFile(join(directory, "partial.png"), "partial");
          throw new Error("qualification markers missing");
        }
      })).rejects.toThrow(/markers missing/);
      await expect(access(runDirectory)).rejects.toMatchObject({ code: "ENOENT" });
      await expect(access(parent)).resolves.toBeUndefined();
      expect(serverClosed).toBe(1);
      expect(browserClosed).toBe(1);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("preserves completed raw evidence when resource cleanup fails", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-capture-cleanup-"));
    const runDirectory = join(projectRoot, "artifacts", "theme-capture", "cleanup-failed");
    try {
      await expect(runCaptureLifecycle({ projectRoot, runDirectory }, {
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => { throw new Error("server close failed"); } }),
        launchBrowser: async () => ({ close: async () => undefined }),
        capture: async ({ directory }) => {
          await writeFile(join(directory, "frame.png"), "complete-frame");
          return [{ file: "frame.png", pngSha256: createHash("sha256").update("complete-frame").digest("hex") }];
        }
      })).rejects.toThrow(/cleanup failed/i);
      await expect(access(join(runDirectory, "frame.png"))).resolves.toBeUndefined();
      await expect(access(join(runDirectory, "frames.json"))).resolves.toBeUndefined();
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("rejects an existing or out-of-scope run directory before starting resources", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-capture-lifecycle-"));
    try {
      const existing = join(projectRoot, "artifacts", "theme-capture", "existing");
      await import("node:fs/promises").then(({ mkdir }) => mkdir(existing, { recursive: true }));
      const deps = {
        startServer: async () => { throw new Error("must not start"); },
        launchBrowser: async () => { throw new Error("must not launch"); },
        capture: async () => []
      };
      await expect(runCaptureLifecycle({ projectRoot, runDirectory: existing }, deps)).rejects.toThrow(/new nonce/i);
      await expect(runCaptureLifecycle({ projectRoot, runDirectory: join(projectRoot, "outside") }, deps)).rejects.toThrow(/run directory/i);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});

describe("captureQualificationMatrix", () => {
  it.each(["document", "shell", "today"])("rejects positive %s overflow through the real browser capture path", async (positiveOverflow) => {
    const directory = await mkdtemp(join(tmpdir(), `walltouch-real-${positiveOverflow}-overflow-`));
    const state = buildProofStates("open-house")[0];
    try {
      await withRealEdgeCapturePage(browserQualificationHtml({ positiveOverflow }), async (browser) => {
        await expect(captureQualificationMatrix({
          browser,
          origin: "http://qualification.invalid",
          directory,
          states: [state],
          authority: { theme: "open-house", layoutKind: "gallery-dashboard", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}`, requiredSurfaceAssetSet: `gallery-base:${hashB}` },
          buildManifest: { fullBuildInputHash: hashC, bundleSha256: hashA }
        })).rejects.toThrow(new RegExp(`${positiveOverflow}OverflowY`, "i"));
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 30_000);

  it("rejects Today regions and dock actions that remain outside the real captured viewport", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-real-viewport-"));
    const state = buildProofStates("open-house")[0];
    try {
      await withRealEdgeCapturePage(browserQualificationHtml({ permanentlyOffViewport: true }), async (browser) => {
        await expect(captureQualificationMatrix({
          browser,
          origin: "http://qualification.invalid",
          directory,
          states: [state],
          authority: { theme: "open-house", layoutKind: "gallery-dashboard", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}`, requiredSurfaceAssetSet: `gallery-base:${hashB}` },
          buildManifest: { fullBuildInputHash: hashC, bundleSha256: hashA }
        })).rejects.toThrow(/visible-region|dock/i);
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("records complete Today reading and action order only after single-viewport observation", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-real-scroll-"));
    const state = buildProofStates("open-house")[0];
    try {
      await withRealEdgeCapturePage(browserQualificationHtml(), async (browser) => {
        const records = await captureQualificationMatrix({
          browser,
          origin: "http://qualification.invalid",
          directory,
          states: [state],
          authority: { theme: "open-house", layoutKind: "gallery-dashboard", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}`, requiredSurfaceAssetSet: `gallery-base:${hashB}` },
          buildManifest: { fullBuildInputHash: hashC, bundleSha256: hashA }
        });
        expect(records[0]).toMatchObject({
          visibilityObservation: "single-viewport",
          visibleTodayRegions: ["hero", "now-next", "signals", "living"],
          dockActions: ["Home", "Media", "Home controls", "Board", "Apps"],
          settingsReachable: true,
          mediaReady: true
        });
        expect(records[0].maximumObservedScrollTop).toBe(0);
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("rejects a rendered Today image that is complete but not decoded", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-real-media-"));
    const state = buildProofStates("open-house")[0];
    try {
      await withRealEdgeCapturePage(browserQualificationHtml({ brokenImage: true }), async (browser) => {
        await expect(captureQualificationMatrix({
          browser,
          origin: "http://qualification.invalid",
          directory,
          states: [state],
          authority: { theme: "open-house", layoutKind: "gallery-dashboard", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}`, requiredSurfaceAssetSet: `gallery-base:${hashB}` },
          buildManifest: { fullBuildInputHash: hashC, bundleSha256: hashA }
        })).rejects.toThrow(/media|decoded|image/i);
      });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }, 15_000);

  it("accepts only a structurally valid PNG with an exact native 1440 by 2560 IHDR", async () => {
    const native = await sharp({ create: { width: 1440, height: 2560, channels: 4, background: "#123456" } }).png().toBuffer();
    expect(readPngDimensions(native)).toEqual({ width: 1440, height: 2560 });
    const small = await sharp({ create: { width: 8, height: 12, channels: 4, background: "#123456" } }).png().toBuffer();
    expect(readPngDimensions(small)).toEqual({ width: 8, height: 12 });
    const tampered = Buffer.from(native);
    tampered[29] ^= 0xff;
    expect(() => readPngDimensions(tampered)).toThrow(/PNG|CRC|IHDR/i);
    expect(() => readPngDimensions(Buffer.from("not-a-png"))).toThrow(/PNG/i);
  });

  it("rejects a visible header clock that escaped the fixed proof instant", () => {
    const state = buildProofStates("open-house")[0];
    const markers = exactMarkers(state);
    const authority = { theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}` };
    expect(() => authenticateQualificationMarkers({
      markers: { ...markers, header: { proofClockInstant: "2026-09-01T12:24:00.000Z" } },
      authority,
      state,
      fullBuildInputHash: hashC
    })).toThrow(/clock|fixture|qualification/i);
  });

  it("applies the controller state, authenticates markers, and records the exact frame environment", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-matrix-"));
    const state = buildProofStates("open-house")[0];
    const contexts = [];
    const nativePng = await sharp({ create: { width: 1440, height: 2560, channels: 4, background: "#123456" } }).png().toBuffer();
    try {
      const browser = {
        newContext: async (options) => {
          const context = { options, closed: false };
          contexts.push(context);
          return {
            newPage: async () => ({
              goto: async (url) => { expect(url).toBe("http://127.0.0.1:43123/shell.html"); },
              evaluate: async (_reader, appliedState) => {
                expect(appliedState).toEqual({
                  theme: state.theme,
                  scheme: state.scheme,
                  motion: state.motion,
                  scale: state.scale,
                  textScale: state.textScale,
                  view: state.view,
                  layoutFixture: state.layoutFixture,
                  contentFixture: state.contentFixture,
                  proofClockFixture: state.proofClockFixture,
                  phaseMs: state.phaseMs
                });
                return exactMarkers(state);
              },
              screenshot: async ({ path }) => { await writeFile(path, nativePng); }
            }),
            close: async () => { context.closed = true; }
          };
        }
      };
      const records = await captureQualificationMatrix({
        browser,
        origin: "http://127.0.0.1:43123",
        directory,
        states: [state],
        authority: { theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}`, requiredSurfaceAssetSet: `gallery-base:${hashB}` },
        buildManifest: { fullBuildInputHash: hashC, bundleSha256: hashA }
      });

      expect(records).toHaveLength(1);
      expect(records[0]).toMatchObject({
        theme: "open-house",
        scheme: "day",
        layoutFixture: "canonical",
        contentFixture: "today-proof-v1",
        proofClockFixture: "proof-clock-v1",
        proofClockInstant: "2026-08-31T16:00:00.000Z",
        locale: "en-US",
        timezone: "America/New_York",
        fullBuildInputHash: hashC,
        bundleSha256: hashA,
        cssViewport: { width: 1440, height: 2560 },
        physicalDimensions: { width: 1440, height: 2560 },
        dpr: 1
      });
      expect(records[0].pngSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(contexts[0].options).not.toHaveProperty("bypassCSP");
      expect(contexts[0].closed).toBe(true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it.each(["navigation", "controller", "screenshot"])("aborts %s under the shared capture deadline and closes its context", async (blockedOperation) => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-capture-deadline-"));
    const options = parseCaptureArgs(gallery);
    let contextClosed = 0;
    let browserClosed = 0;
    let serverClosed = 0;
    const never = new Promise(() => undefined);
    try {
      await expect(runQualificationCapture(options, {
        projectRoot,
        captureDeadlineMs: 1_000,
        createNonce: () => `deadline-${blockedOperation}`,
        loadBuild: async () => ({ outputDirectory: join(projectRoot, "dist-qualification"), manifest: validManifest }),
        verifyBuildAfterCapture: acceptPostCaptureVerification,
        loadAuthority: async () => ({ theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}`, requiredSurfaceAssetSet: `gallery-base:${hashB}` }),
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => { serverClosed += 1; } }),
        launchBrowser: async () => ({
          newContext: async () => ({
            newPage: async () => ({
              goto: async () => blockedOperation === "navigation" ? never : undefined,
              evaluate: async () => blockedOperation === "controller" ? never : exactMarkers(buildProofStates("open-house")[0]),
              screenshot: async ({ path }) => blockedOperation === "screenshot" ? never : writeFile(path, "frame")
            }),
            close: async () => { contextClosed += 1; }
          }),
          close: async () => { browserClosed += 1; }
        })
      })).rejects.toThrow(/deadline|aborted/i);
      expect(contextClosed).toBe(1);
      expect(browserClosed).toBe(1);
      expect(serverClosed).toBe(1);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("keeps the outer deadline active through comparison composition", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-comparison-deadline-"));
    const options = parseCaptureArgs(gallery);
    const never = new Promise(() => undefined);
    try {
      await expect(runQualificationCapture(options, {
        projectRoot,
        captureDeadlineMs: 75,
        createNonce: () => "deadline-comparison",
        loadBuild: async () => ({ outputDirectory: join(projectRoot, "dist-qualification"), manifest: validManifest }),
        verifyBuildAfterCapture: acceptPostCaptureVerification,
        loadAuthority: async () => ({ theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}` }),
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => undefined }),
        launchBrowser: async () => ({ close: async () => undefined }),
        captureMatrix: async ({ directory }) => {
          return [await writeVerifiedFramePair(directory)];
        },
        composeComparison: async () => never
      })).rejects.toThrow(/deadline|aborted/i);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("rejects a frame before screenshot when production markers do not authenticate", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-matrix-"));
    const state = buildProofStates("open-house")[0];
    let screenshotCount = 0;
    let contextClosed = false;
    try {
      const browser = {
        newContext: async () => ({
          newPage: async () => ({
            goto: async () => undefined,
            evaluate: async () => ({ ...exactMarkers(state), stage: { ...exactMarkers(state).stage, surfaceOwner: "transition" } }),
            screenshot: async () => { screenshotCount += 1; }
          }),
          close: async () => { contextClosed = true; }
        })
      };
      await expect(captureQualificationMatrix({
        browser,
        origin: "http://127.0.0.1:43123",
        directory,
        states: [state],
        authority: { theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}`, requiredSurfaceAssetSet: `gallery-base:${hashB}` },
        buildManifest: { fullBuildInputHash: hashC, bundleSha256: hashA }
      })).rejects.toThrow(/stage marker/i);
      expect(screenshotCount).toBe(0);
      expect(contextClosed).toBe(true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("runQualificationCapture", () => {
  it("does not require a comparison file when raw proof mode consumes verified frames in memory", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-qualified-raw-proof-"));
    const options = parseCaptureArgs([
      "--theme", "open-house",
      "--reference", "docs/theme-art/references/approved-gallery-home-dashboard.jpg",
      "--output", "artifacts/theme-capture/raw-proof/open-house.png"
    ]);
    try {
      const result = await runQualificationCapture(options, {
        projectRoot,
        loadBuild: async () => ({ outputDirectory: join(projectRoot, "dist-qualification"), manifest: validManifest }),
        verifyBuildAfterCapture: acceptPostCaptureVerification,
        loadAuthority: async () => ({ theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}` }),
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => undefined }),
        launchBrowser: async () => ({ close: async () => undefined }),
        captureMatrix: async ({ directory }) => [await writeVerifiedFramePair(directory)],
        composeComparison: async ({ frames }) => { expect(frames).toHaveLength(1); }
      });
      expect(result.runDirectory).toBe(join(projectRoot, "artifacts", "theme-capture", "raw-proof"));
      expect(result).not.toHaveProperty("retainedComparison");
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("re-verifies the exact bundle and source after capture before composing a tracked comparison", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-qualified-post-capture-"));
    const options = parseCaptureArgs(gallery);
    const fixture = await writeHardenedQualificationFixture(projectRoot);
    const output = join(projectRoot, options.output);
    let composed = 0;
    try {
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, "previous-canonical-comparison");
      await expect(runQualificationCapture(options, {
        projectRoot,
        createNonce: () => "nonce-post-capture",
        createCurrentIdentity: () => fixture.identity,
        loadBuild: (root) => loadQualificationBuild(root, { createCurrentIdentity: () => fixture.identity }),
        loadAuthority: async () => ({ theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}` }),
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => undefined }),
        launchBrowser: async () => ({ close: async () => undefined }),
        captureMatrix: async ({ directory }) => {
          const record = await writeVerifiedFramePair(directory);
          await writeFile(fixture.bundlePath, "mutated after the bundle was loaded and captured");
          return [record];
        },
        composeComparison: async () => { composed += 1; }
      })).rejects.toThrow(/bundle|hash|pre-launch/i);
      expect(composed).toBe(0);
      expect(await readFile(output, "utf8")).toBe("previous-canonical-comparison");
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("accepts an explicit code-owned state builder for a dedicated proof collection", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-qualified-custom-states-"));
    const options = parseCaptureArgs(gallery);
    const customStates = [buildProofStates("open-house")[0]];
    try {
      await runQualificationCapture(options, {
        projectRoot,
        createNonce: () => "nonce-custom-states",
        buildStates: (theme) => {
          expect(theme).toBe("open-house");
          return customStates;
        },
        loadBuild: async () => ({ outputDirectory: join(projectRoot, "dist-qualification"), manifest: validManifest }),
        verifyBuildAfterCapture: acceptPostCaptureVerification,
        loadAuthority: async () => ({ theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}` }),
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => undefined }),
        launchBrowser: async () => ({ close: async () => undefined }),
        captureMatrix: async ({ directory, states }) => {
          expect(states).toBe(customStates);
          return [await writeVerifiedFramePair(directory)];
        },
        composeComparison: async ({ output }) => {
          await mkdir(dirname(output), { recursive: true });
          await writeFile(output, "comparison");
        }
      });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("captures a retained 150 percent raw Edge frame and normalizes only its bottom row", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-matrix-150-"));
    const state = buildProofStates("open-house").find((candidate) => candidate.scale === "150" && candidate.textScale === "100");
    const rawPng = await sharp({ create: { width: 1440, height: 2561, channels: 4, background: "#234567" } }).png().toBuffer();
    let contextOptions;
    let screenshotOptions;
    try {
      const browser = {
        newContext: async (options) => {
          contextOptions = options;
          return {
            newPage: async () => ({
              goto: async () => undefined,
              evaluate: async () => exactMarkers(state),
              screenshot: async (options) => { screenshotOptions = options; await writeFile(options.path, rawPng); }
            }),
            close: async () => undefined
          };
        }
      };
      const records = await captureQualificationMatrix({
        browser,
        origin: "http://127.0.0.1:43123",
        directory,
        states: [state],
        authority: { theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}`, requiredSurfaceAssetSet: `gallery-base:${hashB}` },
        buildManifest: { fullBuildInputHash: hashC, bundleSha256: hashA }
      });
      expect(contextOptions).toMatchObject({ viewport: { width: 960, height: 1707 }, deviceScaleFactor: 1.5 });
      expect(screenshotOptions).toEqual({
        path: join(directory, records[0].rawFile),
        clip: { x: 0, y: 0, width: 960, height: 1707 },
        captureBeyondViewport: false
      });
      expect(records[0]).toMatchObject({
        cssViewport: { width: 960, height: 1707 },
        screenshotClip: { x: 0, y: 0, width: 960, height: 1707 },
        rawPhysicalDimensions: { width: 1440, height: 2561 },
        physicalDimensions: { width: 1440, height: 2560 },
        normalization: {
          method: "crop-bottom-row",
          crop: { left: 0, top: 0, width: 1440, height: 2560 },
          removedBottomRows: 1,
          resampled: false
        },
        dpr: 1.5
      });
      expect(records[0].rawPngSha256).toBe(createHash("sha256").update(rawPng).digest("hex"));
      expect(readPngDimensions(await readFile(join(directory, records[0].rawFile)))).toEqual({ width: 1440, height: 2561 });
      expect(readPngDimensions(await readFile(join(directory, records[0].file)))).toEqual({ width: 1440, height: 2560 });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("runs the verified qualification pipeline and retains its nonce evidence", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-qualified-run-"));
    const options = parseCaptureArgs(gallery);
    try {
      const result = await runQualificationCapture(options, {
        projectRoot,
        createNonce: () => "nonce-one",
        loadBuild: async () => ({ outputDirectory: join(projectRoot, "dist-qualification"), manifest: validManifest }),
        verifyBuildAfterCapture: acceptPostCaptureVerification,
        loadAuthority: async () => ({ theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}` }),
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => undefined }),
        launchBrowser: async () => ({ close: async () => undefined }),
        captureMatrix: async ({ directory }) => {
          return [await writeVerifiedFramePair(directory)];
        },
        composeComparison: async ({ output, referenceSha256 }) => {
          expect(referenceSha256).toBe("1d84bf60b534d02e3672290a62fdcc9ac5535b168d43065d7cdd681a565c339f");
          await mkdir(join(projectRoot, "docs", "theme-art", "reviews", "open-house"), { recursive: true });
          await writeFile(output, "comparison");
        }
      });
      expect(result.output.replaceAll("\\", "/")).toBe(`${projectRoot.replaceAll("\\", "/")}/docs/theme-art/reviews/open-house/comparison.png`);
      expect(JSON.parse(await readFile(join(result.runDirectory, "frames.json"), "utf8")).frames).toHaveLength(1);
      expect(await readFile(join(result.runDirectory, "comparison.png"), "utf8")).toBe("comparison");
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("rejects a changed frozen reference before default comparison can embed it", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-qualified-reference-"));
    const options = parseCaptureArgs(gallery);
    const runDirectory = join(projectRoot, "artifacts", "theme-capture", "nonce-reference");
    try {
      await mkdir(join(projectRoot, "docs", "theme-art", "references"), { recursive: true });
      await writeFile(join(projectRoot, options.reference), "tampered approved reference");
      await expect(runQualificationCapture(options, {
        projectRoot,
        createNonce: () => "nonce-reference",
        loadBuild: async () => ({ outputDirectory: join(projectRoot, "dist-qualification"), manifest: validManifest }),
        verifyBuildAfterCapture: acceptPostCaptureVerification,
        loadAuthority: async () => ({ theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}` }),
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => undefined }),
        launchBrowser: async () => ({ close: async () => undefined }),
        captureMatrix: async ({ directory }) => { await writeFile(join(directory, "frame.png"), "png"); return []; }
      })).rejects.toThrow(/frozen|reference|SHA-256/i);
      await expect(access(runDirectory)).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("removes the nonce evidence when final comparison creation fails", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-qualified-run-"));
    const options = parseCaptureArgs(gallery);
    const runDirectory = join(projectRoot, "artifacts", "theme-capture", "nonce-fail");
    try {
      await expect(runQualificationCapture(options, {
        projectRoot,
        createNonce: () => "nonce-fail",
        loadBuild: async () => ({ outputDirectory: join(projectRoot, "dist-qualification"), manifest: validManifest }),
        verifyBuildAfterCapture: acceptPostCaptureVerification,
        loadAuthority: async () => ({ theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}` }),
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => undefined }),
        launchBrowser: async () => ({ close: async () => undefined }),
        captureMatrix: async ({ directory }) => { await writeFile(join(directory, "frame.png"), "png"); return []; },
        composeComparison: async () => { throw new Error("comparison failed"); }
      })).rejects.toThrow(/comparison failed/);
      await expect(access(runDirectory)).rejects.toMatchObject({ code: "ENOENT" });
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("does not publish a tracked comparison and retains evidence when capture cleanup fails", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-qualified-cleanup-"));
    const options = parseCaptureArgs(gallery);
    const runDirectory = join(projectRoot, "artifacts", "theme-capture", "nonce-cleanup");
    const output = join(projectRoot, options.output);
    let composed = 0;
    try {
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, "previous-comparison");
      await expect(runQualificationCapture(options, {
        projectRoot,
        createNonce: () => "nonce-cleanup",
        loadBuild: async () => ({ outputDirectory: join(projectRoot, "dist-qualification"), manifest: validManifest }),
        verifyBuildAfterCapture: acceptPostCaptureVerification,
        loadAuthority: async () => ({ theme: "open-house", scenePlanId: "scene-v1/open-house", recipeSet: openHouseRecipeSet, assetSet: `gallery-base:${hashB}` }),
        startServer: async () => ({ origin: "http://127.0.0.1:43123", close: async () => { throw new Error("server cleanup failed"); } }),
        launchBrowser: async () => ({ close: async () => undefined }),
        captureMatrix: async ({ directory }) => {
          await writeFile(join(directory, "frame.png"), "complete-frame");
          return [{ file: "frame.png", pngSha256: createHash("sha256").update("complete-frame").digest("hex") }];
        },
        composeComparison: async () => { composed += 1; }
      })).rejects.toThrow(/cleanup failed/i);
      expect(composed).toBe(0);
      expect(await readFile(output, "utf8")).toBe("previous-comparison");
      await expect(access(join(runDirectory, "frame.png"))).resolves.toBeUndefined();
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });
});

function exactMarkers(state) {
  return {
    shell: { interfaceVersion: "2", buildProfile: "qualification", buildInputHash: hashC },
    header: { proofClockInstant: "2026-08-31T16:00:00.000Z" },
    today: {
      activeModule: "today",
      layoutKind: "gallery-dashboard",
      connectionStateSet: "calendar:live,hue:live,news:live,photos:live,portfolio:live,spotify:live,tasks:live,weather:live",
      visibilityObservation: "single-viewport",
      maximumObservedScrollTop: 0,
      visibleRegions: ["hero", "now-next", "signals", "living"],
      maxSurfaceAlpha: 0.38,
      dockActions: ["Home", "Media", "Home controls", "Board", "Apps"],
      settingsReachable: true,
      mediaReady: true,
      oldHomeCardGridMounted: false,
      privacyMarkersMounted: false,
      externalLaunchCount: 0
    },
    stage: {
      visualTheme: state.theme,
      themeScheme: state.scheme,
      assetsReady: "true",
      surfaceOwner: "stage",
      assetSet: `gallery-base:${hashB}`,
      surfaceAssetSet: `gallery-base:${hashB}`,
      scenePlanId: `scene-v1/${state.theme}`,
      sceneRecipeSet: openHouseRecipeSet,
      sceneMotion: state.motion,
      layoutFixture: state.layoutFixture,
      contentFixture: state.contentFixture,
      proofClockFixture: state.proofClockFixture,
      sceneRuntimeMounted: true,
      transitionOwnerMounted: false
    }
  };
}
