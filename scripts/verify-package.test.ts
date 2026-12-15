// @vitest-environment node

import { afterEach, describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { finished } from "node:stream/promises";
import { promisify } from "node:util";
import { createPackage } from "@electron/asar";
import electronViteConfig from "../electron.vite.config";
import {
  expectedResourceManifestBytes,
  expectedResourceManifestSha256
} from "../src/main/provisioning/resourceManifest.generated";
import {
  findExpectedInstaller,
  openExpectedInstaller,
  validateApprovedVendorDependencyLock,
  validatePackagedApplication,
  validatePackagedDisplayWatch,
  validatePackageContract,
  validatePackagedResources
} from "./verify-package.mjs";
import {
  buildChecksumContent,
  sha256File,
  writeChecksumAtomically,
  writeChecksumForRelease
} from "./write-sha256.mjs";

const VERSION = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version as string;
const INSTALLER = `WallTouch-Setup-${VERSION}-UNSIGNED-DEV.exe`;
const WRONG_CASE_INSTALLER = `wallTouch-Setup-${VERSION}-UNSIGNED-DEV.exe`;
const fixtureMediaTypes = new Map([
  [".css", "text/css; charset=utf-8"],
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".png", "image/png"],
  [".ps1", "text/plain; charset=utf-8"],
  [".svg", "image/svg+xml"]
]);

const roots: string[] = [];
const execFileAsync = promisify(execFile);

function validPackage() {
  return {
    version: VERSION,
    scripts: {
      check: "npm run lint && npm run test && npm run validate:display-watch && npm run validate:audio && npm run validate:themes -- --proof-review-policy defer && npm run build:unsigned-dev && npm run smoke:release",
      "package:win": "npm run resources:manifest && npm run check && electron-builder --win nsis --x64 && node scripts/verify-package.mjs && node scripts/write-sha256.mjs"
    },
    build: {
      artifactName: "WallTouch-Setup-${version}-UNSIGNED-DEV.${ext}",
      asar: true,
      files: ["dist-release/**/*", "package.json", "!**/node_modules/**"],
      extraResources: [
        { from: "resources", to: "resources", filter: ["**/*", "!display-watch/**/*"] },
        { from: "resources/display-watch", to: "display-watch", filter: ["**/*"] },
        { from: "node_modules/playwright-core", to: "browser-automation/playwright-core", filter: ["**/*"] }
      ],
      nsis: {
        oneClick: true,
        perMachine: false,
        runAfterFinish: true,
        createDesktopShortcut: true,
        createStartMenuShortcut: true,
        shortcutName: "WallTouch Command Center",
        deleteAppDataOnUninstall: false
      },
      win: {
        target: ["nsis"],
        icon: "build/icon.png"
      }
    }
  };
}

function validElectronViteConfig() {
  return {
    main: {
      build: {
        externalizeDeps: {
          exclude: ["@modelcontextprotocol/sdk", "fast-xml-parser", "write-file-atomic", "zod"]
        }
      }
    }
  };
}

function validApprovedVendorDependencyLock() {
  return {
    packages: {
      "node_modules/fast-xml-parser": {
        version: "5.11.1",
        dependencies: { "is-unsafe": "^2.0.0" }
      },
      "node_modules/is-unsafe": { version: "2.0.2" }
    }
  };
}

async function makeRoot() {
  const root = await mkdtemp(join(tmpdir(), "walltouch-package-"));
  roots.push(root);
  return root;
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function bundleSha256(files: Array<{ path: string; bytes: Buffer }>): string {
  const hash = createHash("sha256").update("walltouch:traffic-lab-bundle:v1\0", "utf8");
  for (const file of files) {
    const pathBytes = Buffer.from(file.path, "utf8");
    const pathLength = Buffer.alloc(4);
    pathLength.writeUInt32BE(pathBytes.byteLength);
    const fileLength = Buffer.alloc(8);
    fileLength.writeBigUInt64BE(BigInt(file.bytes.byteLength));
    hash.update(pathLength).update(pathBytes).update(fileLength).update(file.bytes);
  }
  return hash.digest("hex");
}

async function makePackagedResources(
  root: string,
  trafficFiles: Record<string, string> = {
    "assets/index-A1.js": "console.log('traffic fixture')\n",
    "assets/index-B2.css": "body { color: #fff; }\n",
    "index.html": "<!doctype html><div id=\"root\"></div>\n"
  },
  fixedOverrides: Record<string, string> = {}
) {
  const resourceRoot = join(root, "win-unpacked", "resources", "resources");
  const fixedFiles: Record<string, string> = {
    "provisioning/walltouch-provision.ps1": "Write-Output 'fixture'\n",
    "pokemon-guide/source/index.html": "<!doctype html><title>Pokemon fixture</title>\n",
    "pokemon-guide/guide-assets/sneasler.png": "fixture-png",
    ...fixedOverrides
  };
  const trafficRecords = Object.entries(trafficFiles).sort(([left], [right]) => left.localeCompare(right)).map(([path, contents]) => ({
    path,
    bytes: Buffer.from(contents, "utf8")
  }));
  const provenance = {
    version: 1,
    owner: "WallTouch Traffic Lab import",
    inputSha256: "a".repeat(64),
    bundleSha256: bundleSha256(trafficRecords),
    nodeVersion: "v24.18.0",
    npmVersion: "11.16.0",
    files: trafficRecords.map((file) => ({ path: file.path, bytes: file.bytes.byteLength, sha256: sha256(file.bytes) }))
  };
  const allFiles = new Map<string, Buffer>();
  for (const [path, contents] of Object.entries(fixedFiles)) allFiles.set(path, Buffer.from(contents, "utf8"));
  for (const file of trafficRecords) allFiles.set(`traffic-lab/app/${file.path}`, file.bytes);
  allFiles.set("traffic-lab/traffic-lab-manifest.json", Buffer.from(`${JSON.stringify(provenance, null, 2)}\n`, "utf8"));
  for (const [relativePath, contents] of allFiles) {
    const path = join(resourceRoot, relativePath);
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(path, contents);
  }
  const manifest = {
    version: 1,
    files: [...allFiles].sort(([left], [right]) => left.localeCompare(right)).map(([path, bytes]) => ({
      path,
      bytes: bytes.byteLength,
      mediaType: fixtureMediaTypes.get(path.slice(path.lastIndexOf("."))) ?? "application/octet-stream",
      sha256: sha256(bytes)
    }))
  };
  const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  await writeFile(join(resourceRoot, "RESOURCE-MANIFEST.json"), manifestBytes);
  return {
    resourceRoot,
    expectedManifest: { bytes: manifestBytes.byteLength, sha256: sha256(manifestBytes) }
  };
}

async function makePackagedDisplayWatch(root: string, overrides: Partial<Record<"manifest.json" | "WallTouch.DisplayWatch.exe", Buffer | string>> = {}) {
  const destination = join(root, "win-unpacked", "resources", "display-watch");
  await mkdir(destination, { recursive: true });
  for (const name of ["manifest.json", "WallTouch.DisplayWatch.exe"] as const) {
    const contents = overrides[name] ?? await readFile(join(process.cwd(), "resources", "display-watch", name));
    await writeFile(join(destination, name), contents);
  }
  return destination;
}

const approvedVendorCurlWgetBlock = String.raw`  {
    id: "shell-curl-wget",
    description: "curl/wget with URL or flags — can exfiltrate data or download payloads",
    // Require a URL scheme (http/https/ftp) or a flag (-) to reduce false positives
    // "curl is a tool" won't match; "curl http://..." or "curl -s ..." will
    pattern: /\b(?:curl|wget)\s+(?:https?:\/\/|ftp:\/\/|-)/i
  }
`;

const mainBundleWithoutApprovedVendorBlock = [
  'const officialApplicationIds=["microsoftEdge","chatgptDesktop","trafficResearchLab"];',
  'const packages={edge:"Microsoft.Edge",chatgpt:"9NT1R1C2HH7J",manager:"Microsoft.DesktopAppInstaller"};',
  'const trafficLabUrl="http://127.0.0.1:47831/"; const trafficLabPort=47831;',
  `const expectedResourceManifestBytes=${expectedResourceManifestBytes}; const expectedResourceManifestSha256="${expectedResourceManifestSha256}";`,
  'ipcMain.handle("applications:launch-chatgpt",()=>{}); server.listen(trafficLabPort,"127.0.0.1");'
].join("\n");
const validMainBundle = `${mainBundleWithoutApprovedVendorBlock}\n${approvedVendorCurlWgetBlock}`;
const requiredRendererLauncherLabels = [
  "Calendar",
  "To-do",
  "News",
  "Photos",
  "Recipes",
  "ChatGPT",
  "Microsoft Edge",
  "Traffic Research Lab",
  "Pokemon",
  "Robinhood",
  "Settings"
] as const;

function rendererLauncherFixture(labels: readonly string[] = requiredRendererLauncherLabels): string {
  return `open("Official applications","ChatGPT Desktop",${labels.map((label) => JSON.stringify(label)).join(",")})\n`;
}

async function makePackagedApplication(root: string, overrides: Record<string, string | Buffer> = {}, beforePackage?: (source: string) => Promise<void>) {
  const source = join(root, "asar-source");
  const asarPath = join(root, "win-unpacked", "resources", "app.asar");
  const files: Record<string, string> = {
    "package.json": `${JSON.stringify({ name: "walltouch-command-center", version: VERSION, main: "dist-release/main/index.js" }, null, 2)}\n`,
    "dist-release/build-manifest.json": `${JSON.stringify({
      schemaVersion: 1,
      profile: "release",
      fullBuildInputHash: "1".repeat(64),
      bundleSha256: "2".repeat(64),
      bundleFiles: [{ path: "main/index.js", sha256: "3".repeat(64) }]
    }, null, 2)}\n`,
    "dist-release/main/index.js": validMainBundle,
    "dist-release/preload/audio.cjs": 'ipcRenderer.on("audio:command",()=>{})\n',
    "dist-release/preload/shell.cjs": 'ipcRenderer.invoke("applications:launch-chatgpt")\n',
    "dist-release/preload/dock.cjs": 'ipcRenderer.invoke("app:navigate","home")\n',
    "dist-release/renderer/audio.html": '<div id="audio-root"></div>\n',
    "dist-release/renderer/shell.html": '<div id="root"></div><script src="./assets/shell-A1.js"></script>\n',
    "dist-release/renderer/dock.html": '<div id="root"></div><script src="./assets/dock-B2.js"></script>\n',
    "dist-release/renderer/assets/shell-A1.js": rendererLauncherFixture(),
    "dist-release/renderer/assets/shell-A1.css": "body { color: white; }\n",
    "dist-release/renderer/assets/dock-B2.js": 'navigate("home")\n',
    ...overrides
  };
  for (const [relativePath, contents] of Object.entries(files)) {
    const path = join(source, ...relativePath.split("/"));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, contents, "utf8");
  }
  if (beforePackage) await beforePackage(source);
  await mkdir(dirname(asarPath), { recursive: true });
  const stream = await createPackage(source, asarPath);
  await finished(stream);
  return asarPath;
}

async function createJunction(junctionPath: string, targetPath: string) {
  if (process.platform !== "win32") throw new Error("This Windows package test requires a Windows reparse-point fixture.");
  await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `New-Item -ItemType Junction -Path '${junctionPath}' -Target '${targetPath}' | Out-Null`]);
}

async function expectCliArgumentRejection(scriptName: string) {
  try {
    await execFileAsync(process.execPath, [join(process.cwd(), "scripts", scriptName), "--release-root", "fixture-only"]);
  } catch (error: unknown) {
    if (error && typeof error === "object" && "stderr" in error) {
      expect(String(error.stderr)).toMatch(/usage/i);
      return;
    }
    throw error;
  }
  throw new Error(`${scriptName} accepted an unexpected release-root argument.`);
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("package release contract", () => {
  it("accepts a one-click x64 NSIS release pipeline that verifies the package before writing its checksum", () => {
    expect(() => validatePackageContract(validPackage(), validElectronViteConfig())).not.toThrow();
  });

  it("accepts the checked-in package configuration as a release pipeline", async () => {
    const packageJson = JSON.parse(await readFile(join(process.cwd(), "package.json"), "utf8"));
    expect(() => validatePackageContract(packageJson, electronViteConfig)).not.toThrow();
  });

  it("bundles the MCP SDK because production packages intentionally exclude node_modules", () => {
    expect(electronViteConfig.main?.build?.externalizeDeps?.exclude).toContain("@modelcontextprotocol/sdk");
  });

  it("accepts the exact locked dependency versions that own the approved vendor block", async () => {
    const packageLock = JSON.parse(await readFile(join(process.cwd(), "package-lock.json"), "utf8"));
    expect(() => validateApprovedVendorDependencyLock(packageLock)).not.toThrow();
  });

  it.each([
    ["fast-xml-parser version", "node_modules/fast-xml-parser", "5.11.2"],
    ["is-unsafe version", "node_modules/is-unsafe", "2.0.3"]
  ])("rejects a changed approved vendor %s", (_label, path, version) => {
    const packageLock = validApprovedVendorDependencyLock();
    packageLock.packages[path as keyof typeof packageLock.packages].version = version;
    expect(() => validateApprovedVendorDependencyLock(packageLock)).toThrow(/Package verification failed:.*locked.*(?:fast-xml-parser|is-unsafe)/i);
  });

  it("rejects a changed fast-xml-parser dependency relationship to is-unsafe", () => {
    const packageLock = validApprovedVendorDependencyLock();
    packageLock.packages["node_modules/fast-xml-parser"].dependencies["is-unsafe"] = "^2.1.0";
    expect(() => validateApprovedVendorDependencyLock(packageLock)).toThrow(/Package verification failed:.*locked.*(?:fast-xml-parser|is-unsafe)/i);
  });

  it.each([
    ["wrong release version", (pkg: ReturnType<typeof validPackage>) => { pkg.version = "0.1.0"; }],
    ["wrong installer name template", (pkg: ReturnType<typeof validPackage>) => { pkg.build.artifactName = "WallTouch-Setup-${version}.exe"; }],
    ["disabled ASAR", (pkg: ReturnType<typeof validPackage>) => { pkg.build.asar = false; }],
    ["missing node_modules exclusion", (pkg: ReturnType<typeof validPackage>) => { pkg.build.files = ["dist-release/**/*", "package.json"]; }],
    ["changed node_modules exclusion", (pkg: ReturnType<typeof validPackage>) => { pkg.build.files = ["dist-release/**/*", "package.json", "!node_modules/**"]; }],
    ["source included in ASAR inputs", (pkg: ReturnType<typeof validPackage>) => { pkg.build.files = ["dist-release/**/*", "src/**/*", "package.json", "!**/node_modules/**"]; }],
    ["resource copy changes its source", (pkg: ReturnType<typeof validPackage>) => { pkg.build.extraResources = [{ from: "assets", to: "resources", filter: ["**/*"] }]; }],
    ["resource copy changes its destination", (pkg: ReturnType<typeof validPackage>) => { pkg.build.extraResources = [{ from: "resources", to: "assets", filter: ["**/*"] }]; }],
    ["resource copy changes its filter", (pkg: ReturnType<typeof validPackage>) => { pkg.build.extraResources = [{ from: "resources", to: "resources", filter: ["**/*.png"] }]; }],
    ["non-one-click NSIS", (pkg: ReturnType<typeof validPackage>) => { pkg.build.nsis.oneClick = false; }],
    ["machine-wide NSIS", (pkg: ReturnType<typeof validPackage>) => { pkg.build.nsis.perMachine = true; }],
    ["no post-install launch", (pkg: ReturnType<typeof validPackage>) => { pkg.build.nsis.runAfterFinish = false; }],
    ["missing desktop shortcut", (pkg: ReturnType<typeof validPackage>) => { pkg.build.nsis.createDesktopShortcut = false; }],
    ["missing Start Menu shortcut", (pkg: ReturnType<typeof validPackage>) => { pkg.build.nsis.createStartMenuShortcut = false; }],
    ["changed shortcut name", (pkg: ReturnType<typeof validPackage>) => { pkg.build.nsis.shortcutName = "WallTouch"; }],
    ["uninstall deletes user data", (pkg: ReturnType<typeof validPackage>) => { pkg.build.nsis.deleteAppDataOnUninstall = true; }],
    ["one-click install directory chooser", (pkg: ReturnType<typeof validPackage>) => { pkg.build.nsis.allowToChangeInstallationDirectory = true; }],
    ["non-NSIS Windows target", (pkg: ReturnType<typeof validPackage>) => { pkg.build.win.target = ["portable"]; }],
    ["missing application icon", (pkg: ReturnType<typeof validPackage>) => { delete pkg.build.win.icon; }],
    ["wrong application icon", (pkg: ReturnType<typeof validPackage>) => { pkg.build.win.icon = "build/other.png"; }],
    ["unsigned development check omits explicit proof deferral", (pkg: ReturnType<typeof validPackage>) => { pkg.scripts.check = "npm run lint && npm run test && npm run validate:display-watch && npm run validate:audio && npm run validate:themes && npm run build:unsigned-dev"; }],
    ["missing x64 build flag", (pkg: ReturnType<typeof validPackage>) => { pkg.scripts["package:win"] = "npm run check && electron-builder --win nsis && node scripts/verify-package.mjs && node scripts/write-sha256.mjs"; }],
    ["release actions in unsafe order", (pkg: ReturnType<typeof validPackage>) => { pkg.scripts["package:win"] = "electron-builder --win nsis --x64 && npm run check && node scripts/verify-package.mjs && node scripts/write-sha256.mjs"; }],
    ["recursive package script", (pkg: ReturnType<typeof validPackage>) => { pkg.scripts["package:win"] = "npm run package:win"; }]
  ])("rejects %s", (_name, mutate) => {
    const pkg = validPackage();
    mutate(pkg);
    expect(() => validatePackageContract(pkg, validElectronViteConfig())).toThrow();
  });

  it.each([
    ["omits a required bundled dependency", ["fast-xml-parser", "write-file-atomic", "zod"]],
    ["changes the required bundled dependency set", ["@modelcontextprotocol/sdk", "fast-xml-parser", "write-file-atomic", "yaml"]]
  ])("rejects a main bundler configuration that %s", (_name, exclude) => {
    const config = validElectronViteConfig();
    config.main.build.externalizeDeps.exclude = exclude;
    expect(() => validatePackageContract(validPackage(), config)).toThrow(/externalize|bundle|dependenc/i);
  });
});

describe("production package CLIs", () => {
  it("rejects release-root overrides so production writes remain project-owned", async () => {
    await expectCliArgumentRejection("verify-package.mjs");
    await expectCliArgumentRejection("write-sha256.mjs");
  });
});

describe("packaged resource validation", () => {
  it("accepts a manifest-driven package whose Traffic Lab asset names vary", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root, {
      "assets/index-NEW123.js": "console.log('new hash')\n",
      "assets/theme-NEW456.css": "body { color: #0ff; }\n",
      "favicon.svg": "<svg/>\n",
      "index.html": "<!doctype html><main>variable bundle</main>\n"
    });
    await expect(validatePackagedResources(root, { expectedManifest: fixture.expectedManifest })).resolves.toBeUndefined();
  });

  it("rejects a missing or unlisted Traffic Lab asset", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    await unlink(join(fixture.resourceRoot, "traffic-lab", "app", "assets", "index-A1.js"));
    await expect(validatePackagedResources(root, { expectedManifest: fixture.expectedManifest })).rejects.toThrow(/index-A1\.js|missing|manifest/i);

    const extraRoot = await makeRoot();
    const extraFixture = await makePackagedResources(extraRoot);
    await writeFile(join(extraFixture.resourceRoot, "traffic-lab", "app", "assets", "unlisted.js"), "unlisted\n");
    await expect(validatePackagedResources(extraRoot, { expectedManifest: extraFixture.expectedManifest })).rejects.toThrow(/unlisted|manifest/i);
  });

  it("rejects a packaged manifest whose digest or byte count differs from the compiled expectation", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    await expect(validatePackagedResources(root, {
      expectedManifest: { ...fixture.expectedManifest, sha256: "0".repeat(64) }
    })).rejects.toThrow(/manifest.*digest|sha-?256/i);
    await expect(validatePackagedResources(root, {
      expectedManifest: { ...fixture.expectedManifest, bytes: fixture.expectedManifest.bytes + 1 }
    })).rejects.toThrow(/manifest.*byte/i);
  });

  it("rejects a listed packaged resource whose hash or byte count differs", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    const asset = join(fixture.resourceRoot, "traffic-lab", "app", "assets", "index-A1.js");
    const original = await readFile(asset);
    await writeFile(asset, Buffer.alloc(original.byteLength, 0x78));
    await expect(validatePackagedResources(root, { expectedManifest: fixture.expectedManifest })).rejects.toThrow(/index-A1\.js.*sha|digest|hash/i);

    const byteRoot = await makeRoot();
    const byteFixture = await makePackagedResources(byteRoot);
    await writeFile(join(byteFixture.resourceRoot, "traffic-lab", "app", "index.html"), "short\n");
    await expect(validatePackagedResources(byteRoot, { expectedManifest: byteFixture.expectedManifest })).rejects.toThrow(/index\.html.*byte|size/i);
  });

  it("rejects a reparse-point required resource directory", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    const source = join(fixture.resourceRoot, "traffic-lab", "app", "assets");
    const target = join(root, "reparse-target");
    await rename(source, target);
    await createJunction(source, target);
    await expect(validatePackagedResources(root, { expectedManifest: fixture.expectedManifest })).rejects.toThrow(/reparse|symlink/);
  });

  it("rejects a manifest-listed resource with the wrong release casing", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    const directory = join(fixture.resourceRoot, "traffic-lab", "app", "assets");
    await rename(join(directory, "index-A1.js"), join(directory, "Index-A1.js"));
    await expect(validatePackagedResources(root, { expectedManifest: fixture.expectedManifest })).rejects.toThrow(/case|index-A1\.js/i);
  });

  it("rejects a manifest-listed resource replaced after inspection", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    let swapped = false;
    await expect(validatePackagedResources(root, {
      expectedManifest: fixture.expectedManifest,
      testHooks: {
        afterResourceLstat: async (resourcePath: string) => {
          if (!swapped && resourcePath.endsWith("index-A1.js")) {
            swapped = true;
            await writeFile(resourcePath, "replacement resource with a different size", "utf8");
          }
        }
      }
    })).rejects.toThrow(/changed|stable|identity|size/);
    expect(swapped).toBe(true);
  });

  it("rejects RESOURCE-MANIFEST.json replaced after its identity baseline", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    let replaced = false;
    await expect(validatePackagedResources(root, {
      expectedManifest: fixture.expectedManifest,
      testHooks: {
        afterManifestLstat: async (manifestPath: string) => {
          replaced = true;
          await writeFile(manifestPath, "replacement manifest with a different size\n");
        }
      }
    })).rejects.toThrow(/changed|identity|stable|size/i);
    expect(replaced).toBe(true);
  });

  it("rejects an unlisted file added after the initial resource-tree scan", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    let added = false;
    await expect(validatePackagedResources(root, {
      expectedManifest: fixture.expectedManifest,
      testHooks: {
        afterResourceParentBaseline: async () => {
          if (added) return;
          added = true;
          await writeFile(join(fixture.resourceRoot, "traffic-lab", "app", "assets", "late-unlisted.js"), "late unlisted\n");
        }
      }
    })).rejects.toThrow(/late-unlisted|tree|manifest|changed/i);
    expect(added).toBe(true);
  });

  it("rejects an earlier listed file tampered while a later file is verified", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    let firstVerifiedPath: string | undefined;
    let tampered = false;
    await expect(validatePackagedResources(root, {
      expectedManifest: fixture.expectedManifest,
      testHooks: {
        afterResourceLstat: async (resourcePath: string) => {
          if (!firstVerifiedPath) {
            firstVerifiedPath = resourcePath;
            return;
          }
          if (!tampered) {
            tampered = true;
            await writeFile(firstVerifiedPath, "tampered after earlier verification with a different size\n");
          }
        }
      }
    })).rejects.toThrow(/changed|identity|size|hash|sha/i);
    expect(tampered).toBe(true);
  });

  it("rejects a resource parent directory replaced after its identity baseline", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    const source = join(fixture.resourceRoot, "traffic-lab", "app", "assets");
    let replaced = false;
    await expect(validatePackagedResources(root, {
      expectedManifest: fixture.expectedManifest,
      testHooks: {
        afterResourceParentBaseline: async (resourcePath: string, parentPath: string) => {
          if (!replaced && resourcePath.endsWith("index-A1.js")) {
            replaced = true;
            await rename(parentPath, join(root, "replaced-assets"));
            await mkdir(source);
            await writeFile(join(source, "index-A1.js"), "replacement parent resource", "utf8");
          }
        }
      }
    })).rejects.toThrow(/ancestor|directory|changed|identity/);
    expect(replaced).toBe(true);
  });

  it("rejects a release root replaced after its identity baseline", async () => {
    const outerRoot = await makeRoot();
    const releaseRoot = join(outerRoot, "release");
    await mkdir(releaseRoot);
    const fixture = await makePackagedResources(releaseRoot);
    let replaced = false;
    await expect(validatePackagedResources(releaseRoot, {
      expectedManifest: fixture.expectedManifest,
      testHooks: {
        afterReleaseRootBaseline: async (rootPath: string) => {
          replaced = true;
          await rename(rootPath, join(outerRoot, "replaced-release"));
          await mkdir(rootPath);
        }
      }
    })).rejects.toThrow(/ancestor|release root|changed|identity/);
    expect(replaced).toBe(true);
  });

  it("rejects an ancestor above the supplied release root when it is replaced", async () => {
    const grandRoot = await makeRoot();
    const parentRoot = join(grandRoot, "parent");
    const releaseRoot = join(parentRoot, "release");
    await mkdir(releaseRoot, { recursive: true });
    const fixture = await makePackagedResources(releaseRoot);
    let replaced = false;
    await expect(validatePackagedResources(releaseRoot, {
      expectedManifest: fixture.expectedManifest,
      testHooks: {
        afterReleaseRootBaseline: async (rootPath: string) => {
          replaced = true;
          const parentPath = dirname(rootPath);
          const movedParent = join(grandRoot, "replaced-parent");
          await rename(parentPath, movedParent);
          await createJunction(parentPath, movedParent);
        }
      }
    })).rejects.toThrow(/ancestor|release root|changed|identity/);
    expect(replaced).toBe(true);
  });

  it("fails closed when a directory lacks strong identity instead of using mutable metadata", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    await expect(validatePackagedResources(root, {
      expectedManifest: fixture.expectedManifest,
      testHooks: { forceDirectoryIdentityUnavailable: true }
    })).rejects.toThrow(/stable directory identity|identity/);
  });

  it.each([
    ["source map", "assets/index-A1.js.map"],
    ["source file", "src/main.ts"],
    ["test file", "assets/runtime.test.js"],
    ["node_modules", "node_modules/vendor/index.js"]
  ])("rejects a Traffic Lab bundle containing a %s even when both manifests list it", async (_label, forbiddenPath) => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root, {
      "index.html": "<!doctype html>\n",
      [forbiddenPath]: "forbidden\n"
    });
    await expect(validatePackagedResources(root, { expectedManifest: fixture.expectedManifest })).rejects.toThrow(/source|test|node_modules|forbidden/i);
  });

  it("rejects Traffic Lab provenance that omits a packaged asset", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root);
    const provenancePath = join(fixture.resourceRoot, "traffic-lab", "traffic-lab-manifest.json");
    const provenance = JSON.parse(await readFile(provenancePath, "utf8"));
    provenance.files.pop();
    await writeFile(provenancePath, `${JSON.stringify(provenance, null, 2)}\n`);
    const manifestPath = join(fixture.resourceRoot, "RESOURCE-MANIFEST.json");
    const resourceManifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const record = resourceManifest.files.find((file: { path: string }) => file.path === "traffic-lab/traffic-lab-manifest.json");
    const changed = await readFile(provenancePath);
    record.bytes = changed.byteLength;
    record.sha256 = sha256(changed);
    const changedManifest = Buffer.from(`${JSON.stringify(resourceManifest, null, 2)}\n`);
    await writeFile(manifestPath, changedManifest);
    await expect(validatePackagedResources(root, {
      expectedManifest: { bytes: changedManifest.byteLength, sha256: sha256(changedManifest) }
    })).rejects.toThrow(/provenance|Traffic Lab.*manifest|bundle/i);
  });

  it.each([
    ["RunAs elevation", "Start-Process powershell.exe -Verb RunAs\n"],
    ["direct installer download", "Invoke-WebRequest 'https://example.invalid/setup.exe' -OutFile $env:TEMP\\setup.exe\n"]
  ])("rejects packaged provisioning PowerShell with %s capability", async (_label, provisioningScript) => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root, undefined, {
      "provisioning/walltouch-provision.ps1": provisioningScript
    });
    await expect(validatePackagedResources(root, { expectedManifest: fixture.expectedManifest })).rejects.toThrow(/prohibited|RunAs|elevation|download/i);
  });

  it("allows packaged provisioning PowerShell to discover Winget without elevation", async () => {
    const root = await makeRoot();
    const fixture = await makePackagedResources(root, undefined, {
      "provisioning/walltouch-provision.ps1": "$winget = Get-Command winget.exe -ErrorAction SilentlyContinue\n"
    });
    await expect(validatePackagedResources(root, { expectedManifest: fixture.expectedManifest })).resolves.toBeUndefined();
  });
});

describe("packaged display watcher validation", () => {
  it("accepts the exact independently verified display watcher package", async () => {
    const root = await makeRoot();
    await makePackagedDisplayWatch(root);
    await expect(validatePackagedDisplayWatch(root)).resolves.toBeUndefined();
  });

  it("rejects executable tampering and unexpected files", async () => {
    const changedExecutableRoot = await makeRoot();
    await makePackagedDisplayWatch(changedExecutableRoot, { "WallTouch.DisplayWatch.exe": "tampered" });
    await expect(validatePackagedDisplayWatch(changedExecutableRoot)).rejects.toThrow(/digest/i);

    const extraFileRoot = await makeRoot();
    const destination = await makePackagedDisplayWatch(extraFileRoot);
    await writeFile(join(destination, "unexpected.txt"), "unexpected");
    await expect(validatePackagedDisplayWatch(extraFileRoot)).rejects.toThrow(/exactly/i);
  });
});

describe("packaged application ASAR validation", () => {
  it.each([["BarlowCondensed-SemiBold", "BarlowCondensed"], ["ChakraPetch-SemiBold", "ChakraPetch"]])("accepts the approved %s font and exact OFL notice", async (font, family) => {
    const root = await makeRoot();
    await makePackagedApplication(root, {
      [`dist-release/renderer/assets/${font}-fixture.ttf`]: await readFile(new URL(`../src/renderer/assets/fonts/${font}.ttf`, import.meta.url)),
      [`dist-release/renderer/font-licenses/${family}-OFL.txt`]: await readFile(new URL(`../src/renderer/public/font-licenses/${family}-OFL.txt`, import.meta.url))
    });
    await expect(validatePackagedApplication(root)).resolves.toBeUndefined();
  });

  it.each(["missing license", "altered font", "altered license", "duplicate font", "unknown font"])("rejects concept TTF provenance violations: %s", async violation => {
    const root = await makeRoot();
    const font = await readFile(new URL("../src/renderer/assets/fonts/ChakraPetch-SemiBold.ttf", import.meta.url));
    const files: Record<string, string | Buffer> = { "dist-release/renderer/assets/ChakraPetch-SemiBold-fixture.ttf": violation === "altered font" ? Buffer.from("altered") : font };
    if (violation !== "missing license") files["dist-release/renderer/font-licenses/ChakraPetch-OFL.txt"] = violation === "altered license" ? Buffer.from("altered") : await readFile(new URL("../src/renderer/public/font-licenses/ChakraPetch-OFL.txt", import.meta.url));
    if (violation === "duplicate font") files["dist-release/renderer/assets/ChakraPetch-SemiBold-second.ttf"] = font;
    if (violation === "unknown font") files["dist-release/renderer/assets/UnknownFont-fixture.ttf"] = font;
    await makePackagedApplication(root, files);
    await expect(validatePackagedApplication(root)).rejects.toThrow(/font|unexpected/i);
  });

  it.each([["solstice", "cinematic-loop-v1"], ["living-canopy-cinematic", "loop"]])("accepts the source-authorized %s cinematic bytes", async (theme, stem) => {
    const root = await makeRoot();
    await makePackagedApplication(root, { [`dist-release/renderer/assets/${stem}-fixture.mp4`]: await readFile(new URL(`../src/renderer/assets/themes/${theme}/${stem}.mp4`, import.meta.url)) });
    await expect(validatePackagedApplication(root)).resolves.toBeUndefined();
  });

  it.each(["tampered", "wrong stem"])("rejects cinematic asset provenance violations: %s", async violation => {
    const root = await makeRoot();
    const bytes = await readFile(new URL("../src/renderer/assets/themes/solstice/cinematic-loop-v1.mp4", import.meta.url));
    if (violation === "tampered") bytes[bytes.length - 1] ^= 1;
    await makePackagedApplication(root, { [`dist-release/renderer/assets/${violation === "wrong stem" ? "unapproved" : "cinematic-loop-v1"}-fixture.mp4`]: bytes });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/cinematic|unexpected/i);
  });

  it("accepts the verified Gallery 2 font with its bundled OFL license", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, {
      "dist-release/renderer/assets/BarlowCondensed-ExtraLight-fixture.ttf": await readFile(new URL("../src/renderer/assets/fonts/BarlowCondensed-ExtraLight.ttf", import.meta.url)),
      "dist-release/renderer/font-licenses/BarlowCondensed-OFL.txt": await readFile(new URL("../src/renderer/public/font-licenses/BarlowCondensed-OFL.txt", import.meta.url))
    });
    await expect(validatePackagedApplication(root)).resolves.toBeUndefined();
  });

  it("rejects a Gallery 2 font shipped without its license", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, {
      "dist-release/renderer/assets/BarlowCondensed-ExtraLight-fixture.ttf": await readFile(new URL("../src/renderer/assets/fonts/BarlowCondensed-ExtraLight.ttf", import.meta.url))
    });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/license/i);
  });

  it("rejects altered Gallery 2 font bytes even with the expected filename", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, {
      "dist-release/renderer/assets/BarlowCondensed-ExtraLight-fixture.ttf": "altered font",
      "dist-release/renderer/font-licenses/BarlowCondensed-OFL.txt": await readFile(new URL("../src/renderer/public/font-licenses/BarlowCondensed-OFL.txt", import.meta.url))
    });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/font.*digest/i);
  });

  it("accepts locally bundled Excalidraw font assets", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, { "dist-release/renderer/excalidraw/fonts/Virgil/Virgil-Regular.woff2": "font fixture" });
    await expect(validatePackagedApplication(root)).resolves.toBeUndefined();
  });

  it("accepts the license notices shipped alongside local drawing fonts", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, { "dist-release/renderer/excalidraw/FONT-NOTICES.txt": "Font license notice fixture" });
    await expect(validatePackagedApplication(root)).resolves.toBeUndefined();
  });

  it("accepts application integration markers and main-owned package IDs and fixed paths", async () => {
    const root = await makeRoot();
    const packageJson = `${JSON.stringify({ name: "walltouch-command-center", version: VERSION, main: "dist-release/main/index.js" }, null, 2)}\n`.replaceAll("\n", "\r\n");
    await makePackagedApplication(root, { "package.json": packageJson });
    await expect(validatePackagedApplication(root)).resolves.toBeUndefined();
  });

  it("rejects an altered approved is-unsafe curl/wget detector block", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, {
      "dist-release/main/index.js": validMainBundle.replace("can exfiltrate data", "may exfiltrate data")
    });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/is-unsafe|vendor|dependency|curl.*wget/i);
  });

  it("rejects repeated approved is-unsafe curl/wget detector blocks", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, {
      "dist-release/main/index.js": `${validMainBundle}\n${approvedVendorCurlWgetBlock}`
    });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/exactly one|repeated|is-unsafe|vendor/i);
  });

  it("rejects an ASAR missing the approved is-unsafe curl/wget detector block", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, { "dist-release/main/index.js": mainBundleWithoutApprovedVendorBlock });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/is-unsafe|vendor|dependency|curl.*wget/i);
  });

  it.each([
    ["Invoke-WebRequest", "Invoke-WebRequest https://example.invalid/archive.zip"],
    ["Invoke-RestMethod", "Invoke-RestMethod https://example.invalid/api"],
    ["Start-BitsTransfer", "Start-BitsTransfer https://example.invalid/archive.zip"],
    ["bitsadmin", "bitsadmin /transfer payload https://example.invalid/archive.zip payload.zip"],
    ["WebClient", "new-object System.Net.WebClient"],
    ["DownloadFile", "client.DownloadFile('https://example.invalid/archive.zip','archive.zip')"],
    ["direct executable URL", "const setupUrl='https://example.invalid/setup.exe'"],
    ["curl after vendor block", "curl https://example.invalid/archive.zip"],
    ["wget after vendor block", "wget -q https://example.invalid/archive.zip"]
  ])("still rejects real %s capability outside the approved vendor block", async (_label, capability) => {
    const root = await makeRoot();
    await makePackagedApplication(root, { "dist-release/main/index.js": `${validMainBundle}\n${capability}\n` });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/prohibited.*download|direct installer download/i);
  });

  it.each([
    ["curl before vendor block", "curl https://example.invalid/archive.zip"],
    ["wget before vendor block", "wget -q https://example.invalid/archive.zip"]
  ])("still rejects real %s capability", async (_label, capability) => {
    const root = await makeRoot();
    await makePackagedApplication(root, {
      "dist-release/main/index.js": `${capability}\n${mainBundleWithoutApprovedVendorBlock}\n${approvedVendorCurlWgetBlock}`
    });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/prohibited.*download|direct installer download/i);
  });

  it("rejects a package missing the applications integration markers", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, { "dist-release/main/index.js": "console.log('legacy WallTouch')\n" });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/application.*marker|integration/i);
  });

  it.each(requiredRendererLauncherLabels)("rejects a renderer bundle missing the %s launcher label", async (missingLabel) => {
    const root = await makeRoot();
    await makePackagedApplication(root, {
      "dist-release/renderer/assets/shell-A1.js": rendererLauncherFixture(requiredRendererLauncherLabels.filter((label) => label !== missingLabel))
    });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/application.*marker|integration/i);
  });

  it("rejects a main bundle built for a different resource manifest", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, {
      "dist-release/main/index.js": validMainBundle.replace(expectedResourceManifestSha256, "0".repeat(64))
    });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/application.*marker|integration/i);
  });

  it.each([
    ["RunAs elevation", { "dist-release/main/index.js": `${validMainBundle}\nStart-Process winget -Verb RunAs\n` }],
    ["direct installer download", { "dist-release/main/index.js": `${validMainBundle}\nInvoke-WebRequest https://example.invalid/setup.exe\n` }],
    ["renderer package ID", { "dist-release/renderer/assets/shell-A1.js": `${rendererLauncherFixture()}install("Microsoft.Edge")\n` }],
    ["renderer Store product ID", { "dist-release/renderer/assets/shell-A1.js": `${rendererLauncherFixture()}install("9NT1R1C2HH7J")\n` }],
    ["arbitrary launch ID", { "dist-release/preload/shell.cjs": 'ipcRenderer.invoke("applications:launch-chatgpt"); ipcRenderer.invoke("applications:launch", packageId)\n' }],
    ["Traffic Lab random-port fallback", { "dist-release/main/index.js": `${validMainBundle}\nconst trafficLabFallbackPort=0; server.listen(trafficLabFallbackPort)\n` }]
  ])("rejects packaged %s capability", async (_label, overrides) => {
    const root = await makeRoot();
    await makePackagedApplication(root, overrides);
    await expect(validatePackagedApplication(root)).rejects.toThrow(/prohibited|renderer|launch|random|port|RunAs|download|elevation/i);
  });

  it.each([
    ["source map", "dist-release/main/index.js.map"],
    ["source", "src/main/index.ts"],
    ["test", "dist-release/main/index.test.js"],
    ["node_modules", "node_modules/example/index.js"]
  ])("rejects an ASAR containing %s files", async (_label, path) => {
    const root = await makeRoot();
    await makePackagedApplication(root, { [path]: "forbidden\n" });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/source|test|node_modules|prohibited/i);
  });

  it("rejects a bare production dependency import when ASAR contains no node_modules", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, {
      "dist-release/main/index.js": `import { z } from "zod";\n${validMainBundle}`
    });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/bare|zod|external|node_modules|dependenc/i);
  });

  it("rejects app.asar replaced after its identity baseline", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root);
    let replaced = false;
    await expect(validatePackagedApplication(root, {
      testHooks: {
        afterAsarLstat: async (asarPath: string) => {
          replaced = true;
          await writeFile(asarPath, "replacement archive with different size");
        }
      }
    })).rejects.toThrow(/changed|identity|stable|size/i);
    expect(replaced).toBe(true);
  });

  it("rejects app.asar with the wrong release casing", async () => {
    const root = await makeRoot();
    const asarPath = await makePackagedApplication(root);
    await rename(asarPath, join(dirname(asarPath), "App.asar"));
    await expect(validatePackagedApplication(root)).rejects.toThrow(/case|app\.asar/i);
  });

  it("rejects a symlink or reparse-point entry encoded in app.asar", async () => {
    const root = await makeRoot();
    await makePackagedApplication(root, {}, async (source) => {
      const target = join(root, "linked-source");
      await mkdir(target);
      await writeFile(join(target, "unexpected.js"), "linked\n");
      await createJunction(join(source, "linked-source"), target);
    });
    await expect(validatePackagedApplication(root)).rejects.toThrow(/symlink|reparse|prohibited|unexpected/i);
  });
});

describe("installer and checksum validation", () => {
  it("requires exactly one current-version top-level regular installer", async () => {
    const root = await makeRoot();
    await writeFile(join(root, INSTALLER), "installer", "utf8");
    await expect(findExpectedInstaller(root, VERSION)).resolves.toBe(join(root, INSTALLER));
  });

  it("revalidates the installer's exact leaf casing after it is opened", async () => {
    const root = await makeRoot();
    await writeFile(join(root, INSTALLER), "installer", "utf8");
    const installer = await openExpectedInstaller(root, VERSION);
    try {
      await rename(installer.path, join(root, WRONG_CASE_INSTALLER));
      await expect(installer.revalidate()).rejects.toThrow(/case|exact/i);
    } finally {
      await installer.handle.close();
    }
  });

  it("rejects a stale installer filename and multiple installer candidates", async () => {
    const root = await makeRoot();
    await writeFile(join(root, "WallTouch-Setup-0.1.0-UNSIGNED-DEV.exe"), "installer", "utf8");
    await expect(findExpectedInstaller(root, VERSION)).rejects.toThrow(VERSION);

    await writeFile(join(root, INSTALLER), "installer", "utf8");
    await expect(findExpectedInstaller(root, VERSION)).rejects.toThrow(/exactly one/);
  });

  it("rejects a directory or reparse point masquerading as the installer", async () => {
    const directoryRoot = await makeRoot();
    await mkdir(join(directoryRoot, INSTALLER));
    await expect(findExpectedInstaller(directoryRoot, VERSION)).rejects.toThrow(/regular file/);

    const symlinkRoot = await makeRoot();
    const target = join(symlinkRoot, "installer-target");
    await mkdir(target);
    await createJunction(join(symlinkRoot, INSTALLER), target);
    await expect(findExpectedInstaller(symlinkRoot, VERSION)).rejects.toThrow(/symlink|reparse/);
  });

  it("streams a deterministic lowercase SHA-256 checksum and writes its required format", async () => {
    const root = await makeRoot();
    const installer = join(root, INSTALLER);
    await writeFile(installer, "abc", "utf8");
    const hash = await sha256File(installer);
    expect(hash).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(buildChecksumContent(hash, INSTALLER)).toBe(`${hash}  ${INSTALLER}\n`);
    await expect(writeChecksumForRelease(root, VERSION)).resolves.toBe(join(root, "SHA256SUMS.txt"));
    await expect(readFile(join(root, "SHA256SUMS.txt"), "utf8")).resolves.toBe(`${hash}  ${INSTALLER}\n`);
  });

  it("atomically replaces a checksum and cleans up its temporary file if rename fails", async () => {
    const root = await makeRoot();
    const checksumPath = join(root, "SHA256SUMS.txt");
    await writeFile(checksumPath, "old checksum\n", "utf8");
    const replacement = buildChecksumContent("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", INSTALLER);
    const failedReplacement = buildChecksumContent("cb7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", INSTALLER);
    await writeChecksumAtomically(root, replacement);
    await expect(readFile(checksumPath, "utf8")).resolves.toBe(replacement);

    await expect(writeChecksumAtomically(root, failedReplacement, {
      rename: async () => { throw new Error("rename failed"); }
    })).rejects.toThrow("rename failed");
    await expect(readFile(checksumPath, "utf8")).resolves.toBe(replacement);
    const names = await readdir(root);
    expect(names.filter((name) => name.startsWith(".SHA256SUMS.txt.") && name.endsWith(".tmp"))).toEqual([]);
    expect((await lstat(checksumPath)).isFile()).toBe(true);
  });

  it("does not publish a checksum when the installer changes during hashing", async () => {
    const root = await makeRoot();
    const installer = join(root, INSTALLER);
    const checksumPath = join(root, "SHA256SUMS.txt");
    await writeFile(installer, "original installer", "utf8");
    await writeFile(checksumPath, "previous checksum\n", "utf8");
    let swapped = false;

    await expect(writeChecksumForRelease(root, VERSION, {
      testHooks: {
        beforeInstallerHash: async (installerPath: string) => {
          swapped = true;
          await writeFile(installerPath, "replacement installer with a different size", "utf8");
        }
      }
    })).rejects.toThrow(/changed|stable|identity|size/);

    expect(swapped).toBe(true);
    await expect(readFile(checksumPath, "utf8")).resolves.toBe("previous checksum\n");
    const names = await readdir(root);
    expect(names.filter((name) => name.startsWith(".SHA256SUMS.txt.") && name.endsWith(".tmp"))).toEqual([]);
  });

  it("does not publish a checksum when the installer changes at the final pre-publish boundary", async () => {
    const root = await makeRoot();
    const installer = join(root, INSTALLER);
    await writeFile(installer, "original installer", "utf8");
    let swapped = false;
    await expect(writeChecksumForRelease(root, VERSION, {
      testHooks: {
        beforeChecksumPublish: async (installerPath: string) => {
          swapped = true;
          await writeFile(installerPath, "final-boundary replacement installer", "utf8");
        }
      }
    })).rejects.toThrow(/changed|stable|identity|size/);
    expect(swapped).toBe(true);
    await expect(lstat(join(root, "SHA256SUMS.txt"))).rejects.toThrow();
  });

  it("does not publish a checksum when installer casing changes immediately before rename", async () => {
    const root = await makeRoot();
    await writeFile(join(root, INSTALLER), "original installer", "utf8");
    let renamed = false;
    await expect(writeChecksumForRelease(root, VERSION, {
      testHooks: {
        beforeChecksumPublish: async (installerPath: string) => {
          renamed = true;
          await rename(installerPath, join(root, WRONG_CASE_INSTALLER));
        }
      }
    })).rejects.toThrow(/case|exact/i);
    expect(renamed).toBe(true);
    await expect(lstat(join(root, "SHA256SUMS.txt"))).rejects.toThrow();
  });

  it("removes the published checksum if a post-rename installer revalidation fails", async () => {
    const root = await makeRoot();
    const installer = join(root, INSTALLER);
    await writeFile(installer, "original installer", "utf8");
    let replaced = false;
    await expect(writeChecksumForRelease(root, VERSION, {
      testHooks: {
        afterChecksumRename: async (installerPath: string) => {
          replaced = true;
          await writeFile(installerPath, "post-rename replacement installer", "utf8");
        }
      }
    })).rejects.toThrow(/changed|stable|identity|size/);
    expect(replaced).toBe(true);
    await expect(lstat(join(root, "SHA256SUMS.txt"))).rejects.toThrow();
    const names = await readdir(root);
    expect(names.filter((name) => name.startsWith(".SHA256SUMS.txt.") && name.endsWith(".tmp"))).toEqual([]);
  });

  it("removes the published checksum when installer casing changes immediately after rename", async () => {
    const root = await makeRoot();
    await writeFile(join(root, INSTALLER), "original installer", "utf8");
    let renamed = false;
    await expect(writeChecksumForRelease(root, VERSION, {
      testHooks: {
        afterChecksumRename: async (installerPath: string) => {
          renamed = true;
          await rename(installerPath, join(root, WRONG_CASE_INSTALLER));
        }
      }
    })).rejects.toThrow(/case|exact/i);
    expect(renamed).toBe(true);
    await expect(lstat(join(root, "SHA256SUMS.txt"))).rejects.toThrow();
    const names = await readdir(root);
    expect(names.filter((name) => name.startsWith(".SHA256SUMS.txt.") && name.endsWith(".tmp"))).toEqual([]);
  });

  it("does not delete a checksum path replaced after rename when ownership cannot be proven", async () => {
    const root = await makeRoot();
    const installer = join(root, INSTALLER);
    const checksumPath = join(root, "SHA256SUMS.txt");
    const foreignChecksum = "foreign checksum\n";
    await writeFile(installer, "original installer", "utf8");
    await expect(writeChecksumForRelease(root, VERSION, {
      testHooks: {
        afterChecksumRename: async (_installerPath: string, publishedChecksumPath: string) => {
          await writeFile(publishedChecksumPath, foreignChecksum, "utf8");
        }
      }
    })).rejects.toThrow(/ownership|changed|identity/);
    await expect(readFile(checksumPath, "utf8")).resolves.toBe(foreignChecksum);
  });
});
