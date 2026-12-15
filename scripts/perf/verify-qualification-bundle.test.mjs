import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, rename, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { COMMON_SOURCE_INPUT_HASH_EXCLUSIONS } from "../buildIdentity.mjs";
import {
  qualificationBundleMaximumFileBytes,
  verifyQualificationBundle
} from "./verify-qualification-bundle.mjs";

const script = resolve("scripts/perf/verify-qualification-bundle.mjs");
const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("verify-qualification-bundle", () => {
  it("accepts an exact qualification bundle and emits one canonical path-free CLI record", async () => {
    const fixture = await createBundle();
    await expect(verifyQualificationBundle(fixture.app)).resolves.toEqual({
      schemaVersion: 1,
      profile: "qualification",
      bundleSha256: fixture.manifest.bundleSha256,
      fileCount: fixture.manifest.bundleFiles.length
    });

    const result = spawnSync(process.execPath, [script, "--app", fixture.app], { encoding: "utf8", timeout: 10_000 });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toBe(`${JSON.stringify({
      schemaVersion: 1,
      profile: "qualification",
      bundleSha256: fixture.manifest.bundleSha256,
      fileCount: fixture.manifest.bundleFiles.length
    })}\n`);
    expect(result.stdout).not.toContain(fixture.app);
  });

  it("binds current source verification to the exact validated manifest bytes", async () => {
    const fixture = await createBundle();
    const manifestBytes = await readFile(join(fixture.app, "build-manifest.json"));
    const currentSourceIdentity = {
      profile: fixture.manifest.profile,
      gitCommit: fixture.manifest.gitCommit,
      dirtyPatchHash: fixture.manifest.dirtyPatchHash,
      commonSourceInputHash: fixture.manifest.commonSourceInputHash,
      fullBuildInputHash: fixture.manifest.fullBuildInputHash,
      commonSourceInputHashExclusions: fixture.manifest.commonSourceInputHashExclusions
    };

    await expect(verifyQualificationBundle(fixture.app, { currentSourceIdentity })).resolves.toMatchObject({
      manifestSha256: sha256(manifestBytes),
      sourceIdentityVerified: true
    });
    await expect(verifyQualificationBundle(fixture.app, {
      currentSourceIdentity: { ...currentSourceIdentity, gitCommit: "f".repeat(40) }
    })).rejects.toThrow(/current source|source identity/i);

    const swappedManifest = Buffer.from(`${JSON.stringify({ ...fixture.manifest, gitCommit: "e".repeat(40) })}\n`);
    await expect(verifyQualificationBundle(fixture.app, { currentSourceIdentity }, {
      readFinalManifest: async () => swappedManifest
    })).rejects.toThrow(/manifest.*changed|changed.*manifest/i);
  });

  it("rejects a bundle file replaced after the second closure check", async () => {
    const fixture = await createBundle();
    const manifestBytes = await readFile(join(fixture.app, "build-manifest.json"));
    const replacementPath = join(fixture.root, "replacement-index.js");
    const verifiedPath = join(fixture.app, "main", "index.js");
    await writeFile(replacementPath, "main", "utf8");

    await expect(verifyQualificationBundle(fixture.app, {}, {
      readFinalManifest: async () => {
        await rm(verifiedPath);
        await rename(replacementPath, verifiedPath);
        return manifestBytes;
      }
    })).rejects.toThrow(/changed|hash|identity/i);
  });

  it("rejects a bundle file rewritten after the second closure check", async () => {
    const fixture = await createBundle();
    const manifestBytes = await readFile(join(fixture.app, "build-manifest.json"));
    const verifiedPath = join(fixture.app, "main", "index.js");

    await expect(verifyQualificationBundle(fixture.app, {}, {
      readFinalManifest: async () => {
        await writeFile(verifiedPath, "tampered after closure", "utf8");
        return manifestBytes;
      }
    })).rejects.toThrow(/changed|hash|identity/i);
  });

  it("compares closure in canonical full-path order rather than traversal order", async () => {
    const fixture = await createBundle({ files: { "a.js": "root", "a/x.js": "nested" } });
    await expect(verifyQualificationBundle(fixture.app)).resolves.toMatchObject({
      bundleSha256: fixture.manifest.bundleSha256,
      fileCount: 2
    });
  });

  it("rejects changed file bytes and a post-launch bundle that differs from the pre-launch identity", async () => {
    const changed = await createBundle();
    await writeFile(join(changed.app, "main", "index.js"), "changed bytes", "utf8");
    await expect(verifyQualificationBundle(changed.app)).rejects.toThrow(/hash/i);

    const replacement = await createBundle({ files: { "main/index.js": "replacement", "preload/qualification.mjs": "preload", "renderer/shell.html": "<main></main>" } });
    await expect(verifyQualificationBundle(replacement.app, { expectedBundleSha256: "f".repeat(64) })).rejects.toThrow(/pre-launch/i);
  });

  it("rejects an extra file and a declared file missing from disk", async () => {
    const extra = await createBundle();
    await writeFile(join(extra.app, "unexpected.js"), "extra", "utf8");
    await expect(verifyQualificationBundle(extra.app)).rejects.toThrow(/closure|unexpected/i);

    const missing = await createBundle();
    await rm(join(missing.app, missing.manifest.bundleFiles[0].path));
    await expect(verifyQualificationBundle(missing.app)).rejects.toThrow(/closure|missing/i);
  });

  it("rejects symlink and junction reparse entries before reading their targets", async () => {
    const fixture = await createBundle();
    const outside = join(fixture.root, "outside");
    await mkdir(outside);
    await writeFile(join(outside, "payload.js"), "outside", "utf8");
    await symlink(outside, join(fixture.app, "linked"), process.platform === "win32" ? "junction" : "dir");
    await expect(verifyQualificationBundle(fixture.app)).rejects.toThrow(/symlink|reparse/i);
  });

  it.each([
    ["traversal", (manifest) => { manifest.bundleFiles[0].path = "../escape.js"; }],
    ["duplicate", (manifest) => { manifest.bundleFiles.splice(1, 0, { ...manifest.bundleFiles[0] }); }],
    ["case-folded duplicate", (manifest) => {
      manifest.bundleFiles.splice(1, 0, { ...manifest.bundleFiles[0], path: manifest.bundleFiles[0].path.toUpperCase() });
    }],
    ["unsorted", (manifest) => { manifest.bundleFiles.reverse(); }]
  ])("rejects %s manifest paths", async (_label, mutate) => {
    const fixture = await createBundle();
    mutate(fixture.manifest);
    await writeManifest(fixture.app, fixture.manifest);
    await expect(verifyQualificationBundle(fixture.app)).rejects.toThrow(/path|duplicate|sorted/i);
  });

  it("rejects an oversized manifest before parsing it", async () => {
    const fixture = await createBundle();
    const manifestPath = join(fixture.app, "build-manifest.json");
    const original = await readFile(manifestPath);
    await writeFile(manifestPath, Buffer.concat([original, Buffer.alloc(1024 * 1024, 0x20)]));
    await expect(verifyQualificationBundle(fixture.app)).rejects.toThrow(/manifest.*size|manifest.*limit/i);
  });

  it("rejects an oversized bundle file before allocating or hashing its contents", async () => {
    const fixture = await createBundle();
    await truncate(join(fixture.app, "main", "index.js"), qualificationBundleMaximumFileBytes + 1);
    await expect(verifyQualificationBundle(fixture.app)).rejects.toThrow(/file.*size|file.*limit/i);
  });

  it("rejects a bad full-build derivation and every non-exact manifest shape or profile", async () => {
    for (const mutate of [
      (manifest) => { manifest.fullBuildInputHash = "f".repeat(64); },
      (manifest) => { manifest.profile = "release"; },
      (manifest) => { manifest.unknown = true; },
      (manifest) => { delete manifest.dirtyPatchHash; },
      (manifest) => { manifest.commonSourceInputHashExclusions = manifest.commonSourceInputHashExclusions.slice(1); }
    ]) {
      const fixture = await createBundle();
      mutate(fixture.manifest);
      await writeManifest(fixture.app, fixture.manifest);
      await expect(verifyQualificationBundle(fixture.app)).rejects.toThrow();
    }
  });

  it("rejects malformed UTF-8, duplicate CLI arguments, and unknown CLI arguments", async () => {
    const fixture = await createBundle();
    await writeFile(join(fixture.app, "build-manifest.json"), Buffer.from([0xc3, 0x28]));
    await expect(verifyQualificationBundle(fixture.app)).rejects.toThrow(/utf-8/i);

    const repeated = spawnSync(process.execPath, [script, "--app", fixture.app, "--app", fixture.app], { encoding: "utf8" });
    expect(repeated.status).not.toBe(0);
    expect(repeated.stdout).toBe("");
    const unknown = spawnSync(process.execPath, [script, "--app", fixture.app, "--anything", "value"], { encoding: "utf8" });
    expect(unknown.status).not.toBe(0);
    expect(unknown.stdout).toBe("");
  });
});

async function createBundle(options = {}) {
  const root = await mkdtemp(join(tmpdir(), "walltouch-qualification-bundle-"));
  temporaryDirectories.push(root);
  const app = join(root, "app");
  await mkdir(app);
  const files = options.files ?? {
    "main/index.js": "main",
    "preload/qualification.mjs": "preload",
    "renderer/shell.html": "<main></main>"
  };
  for (const [path, contents] of Object.entries(files)) {
    const absolute = join(app, ...path.split("/"));
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, contents, "utf8");
  }
  const commonSourceInputHash = "a".repeat(64);
  const bundleFiles = Object.entries(files)
    .map(([path, contents]) => ({ path, sha256: sha256(Buffer.from(contents)) }))
    .sort((left, right) => Buffer.compare(Buffer.from(left.path), Buffer.from(right.path)));
  const bundleSha256 = sha256(bundleFiles.map((file) => `${file.path}\0${file.sha256}\n`).join(""));
  const manifest = {
    schemaVersion: 1,
    profile: "qualification",
    gitCommit: "b".repeat(40),
    dirtyPatchHash: "c".repeat(64),
    commonSourceInputHash,
    fullBuildInputHash: sha256(`commonSourceInputHash=${commonSourceInputHash}\nprofile=qualification\n`),
    commonSourceInputHashExclusions: [...COMMON_SOURCE_INPUT_HASH_EXCLUSIONS],
    bundleSha256,
    bundleFiles
  };
  await writeManifest(app, manifest);
  return { root, app, manifest };
}

async function writeManifest(app, manifest) {
  await writeFile(join(app, "build-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}
