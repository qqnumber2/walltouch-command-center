import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, expect, it } from "vitest";

const temporaryDirectories = [];
afterEach(async () => Promise.all(temporaryDirectories.splice(0).map((path) => rm(path, { recursive: true, force: true }))));

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "walltouch-soak-input-trace-"));
  temporaryDirectories.push(root);
  const log = join(root, "log.txt");
  const workload = join(root, "workload.ps1");
  const trace = join(root, "trace.ps1");
  await writeFile(workload, `param([string]$Mode,[int]$DurationSeconds,[string]$AuthenticationToken,[string]$PipeName,[string]$ElectronMarksOutput,[string]$ReadyOutput,[string]$TraceSessionId,[int]$RootProcessId)\n[IO.File]::AppendAllText($env:WT_LOG,"workload $Mode duration=$DurationSeconds $PipeName token=" + ($AuthenticationToken -eq $env:WALLTOUCH_INPUT_AUTH_TOKEN) + " trace=" + $TraceSessionId + " root=" + $RootProcessId + [Environment]::NewLine)\nif($env:WT_FAIL_WORKLOAD -eq '1'){exit 19}\nStart-Sleep -Milliseconds ([int]$env:WT_READY_DELAY_MS)\n[IO.File]::WriteAllText($ReadyOutput,('{"schemaVersion":1,"mode":"'+$Mode.ToLowerInvariant()+'","durationSeconds":'+$DurationSeconds+',"readyQpcTicks":1234567}'))\n[IO.File]::AppendAllText($env:WT_LOG,"ready" + [Environment]::NewLine)\nif($Mode -eq 'InteractionSoak'){'{"mode":"interactionsoak","scheduledActions":481,"firstScheduledAtMs":2000,"lastScheduledAtMs":7199750,"durationSeconds":7200,"completed":true}'}else{'{"mode":"benchmark","scheduledActions":240,"firstScheduledAtMs":2000,"lastScheduledAtMs":61750,"durationSeconds":0,"completed":true}'}\n`);
  await writeFile(trace, `param([string]$Action,[string]$WprPath,[string]$ProfilePath,[string]$TracePath)\n[IO.File]::AppendAllText($env:WT_LOG,"trace $Action" + [Environment]::NewLine)\n'{"action":"stop"}'\n`);
  return { root, log, workload, trace };
}

function invoke(paths, failWorkload = false, mode = "Benchmark", durationSeconds = 0, readyDelayMs = 0) {
  return spawnSync("powershell.exe", [
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", resolve("scripts/perf/soak-input-trace.ps1"),
    "-WorkloadScriptPath", paths.workload, "-TraceScriptPath", paths.trace,
    "-WprPath", join(paths.root, "wpr.exe"), "-ProfilePath", join(paths.root, "profile.wprp"),
    "-TracePath", join(paths.root, "trace.etl"), "-MarksPath", join(paths.root, "marks.json"),
    "-ReadyPath", join(paths.root, "ready.json"), "-Mode", mode, "-DurationSeconds", String(durationSeconds)
  ], {
    encoding: "utf8",
    env: {
      ...process.env,
      WALLTOUCH_INPUT_AUTH_TOKEN: "a".repeat(64),
      WALLTOUCH_INPUT_PIPE_NAME: `walltouch-input-workload-${"b".repeat(32)}`,
      WALLTOUCH_TRACE_SESSION_ID: "01234567-89ab-4cde-8fab-0123456789ab",
      WALLTOUCH_ROOT_PROCESS_ID: "4242",
      WT_LOG: paths.log,
      WT_FAIL_WORKLOAD: failWorkload ? "1" : "0",
      WT_READY_DELAY_MS: String(readyDelayMs)
    }
  });
}

it("runs the authenticated benchmark workload and always stops its ETW trace", async () => {
  const paths = await fixture();
  const result = invoke(paths);
  expect(result.status, result.stderr).toBe(0);
  expect(await readFile(paths.log, "utf8")).toMatch(/workload Benchmark duration=0 .+ token=True trace=01234567-89ab-4cde-8fab-0123456789ab root=4242\r?\nready\r?\ntrace Stop/);
  expect(result.stdout).toMatch(/scheduledActions.+240/);
});

it("passes the exact full interaction duration into the authenticated workload and then stops ETW", async () => {
  const paths = await fixture();
  const result = invoke(paths, false, "InteractionSoak", 7_200, 500);
  expect(result.status, result.stderr).toBe(0);
  expect(await readFile(paths.log, "utf8")).toMatch(/workload InteractionSoak duration=7200[\s\S]*trace Stop/);
  expect(JSON.parse(await readFile(join(paths.root, "ready.json"), "utf8"))).toEqual({ schemaVersion: 1, mode: "interactionsoak", durationSeconds: 7_200, readyQpcTicks: 1_234_567 });
  expect(result.stdout).toMatch(/scheduledActions.+481/);
});

it("fails closed on workload failure but still stops its ETW trace", async () => {
  const paths = await fixture();
  const result = invoke(paths, true);
  expect(result.status).not.toBe(0);
  expect(await readFile(paths.log, "utf8")).toMatch(/workload[\s\S]*trace Stop/);
});
