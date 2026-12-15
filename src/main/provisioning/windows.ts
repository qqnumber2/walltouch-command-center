import { createHash, randomUUID } from "node:crypto";
import type { BigIntStats } from "node:fs";
import { lstat, open, readFile, realpath, rm } from "node:fs/promises";
import { isAbsolute, join, resolve, win32 } from "node:path";
import { spawn } from "node:child_process";
import { app } from "electron";
import { machineReadinessSchema, type MachineReadiness } from "../../shared/machineReadiness";

type ProcessResult = { exitCode: number | null };
type ProcessRunner = (executable: string, args: string[], input?: Uint8Array) => Promise<ProcessResult>;
type ResultFileOperations = {
  create: (path: string) => Promise<void>;
  read: (path: string) => Promise<string>;
  remove: (path: string) => Promise<void>;
};
type ScriptFileHandle = {
  stat: () => Promise<BigIntStats>;
  read: (buffer: Buffer, offset: number, length: number, position: number) => Promise<{ bytesRead: number }>;
  close: () => Promise<void>;
};
type ScriptFileOperations = {
  lstat: (path: string) => Promise<BigIntStats>;
  realpath: (path: string) => Promise<string>;
  open: (path: string, flags: "r") => Promise<ScriptFileHandle>;
};

const provisionerName = "walltouch-provision.ps1";
const powershellExecutable = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
const powershellStdinWrapper = [
  "$ErrorActionPreference='Stop'",
  "$request=ConvertFrom-Json -InputObject ([Console]::In.ReadToEnd())",
  "$scriptBytes=[Convert]::FromBase64String([string]$request.script)",
  "$scriptText=[Text.UTF8Encoding]::new($false,$true).GetString($scriptBytes)",
  "& ([ScriptBlock]::Create($scriptText)) -Mode 'Check' -OutputPath ([string]$request.outputPath)"
].join(";");
const errorCode = {
  invalidPath: "INVALID_PROVISIONING_PATH",
  execution: "PROVISIONER_EXECUTION_FAILED",
  result: "PROVISIONER_RESULT_INVALID",
  resource: "PROVISIONER_RESOURCE_INVALID",
  cleanup: "RESULT_CLEANUP_FAILED"
} as const;

function validateControllerPath(value: string, extension: ".ps1" | ".json"): string {
  if (
    typeof value !== "string" ||
    value.length === 0 ||
    value.length > 32767 ||
    Array.from(value).some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || character === '"' || character === "'" || character === "`";
    }) ||
    !(isAbsolute(value) || win32.isAbsolute(value)) ||
    !value.toLowerCase().endsWith(extension)
  ) {
    throw new Error(errorCode.invalidPath);
  }
  return value;
}

function runProcess(executable: string, args: string[], input?: Uint8Array): Promise<ProcessResult> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(executable, args, { windowsHide: true, stdio: ["pipe", "ignore", "ignore"] });
    let settled = false;
    const rejectOnce = (error: Error) => {
      if (settled) return;
      settled = true;
      rejectRun(error);
    };
    child.once("error", rejectOnce);
    child.stdin.once("error", rejectOnce);
    child.once("exit", (exitCode) => {
      if (settled) return;
      settled = true;
      resolveRun({ exitCode });
    });
    child.stdin.end(input);
  });
}

async function createResultFile(path: string): Promise<void> {
  const handle = await open(path, "wx", 0o600);
  try {
    await handle.writeFile('{"placeholder":true}', "utf8");
  } finally {
    await handle.close();
  }
}

const resultFiles: ResultFileOperations = {
  create: createResultFile,
  read: (path) => readFile(path, "utf8"),
  remove: (path) => rm(path, { force: false })
};

const scriptFiles: ScriptFileOperations = {
  lstat: (path) => lstat(path, { bigint: true }),
  realpath,
  open: async (path, flags) => {
    const handle = await open(path, flags);
    return {
      stat: () => handle.stat({ bigint: true }),
      read: (buffer, offset, length, position) => handle.read(buffer, offset, length, position),
      close: () => handle.close()
    };
  }
};

function samePath(left: string, right: string): boolean {
  const normalize = (value: string) => process.platform === "win32" ? resolve(value).toLowerCase() : resolve(value);
  return normalize(left) === normalize(right);
}

function isStableRegularFile(stats: BigIntStats): boolean {
  return stats.isFile() && !stats.isSymbolicLink() && stats.dev !== 0n && stats.ino !== 0n;
}

function sameFileIdentity(left: BigIntStats, right: BigIntStats): boolean {
  return isStableRegularFile(left) && isStableRegularFile(right) &&
    left.dev === right.dev && left.ino === right.ino && left.mode === right.mode;
}

function sameFileState(left: BigIntStats, right: BigIntStats): boolean {
  return sameFileIdentity(left, right) && left.size === right.size &&
    left.mtimeNs === right.mtimeNs && left.ctimeNs === right.ctimeNs;
}

function assertStableRegularFile(initial: BigIntStats, current: BigIntStats): void {
  if (!sameFileState(initial, current)) throw new Error(errorCode.resource);
}

function assertExactRealPath(path: string, actual: string): void {
  if (!samePath(path, actual)) throw new Error(errorCode.resource);
}

async function readOpenedFile(handle: ScriptFileHandle, size: bigint): Promise<Buffer> {
  const byteLength = Number(size);
  if (!Number.isSafeInteger(byteLength) || byteLength < 0) throw new Error(errorCode.resource);
  const bytes = Buffer.allocUnsafe(byteLength);
  let offset = 0;
  while (offset < byteLength) {
    const { bytesRead } = await handle.read(bytes, offset, byteLength - offset, offset);
    if (!Number.isSafeInteger(bytesRead) || bytesRead <= 0 || bytesRead > byteLength - offset) {
      throw new Error(errorCode.resource);
    }
    offset += bytesRead;
  }
  return bytes;
}

function sha256(bytes: Buffer | Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function verifyOpenedScript(
  path: string,
  handle: ScriptFileHandle,
  initial: BigIntStats,
  expectedSha256: string,
  files: ScriptFileOperations
): Promise<void> {
  try {
    assertExactRealPath(path, await files.realpath(path));
    assertStableRegularFile(initial, await handle.stat());
    assertStableRegularFile(initial, await files.lstat(path));
    const bytes = await readOpenedFile(handle, initial.size);
    assertStableRegularFile(initial, await handle.stat());
    assertStableRegularFile(initial, await files.lstat(path));
    assertExactRealPath(path, await files.realpath(path));
    if (sha256(bytes) !== expectedSha256) throw new Error(errorCode.resource);
  } catch (error) {
    if (error instanceof Error && error.message === errorCode.resource) throw error;
    throw new Error(errorCode.resource, { cause: error });
  }
}

async function readVerifiedSource(
  path: string,
  expectedSha256: string | undefined,
  readOverride: ((path: string) => Promise<Buffer | Uint8Array>) | undefined,
  files: ScriptFileOperations
): Promise<{ bytes: Buffer; sha256: string; handle: ScriptFileHandle; identity: BigIntStats }> {
  let handle: ScriptFileHandle | undefined;
  try {
    const initial = await files.lstat(path);
    if (!isStableRegularFile(initial)) throw new Error(errorCode.resource);
    assertExactRealPath(path, await files.realpath(path));
    handle = await files.open(path, "r");
    assertStableRegularFile(initial, await handle.stat());
    const bytes = readOverride ? Buffer.from(await readOverride(path)) : await readOpenedFile(handle, initial.size);
    assertStableRegularFile(initial, await handle.stat());
    assertStableRegularFile(initial, await files.lstat(path));
    assertExactRealPath(path, await files.realpath(path));
    if (initial.size !== BigInt(bytes.byteLength)) throw new Error(errorCode.resource);
    const actualSha256 = sha256(bytes);
    if (expectedSha256 !== undefined && actualSha256 !== expectedSha256) throw new Error(errorCode.resource);
    return { bytes, sha256: actualSha256, handle, identity: initial };
  } catch (error) {
    if (handle) await handle.close().catch(() => undefined);
    if (error instanceof Error && error.message === errorCode.resource) throw error;
    throw new Error(errorCode.resource, { cause: error });
  }
}

export class WindowsProvisioner {
  private readonly scriptPath: string;
  private readonly tempPath: string;
  private readonly expectedScriptSha256: string | undefined;

  constructor(options: {
    scriptPath?: string;
    tempPath?: string;
    run?: ProcessRunner;
    resultFiles?: ResultFileOperations;
    expectedScriptSha256?: string;
    readScript?: (path: string) => Promise<Buffer | Uint8Array>;
    scriptFiles?: ScriptFileOperations;
  } = {}) {
    this.scriptPath = options.scriptPath ?? resolve(app.getAppPath(), "resources", "provisioning", provisionerName);
    this.tempPath = options.tempPath ?? app.getPath("temp");
    this.run = options.run ?? runProcess;
    this.resultFiles = options.resultFiles ?? resultFiles;
    this.readScript = options.readScript;
    this.scriptFiles = options.scriptFiles ?? scriptFiles;
    this.expectedScriptSha256 = options.expectedScriptSha256;
    validateControllerPath(this.scriptPath, ".ps1");
    validateControllerPath(this.tempPath + "\\result.json", ".json");
    if (this.expectedScriptSha256 !== undefined && !/^[a-f0-9]{64}$/.test(this.expectedScriptSha256)) {
      throw new Error(errorCode.resource);
    }
  }

  private readonly run: ProcessRunner;
  private readonly resultFiles: ResultFileOperations;
  private readonly readScript: ((path: string) => Promise<Buffer | Uint8Array>) | undefined;
  private readonly scriptFiles: ScriptFileOperations;

  async check(): Promise<MachineReadiness> {
    return this.execute();
  }

  private async execute(): Promise<MachineReadiness> {
    const resultPath = join(this.tempPath, `walltouch-provision-${randomUUID()}.json`);
    validateControllerPath(resultPath, ".json");
    let readiness: MachineReadiness | undefined;
    let failure: Error | undefined;
    let cleanupFailure: Error | undefined;
    let scriptCleanupFailure: Error | undefined;
    let resultFileCreated = false;
    let source: Awaited<ReturnType<typeof readVerifiedSource>> | undefined;
    try {
      source = await readVerifiedSource(
        this.scriptPath,
        this.expectedScriptSha256,
        this.readScript,
        this.scriptFiles
      );
      await this.resultFiles.create(resultPath);
      resultFileCreated = true;
      await verifyOpenedScript(this.scriptPath, source.handle, source.identity, source.sha256, this.scriptFiles);
      const input = Buffer.from(JSON.stringify({
        script: source.bytes.toString("base64"),
        outputPath: resultPath
      }), "utf8");
      let result: ProcessResult | undefined;
      let processFailure: unknown;
      try {
        result = await this.run(powershellExecutable, [
          "-NoProfile",
          "-NonInteractive",
          "-ExecutionPolicy",
          "Bypass",
          "-Command",
          powershellStdinWrapper
        ], input);
      } catch (error) {
        processFailure = error;
      }
      await verifyOpenedScript(this.scriptPath, source.handle, source.identity, source.sha256, this.scriptFiles);
      if (processFailure !== undefined) throw processFailure;
      if (!result || result.exitCode !== 0) throw new Error(errorCode.execution);
      const resultJson = await this.resultFiles.read(resultPath);
      let parsed: unknown;
      try {
        parsed = JSON.parse(resultJson);
      } catch {
        throw new Error(errorCode.result);
      }
      const validated = machineReadinessSchema.safeParse(parsed);
      if (!validated.success) throw new Error(errorCode.result);
      readiness = validated.data;
    } catch (error) {
      failure =
        error instanceof Error && Object.values(errorCode).includes(error.message as never)
          ? error
          : new Error(errorCode.execution, { cause: error });
    } finally {
      if (source) {
        try {
          await source.handle.close();
        } catch (error) {
          scriptCleanupFailure = new Error(errorCode.cleanup, { cause: error });
        }
      }
      if (resultFileCreated) {
        try {
          await this.resultFiles.remove(resultPath);
        } catch (error) {
          cleanupFailure = new Error(errorCode.cleanup, { cause: error });
        }
      }
    }
    if (cleanupFailure) throw cleanupFailure;
    if (failure) throw failure;
    if (scriptCleanupFailure) throw scriptCleanupFailure;
    return readiness as MachineReadiness;
  }
}
