import { createHash } from "node:crypto";
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { machineReadinessSchema } from "../../shared/machineReadiness";
import { WindowsProvisioner } from "./windows";

const validResult = {
  version: 1,
  os: { caption: "Microsoft Windows 11 Pro", build: "26100", architecture: "x64", isWindows11Pro: true },
  edge: { installed: true, pathKind: "programFilesX86", publisherVerified: true },
  wingetAvailable: true,
  sleepDisabledOnAc: true,
  user: { isAdministrator: false },
  security: { defenderRealtime: true, firewallEnabled: true, secureBoot: true, bitLocker: "on", windowsHelloConfigured: null },
  display: { width: 1440, height: 2560, portrait: true, touchDetected: true, scalePercent: 100, primary: true, targetDisplayIsPrimary: true, displayCount: 1 },
  errors: []
};

const testRoots: string[] = [];

afterEach(async () => {
  await Promise.all(testRoots.splice(0).map((root) => rm(root, { force: true, recursive: true })));
});

async function makeScriptFixture(bytes = Buffer.from("Write-Output 'verified'\r\n", "utf8")) {
  const root = await mkdtemp(join(tmpdir(), "walltouch-provisioning-"));
  testRoots.push(root);
  const scriptPath = join(root, "resources", "walltouch-provision.ps1");
  const tempPath = join(root, "temp");
  await mkdir(dirname(scriptPath), { recursive: true });
  await mkdir(tempPath);
  await writeFile(scriptPath, bytes);
  return { bytes, root, scriptPath, tempPath };
}

function memoryResultFiles() {
  const files = new Map<string, string>();
  return {
    files,
    operations: {
      create: async (path: string) => void files.set(path, "{\"placeholder\":true}"),
      read: async (path: string) => files.get(path) ?? "",
      remove: async (path: string) => void files.delete(path)
    }
  };
}

function decodeProcessRequest(input: Uint8Array | undefined): { script: Buffer; outputPath: string } {
  const request = JSON.parse(Buffer.from(input ?? []).toString("utf8")) as { script: string; outputPath: string };
  return { script: Buffer.from(request.script, "base64"), outputPath: request.outputPath };
}

function nativeScriptFiles(overrides: Record<string, unknown> = {}) {
  return {
    lstat: (path: string) => lstat(path, { bigint: true }),
    realpath,
    open: async (path: string, flags: "r") => {
      const handle = await open(path, flags);
      return {
        stat: () => handle.stat({ bigint: true }),
        read: (buffer: Buffer, offset: number, length: number, position: number) => handle.read(buffer, offset, length, position),
        close: () => handle.close()
      };
    },
    ...overrides
  };
}

describe("Windows provisioner boundaries", () => {
  it("exposes only an unelevated Check operation", async () => {
    const module = await import("./windows");
    const provisioner = new WindowsProvisioner({
      scriptPath: "C:\\Program Files\\WallTouch\\walltouch-provision.ps1",
      tempPath: "C:\\Temp",
      expectedScriptSha256: createHash("sha256").update("helper").digest("hex"),
      readScript: async () => Buffer.from("helper")
    });

    expect(Object.keys(module)).not.toContain("buildElevationCommand");
    expect("apply" in provisioner).toBe(false);
  });

  it("rejects result fields that can leak secrets", () => {
    expect(machineReadinessSchema.safeParse({ ...validResult, password: "secret" }).success).toBe(false);
    expect(machineReadinessSchema.safeParse({ ...validResult, applied: ["ac-sleep-disabled"] }).success).toBe(false);
  });

  it("rejects unsafe controller paths", () => {
    expect(() => new WindowsProvisioner({ scriptPath: "relative.ps1", tempPath: "C:\\Temp" })).toThrow("INVALID_PROVISIONING_PATH");
    expect(() => new WindowsProvisioner({ scriptPath: "C:\\Temp\\bad'helper.ps1", tempPath: "C:\\Temp" })).toThrow("INVALID_PROVISIONING_PATH");
  });

  it("creates a placeholder before Check and removes the exact result file after reading it", async () => {
    const fixture = await makeScriptFixture(Buffer.from("helper"));
    const files = new Map<string, string>();
    const created: string[] = [];
    const removed: string[] = [];
    const provisioner = new WindowsProvisioner({
      scriptPath: fixture.scriptPath,
      tempPath: fixture.tempPath,
      expectedScriptSha256: createHash("sha256").update("helper").digest("hex"),
      resultFiles: {
        create: async (path) => {
          created.push(path);
          files.set(path, "{\"placeholder\":true}");
        },
        read: async (path) => files.get(path) ?? "",
        remove: async (path) => {
          removed.push(path);
          files.delete(path);
        }
      },
      run: async (executable, args, input) => {
        expect(executable).toBe("C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
        expect(args.join(" ")).toContain("Check");
        expect(args.join(" ")).not.toContain("Apply");
        expect(args).not.toContain("-EncodedCommand");
        expect(args).not.toContain("-File");
        const { outputPath, script } = decodeProcessRequest(input);
        expect(script).toEqual(fixture.bytes);
        expect(files.get(outputPath)).toBe("{\"placeholder\":true}");
        files.set(outputPath, JSON.stringify(validResult));
        return { exitCode: 0 };
      }
    });

    await expect(provisioner.check()).resolves.toEqual(validResult);
    expect(created).toHaveLength(1);
    expect(removed).toEqual(created);
  });

  it("fails closed before process launch when helper bytes do not match the build-known digest", async () => {
    const run = vi.fn(async () => ({ exitCode: 0 }));
    const provisioner = new WindowsProvisioner({
      scriptPath: "C:\\Program Files\\WallTouch\\walltouch-provision.ps1",
      tempPath: "C:\\Temp",
      expectedScriptSha256: createHash("sha256").update("expected").digest("hex"),
      readScript: async () => Buffer.from("changed"),
      run
    });

    await expect(provisioner.check()).rejects.toThrow("PROVISIONER_RESOURCE_INVALID");
    expect(run).not.toHaveBeenCalled();
  });

  it("executes only the verified helper bytes supplied over stdin", async () => {
    const fixture = await makeScriptFixture();
    const results = memoryResultFiles();
    const provisioner = new WindowsProvisioner({
      scriptPath: fixture.scriptPath,
      tempPath: fixture.tempPath,
      expectedScriptSha256: createHash("sha256").update(fixture.bytes).digest("hex"),
      resultFiles: results.operations,
      run: async (_executable, args, input) => {
        expect(args).not.toContain("-File");
        expect(args).not.toContain("-EncodedCommand");
        const request = decodeProcessRequest(input);
        expect(request.script).toEqual(fixture.bytes);
        results.files.set(request.outputPath, JSON.stringify(validResult));
        return { exitCode: 0 };
      }
    });

    await expect(provisioner.check()).resolves.toEqual(validResult);
  });

  it("preserves the Check and OutputPath script semantics through the fixed stdin wrapper", async () => {
    if (process.platform !== "win32") return;
    const encodedResult = Buffer.from(JSON.stringify(validResult), "utf8").toString("base64");
    const script = Buffer.from([
      "param([ValidateSet('Check')][string]$Mode,[Parameter(Mandatory=$true)][string]$OutputPath)",
      "if ($Mode -ne 'Check') { exit 19 }",
      `[IO.File]::WriteAllBytes($OutputPath,[Convert]::FromBase64String('${encodedResult}'))`
    ].join("\r\n"), "utf8");
    const fixture = await makeScriptFixture(script);
    const provisioner = new WindowsProvisioner({
      scriptPath: fixture.scriptPath,
      tempPath: fixture.tempPath,
      expectedScriptSha256: createHash("sha256").update(script).digest("hex")
    });

    await expect(provisioner.check()).resolves.toEqual(validResult);
  });

  it("rejects a source helper replaced after its verified bytes are read", async () => {
    const fixture = await makeScriptFixture();
    const results = memoryResultFiles();
    const run = vi.fn(async () => ({ exitCode: 0 }));
    const provisioner = new WindowsProvisioner({
      scriptPath: fixture.scriptPath,
      tempPath: fixture.tempPath,
      expectedScriptSha256: createHash("sha256").update(fixture.bytes).digest("hex"),
      readScript: async (path) => {
        const verified = await readFile(path);
        await rename(path, `${path}.verified`);
        await writeFile(path, "Write-Output 'replacement'\r\n");
        return verified;
      },
      resultFiles: results.operations,
      run
    });

    await expect(provisioner.check()).rejects.toThrow("PROVISIONER_RESOURCE_INVALID");
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects a helper reached through a junction ancestor", async () => {
    const fixture = await makeScriptFixture();
    const linkedResources = join(fixture.root, "linked-resources");
    await symlink(dirname(fixture.scriptPath), linkedResources, process.platform === "win32" ? "junction" : "dir");
    const run = vi.fn(async () => ({ exitCode: 0 }));
    const provisioner = new WindowsProvisioner({
      scriptPath: join(linkedResources, "walltouch-provision.ps1"),
      tempPath: fixture.tempPath,
      expectedScriptSha256: createHash("sha256").update(fixture.bytes).digest("hex"),
      run
    });

    await expect(provisioner.check()).rejects.toThrow("PROVISIONER_RESOURCE_INVALID");
    expect(run).not.toHaveBeenCalled();
  });

  it("revalidates the source helper immediately before process launch", async () => {
    const fixture = await makeScriptFixture();
    const results = memoryResultFiles();
    const run = vi.fn(async () => ({ exitCode: 0 }));
    let sourcePathChecks = 0;
    const options = {
      scriptPath: fixture.scriptPath,
      tempPath: fixture.tempPath,
      expectedScriptSha256: createHash("sha256").update(fixture.bytes).digest("hex"),
      resultFiles: results.operations,
      run,
      scriptFiles: nativeScriptFiles({
        lstat: async (path: string) => {
          if (path === fixture.scriptPath) {
            sourcePathChecks += 1;
            if (sourcePathChecks === 3) {
              await rename(path, `${path}.verified`);
              await writeFile(path, "Write-Output 'replacement'\r\n");
            }
          }
          return lstat(path, { bigint: true });
        }
      })
    };
    const provisioner = new WindowsProvisioner(options);

    await expect(provisioner.check()).rejects.toThrow("PROVISIONER_RESOURCE_INVALID");
    expect(run).not.toHaveBeenCalled();
  });

  it("detects source replacement after execution without exposing the replacement to PowerShell", async () => {
    const fixture = await makeScriptFixture();
    const results = memoryResultFiles();
    const provisioner = new WindowsProvisioner({
      scriptPath: fixture.scriptPath,
      tempPath: fixture.tempPath,
      expectedScriptSha256: createHash("sha256").update(fixture.bytes).digest("hex"),
      resultFiles: results.operations,
      run: async (_executable, _args, input) => {
        const request = decodeProcessRequest(input);
        expect(request.script).toEqual(fixture.bytes);
        await rename(fixture.scriptPath, `${fixture.scriptPath}.verified`);
        await writeFile(fixture.scriptPath, "Write-Output 'replacement'\r\n");
        results.files.set(request.outputPath, JSON.stringify(validResult));
        return { exitCode: 0 };
      }
    });

    await expect(provisioner.check()).rejects.toThrow("PROVISIONER_RESOURCE_INVALID");
  });

  it("rejects unchanged placeholders and still removes the result file", async () => {
    const fixture = await makeScriptFixture();
    const removed: string[] = [];
    const provisioner = new WindowsProvisioner({
      scriptPath: fixture.scriptPath,
      tempPath: fixture.tempPath,
      resultFiles: {
        create: async () => undefined,
        read: async () => "{\"placeholder\":true}",
        remove: async (path) => void removed.push(path)
      },
      run: async () => ({ exitCode: 0 })
    });

    await expect(provisioner.check()).rejects.toThrow("PROVISIONER_RESULT_INVALID");
    expect(removed).toHaveLength(1);
  });

  it("rejects malformed helper JSON and removes the main-owned result file", async () => {
    const fixture = await makeScriptFixture();
    const files = new Map<string, string>();
    const removed: string[] = [];
    const provisioner = new WindowsProvisioner({
      scriptPath: fixture.scriptPath,
      tempPath: fixture.tempPath,
      resultFiles: {
        create: async (path) => void files.set(path, "{\"placeholder\":true}"),
        read: async (path) => files.get(path) ?? "",
        remove: async (path) => {
          removed.push(path);
          files.delete(path);
        }
      },
      run: async (_executable, _args, input) => {
        files.set(decodeProcessRequest(input).outputPath, "{not-json");
        return { exitCode: 0 };
      }
    });

    await expect(provisioner.check()).rejects.toThrow("PROVISIONER_RESULT_INVALID");
    expect(removed).toHaveLength(1);
  });

  it("removes the result file after a helper process failure and redacts cleanup failures", async () => {
    const fixture = await makeScriptFixture();
    const removed: string[] = [];
    const failedProvisioner = new WindowsProvisioner({
      scriptPath: fixture.scriptPath,
      tempPath: fixture.tempPath,
      resultFiles: {
        create: async () => undefined,
        read: async () => JSON.stringify(validResult),
        remove: async (path) => void removed.push(path)
      },
      run: async () => ({ exitCode: 23 })
    });
    await expect(failedProvisioner.check()).rejects.toThrow("PROVISIONER_EXECUTION_FAILED");
    expect(removed).toHaveLength(1);

    const cleanupFailedProvisioner = new WindowsProvisioner({
      scriptPath: fixture.scriptPath,
      tempPath: fixture.tempPath,
      resultFiles: {
        create: async () => undefined,
        read: async () => JSON.stringify(validResult),
        remove: async () => Promise.reject(new Error("C:\\Temp\\secret.json"))
      },
      run: async () => ({ exitCode: 23 })
    });
    await expect(cleanupFailedProvisioner.check()).rejects.toThrow("RESULT_CLEANUP_FAILED");
  });

  it("preserves an execution failure when closing the verified source handle also fails", async () => {
    const fixture = await makeScriptFixture();
    const files = nativeScriptFiles({
      open: async (path: string) => {
        const handle = await open(path, "r");
        return {
          stat: () => handle.stat({ bigint: true }),
          read: (buffer: Buffer, offset: number, length: number, position: number) => handle.read(buffer, offset, length, position),
          close: async () => {
            await handle.close();
            throw new Error("private source path");
          }
        };
      }
    });
    const provisioner = new WindowsProvisioner({
      scriptPath: fixture.scriptPath,
      tempPath: fixture.tempPath,
      expectedScriptSha256: createHash("sha256").update(fixture.bytes).digest("hex"),
      scriptFiles: files,
      run: async () => ({ exitCode: 23 })
    });

    await expect(provisioner.check()).rejects.toThrow("PROVISIONER_EXECUTION_FAILED");
  });
});
