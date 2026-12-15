import type { ModuleId } from "../shared/contracts";
import { afterShellCrash, type CrashState } from "./crashRecovery";

export interface RecoveryIpcDependencies {
  isRecoveryActive(): boolean;
  assertWriteEnabled(): void;
  newsGet(): unknown;
  newsRefresh(): unknown;
  recipesList(): unknown;
  recipesSave(rawRecipe: unknown): unknown;
  recipesDelete(rawId: unknown): unknown;
  settingsUpdate(rawPatch: unknown): unknown;
  photosChooseFolder(): unknown;
}

export interface RecoveryIpcOperations {
  newsGet(): unknown;
  newsRefresh(): unknown;
  recipesList(): unknown;
  recipesSave(rawRecipe: unknown): unknown;
  recipesDelete(rawId: unknown): unknown;
  settingsUpdate(rawPatch: unknown): unknown;
  photosChooseFolder(): unknown;
}

export function recoveryIsActive(migrationReadOnly: boolean, crashSafeMode: boolean): boolean {
  return migrationReadOnly || crashSafeMode;
}

export function advanceRecoveryAfterShellCrash(migrationReadOnly: boolean, previous: CrashState, now = new Date()): { crashState: CrashState; safeMode: boolean } {
  const crashState = afterShellCrash(previous, now);
  return { crashState, safeMode: recoveryIsActive(migrationReadOnly, crashState.safeMode) };
}

export function canNavigateDuringRecovery(recoveryActive: boolean, moduleId: ModuleId): boolean {
  return !recoveryActive || moduleId === "today" || moduleId === "news" || moduleId === "recipes" || moduleId === "settings";
}

export function createRecoveryIpcOperations(dependencies: RecoveryIpcDependencies): RecoveryIpcOperations {
  const write = (operation: () => unknown): unknown => {
    dependencies.assertWriteEnabled();
    return operation();
  };

  return {
    newsGet: () => dependencies.isRecoveryActive()
      ? { items: [], updatedAt: null, stale: true, error: "Safe Home is read-only." }
      : dependencies.newsGet(),
    newsRefresh: () => write(dependencies.newsRefresh),
    recipesList: () => dependencies.isRecoveryActive() ? [] : dependencies.recipesList(),
    recipesSave: (rawRecipe) => write(() => dependencies.recipesSave(rawRecipe)),
    recipesDelete: (rawId) => write(() => dependencies.recipesDelete(rawId)),
    settingsUpdate: (rawPatch) => write(() => dependencies.settingsUpdate(rawPatch)),
    photosChooseFolder: () => write(dependencies.photosChooseFolder)
  };
}
