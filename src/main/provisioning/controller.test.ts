import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { OfficialApplicationId, OfficialApplicationResult } from "../../shared/applications";
import {
  createProvisioningState,
  provisioningStepIds,
  setProviderLaunchVerified,
  setProviderOwnerConfirmation,
  setStepStatus,
  type ProvisioningState,
  type ProvisioningStepInput,
  type ProvisioningStepId
} from "../../shared/provisioning";
import {
  ProvisioningController,
  type ApplicationStepHooks,
  type ProvisioningRuntimePort,
  type ProvisioningStateStore,
  type RuntimeStepResult
} from "./controller";

const roots: string[] = [];
const now = "2026-08-30T12:00:00.000Z";

const verifiedApplicationResults: Record<OfficialApplicationId, OfficialApplicationResult> = {
  microsoftEdge: { id: "microsoftEdge", status: "verified", code: "microsoft-edge-verified" },
  chatgptDesktop: { id: "chatgptDesktop", status: "verified", code: "chatgpt-desktop-verified" },
  trafficResearchLab: { id: "trafficResearchLab", status: "verified", code: "traffic-research-lab-verified" }
};

async function makeRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "walltouch-controller-"));
  roots.push(root);
  return root;
}

function makeRuntime(runStep = vi.fn(async (
  id: ProvisioningStepId,
  _input?: ProvisioningStepInput,
  hooks?: ApplicationStepHooks
): Promise<RuntimeStepResult> => {
  if (id === "applications") {
    for (const result of Object.values(verifiedApplicationResults)) {
      await hooks?.beforeApplication(result.id);
      await hooks?.afterApplication(result);
    }
    return { status: "passed", code: "unknown", applications: structuredClone(verifiedApplicationResults) };
  }
  return { status: "passed", code: `${id}-ok` as RuntimeStepResult["code"] };
})): ProvisioningRuntimePort {
  return {
    runStep,
    launchProvider: vi.fn(async (providerId) => ({ providerId, profileKind: "dedicated" as const })),
    searchWeatherLocations: vi.fn(async () => [{ id: 7, displayLabel: "Rochester, New York" }]),
    openProvisioningSettings: vi.fn(async () => undefined),
    exportProvisioningReport: vi.fn(async () => ({ status: "saved" as const, filename: "WallTouch-provisioning-report.json" as const }))
  };
}

async function makeRootAtStep(id: ProvisioningStepId): Promise<string> {
  const root = await makeRoot();
  const state = createProvisioningState("0.1.0", now);
  for (const prior of provisioningStepIds.slice(0, provisioningStepIds.indexOf(id))) state.steps[prior].status = "passed";
  await writeFile(join(root, "provisioning.json"), JSON.stringify(state), "utf8");
  return root;
}

function makeMemoryStore(initial = createProvisioningState("0.1.0", now)): {
  store: ProvisioningStateStore;
  persisted: () => ProvisioningState;
  failRead: () => void;
  failWriteAt: (call: number) => void;
} {
  let state = structuredClone(initial);
  let readFailure = false;
  let failingWrite = -1;
  const read = vi.fn(async () => {
    if (readFailure) throw new Error("C:\\Users\\owner\\provisioning.json read failed");
    return structuredClone(state);
  });
  const write = vi.fn(async (candidate: ProvisioningState) => {
    if (write.mock.calls.length === failingWrite) throw new Error("C:\\Users\\owner\\provisioning.json write failed");
    state = structuredClone(candidate);
  });
  return {
    store: { read, write },
    persisted: () => structuredClone(state),
    failRead: () => { readFailure = true; },
    failWriteAt: (call) => { failingWrite = call; }
  };
}

function makeReadyState(): ProvisioningState {
  let state = createProvisioningState("0.3.0", now);
  for (const id of provisioningStepIds) {
    state = setStepStatus(state, id, "passed", now, id === "applications" ? undefined : { code: `${id}-ok` });
  }
  state.applications = {
    microsoftEdge: { status: "verified", updatedAt: now, code: "microsoft-edge-verified" },
    chatgptDesktop: { status: "verified", updatedAt: now, code: "chatgpt-desktop-verified" },
    trafficResearchLab: { status: "verified", updatedAt: now, code: "traffic-research-lab-verified" }
  };
  for (const id of ["photos", "robinhood", "chatgpt"] as const) {
    state = setProviderLaunchVerified(state, id, now);
    state = setProviderOwnerConfirmation(state, id, true, now);
  }
  return state;
}

async function closedError(promise: Promise<unknown>, code: string): Promise<void> {
  const error = await promise.catch((caught: unknown) => caught) as Error;
  expect(error).toBeInstanceOf(Error);
  expect(error.message).toBe(code);
  expect(Object.keys(error)).toEqual([]);
  expect(error.message).not.toMatch(/Users|owner|provisioning\.json/i);
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("ProvisioningController", () => {
  it.each([
    "traffic-research-lab-port-in-use",
    "traffic-research-lab-resource-invalid"
  ] as const)("keeps an application problem advisory after the MVP is ready: %s", async (code) => {
    const memory = makeMemoryStore(makeReadyState());
    const controller = new ProvisioningController({
      userDataPath: await makeRoot(), appVersion: "0.3.0", runtime: makeRuntime(), now: () => now, store: memory.store
    });

    await controller.reconcileApplicationVerification({ id: "trafficResearchLab", status: "needsUser", code });
    const snapshot = await controller.getSnapshot();

    expect(snapshot.ready).toBe(true);
    expect(snapshot.resumeStepId).toBeNull();
    expect(snapshot.steps.applications).toMatchObject({ status: "skippedNotApplicable" });
    expect(snapshot.applications.trafficResearchLab).toEqual({ status: "needsUser", updatedAt: now, code });
    expect(memory.persisted().applications.trafficResearchLab.code).toBe(code);
  });

  it("keeps a ready installation ready when startup re-verifies Traffic Lab", async () => {
    const memory = makeMemoryStore(makeReadyState());
    const controller = new ProvisioningController({
      userDataPath: await makeRoot(), appVersion: "0.3.0", runtime: makeRuntime(), now: () => now, store: memory.store
    });

    const snapshot = await controller.reconcileApplicationVerification(verifiedApplicationResults.trafficResearchLab);

    expect(snapshot.ready).toBe(true);
    expect(snapshot.steps.applications.status).toBe("passed");
    expect(snapshot.applications.trafficResearchLab.code).toBe("traffic-research-lab-verified");
  });

  it("accepts every shared semantic Windows Settings action and rejects anything else", async () => {
    const runtime = makeRuntime();
    const controller = new ProvisioningController({ userDataPath: await makeRoot(), appVersion: "0.3.0", runtime, now: () => now });

    for (const page of ["display", "security", "power", "accounts", "apps", "signIn", "otherUsers", "encryption", "recovery"] as const) {
      await controller.openProvisioningSettings(page);
    }

    expect(runtime.openProvisioningSettings).toHaveBeenCalledTimes(9);
    expect(vi.mocked(runtime.openProvisioningSettings).mock.calls.map(([page]) => page)).toEqual([
      "display", "security", "power", "accounts", "apps", "signIn", "otherUsers", "encryption", "recovery"
    ]);
    await expect(controller.openProvisioningSettings("arbitrary" as never)).rejects.toThrow("PROVISIONING_REQUEST_INVALID");
  });

  it("persists bounded optional machine recommendations without blocking the next step", async () => {
    const runStep = vi.fn(async (): Promise<RuntimeStepResult> => ({
      status: "passed",
      code: "machine-ok",
      recommendations: ["windows-hello", "device-encryption"]
    } as RuntimeStepResult));
    const controller = new ProvisioningController({
      userDataPath: await makeRootAtStep("machine"),
      appVersion: "0.1.0",
      runtime: makeRuntime(runStep),
      now: () => now
    });

    const snapshot = await controller.runStep("machine");

    expect(snapshot.steps.machine).toMatchObject({
      status: "passed",
      recommendations: ["windows-hello", "device-encryption"]
    });
    expect(snapshot.resumeStepId).toBe("display");
  });

  it.each([
    ["display", "needsUser", "display-mismatch"],
    ["defaults", "failed", "defaults-failed"],
    ["weather", "needsUser", "weather-selection-required"],
    ["localFeatures", "failed", "local-features-failed"],
    ["startup", "failed", "startup-failed"]
  ] as const)("records optional %s setup trouble without blocking the next step", async (id, status, code) => {
    const runStep = vi.fn(async (): Promise<RuntimeStepResult> => ({ status, code } as RuntimeStepResult));
    const controller = new ProvisioningController({
      userDataPath: await makeRootAtStep(id),
      appVersion: "0.1.0",
      runtime: makeRuntime(runStep),
      now: () => now
    });

    const snapshot = await controller.runStep(id);

    expect(snapshot.steps[id]).toMatchObject({ status: "skippedNotApplicable", evidence: { code } });
    expect(snapshot.resumeStepId).toBe(provisioningStepIds[provisioningStepIds.indexOf(id) + 1] ?? null);
  });

  it("persists controller-owned application transitions and stops at the first incomplete item", async () => {
    const ensure = vi.fn(async (id: OfficialApplicationId): Promise<OfficialApplicationResult> => id === "chatgptDesktop"
      ? { id, status: "needsUser", code: "chatgpt-desktop-owner-action-required" }
      : structuredClone(verifiedApplicationResults[id]));
    const runStep = vi.fn(async (
      id: ProvisioningStepId,
      _input?: ProvisioningStepInput,
      hooks?: ApplicationStepHooks
    ): Promise<RuntimeStepResult> => {
      if (id !== "applications") return { status: "passed", code: `${id}-ok` as RuntimeStepResult["code"] };
      const applications: Partial<Record<OfficialApplicationId, OfficialApplicationResult>> = {};
      for (const applicationId of ["microsoftEdge", "chatgptDesktop", "trafficResearchLab"] as const) {
        await hooks?.beforeApplication(applicationId);
        const result = await ensure(applicationId);
        await hooks?.afterApplication(result);
        applications[applicationId] = result;
        if (result.status !== "verified") break;
      }
      return { status: "needsUser", code: "unknown", applications };
    });
    const controller = new ProvisioningController({
      userDataPath: await makeRootAtStep("applications"),
      appVersion: "0.1.0",
      runtime: makeRuntime(runStep),
      now: () => now
    });

    const snapshot = await controller.runStep("applications");

    expect(ensure.mock.calls.map(([id]) => id)).toEqual(["microsoftEdge", "chatgptDesktop"]);
    expect(snapshot.applications.microsoftEdge.status).toBe("verified");
    expect(snapshot.applications.chatgptDesktop.status).toBe("needsUser");
    expect(snapshot.applications.trafficResearchLab.status).toBe("pending");
    expect(snapshot.steps.applications.status).toBe("skippedNotApplicable");
    expect(snapshot.ready).toBe(false);
    expect(snapshot.resumeStepId).toBe("weather");
  });

  it("recovers an interrupted application action as retryable without rerunning it", async () => {
    const root = await makeRootAtStep("applications");
    const state = JSON.parse(await readFile(join(root, "provisioning.json"), "utf8")) as ProvisioningState;
    state.steps.applications.status = "running";
    state.steps.applications.attempts = 1;
    state.applications.microsoftEdge = { status: "installing", updatedAt: now };
    await writeFile(join(root, "provisioning.json"), JSON.stringify(state), "utf8");
    const runtime = makeRuntime();
    const controller = new ProvisioningController({ userDataPath: root, appVersion: "0.1.0", runtime, now: () => now });

    const snapshot = await controller.getSnapshot();

    expect(snapshot.steps.applications).toMatchObject({
      status: "skippedNotApplicable", attempts: 1, evidence: { code: "provisioning-interrupted" }
    });
    expect(snapshot.applications.microsoftEdge).toEqual({
      status: "needsUser", updatedAt: now, code: "microsoft-edge-owner-action-required"
    });
    expect(runtime.runStep).not.toHaveBeenCalled();
  });

  it("retries application provisioning from the closed incomplete state", async () => {
    const runStep = vi.fn()
      .mockResolvedValueOnce({
        status: "needsUser",
        code: "unknown",
        applications: {
          microsoftEdge: verifiedApplicationResults.microsoftEdge,
          chatgptDesktop: {
            id: "chatgptDesktop", status: "needsUser", code: "chatgpt-desktop-owner-action-required"
          }
        }
      })
      .mockResolvedValueOnce({
        status: "passed", code: "unknown", applications: verifiedApplicationResults
      });
    const initial = createProvisioningState("0.1.0", now);
    for (const id of provisioningStepIds.slice(0, provisioningStepIds.indexOf("applications"))) {
      initial.steps[id].status = "passed";
    }
    const memory = makeMemoryStore(initial);
    const controller = new ProvisioningController({
      userDataPath: await makeRoot(),
      appVersion: "0.1.0",
      runtime: makeRuntime(runStep),
      now: () => now,
      store: memory.store
    });

    await controller.runStep("applications");
    const retried = await controller.retryStep("applications");

    expect(retried.steps.applications).toMatchObject({ status: "passed", attempts: 2 });
    expect(Object.values(retried.applications).map(({ status }) => status)).toEqual([
      "verified", "verified", "verified"
    ]);
    expect(runStep).toHaveBeenNthCalledWith(2, "applications", undefined, expect.any(Object));
  });

  it("does not begin an application action when its installing-state write fails", async () => {
    const initial = createProvisioningState("0.1.0", now);
    for (const id of provisioningStepIds.slice(0, provisioningStepIds.indexOf("applications"))) {
      initial.steps[id].status = "passed";
    }
    const memory = makeMemoryStore(initial);
    const ensure = vi.fn(async () => verifiedApplicationResults.microsoftEdge);
    const runStep = vi.fn(async (
      _id: ProvisioningStepId,
      _input?: ProvisioningStepInput,
      hooks?: ApplicationStepHooks
    ): Promise<RuntimeStepResult> => {
      await hooks?.beforeApplication("microsoftEdge");
      const result = await ensure();
      await hooks?.afterApplication(result);
      return { status: "passed", code: "unknown", applications: { microsoftEdge: result } };
    });
    const controller = new ProvisioningController({
      userDataPath: await makeRoot(), appVersion: "0.1.0", runtime: makeRuntime(runStep), now: () => now, store: memory.store
    });
    await controller.getSnapshot();
    memory.failWriteAt(3);

    await closedError(controller.runStep("applications"), "PROVISIONING_STORAGE_FAILED");

    expect(ensure).not.toHaveBeenCalled();
    expect(memory.persisted().applications.microsoftEdge.status).toBe("pending");
  });

  it("recovers application persistence interrupted after the OS action without replaying it", async () => {
    const initial = createProvisioningState("0.1.0", now);
    for (const id of provisioningStepIds.slice(0, provisioningStepIds.indexOf("applications"))) {
      initial.steps[id].status = "passed";
    }
    const memory = makeMemoryStore(initial);
    const ensure = vi.fn(async () => verifiedApplicationResults.microsoftEdge);
    const runStep = vi.fn(async (
      _id: ProvisioningStepId,
      _input?: ProvisioningStepInput,
      hooks?: ApplicationStepHooks
    ): Promise<RuntimeStepResult> => {
      await hooks?.beforeApplication("microsoftEdge");
      const result = await ensure();
      await hooks?.afterApplication(result);
      return { status: "passed", code: "unknown", applications: { microsoftEdge: result } };
    });
    const controller = new ProvisioningController({
      userDataPath: await makeRoot(), appVersion: "0.1.0", runtime: makeRuntime(runStep), now: () => now, store: memory.store
    });
    await controller.getSnapshot();
    memory.failWriteAt(4);

    await closedError(controller.runStep("applications"), "PROVISIONING_STORAGE_FAILED");
    expect(ensure).toHaveBeenCalledTimes(1);
    expect(memory.persisted().applications.microsoftEdge.status).toBe("installing");

    const recovered = await controller.getSnapshot();
    expect(recovered.applications.microsoftEdge.status).toBe("needsUser");
    expect(recovered.steps.applications.status).toBe("skippedNotApplicable");
    expect(ensure).toHaveBeenCalledTimes(1);
  });

  it("closes a malformed application result without leaving an installing state", async () => {
    const runStep = vi.fn(async (
      _id: ProvisioningStepId,
      _input?: ProvisioningStepInput,
      hooks?: ApplicationStepHooks
    ): Promise<RuntimeStepResult> => {
      await hooks?.beforeApplication("microsoftEdge");
      await hooks?.afterApplication({
        id: "microsoftEdge",
        status: "verified",
        code: "chatgpt-desktop-verified"
      });
      return { status: "passed", code: "unknown", applications: verifiedApplicationResults };
    });
    const controller = new ProvisioningController({
      userDataPath: await makeRootAtStep("applications"),
      appVersion: "0.1.0",
      runtime: makeRuntime(runStep),
      now: () => now
    });

    const snapshot = await controller.runStep("applications");

    expect(snapshot.steps.applications).toMatchObject({ status: "skippedNotApplicable", evidence: { code: "unknown" } });
    expect(snapshot.applications.microsoftEdge).toEqual({
      status: "failed", updatedAt: now, code: "microsoft-edge-failed"
    });
  });

  it("creates strict defaults on first read and returns detached snapshots", async () => {
    const root = await makeRoot();
    const controller = new ProvisioningController({ userDataPath: root, appVersion: "0.1.0", runtime: makeRuntime(), now: () => now });

    const first = await controller.getSnapshot();
    first.steps.preflight.status = "passed";
    const second = await controller.getSnapshot();
    const persisted = JSON.parse(await readFile(join(root, "provisioning.json"), "utf8")) as Record<string, unknown>;

    expect(second.steps.preflight.status).toBe("pending");
    expect(second.resumeStepId).toBe("preflight");
    expect(persisted).not.toHaveProperty("resumeStepId");
  });

  it("records an interrupted step as optional and resumes at the next pending step", async () => {
    const root = await makeRoot();
    const state = createProvisioningState("0.1.0", now);
    state.steps.preflight.status = "passed";
    state.steps.machine.status = "running";
    await writeFile(join(root, "provisioning.json"), JSON.stringify(state), "utf8");
    const controller = new ProvisioningController({ userDataPath: root, appVersion: "0.1.0", runtime: makeRuntime(), now: () => now });

    const snapshot = await controller.getSnapshot();

    expect(snapshot.resumeStepId).toBe("display");
    expect(snapshot.steps.machine).toMatchObject({ status: "skippedNotApplicable", evidence: { code: "provisioning-interrupted" } });
    expect(snapshot.steps.machine.attempts).toBe(0);
  });

  it("persists a failed action and retries it without retaining input", async () => {
    const runStep = vi.fn()
      .mockResolvedValueOnce({ status: "failed", code: "preflight-failed" })
      .mockResolvedValueOnce({ status: "passed", code: "preflight-ok" });
    const controller = new ProvisioningController({ userDataPath: await makeRoot(), appVersion: "0.1.0", runtime: makeRuntime(runStep), now: () => now });

    await controller.runStep("preflight");
    expect((await controller.getSnapshot()).steps.preflight.evidence?.code).toBe("preflight-failed");
    expect((await controller.getSnapshot()).steps.preflight.attempts).toBe(1);
    await controller.retryStep("preflight");

    expect((await controller.getSnapshot()).steps.preflight.status).toBe("passed");
    expect((await controller.getSnapshot()).steps.preflight.attempts).toBe(2);
    expect(runStep).toHaveBeenLastCalledWith("preflight", undefined);
  });

  it("makes weather retry require a fresh query and selection", async () => {
    const runtime = makeRuntime(vi.fn(async () => ({ status: "needsUser", code: "weather-selection-required" })));
    const controller = new ProvisioningController({ userDataPath: await makeRootAtStep("weather"), appVersion: "0.1.0", runtime, now: () => now });

    await controller.runStep("weather");
    await controller.retryStep("weather");

    expect((await controller.getSnapshot()).steps.weather).toMatchObject({ status: "skippedNotApplicable", evidence: { code: "weather-selection-required" } });
    expect(JSON.stringify(await controller.getSnapshot())).not.toMatch(/weatherQuery|weatherSelectionId|Rochester/i);
  });

  it("serializes overlapping runs and revalidates passed steps", async () => {
    let active = 0;
    let maxActive = 0;
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    const runStep = vi.fn(async (id: ProvisioningStepId): Promise<RuntimeStepResult> => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      if (runStep.mock.calls.length === 1) await firstGate;
      active -= 1;
      return { status: "passed", code: `${id}-ok` as RuntimeStepResult["code"] };
    });
    const controller = new ProvisioningController({ userDataPath: await makeRoot(), appVersion: "0.1.0", runtime: makeRuntime(runStep), now: () => now });

    const first = controller.runStep("preflight");
    const second = controller.runStep("machine");
    releaseFirst();
    await Promise.all([first, second]);
    await controller.runStep("preflight");

    expect(maxActive).toBe(1);
    expect(runStep).toHaveBeenCalledTimes(3);
  });

  it("rejects step-specific input injection before invoking runtime", async () => {
    const runtime = makeRuntime();
    const controller = new ProvisioningController({ userDataPath: await makeRoot(), appVersion: "0.1.0", runtime, now: () => now });

    await expect(controller.runStep("preflight", { repair: true })).rejects.toThrow("PROVISIONING_REQUEST_INVALID");
    await expect(controller.runStep("machine", { repair: true, weatherQuery: "secret" })).rejects.toThrow("PROVISIONING_REQUEST_INVALID");
    await expect(controller.runStep("weather", { weatherQuery: "Rochester", weatherSelectionId: 7, url: "https://evil" } as never)).rejects.toThrow("PROVISIONING_REQUEST_INVALID");
    expect(runtime.runStep).not.toHaveBeenCalled();
  });

  it("maps thrown raw errors to a step-owned code without persisting the message", async () => {
    const runtime = makeRuntime(vi.fn(async () => { throw new Error("C:\\Users\\owner\\secret-token.txt"); }));
    const controller = new ProvisioningController({ userDataPath: await makeRootAtStep("defaults"), appVersion: "0.1.0", runtime, now: () => now });

    await controller.runStep("defaults");
    const snapshot = await controller.getSnapshot();

    expect(snapshot.steps.defaults).toMatchObject({ status: "skippedNotApplicable", evidence: { code: "defaults-failed" } });
    expect(JSON.stringify(snapshot)).not.toMatch(/secret-token|C:\\/i);
  });

  it("rejects a success code attached to a failed runtime result", async () => {
    const runtime = makeRuntime(vi.fn(async () => ({ status: "failed", code: "preflight-ok" })));
    const controller = new ProvisioningController({ userDataPath: await makeRoot(), appVersion: "0.1.0", runtime, now: () => now });

    await controller.runStep("preflight");

    expect((await controller.getSnapshot()).steps.preflight).toMatchObject({ status: "skippedNotApplicable", evidence: { code: "preflight-failed" } });
  });

  it("records provider launch separately from owner confirmation", async () => {
    const runtime = makeRuntime();
    const controller = new ProvisioningController({ userDataPath: await makeRoot(), appVersion: "0.1.0", runtime, now: () => now });

    await expect(controller.confirmProvider("photos", true)).rejects.toThrow(/launch/i);
    await controller.launchProvider("photos");
    expect((await controller.getSnapshot()).providers.photos).toMatchObject({ launchVerified: true, ownerConfirmedSignedIn: false });
    await controller.confirmProvider("photos", false);
    expect((await controller.getSnapshot()).providers.photos.ownerConfirmedSignedIn).toBe(false);
    await controller.confirmProvider("photos", true);
    expect((await controller.getSnapshot()).providers.photos.ownerConfirmedSignedIn).toBe(true);
  });

  it("does not expose a raw provider launch failure", async () => {
    const runtime = makeRuntime();
    runtime.launchProvider = vi.fn(async () => { throw new Error("C:\\Users\\owner\\edge-profile\\token"); });
    const controller = new ProvisioningController({ userDataPath: await makeRoot(), appVersion: "0.1.0", runtime, now: () => now });

    await expect(controller.launchProvider("chatgpt")).rejects.toThrow("PROVIDER_LAUNCH_FAILED");
    await expect(controller.launchProvider("chatgpt")).rejects.not.toThrow(/Users|token|edge-profile/);
    expect((await controller.getSnapshot()).providers.chatgpt.launchVerified).toBe(false);
  });

  it("does not expose report paths or helper failures", async () => {
    const runtime = makeRuntime();
    runtime.exportProvisioningReport = vi.fn(async () => { throw new Error("C:\\Users\\owner\\Desktop\\report.json helper stderr"); });
    const controller = new ProvisioningController({ userDataPath: await makeRoot(), appVersion: "0.1.0", runtime, now: () => now });

    await expect(controller.exportProvisioningReport()).rejects.toThrow("REPORT_EXPORT_FAILED");
    await expect(controller.exportProvisioningReport()).rejects.not.toThrow(/Users|Desktop|stderr/);
  });

  it("rejects an unpassed step when an earlier required step has not passed", async () => {
    const runtime = makeRuntime();
    const controller = new ProvisioningController({ userDataPath: await makeRoot(), appVersion: "0.1.0", runtime, now: () => now });

    await closedError(controller.runStep("machine"), "PROVISIONING_ORDER_INVALID");

    expect(runtime.runStep).not.toHaveBeenCalled();
    expect((await controller.getSnapshot()).steps.machine).toMatchObject({ status: "pending", attempts: 0 });
  });

  it("keeps memory and disk pending when the running-state write fails", async () => {
    const memory = makeMemoryStore();
    const runtime = makeRuntime();
    const options = { userDataPath: await makeRoot(), appVersion: "0.1.0", runtime, now: () => now, store: memory.store };
    const controller = new ProvisioningController(options);
    await controller.getSnapshot();
    memory.failWriteAt(2);

    await closedError(controller.runStep("preflight"), "PROVISIONING_STORAGE_FAILED");

    expect(runtime.runStep).not.toHaveBeenCalled();
    expect(memory.persisted().steps.preflight).toMatchObject({ status: "pending", attempts: 0 });
    expect((await controller.getSnapshot()).steps.preflight).toMatchObject({ status: "pending", attempts: 0 });
  });

  it("recovers a persisted running step after terminal-state persistence fails without rerunning the action", async () => {
    const memory = makeMemoryStore();
    const runtime = makeRuntime();
    const options = { userDataPath: await makeRoot(), appVersion: "0.1.0", runtime, now: () => now, store: memory.store };
    const controller = new ProvisioningController(options);
    await controller.getSnapshot();
    memory.failWriteAt(3);

    await closedError(controller.runStep("preflight"), "PROVISIONING_STORAGE_FAILED");
    expect(memory.persisted().steps.preflight).toMatchObject({ status: "running", attempts: 1 });

    const recovered = await controller.getSnapshot();
    expect(recovered.steps.preflight).toMatchObject({ status: "skippedNotApplicable", attempts: 1, evidence: { code: "provisioning-interrupted" } });
    expect(runtime.runStep).toHaveBeenCalledTimes(1);
  });

  it("keeps provider state unchanged when its persistence fails", async () => {
    const memory = makeMemoryStore();
    const runtime = makeRuntime();
    const options = { userDataPath: await makeRoot(), appVersion: "0.1.0", runtime, now: () => now, store: memory.store };
    const controller = new ProvisioningController(options);
    await controller.getSnapshot();
    memory.failWriteAt(2);

    await closedError(controller.launchProvider("photos"), "PROVISIONING_STORAGE_FAILED");

    expect(memory.persisted().providers.photos.launchVerified).toBe(false);
    expect((await controller.getSnapshot()).providers.photos.launchVerified).toBe(false);
  });

  it("redacts provisioning store read failures", async () => {
    const memory = makeMemoryStore();
    memory.failRead();
    const options = { userDataPath: await makeRoot(), appVersion: "0.1.0", runtime: makeRuntime(), now: () => now, store: memory.store };
    const controller = new ProvisioningController(options);

    await closedError(controller.getSnapshot(), "PROVISIONING_STORAGE_FAILED");
  });

  it("invalidates local evidence on an app-version change while preserving provider confirmations", async () => {
    let previous = createProvisioningState("0.1.0", now);
    for (const id of provisioningStepIds) previous = setStepStatus(previous, id, "passed", now, id === "applications" ? undefined : { code: `${id}-ok` });
    previous = setProviderLaunchVerified(previous, "photos", now);
    previous = setProviderOwnerConfirmation(previous, "photos", true, now);
    const memory = makeMemoryStore(previous);
    const controller = new ProvisioningController({
      userDataPath: await makeRoot(),
      appVersion: "0.2.0",
      runtime: makeRuntime(),
      now: () => now,
      store: memory.store
    });

    const snapshot = await controller.getSnapshot();

    expect(snapshot.appVersion).toBe("0.2.0");
    expect(provisioningStepIds.map((id) => snapshot.steps[id].status)).toEqual(provisioningStepIds.map(() => "pending"));
    expect(Object.values(snapshot.applications).map(({ status }) => status)).toEqual(["pending", "pending", "pending"]);
    expect(snapshot.providers.photos).toMatchObject({ launchVerified: true, ownerConfirmedSignedIn: true });
  });

  it("owns repair orchestration, revalidates every local step in order, and preserves provider confirmations", async () => {
    let previous = createProvisioningState("0.2.0", now);
    previous = setStepStatus(previous, "preflight", "passed", now, { code: "preflight-ok" });
    previous = setStepStatus(previous, "machine", "needsUser", now, undefined, "machine-needs-repair");
    previous = setProviderLaunchVerified(previous, "photos", now);
    previous = setProviderOwnerConfirmation(previous, "photos", true, now);
    const runStep = vi.fn(async (...[id]: [ProvisioningStepId, ProvisioningStepInput?]): Promise<RuntimeStepResult> => id === "applications"
      ? {
          status: "needsUser", code: "unknown",
          applications: {
            microsoftEdge: { id: "microsoftEdge", status: "needsUser", code: "microsoft-edge-owner-action-required" }
          }
        }
      : { status: "passed", code: `${id}-ok` as RuntimeStepResult["code"] });
    const controller = new ProvisioningController({
      userDataPath: await makeRoot(),
      appVersion: "0.2.0",
      runtime: makeRuntime(runStep),
      now: () => now,
      store: makeMemoryStore(previous).store
    });

    const repaired = await controller.repairInstallation();

    expect(runStep.mock.calls.map(([id, input]) => [id, input])).toEqual([
      ["preflight", undefined],
      ["machine", undefined],
      ["display", undefined],
      ["defaults", undefined],
      ["applications", { repair: true }],
      ["weather", { repair: true }],
      ["localFeatures", undefined],
      ["startup", undefined]
    ]);
    expect(repaired.providers.photos).toMatchObject({ launchVerified: true, ownerConfirmedSignedIn: true });
    expect(repaired.steps.applications.status).toBe("skippedNotApplicable");
    expect(repaired.steps.weather.status).toBe("passed");
    expect(repaired.ready).toBe(true);
  });

  it("continues repair through application and weather advisories", async () => {
    const runStep = vi.fn(async (id: ProvisioningStepId): Promise<RuntimeStepResult> => id === "applications"
      ? {
          status: "needsUser", code: "unknown",
          applications: {
            microsoftEdge: { id: "microsoftEdge", status: "needsUser", code: "microsoft-edge-owner-action-required" }
          }
        }
      : id === "weather"
      ? { status: "needsUser", code: "weather-selection-required" }
      : { status: "passed", code: `${id}-ok` as RuntimeStepResult["code"] });
    const controller = new ProvisioningController({
      userDataPath: await makeRoot(),
      appVersion: "0.2.0",
      runtime: makeRuntime(runStep),
      now: () => now,
      store: makeMemoryStore().store
    });

    const snapshot = await controller.repairInstallation();

    expect(runStep.mock.calls.map(([id]) => id)).toEqual(provisioningStepIds);
    expect(snapshot.resumeStepId).toBeNull();
    expect(snapshot.steps.applications.status).toBe("skippedNotApplicable");
    expect(snapshot.steps.weather.status).toBe("skippedNotApplicable");
    expect(snapshot.steps.localFeatures.status).toBe("passed");
    expect(snapshot.ready).toBe(true);
  });

  it("blocks application installation in Safe Home and clears recovery only after repair plus renderer stability", async () => {
    let safeRecoveryActive = true;
    const clear = vi.fn(async () => { safeRecoveryActive = false; });
    const runtime = makeRuntime();
    const controller = new ProvisioningController({
      userDataPath: await makeRoot(),
      appVersion: "0.2.0",
      runtime,
      now: () => now,
      store: makeMemoryStore().store,
      safeRecovery: { isActive: () => safeRecoveryActive, clear }
    });

    controller.invalidateRendererStability(1);
    await controller.markRendererStable(1);
    expect(clear).not.toHaveBeenCalled();
    await closedError(controller.runStep("applications"), "SAFE_RECOVERY_REQUIRED");
    await closedError(controller.launchProvider("photos"), "SAFE_RECOVERY_REQUIRED");

    await controller.repairInstallation();

    expect(clear).toHaveBeenCalledTimes(1);
    expect(safeRecoveryActive).toBe(false);
  });

  it("invalidates stale renderer stability when a new renderer generation starts", async () => {
    let safeRecoveryActive = true;
    const clear = vi.fn(async () => { safeRecoveryActive = false; });
    const controller = new ProvisioningController({
      userDataPath: await makeRoot(),
      appVersion: "0.2.0",
      runtime: makeRuntime(),
      now: () => now,
      store: makeMemoryStore().store,
      safeRecovery: { isActive: () => safeRecoveryActive, clear }
    });

    controller.invalidateRendererStability(1);
    await controller.markRendererStable(1);
    controller.invalidateRendererStability(2);
    await controller.repairInstallation();
    await controller.markRendererStable(1);
    expect(clear).not.toHaveBeenCalled();

    await controller.markRendererStable(2);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("blocks Windows Settings launches during Safe Home without blocking repair", async () => {
    let safeRecoveryActive = true;
    const runtime = makeRuntime();
    const controller = new ProvisioningController({
      userDataPath: await makeRoot(),
      appVersion: "0.2.0",
      runtime,
      now: () => now,
      store: makeMemoryStore().store,
      safeRecovery: { isActive: () => safeRecoveryActive, clear: vi.fn(async () => { safeRecoveryActive = false; }) }
    });

    await closedError(controller.openProvisioningSettings("display"), "SAFE_RECOVERY_REQUIRED");
    expect(runtime.openProvisioningSettings).not.toHaveBeenCalled();

    await controller.repairInstallation();
    expect(runtime.runStep).toHaveBeenCalled();
  });
});
