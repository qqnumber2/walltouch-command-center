import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildProfile, parseInterfaceBuildProfile } from "./buildProfile";
// @ts-expect-error The Node-only build helper is intentionally outside renderer runtime code.
import { comparePortablePaths, createBuildIdentity, createBuildIdentityForTest, deriveFullBuildInputHash, hashCommonSourceInputsForTest, hashOutputDirectory, writeBuildManifest } from "../../scripts/buildIdentity.mjs";

describe("build profile", () => {
  it("defaults unknown injected values to the legacy profile", () => {
    expect(parseInterfaceBuildProfile("future-profile")).toBe("legacy");
    expect(buildProfile).toBe("legacy");
  });

  it("accepts only the three supported compile-time profiles", () => {
    expect(parseInterfaceBuildProfile("legacy")).toBe("legacy");
    expect(parseInterfaceBuildProfile("qualification")).toBe("qualification");
    expect(parseInterfaceBuildProfile("release")).toBe("release");
  });

  it("keeps the common input hash equal while profile-specific hashes differ", () => {
    const root = process.cwd();
    const legacy = createBuildIdentity(root, "legacy");
    const qualification = createBuildIdentity(root, "qualification");

    expect(legacy.commonSourceInputHash).toBe(qualification.commonSourceInputHash);
    expect(legacy.fullBuildInputHash).not.toBe(qualification.fullBuildInputHash);
  });

  it("excludes generated outputs and ignored review artifacts from the common source hash", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-common-input-"));
    try {
      await mkdir(join(root, "src"));
      await writeFile(join(root, "src", "app.ts"), "export const version = 1;", "utf8");
      const before = hashCommonSourceInputsForTest(root);
      await mkdir(join(root, "out"));
      await writeFile(join(root, "out", "main.js"), "compiled", "utf8");
      await writeFile(join(root, "artifacts-home-proof.png"), "proof", "utf8");
      await writeFile(join(root, "diagnostic.log"), "diagnostic", "utf8");

      expect(hashCommonSourceInputsForTest(root)).toBe(before);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("excludes only root-generated evidence while nested source and runtime asset paths stay in the common hash", async () => {
    const root = await mkdtemp(join(tmpdir(), "walltouch-root-paths-"));
    try {
      await mkdir(join(root, "src", "out"), { recursive: true });
      await mkdir(join(root, "src", "renderer", "assets", "release"), { recursive: true });
      await writeFile(join(root, "src", "app.ts"), "export const version = 1;", "utf8");
      const before = hashCommonSourceInputsForTest(root);
      await mkdir(join(root, "docs", "theme-art", "reviews", "gallery"), { recursive: true });
      await mkdir(join(root, "docs", "performance", "reviews"), { recursive: true });
      await mkdir(join(root, "docs", "hardware"), { recursive: true });
      await writeFile(join(root, "docs", "theme-art", "reviews", "gallery", "review.md"), "generated", "utf8");
      await writeFile(join(root, "docs", "performance", "reviews", "proof-hard-gate.json"), "{}", "utf8");
      await writeFile(join(root, "docs", "hardware", "proof-accessibility.md"), "generated", "utf8");

      expect(hashCommonSourceInputsForTest(root)).toBe(before);
      await writeFile(join(root, "src", "out", "runtime.ts"), "export const included = true;", "utf8");
      expect(hashCommonSourceInputsForTest(root)).not.toBe(before);
      const afterSource = hashCommonSourceInputsForTest(root);
      await writeFile(join(root, "src", "renderer", "assets", "release", "texture.png"), "asset", "utf8");
      expect(hashCommonSourceInputsForTest(root)).not.toBe(afterSource);
    } finally {
      await rm(root, { force: true, recursive: true });
    }
  });

  it("hashes relevant tracked and untracked dirty inputs in stable order while excluding generated evidence", async () => {
    const fixture = await createGitFixture("walltouch-dirty-");
    const { projectRoot, repositoryRoot } = fixture;
    try {
      const binaryPath = join(projectRoot, "src", "binary.bin");
      const originalBinary = Buffer.from([0, 255, 0, 127]);
      await writeFile(binaryPath, originalBinary);
      runGit(repositoryRoot, ["add", "."]);
      runGit(repositoryRoot, ["commit", "-m", "binary fixture"]);
      const clean = createBuildIdentity(projectRoot, "legacy").dirtyPatchHash;
      await writeFile(binaryPath, Buffer.from([0, 255, 1, 127]));
      expect(createBuildIdentity(projectRoot, "legacy").dirtyPatchHash).not.toBe(clean);
      await writeFile(binaryPath, originalBinary);
      await rm(binaryPath);
      expect(createBuildIdentity(projectRoot, "legacy").dirtyPatchHash).not.toBe(clean);
      await writeFile(binaryPath, originalBinary);
      await writeFile(join(projectRoot, "src", "app.ts"), "export const version = 2;", "utf8");
      const trackedEdit = createBuildIdentity(projectRoot, "legacy").dirtyPatchHash;
      expect(trackedEdit).not.toBe(clean);
      await writeFile(join(projectRoot, "src", "app.ts"), "export const version = 3;", "utf8");
      expect(createBuildIdentity(projectRoot, "legacy").dirtyPatchHash).not.toBe(trackedEdit);

      await writeFile(join(projectRoot, "src", "app.ts"), "export const version = 2;", "utf8");
      await writeFile(join(projectRoot, "src", "z-untracked.ts"), "export const z = true;", "utf8");
      await writeFile(join(projectRoot, "src", "a-untracked.ts"), "export const a = true;", "utf8");
      const untrackedInput = createBuildIdentity(projectRoot, "legacy").dirtyPatchHash;
      expect(untrackedInput).not.toBe(trackedEdit);

      await writeFile(join(repositoryRoot, "unrelated.ts"), "export const outsideProject = true;", "utf8");
      expect(createBuildIdentity(projectRoot, "legacy").dirtyPatchHash).toBe(untrackedInput);
      await mkdir(join(projectRoot, "out"));
      await mkdir(join(projectRoot, "docs", "theme-art", "reviews", "gallery"), { recursive: true });
      await writeFile(join(projectRoot, "out", "main.js"), "compiled", "utf8");
      await writeFile(join(projectRoot, "docs", "theme-art", "reviews", "gallery", "review.md"), "evidence", "utf8");
      expect(createBuildIdentity(projectRoot, "legacy").dirtyPatchHash).toBe(untrackedInput);

      await rm(join(projectRoot, "src", "a-untracked.ts"));
      await rm(join(projectRoot, "src", "z-untracked.ts"));
      await writeFile(join(projectRoot, "src", "a-untracked.ts"), "export const a = true;", "utf8");
      await writeFile(join(projectRoot, "src", "z-untracked.ts"), "export const z = true;", "utf8");
      expect(createBuildIdentity(projectRoot, "legacy").dirtyPatchHash).toBe(untrackedInput);
    } finally {
      await rm(repositoryRoot, { force: true, recursive: true });
    }
  }, 15_000);

  it.each([
    ["HEAD", ["rev-parse", "HEAD"]],
    ["repository root", ["rev-parse", "--show-toplevel"]],
    ["tracked diff", ["diff", "--no-ext-diff", "--no-renames", "--name-only", "-z", "HEAD", "--"]],
    ["untracked files", ["ls-files", "--others", "--exclude-standard", "--full-name", "-z", "--"]]
  ])("aborts identity creation when %s Git command fails", async (_name, failingArgs) => {
    const { projectRoot, repositoryRoot } = await createGitFixture("walltouch-git-failure-");
    try {
      expect(() => createBuildIdentityForTest(projectRoot, "legacy", (cwd: string, args: string[]) => {
        if (args.join("\0") === failingArgs.join("\0")) throw new Error("simulated Git failure");
        return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      })).toThrow(/Git command failed/);
    } finally {
      await rm(repositoryRoot, { force: true, recursive: true });
    }
  });

  it("produces the canonical empty dirty hash for a successful clean repository", async () => {
    const { projectRoot, repositoryRoot } = await createGitFixture("walltouch-clean-git-");
    try {
      expect(createBuildIdentity(projectRoot, "legacy").dirtyPatchHash).toBe(
        createHash("sha256").update("walltouch-dirty-input-state-v1\n").digest("hex")
      );
    } finally {
      await rm(repositoryRoot, { force: true, recursive: true });
    }
  });

  it("uses UTF-8 path order and exact digests for common, dirty, and output records", async () => {
    const { projectRoot, repositoryRoot } = await createGitFixture("walltouch-order-");
    const outputDirectory = await mkdtemp(join(tmpdir(), "walltouch-output-order-"));
    const sourceContents = new Map<string, Buffer>([
      ["a-z.ts", Buffer.from("a-z", "utf8")],
      ["a/z.ts", Buffer.from("a/z", "utf8")],
      ["src/app.ts", Buffer.from("export const version = 1;", "utf8")],
      ["src/z.ts", Buffer.from("z", "utf8")],
      ["src/a.ts", Buffer.from("a", "utf8")],
      ["src/C.ts", Buffer.from("C", "utf8")],
      ["src/-punct.ts", Buffer.from("-", "utf8")],
      ["src/é.ts", Buffer.from("é", "utf8")]
    ]);
    try {
      for (const [path, content] of sourceContents) {
        await mkdir(dirname(join(projectRoot, path)), { recursive: true });
        await writeFile(join(projectRoot, path), content);
      }
      const expectedCommonOrder = ["a-z.ts", "a/z.ts", "src/-punct.ts", "src/C.ts", "src/a.ts", "src/app.ts", "src/z.ts", "src/é.ts"];
      expect([...sourceContents.keys()].sort(comparePortablePaths)).toEqual(expectedCommonOrder);
      const commonInput = createHash("sha256");
      commonInput.update("walltouch-common-source-input-v1\n");
      commonInput.update(`toolchain.node=${process.version}\n`);
      for (const path of expectedCommonOrder) commonInput.update(`path=${path}\nsha256=${createHash("sha256").update(sourceContents.get(path)!).digest("hex")}\n`);
      expect(createBuildIdentity(projectRoot, "legacy").commonSourceInputHash).toBe(commonInput.digest("hex"));

      runGit(repositoryRoot, ["add", "."]);
      runGit(repositoryRoot, ["commit", "-m", "ordered source"]);
      await writeFile(join(projectRoot, "src", "C.ts"), "changed C", "utf8");
      await writeFile(join(projectRoot, "src", "a.ts"), "changed a", "utf8");
      await writeFile(join(projectRoot, "src", "-punct.ts"), "untracked punctuation", "utf8");
      await rm(join(projectRoot, "src", "-punct.ts"));
      await writeFile(join(projectRoot, "src", "-untracked.ts"), "untracked punctuation", "utf8");
      await writeFile(join(projectRoot, "src", "é-untracked.ts"), "untracked unicode", "utf8");
      const expectedDirtyOrder = ["src/-punct.ts", "src/-untracked.ts", "src/C.ts", "src/a.ts", "src/é-untracked.ts"];
      expect([...expectedDirtyOrder].sort(comparePortablePaths)).toEqual(expectedDirtyOrder);
      const dirtyInput = createHash("sha256");
      dirtyInput.update("walltouch-dirty-input-state-v1\n");
      dirtyInput.update("origin=tracked\0path=src/-punct.ts\0state=deleted\n");
      for (const [path, origin] of [["src/-untracked.ts", "untracked"], ["src/C.ts", "tracked"], ["src/a.ts", "tracked"], ["src/é-untracked.ts", "untracked"]] as const) {
        const stats = await lstat(join(projectRoot, path));
        const content = await readFile(join(projectRoot, path));
        dirtyInput.update(`origin=${origin}\0path=${path}\0mode=${stats.mode.toString(8)}\0sha256=${createHash("sha256").update(content).digest("hex")}\n`);
      }
      expect(createBuildIdentity(projectRoot, "legacy").dirtyPatchHash).toBe(dirtyInput.digest("hex"));

      for (const path of ["z.js", "a.js", "B.js", "c.js", "-punct.js", "é.js"]) await writeFile(join(outputDirectory, path), path, "utf8");
      const expectedOutputOrder = ["-punct.js", "B.js", "a.js", "c.js", "z.js", "é.js"];
      const output = await hashOutputDirectory(outputDirectory);
      expect(output.files.map((file: { path: string }) => file.path)).toEqual(expectedOutputOrder);
      const outputInput = output.files.map((file: { path: string; sha256: string }) => `${file.path}\0${file.sha256}\n`).join("");
      expect(output.bundleSha256).toBe(createHash("sha256").update(outputInput).digest("hex"));
    } finally {
      await rm(repositoryRoot, { force: true, recursive: true });
      await rm(outputDirectory, { force: true, recursive: true });
    }
  }, 15_000);

  it("derives a full hash from only the common hash and normalized profile record", () => {
    const commonHash = "a".repeat(64);
    const expected = createHash("sha256").update(`commonSourceInputHash=${commonHash}\nprofile=release\n`).digest("hex");

    expect(deriveFullBuildInputHash(commonHash, "release")).toBe(expected);
  });

  it("records deterministic binary hashes and changes the aggregate after tampering", async () => {
    const outputDirectory = await mkdtemp(join(tmpdir(), "walltouch-build-"));
    try {
      await writeFile(join(outputDirectory, "main.js"), "bundle", "utf8");
      await writeFile(join(outputDirectory, "renderer.js"), "renderer", "utf8");
      const original = await hashOutputDirectory(outputDirectory);
      const main = original.files.find((file: { path: string }) => file.path === "main.js");

      expect(main?.sha256).toBe(createHash("sha256").update("bundle").digest("hex"));
      await writeFile(join(outputDirectory, "main.js"), "tampered", "utf8");
      const tampered = await hashOutputDirectory(outputDirectory);
      expect(tampered.bundleSha256).not.toBe(original.bundleSha256);
    } finally {
      await rm(outputDirectory, { force: true, recursive: true });
    }
  });

  it("writes a manifest after hashing every emitted file except the manifest itself", async () => {
    const outputDirectory = await mkdtemp(join(tmpdir(), "walltouch-manifest-"));
    try {
      await writeFile(join(outputDirectory, "main.js"), "bundle", "utf8");
      await writeFile(join(outputDirectory, "build-manifest.json"), "stale manifest", "utf8");
      const manifest = await writeBuildManifest(outputDirectory, {
        profile: "qualification",
        gitCommit: "commit",
        dirtyPatchHash: "patch",
        commonSourceInputHash: "common",
        fullBuildInputHash: "full",
        commonSourceInputHashExclusions: ["out"]
      });
      const saved = JSON.parse(await readFile(join(outputDirectory, "build-manifest.json"), "utf8"));

      expect(manifest.profile).toBe("qualification");
      expect(manifest.bundleFiles).toEqual([{ path: "main.js", sha256: createHash("sha256").update("bundle").digest("hex") }]);
      expect(saved).toEqual(manifest);
    } finally {
      await rm(outputDirectory, { force: true, recursive: true });
    }
  });
});

async function createGitFixture(prefix: string): Promise<{ projectRoot: string; repositoryRoot: string }> {
  const repositoryRoot = await mkdtemp(join(tmpdir(), prefix));
  const projectRoot = join(repositoryRoot, "WallTouch");
  await mkdir(join(projectRoot, "src"), { recursive: true });
  await writeFile(join(projectRoot, "src", "app.ts"), "export const version = 1;", "utf8");
  runGit(repositoryRoot, ["init"]);
  runGit(repositoryRoot, ["config", "user.email", "test@example.invalid"]);
  runGit(repositoryRoot, ["config", "user.name", "WallTouch Test"]);
  runGit(repositoryRoot, ["add", "."]);
  runGit(repositoryRoot, ["commit", "-m", "fixture"]);
  return { projectRoot, repositoryRoot };
}

function runGit(root: string, args: string[]): void {
  execFileSync("git", args, { cwd: root, stdio: "ignore" });
}
