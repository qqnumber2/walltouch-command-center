import { afterEach, describe, expect, it } from "vitest";
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { assertUniquePortablePaths, importTrafficLab } from "./import-traffic-lab.mjs";

const roots: string[] = [];

async function makeRoot(label: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), `walltouch-${label}-`));
  roots.push(root);
  return root;
}

async function write(root: string, relativePath: string, contents: string | Buffer): Promise<void> {
  const path = join(root, relativePath);
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, contents);
}

async function makeTrafficLab(root: string): Promise<void> {
  const files: Record<string, string> = {
    "package.json": "{\"name\":\"fixture\"}\n",
    "package-lock.json": "{\"lockfileVersion\":3}\n",
    "tsconfig.json": "{}\n",
    "tsconfig.base.json": "{}\n",
    "vitest.config.ts": "export default {};\n",
    "apps/web/package.json": "{\"name\":\"web\"}\n",
    "apps/web/index.html": "<main>source fixture username-secret</main>\n",
    "apps/web/tsconfig.json": "{}\n",
    "apps/web/vite.config.ts": "export default {};\n",
    "apps/web/public/favicon.svg": "<svg/>\n",
    "apps/web/src/main.tsx": "export {};\n",
    "apps/web/dist/index.html": "<!doctype html><script src=\"/assets/app.js\"></script>\n",
    "apps/web/dist/assets/app.js": "console.log('fixture');\n",
    "apps/web/dist/assets/app.css": "body { color: black; }\n",
    "apps/web/dist/favicon.svg": "<svg/>\n"
  };
  for (const packageName of ["analytics", "scenario-schema", "shared", "simulation-core"]) {
    files[`packages/${packageName}/package.json`] = `{"name":"${packageName}"}\n`;
    files[`packages/${packageName}/tsconfig.json`] = "{}\n";
    files[`packages/${packageName}/src/index.ts`] = "export {};\n";
  }
  files["packages/scenario-schema/schema/scenario.json"] = "{}\n";
  for (const [relativePath, contents] of Object.entries(files)) await write(root, relativePath, contents);
}

async function snapshot(root: string): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  async function visit(directory: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) await visit(path);
      else result[relative(root, path).replaceAll("\\", "/")] = (await readFile(path)).toString("base64");
    }
  }
  await visit(root);
  return result;
}

async function writeBackupMarker(parent: string, backupName: string, destinationName = "traffic-lab"): Promise<void> {
  await write(parent, `${backupName}.owner.json`, JSON.stringify({
    version: 1,
    owner: "WallTouch Traffic Lab backup",
    backupName,
    destinationName
  }, null, 2) + "\n");
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("importTrafficLab", () => {
  it("produces byte-identical sorted output without paths, usernames, or timestamps", async () => {
    const firstRoot = await makeRoot("traffic-source-user-one");
    const secondRoot = await makeRoot("traffic-source-user-two");
    const destinationParent = await makeRoot("traffic-destination");
    await makeTrafficLab(firstRoot);
    await makeTrafficLab(secondRoot);
    const firstDestination = join(destinationParent, "first", "traffic-lab");
    const secondDestination = join(destinationParent, "second", "traffic-lab");
    await mkdir(join(destinationParent, "first"));
    await mkdir(join(destinationParent, "second"));

    await importTrafficLab({ sourceRoot: firstRoot, destinationRoot: firstDestination, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });
    await importTrafficLab({ sourceRoot: secondRoot, destinationRoot: secondDestination, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });

    expect(await snapshot(firstDestination)).toEqual(await snapshot(secondDestination));
    const manifestBytes = await readFile(join(firstDestination, "traffic-lab-manifest.json"));
    const manifestText = manifestBytes.toString("utf8");
    const manifest = JSON.parse(manifestText) as { files: Array<{ path: string }> };
    expect(manifest.files.map((file) => file.path)).toEqual([
      "assets/app.css",
      "assets/app.js",
      "favicon.svg",
      "index.html"
    ]);
    expect(manifestText).not.toContain(firstRoot);
    expect(manifestText).not.toContain("traffic-source-user-one");
    expect(manifestText).not.toContain("username-secret");
    expect(manifestText).not.toMatch(/(?:created|generated|timestamp|20\d\d-\d\d-\d\d)/i);
    expect(manifestBytes.at(-1)).toBe(0x0a);
    expect(manifestText).not.toContain("\r");
  });

  it("changes the input digest when a new top-level apps/web build input is added", async () => {
    const sourceRoot = await makeRoot("traffic-top-level-input");
    const destinationParent = await makeRoot("traffic-top-level-input-destination");
    const firstDestination = join(destinationParent, "first");
    const secondDestination = join(destinationParent, "second");
    await makeTrafficLab(sourceRoot);
    const first = await importTrafficLab({
      sourceRoot,
      destinationRoot: firstDestination,
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    });

    await write(sourceRoot, "apps/web/.env.production", "VITE_BUILD_MODE=fixture\n");
    const second = await importTrafficLab({
      sourceRoot,
      destinationRoot: secondDestination,
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    });

    expect(second.inputSha256).not.toBe(first.inputSha256);
    expect(second.bundleSha256).toBe(first.bundleSha256);
  });

  it("rejects a missing required workspace file", async () => {
    const sourceRoot = await makeRoot("traffic-missing");
    const destinationParent = await makeRoot("traffic-missing-destination");
    await makeTrafficLab(sourceRoot);
    await rm(join(sourceRoot, "package-lock.json"));
    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot: join(destinationParent, "traffic-lab"),
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    })).rejects.toThrow(/package-lock\.json|required/i);
  });

  it("rejects relative roots that could escape the intended trees", async () => {
    await expect(importTrafficLab({
      sourceRoot: "../Traffic Research Lab",
      destinationRoot: "../resources/traffic-lab",
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    })).rejects.toThrow(/absolute|root/i);
  });

  it("rejects unsupported production output and source maps", async () => {
    const sourceRoot = await makeRoot("traffic-extension");
    const destinationParent = await makeRoot("traffic-extension-destination");
    await makeTrafficLab(sourceRoot);
    await write(sourceRoot, "apps/web/dist/assets/app.js.map", "{}\n");
    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot: join(destinationParent, "traffic-lab"),
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    })).rejects.toThrow(/extension|source map|\.map/i);
  });

  it.each([
    "src/source.js",
    "tests/fixture.js",
    "node_modules/package/index.js",
    "test.js",
    "tests.js",
    "feature-test.js"
  ])(
    "rejects production output from forbidden source-like path %s",
    async (relativePath) => {
      const sourceRoot = await makeRoot("traffic-forbidden-path");
      const destinationParent = await makeRoot("traffic-forbidden-path-destination");
      await makeTrafficLab(sourceRoot);
      await write(sourceRoot, `apps/web/dist/${relativePath}`, "forbidden\n");
      await expect(importTrafficLab({
        sourceRoot,
        destinationRoot: join(destinationParent, "traffic-lab"),
        nodeVersion: "v24.6.0",
        npmVersion: "11.5.1"
      })).rejects.toThrow(/source|test|node_modules|forbidden/i);
    }
  );

  it("rejects case-insensitive duplicate portable paths", () => {
    expect(() => assertUniquePortablePaths(["assets/App.js", "assets/app.js"])).toThrow(/duplicate|case/i);
  });

  it("rejects symlinks and directory reparse points", async () => {
    const sourceRoot = await makeRoot("traffic-reparse");
    const destinationParent = await makeRoot("traffic-reparse-destination");
    const external = await makeRoot("traffic-reparse-target");
    await makeTrafficLab(sourceRoot);
    await write(external, "escaped.js", "escape\n");
    const linkPath = join(sourceRoot, "apps", "web", "dist", "linked-assets");
    await symlink(external, linkPath, process.platform === "win32" ? "junction" : "dir");
    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot: join(destinationParent, "traffic-lab"),
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    })).rejects.toThrow(/symlink|reparse/i);
  });

  it("rejects a production file larger than 32 MiB", async () => {
    const sourceRoot = await makeRoot("traffic-large-file");
    const destinationParent = await makeRoot("traffic-large-file-destination");
    await makeTrafficLab(sourceRoot);
    const largeFile = join(sourceRoot, "apps", "web", "dist", "assets", "large.js");
    await writeFile(largeFile, "");
    await truncate(largeFile, 32 * 1024 * 1024 + 1);
    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot: join(destinationParent, "traffic-lab"),
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    })).rejects.toThrow(/32 MiB|too large/i);
  });

  it("rejects a production bundle larger than 256 MiB", async () => {
    const sourceRoot = await makeRoot("traffic-large-bundle");
    const destinationParent = await makeRoot("traffic-large-bundle-destination");
    await makeTrafficLab(sourceRoot);
    for (let index = 0; index < 9; index += 1) {
      const file = join(sourceRoot, "apps", "web", "dist", "assets", `large-${index}.js`);
      await writeFile(file, "");
      await truncate(file, 32 * 1024 * 1024);
    }
    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot: join(destinationParent, "traffic-lab"),
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    })).rejects.toThrow(/256 MiB|bundle/i);
  });

  it("preserves a previously verified destination when a later import fails", async () => {
    const sourceRoot = await makeRoot("traffic-preserve");
    const destinationParent = await makeRoot("traffic-preserve-destination");
    const destinationRoot = join(destinationParent, "traffic-lab");
    await makeTrafficLab(sourceRoot);
    await importTrafficLab({ sourceRoot, destinationRoot, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });
    const before = await snapshot(destinationRoot);
    await write(sourceRoot, "apps/web/dist/private.pem", "secret\n");

    await expect(importTrafficLab({ sourceRoot, destinationRoot, nodeVersion: "v24.6.0", npmVersion: "11.5.1" })).rejects.toThrow();
    expect(await snapshot(destinationRoot)).toEqual(before);
  });

  it("restores the prior verified destination after a post-swap reverification failure", async () => {
    const sourceRoot = await makeRoot("traffic-swap-rollback");
    const destinationParent = await makeRoot("traffic-swap-rollback-destination");
    const destinationRoot = join(destinationParent, "traffic-lab");
    await makeTrafficLab(sourceRoot);
    await importTrafficLab({ sourceRoot, destinationRoot, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });
    const before = await snapshot(destinationRoot);
    await write(sourceRoot, "apps/web/dist/assets/app.js", "console.log('replacement bundle');\n");

    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot,
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1",
      testHooks: {
        beforePostSwapVerification: async () => { throw new Error("injected post-swap reverify failure"); }
      }
    })).rejects.toThrow(/injected/);

    expect(await snapshot(destinationRoot)).toEqual(before);
    expect((await readdir(destinationParent)).filter((name) => name.startsWith(".traffic-lab."))).toEqual([]);
  });

  it("contains partial post-commit cleanup failure and fails closed on the incomplete backup at retry", async () => {
    const sourceRoot = await makeRoot("traffic-cleanup-commit");
    const destinationParent = await makeRoot("traffic-cleanup-commit-destination");
    const destinationRoot = join(destinationParent, "traffic-lab");
    const expectedDestination = join(destinationParent, "expected");
    await makeTrafficLab(sourceRoot);
    await importTrafficLab({ sourceRoot, destinationRoot, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });
    await write(sourceRoot, "apps/web/dist/assets/app.js", "console.log('committed replacement bundle');\n");
    await importTrafficLab({ sourceRoot, destinationRoot: expectedDestination, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });
    const expected = await snapshot(expectedDestination);
    let partiallyRemovedBackup = "";

    const committed = await importTrafficLab({
      sourceRoot,
      destinationRoot,
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1",
      testHooks: {
        removeBackup: async (backupPath: string) => {
          partiallyRemovedBackup = backupPath;
          await rm(join(backupPath, "app", "assets", "app.js"));
          throw new Error("injected partial backup cleanup failure");
        }
      }
    });

    expect(committed.backupCleanup).toBe("pending");
    expect(await snapshot(destinationRoot)).toEqual(expected);
    expect(partiallyRemovedBackup).not.toBe("");
    const ownedRemnants = (await readdir(destinationParent)).filter((name) => name.startsWith(".traffic-lab.backup-"));
    expect(ownedRemnants).toHaveLength(2);
    expect(ownedRemnants.some((name) => name.endsWith(".owner.json"))).toBe(true);

    const foreignBackup = join(destinationParent, ".traffic-lab.backup-foreign");
    await write(foreignBackup, "keep.txt", "foreign remnant\n");
    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot,
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    })).rejects.toThrow(/backup.*unverified/i);

    expect(await snapshot(destinationRoot)).toEqual(expected);
    expect(await readFile(join(foreignBackup, "keep.txt"), "utf8")).toBe("foreign remnant\n");
    expect((await readdir(destinationParent)).filter((name) => name.startsWith(".traffic-lab.backup-")).sort())
      .toEqual([...ownedRemnants, ".traffic-lab.backup-foreign"].sort());
  });

  it("restores a verified owned backup before a later source failure when the destination is missing", async () => {
    const sourceRoot = await makeRoot("traffic-crash-restore");
    const destinationParent = await makeRoot("traffic-crash-restore-destination");
    const destinationRoot = join(destinationParent, "traffic-lab");
    const backupName = ".traffic-lab.backup-10000000-1000-4000-8000-000000000001";
    const backup = join(destinationParent, backupName);
    await makeTrafficLab(sourceRoot);
    await importTrafficLab({ sourceRoot, destinationRoot, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });
    const before = await snapshot(destinationRoot);
    await rename(destinationRoot, backup);
    await writeBackupMarker(destinationParent, backupName);
    await write(sourceRoot, "apps/web/dist/private.pem", "secret\n");

    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot,
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    })).rejects.toThrow(/extension|unsupported/i);

    expect(await snapshot(destinationRoot)).toEqual(before);
    expect((await readdir(destinationParent)).filter((name) => name.startsWith(".traffic-lab."))).toEqual([]);
  });

  it("cleans a verified owned backup remnant only after verifying the existing destination", async () => {
    const sourceRoot = await makeRoot("traffic-crash-committed");
    const destinationParent = await makeRoot("traffic-crash-committed-destination");
    const destinationRoot = join(destinationParent, "traffic-lab");
    const backupName = ".traffic-lab.backup-20000000-2000-4000-8000-000000000002";
    const backup = join(destinationParent, backupName);
    await makeTrafficLab(sourceRoot);
    await importTrafficLab({ sourceRoot, destinationRoot, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });
    const before = await snapshot(destinationRoot);
    await cp(destinationRoot, backup, { recursive: true });
    await writeBackupMarker(destinationParent, backupName);

    const result = await importTrafficLab({
      sourceRoot,
      destinationRoot,
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    });

    expect(result.backupCleanup).toBe("complete");
    expect(await snapshot(destinationRoot)).toEqual(before);
    expect((await readdir(destinationParent)).filter((name) => name.startsWith(".traffic-lab."))).toEqual([]);
  });

  it("retains a verified backup and an unverified existing destination without overwriting either", async () => {
    const sourceRoot = await makeRoot("traffic-crash-conflict");
    const destinationParent = await makeRoot("traffic-crash-conflict-destination");
    const destinationRoot = join(destinationParent, "traffic-lab");
    const backupName = ".traffic-lab.backup-30000000-3000-4000-8000-000000000003";
    const backup = join(destinationParent, backupName);
    await makeTrafficLab(sourceRoot);
    await importTrafficLab({ sourceRoot, destinationRoot, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });
    await rename(destinationRoot, backup);
    await writeBackupMarker(destinationParent, backupName);
    await write(destinationRoot, "foreign.txt", "unverified destination\n");
    const backupBefore = await snapshot(backup);
    const destinationBefore = await snapshot(destinationRoot);

    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot,
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    })).rejects.toThrow(/destination.*conflict/i);

    expect(await snapshot(backup)).toEqual(backupBefore);
    expect(await snapshot(destinationRoot)).toEqual(destinationBefore);
    expect(await readFile(join(destinationParent, `${backupName}.owner.json`), "utf8")).toContain(backupName);
  });

  it("fails closed on an incomplete owned backup while retaining a verified destination", async () => {
    const sourceRoot = await makeRoot("traffic-crash-incomplete-committed");
    const destinationParent = await makeRoot("traffic-crash-incomplete-committed-destination");
    const destinationRoot = join(destinationParent, "traffic-lab");
    const backupName = ".traffic-lab.backup-40000000-4000-4000-8000-000000000004";
    const backup = join(destinationParent, backupName);
    await makeTrafficLab(sourceRoot);
    await importTrafficLab({ sourceRoot, destinationRoot, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });
    const destinationBefore = await snapshot(destinationRoot);
    await cp(destinationRoot, backup, { recursive: true });
    await rm(join(backup, "app", "assets", "app.js"));
    await writeBackupMarker(destinationParent, backupName);
    const backupBefore = await snapshot(backup);

    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot,
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    })).rejects.toThrow(/backup.*unverified/i);

    expect(await snapshot(destinationRoot)).toEqual(destinationBefore);
    expect(await snapshot(backup)).toEqual(backupBefore);
    expect(await readFile(join(destinationParent, `${backupName}.owner.json`), "utf8")).toContain(backupName);
  });

  it("fails closed on an incomplete owned backup when the destination is missing", async () => {
    const sourceRoot = await makeRoot("traffic-crash-incomplete-missing");
    const destinationParent = await makeRoot("traffic-crash-incomplete-missing-destination");
    const destinationRoot = join(destinationParent, "traffic-lab");
    const backupName = ".traffic-lab.backup-50000000-5000-4000-8000-000000000005";
    const backup = join(destinationParent, backupName);
    await makeTrafficLab(sourceRoot);
    await importTrafficLab({ sourceRoot, destinationRoot, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });
    await rename(destinationRoot, backup);
    await rm(join(backup, "app", "assets", "app.js"));
    await writeBackupMarker(destinationParent, backupName);
    const backupBefore = await snapshot(backup);

    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot,
      nodeVersion: "v24.6.0",
      npmVersion: "11.5.1"
    })).rejects.toThrow(/backup.*unverified/i);

    expect(await snapshot(backup)).toEqual(backupBefore);
    expect((await readdir(destinationParent)).includes("traffic-lab")).toBe(false);
    expect(await readFile(join(destinationParent, `${backupName}.owner.json`), "utf8")).toContain(backupName);
  });

  it("refuses to replace a destination without the exact WallTouch ownership manifest", async () => {
    const sourceRoot = await makeRoot("traffic-unowned");
    const destinationParent = await makeRoot("traffic-unowned-destination");
    const destinationRoot = join(destinationParent, "traffic-lab");
    await makeTrafficLab(sourceRoot);
    await write(destinationRoot, "app/index.html", "foreign app\n");
    await write(destinationRoot, "traffic-lab-manifest.json", JSON.stringify({
      version: 1,
      files: [{
        path: "index.html",
        bytes: 12,
        sha256: "54f1370414bf32400e5cdaefbeae33870b20b66450c43e47e2ac4bc5731a464d"
      }]
    }, null, 2) + "\n");
    const before = await snapshot(destinationRoot);

    await expect(importTrafficLab({ sourceRoot, destinationRoot, nodeVersion: "v24.6.0", npmVersion: "11.5.1" }))
      .rejects.toThrow(/owned|ownership|manifest/i);
    expect(await snapshot(destinationRoot)).toEqual(before);
  });

  it("rejects secret-bearing or unstable toolchain metadata", async () => {
    const sourceRoot = await makeRoot("traffic-metadata");
    const destinationParent = await makeRoot("traffic-metadata-destination");
    await makeTrafficLab(sourceRoot);
    await expect(importTrafficLab({
      sourceRoot,
      destinationRoot: join(destinationParent, "traffic-lab"),
      nodeVersion: `v24.6.0 ${sourceRoot}`,
      npmVersion: new Date().toISOString()
    })).rejects.toThrow(/version|metadata/i);
  });

  it("writes only the approved production extensions under app", async () => {
    const sourceRoot = await makeRoot("traffic-extensions-output");
    const destinationParent = await makeRoot("traffic-extensions-output-destination");
    const destinationRoot = join(destinationParent, "traffic-lab");
    await makeTrafficLab(sourceRoot);
    await importTrafficLab({ sourceRoot, destinationRoot, nodeVersion: "v24.6.0", npmVersion: "11.5.1" });
    const files = Object.keys(await snapshot(join(destinationRoot, "app")));
    expect(files.every((path) => /\.(?:html|js|css|svg|png|jpe?g|webp|json|woff2?)$/.test(path))).toBe(true);
    expect(files.every((path) => !isAbsolute(path) && !path.includes(".."))).toBe(true);
  });
});
