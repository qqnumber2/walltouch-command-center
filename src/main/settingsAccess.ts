import { googleOAuthClientIdSchema, settingsPatchSchema, settingsSchema, type WallTouchSettings } from "../shared/contracts";

export interface SettingsAccessDependencies {
  settings: WallTouchSettings;
  readOnly: boolean;
  read(): Promise<WallTouchSettings>;
  write(settings: WallTouchSettings): Promise<void>;
  setLoginItem(enabled: boolean): void;
}

export interface SettingsAccess {
  readonly settings: WallTouchSettings;
  assertWriteEnabled(): void;
  update(rawPatch: unknown): Promise<WallTouchSettings>;
  removeApplicationPreferences(applicationId: string): Promise<WallTouchSettings>;
  configureGoogleOAuthClientId(rawClientId: unknown): Promise<WallTouchSettings>;
  choosePhotoFolder(path: string): Promise<WallTouchSettings>;
}

export function createSettingsAccess(dependencies: SettingsAccessDependencies): SettingsAccess {
  let settings = dependencies.settings;
  let queue: Promise<void> = Promise.resolve();
  const assertWriteEnabled = (): void => {
    if (dependencies.readOnly) throw new Error("Settings are read-only while Safe Home is active.");
  };
  const serialize = <T>(operation: () => Promise<T>): Promise<T> => {
    const next = queue.then(operation, operation);
    queue = next.then(() => undefined, () => undefined);
    return next;
  };
  const persist = async (next: WallTouchSettings): Promise<WallTouchSettings> => {
    assertWriteEnabled();
    await dependencies.write(next);
    const confirmed = settingsSchema.parse(await dependencies.read());
    const loginChanged = confirmed.startAtLogin !== settings.startAtLogin;
    settings = confirmed;
    if (loginChanged) dependencies.setLoginItem(confirmed.startAtLogin);
    return settings;
  };

  return {
    get settings(): WallTouchSettings {
      return settings;
    },
    assertWriteEnabled,
    async update(rawPatch: unknown): Promise<WallTouchSettings> {
      assertWriteEnabled();
      return serialize(async () => {
        assertWriteEnabled();
        const patch = settingsPatchSchema.parse(rawPatch);
        return persist(settingsSchema.parse({ ...settings, ...patch, version: 4 }));
      });
    },
    async configureGoogleOAuthClientId(rawClientId: unknown): Promise<WallTouchSettings> {
      assertWriteEnabled();
      return serialize(async () => {
        assertWriteEnabled();
        const googleOAuthClientId = googleOAuthClientIdSchema.parse(rawClientId);
        return persist(settingsSchema.parse({ ...settings, googleOAuthClientId, version: 4 }));
      });
    },
    async removeApplicationPreferences(applicationId: string): Promise<WallTouchSettings> {
      assertWriteEnabled();
      return serialize(async () => {
        assertWriteEnabled();
        const current = settings.appsShelf;
        if (!current || (!current.pinnedIds.includes(applicationId) && !current.hiddenIds.includes(applicationId))) return settings;
        return persist(settingsSchema.parse({ ...settings, appsShelf: {
          pinnedIds: current.pinnedIds.filter(id => id !== applicationId),
          hiddenIds: current.hiddenIds.filter(id => id !== applicationId)
        } }));
      });
    },
    async choosePhotoFolder(path: string): Promise<WallTouchSettings> {
      return serialize(() => persist(settingsSchema.parse({ ...settings, photoFolder: path, version: 4 })));
    }
  };
}
