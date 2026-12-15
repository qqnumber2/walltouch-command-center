import { z } from "zod";
import { qualificationLayoutFixtureIds, type QualificationLayoutFixtureId } from "./homeLayout";

export const touchTrialWorkflows = [
  "intentional-swipe",
  "ordinary-tap-near-swipe-axis",
  "edge-tap",
  "corner-tap",
  "damp-finger-tap",
  "directional-swipe",
  "home",
  "privacy",
  "provider-launch",
  "recipe",
  "photo",
  "news",
  "arrange-home"
] as const;
export type TouchTrialWorkflow = (typeof touchTrialWorkflows)[number];

export const touchTrialHands = ["left", "right"] as const;
export type TouchTrialHand = (typeof touchTrialHands)[number];

export const touchTrialFailureCategories = [
  "missed-contact",
  "unintended-swipe",
  "target-not-activated",
  "wrong-direction",
  "palm-command-commit",
  "wake-command-commit"
] as const;
export type TouchTrialFailureCategory = (typeof touchTrialFailureCategories)[number];

const count = z.number().int().nonnegative().finite();
const timestamp = z.string().datetime({ offset: true });

const failureCountersSchema = z.strictObject(Object.fromEntries(
  touchTrialFailureCategories.map((category) => [category, count])
) as Record<TouchTrialFailureCategory, typeof count>);

const touchTrialCounterShape = {
  attempts: count,
  successes: count,
  failureCategories: failureCountersSchema,
  aboveMidpoint: count,
  belowMidpoint: count,
  leftHandAttempts: count,
  rightHandAttempts: count,
  palmContacts: count,
  palmCommandCommits: count,
  wakeContacts: count,
  wakeCommandCommits: count
};

interface CounterValues {
  attempts: number;
  successes: number;
  failureCategories: Record<TouchTrialFailureCategory, number>;
  aboveMidpoint: number;
  belowMidpoint: number;
  leftHandAttempts: number;
  rightHandAttempts: number;
  palmContacts: number;
  palmCommandCommits: number;
  wakeContacts: number;
  wakeCommandCommits: number;
}

function validateCounterRelationships(counters: CounterValues, ctx: z.RefinementCtx): void {
  const classifiedFailures = counters.failureCategories["missed-contact"]
    + counters.failureCategories["unintended-swipe"]
    + counters.failureCategories["target-not-activated"]
    + counters.failureCategories["wrong-direction"];
  if (counters.successes + classifiedFailures !== counters.attempts) ctx.addIssue({ code: "custom", path: ["successes"], message: "Success and failure counters must equal attempts" });
  if (counters.aboveMidpoint + counters.belowMidpoint !== counters.attempts) ctx.addIssue({ code: "custom", path: ["belowMidpoint"], message: "Every attempt requires exactly one midpoint classification" });
  if (counters.leftHandAttempts + counters.rightHandAttempts !== counters.attempts) ctx.addIssue({ code: "custom", path: ["rightHandAttempts"], message: "Every attempt requires exactly one hand classification" });
  if (counters.palmCommandCommits !== counters.failureCategories["palm-command-commit"] || counters.palmCommandCommits > counters.palmContacts) ctx.addIssue({ code: "custom", path: ["palmCommandCommits"], message: "Palm command commits must match failures and cannot exceed contacts" });
  if (counters.wakeCommandCommits !== counters.failureCategories["wake-command-commit"] || counters.wakeCommandCommits > counters.wakeContacts) ctx.addIssue({ code: "custom", path: ["wakeCommandCommits"], message: "Wake command commits must match failures and cannot exceed contacts" });
}

function hasCounterActivity(counters: CounterValues): boolean {
  return counters.attempts > 0
    || counters.palmContacts > 0
    || counters.wakeContacts > 0
    || touchTrialFailureCategories.some((category) => counters.failureCategories[category] > 0);
}

export const touchTrialCountersSchema = z.strictObject(touchTrialCounterShape).superRefine(validateCounterRelationships);
export type TouchTrialCounters = z.infer<typeof touchTrialCountersSchema>;

export const touchTrialWorkflowRecordSchema = z.strictObject({
  workflow: z.enum(touchTrialWorkflows),
  layoutFixture: z.enum(qualificationLayoutFixtureIds),
  startedAt: timestamp.nullable(),
  updatedAt: timestamp.nullable(),
  ...touchTrialCounterShape
}).superRefine((record, ctx) => {
  validateCounterRelationships(record, ctx);
  if ((record.startedAt === null) !== (record.updatedAt === null)) ctx.addIssue({ code: "custom", path: ["updatedAt"], message: "Workflow timestamps must both be null or both be present" });
  if (hasCounterActivity(record) && record.startedAt === null) ctx.addIssue({ code: "custom", path: ["startedAt"], message: "Nonempty workflow records require timestamps" });
  if (!hasCounterActivity(record) && record.startedAt !== null) ctx.addIssue({ code: "custom", path: ["startedAt"], message: "Empty workflow records cannot contain timestamps" });
  if (record.startedAt !== null && record.updatedAt !== null && Date.parse(record.updatedAt) < Date.parse(record.startedAt)) ctx.addIssue({ code: "custom", path: ["updatedAt"], message: "Workflow timestamp order is incoherent" });
});
export type TouchTrialWorkflowRecord = z.infer<typeof touchTrialWorkflowRecordSchema>;

export const touchTrialTesterSchema = z.strictObject({
  testerNumber: z.number().int().min(1).max(5),
  startedAt: timestamp,
  updatedAt: timestamp,
  workflows: z.array(touchTrialWorkflowRecordSchema).length(touchTrialWorkflows.length * qualificationLayoutFixtureIds.length)
}).superRefine((tester, ctx) => {
  const combinations = new Set(tester.workflows.map((item) => `${item.workflow}:${item.layoutFixture}`));
  if (combinations.size !== touchTrialWorkflows.length * qualificationLayoutFixtureIds.length) {
    ctx.addIssue({ code: "custom", path: ["workflows"], message: "Every workflow and layout fixture combination must appear exactly once" });
  }
  if (Date.parse(tester.updatedAt) < Date.parse(tester.startedAt)) ctx.addIssue({ code: "custom", path: ["updatedAt"], message: "Tester timestamp order is incoherent" });
  for (const [index, record] of tester.workflows.entries()) {
    if (record.startedAt !== null && Date.parse(record.startedAt) < Date.parse(tester.startedAt)) ctx.addIssue({ code: "custom", path: ["workflows", index, "startedAt"], message: "Workflow starts before tester" });
    if (record.updatedAt !== null && Date.parse(record.updatedAt) > Date.parse(tester.updatedAt)) ctx.addIssue({ code: "custom", path: ["workflows", index, "updatedAt"], message: "Workflow ends after tester" });
  }
});
export type TouchTrialTester = z.infer<typeof touchTrialTesterSchema>;

export const touchTrialStateSchema = z.strictObject({
  schemaVersion: z.literal("walltouch-touch-trials-v1"),
  startedAt: timestamp,
  updatedAt: timestamp,
  activeTesterNumber: z.number().int().min(1).max(5).nullable(),
  testers: z.array(touchTrialTesterSchema).max(5)
}).superRefine((state, ctx) => {
  if (Date.parse(state.updatedAt) < Date.parse(state.startedAt)) ctx.addIssue({ code: "custom", path: ["updatedAt"], message: "State timestamp order is incoherent" });
  for (const [index, tester] of state.testers.entries()) {
    if (Date.parse(tester.startedAt) < Date.parse(state.startedAt)) ctx.addIssue({ code: "custom", path: ["testers", index, "startedAt"], message: "Tester starts before state" });
    if (Date.parse(tester.updatedAt) > Date.parse(state.updatedAt)) ctx.addIssue({ code: "custom", path: ["testers", index, "updatedAt"], message: "Tester ends after state" });
  }
});
export type TouchTrialState = z.infer<typeof touchTrialStateSchema>;

const aggregateWorkflowSchema = z.strictObject({
  workflow: z.enum(touchTrialWorkflows),
  ...touchTrialCounterShape
}).superRefine(validateCounterRelationships);

export const touchTrialEvidenceSchema = z.strictObject({
  schemaVersion: z.literal("walltouch-touch-trials-v1"),
  startedAt: timestamp,
  updatedAt: timestamp,
  testers: z.array(touchTrialTesterSchema).max(5),
  workflowTotals: z.array(aggregateWorkflowSchema).length(touchTrialWorkflows.length),
  totals: touchTrialCountersSchema
}).superRefine((evidence, ctx) => {
  const recomputed = aggregateTesters(evidence.testers);
  if (JSON.stringify(recomputed.workflowTotals) !== JSON.stringify(evidence.workflowTotals)) {
    ctx.addIssue({ code: "custom", path: ["workflowTotals"], message: "Workflow totals do not match tester counters" });
  }
  if (JSON.stringify(recomputed.totals) !== JSON.stringify(evidence.totals)) {
    ctx.addIssue({ code: "custom", path: ["totals"], message: "Totals do not match tester counters" });
  }
  if (Date.parse(evidence.updatedAt) < Date.parse(evidence.startedAt)) ctx.addIssue({ code: "custom", path: ["updatedAt"], message: "Evidence timestamp order is incoherent" });
  for (const [index, tester] of evidence.testers.entries()) {
    if (Date.parse(tester.startedAt) < Date.parse(evidence.startedAt)) ctx.addIssue({ code: "custom", path: ["testers", index, "startedAt"], message: "Tester starts before evidence" });
    if (Date.parse(tester.updatedAt) > Date.parse(evidence.updatedAt)) ctx.addIssue({ code: "custom", path: ["testers", index, "updatedAt"], message: "Tester ends after evidence" });
  }
});
export type TouchTrialEvidence = z.infer<typeof touchTrialEvidenceSchema>;

export const touchTrialIpcChannels = Object.freeze({
  publish: "qualification-trials:publish"
} as const);

export const touchTrialPublishRequestSchema = z.strictObject({
  evidence: touchTrialEvidenceSchema
});
export type TouchTrialPublishRequest = z.infer<typeof touchTrialPublishRequestSchema>;

export const touchTrialPublishResultSchema = z.strictObject({});

export interface QualificationTrialsApi {
  publishAggregate(evidence: TouchTrialEvidence): Promise<void>;
}

export interface TouchTrialRuntimeContext {
  readonly workflow: TouchTrialWorkflow;
  readonly layoutFixture: QualificationLayoutFixtureId;
}

export interface TouchTrialRuntimeBinding {
  readonly appliedContext: TouchTrialRuntimeContext | null;
  applyContext(context: TouchTrialRuntimeContext): void | Promise<void>;
  acceptsTarget(target: Element, context: TouchTrialRuntimeContext): boolean;
}

export type TouchTrialEvent =
  | { type: "start-tester"; at: string }
  | { type: "reset-tester"; at: string }
  | { type: "reset-workflow"; at: string; workflow: TouchTrialWorkflow; layoutFixture: QualificationLayoutFixtureId }
  | { type: "record"; at: string; workflow: TouchTrialWorkflow; layoutFixture: QualificationLayoutFixtureId; outcome: "success"; half: "upper" | "lower"; hand: TouchTrialHand }
  | { type: "record"; at: string; workflow: TouchTrialWorkflow; layoutFixture: QualificationLayoutFixtureId; outcome: "failure"; failureCategory: Exclude<TouchTrialFailureCategory, "palm-command-commit" | "wake-command-commit">; half: "upper" | "lower"; hand: TouchTrialHand }
  | { type: "palm-contact"; at: string; workflow: TouchTrialWorkflow; layoutFixture: QualificationLayoutFixtureId; commandCommitted: false }
  | { type: "wake-contact"; at: string; workflow: TouchTrialWorkflow; layoutFixture: QualificationLayoutFixtureId; commandCommitted: false }
  | { type: "command-commit"; at: string; workflow: TouchTrialWorkflow; layoutFixture: QualificationLayoutFixtureId; kind: "palm" | "wake" };

function emptyFailureCounters(): TouchTrialCounters["failureCategories"] {
  return Object.fromEntries(touchTrialFailureCategories.map((category) => [category, 0])) as TouchTrialCounters["failureCategories"];
}

export function emptyTouchTrialCounters(): TouchTrialCounters {
  return {
    attempts: 0,
    successes: 0,
    failureCategories: emptyFailureCounters(),
    aboveMidpoint: 0,
    belowMidpoint: 0,
    leftHandAttempts: 0,
    rightHandAttempts: 0,
    palmContacts: 0,
    palmCommandCommits: 0,
    wakeContacts: 0,
    wakeCommandCommits: 0
  };
}

function emptyWorkflow(workflow: TouchTrialWorkflow, layoutFixture: QualificationLayoutFixtureId): TouchTrialWorkflowRecord {
  return { workflow, layoutFixture, startedAt: null, updatedAt: null, ...emptyTouchTrialCounters() };
}

function emptyWorkflowMatrix(): TouchTrialWorkflowRecord[] {
  return touchTrialWorkflows.flatMap((workflow) => qualificationLayoutFixtureIds.map((layoutFixture) => emptyWorkflow(workflow, layoutFixture)));
}

export function createTouchTrialState(at: string): TouchTrialState {
  timestamp.parse(at);
  return { schemaVersion: "walltouch-touch-trials-v1", startedAt: at, updatedAt: at, activeTesterNumber: null, testers: [] };
}

function replaceActiveTester(state: TouchTrialState, at: string, update: (tester: TouchTrialTester) => TouchTrialTester): TouchTrialState {
  if (state.activeTesterNumber === null) throw new Error("Start a tester before recording a trial");
  const testers = state.testers.map((tester) => tester.testerNumber === state.activeTesterNumber ? update(tester) : tester);
  return touchTrialStateSchema.parse({ ...state, updatedAt: at, testers });
}

export function applyTouchTrialEvent(stateInput: TouchTrialState, event: TouchTrialEvent): TouchTrialState {
  const state = touchTrialStateSchema.parse(stateInput);
  timestamp.parse(event.at);
  if (Date.parse(event.at) < Date.parse(state.updatedAt)) throw new Error("Touch trial event timestamp order is incoherent");
  if (event.type === "start-tester") {
    if (state.testers.length >= 5) throw new Error("At most five tester slots are available");
    const testerNumber = state.testers.length + 1;
    const tester: TouchTrialTester = { testerNumber, startedAt: event.at, updatedAt: event.at, workflows: emptyWorkflowMatrix() };
    return touchTrialStateSchema.parse({ ...state, updatedAt: event.at, activeTesterNumber: testerNumber, testers: [...state.testers, tester] });
  }
  if (event.type === "reset-tester") {
    return replaceActiveTester(state, event.at, (tester) => ({ ...tester, updatedAt: event.at, workflows: emptyWorkflowMatrix() }));
  }
  return replaceActiveTester(state, event.at, (tester) => {
    const workflows = tester.workflows.map((record) => {
      if (record.workflow !== event.workflow || record.layoutFixture !== event.layoutFixture) return record;
      if (event.type === "reset-workflow") return emptyWorkflow(event.workflow, event.layoutFixture);
      const next = structuredClone(record);
      next.startedAt ??= event.at;
      next.updatedAt = event.at;
      if (event.type === "record") {
        next.attempts += 1;
        if (event.outcome === "success") next.successes += 1;
        else next.failureCategories[event.failureCategory] += 1;
        if (event.half === "upper") next.aboveMidpoint += 1;
        else next.belowMidpoint += 1;
        if (event.hand === "left") next.leftHandAttempts += 1;
        else next.rightHandAttempts += 1;
      } else if (event.type === "palm-contact") {
        if (event.commandCommitted) throw new Error("Use the separate failure control for a palm command commit");
        next.palmContacts += 1;
      } else if (event.type === "wake-contact") {
        if (event.commandCommitted) throw new Error("Use the separate failure control for a wake command commit");
        next.wakeContacts += 1;
      } else {
        const category = `${event.kind}-command-commit` as "palm-command-commit" | "wake-command-commit";
        next.failureCategories[category] += 1;
        if (event.kind === "palm") next.palmCommandCommits += 1;
        else next.wakeCommandCommits += 1;
      }
      return next;
    });
    return { ...tester, updatedAt: event.at, workflows };
  });
}

function addCounters(target: TouchTrialCounters, source: TouchTrialCounters): void {
  target.attempts += source.attempts;
  target.successes += source.successes;
  target.aboveMidpoint += source.aboveMidpoint;
  target.belowMidpoint += source.belowMidpoint;
  target.leftHandAttempts += source.leftHandAttempts;
  target.rightHandAttempts += source.rightHandAttempts;
  target.palmContacts += source.palmContacts;
  target.palmCommandCommits += source.palmCommandCommits;
  target.wakeContacts += source.wakeContacts;
  target.wakeCommandCommits += source.wakeCommandCommits;
  for (const category of touchTrialFailureCategories) target.failureCategories[category] += source.failureCategories[category];
}

function aggregateTesters(testers: readonly TouchTrialTester[]): { workflowTotals: Array<{ workflow: TouchTrialWorkflow } & TouchTrialCounters>; totals: TouchTrialCounters } {
  const workflowTotals = touchTrialWorkflows.map((workflow) => ({ workflow, ...emptyTouchTrialCounters() }));
  const totals = emptyTouchTrialCounters();
  for (const tester of testers) {
    for (const record of tester.workflows) {
      const target = workflowTotals.find((item) => item.workflow === record.workflow);
      if (!target) throw new Error("Unknown workflow");
      addCounters(target, record);
      addCounters(totals, record);
    }
  }
  return { workflowTotals, totals };
}

export function exportTouchTrialEvidence(stateInput: TouchTrialState): TouchTrialEvidence {
  const state = touchTrialStateSchema.parse(stateInput);
  const aggregate = aggregateTesters(state.testers);
  return touchTrialEvidenceSchema.parse({
    schemaVersion: state.schemaVersion,
    startedAt: state.startedAt,
    updatedAt: state.updatedAt,
    testers: state.testers,
    ...aggregate
  });
}
