import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadTouchTrialEvidence, validateTouchTrials } from "./validate-touch-trials.mjs";

const workflows = [
  "intentional-swipe", "ordinary-tap-near-swipe-axis", "edge-tap", "corner-tap", "damp-finger-tap", "directional-swipe",
  "home", "privacy", "provider-launch", "recipe", "photo", "news", "arrange-home"
];
const layoutFixtures = ["canonical", "sparse", "compact", "resized", "edge-dense"];
const failures = () => ({ "missed-contact": 0, "unintended-swipe": 0, "target-not-activated": 0, "wrong-direction": 0, "palm-command-commit": 0, "wake-command-commit": 0 });
const counters = (workflow, layoutIndex) => {
  const totalAttempts = {
    "intentional-swipe": 40, "ordinary-tap-near-swipe-axis": 40, "edge-tap": 20,
    "corner-tap": 20, "damp-finger-tap": 20, "directional-swipe": 20
  }[workflow] ?? 10;
  const attempts = Math.floor(totalAttempts / layoutFixtures.length) + (layoutIndex < totalAttempts % layoutFixtures.length ? 1 : 0);
  const successes = attempts;
  return { attempts, successes, failureCategories: failures(), aboveMidpoint: 0, belowMidpoint: attempts, leftHandAttempts: layoutIndex % 2 === 0 ? attempts : 0, rightHandAttempts: layoutIndex % 2 === 0 ? 0 : attempts, palmContacts: 0, palmCommandCommits: 0, wakeContacts: 0, wakeCommandCommits: 0 };
};
const add = (target, source) => {
  for (const key of ["attempts", "successes", "aboveMidpoint", "belowMidpoint", "leftHandAttempts", "rightHandAttempts", "palmContacts", "palmCommandCommits", "wakeContacts", "wakeCommandCommits"]) target[key] += source[key];
  for (const key of Object.keys(target.failureCategories)) target.failureCategories[key] += source.failureCategories[key];
};

function passingEvidence() {
  const testers = Array.from({ length: 5 }, (_, index) => ({
    testerNumber: index + 1, startedAt: "2026-08-31T12:00:00.000Z", updatedAt: "2026-08-31T12:30:00.000Z",
    workflows: workflows.flatMap((workflow) => layoutFixtures.map((layoutFixture, layoutIndex) => ({ workflow, layoutFixture, startedAt: "2026-08-31T12:00:00.000Z", updatedAt: "2026-08-31T12:30:00.000Z", ...counters(workflow, layoutIndex) })))
  }));
  testers[0].workflows[0].palmContacts = 100;
  testers[0].workflows[0].wakeContacts = 100;
  const empty = () => ({ attempts: 0, successes: 0, failureCategories: failures(), aboveMidpoint: 0, belowMidpoint: 0, leftHandAttempts: 0, rightHandAttempts: 0, palmContacts: 0, palmCommandCommits: 0, wakeContacts: 0, wakeCommandCommits: 0 });
  const workflowTotals = workflows.map((workflow) => ({ workflow, ...empty() }));
  const totals = empty();
  for (const tester of testers) for (const record of tester.workflows) {
    add(workflowTotals.find((item) => item.workflow === record.workflow), record);
    add(totals, record);
  }
  return { schemaVersion: "walltouch-touch-trials-v1", startedAt: "2026-08-31T12:00:00.000Z", updatedAt: "2026-08-31T12:30:00.000Z", testers, workflowTotals, totals };
}

function recompute(evidence) {
  const empty = () => ({ attempts: 0, successes: 0, failureCategories: failures(), aboveMidpoint: 0, belowMidpoint: 0, leftHandAttempts: 0, rightHandAttempts: 0, palmContacts: 0, palmCommandCommits: 0, wakeContacts: 0, wakeCommandCommits: 0 });
  evidence.workflowTotals = workflows.map((workflow) => ({ workflow, ...empty() }));
  evidence.totals = empty();
  for (const tester of evidence.testers) for (const record of tester.workflows) {
    add(evidence.workflowTotals.find((item) => item.workflow === record.workflow), record);
    add(evidence.totals, record);
  }
}

describe("touch trial validator", () => {
  it("accepts the exact five-tester counts, physical thresholds, lower-half ratios, palm and wake gates", () => {
    expect(validateTouchTrials(passingEvidence())).toEqual({ verdict: "PASS", violations: [] });
  });

  it("rejects omitted midpoint or hand classifications and requires both hands", () => {
    const missing = passingEvidence();
    missing.testers[0].workflows[0].belowMidpoint -= 1;
    recompute(missing);
    expect(() => validateTouchTrials(missing)).toThrow(/midpoint classification/i);

    const oneHand = passingEvidence();
    for (const tester of oneHand.testers) for (const record of tester.workflows) {
      record.leftHandAttempts = record.attempts;
      record.rightHandAttempts = 0;
    }
    recompute(oneHand);
    expect(validateTouchTrials(oneHand).violations).toContain("both left and right hands must be represented");
  });

  it("reports every threshold violation instead of stopping at the first", () => {
    const evidence = passingEvidence();
    const shortSwipe = evidence.testers[0].workflows.find((item) => item.workflow === "intentional-swipe");
    shortSwipe.attempts -= 1;
    shortSwipe.successes -= 1;
    shortSwipe.belowMidpoint -= 1;
    shortSwipe.leftHandAttempts -= 1;
    const convertedTap = evidence.testers[1].workflows.find((item) => item.workflow === "ordinary-tap-near-swipe-axis");
    convertedTap.successes -= 1;
    convertedTap.failureCategories["unintended-swipe"] = 1;
    evidence.testers[0].workflows[0].palmContacts = 99;
    evidence.testers[0].workflows[0].wakeCommandCommits = 1;
    evidence.testers[0].workflows[0].failureCategories["wake-command-commit"] = 1;
    recompute(evidence);
    const result = validateTouchTrials(evidence);
    expect(result.verdict).toBe("FAIL");
    expect(result.violations.join("\n")).toMatch(/Tester 1 intentional-swipe attempts.*40/);
    expect(result.violations.join("\n")).toMatch(/ordinary-tap conversion/);
    expect(result.violations.join("\n")).toMatch(/palm contacts.*100/);
    expect(result.violations.join("\n")).toMatch(/wake command commits.*zero/);
  });

  it("rejects a missing workflow and finite-layout combination for any tester", () => {
    const evidence = passingEvidence();
    evidence.testers[2].workflows = evidence.testers[2].workflows.filter((record) => !(record.workflow === "news" && record.layoutFixture === "compact"));
    recompute(evidence);
    expect(() => validateTouchTrials(evidence)).toThrow(/workflow and layout fixture combination/i);
  });

  it("rejects non-aggregate fields and inconsistent supplied totals", () => {
    expect(() => validateTouchTrials({ ...passingEvidence(), coordinate: { x: 1, y: 2 } })).toThrow(/forbidden field/i);
    const evidence = passingEvidence();
    evidence.totals.palmContacts += 1;
    expect(() => validateTouchTrials(evidence)).toThrow(/do not match/i);
  });

  it("rejects duplicate tester ordinals and impossible counters", () => {
    const duplicate = passingEvidence();
    duplicate.testers[1].testerNumber = 1;
    expect(() => validateTouchTrials(duplicate)).toThrow(/tester number/i);
    const impossible = passingEvidence();
    impossible.testers[0].workflows[0].successes = impossible.testers[0].workflows[0].attempts + 1;
    recompute(impossible);
    expect(() => validateTouchTrials(impossible)).toThrow(/successes/i);
  });

  it("rejects non-ISO touch-record timestamps", () => {
    const evidence = passingEvidence();
    evidence.testers[0].workflows[0].startedAt = "August 31, 2026 noon";
    expect(() => validateTouchTrials(evidence)).toThrow(/ISO-8601/i);
  });

  it("rejects impossible ISO calendar dates", () => {
    const evidence = passingEvidence();
    evidence.testers[0].workflows[0].startedAt = "2026-02-31T12:00:00.000Z";
    expect(() => validateTouchTrials(evidence)).toThrow(/ISO-8601/i);
  });

  it("rejects incoherent evidence, tester, and record timestamp ordering", () => {
    const evidence = passingEvidence();
    evidence.testers[0].workflows[0].updatedAt = "2026-08-31T11:59:59.000Z";
    expect(() => validateTouchTrials(evidence)).toThrow(/timestamp order/i);
  });

  it("requires timestamps for every nonempty workflow and layout record", () => {
    const evidence = passingEvidence();
    evidence.testers[0].workflows[0].startedAt = null;
    evidence.testers[0].workflows[0].updatedAt = null;
    expect(() => validateTouchTrials(evidence)).toThrow(/nonempty workflow.*timestamps/i);
  });

  it.each([
    "C:\\Users\\person\\private.json",
    "/var/log/walltouch/private.json",
    "person@example.com",
    "Bearer abcdefghijklmnopqrstuvwxyz012345"
  ])("rejects privacy-sensitive evidence string %s", (value) => {
    const evidence = passingEvidence();
    evidence.testers[0].workflows[0].startedAt = value;
    expect(() => validateTouchTrials(evidence)).toThrow(/privacy-sensitive string/i);
  });

  it("loads only a bounded regular JSON fixture", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-touch-validator-"));
    const file = join(directory, "evidence.json");
    await writeFile(file, JSON.stringify(passingEvidence()));
    await expect(loadTouchTrialEvidence(file)).resolves.toMatchObject({ schemaVersion: "walltouch-touch-trials-v1" });
    await writeFile(file, "x".repeat(1_048_577));
    await expect(loadTouchTrialEvidence(file)).rejects.toThrow(/too large/i);
  });
});
