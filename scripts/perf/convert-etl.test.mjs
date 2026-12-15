import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const temporaryDirectories = [];
const script = resolve("scripts/perf/convert-etl.ps1");
const profile = resolve("scripts/perf/input-latency.wpaProfile");
const traceSessionId = "01234567-89ab-4cde-8fab-0123456789ab";

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "walltouch-convert-etl-"));
  temporaryDirectories.push(directory);
  const trace = join(directory, "trace.etl");
  const marks = join(directory, "electron-marks.json");
  const log = join(directory, "arguments.txt");
  const exporter = join(directory, "wpaexporter.cmd");
  const presentmon = join(directory, "PresentMon-2.4.1-x64.cmd");
  const wpa = join(directory, "wpa-output");
  const output = join(directory, "input-latency.json");
  const qualificationPid = process.pid;
  await writeFile(trace, "etl fixture", "utf8");
  await writeFile(marks, JSON.stringify({
    schemaVersion: 2, qualificationPid,
    clock: { domain: "qpc", frequencyHz: 1_000_000, traceSessionId },
    correlation: { maxPointerToAcknowledgementMs: 40, maxAcknowledgementToPresentMs: 40 },
    acknowledgements: [{ sequenceId: 1, acknowledgementIdSha256: "a".repeat(64), acknowledgedQpcTicks: 1_004_000, visualStateVersion: 1 }]
  }), "utf8");
  await writeFile(exporter, [
    "@echo off",
    "echo WPA:%*>>\"%WALLTOUCH_TEST_LOG%\"",
    "if not \"%WALLTOUCH_TEST_EXIT%\"==\"0\" exit /b %WALLTOUCH_TEST_EXIT%",
    "set \"OUT=\"",
    ":args",
    "if \"%~1\"==\"\" goto export",
    "if /I \"%~1\"==\"-outputFolder\" set \"OUT=%~2\"& shift& shift& goto args",
    "shift& goto args",
    ":export",
    "mkdir \"%OUT%\" 2>nul",
    `(echo Provider Id,Task Name,Opcode Name,Id,Process Id,Time&echo {8c416c79-d49b-4f01-a467-e56d3aa8234c},PointerMessageRetrieve,Stop,142,${qualificationPid},1000000)>"%OUT%\\pointer.csv"`,
    `(echo Provider Id,Task Name,Opcode Name,Id,Process Id,Time&echo {ca11c036-0102-4a2d-a6ad-f03cfed5d3c9},Present,Stop,43,${qualificationPid},1008000)>"%OUT%\\client-present.csv"`,
    "(echo Provider Id,Task Name,Opcode Name,Id,Process Id,Time&echo {9e9bba3c-2e38-40cb-99f4-9e8281425164},ETWGUID_PRESENT,Info,304,888,1012000)>\"%OUT%\\dwm-present.csv\"",
    "exit /b 0"
  ].join("\r\n"), "utf8");
  await writeFile(presentmon, [
    "@echo off",
    "echo PRESENTMON:%*>>\"%WALLTOUCH_TEST_LOG%\"",
    "set \"OUT=\"",
    ":args",
    "if \"%~1\"==\"\" goto export",
    "if /I \"%~1\"==\"--output_file\" set \"OUT=%~2\"& shift& shift& goto args",
    "shift& goto args",
    ":export",
    "(echo Application,ProcessID,SwapChainAddress,PresentRuntime,SyncInterval,PresentFlags,AllowsTearing,PresentMode,CPUStartQPC,FrameTime,CPUBusy,CPUWait,GPULatency,GPUTime,GPUBusy,GPUWait,DisplayLatency,DisplayedTime,AnimationError,AnimationTime,MsFlipDelay,AllInputToPhotonLatency,ClickToPhotonLatency",
    `echo electron.exe,${qualificationPid},0x0000000000000abc,DXGI,1,0,0,Composed: Flip,1000000,16.6667,1,1,1,1,1,1,12,16.6667,0,0,NA,12,NA)>"%OUT%"`,
    "exit /b 0"
  ].join("\r\n"), "utf8");
  return { directory, trace, marks, log, exporter, presentmon, wpa, output, qualificationPid };
}

function invoke(paths, exitCode = "0") {
  return spawnSync("powershell.exe", [
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
    "-TracePath", paths.trace, "-WpaExporterPath", paths.exporter,
    "-PresentMonPath", paths.presentmon,
    "-ProfilePath", profile, "-OutputDirectory", paths.wpa,
    "-ElectronMarksPath", paths.marks, "-OutputPath", paths.output,
    "-TraceSessionId", traceSessionId,
    "-NodePath", process.execPath, "-MinimumCorrelatedSamples", "1"
  ], {
    encoding: "utf8", timeout: 20_000,
    env: { ...process.env, WALLTOUCH_TEST_LOG: paths.log, WALLTOUCH_TEST_EXIT: exitCode }
  });
}

describe("convert-etl.ps1", () => {
  it("uses a WPA Version 2 profile container rather than a custom export XML dialect", async () => {
    const source = await readFile(profile, "utf8");
    expect(source).toMatch(/<WpaProfileContainer\b[^>]*\bVersion="2"/);
    expect(source).toMatch(/<Content\s+xsi:type="WpaProfile2">/);
    expect(source).not.toMatch(/<WallTouchWpaExportProfile\b/);
    expect(source).toContain('Guid="b51bcda1-7ea3-4409-b4af-51a704893bd9" Name="Process Id"');
    expect(source).not.toContain('Guid="b51bcda1-7ea3-4409-b4af-51b704893bd9"');
    expect(source.match(/<View\b/g)).toHaveLength(3);
    expect(source).toContain("PointerMessageRetrieve");
    expect(source).toContain("ETWGUID_PRESENT");
    expect(source).toContain("ca11c036-0102-4a2d-a6ad-f03cfed5d3c9");
    expect(source).toContain('Name="Provider Id"');
    expect(source).toContain('Name="Task Name"');
    expect(source).toContain('Name="Opcode Name"');
    expect(source).toContain('Name="Id"');
  });

  it("accepts only the approved fixture QPC layout and invokes the checked-in merge unit", async () => {
    const paths = await fixture();
    const result = invoke(paths);
    expect(result.status, result.stderr).toBe(0);
    const logged = (await readFile(paths.log, "utf8")).trim().split(/\r?\n/);
    expect(logged[0]).toMatch(new RegExp(`^WPA:-i ${paths.trace.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} -profile "${profile.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}" -outputFolder .+\\.working-`));
    expect(logged[1]).toContain(`PRESENTMON:--etl_file ${paths.trace}`);
    expect(logged[1]).toContain("--qpc_time --v2_metrics --exclude_dropped --no_console_stats");
    const merged = JSON.parse(await readFile(paths.output, "utf8"));
    expect(merged).toMatchObject({ schemaVersion: 2, correlatedSampleCount: 1, samples: [{ visibleLatencyMs: 12 }] });
    expect(await readFile(join(paths.wpa, "PointerEvents.csv"), "utf8")).toContain(`${paths.qualificationPid},1000000`);
  });

  it("propagates exporter failure and cleans its partial output directory", async () => {
    const paths = await fixture();
    const result = invoke(paths, "9");
    expect(result.status).toBe(9);
    await expect(access(paths.wpa)).rejects.toThrow();
    await expect(access(paths.output)).rejects.toThrow();
  });

  it("rejects Electron marks from a different trace session", async () => {
    const paths = await fixture();
    const marks = JSON.parse(await readFile(paths.marks, "utf8"));
    marks.clock.traceSessionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await writeFile(paths.marks, JSON.stringify(marks), "utf8");
    const result = invoke(paths);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/trace session/i);
    await expect(access(paths.output)).rejects.toThrow();
  });
});
