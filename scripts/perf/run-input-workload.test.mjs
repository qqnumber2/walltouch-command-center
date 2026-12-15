import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";

const temporaryDirectories = [];
const script = resolve("scripts/perf/run-input-workload.ps1");

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function outputPath() {
  const directory = await mkdtemp(join(tmpdir(), "walltouch-input-schedule-"));
  temporaryDirectories.push(directory);
  return join(directory, "schedule.json");
}

function invoke(output, mode, enabled = true, durationSeconds) {
  const args = [
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
    "-Mode", mode, "-AuthenticationToken", "c".repeat(64),
    "-PipeName", `walltouch-input-workload-${"d".repeat(32)}`, "-TestScheduleOutput", output
  ];
  if (durationSeconds !== undefined) args.push("-DurationSeconds", String(durationSeconds));
  return spawnSync("powershell.exe", args, {
    encoding: "utf8", timeout: 15_000,
    env: { ...process.env, WALLTOUCH_PERF_TEST: enabled ? "1" : "0" }
  });
}

describe("run-input-workload.ps1", () => {
  it("waits for the renderer-armed response and writes only canonical Electron marks on completion", async () => {
    const source = await readFile(script, "utf8");
    expect(source).toMatch(/status\s+-ne\s+"armed"/i);
    expect(source).toMatch(/ElectronMarksOutput/);
    expect(source).toMatch(/completed\.marks/);
    expect(source).not.toMatch(/status\s+-ne\s+"accepted"/i);
  });

  it("requires a server-authentication challenge bound to the exact root, trace, lease, and run authority", async () => {
    const source = await readFile(script, "utf8");
    expect(source).toMatch(/type\s*=\s*"challenge"/i);
    expect(source).toMatch(/walltouch-input-server-v1/);
    expect(source).toMatch(/traceSessionId=.*rootProcessId=.*leaseId=.*runNonce=/s);
    expect(source).toMatch(/FixedTimeEquals/);
    expect(source).not.toMatch(/identity\s*=\s*\[ordered\].*authenticationToken/s);
  });

  it("builds exactly 160 taps and 80 alternating quarter-width swipes at 250 ms", async () => {
    const output = await outputPath();
    const result = invoke(output, "Benchmark");
    expect(result.status, result.stderr).toBe(0);
    const schedule = JSON.parse(await readFile(output, "utf8"));
    expect(schedule).toMatchObject({ schemaVersion: 1, startDelayMs: 2000, intervalMs: 250, swipeDistanceRatio: 0.25 });
    expect(schedule.actions).toHaveLength(240);
    expect(schedule.actions.filter(({ action }) => action === "tap")).toHaveLength(160);
    const swipes = schedule.actions.filter(({ action }) => action.startsWith("swipe-"));
    expect(swipes).toHaveLength(80);
    expect(swipes.map(({ action }) => action)).toEqual(Array.from({ length: 80 }, (_, index) => index % 2 === 0 ? "swipe-right" : "swipe-left"));
    expect(schedule.actions.map(({ scheduledAtMs }) => scheduledAtMs)).toEqual(Array.from({ length: 240 }, (_, index) => 2000 + index * 250));
    expect(JSON.stringify(schedule)).not.toMatch(/"(?:left|right|top|bottom|coordinate|targetRect)"\s*:/i);
  });

  it("uses the same injection path for the exact 12-tap preflight", async () => {
    const output = await outputPath();
    const result = invoke(output, "Preflight");
    expect(result.status, result.stderr).toBe(0);
    const schedule = JSON.parse(await readFile(output, "utf8"));
    expect(schedule.actions).toHaveLength(12);
    expect(new Set(schedule.actions.map(({ action }) => action))).toEqual(new Set(["tap"]));
  });

  it("spans the exact two-hour interaction window with a deterministic bounded action loop", async () => {
    const output = await outputPath();
    const result = invoke(output, "InteractionSoak", true, 7_200);
    expect(result.status, result.stderr).toBe(0);
    const schedule = JSON.parse(await readFile(output, "utf8"));
    expect(schedule).toMatchObject({ schemaVersion: 1, mode: "interactionsoak", durationSeconds: 7_200, startDelayMs: 2_000, intervalMs: 15_000, endGuardMs: 250 });
    expect(schedule.actions).toHaveLength(481);
    expect(schedule.actions[0].scheduledAtMs).toBe(2_000);
    expect(schedule.actions.at(-1).scheduledAtMs).toBe(7_199_750);
    expect(schedule.actions.slice(0, -1).every(({ scheduledAtMs }, index) => scheduledAtMs === 2_000 + index * 15_000)).toBe(true);
    expect(schedule.actions.every(({ action }, index) => action === (index % 3 === 2 ? (Math.floor(index / 3) % 2 === 0 ? "swipe-right" : "swipe-left") : "tap"))).toBe(true);
  });

  it("does not expose schedule-only mode outside the isolated test process", async () => {
    const output = await outputPath();
    const result = invoke(output, "Preflight", false);
    expect(result.status).not.toBe(0);
    await expect(access(output)).rejects.toThrow();
  });
});
