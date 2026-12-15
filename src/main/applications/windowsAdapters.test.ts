import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { createWindowsApplicationAdapters, type WindowsAdapterProcess } from "./windowsAdapters";

function setup() {
  const process = new EventEmitter() as EventEmitter & WindowsAdapterProcess;
  process.stdout = new EventEmitter();
  process.kill = vi.fn(() => true);
  let timeoutListener: (() => void) | undefined;
  const timers = {
    setTimeout: vi.fn((listener: () => void) => {
      timeoutListener = listener;
      return 17;
    }),
    clearTimeout: vi.fn()
  };
  const spawnProcess = vi.fn(() => process);
  const adapters = createWindowsApplicationAdapters({ spawnProcess, timers });
  return { adapters, process, spawnProcess, timers, fireTimeout: () => timeoutListener?.() };
}

describe("Windows application adapters", () => {
  it("terminates a stalled PowerShell evidence process with a closed timeout failure", async () => {
    const fixture = setup();

    const evidence = fixture.adapters.inspectAuthenticode("C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe");
    fixture.fireTimeout();

    await expect(evidence).rejects.toThrow("WINDOWS_EVIDENCE_TIMEOUT");
    expect(fixture.process.kill).toHaveBeenCalledTimes(1);
    expect(fixture.timers.setTimeout).toHaveBeenCalledTimes(1);
  });

  it("waits for stdio close before parsing the complete PowerShell JSON output", async () => {
    const fixture = setup();

    const evidence = fixture.adapters.inspectAuthenticode("C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe");
    fixture.process.emit("exit", 0);
    (fixture.process.stdout as EventEmitter).emit("data", "{\"status\":\"Valid\",");
    (fixture.process.stdout as EventEmitter).emit("data", "\"signerSubject\":\"CN=Microsoft Corporation\"}");
    fixture.process.emit("close", 0);

    await expect(evidence).resolves.toEqual({
      status: "Valid",
      signerSubject: "CN=Microsoft Corporation"
    });
  });

  it("accepts only independently measured Appx identity evidence for ChatGPT packages", async () => {
    const fixture = setup();

    const evidence = fixture.adapters.readInstalledChatGptPackages();
    (fixture.process.stdout as EventEmitter).emit("data", JSON.stringify([{
      packageName: "OpenAI.Codex",
      family: "OpenAI.Codex_2p2nqsd0c76g0",
      publisher: "CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B",
      signatureKind: "Store",
      signatureStatus: "Ok",
      appUserModelIds: ["OpenAI.Codex_2p2nqsd0c76g0!App"]
    }]));
    fixture.process.emit("close", 0);

    await expect(evidence).resolves.toEqual([{
      packageName: "OpenAI.Codex",
      family: "OpenAI.Codex_2p2nqsd0c76g0",
      publisher: "CN=50BDFD77-8903-4850-9FFE-6E8522F64D5B",
      signatureKind: "Store",
      signatureStatus: "Ok",
      appUserModelIds: ["OpenAI.Codex_2p2nqsd0c76g0!App"]
    }]);
  });

  it("terminates a stalled Explorer launch with a closed timeout failure", async () => {
    const fixture = setup();

    const launch = fixture.adapters.launchWindowsShell(
      "C:\\Windows\\explorer.exe",
      ["shell:AppsFolder\\OpenAI.Codex_2p2nqsd0c76g0!App"],
      { shell: false, windowsHide: false, stdio: "ignore" }
    );
    fixture.fireTimeout();

    await expect(launch).rejects.toThrow("WINDOWS_SHELL_LAUNCH_TIMEOUT");
    expect(fixture.process.kill).toHaveBeenCalledTimes(1);
    expect(fixture.timers.setTimeout).toHaveBeenCalledTimes(1);
  });
});
