import { spawnSync } from "node:child_process";
import { rm } from "node:fs/promises";
import { resolve } from "node:path";
import { assertBuildProfile, createBuildIdentity, writeBuildManifest } from "./buildIdentity.mjs";
import { buildPreloadBundles } from "./build-preload-bundles.mjs";
import { validateBuiltRendererCsp } from "./validate-renderer-csp.mjs";
import { validateReleaseQualificationIsolation } from "./validate-qualification-isolation.mjs";

const projectRoot = resolve(import.meta.dirname, "..");
const profile = assertBuildProfile(process.argv[2] ?? "legacy");
const extraArguments = process.argv.slice(3);
const deferredUnsignedDevelopmentReview = profile === "release" &&
  extraArguments.length === 2 &&
  extraArguments[0] === "--proof-review-policy" &&
  extraArguments[1] === "defer";
if (extraArguments.length > 0 && !deferredUnsignedDevelopmentReview) {
  throw new Error("Only the explicit unsigned-development release may defer proof review.");
}
const outputDirectory = resolve(projectRoot, outputDirectoryName(profile));
const identity = createBuildIdentity(projectRoot, profile);

for (const validator of ["validate-tv-cast.mjs", "validate-display-watch-package.mjs", "validate-audio-assets.mjs", "validate-theme-assets.mjs"]) {
  const validatorArguments = validator === "validate-theme-assets.mjs" && (profile === "qualification" || deferredUnsignedDevelopmentReview)
    ? ["--proof-review-policy", "defer"]
    : [];
  const validation = spawnSync(process.execPath, [resolve(projectRoot, "scripts", validator), ...validatorArguments], {
    cwd: projectRoot,
    stdio: "inherit"
  });
  if (validation.status !== 0) process.exit(validation.status ?? 1);
}

await rm(outputDirectory, { force: true, recursive: true });

const electronVite = resolve(projectRoot, "node_modules", "electron-vite", "bin", "electron-vite.js");
const build = spawnSync(process.execPath, [electronVite, "build"], {
  cwd: projectRoot,
  env: {
    ...process.env,
    WALLTOUCH_BUILD_PROFILE: profile,
    WALLTOUCH_BUILD_OUTPUT_DIR: outputDirectory,
    WALLTOUCH_BUILD_IDENTITY: JSON.stringify(identity)
  },
  stdio: "inherit"
});

if (build.status !== 0) process.exit(build.status ?? 1);

await buildPreloadBundles(projectRoot, outputDirectory, identity);
await validateBuiltRendererCsp(outputDirectory);
if (profile === "release") await validateReleaseQualificationIsolation(outputDirectory);
const manifest = await writeBuildManifest(outputDirectory, identity);
console.log(`Build manifest: ${resolve(outputDirectory, "build-manifest.json")}`);
console.log(`Bundle SHA-256: ${manifest.bundleSha256}`);

function outputDirectoryName(buildProfile) {
  if (buildProfile === "qualification") return "dist-qualification";
  if (buildProfile === "release") return "dist-release";
  return "out";
}
