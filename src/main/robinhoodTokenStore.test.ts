import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  RobinhoodTokenStore,
  type RobinhoodCredentialDocument,
  type RobinhoodTokenEncryption
} from "./robinhoodTokenStore";

const credentials: RobinhoodCredentialDocument = {
  version: 1,
  issuer: "https://agent.robinhood.com",
  clientInformation: {
    client_id: "dynamic-client-id",
    client_secret: "dynamic-client-secret",
    redirect_uris: ["http://127.0.0.1:49152/robinhood/callback"]
  },
  tokens: {
    access_token: "access-secret",
    refresh_token: "refresh-secret",
    token_type: "Bearer",
    expires_in: 3600,
    scope: "portfolio:read"
  },
  authorizedAt: "2026-09-03T16:00:00.000Z"
};

function encryption(available = true): RobinhoodTokenEncryption {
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

describe("RobinhoodTokenStore", () => {
  let root = "";
  let path = "";

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "walltouch-robinhood-token-"));
    path = join(root, "robinhood-oauth-v1.json");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("encrypts both dynamic client information and OAuth tokens", async () => {
    const store = new RobinhoodTokenStore({ filePath: path, encryption: encryption() });
    await store.initialize();
    await store.write(credentials);

    const raw = await readFile(path, "utf8");
    expect(raw).not.toContain("dynamic-client-id");
    expect(raw).not.toContain("dynamic-client-secret");
    expect(raw).not.toContain("access-secret");
    expect(raw).not.toContain("refresh-secret");
    expect(JSON.parse(raw)).toEqual({ version: 1, ciphertext: expect.any(String) });

    const restarted = new RobinhoodTokenStore({ filePath: path, encryption: encryption() });
    await expect(restarted.initialize()).resolves.toEqual({ state: "available" });
    await expect(restarted.read()).resolves.toEqual(credentials);
  });

  it("fails closed on corruption and when safe storage is unavailable", async () => {
    const store = new RobinhoodTokenStore({ filePath: path, encryption: encryption() });
    await store.initialize();
    await store.write(credentials);
    await store.write({ ...credentials, authorizedAt: "2026-09-03T17:00:00.000Z" });
    await writeFile(path, "{corrupt", "utf8");

    const restarted = new RobinhoodTokenStore({ filePath: path, encryption: encryption() });
    await expect(restarted.initialize()).resolves.toEqual({ state: "corrupt" });
    await expect(restarted.read()).resolves.toBeNull();

    const unavailable = new RobinhoodTokenStore({ filePath: join(root, "unavailable.json"), encryption: encryption(false) });
    await unavailable.initialize();
    await expect(unavailable.write(credentials)).rejects.toThrow("Robinhood credential encryption is unavailable");
  });

  it("deletes only the Robinhood credential files", async () => {
    const store = new RobinhoodTokenStore({ filePath: path, encryption: encryption() });
    await store.initialize();
    await store.write(credentials);
    await store.write({ ...credentials, authorizedAt: "2026-09-03T17:00:00.000Z" });
    await store.delete();

    expect(store.snapshot()).toEqual({ state: "empty" });
    await expect(readFile(path, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(`${path}.bak`, "utf8")).rejects.toMatchObject({ code: "ENOENT" });
  });
});
