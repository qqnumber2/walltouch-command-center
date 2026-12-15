import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const temporaryDirectories = [];
const script = resolve("scripts/perf/run-soak.ps1");
const stages = ["prerequisites", "pre-bind-bundle", "launch", "ready", "warmup", "input-start", "collect", "input-finalize", "invalidate-and-sample", "assemble", "validate-report", "verify-manifest", "scan-privacy", "post-bind-bundle"];
afterEach(async () => Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "walltouch-soak-"));
  temporaryDirectories.push(root);
  const log = join(root, "stages.jsonl");
  const adapter = join(root, "adapter.ps1");
  await writeFile(adapter, `
param([string]$Stage,[string]$ArgumentsJson,[string]$ResultPath)
[IO.File]::AppendAllText($env:WT_STAGE_LOG,"$Stage $ArgumentsJson\n")
if($env:WT_FAIL_STAGE -eq $Stage){exit 31}
$arguments=$ArgumentsJson|ConvertFrom-Json
$zero=[ordered]@{rendererCrashes=0;unhandledRejections=0;stuckPressedStates=0;delayedAudioReplays=0}
switch($Stage){
  'prerequisites'{$result=[ordered]@{ready=$true;qualificationProfile='qualification'}}
  'pre-bind-bundle'{$result=[ordered]@{profile='qualification';manifestSha256=('a'*64);bundleSha256=('b'*64)}}
  'launch'{$result=[ordered]@{rootProcessId=4242}}
  'ready'{$result=[ordered]@{profile=if($env:WT_NONQUALIFICATION -eq '1'){'release'}else{'qualification'};interfaceVersion=2;route='qualification-input';rootProcessId=4242;qualificationHardware=[ordered]@{id='n100-wall';cpuModel='Intel N100';logicalProcessorCount=4;osBuild='26100';nativeResolution=[ordered]@{width=[int]$env:WT_NATIVE_WIDTH;height=[int]$env:WT_NATIVE_HEIGHT};windowsScalePercent=if($env:WT_WRONG_SCALE -eq '1'){150}else{[int]$arguments.scalePercent}}}}
  'warmup'{$warmupCompleted=1000000+[int]$arguments.warmupSeconds*1000;$result=[ordered]@{warmupSeconds=[int]$arguments.warmupSeconds;baselineSecondsPerTheme=[int]$arguments.stillBaselineSecondsPerTheme;baselineThemeIds=@($arguments.themeIds);startedQpcTicks=1000000;warmupCompletedQpcTicks=$warmupCompleted}}
  'input-start'{$ready=2000000+[int64]$env:WT_INPUT_READY_DELAY_TICKS;$measurement=if($env:WT_REVERSE_INPUT_ANCHOR -eq '1'){$ready-1}else{$ready+500};$result=[ordered]@{started=$true;workloadReadyQpcTicks=$ready;measurementStartedQpcTicks=$measurement}}
  'collect'{$result=[ordered]@{rawMeasuredSampleCount=[int]$arguments.rawMeasuredSampleCount;transitionCount=@($arguments.transitions).Count;unexpectedExits=0;safetyCounters=$zero};if($env:WT_SAFETY_FAILURE -eq '1'){$result.safetyCounters.unhandledRejections=1}}
  'input-finalize'{$result=[ordered]@{mode=[string]$arguments.inputWorkload.mode;durationSeconds=[int]$arguments.inputWorkload.durationSeconds;scheduledActions=[int]$arguments.inputWorkload.scheduledActions;firstScheduledAtMs=[int]$arguments.inputWorkload.firstScheduledAtMs;lastScheduledAtMs=[int]$arguments.inputWorkload.lastScheduledAtMs;correlatedSampleCount=[int]$arguments.inputWorkload.minimumCorrelatedSamples}}
  'invalidate-and-sample'{$result=[ordered]@{invalidated=$true;postInvalidationSampleQpcTicks=9999999;safetyCounters=$zero};if($env:WT_FINAL_SAFETY_FAILURE -eq '1'){$result.safetyCounters.stuckPressedStates=1}}
  'assemble'{$result=[ordered]@{evidenceWritten=$true;reportWritten=$true;manifestWritten=$true}}
  'validate-report'{$result=[ordered]@{valid=$true}}
  'scan-privacy'{$result=[ordered]@{valid=$true}}
  'post-bind-bundle'{$result=[ordered]@{profile='qualification';manifestSha256=if($env:WT_TAMPER_BUNDLE -eq '1'){('c'*64)}else{('a'*64)};bundleSha256=('b'*64)}}
  'verify-manifest'{$result=[ordered]@{valid=$true}}
  'invalidate-input'{$result=[ordered]@{invalidated=$true}}
  'cleanup'{$result=[ordered]@{terminated=$true}}
  default{exit 32}
}
[IO.File]::WriteAllText($ResultPath,($result|ConvertTo-Json -Depth 12 -Compress),[Text.UTF8Encoding]::new($false))
`, "utf8");
  return { root, log, adapter, qualification: join(root, "qualification"), output: join(root, "out") };
}

function invoke(paths, profile, options = {}) {
  const hours = { interaction: 2, proof: 4, "all-themes": 8, appliance: 72 }[profile];
  const args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script, "-Profile", profile, "-DurationHours", String(options.durationHours ?? hours), "-ScalePercent", String(options.scalePercent ?? 125), "-QualificationAppPath", options.qualification ?? paths.qualification, "-OutputDirectory", options.output ?? paths.output, "-StageAdapterPath", paths.adapter];
  return spawnSync("powershell.exe", args, {
    encoding: "utf8", timeout: 30_000,
    env: { ...process.env, WALLTOUCH_PERF_TEST: options.testMode === false ? "0" : "1", WT_STAGE_LOG: paths.log, WT_FAIL_STAGE: options.failStage ?? "", WT_NONQUALIFICATION: options.nonqualification ? "1" : "0", WT_TAMPER_BUNDLE: options.tamperBundle ? "1" : "0", WT_SAFETY_FAILURE: options.safetyFailure ? "1" : "0", WT_FINAL_SAFETY_FAILURE: options.finalSafetyFailure ? "1" : "0", WT_WRONG_SCALE: options.wrongScale ? "1" : "0", WT_NATIVE_WIDTH: String(options.nativeWidth ?? 1440), WT_NATIVE_HEIGHT: String(options.nativeHeight ?? 2560), WT_INPUT_READY_DELAY_TICKS: String(options.inputReadyDelayTicks ?? 0), WT_REVERSE_INPUT_ANCHOR: options.reverseInputAnchor ? "1" : "0" }
  });
}

describe("run-soak.ps1", () => {
  it("propagates the exact qualification root and trace identities to the authenticated input driver", async () => {
    const runner = await readFile(script, "utf8");
    const wrapper = await readFile(resolve("scripts/perf/soak-input-trace.ps1"), "utf8");
    expect(runner).toMatch(/WALLTOUCH_ROOT_PROCESS_ID\s*=\s*\[string\]\$script:launchedProcess\.Id/);
    expect(runner).toMatch(/WALLTOUCH_TRACE_SESSION_ID\s*=\s*\$script:traceSessionId/);
    expect(wrapper).toMatch(/-TraceSessionId\s+\$traceSessionId\s+-RootProcessId\s+\$rootProcessId/);
  });
  it("passes the exact prerequisite-resolved PresentMon binary into ETL conversion", async () => {
    const runner = await readFile(script, "utf8");
    expect(runner).toMatch(/\$presentMon\s*=\s*ConvertTo-Literal\s+\$script:tooling\.presentMonPath/);
    expect(runner).toMatch(/convert-etl\.ps1[\s\S]*-PresentMonPath\s+\$presentMon/);
  });
  it.each([
    ["interaction", 7_200, 900, ["open-house"], 0],
    ["proof", 14_400, 120, ["open-house", "colorful", "techno"], 11],
    ["all-themes", 28_800, 120, ["open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"], 23],
    ["appliance", 259_200, 120, ["open-house", "gallery-two", "colorful", "techno", "deep-space", "deep-sea", "fantasy", "nature", "signal-lattice", "bathysphere", "moonlit-archive", "living-canopy"], 215]
  ])("runs the exact authenticated %s stage plan", async (profile, durationSeconds, warmupSeconds, themeIds, transitionCount) => {
    const paths = await fixture();
    const result = invoke(paths, profile);
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout.trim())).toEqual({ testHarnessComplete: true, hardwareQualified: false });
    const log = await readFile(paths.log, "utf8");
    const stageNames = log.trim().split("\n").map((line) => line.split(" ", 1)[0]);
    expect(stageNames).toEqual([...stages, "invalidate-input", "cleanup"]);
    const collectLine = log.split("\n").find((line) => line.startsWith("collect "));
    const collect = JSON.parse(collectLine.slice("collect ".length));
    expect(collect).toMatchObject({ durationSeconds, warmupSeconds, rawMeasuredSampleCount: durationSeconds + 1, themeIds, transitionExclusionSeconds: 30, transitions: expect.any(Array) });
    expect(collect.stillBaselineAllocations).toEqual(themeIds.map((themeId) => ({ themeId, seconds: 600 })));
    expect(collect.inputWorkload).toMatchObject({ mode: profile === "interaction" ? "interaction-soak" : "benchmark" });
    expect(collect.transitions).toHaveLength(transitionCount);
    expect(log).not.toMatch(/controlSecret|authenticationToken|runNonce|leaseId|pointerX|pointerY/i);
  });

  it.each([...stages, "invalidate-input", "cleanup"])("fails closed when the %s stage fails and still performs fatal cleanup", async (stage) => {
    const paths = await fixture();
    const result = invoke(paths, "interaction", { failStage: stage });
    expect(result.status).toBe(31);
    const log = await readFile(paths.log, "utf8");
    if (stages.includes(stage)) expect(log).toMatch(new RegExp(`${stage}[\\s\\S]*invalidate-input[\\s\\S]*cleanup`));
    else expect(log).toMatch(/invalidate-input[\s\S]*cleanup/);
    const next = stages.includes(stage) ? stages[stages.indexOf(stage) + 1] : undefined;
    if (next) expect(log).not.toContain(`${next} `);
  });

  it.each([
    ["nonqualification readiness", { nonqualification: true }],
    ["1080x1920 native resolution", { nativeWidth: 1080, nativeHeight: 1920 }],
    ["hardware scale mismatch", { wrongScale: true }],
    ["post-run bundle tampering", { tamperBundle: true }],
    ["nonzero safety counters", { safetyFailure: true }],
    ["post-invalidation safety failure", { finalSafetyFailure: true }]
  ])("rejects %s", async (_label, options) => {
    const paths = await fixture();
    const result = invoke(paths, "proof", options);
    expect(result.status).not.toBe(0);
  });

  it("accepts the exact native 1440x2560 resolution", async () => {
    const paths = await fixture();
    const result = invoke(paths, "proof", { nativeWidth: 1440, nativeHeight: 2560 });
    expect(result.status, result.stderr).toBe(0);
  });

  it("invalidates input and samples final safety counters before any report assembly", async () => {
    const paths = await fixture();
    const result = invoke(paths, "interaction");
    expect(result.status, result.stderr).toBe(0);
    const names = (await readFile(paths.log, "utf8")).trim().split("\n").map((line) => line.split(" ", 1)[0]);
    expect(names.indexOf("invalidate-and-sample")).toBeLessThan(names.indexOf("assemble"));
    expect(names.slice(-2)).toEqual(["invalidate-input", "cleanup"]);
  });

  it("anchors measurement after delayed authenticated driver readiness", async () => {
    const delayed = await fixture();
    expect(invoke(delayed, "interaction", { inputReadyDelayTicks: 5_000_000 }).status).toBe(0);
  });

  it("rejects a measurement anchor that precedes authenticated driver readiness", async () => {
    const reversed = await fixture();
    const result = invoke(reversed, "interaction", { reverseInputAnchor: true });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/ready|measurement|anchor/i);
  });

  it("permits a stage adapter only under the explicit performance-test sentinel", async () => {
    const paths = await fixture();
    const result = invoke(paths, "interaction", { testMode: false });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/test-only|WALLTOUCH_PERF_TEST/i);
  });

  it("rejects wrong durations and unsafe or overlapping output paths before any stage", async () => {
    const paths = await fixture();
    expect(invoke(paths, "proof", { durationHours: 2 }).status).not.toBe(0);
    expect(invoke(paths, "interaction", { output: "C:\\" }).status).not.toBe(0);
    expect(invoke(paths, "interaction", { output: paths.qualification }).status).not.toBe(0);
  });

  it("enters a real fail-closed prerequisite implementation rather than an unimplemented stage stub", async () => {
    const paths = await fixture();
    const output = resolve("artifacts/perf", `soak-real-negative-${Date.now()}-${process.pid}`);
    temporaryDirectories.push(output);
    await mkdir(resolve("artifacts/perf"), { recursive: true });
    const result = spawnSync("powershell.exe", [
      "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
      "-Profile", "interaction", "-DurationHours", "2", "-ScalePercent", "125",
      "-QualificationAppPath", paths.qualification, "-OutputDirectory", output
    ], { encoding: "utf8", timeout: 30_000, env: { ...process.env, WALLTOUCH_PERF_TEST: "0" } });
    expect(result.status).not.toBe(0);
    expect(result.stderr).not.toMatch(/real soak stage.+not implemented/i);
    expect(result.stderr).toMatch(/qualification|prerequisite|compiled package/i);
  }, 40_000);
});
