import { spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, test } from "vitest";
import { validateReleaseQualificationIsolation, validateReleaseTextAssets } from "./validate-qualification-isolation.mjs";

describe("validateReleaseTextAssets", () => {
  test("accepts a release bundle with no qualification controller or proof fixtures", () => {
    expect(validateReleaseTextAssets(new Map([
      ["renderer/assets/shell.js", Buffer.from("const profile='release';")],
      ["renderer/shell.html", Buffer.from("<main>WallTouch</main>")]
    ]))).toEqual({ success: true, errors: [] });
  });

  test.each([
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
  ])("rejects forbidden release marker %s", (marker) => {
    const result = validateReleaseTextAssets(new Map([["renderer/assets/shell.js", Buffer.from(`safe ${marker} safe`)]]));
    expect(result.success).toBe(false);
    expect(result.errors).toEqual([expect.stringContaining(marker)]);
  });

  test("ignores binary theme artwork", () => {
    expect(validateReleaseTextAssets(new Map([["renderer/assets/base.webp", Buffer.from("proof-v1")]]))).toEqual({ success: true, errors: [] });
  });

  test("the actual release renderer build excludes qualification fixtures", async () => {
    const projectRoot = resolve(import.meta.dirname, "..");
    const outputDirectory = await mkdtemp(join(tmpdir(), "walltouch-release-isolation-"));
    try {
      const result = spawnSync(process.execPath, [resolve(projectRoot, "node_modules/electron-vite/bin/electron-vite.js"), "build"], {
        cwd: projectRoot,
        env: {
          ...process.env,
          WALLTOUCH_BUILD_PROFILE: "release",
          WALLTOUCH_BUILD_OUTPUT_DIR: outputDirectory
        },
        encoding: "utf8"
      });
      expect(result.status, result.stderr || result.stdout).toBe(0);
      await expect(validateReleaseQualificationIsolation(outputDirectory)).resolves.toBeUndefined();
    } finally {
      await rm(outputDirectory, { recursive: true, force: true });
    }
  }, 20_000);
});
