import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { maximumTextArtifactBytes } from "./scan-performance-artifacts.mjs";

const roots = [];
const scanner = resolve("scripts/perf/scan-performance-artifacts.mjs");
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "walltouch-artifact-scan-"));
  roots.push(root);
  await mkdir(join(root, "nested"));
  return root;
}

function scan(root, secret = "a".repeat(64)) {
  return spawnSync(process.execPath, [scanner, "--root", root, "--secret-env", "WALLTOUCH_TEST_SCAN_SECRET"], {
    encoding: "utf8",
    env: { ...process.env, WALLTOUCH_TEST_SCAN_SECRET: secret }
  });
}

describe("performance artifact privacy scanner", () => {
  it("accepts bounded aggregate evidence and skips known non-trace binary assets", async () => {
    const root = await fixture();
    await writeFile(join(root, "report.json"), JSON.stringify({
      inputAcknowledgements: [{ acknowledgementId: "b".repeat(64), pointerEventAtMs: 1, presentedAtMs: 2 }],
      build: { bundleFiles: [{ path: "main/index.js", sha256: "c".repeat(64) }] }
    }));
    await writeFile(join(root, "preview.png"), Buffer.from([0, 1, 2, 3]));
    const result = scan(root);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual({ schemaVersion: 1, scannedFiles: 1, skippedBinaryFiles: 1, verdict: "PASS" });
  });

  it("rejects raw ETL containers because their coordinate privacy cannot be established", async () => {
    const root = await fixture();
    await writeFile(join(root, "trace.etl"), Buffer.from([0, 1, 2, 3]));
    const result = scan(root);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/etl|unsupported|privacy/i);
  });

  it("accepts the canonical empty transition stream and exposes a bounded appliance sample allowance", async () => {
    const root = await fixture();
    await writeFile(join(root, "transitions.jsonl"), "", "utf8");
    await writeFile(join(root, "report.json"), "{}", "utf8");
    expect(maximumTextArtifactBytes("samples.jsonl")).toBeGreaterThan(64 * 1024 * 1024);
    const result = scan(root);
    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    ["coordinate key", { coordinate: 12 }],
    ["private module", { moduleId: "robinhood" }],
    ["absolute user path", { path: "C:\\Users\\person\\secret.txt" }],
    ["pipe authority", { pipeName: "walltouch-qualification-control-secret" }]
  ])("rejects %s", async (_label, value) => {
    const root = await fixture();
    await writeFile(join(root, "bad.json"), JSON.stringify(value));
    const result = scan(root);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/privacy|forbidden/i);
  });

  it("rejects exact transient secrets and filesystem links", async () => {
    const root = await fixture();
    const secret = "d".repeat(64);
    await writeFile(join(root, "leak.log"), `authority=${secret}`);
    expect(scan(root, secret).status).not.toBe(0);
    await rm(join(root, "leak.log"));
    await mkdir(join(root, "outside"));
    await writeFile(join(root, "outside", "value.json"), "{}");
    await symlink(join(root, "outside"), join(root, "nested", "linked"), "junction");
    expect(scan(root, secret).status).not.toBe(0);
  });
});
