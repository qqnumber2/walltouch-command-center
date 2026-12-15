import { canonicalHomeLayout } from "../shared/homeLayout";
import { defaultSettings, type WallTouchSettings, type WallTouchSettingsV1, type WallTouchSettingsV2, type WallTouchSettingsV3 } from "../shared/contracts";
import { migrateSettingsAndLayout, type MigrationDependencies, type MigrationPhase } from "./settingsMigration";
import { HomeLayoutFileLock } from "./homeLayoutStore";

const settingsPath = "C:/WallTouch/settings.json";
const layoutPath = "C:/WallTouch/home-layout.json";
const backupPath = "C:/WallTouch/settings.v1.bak";

function v1Settings(theme: WallTouchSettingsV1["theme"]): WallTouchSettingsV1 {
  return {
    version: 1,
    theme,
    startAtLogin: true,
    newsFeedUrl: "https://example.com/feed.xml",
    photoFolder: "C:/Photos",
    pokemonUrl: "https://pokemon.example/",
    calendarProvider: "google",
    taskProvider: "todoist",
    photoProvider: "onedrive",
    displayOffMinutes: 30,
    ambientPhotoSeconds: 60
  };
}

function expectedV1Projection(colorScheme: WallTouchSettingsV1["theme"]): WallTouchSettings {
  return {
    version: 4,
    visualTheme: "open-house",
    colorScheme,
    soundFeedback: "off",
    motionLevel: "ambient",
    startAtLogin: true,
    newsFeedUrl: "https://example.com/feed.xml",
    photoFolder: "C:/Photos",
    pokemonUrl: "https://pokemon.example/",
    calendarProvider: "google",
    taskProvider: "todoist",
    photoProvider: "onedrive",
    displayOffMinutes: 30,
    ambientPhotoSeconds: 60,
    googleOAuthClientId: null
  };
}

function expectedV1Failure(colorScheme: WallTouchSettingsV1["theme"]) {
  return {
    kind: "safe-home",
    readOnly: true,
    reason: "migration-failed",
    repair: "retry-or-reset",
    settings: expectedV1Projection(colorScheme),
    layout: canonicalHomeLayout
  } as const;
}

const nonDefaultV2: WallTouchSettingsV2 = {
  version: 2,
  visualTheme: "deep-sea",
  colorScheme: "night",
  soundFeedback: "subtle",
  motionLevel: "cinematic",
  startAtLogin: true,
  newsFeedUrl: "https://example.com/non-default.xml",
  photoFolder: "C:/NonDefaultPhotos",
  pokemonUrl: "https://pokemon.example/non-default",
  calendarProvider: "google",
  taskProvider: "todoist",
  photoProvider: "onedrive",
  displayOffMinutes: 45,
  ambientPhotoSeconds: 90
};

const nonDefaultV3: WallTouchSettingsV3 = {
  ...nonDefaultV2,
  version: 3,
  soundFeedback: "off"
};

interface MemoryFs extends MigrationDependencies {
  documents: Map<string, string>;
  writes: string[];
}

function createMemoryFs(documents: Record<string, string> = {}, failWrites: string[] = []): MemoryFs {
  const files = new Map(Object.entries(documents));
  const writes: string[] = [];
  return {
    settingsPath,
    layoutPath,
    backupPath,
    documents: files,
    writes,
    async readRaw(path) {
      const value = files.get(path);
      if (value === undefined) throw new Error(`ENOENT ${path}`);
      return value;
    },
    async writeAtomic(path, value) {
      if (failWrites.includes(path)) throw new Error(`write failure ${path}`);
      files.set(path, value);
      writes.push(path);
    }
  };
}

function expectOneWritePerTarget(writes: string[], expectedTargets: string[]): void {
  expect(writes).toEqual(expectedTargets);
  for (const target of expectedTargets) expect(writes.filter((path) => path === target)).toHaveLength(1);
}

describe("settings V1, V2, and V3 to V4 migration", () => {
  it("reopens V4 Never without resetting preferences or rewriting settings", async () => {
    const saved = { ...defaultSettings, displayOffMinutes: 0, visualTheme: "nature" };
    const fs = createMemoryFs({ [settingsPath]: JSON.stringify(saved), [layoutPath]: JSON.stringify(canonicalHomeLayout) });
    const result = await migrateSettingsAndLayout(fs);
    expect(result).toMatchObject({ kind: "ready", readOnly: false, settings: saved });
    expect(fs.writes).toEqual([]);
  });

  it("creates a fresh install in exact phase order with one write per target", async () => {
    const fs = createMemoryFs();
    const phases: MigrationPhase[] = [];
    fs.onPhase = (phase) => { phases.push(phase); };

    const result = await migrateSettingsAndLayout(fs);

    expect(result).toEqual({ kind: "ready", readOnly: false, source: "new-install", settings: defaultSettings, layout: canonicalHomeLayout });
    expect(phases).toEqual(["layout-created", "settings-committed", "settings-readback"]);
    expectOneWritePerTarget(fs.writes, [layoutPath, settingsPath]);
  });

  it.each(["auto", "day", "night"] as const)("migrates V1 %s in exact phase order without changing retained settings", async (theme) => {
    const legacy = v1Settings(theme);
    const rawLegacy = JSON.stringify(legacy);
    const fs = createMemoryFs({ [settingsPath]: rawLegacy });
    const phases: MigrationPhase[] = [];
    fs.onPhase = (phase) => { phases.push(phase); };

    const result = await migrateSettingsAndLayout(fs);

    expect(result).toEqual({
      kind: "ready",
      readOnly: false,
      source: "migrated-v1",
      settings: {
        version: 4,
        colorScheme: theme,
        visualTheme: "open-house",
        soundFeedback: "off",
        motionLevel: "ambient",
        startAtLogin: legacy.startAtLogin,
        newsFeedUrl: legacy.newsFeedUrl,
        photoFolder: legacy.photoFolder,
        pokemonUrl: legacy.pokemonUrl,
        calendarProvider: legacy.calendarProvider,
        taskProvider: legacy.taskProvider,
        photoProvider: legacy.photoProvider,
        displayOffMinutes: legacy.displayOffMinutes,
        ambientPhotoSeconds: legacy.ambientPhotoSeconds,
        googleOAuthClientId: null
      },
      layout: canonicalHomeLayout
    });
    expect(phases).toEqual(["backup-created", "layout-created", "settings-committed", "settings-readback"]);
    expectOneWritePerTarget(fs.writes, [backupPath, layoutPath, settingsPath]);
    expect(fs.documents.get(backupPath)).toBe(rawLegacy);
    expect(JSON.parse(fs.documents.get(layoutPath) ?? "")).toEqual(canonicalHomeLayout);
  });

  it("stops before layout creation when the immutable V1 backup cannot be written", async () => {
    const raw = JSON.stringify(v1Settings("auto"));
    const fs = createMemoryFs({ [settingsPath]: raw }, [backupPath]);

    await expect(migrateSettingsAndLayout(fs)).resolves.toEqual(expectedV1Failure("auto"));

    expect(fs.documents.has(layoutPath)).toBe(false);
    expect(fs.documents.get(settingsPath)).toBe(raw);
    expect(fs.writes).toEqual([]);
  });

  it.each([
    ["missing", undefined],
    ["corrupt", "{broken"],
    ["byte-different", JSON.stringify(v1Settings("night"))]
  ])("blocks layout and settings writes when a newly written backup reads back %s", async (_case, replacement) => {
    const raw = JSON.stringify(v1Settings("auto"));
    const fs = createMemoryFs({ [settingsPath]: raw });
    fs.onPhase = (phase) => {
      if (phase !== "backup-created") return;
      if (replacement === undefined) fs.documents.delete(backupPath);
      else fs.documents.set(backupPath, replacement);
    };

    await expect(migrateSettingsAndLayout(fs)).resolves.toEqual(expectedV1Failure("auto"));

    expect(fs.documents.get(settingsPath)).toBe(raw);
    expect(fs.documents.has(layoutPath)).toBe(false);
    expectOneWritePerTarget(fs.writes, [backupPath]);
  });

  it.each([
    ["invalid", "{broken"],
    ["valid but byte-mismatched", JSON.stringify(v1Settings("night"))]
  ])("does not overwrite a pre-existing %s V1 backup", async (_case, existingBackup) => {
    const raw = JSON.stringify(v1Settings("auto"));
    const fs = createMemoryFs({ [settingsPath]: raw, [backupPath]: existingBackup });

    await expect(migrateSettingsAndLayout(fs)).resolves.toEqual(expectedV1Failure("auto"));

    expect(fs.documents.get(backupPath)).toBe(existingBackup);
    expect(fs.documents.get(settingsPath)).toBe(raw);
    expect(fs.documents.has(layoutPath)).toBe(false);
    expect(fs.writes).toEqual([]);
  });

  it("returns Safe Home when the canonical layout write fails and preserves the original settings bytes", async () => {
    const raw = JSON.stringify(v1Settings("day"));
    const fs = createMemoryFs({ [settingsPath]: raw }, [layoutPath]);

    await expect(migrateSettingsAndLayout(fs)).resolves.toEqual(expectedV1Failure("day"));

    expect(fs.documents.get(settingsPath)).toBe(raw);
    expect(fs.documents.has(layoutPath)).toBe(false);
    expectOneWritePerTarget(fs.writes, [backupPath]);
  });

  it.each(["invalid", "read-error"] as const)("returns Safe Home when layout readback has an %s", async (failure) => {
    const raw = JSON.stringify(v1Settings("day"));
    const fs = createMemoryFs({ [settingsPath]: raw });
    const readRaw = fs.readRaw.bind(fs);
    let failLayoutReadback = false;
    fs.readRaw = async (path) => {
      if (failLayoutReadback && path === layoutPath) throw new Error("layout readback denied");
      return readRaw(path);
    };
    fs.onPhase = (phase) => {
      if (phase !== "layout-created") return;
      if (failure === "invalid") fs.documents.set(layoutPath, "{\"version\":1}");
      else failLayoutReadback = true;
    };

    await expect(migrateSettingsAndLayout(fs)).resolves.toEqual(expectedV1Failure("day"));

    expect(fs.documents.get(settingsPath)).toBe(raw);
    expectOneWritePerTarget(fs.writes, [backupPath, layoutPath]);
    expect(fs.writes).not.toContain(settingsPath);
  });

  it("leaves a created layout and V1 settings recoverable after interruption before settings commit", async () => {
    const legacy = v1Settings("day");
    const raw = JSON.stringify(legacy);
    const fs = createMemoryFs({ [settingsPath]: raw });
    fs.onPhase = async (phase) => {
      if (phase === "layout-created") throw new Error("interrupted");
    };

    await expect(migrateSettingsAndLayout(fs)).resolves.toEqual(expectedV1Failure("day"));
    expect(JSON.parse(fs.documents.get(layoutPath) ?? "")).toEqual(canonicalHomeLayout);
    expect(fs.documents.get(settingsPath)).toBe(raw);

    fs.onPhase = undefined;
    const restarted = await migrateSettingsAndLayout(fs);
    expect(restarted).toMatchObject({ kind: "ready", source: "migrated-v1", settings: { version: 4, colorScheme: "day", googleOAuthClientId: null } });
    expectOneWritePerTarget(fs.writes, [backupPath, layoutPath, settingsPath]);
  });

  it("keeps a valid V1 document when the V4 settings commit fails", async () => {
    const raw = JSON.stringify(v1Settings("night"));
    const fs = createMemoryFs({ [settingsPath]: raw }, [settingsPath]);

    await expect(migrateSettingsAndLayout(fs)).resolves.toEqual(expectedV1Failure("night"));

    expect(fs.documents.get(settingsPath)).toBe(raw);
    expect(fs.documents.get(backupPath)).toBe(raw);
    expect(JSON.parse(fs.documents.get(layoutPath) ?? "")).toEqual(canonicalHomeLayout);
  });

  it.each(["invalid", "read-error"] as const)("retains the validated V1 backup when settings readback has an %s", async (failure) => {
    const raw = JSON.stringify(v1Settings("night"));
    const fs = createMemoryFs({ [settingsPath]: raw });
    const readRaw = fs.readRaw.bind(fs);
    let failSettingsReadback = false;
    fs.readRaw = async (path) => {
      if (failSettingsReadback && path === settingsPath) throw new Error("settings readback denied");
      return readRaw(path);
    };
    fs.onPhase = (phase) => {
      if (phase !== "settings-committed") return;
      if (failure === "invalid") fs.documents.set(settingsPath, "{\"version\":3}");
      else failSettingsReadback = true;
    };

    await expect(migrateSettingsAndLayout(fs)).resolves.toEqual(expectedV1Failure("night"));

    expect(fs.documents.get(backupPath)).toBe(raw);
    expectOneWritePerTarget(fs.writes, [backupPath, layoutPath, settingsPath]);
  });

  it("returns the confirmed disk value when settings readback is different but valid V4", async () => {
    const raw = JSON.stringify(v1Settings("auto"));
    const confirmedDiskValue: WallTouchSettings = { ...defaultSettings, visualTheme: "deep-sea", colorScheme: "day", motionLevel: "cinematic" };
    const fs = createMemoryFs({ [settingsPath]: raw });
    fs.onPhase = (phase) => {
      if (phase === "settings-committed") fs.documents.set(settingsPath, JSON.stringify(confirmedDiskValue));
    };

    const result = await migrateSettingsAndLayout(fs);

    expect(result).toEqual({ kind: "ready", readOnly: false, source: "migrated-v1", settings: confirmedDiskValue, layout: canonicalHomeLayout });
    expect(JSON.parse(fs.documents.get(settingsPath) ?? "")).toEqual(confirmedDiskValue);
    expect(fs.documents.get(backupPath)).toBe(raw);
    expectOneWritePerTarget(fs.writes, [backupPath, layoutPath, settingsPath]);
  });

  it("recovers deterministically after interruption following settings commit", async () => {
    const raw = JSON.stringify(v1Settings("night"));
    const fs = createMemoryFs({ [settingsPath]: raw });
    fs.onPhase = (phase) => {
      if (phase === "settings-committed") throw new Error("interrupted after commit");
    };

    await expect(migrateSettingsAndLayout(fs)).resolves.toEqual(expectedV1Failure("night"));
    const committedBytes = fs.documents.get(settingsPath);
    expect(JSON.parse(committedBytes ?? "")).toMatchObject({ version: 4, colorScheme: "night", googleOAuthClientId: null });
    expect(fs.documents.get(backupPath)).toBe(raw);

    fs.onPhase = undefined;
    const restarted = await migrateSettingsAndLayout(fs);

    expect(restarted).toMatchObject({ kind: "ready", source: "existing-v4", settings: { version: 4, colorScheme: "night", googleOAuthClientId: null } });
    expect(fs.documents.get(settingsPath)).toBe(committedBytes);
    expect(fs.documents.get(backupPath)).toBe(raw);
    expectOneWritePerTarget(fs.writes, [backupPath, layoutPath, settingsPath]);
  });

  it("is idempotent for a validated V4 document", async () => {
    const fs = createMemoryFs({ [settingsPath]: JSON.stringify(defaultSettings), [layoutPath]: JSON.stringify(canonicalHomeLayout) });

    const result = await migrateSettingsAndLayout(fs);

    expect(result).toEqual({ kind: "ready", readOnly: false, source: "existing-v4", settings: defaultSettings, layout: canonicalHomeLayout });
    expect(fs.writes).toEqual([]);
  });

  it("atomically upgrades a V2 document while defaulting Sound off", async () => {
    const raw = JSON.stringify({ ...nonDefaultV2, soundFeedback: "subtle" });
    const fs = createMemoryFs({ [settingsPath]: raw, [layoutPath]: JSON.stringify(canonicalHomeLayout) });

    const result = await migrateSettingsAndLayout(fs);

    expect(result).toMatchObject({
      kind: "ready",
      source: "upgraded-v2",
      settings: { version: 4, soundFeedback: "off", googleOAuthClientId: null }
    });
    expectOneWritePerTarget(fs.writes, [settingsPath]);
  });

  it("recovers idempotently when interrupted after the V2 atomic upgrade write", async () => {
    const fs = createMemoryFs({ [settingsPath]: JSON.stringify(nonDefaultV2), [layoutPath]: JSON.stringify(canonicalHomeLayout) });
    fs.onPhase = (phase) => {
      if (phase === "settings-committed") throw new Error("interrupted after V2 upgrade");
    };

    await expect(migrateSettingsAndLayout(fs)).resolves.toMatchObject({ kind: "safe-home", reason: "migration-failed" });
    expect(JSON.parse(fs.documents.get(settingsPath) ?? "")).toMatchObject({ version: 4, soundFeedback: "off", googleOAuthClientId: null });

    fs.onPhase = undefined;
    await expect(migrateSettingsAndLayout(fs)).resolves.toMatchObject({ kind: "ready", source: "existing-v4" });
    expectOneWritePerTarget(fs.writes, [settingsPath]);
  });

  it("uses read-only Safe Home without changing an invalid V1 document", async () => {
    const raw = JSON.stringify({ ...v1Settings("auto"), theme: "sunset" });
    const fs = createMemoryFs({ [settingsPath]: raw });

    const result = await migrateSettingsAndLayout(fs);

    expect(result).toMatchObject({ kind: "safe-home", readOnly: true, reason: "invalid-settings", settings: defaultSettings, layout: canonicalHomeLayout });
    expect(fs.documents.get(settingsPath)).toBe(raw);
    expect(fs.writes).toEqual([]);
  });

  it("leaves invalid V3 settings byte-for-byte untouched", async () => {
    const raw = JSON.stringify({ ...nonDefaultV3, visualTheme: "Gallery" });
    const fs = createMemoryFs({ [settingsPath]: raw });

    await expect(migrateSettingsAndLayout(fs)).resolves.toMatchObject({ kind: "safe-home", readOnly: true, reason: "invalid-settings", settings: defaultSettings });

    expect(fs.documents.get(settingsPath)).toBe(raw);
    expect(fs.writes).toEqual([]);
  });

  it("migrates the shipped V2 decision payload instead of trapping the app in read-only Safe Home", async () => {
    const raw = JSON.stringify({ ...nonDefaultV2, soundFeedbackChoiceMade: true });
    const fs = createMemoryFs({ [settingsPath]: raw, [layoutPath]: JSON.stringify(canonicalHomeLayout) });

    await expect(migrateSettingsAndLayout(fs)).resolves.toEqual({
      kind: "ready",
      readOnly: false,
      source: "upgraded-v2",
      settings: { ...nonDefaultV2, version: 4, soundFeedback: "off", googleOAuthClientId: null },
      layout: canonicalHomeLayout
    });
    expect(JSON.parse(fs.documents.get(settingsPath) ?? "")).toEqual({
      ...nonDefaultV2,
      version: 4,
      soundFeedback: "off",
      googleOAuthClientId: null
    });
    expect(fs.writes).toEqual([settingsPath]);
  });

  it("leaves an invalid layout for non-mutating HomeLayoutStore recovery during V3 upgrade", async () => {
    const rawSettings = `${JSON.stringify(nonDefaultV3)}\n`;
    const rawLayout = "{\"version\":1,\"items\":[]}";
    const fs = createMemoryFs({ [settingsPath]: rawSettings, [layoutPath]: rawLayout });

    const result = await migrateSettingsAndLayout(fs);

    expect(result).toEqual({ kind: "ready", readOnly: false, source: "upgraded-v3", settings: { ...nonDefaultV3, version: 4, googleOAuthClientId: null }, layout: canonicalHomeLayout });
    expect(JSON.parse(fs.documents.get(settingsPath) ?? "")).toEqual({ ...nonDefaultV3, version: 4, googleOAuthClientId: null });
    expect(fs.documents.get(layoutPath)).toBe(rawLayout);
    expect(fs.writes).toEqual([settingsPath]);
  });

  it("never creates a missing layout during existing V3 migration boot", async () => {
    const rawSettings = `${JSON.stringify(nonDefaultV3)}\n`;
    const fs = createMemoryFs({ [settingsPath]: rawSettings }, [layoutPath]);

    const result = await migrateSettingsAndLayout(fs);

    expect(result).toEqual({ kind: "ready", readOnly: false, source: "upgraded-v3", settings: { ...nonDefaultV3, version: 4, googleOAuthClientId: null }, layout: canonicalHomeLayout });
    expect(JSON.parse(fs.documents.get(settingsPath) ?? "")).toEqual({ ...nonDefaultV3, version: 4, googleOAuthClientId: null });
    expect(fs.documents.has(layoutPath)).toBe(false);
    expect(fs.writes).toEqual([settingsPath]);
  });

  it("uses the V4 safe projection without overwriting a newer settings version", async () => {
    const raw = JSON.stringify({ version: 5, visualTheme: "future", custom: "preserve me" });
    const fs = createMemoryFs({ [settingsPath]: raw });

    const result = await migrateSettingsAndLayout(fs);

    expect(result).toEqual({ kind: "newer-version", readOnly: true, detectedVersion: 5, repair: "upgrade-or-reset", settings: defaultSettings, layout: canonicalHomeLayout });
    expect(fs.documents.get(settingsPath)).toBe(raw);
    expect(fs.writes).toEqual([]);
  });

  it("does not treat an unreadable settings document as a fresh install", async () => {
    const writes: string[] = [];
    const fs: MigrationDependencies = {
      settingsPath,
      layoutPath,
      async readRaw() { throw new Error("permission denied"); },
      async writeAtomic(path) { writes.push(path); }
    };

    await expect(migrateSettingsAndLayout(fs)).resolves.toMatchObject({ kind: "safe-home", reason: "migration-failed" });
    expect(writes).toEqual([]);
  });

  it("shares one active promise and writes each target at most once for concurrent callers", async () => {
    const fs = createMemoryFs({ [settingsPath]: JSON.stringify(v1Settings("night")) });

    const first = migrateSettingsAndLayout(fs);
    const second = migrateSettingsAndLayout(fs);

    expect(second).toBe(first);
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(secondResult).toBe(firstResult);
    expectOneWritePerTarget(fs.writes, [backupPath, layoutPath, settingsPath]);
  });

  it("uses the shared HomeLayoutFileLock before creating layout evidence", async () => {
    const lock = new HomeLayoutFileLock();
    const fs = createMemoryFs({ [settingsPath]: JSON.stringify(v1Settings("night")) });
    fs.layoutFileLock = lock;
    let releaseLock!: () => void;
    const held = lock.run(() => new Promise<void>((resolve) => { releaseLock = resolve; }));

    const migration = migrateSettingsAndLayout(fs);
    await vi.waitFor(() => expect(fs.writes).toEqual([backupPath]));
    expect(fs.documents.has(layoutPath)).toBe(false);

    releaseLock();
    await held;
    await expect(migration).resolves.toMatchObject({ kind: "ready", source: "migrated-v1" });
    expectOneWritePerTarget(fs.writes, [backupPath, layoutPath, settingsPath]);
  });

  it("upgrades an existing V3 document to V4 without changing retained preferences", async () => {
    const fs = createMemoryFs({ [settingsPath]: JSON.stringify(nonDefaultV3) });

    const result = await migrateSettingsAndLayout(fs);

    expect(result).toMatchObject({
      kind: "ready",
      source: "upgraded-v3",
      settings: { ...nonDefaultV3, version: 4, googleOAuthClientId: null }
    });
    expectOneWritePerTarget(fs.writes, [settingsPath]);
  });

  it("is idempotent for an existing valid V4 document", async () => {
    const v4 = { ...nonDefaultV3, version: 4, googleOAuthClientId: "123-example.apps.googleusercontent.com" };
    const raw = JSON.stringify(v4);
    const fs = createMemoryFs({ [settingsPath]: raw });

    await expect(migrateSettingsAndLayout(fs)).resolves.toMatchObject({ kind: "ready", source: "existing-v4", settings: v4 });
    expect(fs.documents.get(settingsPath)).toBe(raw);
    expect(fs.writes).toEqual([]);
  });

  it("recovers an interrupted V3 upgrade as an existing V4 document", async () => {
    const fs = createMemoryFs({ [settingsPath]: JSON.stringify(nonDefaultV3) });
    fs.onPhase = (phase) => {
      if (phase === "settings-committed") throw new Error("interrupted after V3 upgrade");
    };

    await expect(migrateSettingsAndLayout(fs)).resolves.toMatchObject({ kind: "safe-home", reason: "migration-failed" });
    expect(JSON.parse(fs.documents.get(settingsPath) ?? "")).toMatchObject({ version: 4, googleOAuthClientId: null });

    fs.onPhase = undefined;
    await expect(migrateSettingsAndLayout(fs)).resolves.toMatchObject({ kind: "ready", source: "existing-v4" });
    expectOneWritePerTarget(fs.writes, [settingsPath]);
  });

  it("keeps V5 settings in read-only newer-version recovery", async () => {
    const raw = JSON.stringify({ version: 5, custom: "preserve me" });
    const fs = createMemoryFs({ [settingsPath]: raw });

    await expect(migrateSettingsAndLayout(fs)).resolves.toMatchObject({ kind: "newer-version", readOnly: true, detectedVersion: 5 });
    expect(fs.documents.get(settingsPath)).toBe(raw);
    expect(fs.writes).toEqual([]);
  });
});
