import { describe, expect, it, vi } from "vitest";
import {
  applyTouchTrialEvent,
  createTouchTrialState,
  exportTouchTrialEvidence,
  touchTrialIpcChannels,
  type TouchTrialEvidence
} from "../shared/touchTrialContracts";
import {
  canonicalTouchTrialJson,
  registerTouchTrialIpcHandler,
  TouchTrialEvidenceStore
} from "./touchTrialEvidenceStore";

const at = "2026-08-31T12:00:00.000Z";

function evidenceWithAttempts(attempts: number): TouchTrialEvidence {
  let state = applyTouchTrialEvent(createTouchTrialState(at), { type: "start-tester", at });
  for (let index = 0; index < attempts; index += 1) {
    state = applyTouchTrialEvent(state, { type: "record", at, workflow: "home", layoutFixture: "canonical", outcome: "success", half: "lower", hand: index % 2 === 0 ? "right" : "left" });
  }
  return exportTouchTrialEvidence(state);
}

describe("touch trial evidence store", () => {
  it("keeps only the latest canonical aggregate record from the trusted qualification shell", () => {
    const store = new TouchTrialEvidenceStore({ profile: "qualification", trustedShellId: () => 42 });
    store.publish(42, { evidence: evidenceWithAttempts(1) });
    store.publish(42, { evidence: evidenceWithAttempts(2) });

    expect(store.getEvidence().totals.attempts).toBe(2);
    expect(store.getCanonicalJson()).toBe(canonicalTouchTrialJson(evidenceWithAttempts(2)));
    expect(Object.keys(JSON.parse(store.getCanonicalJson()))).toEqual(["schemaVersion", "startedAt", "testers", "totals", "updatedAt", "workflowTotals"]);
    const returned = store.getEvidence();
    returned.totals.attempts = 99;
    expect(store.getEvidence().totals.attempts).toBe(2);
  });

  it("rejects non-qualification activation and every untrusted sender", () => {
    const release = new TouchTrialEvidenceStore({ profile: "release", trustedShellId: () => 42 });
    expect(() => release.publish(42, { evidence: evidenceWithAttempts(1) })).toThrow(/qualification profile/i);
    const qualification = new TouchTrialEvidenceStore({ profile: "qualification", trustedShellId: () => 42 });
    expect(() => qualification.publish(7, { evidence: evidenceWithAttempts(1) })).toThrow(/trusted shell sender/i);
    expect(qualification.hasEvidence()).toBe(false);
  });

  it("accepts the exact byte limit and rejects one byte below it", () => {
    const evidence = evidenceWithAttempts(1);
    const bytes = Buffer.byteLength(canonicalTouchTrialJson(evidence), "utf8");
    const exact = new TouchTrialEvidenceStore({ profile: "qualification", trustedShellId: () => 42, maximumCanonicalBytes: bytes });
    expect(() => exact.publish(42, { evidence })).not.toThrow();
    const tooSmall = new TouchTrialEvidenceStore({ profile: "qualification", trustedShellId: () => 42, maximumCanonicalBytes: bytes - 1 });
    expect(() => tooSmall.publish(42, { evidence })).toThrow(/size limit/i);
    expect(tooSmall.hasEvidence()).toBe(false);
  });

  it("clears evidence on explicit teardown and when the trusted renderer identity changes", () => {
    let trustedId: number | undefined = 42;
    const store = new TouchTrialEvidenceStore({ profile: "qualification", trustedShellId: () => trustedId });
    store.publish(42, { evidence: evidenceWithAttempts(1) });
    trustedId = 43;
    expect(() => store.getEvidence()).toThrow(/trusted shell lifecycle/i);
    expect(store.hasEvidence()).toBe(false);
    store.publish(43, { evidence: evidenceWithAttempts(2) });
    store.clear();
    expect(store.hasEvidence()).toBe(false);
    expect(() => store.getEvidence()).toThrow(/no touch trial evidence/i);
  });

  it("registers one strict handler and returns teardown that unregisters and clears", async () => {
    const handlers = new Map<string, (event: { sender: { id: number } }, ...args: unknown[]) => unknown>();
    const ipc = {
      handle: vi.fn((channel: string, handler: (event: { sender: { id: number } }, ...args: unknown[]) => unknown) => handlers.set(channel, handler)),
      removeHandler: vi.fn((channel: string) => handlers.delete(channel))
    };
    const store = new TouchTrialEvidenceStore({ profile: "qualification", trustedShellId: () => 42 });
    const teardown = registerTouchTrialIpcHandler(ipc as never, store);
    expect([...handlers.keys()]).toEqual([touchTrialIpcChannels.publish]);
    await expect(handlers.get(touchTrialIpcChannels.publish)?.({ sender: { id: 42 } }, { evidence: evidenceWithAttempts(1) })).resolves.toEqual({});
    expect(store.getEvidence().totals.attempts).toBe(1);
    await expect(handlers.get(touchTrialIpcChannels.publish)?.({ sender: { id: 42 } }, { evidence: evidenceWithAttempts(1) }, {})).rejects.toThrow(/exactly one payload/i);
    teardown();
    teardown();
    expect(ipc.removeHandler).toHaveBeenCalledOnce();
    expect(store.hasEvidence()).toBe(false);
  });

  it("registers nothing for release", () => {
    const ipc = { handle: vi.fn(), removeHandler: vi.fn() };
    const store = new TouchTrialEvidenceStore({ profile: "release", trustedShellId: () => 42 });
    expect(() => registerTouchTrialIpcHandler(ipc as never, store)).toThrow(/qualification profile/i);
    expect(ipc.handle).not.toHaveBeenCalled();
  });
});
