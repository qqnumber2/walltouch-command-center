import { createHash } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { createBuildIdentity } from "../buildIdentity.mjs";

const temporaryDirectories = [];
const script = resolve("scripts/perf/check-prerequisites.ps1");

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "walltouch-prerequisites-"));
  temporaryDirectories.push(directory);
  const qualification = join(directory, "dist-qualification");
  const main = join(qualification, "main");
  await mkdir(main, { recursive: true });
  const mainBytes = "qualification fixture";
  await writeFile(join(main, "index.js"), mainBytes, "utf8");
  const identity = createBuildIdentity(resolve("."), "qualification");
  const bundleFiles = [{ path: "main/index.js", sha256: createHash("sha256").update(mainBytes).digest("hex") }];
  const manifest = {
    schemaVersion: 1,
    ...identity,
    bundleSha256: createHash("sha256").update(bundleFiles.map((file) => `${file.path}\0${file.sha256}\n`).join("")).digest("hex"),
    bundleFiles
  };
  await writeFile(join(qualification, "build-manifest.json"), `${JSON.stringify(manifest)}\n`, "utf8");
  const wpr = join(directory, "wpr.exe");
  const exporter = join(directory, "wpaexporter.exe");
  const presentmon = join(directory, "PresentMon-2.4.1-x64.cmd");
  await writeFile(wpr, "fixture", "utf8");
  await writeFile(exporter, "fixture", "utf8");
  await writeFile(presentmon, "@echo off\r\nif \"%~1\"==\"--version\" (echo PresentMon 2.4.1& exit /b 0)\r\nexit /b 7\r\n", "utf8");
  return { directory, qualification, wpr, exporter, presentmon, manifest };
}

function invoke(paths) {
  return spawnSync("powershell.exe", [
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
    "-QualificationAppPath", paths.qualification,
    "-WprPath", paths.wpr,
    "-WpaExporterPath", paths.exporter,
    "-PresentMonPath", paths.presentmon
  ], { encoding: "utf8", timeout: 15_000 });
}

describe("check-prerequisites.ps1", () => {
  it("accepts explicit tools, checked-in profiles, and an immutable qualification package", async () => {
    const paths = await fixture();
    const result = invoke(paths);
    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({ schemaVersion: 2, ready: true, qualificationProfile: "qualification", presentMonVersion: "2.4.1" });
    expect(report.wprPath).toBe(resolve(paths.wpr));
    expect(report.wpaExporterPath).toBe(resolve(paths.exporter));
    expect(report.presentMonPath).toBe(resolve(paths.presentmon));
  });

  it("fails closed when PresentMon is not the pinned 2.4.1 qualification parser", async () => {
    const paths = await fixture();
    await writeFile(paths.presentmon, "@echo off\r\necho PresentMon 2.3.0\r\nexit /b 0\r\n", "utf8");
    const result = invoke(paths);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/PresentMon 2\.4\.1|pinned/i);
  });

  it("gives an explicit ADK Performance Toolkit error when a tool is unavailable", async () => {
    const paths = await fixture();
    paths.wpaExporterPath = join(paths.directory, "missing-wpaexporter.exe");
    const result = invoke({ ...paths, exporter: paths.wpaExporterPath });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/Windows ADK Performance Toolkit/i);
  });

  it("rejects a package whose manifest is not qualification", async () => {
    const paths = await fixture();
    await writeFile(join(paths.qualification, "build-manifest.json"), JSON.stringify({ ...paths.manifest, profile: "release" }), "utf8");
    const result = invoke(paths);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/profile.*qualification|qualification.*profile/i);
  });

  it("rejects a qualification manifest from a stale source identity", async () => {
    const paths = await fixture();
    const stale = { ...paths.manifest, gitCommit: "f".repeat(40) };
    await writeFile(join(paths.qualification, "build-manifest.json"), `${JSON.stringify(stale)}\n`, "utf8");

    const result = invoke(paths);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/current source|source identity/i);
  });

  it("rejects qualification bundle bytes that do not match the build manifest", async () => {
    const paths = await fixture();
    await writeFile(join(paths.qualification, "main", "index.js"), "tampered after build", "utf8");

    const result = invoke(paths);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/bundle|hash mismatch/i);
  });
});
