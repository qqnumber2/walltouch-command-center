import { EventEmitter } from "node:events";
import { access, mkdtemp, readFile, rename, rm, symlink, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  canonicalStringify,
  parseExportArguments,
  requestTouchTrialEvidence,
  writeTrackedTouchTrialEvidence
} from "./export-touch-trials.mjs";

const pipePath = String.raw`\\.\pipe\walltouch-qualification`;
const workflows = [
  "intentional-swipe", "ordinary-tap-near-swipe-axis", "edge-tap", "corner-tap", "damp-finger-tap", "directional-swipe",
  "home", "privacy", "provider-launch", "recipe", "photo", "news", "arrange-home"
];
const emptyCounters = () => ({
  attempts: 0, successes: 0,
  failureCategories: { "missed-contact": 0, "unintended-swipe": 0, "target-not-activated": 0, "wrong-direction": 0, "palm-command-commit": 0, "wake-command-commit": 0 },
  aboveMidpoint: 0, belowMidpoint: 0, leftHandAttempts: 0, rightHandAttempts: 0, palmContacts: 0, palmCommandCommits: 0, wakeContacts: 0, wakeCommandCommits: 0
});
const aggregate = {
  schemaVersion: "walltouch-touch-trials-v1",
  startedAt: "2026-08-31T12:00:00.000Z",
  updatedAt: "2026-08-31T12:00:00.000Z",
  testers: [], workflowTotals: workflows.map((workflow) => ({ workflow, ...emptyCounters() })),
  totals: emptyCounters()
};

const layoutFixtures = ["canonical", "sparse", "compact", "resized", "edge-dense"];
const failures = () => ({ "missed-contact": 0, "unintended-swipe": 0, "target-not-activated": 0, "wrong-direction": 0, "palm-command-commit": 0, "wake-command-commit": 0 });
const passingCounters = (workflow, layoutIndex) => {
  const totalAttempts = {
    "intentional-swipe": 40, "ordinary-tap-near-swipe-axis": 40, "edge-tap": 20,
    "corner-tap": 20, "damp-finger-tap": 20, "directional-swipe": 20
  }[workflow] ?? 10;
  const attempts = Math.floor(totalAttempts / layoutFixtures.length) + (layoutIndex < totalAttempts % layoutFixtures.length ? 1 : 0);
  return {
    attempts, successes: attempts, failureCategories: failures(), aboveMidpoint: 0, belowMidpoint: attempts,
    leftHandAttempts: layoutIndex % 2 === 0 ? attempts : 0, rightHandAttempts: layoutIndex % 2 === 0 ? 0 : attempts,
    palmContacts: 0, palmCommandCommits: 0, wakeContacts: 0, wakeCommandCommits: 0
  };
};
const addCounters = (target, source) => {
  for (const key of ["attempts", "successes", "aboveMidpoint", "belowMidpoint", "leftHandAttempts", "rightHandAttempts", "palmContacts", "palmCommandCommits", "wakeContacts", "wakeCommandCommits"]) target[key] += source[key];
  for (const key of Object.keys(target.failureCategories)) target.failureCategories[key] += source.failureCategories[key];
};

function passingAggregate() {
  const testers = Array.from({ length: 5 }, (_, index) => ({
    testerNumber: index + 1,
    startedAt: "2026-08-31T12:00:00.000Z",
    updatedAt: "2026-08-31T12:30:00.000Z",
    workflows: workflows.flatMap((workflow) => layoutFixtures.map((layoutFixture, layoutIndex) => ({
      workflow, layoutFixture, startedAt: "2026-08-31T12:00:00.000Z", updatedAt: "2026-08-31T12:30:00.000Z", ...passingCounters(workflow, layoutIndex)
    })))
  }));
  testers[0].workflows[0].palmContacts = 100;
  testers[0].workflows[0].wakeContacts = 100;
  const freshCounters = () => ({ attempts: 0, successes: 0, failureCategories: failures(), aboveMidpoint: 0, belowMidpoint: 0, leftHandAttempts: 0, rightHandAttempts: 0, palmContacts: 0, palmCommandCommits: 0, wakeContacts: 0, wakeCommandCommits: 0 });
  const workflowTotals = workflows.map((workflow) => ({ workflow, ...freshCounters() }));
  const totals = freshCounters();
  for (const tester of testers) for (const record of tester.workflows) {
    addCounters(workflowTotals.find((item) => item.workflow === record.workflow), record);
    addCounters(totals, record);
  }
  return {
    schemaVersion: "walltouch-touch-trials-v1",
    startedAt: "2026-08-31T12:00:00.000Z",
    updatedAt: "2026-08-31T12:30:00.000Z",
    testers,
    workflowTotals,
    totals
  };
}

class FakeSocket extends EventEmitter {
  writes = [];
  destroyed = false;
  write(value) { this.writes.push(value); }
  destroy() { this.destroyed = true; }
}

describe("touch trial exporter", () => {
  it("accepts only the exact aggregate pipe authority", () => {
    expect(parseExportArguments(["--pipe", pipePath])).toEqual({ pipePath, outputPath: undefined });
    expect(() => parseExportArguments(["--pipe", String.raw`\\server\pipe\walltouch-qualification`])).toThrow(/exact qualification pipe/i);
    expect(() => parseExportArguments(["--pipe", pipePath, "--reset"])).toThrow(/usage/i);
  });

  it("accepts only the exact tracked touch-evidence output after the exact pipe", () => {
    expect(parseExportArguments(["--pipe", pipePath, "--output", String.raw`docs\hardware\proof-touch-qualification.json`])).toEqual({
      pipePath,
      outputPath: String.raw`docs\hardware\proof-touch-qualification.json`
    });
    expect(() => parseExportArguments(["--output", String.raw`docs\hardware\proof-touch-qualification.json`, "--pipe", pipePath])).toThrow(/usage/i);
    expect(() => parseExportArguments(["--pipe", pipePath, "--output", String.raw`artifacts\touch\proof.json`])).toThrow(/exact tracked output/i);
    expect(() => parseExportArguments(["--pipe", pipePath, "--output", String.raw`docs\hardware\..\hardware\proof-touch-qualification.json`])).toThrow(/exact tracked output/i);
  });

  it("writes one canonical passing aggregate to only the approved tracked file", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-touch-export-"));
    try {
      const outputPath = String.raw`docs\hardware\proof-touch-qualification.json`;
      const resolved = await writeTrackedTouchTrialEvidence({ projectRoot, outputPath, evidence: passingAggregate() });
      expect(resolved).toBe(join(projectRoot, "docs", "hardware", "proof-touch-qualification.json"));
      const saved = await readFile(resolved, "utf8");
      expect(saved).toBe(`${canonicalStringify(passingAggregate())}\n`);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("refuses overwrite and preserves the previously accepted tracked evidence", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-touch-export-"));
    const outputPath = String.raw`docs\hardware\proof-touch-qualification.json`;
    try {
      await writeTrackedTouchTrialEvidence({ projectRoot, outputPath, evidence: passingAggregate() });
      const resolved = join(projectRoot, "docs", "hardware", "proof-touch-qualification.json");
      const original = await readFile(resolved, "utf8");
      await expect(writeTrackedTouchTrialEvidence({ projectRoot, outputPath, evidence: passingAggregate() })).rejects.toThrow(/already exists|overwrite/i);
      expect(await readFile(resolved, "utf8")).toBe(original);
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("fails closed before writing incomplete or privacy-unsafe aggregate evidence", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-touch-export-"));
    const outputPath = String.raw`docs\hardware\proof-touch-qualification.json`;
    const resolved = join(projectRoot, "docs", "hardware", "proof-touch-qualification.json");
    try {
      await expect(writeTrackedTouchTrialEvidence({ projectRoot, outputPath, evidence: aggregate })).rejects.toThrow(/threshold|tester count|qualification/i);
      await expect(writeTrackedTouchTrialEvidence({ projectRoot, outputPath, evidence: { ...passingAggregate(), freeText: "private" } })).rejects.toThrow(/forbidden|aggregate/i);
      await expect(readFile(resolved, "utf8")).rejects.toThrow();
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
    }
  });

  it("does not traverse a redirected docs directory or create output outside the project", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-touch-export-"));
    const redirectedRoot = await mkdtemp(join(tmpdir(), "walltouch-touch-redirect-"));
    try {
      await symlink(redirectedRoot, join(projectRoot, "docs"), "junction");
      await expect(writeTrackedTouchTrialEvidence({
        projectRoot,
        outputPath: String.raw`docs\hardware\proof-touch-qualification.json`,
        evidence: passingAggregate()
      })).rejects.toThrow(/real directories|escaped|redirect/i);
      await expect(readFile(join(redirectedRoot, "hardware", "proof-touch-qualification.json"), "utf8")).rejects.toThrow();
      await expect(access(join(redirectedRoot, "hardware"))).rejects.toThrow();
    } finally {
      await rm(projectRoot, { recursive: true, force: true });
      await rm(redirectedRoot, { recursive: true, force: true });
    }
  });

  it("holds and rechecks file identities when the hardware directory is swapped after open", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "walltouch-touch-export-"));
    const redirectedRoot = await mkdtemp(join(tmpdir(), "walltouch-touch-race-"));
    const hardware = join(projectRoot, "docs", "hardware");
    const movedHardware = join(projectRoot, "docs", "hardware-before-swap");
    try {
      await expect(writeTrackedTouchTrialEvidence({
        projectRoot,
        outputPath: String.raw`docs\hardware\proof-touch-qualification.json`,
        evidence: passingAggregate(),
        afterOpen: async () => {
          await rename(hardware, movedHardware);
          await symlink(redirectedRoot, hardware, "junction");
        }
      })).rejects.toThrow(/eperm|changed|identity|real directory|escaped/i);
      await expect(readFile(join(redirectedRoot, "proof-touch-qualification.json"), "utf8")).rejects.toThrow();
      await expect(readFile(join(hardware, "proof-touch-qualification.json"), "utf8")).rejects.toThrow();
      await expect(readFile(join(movedHardware, "proof-touch-qualification.json"), "utf8")).rejects.toThrow();
    } finally {
      try { await unlink(hardware); } catch { /* the failed swap can leave the original directory in place */ }
      await rm(projectRoot, { recursive: true, force: true });
      await rm(redirectedRoot, { recursive: true, force: true });
    }
  });

  it("requests export once and returns canonical JSON without reset or write commands", async () => {
    const socket = new FakeSocket();
    const connect = vi.fn((_path, callback) => { queueMicrotask(callback); return socket; });
    const pending = requestTouchTrialEvidence({ pipePath, connect, timeoutMs: 100 });
    await new Promise((resolve) => queueMicrotask(resolve));
    expect(socket.writes).toEqual(['{"schemaVersion":1,"type":"export"}\n']);
    socket.emit("data", Buffer.from(`${JSON.stringify(aggregate)}\n`));
    socket.emit("end");
    await expect(pending).resolves.toEqual(aggregate);
    expect(canonicalStringify({ z: 1, a: { y: 2, b: 1 } })).toBe('{"a":{"b":1,"y":2},"z":1}');
  });

  it.each(["coordinate", "path", "target", "content", "providerState", "freeText", "userIdentity"])("rejects forbidden field %s from an untrusted pipe", async (field) => {
    const socket = new FakeSocket();
    const pending = requestTouchTrialEvidence({ pipePath, connect: (_path, callback) => { queueMicrotask(callback); return socket; }, timeoutMs: 100 });
    await new Promise((resolve) => queueMicrotask(resolve));
    socket.emit("data", Buffer.from(`${JSON.stringify({ ...aggregate, [field]: "private" })}\n`));
    socket.emit("end");
    await expect(pending).rejects.toThrow(/forbidden|aggregate/i);
  });

  it("rejects unknown aggregate fields even when their names are not on the privacy denylist", async () => {
    const socket = new FakeSocket();
    const pending = requestTouchTrialEvidence({ pipePath, connect: (_path, callback) => { queueMicrotask(callback); return socket; }, timeoutMs: 100 });
    await new Promise((resolve) => queueMicrotask(resolve));
    socket.emit("data", Buffer.from(`${JSON.stringify({ ...aggregate, displayName: "Tester" })}\n`));
    socket.emit("end");
    await expect(pending).rejects.toThrow(/unknown|aggregate/i);
  });

  it("bounds response bytes and enforces a deadline", async () => {
    const oversized = new FakeSocket();
    const oversizedRequest = requestTouchTrialEvidence({ pipePath, connect: (_path, callback) => { queueMicrotask(callback); return oversized; }, timeoutMs: 100, maximumResponseBytes: 32 });
    await new Promise((resolve) => queueMicrotask(resolve));
    oversized.emit("data", Buffer.alloc(33));
    await expect(oversizedRequest).rejects.toThrow(/too large/i);

    const stalled = new FakeSocket();
    await expect(requestTouchTrialEvidence({ pipePath, connect: () => stalled, timeoutMs: 1 })).rejects.toThrow(/timed out/i);
    expect(stalled.destroyed).toBe(true);
  });
});
