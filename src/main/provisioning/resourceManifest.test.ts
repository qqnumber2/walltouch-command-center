import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  loadVerifiedResourceManifest,
  provisioningResourceManifest
} from "./resourceManifest";
import {
  expectedResourceManifestBytes,
  expectedResourceManifestSha256
} from "./resourceManifest.generated";

describe("provisioningResourceManifest", () => {
  it("is immutable and matches every declared source resource", async () => {
    expect(Object.isFrozen(provisioningResourceManifest)).toBe(true);
    expect(Object.keys(provisioningResourceManifest)).toHaveLength(8);

    for (const [relativePath, expected] of Object.entries(provisioningResourceManifest)) {
      const bytes = await readFile(resolve("resources", relativePath));
      expect(createHash("sha256").update(bytes).digest("hex"), relativePath).toBe(expected);
    }
  });

  it("matches the exact checked-in complete manifest bytes and verifies every listed resource", async () => {
    const manifestBytes = await readFile(resolve("resources", "RESOURCE-MANIFEST.json"));
    expect(manifestBytes.byteLength).toBe(expectedResourceManifestBytes);
    expect(createHash("sha256").update(manifestBytes).digest("hex")).toBe(expectedResourceManifestSha256);

    const reads: string[] = [];
    const verified = await loadVerifiedResourceManifest(async (relativePath) => {
      reads.push(relativePath);
      return readFile(resolve("resources", relativePath));
    });
    expect(reads[0]).toBe("RESOURCE-MANIFEST.json");
    expect(reads.slice(1)).toEqual(verified.files.map((file) => file.path));
    expect(verified.files.length).toBeGreaterThan(8);
  });

  it("rejects changed manifest bytes before reading any listed resource", async () => {
    const bytes = await readFile(resolve("resources", "RESOURCE-MANIFEST.json"));
    const reads: string[] = [];
    await expect(loadVerifiedResourceManifest(async (relativePath) => {
      reads.push(relativePath);
      if (relativePath === "RESOURCE-MANIFEST.json") return Buffer.concat([bytes, Buffer.from(" ")]);
      throw new Error("listed resource must not be read");
    })).rejects.toThrow(/manifest|digest|bytes/i);
    expect(reads).toEqual(["RESOURCE-MANIFEST.json"]);
  });
});
