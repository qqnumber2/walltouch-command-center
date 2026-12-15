import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SpotifyTokenStore,
  type SpotifyTokenEncryption,
  type SpotifyTokenRecord
} from "./spotifyTokenStore";

const tokenRecord: SpotifyTokenRecord = {
  version: 1,
  accessToken: "access-secret",
  refreshToken: "refresh-secret",
  expiresAt: "2026-09-02T13:00:00.000Z",
  refreshTokenExpiresAt: "2027-03-02T12:00:00.000Z",
  grantedScopes: ["user-read-playback-state"],
  authorizedAt: "2026-09-02T12:00:00.000Z"
};

function encryption(available = true): SpotifyTokenEncryption {
  return {
    isAvailable: async () => available,
    encrypt: async (plaintext) => Buffer.from(`protected:${Buffer.from(plaintext).toString("base64")}`),
    decrypt: async (ciphertext) => {
      const text = ciphertext.toString();
      if (!text.startsWith("protected:")) throw new Error("invalid ciphertext");
      return Buffer.from(text.slice("protected:".length), "base64").toString("utf8");
    }
  };
}

describe("SpotifyTokenStore", () => {
  let root = "";
  let path = "";

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "walltouch-spotify-token-"));
    path = join(root, "spotify-token-v1.json");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("persists only an encrypted envelope and restores the record", async () => {
    const store = new SpotifyTokenStore({ filePath: path, encryption: encryption() });
    await store.initialize();
    await store.write(tokenRecord);

    const raw = await readFile(path, "utf8");
    expect(raw).not.toContain("access-secret");
    expect(raw).not.toContain("refresh-secret");
    expect(JSON.parse(raw)).toEqual({ version: 1, ciphertext: expect.any(String) });
    expect(store.snapshot()).toEqual({ state: "available" });

    const restarted = new SpotifyTokenStore({ filePath: path, encryption: encryption() });
    await expect(restarted.initialize()).resolves.toEqual({ state: "available" });
    await expect(restarted.read()).resolves.toEqual(tokenRecord);
  });

  it("fails closed on corrupt primary data instead of resurrecting a stale backup", async () => {
    const store = new SpotifyTokenStore({ filePath: path, encryption: encryption() });
    await store.initialize();
    await store.write(tokenRecord);
    await store.write({ ...tokenRecord, accessToken: "new-access" });
    await writeFile(path, "{corrupt", "utf8");

    const restarted = new SpotifyTokenStore({ filePath: path, encryption: encryption() });
    await expect(restarted.initialize()).resolves.toEqual({ state: "corrupt" });
    await expect(restarted.read()).resolves.toBeNull();
  });

  it("refuses plaintext fallback when platform encryption is unavailable", async () => {
    const store = new SpotifyTokenStore({ filePath: path, encryption: encryption(false) });
    await store.initialize();

    await expect(store.write(tokenRecord)).rejects.toThrow("Spotify token encryption is unavailable");
    await expect(readFile(path, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("deletes the primary and backup atomically scoped to Spotify", async () => {
    const store = new SpotifyTokenStore({ filePath: path, encryption: encryption() });
    await store.initialize();
    await store.write(tokenRecord);
    await store.write({ ...tokenRecord, accessToken: "rotated-access" });

    await store.delete();

    expect(store.snapshot()).toEqual({ state: "empty" });
    await expect(readFile(path, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(`${path}.bak`, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });
});
