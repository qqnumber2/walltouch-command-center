import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CustomApplications } from "./customApplications";
import { registerCustomApplicationsIpc } from "./customApplicationsIpc";
import { AtomicJsonStore } from "../storage";
import { createSettingsAccess } from "../settingsAccess";
import { defaultSettings, settingsSchema } from "../../shared/contracts";

describe("custom application IPC", () => {
  it("cleans durable and live preferences before a real stored shortcut disappears", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-custom-ipc-"));
    try {
      const store = new CustomApplications(join(directory, "custom-apps.json"));
      const item = await store.addWebsite({ name: "Owner tool", url: "https://example.com/" });
      const durable = new AtomicJsonStore(join(directory, "settings.json"), settingsSchema, defaultSettings);
      let live = settingsSchema.parse({ ...defaultSettings, appsShelf: { pinnedIds: ["calendar", item.id], hiddenIds: ["news", item.id] } });
      await durable.write(live);
      const access = createSettingsAccess({ settings: live, readOnly: false, read: () => durable.read(), write: value => durable.write(value), setLoginItem: () => undefined });
      const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
      registerCustomApplicationsIpc({ handle: (channel, handler) => { handlers.set(channel, handler); } }, {
        store, assertAuthorized: () => undefined, pickDesktop: async () => null,
        removePreferences: async id => { live = await access.removeApplicationPreferences(id); },
        catalog: () => ({ applications: store.catalog() }), changed: () => undefined
      });
      await handlers.get("applications:custom:remove")!({}, { applicationId: item.id });
      expect(store.catalog()).toEqual([]);
      expect(live.appsShelf).toEqual({ pinnedIds: ["calendar"], hiddenIds: ["news"] });
      expect((await durable.read()).appsShelf).toEqual({ pinnedIds: ["calendar"], hiddenIds: ["news"] });
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
  it("accepts only native-owned file selection and returns metadata, including cancellation", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-custom-ipc-"));
    try {
      const store = new CustomApplications(join(directory, "custom-apps.json"));
      const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>();
      let selection: string | null = null;
      let authorized = true;
      let changes = 0;
      let preferencesWritable = true;
      registerCustomApplicationsIpc({ handle: (channel, handler) => { handlers.set(channel, handler); } }, {
        store,
        assertAuthorized: () => { if (!authorized) throw new Error("UNTRUSTED"); },
        pickDesktop: async () => selection,
        removePreferences: async () => { if (!preferencesWritable) throw new Error("PREFERENCES_WRITE_FAILED"); },
        catalog: () => ({ applications: store.catalog() }),
        changed: () => { changes++; }
      });
      const pick = handlers.get("applications:custom:pick-desktop")!;
      await expect(pick({})).resolves.toBeNull();
      expect(changes).toBe(0);
      await expect(pick({}, { path: "C:\\Windows\\cmd.exe" })).rejects.toThrow("CUSTOM_APPLICATION_REQUEST_FAILED");
      selection = "C:\\Tools\\Owner App.lnk";
      const snapshot = await pick({});
      expect(snapshot).toEqual({ applications: [{ id: expect.stringMatching(/^custom-/), name: "Owner App", kind: "desktopApplication", route: null, canLaunch: true, availability: "available", pinned: false, custom: true }] });
      expect(JSON.stringify(snapshot)).not.toContain("C:");
      expect(changes).toBe(1);
      authorized = false;
      await expect(handlers.get("applications:custom:add-website")!({}, { name: "Tool", url: "https://example.com/" })).rejects.toThrow("CUSTOM_APPLICATION_REQUEST_FAILED");
      expect(store.catalog()).toHaveLength(1);
      authorized = true;
      await expect(handlers.get("applications:custom:add-website")!({}, { name: "Tool", url: "https://example.com/", args: ["--unsafe"] })).rejects.toThrow("CUSTOM_APPLICATION_REQUEST_FAILED");
      await expect(handlers.get("applications:custom:remove")!({}, { applicationId: "calendar" })).rejects.toThrow("CUSTOM_APPLICATION_REQUEST_FAILED");
      expect(store.catalog()).toHaveLength(1);
      preferencesWritable = false;
      await expect(handlers.get("applications:custom:remove")!({}, { applicationId: store.catalog()[0]!.id })).rejects.toThrow("CUSTOM_APPLICATION_REQUEST_FAILED");
      expect(store.catalog()).toHaveLength(1);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
});
