import type { EventEmitter } from "node:events";
import { z } from "zod";
import type { InstalledApplicationEvidence } from "./officialApplications";
import type { AuthenticodeEvidence, PackageInventoryEvidence } from "./windowsPackageManager";

const evidenceTimeoutMilliseconds = 10_000;
const launchTimeoutMilliseconds = 15_000;
const evidenceOutputLimitBytes = 128 * 1024;
const powershellExecutable = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";

export interface WindowsAdapterProcess {
  stdout: Pick<EventEmitter, "on"> | null;
  once: EventEmitter["once"];
  kill(): boolean;
}

export interface WindowsApplicationAdapterOptions {
  spawnProcess: (
    executablePath: string,
    args: readonly string[],
    options:
      | {
          shell: false;
          windowsHide: true;
          stdio: ["ignore", "pipe", "ignore"];
          env: NodeJS.ProcessEnv;
        }
      | { shell: false; windowsHide: false; stdio: "ignore" }
  ) => WindowsAdapterProcess;
  timers: {
    setTimeout(listener: () => void, milliseconds: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

export interface WindowsApplicationAdapters {
  readAppInstallerPackage(): Promise<PackageInventoryEvidence | null>;
  inspectAuthenticode(executablePath: string): Promise<AuthenticodeEvidence>;
  readInstalledChatGptPackages(): Promise<readonly InstalledApplicationEvidence[]>;
  launchWindowsShell(
    executablePath: "C:\\Windows\\explorer.exe",
    args: readonly [string],
    options: { shell: false; windowsHide: false; stdio: "ignore" }
  ): Promise<number>;
}

export function createWindowsApplicationAdapters(
  options: WindowsApplicationAdapterOptions
): WindowsApplicationAdapters {
  const runPowerShellJson = <T>(
    schema: z.ZodType<T>,
    script: string,
    environment: Readonly<Record<string, string>> = {}
  ): Promise<T> => {
    let child: WindowsAdapterProcess;
    try {
      child = options.spawnProcess(
        powershellExecutable,
        ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", script],
        {
          shell: false,
          windowsHide: true,
          stdio: ["ignore", "pipe", "ignore"],
          env: { ...process.env, ...environment }
        }
      );
    } catch {
      return Promise.reject(new Error("WINDOWS_EVIDENCE_UNAVAILABLE"));
    }

    return new Promise((resolveResult, rejectResult) => {
      let settled = false;
      let outputBytes = 0;
      const chunks: Buffer[] = [];
      let timerHandle: unknown;
      const clearTimer = () => {
        if (timerHandle === undefined) return;
        try {
          options.timers.clearTimeout(timerHandle);
        } catch {
          // Cleanup cannot replace the closed process result.
        }
      };
      const settle = (error?: Error, result?: T) => {
        if (settled) return;
        settled = true;
        clearTimer();
        if (error) rejectResult(error);
        else resolveResult(result as T);
      };
      const terminate = (code: "WINDOWS_EVIDENCE_TIMEOUT" | "WINDOWS_EVIDENCE_INVALID") => {
        if (settled) return;
        try {
          child.kill();
        } catch {
          // The closed timeout or validation result remains authoritative.
        }
        settle(new Error(code));
      };
      child.stdout?.on("data", (chunk: unknown) => {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
        outputBytes += bytes.byteLength;
        if (outputBytes > evidenceOutputLimitBytes) {
          terminate("WINDOWS_EVIDENCE_INVALID");
          return;
        }
        chunks.push(bytes);
      });
      child.once("error", () => settle(new Error("WINDOWS_EVIDENCE_UNAVAILABLE")));
      child.once("close", (code) => {
        if (code !== 0) {
          settle(new Error("WINDOWS_EVIDENCE_UNAVAILABLE"));
          return;
        }
        try {
          const text = Buffer.concat(chunks).toString("utf8").trim();
          settle(undefined, schema.parse(JSON.parse(text)));
        } catch {
          settle(new Error("WINDOWS_EVIDENCE_INVALID"));
        }
      });
      try {
        timerHandle = options.timers.setTimeout(
          () => terminate("WINDOWS_EVIDENCE_TIMEOUT"),
          evidenceTimeoutMilliseconds
        );
      } catch {
        terminate("WINDOWS_EVIDENCE_INVALID");
      }
    });
  };

  return {
    readAppInstallerPackage: () => runPowerShellJson(
      packageInventoryEvidenceSchema.nullable(),
      appInstallerInventoryScript
    ),
    inspectAuthenticode: (executablePath) => runPowerShellJson(
      authenticodeEvidenceSchema,
      authenticodeInspectionScript,
      { WALLTOUCH_TARGET_PATH: executablePath }
    ),
    readInstalledChatGptPackages: () => runPowerShellJson(
      z.array(installedApplicationEvidenceSchema).max(8),
      chatGptInventoryScript
    ),
    launchWindowsShell: (executablePath, args, launchOptions) => {
      let child: WindowsAdapterProcess;
      try {
        child = options.spawnProcess(executablePath, args, launchOptions);
      } catch {
        return Promise.reject(new Error("WINDOWS_SHELL_LAUNCH_FAILED"));
      }
      return new Promise((resolveExit, rejectExit) => {
        let settled = false;
        let timerHandle: unknown;
        const clearTimer = () => {
          if (timerHandle === undefined) return;
          try {
            options.timers.clearTimeout(timerHandle);
          } catch {
            // Cleanup cannot replace the closed launch result.
          }
        };
        const settle = (error?: Error, code?: number) => {
          if (settled) return;
          settled = true;
          clearTimer();
          if (error) rejectExit(error);
          else resolveExit(code ?? -1);
        };
        const timeout = () => {
          if (settled) return;
          try {
            child.kill();
          } catch {
            // The closed timeout result remains authoritative.
          }
          settle(new Error("WINDOWS_SHELL_LAUNCH_TIMEOUT"));
        };
        child.once("error", () => settle(new Error("WINDOWS_SHELL_LAUNCH_FAILED")));
        child.once("exit", (code) => settle(undefined, typeof code === "number" ? code : -1));
        try {
          timerHandle = options.timers.setTimeout(timeout, launchTimeoutMilliseconds);
        } catch {
          timeout();
        }
      });
    }
  };
}

const packageInventoryEvidenceSchema = z.strictObject({
  packageName: z.string().min(1).max(160),
  family: z.string().min(1).max(240),
  publisher: z.string().min(1).max(500),
  signatureKind: z.string().min(1).max(80),
  signatureStatus: z.string().min(1).max(80),
  installationLocation: z.string().min(1).max(1024)
});

const authenticodeEvidenceSchema = z.strictObject({
  status: z.string().max(80),
  signerSubject: z.string().max(500)
});

const installedApplicationEvidenceSchema = z.strictObject({
  packageName: z.string().min(1).max(160),
  family: z.string().min(1).max(240),
  publisher: z.string().min(1).max(500),
  signatureKind: z.string().min(1).max(80),
  signatureStatus: z.string().min(1).max(80),
  appUserModelIds: z.array(z.string().min(1).max(500)).max(32)
});

const appInstallerInventoryScript = String.raw`
$package = Get-AppxPackage -Name 'Microsoft.DesktopAppInstaller' -ErrorAction SilentlyContinue |
  Where-Object { $_.Name -ceq 'Microsoft.DesktopAppInstaller' } |
  Select-Object -First 1
if ($null -eq $package) {
  [Console]::Out.Write('null')
  exit 0
}
$result = [pscustomobject]@{
  packageName = [string]$package.Name
  family = [string]$package.PackageFamilyName
  publisher = [string]$package.Publisher
  signatureKind = [string]$package.SignatureKind
  signatureStatus = [string]$package.Status
  installationLocation = [string]$package.InstallLocation
}
[Console]::Out.Write((ConvertTo-Json -InputObject $result -Compress))
`;

const authenticodeInspectionScript = String.raw`
$signature = Get-AuthenticodeSignature -LiteralPath $env:WALLTOUCH_TARGET_PATH -ErrorAction Stop
$subject = if ($null -eq $signature.SignerCertificate) { '' } else { [string]$signature.SignerCertificate.Subject }
$result = [pscustomobject]@{ status = [string]$signature.Status; signerSubject = $subject }
[Console]::Out.Write((ConvertTo-Json -InputObject $result -Compress))
`;

const chatGptInventoryScript = String.raw`
$results = @()
foreach ($name in @('OpenAI.Codex', 'OpenAI.ChatGPT-Desktop')) {
  $packages = @(Get-AppxPackage -Name $name -ErrorAction SilentlyContinue | Where-Object { $_.Name -ceq $name })
  foreach ($package in $packages) {
    $manifest = Get-AppxPackageManifest -Package $package -ErrorAction Stop
    $aumids = @($manifest.Package.Applications.Application | ForEach-Object {
      ([string]$package.PackageFamilyName) + '!' + ([string]$_.Id)
    })
    $results += [pscustomobject]@{
      packageName = [string]$package.Name
      family = [string]$package.PackageFamilyName
      publisher = [string]$package.Publisher
      signatureKind = [string]$package.SignatureKind
      signatureStatus = [string]$package.Status
      appUserModelIds = $aumids
    }
  }
}
[Console]::Out.Write((ConvertTo-Json -InputObject @($results) -Compress -Depth 4))
`;
