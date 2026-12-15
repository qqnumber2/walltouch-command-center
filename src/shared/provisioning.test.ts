import {
  createProvisioningState,
  isProvisioningReady,
  provisioningCodeSchema,
  provisioningSnapshotSchema,
  provisioningStateSchema,
  provisioningStepIds,
  providerOnboardingIds,
  setProviderLaunchVerified,
  setProviderOwnerConfirmation,
  setStepStatus
} from "./provisioning";

describe("provisioning state machine", () => {
  const now = "2026-08-30T06:00:00.000Z";

  it("becomes ready after every local step reaches a terminal result", () => {
    let state = createProvisioningState("0.2.0", now);

    expect(isProvisioningReady(state)).toBe(false);
    for (const id of provisioningStepIds) {
      state = setStepStatus(state, id, "passed", now, id === "applications" ? undefined : { code: `${id}-ok` });
    }

    expect(isProvisioningReady(state)).toBe(true);
  });

  it.each(["needsUser", "failed", "installing"] as const)("keeps optional application state %s from blocking the MVP", (status) => {
    let state = createProvisioningState("0.2.0", now);
    for (const id of provisioningStepIds) state = setStepStatus(state, id, "passed", now, id === "applications" ? undefined : { code: `${id}-ok` });
    state = provisioningStateSchema.parse({
      ...state,
      applications: {
        microsoftEdge: { status: "verified", updatedAt: now, code: "microsoft-edge-verified" },
        chatgptDesktop: { status, updatedAt: now, ...(status === "needsUser" ? { code: "chatgpt-desktop-owner-action-required" } : {}) },
        trafficResearchLab: { status: "verified", updatedAt: now, code: "traffic-research-lab-verified" }
      }
    });

    expect(isProvisioningReady(state)).toBe(true);
  });

  it("accepts skipped optional checks as terminal without provider sign-ins", () => {
    let state = createProvisioningState("0.2.0", now);
    for (const id of provisioningStepIds) {
      state = setStepStatus(state, id, "skippedNotApplicable", now, { code: "not-applicable" });
    }

    expect(isProvisioningReady(state)).toBe(true);
  });

  it("migrates version 1 state while preserving provider timestamps and confirmations and invalidating readiness", () => {
    const providerTime = "2026-08-30T06:05:00.000Z";
    let existingVersionOneState = createProvisioningState("0.2.0", now);
    existingVersionOneState = setProviderLaunchVerified(existingVersionOneState, "robinhood", providerTime);
    existingVersionOneState = setProviderOwnerConfirmation(existingVersionOneState, "robinhood", true, providerTime);
    const migrated = provisioningStateSchema.parse({
      version: 1,
      appVersion: existingVersionOneState.appVersion,
      createdAt: existingVersionOneState.createdAt,
      steps: Object.fromEntries(Object.entries(existingVersionOneState.steps).filter(([id]) => id !== "applications")),
      providers: existingVersionOneState.providers
    });

    expect(migrated.version).toBe(3);
    expect(migrated.steps.applications.status).toBe("pending");
    expect(migrated.applications.chatgptDesktop.status).toBe("pending");
    expect(migrated.providers.robinhood.ownerConfirmedSignedIn).toBe(true);
    expect(migrated.providers.robinhood.updatedAt).toBe(providerTime);
    expect(isProvisioningReady(migrated)).toBe(false);
  });

  it("migrates a legacy ready snapshot into pending application setup", () => {
    const state = createProvisioningState("0.2.0", now);
    const legacySnapshot = {
      version: 1,
      appVersion: state.appVersion,
      createdAt: state.createdAt,
      steps: Object.fromEntries(Object.entries(state.steps).filter(([id]) => id !== "applications")),
      providers: state.providers,
      resumeStepId: null,
      ready: true
    };

    const migrated = provisioningSnapshotSchema.parse(legacySnapshot);

    expect(migrated.version).toBe(3);
    expect(migrated.applications.trafficResearchLab.status).toBe("pending");
    expect(migrated.resumeStepId).toBe("applications");
    expect(migrated.ready).toBe(false);
  });

  it("preserves V2 readiness and progress while discarding retired Calendar and Tasks confirmations", () => {
    const state = createProvisioningState("0.2.0", now);
    const migrated = provisioningSnapshotSchema.parse({
      ...state,
      version: 2,
      providers: {
        calendar: { launchVerified: true, ownerConfirmedSignedIn: true, updatedAt: now },
        tasks: { launchVerified: true, ownerConfirmedSignedIn: true, updatedAt: now },
        ...state.providers
      },
      resumeStepId: null,
      ready: true
    });

    expect(migrated).toMatchObject({ version: 3, resumeStepId: null, ready: true });
    expect(migrated.providers).not.toHaveProperty("calendar");
    expect(migrated.providers).not.toHaveProperty("tasks");
  });

  it("requires launch verification before owner confirmation", () => {
    const state = createProvisioningState("0.2.0", now);

    expect(() => setProviderOwnerConfirmation(state, "photos", true, now)).toThrow("launch");
  });

  it("returns immutable states and tracks attempts and evidence", () => {
    const state = createProvisioningState("0.2.0", now);
    const running = setStepStatus(state, "preflight", "running", now);
    const next = setStepStatus(running, "preflight", "failed", "2026-08-30T06:01:00.000Z", {
      code: "missing-display"
    });

    expect(next).not.toBe(state);
    expect(state.steps.preflight.status).toBe("pending");
    expect(next.steps.preflight).toEqual({
      status: "failed",
      attempts: 1,
      updatedAt: "2026-08-30T06:01:00.000Z",
      evidence: { code: "missing-display" }
    });
    expect(setStepStatus(next, "preflight", "running", now).steps.preflight.attempts).toBe(2);
  });

  it("rejects unknown state fields and invalid step input", async () => {
    const module = await import("./provisioning");
    expect(module.provisioningStepInputSchema.safeParse({ repair: true, command: "whoami" }).success).toBe(false);
    expect(module.provisioningStateSchema.safeParse({ version: 1, executable: "powershell" }).success).toBe(false);
  });

  it("does not retain a UAC result code when the unsigned build has no elevation path", () => {
    expect(provisioningCodeSchema.safeParse("uac-canceled").success).toBe(false);
  });

  it("rejects runtime-injected status and evidence fields", () => {
    const state = createProvisioningState("0.2.0", now);

    expect(() => setStepStatus(state, "preflight", "invented" as never, now)).toThrow();
    expect(() => setStepStatus(state, "preflight", "passed", now, { code: "ok", url: "https://secret" } as never)).toThrow();
  });

  it("rejects injected identifiers, invalid codes, and invalid state input", () => {
    const state = createProvisioningState("0.2.0", now);

    expect(() => setStepStatus(state, "other" as never, "passed", now)).toThrow();
    expect(() => setProviderLaunchVerified(state, "other" as never, now)).toThrow();
    expect(() => setProviderOwnerConfirmation(state, "other" as never, true, now)).toThrow();
    expect(() => setStepStatus(state, "preflight", "failed", now, { code: "password" })).toThrow();
    expect(() => setStepStatus(state, "preflight", "failed", now, undefined, "session-token")).toThrow();
    expect(() => setStepStatus({ ...state, providers: {} } as never, "preflight", "passed", now)).toThrow();
  });

  it("validates every transition output and clears stale failure details on recovery", () => {
    const state = createProvisioningState("0.2.0", now);
    const failed = setStepStatus(state, "preflight", "failed", now, { code: "missing-display" }, "display-unavailable");
    const running = setStepStatus(failed, "preflight", "running", now);
    const passed = setStepStatus(running, "preflight", "passed", now);

    expect(provisioningStateSchema.safeParse(running).success).toBe(true);
    expect(provisioningStateSchema.safeParse(passed).success).toBe(true);
    expect(passed.steps.preflight).toEqual({ status: "passed", attempts: 1, updatedAt: now });
    for (const id of providerOnboardingIds) {
      expect(provisioningStateSchema.safeParse(setProviderLaunchVerified(state, id, now)).success).toBe(true);
      const launched = setProviderLaunchVerified(state, id, now);
      expect(provisioningStateSchema.safeParse(setProviderOwnerConfirmation(launched, id, true, now)).success).toBe(true);
    }
  });

  it("persists bounded controller-owned evidence for passed checks", () => {
    const state = createProvisioningState("0.2.0", now);
    const passed = setStepStatus(state, "preflight", "passed", now, { code: "preflight-ok" });

    expect(passed.steps.preflight).toEqual({
      status: "passed",
      attempts: 0,
      updatedAt: now,
      evidence: { code: "preflight-ok" }
    });
  });

  it("rejects non-ISO and unbounded persisted timestamps", () => {
    const state = createProvisioningState("0.2.0", now);

    expect(() => createProvisioningState("0.2.0", "today")).toThrow();
    expect(() => setStepStatus(state, "preflight", "passed", "2026-08-30")).toThrow();
    expect(provisioningStateSchema.safeParse({ ...state, createdAt: "x".repeat(10_000) }).success).toBe(false);
    expect(provisioningStateSchema.safeParse({
      ...state,
      providers: { ...state.providers, photos: { ...state.providers.photos, updatedAt: "not-a-date" } }
    }).success).toBe(false);
  });
});
