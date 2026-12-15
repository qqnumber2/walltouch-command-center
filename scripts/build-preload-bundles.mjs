import { readFile, readdir, rm, mkdir } from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { build } from "esbuild";
import { assertBuildProfile } from "./buildIdentity.mjs";

const expectedOutputDirectories = new Set(["out", "dist-qualification", "dist-release"]);

export async function buildPreloadBundles(projectRoot, outputDirectory, identity) {
  const root = resolve(projectRoot);
  const outputRoot = resolve(outputDirectory);
  const profile = assertBuildProfile(identity?.profile);
  if (!expectedOutputDirectories.has(basename(outputRoot))) {
    throw new Error(`Refusing to replace preloads in an unexpected output directory: ${outputRoot}`);
  }

  const preloadDirectory = resolve(outputRoot, "preload");
  const relativePreloadDirectory = relative(outputRoot, preloadDirectory);
  if (relativePreloadDirectory !== "preload" || relativePreloadDirectory.startsWith(`..${sep}`)) {
    throw new Error("The preload output directory escaped the build output root.");
  }

  await rm(preloadDirectory, { recursive: true, force: true });
  await mkdir(preloadDirectory, { recursive: true });

  const entries = {
    shell: resolve(root, "src", "preload", "shell.ts"),
    dock: resolve(root, "src", "preload", "dock.ts"),
    audio: resolve(root, "src", "preload", "audio.ts"),
    ...(profile === "qualification" ? { qualification: resolve(root, "src", "preload", "qualification.ts") } : {})
  };

  const define = {
    __WALLTOUCH_BUILD_PROFILE__: JSON.stringify(identity.profile),
    __WALLTOUCH_GIT_COMMIT__: JSON.stringify(identity.gitCommit),
    __WALLTOUCH_DIRTY_PATCH_HASH__: JSON.stringify(identity.dirtyPatchHash),
    __WALLTOUCH_COMMON_SOURCE_INPUT_HASH__: JSON.stringify(identity.commonSourceInputHash),
    __WALLTOUCH_FULL_BUILD_INPUT_HASH__: JSON.stringify(identity.fullBuildInputHash)
  };

  for (const [name, entryPoint] of Object.entries(entries)) {
    await build({
      entryPoints: [entryPoint],
      outfile: join(preloadDirectory, `${name}.cjs`),
      bundle: true,
      platform: "node",
      format: "cjs",
      target: "node22",
      external: ["electron"],
      define,
      legalComments: "none",
      minify: false,
      sourcemap: false,
      logLevel: "silent"
    });
  }

  await verifySandboxedPreloadBundles(preloadDirectory, Object.keys(entries));
}

async function verifySandboxedPreloadBundles(preloadDirectory, expectedNames) {
  const files = (await readdir(preloadDirectory)).sort();
  const expectedFiles = expectedNames.map((name) => `${name}.cjs`).sort();
  if (JSON.stringify(files) !== JSON.stringify(expectedFiles)) {
    throw new Error(`Sandboxed preload output is not self-contained: ${files.join(", ")}`);
  }

  for (const file of files) {
    const source = await readFile(join(preloadDirectory, file), "utf8");
    if (!source.includes('require("electron")')) {
      throw new Error(`Sandboxed preload ${file} does not use the supported Electron CommonJS bridge.`);
    }
    if (/^\s*(?:import|export)\s/mu.test(source)) {
      throw new Error(`Sandboxed preload ${file} still contains ESM syntax.`);
    }
    const unsupportedRequires = [...source.matchAll(/\brequire\((['"])([^'"]+)\1\)/gu)]
      .map((match) => match[2])
      .filter((request) => request !== "electron");
    if (unsupportedRequires.length > 0) {
      throw new Error(`Sandboxed preload ${file} contains unsupported runtime imports: ${[...new Set(unsupportedRequires)].join(", ")}`);
    }
  }
}
