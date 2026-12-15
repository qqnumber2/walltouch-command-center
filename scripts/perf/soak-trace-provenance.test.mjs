import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, expect, it } from "vitest";

const roots = [];
afterEach(async () => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "walltouch-soak-provenance-")); roots.push(root);
  const wpa = join(root, "wpa-input-latency"); await mkdir(wpa);
  const trace = join(root, "input-latency.etl"); const marks = join(root, "electron-marks.json"); const output = join(root, "trace-provenance.json");
  await writeFile(trace, Buffer.from([1, 2, 3, 4]));
  await writeFile(marks, '{"schemaVersion":2}\n');
  await writeFile(join(wpa, "PointerEvents.csv"), "ProcessId,QpcTimestamp\n4242,1000\n");
  await writeFile(join(wpa, "CompositorPresents.csv"), "EmitterProcessId,ClientProcessId,QpcTimestamp\n5,4242,1010\n");
  return { root, wpa, trace, marks, output };
}

function invoke(paths) {
  return spawnSync(process.execPath, [resolve("scripts/perf/soak-trace-provenance.mjs"), "--root", paths.root, "--trace", paths.trace, "--marks", paths.marks, "--wpa", paths.wpa, "--trace-session-id", "12345678-1234-4234-8234-123456789abc", "--output", paths.output], { encoding: "utf8" });
}

it("writes strict privacy-safe hashes and exact WPA identities before raw deletion", async () => {
  const paths = await fixture(); const result = invoke(paths);
  expect(result.status, result.stderr).toBe(0);
  const provenance = JSON.parse(await readFile(paths.output, "utf8"));
  expect(provenance).toMatchObject({ schemaVersion: "walltouch-soak-trace-provenance-v1", traceSessionId: "12345678-1234-4234-8234-123456789abc" });
  expect(provenance.expectedTables).toEqual([
    { fileName: "PointerEvents.csv", header: "ProcessId,QpcTimestamp" },
    { fileName: "CompositorPresents.csv", header: "EmitterProcessId,ClientProcessId,QpcTimestamp" }
  ]);
  expect(provenance.rawArtifacts.map(({ path }) => path)).toEqual(["electron-marks.json", "input-latency.etl", "wpa-input-latency/CompositorPresents.csv", "wpa-input-latency/PointerEvents.csv"]);
  expect(provenance.rawArtifacts.find(({ path }) => path === "input-latency.etl")).toMatchObject({ byteLength: 4, sha256: hash(Buffer.from([1, 2, 3, 4])) });
  expect(JSON.stringify(provenance)).not.toContain(paths.root);
  await rm(paths.trace); await rm(paths.marks); await rm(paths.wpa, { recursive: true });
  const privacy = spawnSync(process.execPath, [resolve("scripts/perf/scan-performance-artifacts.mjs"), "--root", paths.root], { encoding: "utf8" });
  expect(privacy.status, privacy.stderr).toBe(0);
});

it("rejects an unexpected WPA table and refuses to overwrite provenance", async () => {
  const paths = await fixture(); await writeFile(join(paths.wpa, "Unexpected.csv"), "x\n");
  expect(invoke(paths).status).not.toBe(0);
  await rm(join(paths.wpa, "Unexpected.csv"));
  expect(invoke(paths).status).toBe(0);
  expect(invoke(paths).status).not.toBe(0);
});
