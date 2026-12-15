import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import writeFileAtomic from "write-file-atomic";
import {
  defaultSettings,
  settingsSchema,
  settingsV1Schema,
  settingsV2Schema,
  settingsV3Schema,
  settingsV4Schema,
  type WallTouchSettings,
  type WallTouchSettingsV1,
  type WallTouchSettingsV2,
  type WallTouchSettingsV3
} from "../shared/contracts";
import { canonicalHomeLayout, homeLayoutSchema, type HomeLayoutV1 } from "../shared/homeLayout";
import { homeLayoutFileLock, type HomeLayoutFileLock } from "./homeLayoutStore";

export type MigrationPhase = "backup-created" | "layout-created" | "settings-committed" | "settings-readback";

export interface MigrationDependencies {
  settingsPath: string;
  layoutPath: string;
  backupPath?: string;
  layoutFileLock?: HomeLayoutFileLock;
  readRaw(path: string): Promise<string>;
  writeAtomic(path: string, value: string): Promise<void>;
  onPhase?: (phase: MigrationPhase) => Promise<void> | void;
}

export type SettingsMigrationResult =
  | { kind: "ready"; readOnly: false; source: "new-install" | "existing-v4" | "upgraded-v3" | "upgraded-v2" | "migrated-v1"; settings: WallTouchSettings; layout: HomeLayoutV1 }
  | { kind: "safe-home"; readOnly: true; reason: "invalid-settings" | "invalid-layout" | "migration-failed"; repair: "retry-or-reset"; settings: WallTouchSettings; layout: HomeLayoutV1 }
  | { kind: "newer-version"; readOnly: true; detectedVersion: number; repair: "upgrade-or-reset"; settings: WallTouchSettings; layout: HomeLayoutV1 };

let activeMigration: Promise<SettingsMigrationResult> | null = null;

export function createSettingsMigrationDependencies(settingsPath: string, layoutPath: string): MigrationDependencies {
  return {
    settingsPath,
    layoutPath,
    backupPath: join(dirname(settingsPath), "settings.v1.bak"),
    layoutFileLock: homeLayoutFileLock,
    readRaw: (path) => readFile(path, "utf8"),
    async writeAtomic(path, value): Promise<void> {
      await mkdir(dirname(path), { recursive: true });
      await writeFileAtomic(path, value, { encoding: "utf8", fsync: true });
    }
  };
}

export function migrateSettingsAndLayout(dependencies: MigrationDependencies): Promise<SettingsMigrationResult> {
  if (activeMigration) return activeMigration;
  activeMigration = migrate(dependencies).catch(() => readOnlyResult(defaultSettings, "migration-failed")).finally(() => {
    activeMigration = null;
  });
  return activeMigration;
}

async function migrate(dependencies: MigrationDependencies): Promise<SettingsMigrationResult> {
  const rawSettings = await readOptional(dependencies, dependencies.settingsPath);
  const classified = classifySettings(rawSettings);
  if (classified.kind === "newer-version") return { kind: "newer-version", readOnly: true, detectedVersion: classified.version, repair: "upgrade-or-reset", settings: defaultSettings, layout: canonicalHomeLayout };
  if (classified.kind === "invalid") return readOnlyResult(defaultSettings, "invalid-settings");
  if (classified.kind === "v4") {
    return { kind: "ready", readOnly: false, source: "existing-v4", settings: classified.settings, layout: canonicalHomeLayout };
  }

  const operationalProjection = classified.kind === "v1"
    ? migrateV1(classified.settings)
    : classified.kind === "v2" ? upgradeV2(classified.settings)
      : classified.kind === "v3" ? upgradeV3(classified.settings)
        : defaultSettings;

  try {
    if (classified.kind === "v1") {
      const backupPath = dependencies.backupPath ?? join(dirname(dependencies.settingsPath), "settings.v1.bak");
      const existingBackup = await readOptional(dependencies, backupPath);
      if (existingBackup === null) {
        await dependencies.writeAtomic(backupPath, rawSettings!);
        await dependencies.onPhase?.("backup-created");
      }
      const verifiedBackup = await dependencies.readRaw(backupPath);
      if (verifiedBackup !== rawSettings || !settingsV1Schema.safeParse(parseJson(verifiedBackup)).success) throw new Error("V1 backup verification failed");
    }

    const layout = classified.kind === "v1" || classified.kind === "missing"
      ? await (dependencies.layoutFileLock ?? homeLayoutFileLock).run(() => prepareLayout(dependencies))
      : { kind: "ready" as const, layout: canonicalHomeLayout };
    if (layout.kind === "invalid") return readOnlyResult(operationalProjection, "invalid-layout");

    if (classified.kind === "missing") {
      const confirmed = await commitSettings(dependencies, defaultSettings);
      return { kind: "ready", readOnly: false, source: "new-install", settings: confirmed, layout: layout.layout };
    }
    if (classified.kind === "v2") {
      const confirmed = await commitSettings(dependencies, operationalProjection);
      return { kind: "ready", readOnly: false, source: "upgraded-v2", settings: confirmed, layout: layout.layout };
    }
    if (classified.kind === "v3") {
      const confirmed = await commitSettings(dependencies, operationalProjection);
      return { kind: "ready", readOnly: false, source: "upgraded-v3", settings: confirmed, layout: layout.layout };
    }

    const confirmed = await commitSettings(dependencies, operationalProjection);
    return { kind: "ready", readOnly: false, source: "migrated-v1", settings: confirmed, layout: layout.layout };
  } catch {
    return readOnlyResult(operationalProjection, "migration-failed");
  }
}

async function prepareLayout(dependencies: MigrationDependencies): Promise<{ kind: "ready"; layout: HomeLayoutV1 } | { kind: "invalid" }> {
  const rawLayout = await readOptional(dependencies, dependencies.layoutPath);
  if (rawLayout !== null) {
    const parsed = parseJson(rawLayout);
    return homeLayoutSchema.safeParse(parsed).success
      ? { kind: "ready", layout: homeLayoutSchema.parse(parsed) }
      : { kind: "invalid" };
  }

  const encoded = JSON.stringify(canonicalHomeLayout, null, 2);
  await dependencies.writeAtomic(dependencies.layoutPath, encoded);
  await dependencies.onPhase?.("layout-created");
  const confirmed = homeLayoutSchema.safeParse(parseJson(await dependencies.readRaw(dependencies.layoutPath)));
  if (!confirmed.success) throw new Error("Home layout write verification failed");
  return { kind: "ready", layout: confirmed.data };
}

async function commitSettings(dependencies: MigrationDependencies, settings: WallTouchSettings): Promise<WallTouchSettings> {
  await dependencies.writeAtomic(dependencies.settingsPath, JSON.stringify(settings, null, 2));
  await dependencies.onPhase?.("settings-committed");
  const confirmed = settingsSchema.safeParse(parseJson(await dependencies.readRaw(dependencies.settingsPath)));
  if (!confirmed.success) throw new Error("Settings V4 write verification failed");
  await dependencies.onPhase?.("settings-readback");
  return confirmed.data;
}

function migrateV1(settings: WallTouchSettingsV1): WallTouchSettings {
  return {
    version: 4,
    visualTheme: "open-house",
    colorScheme: settings.theme,
    soundFeedback: "off",
    motionLevel: "ambient",
    startAtLogin: settings.startAtLogin,
    newsFeedUrl: settings.newsFeedUrl,
    photoFolder: settings.photoFolder,
    pokemonUrl: settings.pokemonUrl,
    calendarProvider: settings.calendarProvider,
    taskProvider: settings.taskProvider,
    photoProvider: settings.photoProvider,
    displayOffMinutes: settings.displayOffMinutes,
    ambientPhotoSeconds: settings.ambientPhotoSeconds,
    googleOAuthClientId: null
  };
}

function upgradeV2(settings: WallTouchSettingsV2): WallTouchSettings {
  return settingsV4Schema.parse({ ...settings, version: 4, soundFeedback: "off", googleOAuthClientId: null });
}

function upgradeV3(settings: WallTouchSettingsV3): WallTouchSettings {
  return settingsV4Schema.parse({ ...settings, version: 4, googleOAuthClientId: null });
}

function readOnlyResult(settings: WallTouchSettings, reason: "invalid-settings" | "invalid-layout" | "migration-failed"): SettingsMigrationResult {
  return { kind: "safe-home", readOnly: true, reason, repair: "retry-or-reset", settings, layout: canonicalHomeLayout };
}

type SettingsClassification =
  | { kind: "missing" }
  | { kind: "v1"; settings: WallTouchSettingsV1 }
  | { kind: "v3"; settings: WallTouchSettingsV3 }
  | { kind: "v4"; settings: WallTouchSettings }
  | { kind: "v2"; settings: WallTouchSettingsV2 }
  | { kind: "invalid" }
  | { kind: "newer-version"; version: number };

function classifySettings(raw: string | null): SettingsClassification {
  if (raw === null) return { kind: "missing" };
  const value = parseJson(raw);
  if (typeof value === "object" && value !== null && "version" in value && typeof value.version === "number" && value.version > 4) return { kind: "newer-version", version: value.version };
  if (isShippedV2DecisionPayload(value)) {
    const { soundFeedbackChoiceMade: _obsoleteDecision, ...candidate } = value;
    const migratedV2 = settingsV2Schema.safeParse(candidate);
    if (migratedV2.success) return { kind: "v2", settings: migratedV2.data };
  }
  const v1 = settingsV1Schema.safeParse(value);
  if (v1.success) return { kind: "v1", settings: v1.data };
  const v2 = settingsV2Schema.safeParse(value);
  if (v2.success) return { kind: "v2", settings: v2.data };
  const v3 = settingsV3Schema.safeParse(value);
  if (v3.success) return { kind: "v3", settings: v3.data };
  const v4 = settingsV4Schema.safeParse(value);
  if (v4.success) return { kind: "v4", settings: v4.data };
  return { kind: "invalid" };
}

function isShippedV2DecisionPayload(value: unknown): value is Record<string, unknown> & {
  version: 2;
  soundFeedbackChoiceMade: boolean;
} {
  return typeof value === "object"
    && value !== null
    && "version" in value
    && value.version === 2
    && "soundFeedbackChoiceMade" in value
    && typeof value.soundFeedbackChoiceMade === "boolean";
}

async function readOptional(dependencies: MigrationDependencies, path: string): Promise<string | null> {
  try {
    return await dependencies.readRaw(path);
  } catch (error) {
    if (error instanceof Error && (error.message.startsWith("ENOENT") || (error as NodeJS.ErrnoException).code === "ENOENT")) return null;
    throw error;
  }
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}
