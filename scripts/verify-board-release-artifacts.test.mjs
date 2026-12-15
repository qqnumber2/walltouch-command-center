import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const realArtifactTest = process.env.WALLTOUCH_REAL_RELEASE_ARTIFACTS === "1" ? it : it.skip;

describe("Board release artifact verifier", () => {
  realArtifactTest("inspects the real current ASAR and extracts the preserved pre-Board installer", async () => {
    const outputDirectory = await mkdtemp(join(tmpdir(), "walltouch-board-release-proof-"));
    const output = join(outputDirectory, "inspection.json");
    try {
      await execFileAsync(process.execPath, [
        resolve("scripts/verify-board-release-artifacts.mjs"),
        "--current-asar", resolve("release/win-unpacked/resources/app.asar"),
        "--old-installer", resolve("release/superseded-0.4.3/WallTouch-Setup-0.4.3-UNSIGNED-DEV.exe"),
        "--output", output
      ], { cwd: resolve("."), env: process.env, windowsHide: true, timeout: 120_000 });
      const record = JSON.parse(await readFile(output, "utf8"));
      expect(record).toMatchObject({
        schemaVersion: 1,
        current: { result: "PASS", version: "0.4.4" },
        preBoard: { result: "FAIL", version: "0.4.3" }
      });
      expect(record.current.resolvedArtifacts).toMatchObject({
        main: expect.stringContaining("main/index.js"),
        preload: expect.stringContaining("preload/shell.cjs"),
        route: expect.stringContaining("renderer/assets/shell-"),
        excalidrawChunk: expect.stringContaining("renderer/assets/"),
        excalidrawCss: expect.stringContaining("renderer/assets/")
      });
      expect(record.preBoard.reason).toMatch(/Board main runtime/i);
      expect(record).not.toHaveProperty("sourceRevision");
      expect(record.sourceBaseRevision).toMatch(/^[a-f0-9]{40}$/u);
      expect(record.invocation).toEqual({ currentAsar: "release/win-unpacked/resources/app.asar", oldInstaller: "release/superseded-0.4.3/WallTouch-Setup-0.4.3-UNSIGNED-DEV.exe", output: "inspection.json" });
      expect(record.current.buildIdentity).toMatchObject({ profile: "release", bundleSha256: expect.stringMatching(/^[a-f0-9]{64}$/u), fullBuildInputHash: expect.stringMatching(/^[a-f0-9]{64}$/u) });
      expect(record.preBoard.installerSha256).toMatch(/^[a-f0-9]{64}$/u);
      expect(record.current.files.every((file) => /^[a-f0-9]{64}$/u.test(file.sha256))).toBe(true);
      expect(record.tool.sevenZipVersion).toMatch(/24\.09/u);
    } finally {
      await rm(outputDirectory, { recursive: true, force: true });
    }
  });
});
