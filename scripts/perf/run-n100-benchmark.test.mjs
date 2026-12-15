import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const temporary = []; const script = resolve("scripts/perf/run-n100-benchmark.ps1");
const measuredStages = [
  "prerequisites", "verify-bundle-prelaunch", "launch", "assert-qualification",
  "preflight-trace-start", "preflight-workload", "preflight-trace-stop", "preflight-convert", "preflight-correlate",
  "warmup", "still-baseline", "ambient-samples", "cinematic-trace-start", "cinematic-workload-start", "cinematic-samples",
  "cinematic-workload-await", "cinematic-trace-stop", "convert-etl", "correlate", "final-safety-check", "construct-evidence",
  "assemble-report", "validate-report", "scan-artifacts", "verify-bundle-postlaunch"
];
afterEach(async () => Promise.all(temporary.splice(0).map((path) => rm(path, { recursive: true, force: true }))));
async function fixture() { const root = await mkdtemp(join(tmpdir(), "walltouch-benchmark-")); temporary.push(root); const log = join(root, "stages.jsonl"); const adapter = join(root, "adapter.ps1"); await writeFile(adapter, 'param([string]$Stage,[string]$ArgumentsJson)\n[IO.File]::AppendAllText($env:WT_STAGE_LOG, "$Stage $ArgumentsJson`n")\nif($env:WT_FAIL_STAGE -eq $Stage){ exit 23 }\nif($Stage -eq "verify-bundle-prelaunch"){ [ordered]@{ schemaVersion=1; profile="qualification"; bundleSha256=$env:WT_PRE_BUNDLE_SHA; fileCount=42 } | ConvertTo-Json -Compress }\nif($Stage -eq "verify-bundle-postlaunch"){ [ordered]@{ schemaVersion=1; profile="qualification"; bundleSha256=$env:WT_POST_BUNDLE_SHA; fileCount=42 } | ConvertTo-Json -Compress }\nif($Stage -eq "assert-qualification"){ [ordered]@{ qualificationHardware = [ordered]@{ id="n100-wall"; cpuModel=$env:WT_CPU_MODEL; logicalProcessorCount=4; osBuild="Windows 11 26100"; nativeResolution=[ordered]@{ width=[int]$env:WT_NATIVE_WIDTH; height=[int]$env:WT_NATIVE_HEIGHT }; windowsScalePercent=[int]$env:WT_HARDWARE_SCALE } } | ConvertTo-Json -Compress }\nif($Stage -eq "assemble-report" -and $env:WT_SKIP_REPORT -ne "1"){ [IO.File]::WriteAllText((Join-Path $env:WT_OUTPUT_DIRECTORY "report.json"), "{}") }\n', "utf8"); return { root, log, adapter }; }
function invoke(paths, args = [], fail = "", skipReport = false, environment = {}) { const { WT_INVOKE_THEME = "open-house", ...childEnvironment } = environment; return spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Theme", WT_INVOKE_THEME, "-Scale", "100", "-QualificationAppPath", join(paths.root, "qualification"), "-OutputDirectory", join(paths.root, "out"), "-StageAdapterPath", paths.adapter, ...args], { encoding: "utf8", env: { ...process.env, WALLTOUCH_PERF_TEST: "1", WT_STAGE_LOG: paths.log, WT_FAIL_STAGE: fail, WT_OUTPUT_DIRECTORY: join(paths.root, "out"), WT_SKIP_REPORT: skipReport ? "1" : "0", WT_CPU_MODEL: "Intel N100", WT_NATIVE_WIDTH: "1440", WT_NATIVE_HEIGHT: "2560", WT_HARDWARE_SCALE: "100", WT_PRE_BUNDLE_SHA: "a".repeat(64), WT_POST_BUNDLE_SHA: "a".repeat(64), ...childEnvironment }, timeout: 15_000 }); }
async function readStages(paths) {
  return (await readFile(paths.log, "utf8")).trim().split(/\r?\n/).map((line) => {
    const separator = line.indexOf(" ");
    return { name: line.slice(0, separator), args: JSON.parse(line.slice(separator + 1)) };
  });
}

function normalizePowerShellStderr(stderr) {
  return stderr.replace(/\s+/g, " ");
}

describe("PowerShell error normalization", () => {
  it("preserves semantic error text across host-inserted line wrapping", () => {
    const wrapped = "Cannot \r\nvalidate argument on parameter 'ThemeId'";
    expect(normalizePowerShellStderr(wrapped)).toContain("Cannot validate argument on parameter 'ThemeId'");
  });
});

describe("run-n100-benchmark.ps1", () => {
  it.each(["open-house", "colorful", "deep-space"])("accepts the %s Stage 1 performance theme", async (themeId) => {
    const paths = await fixture();
    const result = invoke(paths, [], "", false, { WT_INVOKE_THEME: themeId });
    expect(result.status, result.stderr).toBe(0);
    const stages = await readStages(paths);
    expect(stages[0].args.themeId).toBe(themeId);
    expect(stages[0].args.motionLevels).toEqual(["ambient", "cinematic"]);
    expect(stages.map(({ name }) => name)).toEqual(expect.arrayContaining(["ambient-samples", "cinematic-samples"]));
  });

  it.each(["techno", "deep-sea"])("rejects the out-of-profile %s theme", async (themeId) => {
    const paths = await fixture();
    const result = invoke(paths, [], "", false, { WT_INVOKE_THEME: themeId });
    expect(result.status).not.toBe(0);
    expect(normalizePowerShellStderr(result.stderr)).toMatch(/cannot validate argument|validateset/i);
    expect(await readFile(paths.log, "utf8").catch(() => "")).toBe("");
  });
  it("executes every benchmark stage in the only valid evidence order", async () => {
    const paths = await fixture();
    const result = invoke(paths);
    expect(result.status, result.stderr).toBe(0);
    const stages = (await readFile(paths.log, "utf8")).trim().split(/\r?\n/).map((line) => line.split(" ", 1)[0]);
    expect(stages).toEqual([...measuredStages, "invalidate-input", "cleanup"]);
  });
  it("accepts the exact native 1440x2560 qualification display", async () => {
    const exact = await fixture();
    expect(invoke(exact, [], "", false, { WT_NATIVE_WIDTH: "1440", WT_NATIVE_HEIGHT: "2560" }).status).toBe(0);
  });

  it("rejects a non-qualification native portrait resolution before measurement", async () => {
    const wrongPortrait = await fixture();
    const result = invoke(wrongPortrait, [], "", false, { WT_NATIVE_WIDTH: "1080", WT_NATIVE_HEIGHT: "1920" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/1440.*2560|native resolution/i);
    const stages = (await readStages(wrongPortrait)).map(({ name }) => name);
    expect(stages).toContain("assert-qualification");
    expect(stages).not.toContain("preflight-trace-start");
  });
  it("plans the exact warmup, measured intervals, workload count, hardware gate, and child environment names", async () => {
    const paths = await fixture();
    const result = invoke(paths);
    expect(result.status, result.stderr).toBe(0);
    const stages = await readStages(paths);
    for (const { args } of stages.slice(0, -2)) {
      expect(args).toMatchObject({
        profile: "theme-benchmark",
        themeId: "open-house",
        scalePercent: 100,
        durationMinutes: 10,
        warmupSeconds: 120,
        sampleIntervalMilliseconds: 1000,
        stillSampleCount: 601,
        ambientSampleCount: 601,
        cinematicSampleCount: 601,
        motionLevels: ["ambient", "cinematic"],
        scheduledActions: 240,
        minimumCorrelatedSamples: 200,
        requiredCpuModel: "Intel N100",
        requirePortraitNativeResolution: true,
        electronEnvironmentNames: [
          "WALLTOUCH_INPUT_PIPE_NAME",
          "WALLTOUCH_INPUT_AUTH_TOKEN",
          "WALLTOUCH_INPUT_DRIVER_SHA256",
          "WALLTOUCH_QUALIFICATION_CONTROL_PIPE_NAME",
          "WALLTOUCH_QUALIFICATION_CONTROL_SECRET",
          "WALLTOUCH_QPC_FREQUENCY_HZ",
          "WALLTOUCH_TRACE_SESSION_ID"
        ]
      });
      expect(args.traceSessionId).toMatch(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
      expect(args.runInputWorkloadSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(args).not.toHaveProperty("inputAuthenticationSecretHex");
      expect(args).not.toHaveProperty("controlSecretHex");
      expect(args).not.toHaveProperty("qualificationAppPath");
      expect(args).not.toHaveProperty("outputDirectory");
    }
  });
  describe.sequential("per-run pipe and authentication authority", () => {
    const fingerprints = [];

    it.each(["first", "second"])("generates unpredictable non-exposed authority for the %s run", async () => {
      const paths = await fixture();
      expect(invoke(paths).status).toBe(0);
      const args = (await readStages(paths))[0].args;
      expect(args).toMatchObject({
        inputPipeIsUnpredictable: true,
        controlPipeIsUnpredictable: true,
        pipeNamesAreDistinct: true,
        authenticationAuthoritiesAreDistinct: true
      });
      expect(args.runAuthorityFingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(JSON.stringify(args)).not.toMatch(/inputAuthenticationSecretHex|controlSecretHex|walltouch-(?:input-workload|qualification-control)-[a-f0-9]{32,64}/i);
      fingerprints.push(args.runAuthorityFingerprint);
    });

    it("does not reuse the authority fingerprint across runs", () => {
      expect(fingerprints).toHaveLength(2);
      expect(fingerprints[0]).not.toBe(fingerprints[1]);
    });
  });
  it("keeps local paths and live authentication values out of successful output and adapter evidence", async () => {
    const paths = await fixture();
    const result = invoke(paths);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout.trim()).toBe('{"testHarnessComplete":true,"hardwareQualified":false}');
    const log = await readFile(paths.log, "utf8");
    expect(`${result.stdout}${result.stderr}${log}`).not.toContain(paths.root);
    expect(log).not.toMatch(/inputAuthenticationSecretHex|controlSecretHex|authenticationToken/i);
  });
  it("refuses a stage adapter unless the isolated performance-test guard is active", async () => {
    const paths = await fixture();
    const result = spawnSync("powershell.exe", [
      "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
      "-Theme", "open-house", "-Scale", "100",
      "-QualificationAppPath", join(paths.root, "qualification"),
      "-OutputDirectory", join(paths.root, "out"),
      "-StageAdapterPath", paths.adapter
    ], { encoding: "utf8", env: { ...process.env, WALLTOUCH_PERF_TEST: "0", WT_STAGE_LOG: paths.log } });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}${result.stderr}`).toMatch(/test-only/i);
    await expect(readFile(paths.log, "utf8")).rejects.toThrow();
  });
  it("cannot report success when the assembler stage did not publish report.json", async () => {
    const paths = await fixture();
    const result = invoke(paths, [], "", true);
    expect(result.status).not.toBe(0);
    const stages = (await readStages(paths)).map(({ name }) => name);
    expect(stages).toContain("assemble-report");
    expect(stages).not.toContain("validate-report");
    expect(stages).not.toContain("verify-bundle-postlaunch");
    expect(stages.slice(-2)).toEqual(["invalidate-input", "cleanup"]);
    await expect(access(join(paths.root, "out", "report.json"))).rejects.toThrow();
  });
  it.each([
    ["non-N100 CPU", { WT_CPU_MODEL: "Intel Core i9-9900K" }],
    ["1080x1920 portrait display", { WT_NATIVE_WIDTH: "1080", WT_NATIVE_HEIGHT: "1920" }],
    ["landscape display", { WT_NATIVE_WIDTH: "2560", WT_NATIVE_HEIGHT: "1440" }],
    ["wrong requested scale", { WT_HARDWARE_SCALE: "125" }]
  ])("rejects a %s readiness sentinel before physical measurement", async (_label, environment) => {
    const paths = await fixture();
    const result = invoke(paths, [], "", false, environment);
    expect(result.status).not.toBe(0);
    const stages = (await readStages(paths)).map(({ name }) => name);
    expect(stages).toContain("assert-qualification");
    expect(stages).not.toContain("preflight-trace-start");
    expect(stages.slice(-2)).toEqual(["invalidate-input", "cleanup"]);
  });
  it("rejects a postlaunch bundle whose bytes differ from the prelaunch verified identity", async () => {
    const paths = await fixture();
    const result = invoke(paths, [], "", false, { WT_POST_BUNDLE_SHA: "b".repeat(64) });
    expect(result.status).not.toBe(0);
    const stages = (await readStages(paths)).map(({ name }) => name);
    expect(stages).toContain("verify-bundle-prelaunch");
    expect(stages).toContain("verify-bundle-postlaunch");
    expect(stages.slice(-2)).toEqual(["invalidate-input", "cleanup"]);
  });
  it.each([...measuredStages, "invalidate-input", "cleanup"])("fails closed when the %s stage fails", async (failedStage) => {
    const paths = await fixture();
    const result = invoke(paths, [], failedStage);
    expect(result.status).toBe(23);
    const actual = (await readStages(paths)).map(({ name }) => name);
    const stageIndex = measuredStages.indexOf(failedStage);
    const expected = stageIndex >= 0 ? measuredStages.slice(0, stageIndex + 1) : [...measuredStages];
    expected.push("invalidate-input");
    expected.push("cleanup");
    expect(actual).toEqual(expected);
  });
  it("rejects unsupported scales before a stage adapter can run", async () => { const paths = await fixture(); const result = invoke(paths, ["-Scale", "110"]); expect(result.status).not.toBe(0); await expect(readFile(paths.log, "utf8")).rejects.toThrow(); });
  it("rejects an existing output directory before a stage adapter can run", async () => { const paths = await fixture(); await writeFile(join(paths.root, "out"), "occupied", "utf8"); const result = invoke(paths); expect(result.status).not.toBe(0); await expect(readFile(paths.log, "utf8")).rejects.toThrow(); });

  it("destroys raw ETL, WPA, and Electron-mark artifacts before the privacy scan can pass", async () => {
    const source = await readFile(script, "utf8");
    const cleanupCall = source.indexOf("Clear-WallTouchPrivateTraceArtifacts");
    const scannerCall = source.indexOf('"scan-performance-artifacts.mjs"');
    expect(cleanupCall).toBeGreaterThan(-1);
    expect(scannerCall).toBeGreaterThan(cleanupCall);
    expect(source).toMatch(/Remove-Item[^\n]+(?:preflightTracePath|tracePath)/i);
    expect(source).toMatch(/Remove-Item[^\n]+(?:preflightWpaOutputDirectory|wpaOutputDirectory)/i);
    expect(source).toMatch(/Remove-Item[^\n]+(?:preflightMarksPath|marksPath)/i);
  });

  it("passes the exact prerequisite-resolved PresentMon binary into every ETL conversion", async () => {
    const source = await readFile(script, "utf8");
    expect(source).toMatch(/\$presentMon\s*=\s*ConvertTo-WallTouchPowerShellLiteral\s+-Value\s+\(\[string\]\$script:tooling\.presentMonPath\)/);
    expect(source).toMatch(/convert-etl\.ps1[\s\S]*-PresentMonPath\s+\$presentMon/);
  });
});
