import { createHash } from "node:crypto";
import type { EventEmitter } from "node:events";
import { win32 } from "node:path";
import type { TrafficLabAssetReader } from "./trafficLabServer";
import type { ResourceManifestFile } from "./provisioning/resourceManifest";

const powershellExecutable = "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
const readerTimeoutMilliseconds = 10_000;
const readerOutputOverheadBytes = 4096;
const maximumAssetBytes = 1024 * 1024;
const maximumBatchFiles = 64;
const maximumBatchBytes = 16 * 1024 * 1024;
const encodedReaderScript = Buffer.from(String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class WallTouchTrafficLabNativeFile {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern uint GetFinalPathNameByHandle(IntPtr handle, StringBuilder path, uint length, uint flags);
  [DllImport("kernel32.dll", SetLastError = true)]
  public static extern uint GetFileType(IntPtr handle);
}
'@

function Get-WallTouchFinalPath([Microsoft.Win32.SafeHandles.SafeFileHandle]$handle) {
  $buffer = New-Object System.Text.StringBuilder 32768
  $written = [WallTouchTrafficLabNativeFile]::GetFinalPathNameByHandle(
    $handle.DangerousGetHandle(), $buffer, [uint32]$buffer.Capacity, 0)
  if ($written -eq 0 -or $written -ge $buffer.Capacity) { throw 'final path unavailable' }
  return $buffer.ToString()
}

$root = [IO.Path]::GetFullPath($env:WALLTOUCH_TRAFFIC_ROOT)
function Read-WallTouchAsset([string]$relative, [int64]$expected) {
  if ($expected -lt 0 -or $expected -gt 1048576) { throw 'invalid byte bound' }
  $current = $root
  foreach ($segment in @($relative -split '/')) {
    if ([string]::IsNullOrEmpty($segment) -or $segment -eq '.' -or $segment -eq '..') { throw 'invalid relative path' }
    $matches = @([IO.Directory]::EnumerateFileSystemEntries($current) | Where-Object {
      [IO.Path]::GetFileName($_) -ceq $segment
    })
    if ($matches.Count -ne 1) { throw 'exact path unavailable' }
    if (([IO.File]::GetAttributes($matches[0]) -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'reparse path rejected' }
    $current = $matches[0]
  }

  $stream = [IO.FileStream]::new(
    $current,
    [IO.FileMode]::Open,
    [IO.FileAccess]::Read,
    [IO.FileShare]::Read,
    4096,
    [IO.FileOptions]::SequentialScan)
  try {
    if ([WallTouchTrafficLabNativeFile]::GetFileType($stream.SafeFileHandle.DangerousGetHandle()) -ne 1) {
      throw 'not a disk file'
    }
    $finalPath = Get-WallTouchFinalPath $stream.SafeFileHandle
    $length = [int64]$stream.Length
    if ($length -gt $expected) {
      $result = [pscustomobject]@{ status = 'oversize'; finalPath = $finalPath; length = $length; bytesBase64 = '' }
    } else {
      $buffer = New-Object byte[] ($expected + 1)
      $total = 0
      while ($total -lt $buffer.Length) {
        $read = $stream.Read($buffer, $total, $buffer.Length - $total)
        if ($read -eq 0) { break }
        $total += $read
      }
      if ($total -gt $expected) {
        $result = [pscustomobject]@{ status = 'oversize'; finalPath = $finalPath; length = $total; bytesBase64 = '' }
      } else {
        $bytes = if ($total -eq 0) { [byte[]]@() } else { [byte[]]$buffer[0..($total - 1)] }
        $result = [pscustomobject]@{
          status = 'ok'
          finalPath = $finalPath
          length = $total
          bytesBase64 = [Convert]::ToBase64String($bytes)
        }
      }
    }
    return $result
  } finally {
    $stream.Dispose()
  }
}
if ($env:WALLTOUCH_TRAFFIC_ASSETS) {
  $requests = ConvertFrom-Json $env:WALLTOUCH_TRAFFIC_ASSETS
  if ($requests.Count -lt 1 -or $requests.Count -gt 64) { throw 'invalid batch size' }
  $results = @(foreach ($request in $requests) { Read-WallTouchAsset $request.path $request.bytes })
  [Console]::Out.Write((ConvertTo-Json -InputObject $results -Compress -Depth 4))
} else {
  $result = Read-WallTouchAsset $env:WALLTOUCH_TRAFFIC_RELATIVE_PATH ([int64]::Parse($env:WALLTOUCH_TRAFFIC_EXPECTED_BYTES, [Globalization.CultureInfo]::InvariantCulture))
  [Console]::Out.Write((ConvertTo-Json -InputObject $result -Compress))
}
`, "utf16le").toString("base64");

export interface TrafficLabAssetReaderProcess {
  stdout: Pick<EventEmitter, "on"> | null;
  once: EventEmitter["once"];
  kill(): boolean;
}

export interface WindowsTrafficLabAssetReaderOptions {
  spawnProcess(executablePath: string, args: readonly string[], options: {
    shell: false;
    windowsHide: true;
    stdio: ["ignore", "pipe", "ignore"];
    env: NodeJS.ProcessEnv;
  }): TrafficLabAssetReaderProcess;
  timers: {
    setTimeout(listener: () => void, milliseconds: number): unknown;
    clearTimeout(handle: unknown): void;
  };
}

export function createWindowsTrafficLabAssetReader(
  options: WindowsTrafficLabAssetReaderOptions
): TrafficLabAssetReader {
  const read = (resourceRoot: string, manifestFiles: readonly ResourceManifestFile[], batch: boolean): Promise<readonly Buffer[]> => {
    if (manifestFiles.length === 0) return Promise.resolve([]);
    if (manifestFiles.length > maximumBatchFiles || manifestFiles.reduce((total, file) => total + file.bytes, 0) > maximumBatchBytes || manifestFiles.some((manifestFile) => (
      manifestFile.bytes < 0 ||
      manifestFile.bytes > maximumAssetBytes ||
      !Number.isSafeInteger(manifestFile.bytes) ||
      !isSafeTrafficLabPath(manifestFile.path)
    ))) return Promise.reject(new Error("TRAFFIC_LAB_ASSET_INVALID"));

    const root = win32.resolve(resourceRoot);
    const expectedPaths = manifestFiles.map((file) => win32.resolve(root, ...file.path.split("/")));
    if (expectedPaths.some((path) => !isPathWithin(root, path))) return Promise.reject(new Error("TRAFFIC_LAB_ASSET_INVALID"));

    let child: TrafficLabAssetReaderProcess;
    try {
      child = options.spawnProcess(
        powershellExecutable,
        ["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", encodedReaderScript],
        {
          shell: false,
          windowsHide: true,
          stdio: ["ignore", "pipe", "ignore"],
          env: {
            ...process.env,
            WALLTOUCH_TRAFFIC_ROOT: root,
            WALLTOUCH_TRAFFIC_RELATIVE_PATH: manifestFiles[0]!.path,
            WALLTOUCH_TRAFFIC_EXPECTED_BYTES: String(manifestFiles[0]!.bytes),
            WALLTOUCH_TRAFFIC_ASSETS: batch ? JSON.stringify(manifestFiles.map(({ path, bytes }) => ({ path, bytes }))) : ""
          }
        }
      );
    } catch {
      return Promise.reject(new Error("TRAFFIC_LAB_ASSET_UNAVAILABLE"));
    }

    return new Promise<readonly Buffer[]>((resolveBytes, rejectBytes) => {
      const chunks: Buffer[] = [];
      const outputLimit = manifestFiles.reduce((total, file) => total + Math.ceil(file.bytes / 3) * 4 + readerOutputOverheadBytes, 0);
      let outputBytes = 0;
      let settled = false;
      let timerHandle: unknown;
      const clearTimer = () => {
        if (timerHandle === undefined) return;
        try {
          options.timers.clearTimeout(timerHandle);
        } catch {
          // Cleanup cannot replace the closed reader result.
        }
      };
      const settle = (error?: Error, bytes?: readonly Buffer[]) => {
        if (settled) return;
        settled = true;
        clearTimer();
        if (error) rejectBytes(error);
        else resolveBytes(bytes!);
      };
      const terminate = (code: "TRAFFIC_LAB_ASSET_TIMEOUT" | "TRAFFIC_LAB_ASSET_INVALID") => {
        if (settled) return;
        try {
          child.kill();
        } catch {
          // The bounded failure remains authoritative.
        }
        settle(new Error(code));
      };
      child.stdout?.on("data", (chunk: unknown) => {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
        outputBytes += bytes.byteLength;
        if (outputBytes > outputLimit) {
          terminate("TRAFFIC_LAB_ASSET_INVALID");
          return;
        }
        chunks.push(bytes);
      });
      child.once("error", () => settle(new Error("TRAFFIC_LAB_ASSET_UNAVAILABLE")));
      child.once("close", (code) => {
        if (code !== 0) {
          settle(new Error("TRAFFIC_LAB_ASSET_UNAVAILABLE"));
          return;
        }
        try {
          const raw: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          const results = batch ? raw : [raw];
          if (!Array.isArray(results) || results.length !== manifestFiles.length) throw new Error("Invalid batch result");
          const verified: Buffer[] = [];
          for (const [index, value] of results.entries()) {
            const result = parseReaderResult(value);
            const manifestFile = manifestFiles[index]!;
            const expectedPath = expectedPaths[index]!;
            const finalPath = normalizeFinalPath(result.finalPath);
            if (!isPathWithin(root, finalPath) || finalPath.toLowerCase() !== expectedPath.toLowerCase()) {
              settle(new Error("TRAFFIC_LAB_ASSET_UNAVAILABLE"));
              return;
            }
            if (result.status === "oversize") {
              settle(new Error("TRAFFIC_LAB_ASSET_INTEGRITY"));
              return;
            }
            const bytes = Buffer.from(result.bytesBase64, "base64");
            if (
              bytes.toString("base64") !== result.bytesBase64 ||
              result.length !== bytes.byteLength ||
              bytes.byteLength !== manifestFile.bytes ||
              createHash("sha256").update(bytes).digest("hex") !== manifestFile.sha256
            ) {
              settle(new Error("TRAFFIC_LAB_ASSET_INTEGRITY"));
              return;
            }
            verified.push(bytes);
          }
          settle(undefined, verified);
        } catch {
          settle(new Error("TRAFFIC_LAB_ASSET_INVALID"));
        }
      });
      try {
        timerHandle = options.timers.setTimeout(
          () => terminate("TRAFFIC_LAB_ASSET_TIMEOUT"),
          readerTimeoutMilliseconds
        );
      } catch {
        terminate("TRAFFIC_LAB_ASSET_INVALID");
      }
    });
  };
  return {
    readVerifiedAsset: async (root, file) => (await read(root, [file], false))[0]!,
    readVerifiedAssets: (root, files) => read(root, files, true)
  };
}

interface ReaderResult {
  status: "ok" | "oversize";
  finalPath: string;
  length: number;
  bytesBase64: string;
}

function parseReaderResult(value: unknown): ReaderResult {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("invalid");
  const record = value as Record<string, unknown>;
  if (Object.keys(record).sort().join("\0") !== ["bytesBase64", "finalPath", "length", "status"].join("\0")) {
    throw new Error("invalid");
  }
  if (
    (record.status !== "ok" && record.status !== "oversize") ||
    typeof record.finalPath !== "string" ||
    record.finalPath.length === 0 ||
    record.finalPath.length > 32768 ||
    typeof record.length !== "number" ||
    !Number.isSafeInteger(record.length) ||
    record.length < 0 ||
    typeof record.bytesBase64 !== "string"
  ) throw new Error("invalid");
  return record as unknown as ReaderResult;
}

function normalizeFinalPath(path: string): string {
  if (path.startsWith("\\\\?\\UNC\\")) return win32.resolve(`\\\\${path.slice(8)}`);
  if (path.startsWith("\\\\?\\")) return win32.resolve(path.slice(4));
  return win32.resolve(path);
}

function isPathWithin(root: string, candidate: string): boolean {
  const relative = win32.relative(root, candidate);
  return Boolean(relative) && relative !== ".." && !relative.startsWith(`..${win32.sep}`) && !win32.isAbsolute(relative);
}

function isSafeTrafficLabPath(path: string): boolean {
  if (!path.startsWith("traffic-lab/app/") || path.includes("\\") || path.includes(":")) return false;
  return path.split("/").every((segment) => Boolean(segment) && segment !== "." && segment !== "..");
}
