import { resolve } from "node:path";
import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error Build identity is Node-only and intentionally has no renderer declaration.
import { assertBuildProfile, createBuildIdentity } from "./scripts/buildIdentity.mjs";

const projectRoot = resolve(".");
const profile = assertBuildProfile(process.env.WALLTOUCH_BUILD_PROFILE ?? "legacy");
const outputDirectory = resolve(process.env.WALLTOUCH_BUILD_OUTPUT_DIR ?? defaultOutputDirectory(profile));
const identity = readInjectedIdentity() ?? createBuildIdentity(projectRoot, profile);

if (identity.profile !== profile) throw new Error("The injected build identity profile does not match the compile-time profile.");

const define = {
  __WALLTOUCH_BUILD_PROFILE__: JSON.stringify(identity.profile),
  __WALLTOUCH_GIT_COMMIT__: JSON.stringify(identity.gitCommit),
  __WALLTOUCH_DIRTY_PATCH_HASH__: JSON.stringify(identity.dirtyPatchHash),
  __WALLTOUCH_COMMON_SOURCE_INPUT_HASH__: JSON.stringify(identity.commonSourceInputHash),
  __WALLTOUCH_FULL_BUILD_INPUT_HASH__: JSON.stringify(identity.fullBuildInputHash)
};

export default defineConfig({
  main: {
    define: {
      ...define,
      // ws's optional native addons are not shipped. Vite substitutes empty
      // modules for them, which defeats ws's try/catch fallback and makes TV
      // command masking throw. Select its built-in transport at compile time.
      "process.env.WS_NO_BUFFER_UTIL": JSON.stringify("1"),
      "process.env.WS_NO_UTF_8_VALIDATE": JSON.stringify("1")
    },
    resolve: {
      alias: profile === "release" ? [{
        find: /^\.\/qualificationRuntimeFacade$/,
        replacement: resolve("src/main/qualificationRuntimeFacade.release.ts")
      }, {
        find: /^\.\/qualificationRuntimeHost$/,
        replacement: resolve("src/main/qualificationRuntimeHost.release.ts")
      }] : []
    },
    build: {
      outDir: resolve(outputDirectory, "main"),
      externalizeDeps: {
        exclude: ["ws", "@modelcontextprotocol/sdk", "fast-xml-parser", "write-file-atomic", "zod"]
      },
      rollupOptions: {
        output: {
          banner: [
            'import { fileURLToPath as __walltouchFileURLToPath } from "node:url";',
            'import { dirname as __walltouchPathDirname } from "node:path";',
            "const __filename = __walltouchFileURLToPath(import.meta.url);",
            "const __dirname = __walltouchPathDirname(__filename);"
          ].join("\n")
        }
      }
    }
  },
  preload: {
    define,
    build: {
      outDir: resolve(outputDirectory, "preload"),
      rollupOptions: {
        input: {
          shell: resolve("src/preload/shell.ts"),
          dock: resolve("src/preload/dock.ts"),
          audio: resolve("src/preload/audio.ts"),
          ...(profile === "qualification" ? { qualification: resolve("src/preload/qualification.ts") } : {})
        }
      }
    }
  },
  renderer: {
    define,
    resolve: {
      alias: [
        ...(profile === "release" ? [
          { find: /^\.\/design\/qualificationCapture$/, replacement: resolve("src/renderer/shell/design/qualificationCapture.release.ts") },
          { find: /^\.\.\/design\/qualificationCapture$/, replacement: resolve("src/renderer/shell/design/qualificationCapture.release.ts") },
          { find: /^\.\/diagnostics\/InstrumentationSurface$/, replacement: resolve("src/renderer/shell/diagnostics/InstrumentationSurface.release.tsx") },
          { find: /^\.\/diagnostics\/useTouchTrialRuntimeBinding$/, replacement: resolve("src/renderer/shell/diagnostics/useTouchTrialRuntimeBinding.release.ts") },
          { find: /^\.\/runtimeInstrumentationAttributes$/, replacement: resolve("src/renderer/shell/app/runtimeInstrumentationAttributes.release.ts") },
          { find: /^\.\/qualificationAudioMetrics$/, replacement: resolve("src/renderer/audio/qualificationAudioMetrics.release.ts") }
        ] : []),
        { find: "@renderer", replacement: resolve("src/renderer") },
        { find: "@shared", replacement: resolve("src/shared") }
      ]
    },
    plugins: [react()],
    build: {
      assetsInlineLimit: 0,
      outDir: resolve(outputDirectory, "renderer"),
      rollupOptions: {
        input: {
          shell: resolve("src/renderer/shell.html"),
          dock: resolve("src/renderer/dock.html"),
          audio: resolve("src/renderer/audio.html"),
          tvShare: resolve("src/renderer/tv-share.html")
        }
      }
    }
  }
});

function defaultOutputDirectory(buildProfile: string): string {
  if (buildProfile === "qualification") return "dist-qualification";
  if (buildProfile === "release") return "dist-release";
  return "out";
}

function readInjectedIdentity(): { profile: string; gitCommit: string; dirtyPatchHash: string; commonSourceInputHash: string; fullBuildInputHash: string } | null {
  const serialized = process.env.WALLTOUCH_BUILD_IDENTITY;
  if (!serialized) return null;
  const parsed: unknown = JSON.parse(serialized);
  if (!parsed || typeof parsed !== "object") throw new Error("The injected build identity is invalid.");
  const identity = parsed as Record<string, unknown>;
  const required = ["profile", "gitCommit", "dirtyPatchHash", "commonSourceInputHash", "fullBuildInputHash"];
  if (!required.every((key) => typeof identity[key] === "string")) throw new Error("The injected build identity is incomplete.");
  return identity as { profile: string; gitCommit: string; dirtyPatchHash: string; commonSourceInputHash: string; fullBuildInputHash: string };
}
