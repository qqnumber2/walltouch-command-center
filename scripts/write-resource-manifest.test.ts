import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeResourceManifest } from "./write-resource-manifest.mjs";

const roots: string[] = [];

async function makeRoot(label: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `walltouch-${label}-`));
  roots.push(root);
  return root;
}

async function write(root: string, relativePath: string, contents: string): Promise<void> {
  const path = join(root, relativePath);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, contents, "utf8");
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("writeResourceManifest", () => {
  it("hashes every other resource in sorted order and writes exact LF JSON plus its compiled identity", async () => {
    const root = await makeRoot("resource-manifest");
    const generatedRoot = await makeRoot("resource-manifest-generated");
    const generated = join(generatedRoot, "resourceManifest.generated.ts");
    await write(root, "z-last/data.json", "{}\n");
    await write(root, "a-first/index.html", "abc");
    await write(root, "RESOURCE-MANIFEST.json", "stale manifest\n");

    const result = await writeResourceManifest({ resourcesRoot: root, generatedModulePath: generated });
    const manifestBytes = await readFile(join(root, "RESOURCE-MANIFEST.json"));
    const manifestText = manifestBytes.toString("utf8");
    const manifest = JSON.parse(manifestText) as { files: Array<{ path: string; bytes: number; mediaType: string; sha256: string }> };
    expect(manifest.files).toEqual([
      {
        path: "a-first/index.html",
        bytes: 3,
        mediaType: "text/html; charset=utf-8",
        sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
      },
      {
        path: "z-last/data.json",
        bytes: 3,
        mediaType: "application/json; charset=utf-8",
        sha256: "ca3d163bab055381827226140568f3bef7eaac187cebd76878e0b63e9e442356"
      }
    ]);
    expect(manifest.files.some((file) => file.path === "RESOURCE-MANIFEST.json")).toBe(false);
    expect(manifestText.endsWith("\n")).toBe(true);
    expect(manifestText.endsWith("\n\n")).toBe(false);
    expect(manifestText).not.toContain("\r");
    expect(result.bytes).toBe(manifestBytes.byteLength);
    expect(result.sha256).toBe(createHash("sha256").update(manifestBytes).digest("hex"));
    expect(await readFile(generated, "utf8")).toBe(
      `export const expectedResourceManifestBytes = ${result.bytes};\n` +
      `export const expectedResourceManifestSha256 = "${result.sha256}";\n`
    );
  });

  it("is deterministic across roots with identical resource bytes and leaks no path metadata", async () => {
    const first = await makeRoot("resource-user-one");
    const second = await makeRoot("resource-user-two");
    const firstGenerated = join(first, "..", `${first.split(/[/\\]/).at(-1)}-generated.ts`);
    const secondGenerated = join(second, "..", `${second.split(/[/\\]/).at(-1)}-generated.ts`);
    roots.push(firstGenerated, secondGenerated);
    for (const root of [first, second]) {
      await write(root, "provisioning/setup.ps1", "Write-Output ok\n");
      await write(root, "app/index.html", "<main>ok</main>\n");
    }
    await writeResourceManifest({ resourcesRoot: first, generatedModulePath: firstGenerated });
    await writeResourceManifest({ resourcesRoot: second, generatedModulePath: secondGenerated });
    const firstBytes = await readFile(join(first, "RESOURCE-MANIFEST.json"));
    const secondBytes = await readFile(join(second, "RESOURCE-MANIFEST.json"));
    expect(firstBytes).toEqual(secondBytes);
    const text = firstBytes.toString("utf8");
    expect(text).not.toContain(first);
    expect(text).not.toContain("resource-user-one");
    expect(text).not.toMatch(/(?:created|generated|timestamp|20\d\d-\d\d-\d\d)/i);
  });

  it("can exclude the independently verified display watcher package from the provisioning manifest", async () => {
    const root = await makeRoot("resource-exclusion");
    const generatedRoot = await makeRoot("resource-exclusion-generated");
    await write(root, "app/index.html", "<main>ok</main>\n");
    await write(root, "display-watch/WallTouch.DisplayWatch.exe", "binary fixture");

    await writeResourceManifest({
      resourcesRoot: root,
      generatedModulePath: join(generatedRoot, "resourceManifest.generated.ts"),
      excludedTopLevelDirectories: ["display-watch"]
    });

    const manifest = JSON.parse(await readFile(join(root, "RESOURCE-MANIFEST.json"), "utf8")) as { files: Array<{ path: string }> };
    expect(manifest.files.map(({ path }) => path)).toEqual(["app/index.html"]);
  });

  it("rejects source maps, unsupported extensions, and symlinks or reparse points", async () => {
    const sourceMapRoot = await makeRoot("resource-map");
    await write(sourceMapRoot, "app/index.js.map", "{}\n");
    await expect(writeResourceManifest({
      resourcesRoot: sourceMapRoot,
      generatedModulePath: join(sourceMapRoot, "..", "map.generated.ts")
    })).rejects.toThrow(/source map|extension|\.map/i);

    const unsupportedRoot = await makeRoot("resource-extension");
    await write(unsupportedRoot, "app/private.pem", "secret\n");
    await expect(writeResourceManifest({
      resourcesRoot: unsupportedRoot,
      generatedModulePath: join(unsupportedRoot, "..", "extension.generated.ts")
    })).rejects.toThrow(/extension|unsupported/i);

    const reparseRoot = await makeRoot("resource-reparse");
    const external = await makeRoot("resource-reparse-target");
    await write(external, "outside.json", "{}\n");
    await symlink(external, join(reparseRoot, "linked"), process.platform === "win32" ? "junction" : "dir");
    await expect(writeResourceManifest({
      resourcesRoot: reparseRoot,
      generatedModulePath: join(reparseRoot, "..", "reparse.generated.ts")
    })).rejects.toThrow(/symlink|reparse/i);
  });

  it("rejects a reparse point at the excluded manifest path", async () => {
    const root = await makeRoot("resource-manifest-reparse");
    const external = await makeRoot("resource-manifest-reparse-target");
    await symlink(external, join(root, "RESOURCE-MANIFEST.json"), process.platform === "win32" ? "junction" : "dir");
    await expect(writeResourceManifest({
      resourcesRoot: root,
      generatedModulePath: join(root, "..", "manifest-reparse.generated.ts")
    })).rejects.toThrow(/symlink|reparse/i);
  });

  it("rejects a resource root reached through a reparse-point ancestor", async () => {
    const outer = await makeRoot("resource-ancestor-reparse");
    const physicalParent = join(outer, "physical-parent");
    const physicalRoot = join(physicalParent, "resources");
    const aliasParent = join(outer, "alias-parent");
    await write(physicalRoot, "app/index.html", "<main>fixture</main>\n");
    await symlink(physicalParent, aliasParent, process.platform === "win32" ? "junction" : "dir");

    await expect(writeResourceManifest({
      resourcesRoot: join(aliasParent, "resources"),
      generatedModulePath: join(outer, "resourceManifest.generated.ts")
    })).rejects.toThrow(/ancestor|symlink|reparse/i);
  });
});
