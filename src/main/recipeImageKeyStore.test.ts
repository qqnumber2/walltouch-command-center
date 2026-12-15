import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RecipeImageKeyStore, openRecipeImageSetup } from "./recipeImageKeyStore";

describe("Recipe image key settings", () => {
  let directory = "";
  beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), "walltouch-recipe-key-")); });
  afterEach(async () => { await rm(directory, { recursive: true, force: true }); });

  const encryption = {
    isAvailable: () => true,
    encrypt: async (text: string) => Buffer.from(text).map(byte => byte ^ 0x5a),
    decrypt: async (bytes: Uint8Array) => Buffer.from(bytes).map(byte => byte ^ 0x5a).toString()
  };

  it("persists encrypted saved keys, prefers them after restart, and reveals environment fallback on removal", async () => {
    const filePath = join(directory, "key.json");
    const options = { filePath, encryption, getEnvironmentKey: () => "environment-private-key" };
    const store = new RecipeImageKeyStore(options);
    await expect(store.settings()).resolves.toEqual({ configured: true, source: "environment" });
    await expect(store.configure(" saved-private-key ")).resolves.toEqual({ configured: true, source: "saved" });
    expect(await readFile(filePath, "utf8")).not.toContain("saved-private-key");
    const restarted = new RecipeImageKeyStore(options);
    await expect(restarted.getApiKey()).resolves.toBe("saved-private-key");
    await expect(restarted.settings()).resolves.toEqual({ configured: true, source: "saved" });
    await expect(restarted.configure(null)).resolves.toEqual({ configured: true, source: "environment" });
    await expect(restarted.getApiKey()).resolves.toBe("environment-private-key");
    await expect(readFile(filePath, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    await expect(new RecipeImageKeyStore({ ...options, getEnvironmentKey: () => "  " }).settings()).resolves.toEqual({ configured: false, source: "none" });
  });

  it("does not store plaintext or expose key-bearing storage failures when encryption is unavailable", async () => {
    const filePath = join(directory, "key.json");
    const store = new RecipeImageKeyStore({
      filePath, getEnvironmentKey: () => null,
      encryption: { ...encryption, isAvailable: () => false }
    });
    await expect(store.configure("private-key")).rejects.toThrow("Recipe image key could not be saved.");
    await expect(readFile(filePath, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    const broken = new RecipeImageKeyStore({
      filePath, getEnvironmentKey: () => null,
      encryption: { ...encryption, encrypt: async () => { throw new Error("private-key"); } }
    });
    await expect(broken.configure("private-key")).rejects.toThrow("Recipe image key could not be saved.");
  });

  it("serializes save/remove and rejects blank keys without deleting a prior setting", async () => {
    const store = new RecipeImageKeyStore({ filePath: join(directory, "key.json"), encryption, getEnvironmentKey: () => null });
    await store.configure("private-key");
    await expect(store.configure(" ")).rejects.toThrow();
    await expect(store.getApiKey()).resolves.toBe("private-key");
    await Promise.all([store.configure("replacement-key"), store.configure(null)]);
    await expect(store.settings()).resolves.toEqual({ configured: false, source: "none" });
  });

  it("opens only the fixed key management page after a fresh user gesture", async () => {
    const opened: string[] = [];
    const open = async (url: string): Promise<void> => { opened.push(url); };
    await expect(openRecipeImageSetup(() => false, open)).rejects.toThrow();
    expect(opened).toEqual([]);
    await openRecipeImageSetup(() => true, open);
    expect(opened).toEqual(["https://serpapi.com/manage-api-key"]);
  });
});
