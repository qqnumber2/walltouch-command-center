import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
import type { SmartHomeSnapshot } from "../shared/contracts";
import {
  HueCacheStore,
  HueCredentialStore,
  type EncryptionPort,
  type HueCredentials
} from "./hueStore";

const credentials: HueCredentials = {
  bridgeId: "001788fffe111111",
  bridgeName: "Kitchen bridge",
  address: "192.168.1.20",
  port: 443,
  applicationKey: "application-secret",
  clientKey: "client-secret",
  certificateFingerprint256: "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99"
};

const snapshot: SmartHomeSnapshot = {
  bridges: [{ id: "001788fffe111111", name: "Kitchen bridge", reachable: true }],
  rooms: [], zones: [],
  lights: [{ id: "light-1", name: "Kitchen lamp", reachable: true, on: true, brightnessPercent: 75 }],
  scenes: [], recentCommands: []
};

function encryption(available = true): EncryptionPort {
  return {
    isAvailable: () => available,
    encrypt: (value) => Buffer.from(`protected:${value}`).toString("base64"),
    decrypt: (value) => {
      const plaintext = Buffer.from(value, "base64").toString("utf8");
      if (!plaintext.startsWith("protected:")) throw new Error("ciphertext invalid");
      return plaintext.slice("protected:".length);
    }
  };
}

describe("Hue credential and cache stores", () => {
  let root = "";
  let credentialPath = "";
  let cachePath = "";

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "walltouch-hue-store-"));
    credentialPath = join(root, "auth", "hue-bridge-v1.json");
    cachePath = join(root, "cache", "hue-state-v1.json");
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("persists only encrypted base64 keys and restores the pinned bridge credentials", async () => {
    const store = new HueCredentialStore({ filePath: credentialPath, encryption: encryption() });

    await store.write(credentials);

    const persisted = JSON.parse(await readFile(credentialPath, "utf8"));
    expect(persisted).toEqual({
      version: 1,
      bridgeId: credentials.bridgeId,
      bridgeName: credentials.bridgeName,
      address: credentials.address,
      port: credentials.port,
      applicationKey: expect.stringMatching(/^[A-Za-z0-9+/]+={0,2}$/),
      clientKey: expect.stringMatching(/^[A-Za-z0-9+/]+={0,2}$/),
      certificateFingerprint256: credentials.certificateFingerprint256
    });
    expect(JSON.stringify(persisted)).not.toContain(credentials.applicationKey);
    expect(JSON.stringify(persisted)).not.toContain(credentials.clientKey!);
    await expect(new HueCredentialStore({ filePath: credentialPath, encryption: encryption() }).read()).resolves.toEqual(credentials);
  });

  it("treats malformed or undecryptable credential records as unconfigured without returning a key", async () => {
    await mkdir(join(root, "auth"), { recursive: true });
    await writeFile(credentialPath, JSON.stringify({
      version: 1,
      bridgeId: credentials.bridgeId,
      bridgeName: credentials.bridgeName,
      address: credentials.address,
      port: credentials.port,
      applicationKey: "not-base64!",
      certificateFingerprint256: credentials.certificateFingerprint256
    }), "utf8");
    const malformed = new HueCredentialStore({ filePath: credentialPath, encryption: encryption() });
    await expect(malformed.read()).resolves.toBeNull();

    await writeFile(credentialPath, JSON.stringify({
      version: 1,
      bridgeId: credentials.bridgeId,
      bridgeName: credentials.bridgeName,
      address: credentials.address,
      port: credentials.port,
      applicationKey: Buffer.from("unreadable").toString("base64"),
      certificateFingerprint256: credentials.certificateFingerprint256
    }), "utf8");
    const corrupt = new HueCredentialStore({ filePath: credentialPath, encryption: encryption() });
    await expect(corrupt.read()).resolves.toBeNull();
  });

  it("fails closed on a corrupt primary instead of resurrecting a stale credential backup", async () => {
    const store = new HueCredentialStore({ filePath: credentialPath, encryption: encryption() });
    const first = { ...credentials, applicationKey: "application-key-a" };
    const second = { ...credentials, applicationKey: "application-key-b" };
    await store.write(first);
    await store.write(second);
    await expect(readFile(`${credentialPath}.bak`, "utf8")).resolves.toContain(
      Buffer.from("protected:application-key-a").toString("base64")
    );
    await writeFile(credentialPath, "{corrupt-primary", "utf8");

    await expect(new HueCredentialStore({ filePath: credentialPath, encryption: encryption() }).read()).resolves.toBeNull();
    await expect(readFile(credentialPath, "utf8")).resolves.toBe("{corrupt-primary");
    await expect(readFile(`${credentialPath}.bak`, "utf8")).resolves.toContain(
      Buffer.from("protected:application-key-a").toString("base64")
    );
  });

  it("uses only a strict valid cache backup and never accepts an oversized fallback", async () => {
    const first = new HueCacheStore({ filePath: cachePath });
    await first.write(snapshot);
    await first.write({ ...snapshot, lights: [{ ...snapshot.lights[0], brightnessPercent: 30 }] });
    await writeFile(cachePath, "{broken", "utf8");

    await expect(new HueCacheStore({ filePath: cachePath }).read()).resolves.toEqual(snapshot);

    await writeFile(cachePath, JSON.stringify({ version: 1, snapshot: { ...snapshot, lights: Array.from({ length: 129 }, () => snapshot.lights[0]) } }), "utf8");
    await writeFile(`${cachePath}.bak`, JSON.stringify({ version: 1, snapshot: { ...snapshot, lights: Array.from({ length: 129 }, () => snapshot.lights[0]) } }), "utf8");
    await expect(new HueCacheStore({ filePath: cachePath }).read()).resolves.toBeNull();
  });

  it("serializes concurrent writes and preserves the final complete Hue documents", async () => {
    const credentialStore = new HueCredentialStore({ filePath: credentialPath, encryption: encryption() });
    const cacheStore = new HueCacheStore({ filePath: cachePath });
    const writes = Array.from({ length: 6 }, (_, index) => Promise.all([
      credentialStore.write({ ...credentials, bridgeName: `Bridge ${index}` }),
      cacheStore.write({ ...snapshot, lights: [{ ...snapshot.lights[0], brightnessPercent: index }] })
    ]));

    await Promise.all(writes);

    await expect(credentialStore.read()).resolves.toEqual({ ...credentials, bridgeName: "Bridge 5" });
    await expect(cacheStore.read()).resolves.toEqual({ ...snapshot, lights: [{ ...snapshot.lights[0], brightnessPercent: 5 }] });
  });

  it("removes only Hue credentials and cached state on disconnect", async () => {
    const credentialStore = new HueCredentialStore({ filePath: credentialPath, encryption: encryption() });
    const cacheStore = new HueCacheStore({ filePath: cachePath });
    const unrelatedPath = join(root, "weather", "weather-location.json");
    await credentialStore.write(credentials);
    await cacheStore.write(snapshot);
    await mkdir(join(root, "weather"), { recursive: true });
    await writeFile(unrelatedPath, "weather", "utf8");

    await Promise.all([credentialStore.remove(), cacheStore.remove()]);

    await expect(credentialStore.read()).resolves.toBeNull();
    await expect(cacheStore.read()).resolves.toBeNull();
    await expect(readFile(unrelatedPath, "utf8")).resolves.toBe("weather");
  });
});
