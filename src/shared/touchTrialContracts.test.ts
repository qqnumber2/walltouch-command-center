import { describe, expect, it } from "vitest";
import {
  applyTouchTrialEvent,
  createTouchTrialState,
  emptyTouchTrialCounters,
  exportTouchTrialEvidence,
  touchTrialCountersSchema,
  touchTrialEvidenceSchema,
  touchTrialIpcChannels,
  touchTrialPublishRequestSchema,
  touchTrialPublishResultSchema,
  touchTrialWorkflows,
  type TouchTrialEvent
} from "./touchTrialContracts";
import { qualificationLayoutFixtureIds } from "./homeLayout";

const at = "2026-08-31T12:00:00.000Z";

describe("touch trial contracts", () => {
  it("creates every workflow and finite-layout combination for each tester", () => {
    const state = applyTouchTrialEvent(createTouchTrialState(at), { type: "start-tester", at });
    expect(state.testers[0].workflows).toHaveLength(touchTrialWorkflows.length * qualificationLayoutFixtureIds.length);
    expect(new Set(state.testers[0].workflows.map((record) => `${record.workflow}:${(record as { layoutFixture?: string }).layoutFixture}`))).toEqual(
      new Set(touchTrialWorkflows.flatMap((workflow) => qualificationLayoutFixtureIds.map((layoutFixture) => `${workflow}:${layoutFixture}`)))
    );
  });

  it("retains strict aggregate counters and recomputes totals", () => {
    let state = createTouchTrialState(at);
    state = applyTouchTrialEvent(state, { type: "start-tester", at });
    state = applyTouchTrialEvent(state, { type: "record", at, workflow: "intentional-swipe", layoutFixture: "canonical", outcome: "success", half: "lower", hand: "right" });
    state = applyTouchTrialEvent(state, { type: "record", at, workflow: "intentional-swipe", layoutFixture: "canonical", outcome: "failure", failureCategory: "missed-contact", half: "upper", hand: "left" });
    const evidence = exportTouchTrialEvidence(state);

    expect(evidence.testers[0].workflows.find((item) => item.workflow === "intentional-swipe" && item.layoutFixture === "canonical")).toMatchObject({ attempts: 2, successes: 1, aboveMidpoint: 1, belowMidpoint: 1, leftHandAttempts: 1, rightHandAttempts: 1 });
    expect(evidence.totals).toMatchObject({ attempts: 2, successes: 1, aboveMidpoint: 1, belowMidpoint: 1, leftHandAttempts: 1, rightHandAttempts: 1 });
    expect(touchTrialEvidenceSchema.parse(evidence)).toEqual(evidence);
  });

  it("resets only the selected workflow or the active tester", () => {
    let state = applyTouchTrialEvent(createTouchTrialState(at), { type: "start-tester", at });
    state = applyTouchTrialEvent(state, { type: "record", at, workflow: "edge-tap", layoutFixture: "canonical", outcome: "success", half: "lower", hand: "right" });
    state = applyTouchTrialEvent(state, { type: "record", at, workflow: "corner-tap", layoutFixture: "canonical", outcome: "success", half: "lower", hand: "right" });
    state = applyTouchTrialEvent(state, { type: "reset-workflow", at, workflow: "edge-tap", layoutFixture: "canonical" });
    expect(exportTouchTrialEvidence(state).totals.attempts).toBe(1);
    state = applyTouchTrialEvent(state, { type: "reset-tester", at });
    expect(exportTouchTrialEvidence(state).totals.attempts).toBe(0);
  });

  it("requires exact midpoint and hand classifications and rejects command commits for palm and wake success controls", () => {
    let state = applyTouchTrialEvent(createTouchTrialState(at), { type: "start-tester", at });
    state = applyTouchTrialEvent(state, { type: "record", at, workflow: "home", layoutFixture: "canonical", outcome: "success", half: "lower", hand: "left" });
    state = applyTouchTrialEvent(state, { type: "palm-contact", at, workflow: "home", layoutFixture: "canonical", commandCommitted: false });
    state = applyTouchTrialEvent(state, { type: "wake-contact", at, workflow: "home", layoutFixture: "canonical", commandCommitted: false });
    const evidence = exportTouchTrialEvidence(state);
    expect(evidence.totals).toMatchObject({ aboveMidpoint: 0, belowMidpoint: 1, leftHandAttempts: 1, rightHandAttempts: 0, palmContacts: 1, palmCommandCommits: 0, wakeContacts: 1, wakeCommandCommits: 0 });
    expect(() => applyTouchTrialEvent(state, { type: "palm-contact", at, workflow: "home", layoutFixture: "canonical", commandCommitted: true } as unknown as TouchTrialEvent)).toThrow(/separate failure control/i);
  });

  it("uses a closed workflow vocabulary", () => {
    expect(touchTrialWorkflows).toEqual([
      "intentional-swipe", "ordinary-tap-near-swipe-axis", "edge-tap", "corner-tap", "damp-finger-tap", "directional-swipe",
      "home", "privacy", "provider-launch", "recipe", "photo", "news", "arrange-home"
    ]);
  });

  it("rejects impossible aggregate counter relationships", () => {
    expect(touchTrialCountersSchema.safeParse({ ...emptyTouchTrialCounters(), successes: 1 }).success).toBe(false);
    expect(touchTrialCountersSchema.safeParse({ ...emptyTouchTrialCounters(), palmCommandCommits: 1 }).success).toBe(false);
    expect(touchTrialCountersSchema.safeParse({ ...emptyTouchTrialCounters(), attempts: 1, successes: 1 }).success).toBe(false);
  });

  it("rejects incoherent evidence, tester, and record timestamp ordering", () => {
    let state = applyTouchTrialEvent(createTouchTrialState(at), { type: "start-tester", at });
    state = applyTouchTrialEvent(state, { type: "record", at, workflow: "home", layoutFixture: "canonical", outcome: "success", half: "lower", hand: "right" });
    const evidence = exportTouchTrialEvidence(state);
    const invalid = structuredClone(evidence);
    invalid.testers[0].workflows.find((record) => record.workflow === "home" && record.layoutFixture === "canonical")!.updatedAt = "2026-08-31T11:59:59.000Z";
    expect(touchTrialEvidenceSchema.safeParse(invalid).success).toBe(false);

    const missingRecordTimes = structuredClone(evidence);
    const attemptedRecord = missingRecordTimes.testers[0].workflows.find((record) => record.workflow === "home" && record.layoutFixture === "canonical")!;
    attemptedRecord.startedAt = null;
    attemptedRecord.updatedAt = null;
    expect(touchTrialEvidenceSchema.safeParse(missingRecordTimes).success).toBe(false);

    expect(() => applyTouchTrialEvent(createTouchTrialState(at), { type: "start-tester", at: "2026-08-31T11:59:59.000Z" })).toThrow(/timestamp|starts before/i);
  });

  it("defines one strict aggregate-only renderer-to-main IPC envelope", () => {
    const evidence = exportTouchTrialEvidence(createTouchTrialState(at));
    expect(touchTrialIpcChannels).toEqual({ publish: "qualification-trials:publish" });
    expect(touchTrialPublishRequestSchema.parse({ evidence })).toEqual({ evidence });
    expect(touchTrialPublishResultSchema.parse({})).toEqual({});
    expect(touchTrialPublishRequestSchema.safeParse({ evidence, reset: true }).success).toBe(false);
    expect(touchTrialPublishRequestSchema.safeParse({ evidence: { ...evidence, coordinate: { x: 1, y: 2 } } }).success).toBe(false);
  });

  it.each(["coordinate", "path", "target", "content", "providerState", "freeText", "userIdentity"])("rejects forbidden exported field %s", (field) => {
    const evidence = exportTouchTrialEvidence(createTouchTrialState(at));
    expect(touchTrialEvidenceSchema.safeParse({ ...evidence, [field]: "private" }).success).toBe(false);
    const keys: string[] = [];
    JSON.stringify(evidence, (key, value) => { if (key) keys.push(key.replace(/[^a-z]/gi, "").toLowerCase()); return value; });
    expect(keys).not.toContain(field.replace(/[^a-z]/gi, "").toLowerCase());
  });
});
