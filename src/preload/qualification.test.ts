import { describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
  send: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn()
}));

vi.mock("electron", () => ({
  contextBridge: { exposeInMainWorld: electron.exposeInMainWorld },
  ipcRenderer: { invoke: electron.invoke, send: electron.send, on: electron.on, removeListener: electron.removeListener }
}));

import {
  createQualificationInputApi,
  createQualificationTrialsApi,
  exposeQualificationInputApi,
  exposeQualificationTrialsApi
} from "./qualification";
import { createTouchTrialState, exportTouchTrialEvidence } from "../shared/touchTrialContracts";

describe("qualification input preload", () => {
  it("exposes exactly three methods only for the qualification profile", () => {
    const expose = vi.fn();
    expect(exposeQualificationInputApi("release", expose, fakeIpc())).toBe(false);
    expect(expose).not.toHaveBeenCalled();
    expect(exposeQualificationInputApi("qualification", expose, fakeIpc())).toBe(true);
    expect(expose).toHaveBeenCalledOnce();
    expect(expose.mock.calls[0]?.[0]).toBe("walltouchQualificationInput");
    expect(Object.keys(expose.mock.calls[0]?.[1] as object).sort()).toEqual(["acknowledge", "onWorkloadState", "registerTarget"]);
  });

  it("parses both sides, uses fixed channels, and invalidates on unsubscribe", async () => {
    const ipc = fakeIpc();
    const api = createQualificationInputApi(ipc);
    const registration = {
      cssRect: { x: 10, y: 20, width: 200, height: 300 },
      viewportCssSize: { width: 1440, height: 2560 },
      displayId: 7,
      scaleFactor: 1.25,
      devicePixelRatio: 1.25,
      layoutVersion: 1
    } as const;
    const leaseId = "123e4567-e89b-42d3-a456-426614174000";
    ipc.invoke.mockResolvedValueOnce({ leaseId, expiresAtMs: 5000 });
    await expect(api.registerTarget(registration)).resolves.toEqual({ leaseId, expiresAtMs: 5000 });
    expect(ipc.invoke).toHaveBeenCalledWith("qualification-input:register-target", registration);

    ipc.invoke.mockResolvedValueOnce({});
    await expect(api.acknowledge({ leaseId, sequenceId: 1, rendererEventTimestampMs: 20, visualStateVersion: 1 })).resolves.toBeUndefined();
    expect(ipc.invoke).toHaveBeenLastCalledWith("qualification-input:acknowledge", { leaseId, sequenceId: 1, rendererEventTimestampMs: 20, visualStateVersion: 1 });

    const callback = vi.fn(() => {
      expect(ipc.send).not.toHaveBeenCalledWith("qualification-input:armed", expect.anything());
    });
    const unsubscribe = api.onWorkloadState(callback);
    const listener = ipc.on.mock.calls.find(([channel]) => channel === "qualification-input:state")?.[1];
    listener?.({}, { status: "action", leaseId, sequenceId: 1, action: "tap" });
    expect(callback).toHaveBeenCalledWith({ status: "action", leaseId, sequenceId: 1, action: "tap" });
    expect(ipc.send).toHaveBeenCalledWith("qualification-input:armed", { leaseId, sequenceId: 1 });
    expect(() => listener?.({}, { status: "action", leaseId, sequenceId: 1, action: "tap", screenX: 1 })).toThrow();
    unsubscribe();
    unsubscribe();
    expect(ipc.removeListener).toHaveBeenCalledOnce();
    expect(ipc.send).toHaveBeenCalledTimes(2);
    expect(ipc.send).toHaveBeenCalledWith("qualification-input:unsubscribe", {});
  });

  it("rejects malformed renderer requests before IPC and malformed main results before return", async () => {
    const ipc = fakeIpc();
    const api = createQualificationInputApi(ipc);
    await expect(api.registerTarget({ cssRect: { x: 0, y: 0, width: -1, height: 1 } } as never)).rejects.toThrow();
    expect(ipc.invoke).not.toHaveBeenCalled();
    ipc.invoke.mockResolvedValueOnce({ leaseId: "not-a-uuid", expiresAtMs: 1, x: 2 });
    await expect(api.registerTarget({
      cssRect: { x: 0, y: 0, width: 1, height: 1 }, viewportCssSize: { width: 2, height: 2 },
      displayId: 1, scaleFactor: 1, devicePixelRatio: 1, layoutVersion: 0
    })).rejects.toThrow();
  });

  it("exposes aggregate trials as a distinct optional API without changing the three input methods", async () => {
    const expose = vi.fn();
    expect(exposeQualificationTrialsApi("release", expose, fakeIpc())).toBe(false);
    expect(expose).not.toHaveBeenCalled();
    const ipc = fakeIpc();
    expect(exposeQualificationTrialsApi("qualification", expose, ipc)).toBe(true);
    expect(expose).toHaveBeenCalledOnce();
    expect(expose.mock.calls[0]?.[0]).toBe("walltouchQualificationTrials");
    expect(Object.keys(expose.mock.calls[0]?.[1] as object)).toEqual(["publishAggregate"]);

    const evidence = exportTouchTrialEvidence(createTouchTrialState("2026-08-31T12:00:00.000Z"));
    ipc.invoke.mockResolvedValueOnce({});
    await expect(createQualificationTrialsApi(ipc).publishAggregate(evidence)).resolves.toBeUndefined();
    expect(ipc.invoke).toHaveBeenCalledWith("qualification-trials:publish", { evidence });
  });

  it.each(["coordinate", "path", "target", "content", "providerState", "freeText", "userIdentity"])("rejects forbidden aggregate field %s before trial IPC", async (field) => {
    const ipc = fakeIpc();
    const evidence = exportTouchTrialEvidence(createTouchTrialState("2026-08-31T12:00:00.000Z"));
    await expect(createQualificationTrialsApi(ipc).publishAggregate({ ...evidence, [field]: "private" } as never)).rejects.toThrow();
    expect(ipc.invoke).not.toHaveBeenCalled();
  });
});

function fakeIpc() {
  return { invoke: vi.fn(), send: vi.fn(), on: vi.fn(), removeListener: vi.fn() };
}
