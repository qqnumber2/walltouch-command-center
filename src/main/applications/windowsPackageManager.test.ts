import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import {
  WindowsPackageManager,
  type PackageInventoryEvidence,
  type WindowsPackageManagerOptions,
  type SpawnedProcess
} from "./windowsPackageManager";

const verifiedWingetPath = "C:\\Program Files\\WindowsApps\\Microsoft.DesktopAppInstaller_1.0.0.0_x64__8wekyb3d8bbwe\\winget.exe";

function packageEvidence(overrides: Partial<PackageInventoryEvidence> = {}): PackageInventoryEvidence {
  return {
    packageName: "Microsoft.DesktopAppInstaller",
    family: "Microsoft.DesktopAppInstaller_8wekyb3d8bbwe",
    publisher: "CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US",
    signatureKind: "Store",
    signatureStatus: "Ok",
    installationLocation: "C:\\Program Files\\WindowsApps\\Microsoft.DesktopAppInstaller_1.0.0.0_x64__8wekyb3d8bbwe",
    ...overrides
  };
}

class FakeProcess extends EventEmitter implements SpawnedProcess {
  readonly stdout = new EventEmitter();
  readonly stderr = new EventEmitter();
  readonly kill = vi.fn(() => true);
}

function setup(overrides: {
  evidence?: PackageInventoryEvidence | undefined;
  signature?: { status: string; signerSubject: string };
  process?: FakeProcess;
  onShutdown?: (listener: () => void) => () => void;
  setTimer?: (listener: () => void, milliseconds: number) => unknown;
  clearTimer?: (handle: unknown) => void;
} = {}) {
  const process = overrides.process ?? new FakeProcess();
  const spawnProcess = vi.fn<WindowsPackageManagerOptions["spawnProcess"]>(() => process);
  const packageInventory = {
    findPackage: vi.fn(async () => overrides.evidence === undefined ? packageEvidence() : overrides.evidence)
  };
  const authenticode = {
    inspect: vi.fn(async () => overrides.signature ?? {
      status: "Valid",
      signerSubject: "CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US"
    })
  };
  const manager = new WindowsPackageManager({
    packageInventory,
    authenticode,
    spawnProcess,
    timers: {
      setTimeout: overrides.setTimer ?? ((listener) => setTimeout(listener, 60_000)),
      clearTimeout: overrides.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
    },
    shutdown: { subscribe: overrides.onShutdown ?? (() => () => undefined) }
  });
  return { manager, process, spawnProcess, packageInventory, authenticode };
}

describe("WindowsPackageManager", () => {
  it("uses the verified App Installer executable and the exact code-owned ChatGPT command", async () => {
    const { manager, process, spawnProcess } = setup();
    const installing = manager.ensure("openai-chatgpt");
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(1));
    process.emit("exit", 0);

    await expect(installing).resolves.toEqual({ status: "installed", exitCode: 0 });
    expect(spawnProcess).toHaveBeenCalledWith(verifiedWingetPath, [
      "install", "--id", "9NT1R1C2HH7J", "--source", "msstore", "--exact",
      "--accept-package-agreements", "--accept-source-agreements", "--silent", "--disable-interactivity"
    ], { shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  });

  it("uses exact package matching for the code-owned Edge command", async () => {
    const { manager, process, spawnProcess } = setup();
    const installing = manager.ensure("microsoft-edge");
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(1));
    process.emit("exit", 0);
    await installing;

    expect(spawnProcess.mock.calls[0]?.[1]).toEqual([
      "install", "--id", "Microsoft.Edge", "--source", "winget", "--exact",
      "--accept-package-agreements", "--accept-source-agreements", "--silent", "--disable-interactivity"
    ]);
  });

  it.each([
    [{ family: "Microsoft.DesktopAppInstaller_attacker" }, "WINGET_PACKAGE_IDENTITY_INVALID"],
    [{ publisher: "CN=Not Microsoft" }, "WINGET_PUBLISHER_INVALID"],
    [{ signatureKind: "Developer" }, "WINGET_PACKAGE_SIGNATURE_INVALID"],
    [{ signatureStatus: "Tampered" }, "WINGET_PACKAGE_SIGNATURE_INVALID"]
  ] as const)("rejects untrusted App Installer inventory evidence %#", async (override, code) => {
    const { manager, spawnProcess } = setup({ evidence: packageEvidence(override) });
    await expect(manager.ensure("openai-chatgpt")).rejects.toMatchObject({ code });
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it("rejects a PATH-only or relative App Installer location", async () => {
    const { manager, spawnProcess } = setup({
      evidence: packageEvidence({ installationLocation: "." })
    });
    await expect(manager.ensure("microsoft-edge")).rejects.toMatchObject({ code: "WINGET_PATH_INVALID" });
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it("normalizes package inventory and Authenticode port failures to closed codes", async () => {
    const inventoryFailure = setup();
    inventoryFailure.packageInventory.findPackage.mockRejectedValueOnce(new Error("raw inventory failure"));
    await expect(inventoryFailure.manager.ensure("microsoft-edge")).rejects.toMatchObject({ code: "WINGET_NOT_INSTALLED" });

    const signatureFailure = setup();
    signatureFailure.authenticode.inspect.mockRejectedValueOnce(new Error("raw signature failure"));
    await expect(signatureFailure.manager.ensure("microsoft-edge")).rejects.toMatchObject({ code: "WINGET_AUTHENTICODE_INVALID" });
  });

  it.each([
    [{ status: "NotSigned", signerSubject: "CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US" }, "WINGET_AUTHENTICODE_INVALID"],
    [{ status: "Valid", signerSubject: "CN=Attacker" }, "WINGET_AUTHENTICODE_INVALID"]
  ])("rejects invalid winget Authenticode evidence %#", async (signature, code) => {
    const { manager, spawnProcess } = setup({ signature });
    await expect(manager.ensure("openai-chatgpt")).rejects.toMatchObject({ code });
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it("terminates an install after the ten-minute timeout", async () => {
    let timeout: (() => void) | undefined;
    const { manager, process } = setup({
      setTimer: (listener, milliseconds) => {
        expect(milliseconds).toBe(600_000);
        timeout = listener;
        return 1;
      }
    });
    const installing = manager.ensure("openai-chatgpt");
    await vi.waitFor(() => expect(timeout).toBeTypeOf("function"));
    timeout?.();

    await expect(installing).rejects.toMatchObject({ code: "WINGET_TIMEOUT" });
    expect(process.kill).toHaveBeenCalledTimes(1);
  });

  it("kills the spawned install when shutdown subscription setup throws", async () => {
    const { manager, process, spawnProcess } = setup({
      onShutdown: () => { throw new Error("subscribe failed"); }
    });

    await expect(manager.ensure("openai-chatgpt")).rejects.toMatchObject({ code: "WINGET_SPAWN_FAILED" });
    expect(spawnProcess).toHaveBeenCalledTimes(1);
    expect(process.kill).toHaveBeenCalledTimes(1);
  });

  it("kills the spawned install when timeout setup throws", async () => {
    const unsubscribe = vi.fn();
    const { manager, process, spawnProcess } = setup({
      onShutdown: () => unsubscribe,
      setTimer: () => { throw new Error("timer failed"); }
    });

    await expect(manager.ensure("microsoft-edge")).rejects.toMatchObject({ code: "WINGET_SPAWN_FAILED" });
    expect(spawnProcess).toHaveBeenCalledTimes(1);
    expect(process.kill).toHaveBeenCalledTimes(1);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("contains clearTimeout failures and preserves a successful exit result", async () => {
    const { manager, process, spawnProcess } = setup({
      setTimer: () => 123,
      clearTimer: () => { throw new Error("clear failed"); }
    });
    const installing = manager.ensure("microsoft-edge");
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(1));

    expect(() => process.emit("exit", 0)).not.toThrow();
    await expect(installing).resolves.toEqual({ status: "installed", exitCode: 0 });
  });

  it("contains shutdown unsubscribe failures and preserves a successful exit result", async () => {
    const { manager, process, spawnProcess } = setup({
      onShutdown: () => () => { throw new Error("unsubscribe failed"); },
      setTimer: () => 123,
      clearTimer: () => undefined
    });
    const installing = manager.ensure("openai-chatgpt");
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(1));

    expect(() => process.emit("exit", 0)).not.toThrow();
    await expect(installing).resolves.toEqual({ status: "installed", exitCode: 0 });
  });

  it("terminates an install when combined output exceeds 64 KiB", async () => {
    const { manager, process, spawnProcess } = setup();
    const installing = manager.ensure("openai-chatgpt");
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(1));
    process.stdout.emit("data", Buffer.alloc(40 * 1024));
    process.stderr.emit("data", Buffer.alloc(25 * 1024));

    await expect(installing).rejects.toMatchObject({ code: "WINGET_OUTPUT_LIMIT" });
    expect(process.kill).toHaveBeenCalledTimes(1);
  });

  it("normalizes nonzero exit and shutdown cancellation without returning command output", async () => {
    const nonzero = setup();
    const failed = nonzero.manager.ensure("microsoft-edge");
    await vi.waitFor(() => expect(nonzero.spawnProcess).toHaveBeenCalledTimes(1));
    nonzero.process.stdout.emit("data", "raw diagnostics");
    nonzero.process.emit("exit", 17);
    await expect(failed).rejects.toMatchObject({ code: "WINGET_EXIT_NONZERO" });

    let shutdown: (() => void) | undefined;
    const cancelled = setup({ onShutdown: (listener) => { shutdown = listener; return () => undefined; } });
    const installing = cancelled.manager.ensure("microsoft-edge");
    await vi.waitFor(() => expect(shutdown).toBeTypeOf("function"));
    shutdown?.();
    await expect(installing).rejects.toMatchObject({ code: "WINGET_SHUTDOWN" });
    expect(cancelled.process.kill).toHaveBeenCalledTimes(1);
  });

  it("exposes only one closed package id parameter and rejects runtime widening", async () => {
    const { manager, spawnProcess } = setup();
    expect(manager.ensure.length).toBe(1);
    await expect(manager.ensure(["install", "attacker-package"] as never)).rejects.toMatchObject({ code: "PACKAGE_ID_INVALID" });
    await expect(manager.ensure("unexpected-package" as never)).rejects.toMatchObject({ code: "PACKAGE_ID_INVALID" });
    expect(spawnProcess).not.toHaveBeenCalled();
  });
});
