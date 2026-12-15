// @vitest-environment node
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { build } from "vite";
import { resolveConfig } from "electron-vite";
import { expect, it, vi } from "vitest";

it("sends actual TV command frames with the packaged main-process WebSocket configuration", async () => {
  const output = await mkdtemp(join(tmpdir(), "walltouch-tv-bundle-"));
  vi.stubEnv("WALLTOUCH_BUILD_PROFILE", "release");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("WALLTOUCH_BUILD_IDENTITY", JSON.stringify({ profile: "release", gitCommit: "test", dirtyPatchHash: "test", commonSourceInputHash: "test", fullBuildInputHash: "test" }));
  try {
    const resolved = await resolveConfig({ configFile: resolve("electron.vite.config.ts"), mode: "production", logLevel: "error" }, "build", "production");
    const main = resolved.config.main;
    await build({
      ...main, configFile: false, mode: "production", logLevel: "error",
      build: { ...main.build, outDir: output, minify: false,
        lib: { entry: resolve("scripts/fixtures/tv-websocket-entry.mjs"), formats: ["es"] },
        rollupOptions: { ...main.build.rollupOptions,
          input: resolve("scripts/fixtures/tv-websocket-entry.mjs"),
          // This small entry gets electron-vite's own CommonJS shim; the app's
          // filename banner is only needed by its larger main-process entry.
          output: { ...main.build.rollupOptions.output, banner: undefined, entryFileNames: "transport.mjs" }
        }
      }
    });
    const env = { ...process.env };
    delete env.WS_NO_BUFFER_UTIL;
    delete env.WS_NO_UTF_8_VALIDATE;
    const result = execFileSync(process.execPath, [resolve("scripts/fixtures/tv-websocket-roundtrip.mjs"), join(output, "transport.mjs")], { env, encoding: "utf8", timeout: 10000 });
    expect(result).toContain("PASS: all 14 TV keys");
  } finally {
    vi.unstubAllEnvs();
    await rm(output, { recursive: true, force: true });
  }
}, 30000);
