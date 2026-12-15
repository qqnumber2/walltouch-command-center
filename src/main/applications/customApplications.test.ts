import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CustomApplications, launchCustomApplication } from "./customApplications";

describe("owner-defined applications", () => {
  it("checks authorization immediately before opening the registered target", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-custom-apps-"));
    try {
      const store = new CustomApplications(join(directory, "custom-apps.json"));
      const item = await store.addWebsite({ name: "Tool", url: "https://example.com/" });
      const effects: string[] = [];
      const ports = { assertAuthorized: async () => { effects.push("authorized"); }, openWebsite: async (url: string) => { effects.push(url); }, openDesktop: async (path: string) => { effects.push(path); } };
      expect(effects).toEqual([]);
      await launchCustomApplication(store, item.id, ports);
      expect(effects).toEqual(["authorized", "https://example.com/"]);
      effects.length = 0;
      await expect(launchCustomApplication(store, item.id, { ...ports, assertAuthorized: async () => { throw new Error("STALE"); } })).rejects.toThrow("STALE");
      expect(effects).toEqual([]);
      await expect(launchCustomApplication(store, "custom-unknown", ports)).rejects.toThrow();
      expect(effects).toEqual([]);
    } finally { await rm(directory, { recursive: true, force: true }); }
  });

  it("preserves malformed private storage instead of overwriting it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-custom-apps-"));
    try {
      const path = join(directory, "custom-apps.json");
      await writeFile(path, "owner data needing recovery", "utf8");
      const store = new CustomApplications(path);
      await expect(store.load()).rejects.toThrow("CUSTOM_APPLICATIONS_LOAD_FAILED");
      await expect(store.addWebsite({ name: "Tool", url: "https://example.com/" })).rejects.toThrow("CUSTOM_APPLICATIONS_READ_ONLY");
      expect(await readFile(path, "utf8")).toBe("owner data needing recovery");
    } finally { await rm(directory, { recursive: true, force: true }); }
  });

  it("persists metadata and resolves private launch targets only by registered ID", async () => {
    const directory = await mkdtemp(join(tmpdir(), "walltouch-custom-apps-"));
    try {
      const path = join(directory, "custom-apps.json");
      const store = new CustomApplications(path);
      await store.load();
      const website = await store.addWebsite({ name: "My tool", url: "https://example.com/tool" });
      const desktop = await store.addDesktop("C:\\Program Files\\My Tool\\tool.exe");
      expect(store.catalog()).toEqual([
        { id: website.id, name: "My tool", route: null, kind: "externalUrl", pinned: false, availability: "available", canLaunch: true, custom: true },
        { id: desktop.id, name: "tool", route: null, kind: "desktopApplication", pinned: false, availability: "available", canLaunch: true, custom: true }
      ]);
      const reopened = new CustomApplications(path);
      await reopened.load();
      expect(reopened.resolve(website.id)).toEqual({ kind: "externalUrl", target: "https://example.com/tool" });
      expect(reopened.resolve(desktop.id)).toEqual({ kind: "desktopApplication", target: "C:\\Program Files\\My Tool\\tool.exe" });
      expect(() => reopened.resolve("C:\\Windows\\cmd.exe")).toThrow();
      await reopened.remove(website.id);
      const persisted = JSON.parse(await readFile(path, "utf8"));
      expect(persisted.applications).toHaveLength(1);
      expect(() => reopened.resolve(website.id)).toThrow();
      await expect(reopened.remove("calendar")).rejects.toThrow();
    } finally { await rm(directory, { recursive: true, force: true }); }
  });

  it.each(["javascript:alert(1)", "file:///C:/tool.exe", "https://user:secret@example.com", "spotify:", "not a URL"])("rejects unsafe website %s", async url => {
    const store = new CustomApplications("unused-custom-apps.json");
    await expect(store.addWebsite({ name: "Unsafe", url })).rejects.toThrow();
    expect(store.catalog()).toEqual([]);
  });

  it.each(["tool.exe", "\\\\server\\tool.exe", "C:\\tool.cmd", "C:\\tool.exe --unsafe"])("rejects non-local executable selection %s", async path => {
    const store = new CustomApplications("unused-custom-apps.json");
    await expect(store.addDesktop(path)).rejects.toThrow();
  });
});
