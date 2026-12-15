import { defaultSettings, settingsSchema } from "../shared/contracts";
import { createSettingsAccess } from "./settingsAccess";

describe("V4 settings access", () => {
  it("saves optional touch effects independently, survives reopening, and never rewrites absent preferences on read", async () => {
    let durable = { ...defaultSettings, soundFeedback: "subtle" as const, motionLevel: "still" as const, photoFolder: "C:/Owner/Photos" } as typeof defaultSettings;
    const original = structuredClone(durable);
    let writes = 0;
    const dependencies = { readOnly: false, read: async () => structuredClone(durable), write: async (next: typeof defaultSettings) => { writes++; durable = structuredClone(next); }, setLoginItem: () => { throw new Error("Touch effects must not alter autostart"); } };
    const access = createSettingsAccess({ ...dependencies, settings: durable });
    expect(writes).toBe(0);
    await access.update({ touchEffects: "lightning" });
    const reopened = createSettingsAccess({ ...dependencies, settings: settingsSchema.parse(durable) });
    expect(reopened.settings).toEqual({ ...original, touchEffects: "lightning" });
    await reopened.update({ touchEffects: "off" });
    expect(durable).toEqual({ ...original, touchEffects: "off" });
    await expect(reopened.update({ touchEffects: "physical-vibration" })).rejects.toThrow();
    expect(writes).toBe(2);
  });
  it("persists Cinematic Canopy independently and restores original Canopy without changing owner preferences", async () => {
    let durable = { ...defaultSettings, visualTheme: "living-canopy" as const, photoFolder: "C:/Owner/Photos", colorScheme: "night" as const } as typeof defaultSettings;
    const original = structuredClone(durable);
    const dependencies = { readOnly: false, read: async () => structuredClone(durable), write: async (next: typeof defaultSettings) => { durable = structuredClone(next); }, setLoginItem: () => undefined };
    const access = createSettingsAccess({ ...dependencies, settings: durable });
    await access.update({ visualTheme: "living-canopy-cinematic" });
    const reopened = createSettingsAccess({ ...dependencies, settings: settingsSchema.parse(durable) });
    expect(reopened.settings).toEqual({ ...original, visualTheme: "living-canopy-cinematic" });
    await reopened.update({ visualTheme: "living-canopy" });
    expect(durable).toEqual(original);
  });
  it("persists Never across reopening and keeps unrelated preferences", async () => {
    let durable: typeof defaultSettings = { ...defaultSettings, visualTheme: "nature", displayOffMinutes: 30 };
    const dependencies = { readOnly: false, read: async () => structuredClone(durable), write: async (next: typeof defaultSettings) => { durable = next; }, setLoginItem: () => undefined };
    const access = createSettingsAccess({ ...dependencies, settings: durable });
    await access.update({ displayOffMinutes: 0 });
    const reopened = createSettingsAccess({ ...dependencies, settings: settingsSchema.parse(durable) });
    expect(reopened.settings).toMatchObject({ displayOffMinutes: 0, visualTheme: "nature" });
    await reopened.update({ soundFeedback: "subtle" });
    expect(durable).toMatchObject({ displayOffMinutes: 0, soundFeedback: "subtle", visualTheme: "nature" });
    await reopened.update({ displayOffMinutes: 30 });
    expect(durable.displayOffMinutes).toBe(30);
  });

  it("removes retired custom IDs using latest serialized preferences and preserves unrelated settings", async () => {
    let durable = settingsSchema.parse({ ...defaultSettings, appsShelf: { pinnedIds: ["custom-retired", "calendar"], hiddenIds: ["custom-retired", "news"] } });
    const access = createSettingsAccess({ settings: durable, readOnly: false, read: async () => structuredClone(durable), write: async next => { durable = structuredClone(next); }, setLoginItem: () => undefined });
    const pending = access.update({ appsShelf: { pinnedIds: ["custom-retired", "calendar", "recipes"], hiddenIds: ["custom-retired", "news", "photos"] }, colorScheme: "day" });
    const removal = access.removeApplicationPreferences("custom-retired");
    await pending;
    await removal;
    expect(durable).toEqual({ ...defaultSettings, colorScheme: "day", appsShelf: { pinnedIds: ["calendar", "recipes"], hiddenIds: ["news", "photos"] } });
  });

  it("persists shelf favorites and hidden apps across reopening without replacing other settings", async () => {
    let durable = structuredClone(defaultSettings);
    const dependencies = { settings: durable, readOnly: false, read: async () => structuredClone(durable), write: async (next: typeof defaultSettings) => { durable = structuredClone(next); }, setLoginItem: () => undefined };
    const access = createSettingsAccess(dependencies);
    await access.update({ appsShelf: { pinnedIds: ["recipes"], hiddenIds: ["robinhood-web"] } });
    const reopened = createSettingsAccess({ ...dependencies, settings: settingsSchema.parse(durable) });
    expect(reopened.settings).toMatchObject({ visualTheme: "open-house", appsShelf: { pinnedIds: ["recipes"], hiddenIds: ["robinhood-web"] } });
    await reopened.update({ soundFeedback: "subtle" });
    expect(durable).toMatchObject({ soundFeedback: "subtle", appsShelf: { pinnedIds: ["recipes"], hiddenIds: ["robinhood-web"] } });
    await expect(reopened.update({ appsShelf: { pinnedIds: ["recipes", "recipes"], hiddenIds: [] } })).rejects.toThrow();
    await expect(reopened.update({ appsShelf: { pinnedIds: [], hiddenIds: ["../arbitrary"] } })).rejects.toThrow();
  });

  it("writes strict V4 setting changes and changes autostart only after a successful readback", async () => {
    const writes: Array<typeof defaultSettings> = [];
    const loginSettings: boolean[] = [];
    const access = createSettingsAccess({
      settings: defaultSettings,
      readOnly: false,
      read: async () => structuredClone(writes.at(-1) ?? defaultSettings),
      write: async (settings) => { writes.push(settings); },
      setLoginItem: (enabled) => { loginSettings.push(enabled); }
    });

    await expect(access.update({ startAtLogin: true })).resolves.toMatchObject({ version: 4, startAtLogin: true });
    expect(writes).toHaveLength(1);
    expect(loginSettings).toEqual([true]);
    await expect(access.update({ theme: "day" } as unknown as Record<string, unknown>)).rejects.toThrow();
  });

  it("persists a compact Subtle update as strict V4 without a legacy decision field", async () => {
    const writes: Array<typeof defaultSettings> = [];
    const access = createSettingsAccess({
      settings: defaultSettings,
      readOnly: false,
      read: async () => structuredClone(writes.at(-1) ?? defaultSettings),
      write: async (settings) => { writes.push(settings); },
      setLoginItem: () => undefined
    });

    await expect(access.update({ soundFeedback: "subtle" }))
      .resolves.toMatchObject({ version: 4, soundFeedback: "subtle" });
    expect(writes).toHaveLength(1);
    expect(settingsSchema.parse(writes[0])).toMatchObject({ soundFeedback: "subtle" });
    expect(writes[0]).not.toHaveProperty("soundFeedbackChoiceMade");
  });

  it("rejects the removed Sound decision field at the final persistence boundary", async () => {
    const writes: Array<typeof defaultSettings> = [];
    const access = createSettingsAccess({
      settings: defaultSettings,
      readOnly: false,
      read: async () => structuredClone(writes.at(-1) ?? defaultSettings),
      write: async (settings) => { writes.push(settings); },
      setLoginItem: () => undefined
    });

    await expect(access.update({ soundFeedback: "subtle", soundFeedbackChoiceMade: false })).rejects.toThrow();
    await expect(access.update({ soundFeedbackChoiceMade: false })).rejects.toThrow();
    expect(writes).toHaveLength(0);
  });

  it("rejects settings and photo-folder writes before any mutating callback in read-only Safe Home", async () => {
    const writes: Array<typeof defaultSettings> = [];
    const loginSettings: boolean[] = [];
    const access = createSettingsAccess({
      settings: defaultSettings,
      readOnly: true,
      read: async () => structuredClone(writes.at(-1) ?? defaultSettings),
      write: async (settings) => { writes.push(settings); },
      setLoginItem: (enabled) => { loginSettings.push(enabled); }
    });

    await expect(access.update({ startAtLogin: true })).rejects.toThrow("read-only");
    await expect(access.update({ unknown: true })).rejects.toThrow("read-only");
    await expect(access.configureGoogleOAuthClientId("123-example.apps.googleusercontent.com")).rejects.toThrow("read-only");
    await expect(access.choosePhotoFolder("C:/Photos")).rejects.toThrow("read-only");
    expect(writes).toEqual([]);
    expect(loginSettings).toEqual([]);
  });

  it("serializes the complete transaction behind a deferred physical write", async () => {
    const writes: Array<typeof defaultSettings> = [];
    const loginSettings: boolean[] = [];
    let releaseFirstWrite!: () => void;
    let markFirstWriteStarted!: () => void;
    const firstWriteStarted = new Promise<void>((resolve) => { markFirstWriteStarted = resolve; });
    const firstWriteRelease = new Promise<void>((resolve) => { releaseFirstWrite = resolve; });
    const access = createSettingsAccess({
      settings: defaultSettings,
      readOnly: false,
      read: async () => structuredClone(writes.at(-1) ?? defaultSettings),
      write: async (settings) => {
        writes.push(settings);
        if (writes.length === 1) {
          markFirstWriteStarted();
          await firstWriteRelease;
        }
      },
      setLoginItem: (enabled) => { loginSettings.push(enabled); }
    });

    const first = access.update({ startAtLogin: true });
    await firstWriteStarted;
    const second = access.update({ colorScheme: "day" });
    await Promise.resolve();

    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ startAtLogin: true, colorScheme: "auto" });
    expect(loginSettings).toEqual([]);

    releaseFirstWrite();
    await Promise.all([first, second]);

    expect(writes).toHaveLength(2);
    expect(writes[1]).toMatchObject({ startAtLogin: true, colorScheme: "day" });
    expect(access.settings).toMatchObject({ startAtLogin: true, colorScheme: "day" });
    expect(loginSettings).toEqual([true]);

    await access.update({ startAtLogin: true, motionLevel: "still" });
    expect(loginSettings).toEqual([true]);
  });

  it("persists Google OAuth client IDs only through the dedicated queued V4 operation", async () => {
    let durable = structuredClone(defaultSettings);
    const access = createSettingsAccess({
      settings: defaultSettings,
      readOnly: false,
      read: async () => structuredClone(durable),
      write: async (settings) => { durable = { ...settings, colorScheme: "night" }; },
      setLoginItem: () => undefined
    });

    expect("configureGoogleOAuthClientId" in access).toBe(true);
    await expect(access.update({ googleOAuthClientId: "123-example.apps.googleusercontent.com" })).rejects.toThrow();
    await expect(access.configureGoogleOAuthClientId("123-example.apps.googleusercontent.com"))
      .resolves.toMatchObject({ version: 4, googleOAuthClientId: "123-example.apps.googleusercontent.com", colorScheme: "night" });
    expect(access.settings).toEqual(durable);
  });
});
