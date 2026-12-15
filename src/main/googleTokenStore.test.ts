import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GoogleTokenStore,
  type GoogleTokenDocument,
  type GoogleTokenEncryption
} from "./googleTokenStore";

const tokenDocument: GoogleTokenDocument = {
  version: 1,
  accessToken: "access-secret",
  refreshToken: "refresh-secret",
  expiresAt: "2026-09-02T13:00:00.000Z",
  refreshTokenExpiresAt: "2026-09-09T12:00:00.000Z",
  grantedScopes: ["openid", "email"],
  accountLabel: "owner@example.com",
  authorizedAt: "2026-09-02T12:00:00.000Z"
};

function encryption(available = true): GoogleTokenEncryption {
  return {
    isAvailable: async () => available,
    encrypt: async (plaintext) => Buffer.from(`protected:${Buffer.from(plaintext).toString("base64")}`),
    decrypt: async (ciphertext) => {
      const encoded = ciphertext.toString().replace(/^protected:/, "");
      return Buffer.from(encoded, "base64").toString("utf8");
    }
  };
}

describe("GoogleTokenStore", () => {
  let root: string;
  let path: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "walltouch-google-token-"));
    path = join(root, "google-oauth-v1.json");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("persists only an encrypted token envelope and exposes a secret-free snapshot", async () => {
    const store = new GoogleTokenStore({ filePath: path, encryption: encryption() });
    await store.initialize();

    await store.write(tokenDocument);

    const raw = await readFile(path, "utf8");
    expect(raw).not.toContain("access-secret");
    expect(raw).not.toContain("refresh-secret");
    expect(JSON.parse(raw)).toEqual({
      version: 1,
      ciphertext: expect.any(String)
    });
    expect(store.snapshot()).toEqual({ state: "available" });
    expect(store.snapshot()).not.toHaveProperty("plaintextRefreshToken");
    await expect(store.read()).resolves.toEqual(tokenDocument);
  });

  it("decrypts a valid document after restart and removes primary and backup bytes on delete", async () => {
    const first = new GoogleTokenStore({ filePath: path, encryption: encryption() });
    await first.initialize();
    await first.write(tokenDocument);

    const restarted = new GoogleTokenStore({ filePath: path, encryption: encryption() });
    await expect(restarted.initialize()).resolves.toEqual({ state: "available" });
    await expect(restarted.read()).resolves.toEqual(tokenDocument);

    await restarted.delete();
    expect(restarted.snapshot()).toEqual({ state: "empty" });
    await expect(readFile(path, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(`${path}.bak`, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("isolates corrupt ciphertext as corrupt instead of returning token material", async () => {
    await writeFile(path, JSON.stringify({ version: 1, ciphertext: "not-protected-data" }), "utf8");
    const store = new GoogleTokenStore({ filePath: path, encryption: encryption() });

    await expect(store.initialize()).resolves.toEqual({ state: "corrupt" });
    await expect(store.read()).resolves.toBeNull();
    expect(store.snapshot()).toEqual({ state: "corrupt" });
  });

  it("refuses to persist when platform encryption is unavailable and never falls back to plaintext", async () => {
    const store = new GoogleTokenStore({ filePath: path, encryption: encryption(false) });
    await store.initialize();

    await expect(store.write(tokenDocument)).rejects.toThrow("Google token encryption is unavailable");
    await expect(readFile(path, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    expect(store.snapshot()).toEqual({ state: "empty" });
  });
});
