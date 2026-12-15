import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const temporaryDirectories = [];
const script = resolve("scripts/perf/trace-input.ps1");
const profile = resolve("scripts/perf/input-latency.wprp");

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "walltouch-trace-input-"));
  temporaryDirectories.push(directory);
  const log = join(directory, "arguments.txt");
  const tool = join(directory, "wpr.cmd");
  await writeFile(tool, "@echo off\r\necho %*>>\"%WALLTOUCH_TEST_LOG%\"\r\nexit /b %WALLTOUCH_TEST_EXIT%\r\n", "utf8");
  return { directory, log, tool, trace: join(directory, "trace.etl") };
}

function invoke(paths, action, exitCode = "0") {
  return spawnSync("powershell.exe", [
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
    "-Action", action, "-WprPath", paths.tool, "-ProfilePath", profile, "-TracePath", paths.trace
  ], {
    encoding: "utf8",
    timeout: 15_000,
    env: { ...process.env, WALLTOUCH_TEST_LOG: paths.log, WALLTOUCH_TEST_EXIT: exitCode }
  });
}

describe("trace-input.ps1", () => {
  it("starts the checked-in named file-mode profile by its WPR profile name", async () => {
    const paths = await fixture();
    const result = invoke(paths, "Start");
    expect(result.status, result.stderr).toBe(0);
    const logged = await readFile(paths.log, "utf8");
    expect(logged.trim()).toBe(`-start "${profile}!WallTouchInput" -filemode`);
  });

  it("stops to the exact requested ETL path", async () => {
    const paths = await fixture();
    const result = invoke(paths, "Stop");
    expect(result.status, result.stderr).toBe(0);
    const logged = await readFile(paths.log, "utf8");
    expect(logged.trim()).toBe(`-stop ${paths.trace}`);
  });

  it("propagates a nonzero recorder exit code", async () => {
    const paths = await fixture();
    const result = invoke(paths, "Start", "7");
    expect(result.status).toBe(7);
  });
});
