import type { EventEmitter } from "node:events";
import { win32 } from "node:path";

const expectedAppInstallerFamily = "Microsoft.DesktopAppInstaller_8wekyb3d8bbwe";
const expectedMicrosoftPublisher = "CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US";
const installTimeoutMilliseconds = 10 * 60 * 1000;
const combinedOutputLimitBytes = 64 * 1024;

const packageDefinitions = {
  "microsoft-edge": { id: "Microsoft.Edge", source: "winget" },
  "openai-chatgpt": { id: "9NT1R1C2HH7J", source: "msstore" }
} as const;

export type InstallablePackageId = keyof typeof packageDefinitions;

export interface PackageInventoryEvidence {
  packageName: string;
  family: string;
  publisher: string;
  signatureKind: string;
  signatureStatus: string;
  installationLocation: string;
}

export interface AuthenticodeEvidence {
  status: string;
  signerSubject: string;
}

export interface SpawnedProcess {
  readonly stdout: Pick<EventEmitter, "on"> | null;
  readonly stderr: Pick<EventEmitter, "on"> | null;
  once: EventEmitter["once"];
  kill(): boolean;
}

export type PackageManagerFailureCode =
  | "PACKAGE_ID_INVALID"
  | "WINGET_NOT_INSTALLED"
  | "WINGET_PACKAGE_IDENTITY_INVALID"
  | "WINGET_PUBLISHER_INVALID"
  | "WINGET_PACKAGE_SIGNATURE_INVALID"
  | "WINGET_PATH_INVALID"
  | "WINGET_AUTHENTICODE_INVALID"
  | "WINGET_SPAWN_FAILED"
  | "WINGET_TIMEOUT"
  | "WINGET_OUTPUT_LIMIT"
  | "WINGET_EXIT_NONZERO"
  | "WINGET_SHUTDOWN";

export class WindowsPackageManagerError extends Error {
  constructor(readonly code: PackageManagerFailureCode, cause?: unknown) {
    super(code, cause === undefined ? undefined : { cause });
    this.name = "WindowsPackageManagerError";
  }
}

export interface WindowsPackageManagerOptions {
  packageInventory: {
    findPackage(packageName: "Microsoft.DesktopAppInstaller"): Promise<PackageInventoryEvidence | undefined>;
  };
  authenticode: {
    inspect(executablePath: string): Promise<AuthenticodeEvidence>;
  };
  spawnProcess: (
    executablePath: string,
    args: readonly string[],
    options: { shell: false; windowsHide: true; stdio: ["ignore", "pipe", "pipe"] }
  ) => SpawnedProcess;
  timers: {
    setTimeout(listener: () => void, milliseconds: number): unknown;
    clearTimeout(handle: unknown): void;
  };
  shutdown: {
    subscribe(listener: () => void): () => void;
  };
}

export class WindowsPackageManager {
  constructor(private readonly options: WindowsPackageManagerOptions) {}

  async ensure(id: InstallablePackageId): Promise<{ status: "installed"; exitCode: 0 }> {
    if (typeof id !== "string" || !Object.hasOwn(packageDefinitions, id)) {
      throw new WindowsPackageManagerError("PACKAGE_ID_INVALID");
    }
    const definition = packageDefinitions[id];
    const wingetPath = await this.resolveVerifiedWinget();
    const args = [
      "install",
      "--id",
      definition.id,
      "--source",
      definition.source,
      "--exact",
      "--accept-package-agreements",
      "--accept-source-agreements",
      "--silent",
      "--disable-interactivity"
    ] as const;
    await this.runInstall(wingetPath, args);
    return { status: "installed", exitCode: 0 };
  }

  private async resolveVerifiedWinget(): Promise<string> {
    let installed: PackageInventoryEvidence | undefined;
    try {
      installed = await this.options.packageInventory.findPackage("Microsoft.DesktopAppInstaller");
    } catch (error) {
      throw new WindowsPackageManagerError("WINGET_NOT_INSTALLED", error);
    }
    if (!installed) throw new WindowsPackageManagerError("WINGET_NOT_INSTALLED");
    if (installed.packageName !== "Microsoft.DesktopAppInstaller" || installed.family !== expectedAppInstallerFamily) {
      throw new WindowsPackageManagerError("WINGET_PACKAGE_IDENTITY_INVALID");
    }
    if (installed.publisher !== expectedMicrosoftPublisher) {
      throw new WindowsPackageManagerError("WINGET_PUBLISHER_INVALID");
    }
    if (installed.signatureKind !== "Store" || installed.signatureStatus !== "Ok") {
      throw new WindowsPackageManagerError("WINGET_PACKAGE_SIGNATURE_INVALID");
    }

    const installationRoot = win32.normalize(installed.installationLocation);
    if (!win32.isAbsolute(installationRoot) || installationRoot === win32.parse(installationRoot).root) {
      throw new WindowsPackageManagerError("WINGET_PATH_INVALID");
    }
    const executablePath = win32.join(installationRoot, "winget.exe");
    const relative = win32.relative(installationRoot, executablePath);
    if (relative.startsWith("..") || win32.isAbsolute(relative)) {
      throw new WindowsPackageManagerError("WINGET_PATH_INVALID");
    }

    let signature: AuthenticodeEvidence;
    try {
      signature = await this.options.authenticode.inspect(executablePath);
    } catch (error) {
      throw new WindowsPackageManagerError("WINGET_AUTHENTICODE_INVALID", error);
    }
    if (signature.status !== "Valid" || signature.signerSubject !== expectedMicrosoftPublisher) {
      throw new WindowsPackageManagerError("WINGET_AUTHENTICODE_INVALID");
    }
    return executablePath;
  }

  private runInstall(executablePath: string, args: readonly string[]): Promise<void> {
    let child: SpawnedProcess;
    try {
      child = this.options.spawnProcess(executablePath, args, {
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"]
      });
    } catch {
      throw new WindowsPackageManagerError("WINGET_SPAWN_FAILED");
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let outputBytes = 0;
      const cleanup: { timerHandle?: unknown; unsubscribe: () => void } = {
        unsubscribe: () => undefined
      };

      const containCleanupFailure = (cleanupAction: () => void) => {
        try {
          cleanupAction();
        } catch {
          // Cleanup cannot replace or strand the authoritative process result.
        }
      };

      const settle = (error?: WindowsPackageManagerError) => {
        if (settled) return;
        settled = true;
        if (cleanup.timerHandle !== undefined) {
          containCleanupFailure(() => this.options.timers.clearTimeout(cleanup.timerHandle));
        }
        containCleanupFailure(cleanup.unsubscribe);
        if (error) reject(error);
        else resolve();
      };
      const terminate = (code: PackageManagerFailureCode, cause?: unknown) => {
        if (settled) return;
        try {
          child.kill();
        } catch {
          // The closed termination code remains authoritative if process cleanup itself fails.
        }
        settle(new WindowsPackageManagerError(code, cause));
      };
      const countOutput = (chunk: unknown) => {
        outputBytes += Buffer.isBuffer(chunk) ? chunk.byteLength : Buffer.byteLength(String(chunk));
        if (outputBytes > combinedOutputLimitBytes) terminate("WINGET_OUTPUT_LIMIT");
      };

      child.stdout?.on("data", countOutput);
      child.stderr?.on("data", countOutput);
      child.once("error", () => settle(new WindowsPackageManagerError("WINGET_SPAWN_FAILED")));
      child.once("exit", (exitCode) => {
        if (typeof exitCode === "number" && exitCode === 0) settle();
        else settle(new WindowsPackageManagerError("WINGET_EXIT_NONZERO"));
      });
      try {
        const unsubscribe = this.options.shutdown.subscribe(() => terminate("WINGET_SHUTDOWN"));
        cleanup.unsubscribe = unsubscribe;
        if (settled) {
          containCleanupFailure(unsubscribe);
          return;
        }
        cleanup.timerHandle = this.options.timers.setTimeout(() => terminate("WINGET_TIMEOUT"), installTimeoutMilliseconds);
        if (settled && cleanup.timerHandle !== undefined) {
          containCleanupFailure(() => this.options.timers.clearTimeout(cleanup.timerHandle));
        }
      } catch (error) {
        terminate("WINGET_SPAWN_FAILED", error);
      }
    });
  }
}
