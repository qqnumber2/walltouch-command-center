import type { SettingsMigrationResult } from "./settingsMigration";

// Electron's app readiness does not imply that WallTouch's asynchronous
// services and renderer ownership are ready. Coalesce launches across that gap.
export function createStartupActivationGate(activate: (repair: boolean) => void) {
  let ready = false;
  let stopped = false;
  let pending = false;
  let pendingRepair = false;
  return {
    request(repair: boolean): void {
      if (stopped) return;
      if (ready) { activate(repair); return; }
      pending = true;
      pendingRepair ||= repair;
    },
    complete(): void {
      if (stopped || ready) return;
      ready = true;
      if (!pending) return;
      pending = false;
      const repair = pendingRepair;
      pendingRepair = false;
      activate(repair);
    },
    stop(): void {
      stopped = true;
      pending = false;
      pendingRepair = false;
    }
  };
}

export interface StartupCoordinatorDependencies {
  migrate(): Promise<SettingsMigrationResult>;
  initialize(result: SettingsMigrationResult): void | Promise<void>;
  autostart(result: SettingsMigrationResult): void | Promise<void>;
  registerIpc(result: SettingsMigrationResult): void | Promise<void>;
  setupProviders(result: SettingsMigrationResult): void | Promise<void>;
  createRenderers(result: SettingsMigrationResult): void | Promise<void>;
}

export async function coordinateStartup(dependencies: StartupCoordinatorDependencies): Promise<SettingsMigrationResult> {
  const result = await dependencies.migrate();
  await dependencies.initialize(result);
  if (!result.readOnly) await dependencies.autostart(result);
  await dependencies.registerIpc(result);
  await dependencies.setupProviders(result);
  await dependencies.createRenderers(result);
  return result;
}
