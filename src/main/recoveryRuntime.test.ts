import { defaultSettings, type ModuleId } from "../shared/contracts";
import { defaultCrashState } from "./crashRecovery";
import type { SettingsMigrationResult } from "./settingsMigration";
import { advanceRecoveryAfterShellCrash, canNavigateDuringRecovery, createRecoveryIpcOperations, recoveryIsActive } from "./recoveryRuntime";

const readOnlyResults: SettingsMigrationResult[] = [
  { kind: "safe-home", readOnly: true, reason: "migration-failed", repair: "retry-or-reset", settings: defaultSettings, layout: {} as SettingsMigrationResult["layout"] },
  { kind: "newer-version", readOnly: true, detectedVersion: 3, repair: "upgrade-or-reset", settings: defaultSettings, layout: {} as SettingsMigrationResult["layout"] }
];

describe("production recovery runtime", () => {
  it.each(readOnlyResults)("keeps $kind recovery active after one sub-threshold shell crash", (migration) => {
    const next = advanceRecoveryAfterShellCrash(migration.readOnly, defaultCrashState, new Date("2026-08-28T12:00:00Z"));

    expect(next.crashState).toMatchObject({ consecutiveShellCrashes: 1, safeMode: false });
    expect(next.safeMode).toBe(true);
    expect(recoveryIsActive(migration.readOnly, next.safeMode)).toBe(true);
  });

  it.each(readOnlyResults)("allows Today, Settings, and local read-only routes while blocking external-capable destinations during $kind", (migration) => {
    const recoverySafeModules: ModuleId[] = ["today", "news", "recipes", "settings"];
    const blockedModules: ModuleId[] = ["home-control", "media", "board", "apps", "calendar", "tasks", "photos", "chatgpt", "edge", "trafficLab", "pokemon", "robinhood"];

    expect(recoverySafeModules.every((moduleId) => canNavigateDuringRecovery(migration.readOnly, moduleId))).toBe(true);
    expect(blockedModules.every((moduleId) => !canNavigateDuringRecovery(migration.readOnly, moduleId))).toBe(true);
  });

  it.each(readOnlyResults)("invokes zero read or write callbacks during $kind IPC", (migration) => {
    const calls: string[] = [];
    const operations = createRecoveryIpcOperations({
      isRecoveryActive: () => migration.readOnly,
      assertWriteEnabled: () => { throw new Error("read-only"); },
      newsGet: () => { calls.push("news:get"); return "news"; },
      newsRefresh: () => { calls.push("news:refresh"); return "refresh"; },
      recipesList: () => { calls.push("recipes:list"); return "recipes"; },
      recipesSave: () => { calls.push("recipes:save"); return "save"; },
      recipesDelete: () => { calls.push("recipes:delete"); return "delete"; },
      settingsUpdate: () => { calls.push("settings:update"); return "settings"; },
      photosChooseFolder: () => { calls.push("photos:choose-folder"); return "photos"; }
    });

    expect(operations.newsGet()).toEqual({ items: [], updatedAt: null, stale: true, error: "Safe Home is read-only." });
    expect(operations.recipesList()).toEqual([]);
    expect(() => operations.newsRefresh()).toThrow("read-only");
    expect(() => operations.recipesSave({ title: "Soup" })).toThrow("read-only");
    expect(() => operations.recipesDelete("recipe-1")).toThrow("read-only");
    expect(() => operations.settingsUpdate({ colorScheme: "day" })).toThrow("read-only");
    expect(() => operations.photosChooseFolder()).toThrow("read-only");
    expect(calls).toEqual([]);
  });
});
