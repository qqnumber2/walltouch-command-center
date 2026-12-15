import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const temporaryDirectories = [];
const script = resolve("scripts/perf/collect-process-tree.ps1");

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("collect-process-tree.ps1", () => {
  it("streams authenticated QPC, renderer, safety, and process-tree evidence without retaining private process data", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-process-tree-"));
    temporaryDirectories.push(directory);
    const output = join(directory, "samples.json");
    const adapter = join(directory, "sample-adapter.ps1");
    await writeFile(adapter, `
$script:wallTouchTestQpcTicks = 999000
function Invoke-WallTouchQualificationPerformanceSample {
  param([hashtable]$Arguments)
  $script:wallTouchTestQpcTicks += 1000
  return [pscustomobject]@{
    type = 'performance-sample'
    qpcTicks = $script:wallTouchTestQpcTicks
    renderer = [pscustomobject]@{ themeId = 'open-house'; decodedThemeBytes = 24; liveAudioNodeCount = 0; cacheBytes = 0 }
    safetyCounters = [pscustomobject]@{ rendererCrashes = 0; unhandledRejections = 0; stuckPressedStates = 0; delayedAudioReplays = 0 }
  }
}
`, "utf8");
    const result = spawnSync("powershell.exe", [
      "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
      "-RootProcessId", String(process.pid), "-SampleCount", "2", "-OutputPath", output,
      "-ControlPipeName", `walltouch-qualification-control-${"a".repeat(32)}`,
      "-ControlSecretHex", "1".repeat(64), "-InputAuthenticationSecretHex", "2".repeat(64),
      "-TraceSessionId", "12345678-1234-4234-8234-123456789abc", "-QpcFrequencyHz", "1000",
      "-SampleAdapterPath", adapter, "-NoDelay"
    ], { encoding: "utf8", timeout: 15_000, env: { ...process.env, WALLTOUCH_PERF_TEST: "1" } });

    expect(result.status, result.stderr).toBe(0);
    const report = JSON.parse(await readFile(output, "utf8"));
    expect(report).toMatchObject({
      schemaVersion: 2,
      rootProcessId: process.pid,
      sampleIntervalMs: 1000,
      clock: { domain: "qpc", frequencyHz: 1000, traceSessionId: "12345678-1234-4234-8234-123456789abc" },
      safetyCounters: { rendererCrashes: 0, unhandledRejections: 0, stuckPressedStates: 0, delayedAudioReplays: 0 }
    });
    expect(report.samples).toHaveLength(2);
    expect(report.samples[0]).toEqual({
      themeId: "open-house", qpcTicks: 1000000, rootProcessId: process.pid,
      processCount: expect.any(Number), cumulativeCpuSeconds: expect.any(Number), workingSetBytes: expect.any(Number),
      renderer: { decodedThemeBytes: 24, liveAudioNodeCount: 0, cacheBytes: 0 }
    });
    expect(report.samples[1].qpcTicks - report.samples[0].qpcTicks).toBe(1000);
    expect(JSON.stringify(report)).not.toMatch(/commandLine|userName|executablePath/i);
  });

  it("rejects a test adapter unless the explicit test guard is present", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-process-tree-guard-"));
    temporaryDirectories.push(directory);
    const adapter = join(directory, "adapter.ps1");
    await writeFile(adapter, "function Invoke-WallTouchQualificationPerformanceSample { throw 'must not run' }", "utf8");
    const result = spawnSync("powershell.exe", [
      "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
      "-RootProcessId", String(process.pid), "-SampleCount", "1", "-OutputPath", join(directory, "samples.json"),
      "-ControlPipeName", `walltouch-qualification-control-${"a".repeat(32)}`,
      "-ControlSecretHex", "1".repeat(64), "-InputAuthenticationSecretHex", "2".repeat(64),
      "-TraceSessionId", "12345678-1234-4234-8234-123456789abc", "-QpcFrequencyHz", "1000",
      "-SampleAdapterPath", adapter, "-NoDelay"
    ], { encoding: "utf8", timeout: 15_000, env: { ...process.env, WALLTOUCH_PERF_TEST: "0" } });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/test adapter|WALLTOUCH_PERF_TEST/i);
  });

  it("rejects an invalid root process id before writing output", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-process-tree-invalid-"));
    temporaryDirectories.push(directory);
    const output = join(directory, "samples.json");
    const result = spawnSync("powershell.exe", [
      "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
      "-RootProcessId", "0", "-SampleCount", "1", "-OutputPath", output,
      "-ControlPipeName", `walltouch-qualification-control-${"a".repeat(32)}`,
      "-ControlSecretHex", "1".repeat(64), "-InputAuthenticationSecretHex", "2".repeat(64),
      "-TraceSessionId", "12345678-1234-4234-8234-123456789abc", "-QpcFrequencyHz", "1000"
    ], { encoding: "utf8", timeout: 15_000 });

    expect(result.status).not.toBe(0);
  });
});
