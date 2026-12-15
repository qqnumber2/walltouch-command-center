import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const execFileAsync = promisify(execFile);
const realCaptureTest = process.env.WALLTOUCH_REAL_BOARD_CAPTURE === "1" ? it : it.skip;

describe("Board target-PC capture", () => {
  realCaptureTest("drives the packaged UI with an isolated profile and records a separated note/checklist", async () => {
    const outputDirectory = await mkdtemp(join(tmpdir(), "walltouch-board-capture-test-"));
    const screenshot = join(outputDirectory, "board.png");
    const recordPath = join(outputDirectory, "record.json");
    try {
      await execFileAsync(process.execPath, [
        resolve("scripts/capture-board-trial.mjs"),
        "--executable", resolve("release/win-unpacked/WallTouch Command Center.exe"),
        "--screenshot", screenshot,
        "--record", recordPath
      ], { cwd: resolve("."), env: process.env, windowsHide: true, timeout: 120_000, maxBuffer: 1024 * 1024 });
      const record = JSON.parse(await readFile(recordPath, "utf8"));
      expect(record).toMatchObject({
        schemaVersion: 1,
        result: "PASS",
        version: "0.4.4",
        isolatedProfile: { removed: true },
        observableExternalLaunches: { windowOpenCount: 0 },
        controlsVisible: ["Select", "Draw", "Pan"],
        overlap: { intersectionArea: 0 }
      });
      expect(record.actions).toEqual(expect.arrayContaining(["open-board", "create-note", "edit-note", "create-checklist", "edit-checklist", "check-item"]));
      expect(record.screenshot.sha256).toMatch(/^[a-f0-9]{64}$/u);
      expect(record.releaseAsar.sha256).toMatch(/^[a-f0-9]{64}$/u);
      expect(record.invocation).toEqual({ executable: "release/win-unpacked/WallTouch Command Center.exe", screenshot: "board.png", record: "record.json" });
      expect(record.cdp.targetsAfter).toBe(record.cdp.targetsBefore);
    } finally {
      await rm(outputDirectory, { recursive: true, force: true });
    }
  }, 120_000);
});
