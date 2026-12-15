import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it } from "vitest";
import { parseMergeTraceArgs } from "./merge-trace.mjs";

const temporaryDirectories = [];
const script = resolve("scripts/perf/merge-trace.mjs");
const traceSessionId = "01234567-89ab-4cde-8fab-0123456789ab";
const wpaHeader = "Provider Id,Task Name,Opcode Name,Id,Process Id,Time";
const presentMonHeader = [
  "Application", "ProcessID", "SwapChainAddress", "PresentRuntime", "SyncInterval", "PresentFlags",
  "AllowsTearing", "PresentMode", "CPUStartQPC", "FrameTime", "CPUBusy", "CPUWait", "GPULatency",
  "GPUTime", "GPUBusy", "GPUWait", "DisplayLatency", "DisplayedTime", "AnimationError", "AnimationTime",
  "MsFlipDelay", "AllInputToPhotonLatency", "ClickToPhotonLatency"
].join(",");

afterEach(async () => Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))));

function presentRow({ processId = 4343, swapChain = "0xabc", cpuStartQpc, displayLatency, inputLatency }) {
  return [
    "electron.exe", processId, swapChain, "DXGI", 1, 0, 0, "Composed: Flip", cpuStartQpc, 16.6667, 1, 1, 1,
    1, 1, 1, displayLatency, 16.6667, 0, 0, "NA", inputLatency, "NA"
  ].join(",");
}

async function fixture() {
  const directory = await mkdtemp(join(tmpdir(), "walltouch-merge-trace-"));
  temporaryDirectories.push(directory);
  const wpaSource = join(directory, "wpa-source");
  const canonicalWpa = join(directory, "wpa-canonical");
  await mkdir(wpaSource);
  await writeFile(join(wpaSource, "pointer.csv"), `${wpaHeader}\n{8c416c79-d49b-4f01-a467-e56d3aa8234c},PointerMessageRetrieve,Stop,142,4343,1000000\n`, "utf8");
  await writeFile(join(wpaSource, "client-present.csv"), `${wpaHeader}\n{ca11c036-0102-4a2d-a6ad-f03cfed5d3c9},Present,Stop,43,4343,1010000\n`, "utf8");
  await writeFile(join(wpaSource, "dwm-present.csv"), `${wpaHeader}\n{9e9bba3c-2e38-40cb-99f4-9e8281425164},ETWGUID_PRESENT,Info,304,888,1015000\n`, "utf8");
  const presentmon = join(directory, "presentmon.csv");
  await writeFile(presentmon, `${presentMonHeader}\n${presentRow({ cpuStartQpc: 1_000_000, displayLatency: 15, inputLatency: 15 })}\n${presentRow({ cpuStartQpc: 2_000_000, displayLatency: 20, inputLatency: 20 })}\n`, "utf8");
  const lineage = join(directory, "process-lineage.json");
  await writeFile(lineage, JSON.stringify({ schemaVersion: 1, rootProcessId: 4242, processIds: [4242, 4343] }), "utf8");
  const electron = join(directory, "electron-marks.json");
  await writeFile(electron, JSON.stringify({
    schemaVersion: 2,
    qualificationPid: 4242,
    clock: { domain: "qpc", frequencyHz: 1_000_000, traceSessionId },
    correlation: { maxPointerToAcknowledgementMs: 40, maxAcknowledgementToPresentMs: 40 },
    acknowledgements: [
      { sequenceId: 1, acknowledgementIdSha256: "a".repeat(64), acknowledgedQpcTicks: 1_005_000, visualStateVersion: 1 },
      { sequenceId: 2, acknowledgementIdSha256: "b".repeat(64), acknowledgedQpcTicks: 2_006_000, visualStateVersion: 2 }
    ]
  }), "utf8");
  return { directory, wpaSource, canonicalWpa, presentmon, lineage, electron, output: join(directory, "input-latency.json") };
}

function invoke(paths, minimumSamples = 2) {
  const arguments_ = [
    script,
    "--wpa-source", paths.wpaSource,
    "--presentmon", paths.presentmon,
    "--process-lineage", paths.lineage,
    "--electron", paths.electron,
    "--canonical-wpa", paths.canonicalWpa,
    "--out", paths.output,
    "--trace-session-id", traceSessionId
  ];
  if (minimumSamples !== undefined) arguments_.push("--minimum-samples", String(minimumSamples));
  return spawnSync(process.execPath, arguments_, { encoding: "utf8", timeout: 15_000 });
}

describe("merge-trace.mjs", () => {
  it("accepts a bounded explicit action ceiling for the full interaction soak", () => {
    const parsed = parseMergeTraceArgs([
      "--wpa-source", "wpa", "--presentmon", "present.csv", "--process-lineage", "lineage.json",
      "--electron", "marks.json", "--canonical-wpa", "canonical", "--out", "out.json",
      "--trace-session-id", traceSessionId, "--minimum-samples", "441", "--maximum-actions", "481"
    ]);
    expect(parsed).toMatchObject({ minimumSamples: 441, maximumActions: 481 });
    expect(() => parseMergeTraceArgs([
      "--wpa-source", "wpa", "--presentmon", "present.csv", "--process-lineage", "lineage.json",
      "--electron", "marks.json", "--canonical-wpa", "canonical", "--out", "out.json",
      "--trace-session-id", traceSessionId, "--minimum-samples", "400", "--maximum-actions", "1025"
    ])).toThrow(/maximum|action/i);
  });
  it("binds an input-coupled PresentMon frame to one qualified process-tree swap chain and displayed QPC", async () => {
    const paths = await fixture();
    const result = invoke(paths);
    expect(result.status, result.stderr).toBe(0);
    const merged = JSON.parse(await readFile(paths.output, "utf8"));
    expect(merged).toMatchObject({ schemaVersion: 2, qualificationPid: 4242, correlatedSampleCount: 2, clock: { domain: "qpc", frequencyHz: 1_000_000 } });
    expect(merged.samples).toEqual([
      { sequenceId: 1, acknowledgementIdSha256: "a".repeat(64), pointerQpcTicks: 1_000_000, acknowledgedQpcTicks: 1_005_000, presentQpcTicks: 1_015_000, pointerToAcknowledgementMs: 5, visibleLatencyMs: 15, visualStateVersion: 1 },
      { sequenceId: 2, acknowledgementIdSha256: "b".repeat(64), pointerQpcTicks: 2_000_000, acknowledgedQpcTicks: 2_006_000, presentQpcTicks: 2_020_000, pointerToAcknowledgementMs: 6, visibleLatencyMs: 20, visualStateVersion: 2 }
    ]);
    expect(await readFile(join(paths.canonicalWpa, "PointerEvents.csv"), "utf8")).toBe("ProcessId,QpcTimestamp\n4343,1000000\n4343,2000000\n");
    expect(await readFile(join(paths.canonicalWpa, "CompositorPresents.csv"), "utf8")).toBe("EmitterProcessId,ClientProcessId,QpcTimestamp\n4343,4343,1015000\n4343,4343,2020000\n");
    expect(JSON.stringify(merged)).not.toMatch(/application|swapchain|coordinate|pointerX|pointerY|targetRect/i);
  });

  it("rejects the former invented WPA client-PID/QPC layout", async () => {
    const paths = await fixture();
    await writeFile(join(paths.wpaSource, "client-present.csv"), "EmitterProcessId,ClientProcessId,QpcTimestamp\n888,4242,1015000\n", "utf8");
    const result = invoke(paths);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/WPA.*schema|export.*layout|diagnostic/i);
  });

  it("rejects WPA exports that do not prove the exact local provider descriptors", async () => {
    const paths = await fixture();
    await writeFile(join(paths.wpaSource, "pointer.csv"), `${wpaHeader}\n{8c416c79-d49b-4f01-a467-e56d3aa8234c},PointerMessageRetrieve,Start,141,4343,1000000\n`, "utf8");
    const result = invoke(paths);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/descriptor|PointerMessageRetrieve|diagnostic/i);
  });

  it("rejects a PresentMon process outside the captured qualification process tree", async () => {
    const paths = await fixture();
    await writeFile(paths.lineage, JSON.stringify({ schemaVersion: 1, rootProcessId: 4242, processIds: [4242] }), "utf8");
    const result = invoke(paths);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/process tree|lineage/i);
  });

  it("rejects a second bounded frame candidate instead of selecting a convenient present", async () => {
    const paths = await fixture();
    const duplicate = presentRow({ cpuStartQpc: 999_000, displayLatency: 17, inputLatency: 16 });
    const text = await readFile(paths.presentmon, "utf8");
    await writeFile(paths.presentmon, `${text.trim()}\n${duplicate}\n`, "utf8");
    const result = invoke(paths);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/ambiguous/i);
  });

  it("rejects correlations that cross swap chains even when each acknowledgement has one candidate", async () => {
    const paths = await fixture();
    await writeFile(paths.presentmon, `${presentMonHeader}\n${presentRow({ cpuStartQpc: 1_000_000, displayLatency: 15, inputLatency: 15 })}\n${presentRow({ swapChain: "0x0000000000000def", cpuStartQpc: 2_000_000, displayLatency: 20, inputLatency: 20 })}\n`, "utf8");
    const result = invoke(paths);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/swap chain|lineage/i);
  });

  it("rejects unknown PresentMon schemas and undisplayed or input-unbound frames", async () => {
    const paths = await fixture();
    await writeFile(paths.presentmon, `${presentMonHeader.replace("CPUStartQPC", "CPUStartTime")}\n${presentRow({ cpuStartQpc: 1_000_000, displayLatency: 15, inputLatency: 15 })}\n`, "utf8");
    const schema = invoke(paths);
    expect(schema.status).not.toBe(0);
    expect(schema.stderr).toMatch(/PresentMon.*schema/i);

    await writeFile(paths.presentmon, `${presentMonHeader}\n${presentRow({ cpuStartQpc: 1_000_000, displayLatency: "NA", inputLatency: "NA" })}\n`, "utf8");
    const missing = invoke(paths);
    expect(missing.status).not.toBe(0);
    expect(missing.stderr).toMatch(/too few|input.*display/i);
  });

  it("retains the 200-of-240 benchmark envelope and rejects more than 40 unmatched actions", async () => {
    const paths = await fixture();
    const acknowledgements = Array.from({ length: 240 }, (_, index) => ({
      sequenceId: index + 1,
      acknowledgementIdSha256: (index + 1).toString(16).padStart(64, "0"),
      acknowledgedQpcTicks: (index + 1) * 250_000,
      visualStateVersion: index + 1
    }));
    await writeFile(paths.electron, JSON.stringify({
      schemaVersion: 2, qualificationPid: 4242,
      clock: { domain: "qpc", frequencyHz: 1_000_000, traceSessionId },
      correlation: { maxPointerToAcknowledgementMs: 40, maxAcknowledgementToPresentMs: 40 }, acknowledgements
    }), "utf8");
    const correlated = acknowledgements.filter(({ sequenceId }) => sequenceId % 6 !== 0);
    await writeFile(paths.presentmon, `${presentMonHeader}\n${correlated.map(({ acknowledgedQpcTicks }) => presentRow({ cpuStartQpc: acknowledgedQpcTicks - 5_000, displayLatency: 15, inputLatency: 15 })).join("\n")}\n`, "utf8");
    const pass = invoke(paths, 200);
    expect(pass.status, pass.stderr).toBe(0);
    expect(JSON.parse(await readFile(paths.output, "utf8")).correlatedSampleCount).toBe(200);

    const firstTwelve = correlated.slice(0, 12);
    await rm(paths.output, { force: true });
    await rm(paths.canonicalWpa, { recursive: true, force: true });
    await writeFile(paths.presentmon, `${presentMonHeader}\n${firstTwelve.map(({ acknowledgedQpcTicks }) => presentRow({ cpuStartQpc: acknowledgedQpcTicks - 5_000, displayLatency: 15, inputLatency: 15 })).join("\n")}\n`, "utf8");
    const fail = invoke(paths, 12);
    expect(fail.status).not.toBe(0);
    expect(fail.stderr).toMatch(/more than 40 unmatched/i);
  });

  it("rejects duplicate acknowledgement identities, coordinate fields, and a different trace session", async () => {
    const paths = await fixture();
    const marks = JSON.parse(await readFile(paths.electron, "utf8"));
    marks.acknowledgements[1].acknowledgementIdSha256 = marks.acknowledgements[0].acknowledgementIdSha256;
    await writeFile(paths.electron, JSON.stringify(marks), "utf8");
    expect(invoke(paths).stderr).toMatch(/duplicate acknowledgement hash/i);
    marks.acknowledgements[1].acknowledgementIdSha256 = "b".repeat(64);
    marks.acknowledgements[0].pointerX = 10;
    await writeFile(paths.electron, JSON.stringify(marks), "utf8");
    expect(invoke(paths).stderr).toMatch(/coordinate/i);
    delete marks.acknowledgements[0].pointerX;
    marks.clock.traceSessionId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    await writeFile(paths.electron, JSON.stringify(marks), "utf8");
    expect(invoke(paths).stderr).toMatch(/trace session/i);
  });
});
