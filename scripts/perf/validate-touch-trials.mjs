import { lstat, readFile, realpath } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const workflows = [
  "intentional-swipe", "ordinary-tap-near-swipe-axis", "edge-tap", "corner-tap", "damp-finger-tap", "directional-swipe",
  "home", "privacy", "provider-launch", "recipe", "photo", "news", "arrange-home"
];
const layoutFixtures = ["canonical", "sparse", "compact", "resized", "edge-dense"];
const physicalAttempts = { "intentional-swipe": 40, "ordinary-tap-near-swipe-axis": 40, "edge-tap": 20, "corner-tap": 20, "damp-finger-tap": 20, "directional-swipe": 20 };
const routineWorkflows = ["home", "privacy", "provider-launch", "recipe", "photo", "news", "arrange-home"];
const failureCategories = ["missed-contact", "unintended-swipe", "target-not-activated", "wrong-direction", "palm-command-commit", "wake-command-commit"];
const counterKeys = ["attempts", "successes", "aboveMidpoint", "belowMidpoint", "leftHandAttempts", "rightHandAttempts", "palmContacts", "palmCommandCommits", "wakeContacts", "wakeCommandCommits"];
const forbiddenKeys = new Set(["coordinate", "coordinates", "path", "paths", "target", "targets", "content", "provider", "providerstate", "freetext", "useridentity"]);
const isoTimestamp = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const privacySensitiveString = /(?:^[\\/]|^~[\\/]|[a-z]:[\\/]|\\\\[^\\\s]+\\|\/(?:users|home)\/|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\b(?:bearer|password|secret|api[_ -]?key|auth(?:entication)?[_ -]?token)\b)/i;

function assertAggregateOnly(value) {
  if (typeof value === "string" && privacySensitiveString.test(value)) throw new Error("Touch evidence contains a privacy-sensitive string");
  if (value === null || typeof value !== "object") return;
  if (Array.isArray(value)) return value.forEach(assertAggregateOnly);
  for (const [key, child] of Object.entries(value)) {
    if (forbiddenKeys.has(key.replace(/[^a-z]/gi, "").toLowerCase())) throw new Error(`Touch evidence contains forbidden field ${key}`);
    assertAggregateOnly(child);
  }
}

function assertTimestamp(value, label) {
  const match = typeof value === "string" ? isoTimestamp.exec(value) : null;
  if (match === null || !Number.isFinite(Date.parse(value))) throw new Error(`${label} must be an ISO-8601 timestamp with an explicit offset`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > daysInMonth[month - 1]) throw new Error(`${label} must be an ISO-8601 timestamp with an explicit offset`);
  return Date.parse(value);
}

function assertExactKeys(value, keys, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object`);
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${label} has unknown or missing fields`);
}

function assertCounters(value, label) {
  assertExactKeys(value, [...counterKeys, "failureCategories"], label);
  assertExactKeys(value.failureCategories, failureCategories, `${label}.failureCategories`);
  for (const key of counterKeys) if (!Number.isSafeInteger(value[key]) || value[key] < 0) throw new Error(`${label}.${key} must be a non-negative safe integer`);
  for (const key of failureCategories) if (!Number.isSafeInteger(value.failureCategories[key]) || value.failureCategories[key] < 0) throw new Error(`${label}.failureCategories.${key} must be a non-negative safe integer`);
  const classifiedFailures = failureCategories.slice(0, 4).reduce((sum, key) => sum + value.failureCategories[key], 0);
  if (value.successes + classifiedFailures !== value.attempts) throw new Error(`${label}.successes plus classified failures must equal attempts`);
  if (value.aboveMidpoint + value.belowMidpoint !== value.attempts) throw new Error(`${label} every attempt requires exactly one midpoint classification`);
  if (value.leftHandAttempts + value.rightHandAttempts !== value.attempts) throw new Error(`${label} every attempt requires exactly one hand classification`);
  if (value.palmCommandCommits !== value.failureCategories["palm-command-commit"] || value.palmCommandCommits > value.palmContacts) throw new Error(`${label} palm command commits are inconsistent`);
  if (value.wakeCommandCommits !== value.failureCategories["wake-command-commit"] || value.wakeCommandCommits > value.wakeContacts) throw new Error(`${label} wake command commits are inconsistent`);
}

function hasCounterActivity(value) {
  return value.attempts > 0
    || value.palmContacts > 0
    || value.wakeContacts > 0
    || failureCategories.some((key) => value.failureCategories[key] > 0);
}

function emptyCounters() {
  return { attempts: 0, successes: 0, failureCategories: Object.fromEntries(failureCategories.map((key) => [key, 0])), aboveMidpoint: 0, belowMidpoint: 0, leftHandAttempts: 0, rightHandAttempts: 0, palmContacts: 0, palmCommandCommits: 0, wakeContacts: 0, wakeCommandCommits: 0 };
}

function add(target, source) {
  for (const key of counterKeys) target[key] += source[key];
  for (const key of failureCategories) target.failureCategories[key] += source.failureCategories[key];
}

function countersEqual(left, right) {
  return counterKeys.every((key) => left[key] === right[key])
    && failureCategories.every((key) => left.failureCategories[key] === right.failureCategories[key]);
}

function ratio(numerator, denominator) {
  return denominator === 0 ? 0 : numerator / denominator;
}

export function assertTouchTrialEvidenceShape(evidence) {
  assertAggregateOnly(evidence);
  assertExactKeys(evidence, ["schemaVersion", "startedAt", "updatedAt", "testers", "workflowTotals", "totals"], "evidence");
  if (evidence.schemaVersion !== "walltouch-touch-trials-v1") throw new Error("Unsupported touch evidence schema");
  if (!Array.isArray(evidence.testers) || !Array.isArray(evidence.workflowTotals)) throw new Error("Touch evidence arrays are required");
  const evidenceStartedAt = assertTimestamp(evidence.startedAt, "evidence.startedAt");
  const evidenceUpdatedAt = assertTimestamp(evidence.updatedAt, "evidence.updatedAt");
  if (evidenceUpdatedAt < evidenceStartedAt) throw new Error("Evidence timestamp order is incoherent");
  if (evidence.testers.length > 5) throw new Error("Touch evidence supports at most five testers");
  const testerNumbers = new Set();
  for (const tester of evidence.testers) {
    assertExactKeys(tester, ["testerNumber", "startedAt", "updatedAt", "workflows"], "tester");
    if (!Number.isSafeInteger(tester.testerNumber) || tester.testerNumber < 1 || tester.testerNumber > 5 || testerNumbers.has(tester.testerNumber)) throw new Error("Tester numbers must be unique integers from 1 through 5");
    testerNumbers.add(tester.testerNumber);
    const testerStartedAt = assertTimestamp(tester.startedAt, `tester ${tester.testerNumber}.startedAt`);
    const testerUpdatedAt = assertTimestamp(tester.updatedAt, `tester ${tester.testerNumber}.updatedAt`);
    if (testerStartedAt < evidenceStartedAt || testerUpdatedAt < testerStartedAt || testerUpdatedAt > evidenceUpdatedAt) throw new Error(`Tester ${tester.testerNumber} timestamp order is incoherent`);
    if (!Array.isArray(tester.workflows) || tester.workflows.length !== workflows.length * layoutFixtures.length) throw new Error("Each tester must contain every workflow and layout fixture combination exactly once");
    const seen = new Set();
    for (const record of tester.workflows) {
      assertExactKeys(record, ["workflow", "layoutFixture", "startedAt", "updatedAt", ...counterKeys, "failureCategories"], "workflow record");
      const combination = `${record.workflow}:${record.layoutFixture}`;
      if (!workflows.includes(record.workflow) || !layoutFixtures.includes(record.layoutFixture) || seen.has(combination)) throw new Error("Each tester must contain every workflow and layout fixture combination exactly once");
      seen.add(combination);
      if ((record.startedAt === null) !== (record.updatedAt === null)) throw new Error(`Workflow ${combination} timestamp order is incoherent`);
      if (hasCounterActivity(record) && record.startedAt === null) throw new Error(`Nonempty workflow ${combination} requires timestamps`);
      if (!hasCounterActivity(record) && record.startedAt !== null) throw new Error(`Empty workflow ${combination} cannot contain timestamps`);
      if (record.startedAt !== null && record.updatedAt !== null) {
        const recordStartedAt = assertTimestamp(record.startedAt, `workflow ${combination}.startedAt`);
        const recordUpdatedAt = assertTimestamp(record.updatedAt, `workflow ${combination}.updatedAt`);
        if (recordStartedAt < testerStartedAt || recordUpdatedAt < recordStartedAt || recordUpdatedAt > testerUpdatedAt) throw new Error(`Workflow ${combination} timestamp order is incoherent`);
      }
      assertCounters(Object.fromEntries([...counterKeys, "failureCategories"].map((key) => [key, record[key]])), `workflow ${record.workflow}`);
    }
  }
  if (evidence.workflowTotals.length !== workflows.length) throw new Error("Workflow totals must contain every workflow exactly once");
  const totalWorkflows = new Set();
  for (const total of evidence.workflowTotals) {
    assertExactKeys(total, ["workflow", ...counterKeys, "failureCategories"], "workflow total");
    if (!workflows.includes(total.workflow) || totalWorkflows.has(total.workflow)) throw new Error("Workflow totals must contain every workflow exactly once");
    totalWorkflows.add(total.workflow);
    assertCounters(Object.fromEntries([...counterKeys, "failureCategories"].map((key) => [key, total[key]])), `workflow total ${total.workflow}`);
  }
  assertCounters(evidence.totals, "totals");

  const recomputedByWorkflow = new Map(workflows.map((workflow) => [workflow, emptyCounters()]));
  const recomputedTotal = emptyCounters();
  for (const tester of evidence.testers) for (const record of tester.workflows) {
    add(recomputedByWorkflow.get(record.workflow), record);
    add(recomputedTotal, record);
  }
  for (const supplied of evidence.workflowTotals) {
    if (!countersEqual(recomputedByWorkflow.get(supplied.workflow), supplied)) throw new Error("Supplied workflow totals do not match tester counters");
  }
  if (!countersEqual(recomputedTotal, evidence.totals)) throw new Error("Supplied totals do not match tester counters");
  return evidence;
}

export function validateTouchTrials(evidence) {
  assertTouchTrialEvidenceShape(evidence);
  const violations = [];
  if (evidence.testers.length !== 5) violations.push(`tester count must equal 5, received ${evidence.testers.length}`);
  for (const tester of evidence.testers) {
    for (const [workflow, expected] of Object.entries(physicalAttempts)) {
      const attempts = tester.workflows?.filter((item) => item.workflow === workflow).reduce((sum, item) => sum + item.attempts, 0) ?? 0;
      if (attempts !== expected) violations.push(`Tester ${tester.testerNumber} ${workflow} attempts must equal ${expected}`);
    }
    for (const record of tester.workflows) {
      if (record.attempts === 0) violations.push(`Tester ${tester.testerNumber} ${record.workflow} ${record.layoutFixture} must include at least one attempt`);
    }
    const routine = tester.workflows?.filter((item) => routineWorkflows.includes(item.workflow)) ?? [];
    const attempted = routine.reduce((sum, item) => sum + item.attempts, 0);
    const below = routine.reduce((sum, item) => sum + item.belowMidpoint, 0);
    if (attempted === 0 || ratio(below, attempted) < 0.9) violations.push(`Tester ${tester.testerNumber} lower-midpoint ratio must be at least 90 percent`);
  }
  const totalFor = (workflow) => evidence.workflowTotals.find((item) => item.workflow === workflow) ?? emptyCounters();
  const intended = [totalFor("intentional-swipe"), totalFor("directional-swipe")];
  const intendedAttempts = intended.reduce((sum, item) => sum + item.attempts, 0);
  const intendedSuccesses = intended.reduce((sum, item) => sum + item.successes, 0);
  if (ratio(intendedSuccesses, intendedAttempts) < 0.98) violations.push("intended swipe success must be at least 98 percent");
  const ordinary = totalFor("ordinary-tap-near-swipe-axis");
  if (ratio(ordinary.failureCategories["unintended-swipe"], ordinary.attempts) >= 0.005) violations.push("ordinary-tap conversion to swipe must be below 0.5 percent");
  for (const workflow of ["edge-tap", "corner-tap", "damp-finger-tap"]) {
    const total = totalFor(workflow);
    if (ratio(total.successes, total.attempts) < 0.99) violations.push(`${workflow} target activation must be at least 99 percent`);
  }
  for (const workflow of routineWorkflows) {
    const total = totalFor(workflow);
    const attempted = total.attempts;
    if (attempted === 0 || ratio(total.belowMidpoint, attempted) < 0.9) violations.push(`${workflow} lower-midpoint ratio must be at least 90 percent`);
  }
  const routineTotals = routineWorkflows.map(totalFor);
  const routineAttempts = routineTotals.reduce((sum, item) => sum + item.attempts, 0);
  const routineBelow = routineTotals.reduce((sum, item) => sum + item.belowMidpoint, 0);
  if (routineAttempts === 0 || ratio(routineBelow, routineAttempts) < 0.9) violations.push("aggregate lower-midpoint ratio must be at least 90 percent");
  if (evidence.totals.leftHandAttempts === 0 || evidence.totals.rightHandAttempts === 0) violations.push("both left and right hands must be represented");
  if (evidence.totals.palmContacts !== 100) violations.push(`palm contacts must equal 100, received ${evidence.totals.palmContacts}`);
  if (evidence.totals.palmCommandCommits !== 0) violations.push("palm command commits must be zero");
  if (evidence.totals.wakeContacts !== 100) violations.push(`wake contacts must equal 100, received ${evidence.totals.wakeContacts}`);
  if (evidence.totals.wakeCommandCommits !== 0) violations.push("wake command commits must be zero");
  return { verdict: violations.length === 0 ? "PASS" : "FAIL", violations };
}

export async function loadTouchTrialEvidence(file, maximumBytes = 1_048_576) {
  const info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error("Touch evidence must be a regular non-symlink file");
  if (info.size > maximumBytes) throw new Error("Touch evidence file is too large");
  await realpath(file);
  return JSON.parse(await readFile(file, "utf8"));
}

async function main() {
  if (process.argv.length !== 3) throw new Error("Usage: validate-touch-trials.mjs <aggregate-evidence.json>");
  const result = validateTouchTrials(await loadTouchTrialEvidence(process.argv[2]));
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (result.verdict !== "PASS") process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
