import { defaultSettings } from "../shared/contracts";
import type { SettingsMigrationResult } from "./settingsMigration";
import { coordinateStartup, createStartupActivationGate } from "./startupCoordinator";

describe("startup coordinator", () => {
  it("queues repeat launches until the asynchronous renderer startup finishes", async () => {
    const calls: string[] = [];
    const gate = createStartupActivationGate((repair) => calls.push(repair ? "repair" : "activate"));
    let release!: () => void;
    const provisioning = new Promise<void>((resolve) => { release = resolve; });
    const started = coordinateStartup({
      migrate: async () => ({ kind: "ready", readOnly: false, source: "existing-v4", settings: defaultSettings, layout: {} as SettingsMigrationResult["layout"] }),
      initialize: () => undefined, autostart: () => undefined, registerIpc: () => undefined, setupProviders: () => undefined,
      createRenderers: async () => { await provisioning; calls.push("create"); }
    }).then(() => gate.complete());
    gate.request(false); gate.request(false);
    expect(calls).toEqual([]);
    release(); await started;
    expect(calls).toEqual(["create", "activate"]);
    gate.complete();
    expect(calls).toEqual(["create", "activate"]);
    gate.request(false);
    expect(calls).toEqual(["create", "activate", "activate"]);
  });

  it("does not lose an early repair request when a normal launch follows it", () => {
    const requests: boolean[] = [];
    const gate = createStartupActivationGate((repair) => requests.push(repair));
    gate.request(true); gate.request(false); gate.complete();
    expect(requests).toEqual([true]);
    gate.request(false); gate.request(true);
    expect(requests).toEqual([true, false, true]);
  });

  it("does not activate without a launch request or after shutdown starts", () => {
    const requests: boolean[] = [];
    const gate = createStartupActivationGate((repair) => requests.push(repair));
    gate.complete();
    expect(requests).toEqual([]);
    gate.stop(); gate.request(true); gate.complete();
    expect(requests).toEqual([]);
    const interrupted = createStartupActivationGate((repair) => requests.push(repair));
    interrupted.request(true); interrupted.stop(); interrupted.complete();
    expect(requests).toEqual([]);
  });

  it("keeps snapshot, autostart, IPC, provider, and renderer callbacks at zero while migration is unresolved", async () => {
    const calls: string[] = [];
    let release!: () => void;
    const migration = new Promise<SettingsMigrationResult>((resolve) => { release = () => resolve({ kind: "ready", readOnly: false, source: "existing-v4", settings: defaultSettings, layout: {} as SettingsMigrationResult["layout"] }); });
    const started = coordinateStartup({ migrate: () => migration, initialize: () => { calls.push("snapshot"); }, autostart: () => { calls.push("autostart"); }, registerIpc: () => { calls.push("ipc"); }, setupProviders: () => { calls.push("providers"); }, createRenderers: () => { calls.push("renderers"); } });
    expect(calls).toEqual([]);
    release(); await started;
    expect(calls).toEqual(["snapshot", "autostart", "ipc", "providers", "renderers"]);
  });

  it("runs the exact ready startup order", async () => {
    const calls: string[] = [];
    await coordinateStartup({ migrate: async () => ({ kind: "ready", readOnly: false, source: "existing-v4", settings: defaultSettings, layout: {} as SettingsMigrationResult["layout"] }), initialize: () => { calls.push("snapshot"); }, autostart: () => { calls.push("autostart"); }, registerIpc: () => { calls.push("ipc"); }, setupProviders: () => { calls.push("providers"); }, createRenderers: () => { calls.push("renderers"); } });
    expect(calls).toEqual(["snapshot", "autostart", "ipc", "providers", "renderers"]);
  });

  it.each(["safe-home", "newer-version"] as const)("runs the exact %s startup order without autostart", async (kind) => {
    const calls: string[] = [];
    const migration: SettingsMigrationResult = kind === "safe-home"
      ? { kind, readOnly: true, reason: "migration-failed", repair: "retry-or-reset", settings: defaultSettings, layout: {} as SettingsMigrationResult["layout"] }
      : { kind, readOnly: true, detectedVersion: 3, repair: "upgrade-or-reset", settings: defaultSettings, layout: {} as SettingsMigrationResult["layout"] };
    await coordinateStartup({ migrate: async () => migration, initialize: () => { calls.push("snapshot"); }, autostart: () => { calls.push("autostart"); }, registerIpc: () => { calls.push("ipc"); }, setupProviders: () => { calls.push("providers"); }, createRenderers: () => { calls.push("renderers"); } });
    expect(calls).toEqual(["snapshot", "ipc", "providers", "renderers"]);
  });
});
