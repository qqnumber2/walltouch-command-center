import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExternalEdgeProvider, ModuleId } from "../shared/contracts";
import { chatgptWebFallback } from "../shared/providers";
import type { ProviderTransitionResult } from "./providerTransitionCoordinator";

const spawnState = vi.hoisted(() => ({
  child: undefined as FakeEdgeChild | undefined,
  calls: 0,
  onCall: undefined as (() => void) | undefined
}));
const fileSystemState = vi.hoisted(() => ({
  accessCalls: 0,
  mkdirCalls: 0,
  accessImplementation: () => Promise.resolve(),
  mkdirImplementation: () => Promise.resolve()
}));

class FakeEdgeChild extends EventEmitter {
  exitCode: number | null = null;
  killed = false;
  emitErrorOnListen = false;
  emitSpawnOnListen = false;
  kill = vi.fn(() => { this.killed = true; return true; });
  unref = vi.fn();

  override once(event: string, listener: (...args: unknown[]) => void): this {
    super.once(event, listener);
    if (event === "error" && this.emitErrorOnListen) queueMicrotask(() => this.emit("error", new Error("spawn failed")));
    if (event === "spawn" && this.emitSpawnOnListen) queueMicrotask(() => this.emit("spawn"));
    return this;
  }
}

vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  const fakeSpawn = vi.fn(() => {
    spawnState.calls += 1;
    const onCall = spawnState.onCall;
    spawnState.onCall = undefined;
    onCall?.();
    return spawnState.child;
  });
  return { ...actual, default: { ...actual, spawn: fakeSpawn }, spawn: fakeSpawn };
});
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  const access = vi.fn(() => {
    fileSystemState.accessCalls += 1;
    return fileSystemState.accessImplementation();
  });
  const mkdir = vi.fn(() => {
    fileSystemState.mkdirCalls += 1;
    return fileSystemState.mkdirImplementation();
  });
  return { ...actual, default: { ...actual, access, mkdir }, access, mkdir };
});
vi.mock("electron", () => ({
  app: { getPath: () => "C:/WallTouch" },
  screen: { getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1080 } }) }
}));

import { EdgeLauncher, type EdgeLauncherOptions } from "./edge";
import { ProviderTransitionCoordinator } from "./providerTransitionCoordinator";

type CancellationKind = "renderer-loss" | "supersession";

interface RaceHarness {
  launcher: EdgeLauncher;
  coordinator: ProviderTransitionCoordinator;
  transition: Promise<ProviderTransitionResult>;
  commit: ReturnType<typeof vi.fn>;
  cleanup: ReturnType<typeof vi.fn>;
  shell: { visible: boolean; shielded: boolean; activeModule: ModuleId; private: boolean };
}

function deferred(): { promise: Promise<void>; resolve(): void } {
  let resolve!: () => void;
  return { promise: new Promise<void>((next) => { resolve = next; }), resolve };
}

function createVerifiedLauncher(options: EdgeLauncherOptions = {}): EdgeLauncher {
  return new EdgeLauncher({ verifyEdge: async () => true, ...options });
}

function createRaceHarness(): RaceHarness {
  const provider = chatgptWebFallback;
  const launcher = createVerifiedLauncher();
  const shell = { visible: true, shielded: false, activeModule: "today" as ModuleId, private: false };
  const commit = vi.fn(() => {
    shell.visible = false;
    shell.activeModule = "chatgpt";
    shell.private = true;
  });
  const cleanup = vi.fn((moduleId: ModuleId) => {
    launcher.terminate(moduleId);
    shell.shielded = true;
  });
  const coordinator = new ProviderTransitionCoordinator({
    sendPrepare: vi.fn(),
    setTimer: () => 1,
    clearTimer: vi.fn(),
    onExecutingInvalidated: (message) => cleanup(message.moduleId)
  });
  const transition = coordinator.run(
    { kind: "provider-launch", moduleId: "chatgpt", private: true },
    async (signal: AbortSignal) => { await launcher.launch(provider, 100, signal); },
    commit
  );
  return { launcher, coordinator, transition, commit, cleanup, shell };
}

function cancelHarness(harness: RaceHarness, kind: CancellationKind): Promise<ProviderTransitionResult> | undefined {
  if (kind === "renderer-loss") {
    harness.coordinator.rendererLost();
    return undefined;
  }
  return harness.coordinator.run(
    { kind: "provider-return", moduleId: "today", private: false },
    vi.fn()
  );
}

async function settleReplacement(harness: RaceHarness, replacement: Promise<ProviderTransitionResult> | undefined): Promise<void> {
  if (!replacement) return;
  harness.coordinator.rendererLost();
  await replacement;
}

async function settleDeferredWork(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 10));
}

function injectedLauncher(process: FakeEdgeChild, overrides: EdgeLauncherOptions = {}): {
  launcher: EdgeLauncher;
  spawnProcess: ReturnType<typeof vi.fn>;
} {
  const spawnProcess = vi.fn(() => process as unknown as ChildProcess);
  return {
    launcher: createVerifiedLauncher({
      findEdge: async () => "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      getUserDataPath: () => "C:\\WallTouch",
      getPrimaryWorkArea: () => ({ x: 0, y: 0, width: 1440, height: 2560 }),
      makeDirectory: async () => undefined,
      spawnProcess,
      ...overrides
    }),
    spawnProcess
  };
}

const photosProvider = {
  id: "photos",
  label: "Google Photos",
  private: true,
  launchMode: "externalEdge",
  url: "https://photos.google.com/"
} as const satisfies ExternalEdgeProvider;

describe("external Edge launch acknowledgement", () => {
  beforeEach(() => {
    spawnState.child = undefined;
    spawnState.onCall = undefined;
    fileSystemState.accessImplementation = () => Promise.resolve();
    fileSystemState.mkdirImplementation = () => Promise.resolve();
  });
  it("rejects retired Calendar and Tasks external launch identities before browser resolution", async () => {
    // Catches a restored generic provider path that can open Calendar/Tasks outside their native routes.
    const launcher = createVerifiedLauncher();
    const retiredCalendarProvider = {
      id: "calendar",
      label: "Google Calendar",
      private: true,
      launchMode: "externalEdge",
      url: "https://calendar.google.com/"
    } as const satisfies ExternalEdgeProvider;
    const retiredTasksProvider = {
      id: "tasks",
      label: "Google Tasks",
      private: true,
      launchMode: "externalEdge",
      url: "https://tasks.google.com/"
    } as const satisfies ExternalEdgeProvider;
    await expect(launcher.launch(retiredCalendarProvider, 100)).rejects.toThrow("EDGE_PROVIDER_RETIRED");
    await expect(launcher.launch(retiredTasksProvider, 100)).rejects.toThrow("EDGE_PROVIDER_RETIRED");
  });
  it("rejects an error emitted before spawn and does not treat the provider as active", async () => {
    const provider = chatgptWebFallback;
    const failed = new FakeEdgeChild();
    failed.emitErrorOnListen = true;
    spawnState.child = failed;
    const launcher = createVerifiedLauncher();
    const launch = launcher.launch(provider, 100);
    await expect(launch).rejects.toThrow("spawn failed");

    const replacement = new FakeEdgeChild();
    replacement.emitSpawnOnListen = true;
    spawnState.child = replacement;
    const retry = launcher.launch(provider, 100);
    await expect(retry).resolves.toEqual({ providerId: "chatgpt", profileKind: "dedicated" });
  });

  it("tracks and terminates a child before spawn and rejects a later spawn event", async () => {
    const provider = chatgptWebFallback;
    const pending = new FakeEdgeChild();
    spawnState.child = pending;
    const launcher = createVerifiedLauncher();
    const callsBeforeLaunch = spawnState.calls;
    const launch = launcher.launch(provider, 100);
    await vi.waitFor(() => expect(spawnState.calls).toBe(callsBeforeLaunch + 1));

    expect(launcher.terminate("chatgpt")).toBe(true);
    expect(pending.kill).toHaveBeenCalledTimes(1);
    pending.emit("spawn");
    await expect(launch).rejects.toThrow("cancelled");
  });

  it("rejects when abort follows spawn acknowledgement before launch continuation", async () => {
    const provider = chatgptWebFallback;
    const pending = new FakeEdgeChild();
    spawnState.child = pending;
    const launcher = createVerifiedLauncher();
    const controller = new AbortController();
    const callsBeforeLaunch = spawnState.calls;
    const launch = launcher.launch(provider, 100, controller.signal);
    await vi.waitFor(() => expect(spawnState.calls).toBe(callsBeforeLaunch + 1));
    pending.once("spawn", () => controller.abort());

    pending.emit("spawn");
    await expect(launch).rejects.toMatchObject({ name: "AbortError" });
    expect(pending.kill).toHaveBeenCalledTimes(1);
    expect(launcher.terminate("chatgpt")).toBe(false);
  });

  it("keeps provider state uncommitted and shields the shell when renderer loss precedes spawn", async () => {
    const provider = chatgptWebFallback;
    const pending = new FakeEdgeChild();
    spawnState.child = pending;
    const launcher = createVerifiedLauncher();
    const shell = { visible: true, shielded: false, activeModule: "today" };
    const commit = vi.fn(() => {
      shell.visible = false;
      shell.activeModule = "chatgpt";
    });
    const coordinator = new ProviderTransitionCoordinator({
      sendPrepare: vi.fn(),
      setTimer: () => 1,
      clearTimer: vi.fn(),
      onExecutingInvalidated: (message) => {
        launcher.terminate(message.moduleId);
        shell.shielded = true;
      }
    });
    const callsBeforeLaunch = spawnState.calls;
    const transition = coordinator.run(
      { kind: "provider-launch", moduleId: "chatgpt", private: true },
      async () => { await launcher.launch(provider, 100); },
      commit
    );
    expect(coordinator.acknowledge({ generation: 1 })).toBe(true);
    await vi.waitFor(() => expect(spawnState.calls).toBe(callsBeforeLaunch + 1));

    coordinator.rendererLost();
    await expect(transition).resolves.toEqual({ generation: 1, status: "cancelled", reason: "renderer-loss" });
    expect(pending.kill).toHaveBeenCalledTimes(1);
    pending.emit("spawn");
    await Promise.resolve();
    await Promise.resolve();

    expect(commit).not.toHaveBeenCalled();
    expect(shell).toEqual({ visible: true, shielded: true, activeModule: "today" });
  });

  describe.each(["renderer-loss", "supersession"] as const)("%s cancellation authority", (kind) => {
    it("prevents a child after cancellation while executable discovery is unresolved", async () => {
      const discovery = deferred();
      fileSystemState.accessImplementation = () => discovery.promise;
      const pending = new FakeEdgeChild();
      spawnState.child = pending;
      const harness = createRaceHarness();
      const spawnCalls = spawnState.calls;
      const accessCalls = fileSystemState.accessCalls;
      expect(harness.coordinator.acknowledge({ generation: 1 })).toBe(true);
      await vi.waitFor(() => expect(fileSystemState.accessCalls).toBe(accessCalls + 1));

      const replacement = cancelHarness(harness, kind);
      discovery.resolve();
      await expect(harness.transition).resolves.toMatchObject({ status: "cancelled", reason: kind === "renderer-loss" ? "renderer-loss" : "superseded" });
      await settleDeferredWork();

      expect(spawnState.calls).toBe(spawnCalls);
      expect(harness.commit).not.toHaveBeenCalled();
      expect(harness.cleanup).toHaveBeenCalledTimes(1);
      expect(harness.shell).toEqual({ visible: true, shielded: true, activeModule: "today", private: false });
      await settleReplacement(harness, replacement);
    });

    it("prevents a child after cancellation while profile setup is unresolved", async () => {
      const setup = deferred();
      fileSystemState.mkdirImplementation = () => setup.promise;
      const pending = new FakeEdgeChild();
      spawnState.child = pending;
      const harness = createRaceHarness();
      const spawnCalls = spawnState.calls;
      const mkdirCalls = fileSystemState.mkdirCalls;
      expect(harness.coordinator.acknowledge({ generation: 1 })).toBe(true);
      await vi.waitFor(() => expect(fileSystemState.mkdirCalls).toBe(mkdirCalls + 1));

      const replacement = cancelHarness(harness, kind);
      setup.resolve();
      await expect(harness.transition).resolves.toMatchObject({ status: "cancelled", reason: kind === "renderer-loss" ? "renderer-loss" : "superseded" });
      await settleDeferredWork();

      expect(spawnState.calls).toBe(spawnCalls);
      expect(harness.commit).not.toHaveBeenCalled();
      expect(harness.cleanup).toHaveBeenCalledTimes(1);
      expect(harness.shell).toEqual({ visible: true, shielded: true, activeModule: "today", private: false });
      await settleReplacement(harness, replacement);
    });

    it("kills and rejects a child when cancellation wins the final check and spawn race", async () => {
      const pending = new FakeEdgeChild();
      spawnState.child = pending;
      const harness = createRaceHarness();
      let replacement: Promise<ProviderTransitionResult> | undefined;
      spawnState.onCall = () => { replacement = cancelHarness(harness, kind); };
      const spawnCalls = spawnState.calls;
      expect(harness.coordinator.acknowledge({ generation: 1 })).toBe(true);
      await vi.waitFor(() => expect(spawnState.calls).toBe(spawnCalls + 1));
      pending.emit("spawn");
      await expect(harness.transition).resolves.toMatchObject({ status: "cancelled", reason: kind === "renderer-loss" ? "renderer-loss" : "superseded" });
      await settleDeferredWork();

      expect(pending.kill).toHaveBeenCalledTimes(1);
      expect(() => pending.emit("error", new Error("aborted before spawn"))).not.toThrow();
      expect(harness.launcher.terminate("chatgpt")).toBe(false);
      expect(harness.commit).not.toHaveBeenCalled();
      expect(harness.cleanup).toHaveBeenCalledTimes(1);
      expect(harness.shell).toEqual({ visible: true, shielded: true, activeModule: "today", private: false });
      await settleReplacement(harness, replacement);
    });
  });
});

describe("installer-owned Edge launch routes", () => {
  it("keeps a live provider tracked when the first termination signal is rejected", async () => {
    const process = new FakeEdgeChild();
    process.kill.mockReturnValueOnce(false);
    const { launcher, spawnProcess } = injectedLauncher(process);
    const launching = launcher.launch(photosProvider, 112);
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(1));
    process.emit("spawn");
    await launching;

    expect(launcher.terminate("photos")).toBe(false);
    expect(launcher.terminate("photos")).toBe(true);
    expect(process.kill).toHaveBeenCalledTimes(2);
  });

  it("terminates only the previous owned provider when a replacement activates", async () => {
    const calendar = new FakeEdgeChild();
    const chatgpt = new FakeEdgeChild();
    const spawnProcess = vi.fn()
      .mockReturnValueOnce(calendar as unknown as ChildProcess)
      .mockReturnValueOnce(chatgpt as unknown as ChildProcess);
    const launcher = createVerifiedLauncher({
      findEdge: async () => "C:\\Edge\\msedge.exe",
      getUserDataPath: () => "C:\\WallTouch",
      getPrimaryWorkArea: () => ({ x: 0, y: 0, width: 1440, height: 2560 }),
      makeDirectory: async () => undefined,
      spawnProcess
    });
    const launches = [
      launcher.launch(photosProvider, 112),
      launcher.launch(chatgptWebFallback, 112)
    ];
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(2));
    calendar.emit("spawn");
    chatgpt.emit("spawn");
    await Promise.all(launches);

    expect(launcher.terminatePrevious("photos", "chatgpt")).toBe(true);
    expect(calendar.kill).toHaveBeenCalledTimes(1);
    expect(chatgpt.kill).not.toHaveBeenCalled();
    expect(launcher.terminatePrevious("chatgpt", "chatgpt")).toBe(true);
    expect(chatgpt.kill).not.toHaveBeenCalled();
  });

  it("notifies the shell when a live provider exits unexpectedly", async () => {
    const process = new FakeEdgeChild();
    const onProcessExit = vi.fn();
    const { launcher, spawnProcess } = injectedLauncher(process, { onProcessExit });
    const launching = launcher.launch(photosProvider, 112);
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(1));
    process.emit("spawn");
    await launching;

    process.exitCode = 0;
    process.emit("exit", 0);

    expect(onProcessExit).toHaveBeenCalledWith("photos");
  });

  it("leaves every acknowledged browser window open when WallTouch shuts down", async () => {
    const calendar = new FakeEdgeChild();
    const robinhood = new FakeEdgeChild();
    const pokemon = new FakeEdgeChild();
    const neutralBrowser = new FakeEdgeChild();
    const spawnProcess = vi.fn()
      .mockReturnValueOnce(calendar as unknown as ChildProcess)
      .mockReturnValueOnce(robinhood as unknown as ChildProcess)
      .mockReturnValueOnce(pokemon as unknown as ChildProcess)
      .mockReturnValueOnce(neutralBrowser as unknown as ChildProcess);
    const launcher = createVerifiedLauncher({
      findEdge: async () => "C:\\Edge\\msedge.exe",
      getUserDataPath: () => "C:\\WallTouch",
      getPrimaryWorkArea: () => ({ x: 0, y: 0, width: 1440, height: 2560 }),
      makeDirectory: async () => undefined,
      spawnProcess
    });

    const launches = [
      launcher.launch(photosProvider, 112),
      launcher.launch({ ...photosProvider, id: "robinhood", label: "Robinhood", url: "https://robinhood.com/" }, 112),
      launcher.launchLocalApp("pokemonGuide", "http://127.0.0.1:43210/", 112),
      launcher.launchBrowser(112)
    ];
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(4));
    calendar.emit("spawn");
    robinhood.emit("spawn");
    pokemon.emit("spawn");
    neutralBrowser.emit("spawn");
    await Promise.all(launches);

    launcher.dispose();
    expect(calendar.kill).not.toHaveBeenCalled();
    expect(robinhood.kill).not.toHaveBeenCalled();
    expect(pokemon.kill).not.toHaveBeenCalled();
    expect(neutralBrowser.kill).not.toHaveBeenCalled();
    for (const child of [calendar, robinhood, pokemon, neutralBrowser]) expect(child.unref).toHaveBeenCalledOnce();
    launcher.dispose();
    expect(calendar.unref).toHaveBeenCalledOnce();
  });

  it("rejects new launches after shutdown without opening a browser", async () => {
    const { launcher, spawnProcess } = injectedLauncher(new FakeEdgeChild());
    launcher.dispose();
    await expect(launcher.launchBrowser(112)).rejects.toMatchObject({ name: "AbortError" });
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it("cancels a launch waiting for executable verification during shutdown", async () => {
    const verification = deferred();
    const verifyEdge = vi.fn(async () => { await verification.promise; return true; });
    const { launcher, spawnProcess } = injectedLauncher(new FakeEdgeChild(), { verifyEdge });
    const launching = launcher.launchBrowser(112);
    const rejected = expect(launching).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(verifyEdge).toHaveBeenCalledOnce());
    launcher.dispose();
    verification.resolve();
    await rejected;
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it("cancels an unacknowledged child during shutdown", async () => {
    const child = new FakeEdgeChild();
    const { launcher, spawnProcess } = injectedLauncher(child);
    const launching = launcher.launchBrowser(112);
    const rejected = expect(launching).rejects.toThrow(/cancelled/);
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledOnce());
    launcher.dispose();
    child.emit("spawn");
    await rejected;
    expect(child.kill).toHaveBeenCalledOnce();
    expect(child.unref).not.toHaveBeenCalled();
  });

  it("preserves an acknowledged window if shutdown races its receipt continuation", async () => {
    const child = new FakeEdgeChild();
    const onProcessExit = vi.fn();
    const { launcher, spawnProcess } = injectedLauncher(child, { onProcessExit });
    const launching = launcher.launchBrowser(112);
    const rejected = expect(launching).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledOnce());
    child.emit("spawn");
    launcher.dispose();
    await rejected;
    expect(child.kill).not.toHaveBeenCalled();
    expect(child.unref).toHaveBeenCalledOnce();
    child.emit("exit", 0);
    expect(onProcessExit).not.toHaveBeenCalled();
  });

  it("accepts only the fixed Traffic Lab origin and revalidates the Edge publisher immediately before spawn", async () => {
    const process = new FakeEdgeChild();
    process.emitSpawnOnListen = true;
    const calls: string[] = [];
    const { launcher, spawnProcess } = injectedLauncher(process, {
      officialApplications: {
        verifyEdgeForLaunch: vi.fn(async () => { calls.push("verify"); return true; })
      },
      makeDirectory: vi.fn(async () => { calls.push("mkdir"); })
    });

    await expect(launcher.launchLocalApp("trafficResearchLab", "http://127.0.0.1:47831/", 112)).resolves.toEqual({
      providerId: "trafficResearchLab",
      profileKind: "dedicated"
    });
    expect(calls).toEqual(["verify", "mkdir", "verify"]);
    expect(spawnProcess.mock.calls[0]?.[1]).toContain("--app=http://127.0.0.1:47831/");
    expect(spawnProcess.mock.calls[0]?.[1]).toContain("--user-data-dir=C:\\WallTouch\\edge-profiles\\trafficResearchLab");

    for (const value of [
      "http://localhost:47831/",
      "http://127.0.0.1:47831",
      "http://127.0.0.1:47831/index.html",
      "http://127.0.0.1:47832/",
      "https://127.0.0.1:47831/"
    ]) {
      await expect(createVerifiedLauncher().launchLocalApp("trafficResearchLab", value, 112))
        .rejects.toThrow("EDGE_LOCAL_APP_URL_INVALID");
    }
    await expect(createVerifiedLauncher().launchLocalApp("other" as never, "http://127.0.0.1:47831/", 112))
      .rejects.toThrow("EDGE_LOCAL_APP_ID_INVALID");
  });

  it("accepts only an exact numeric-port 127.0.0.1 root for the Pokemon guide", async () => {
    const process = new FakeEdgeChild();
    process.emitSpawnOnListen = true;
    const { launcher, spawnProcess } = injectedLauncher(process);
    const pokemonUrl = "http://127.0.0.1:43210/";

    await expect(launcher.launchLocalApp("pokemonGuide", pokemonUrl, 112)).resolves.toEqual({
      providerId: "pokemonGuide",
      profileKind: "dedicated"
    });
    expect(spawnProcess.mock.calls[0]?.[1]).toContain(`--app=${pokemonUrl}`);
    expect(spawnProcess.mock.calls[0]?.[1]).toContain("--user-data-dir=C:\\WallTouch\\edge-profiles\\pokemonGuide");

    for (const value of [
      "http://localhost:43210/",
      "https://127.0.0.1:43210/",
      "http://user:secret@127.0.0.1:43210/",
      "http://127.0.0.1:43210/?guide=1",
      "http://127.0.0.1:43210/#team",
      "http://127.0.0.1:43210/index.html",
      "http://127.0.0.1/",
      "http://127.0.0.1:0/",
      "http://127.0.0.1:65536/"
    ]) {
      await expect(createVerifiedLauncher().launchLocalApp("pokemonGuide", value, 112))
        .rejects.toThrow("EDGE_LOCAL_APP_URL_INVALID");
    }
  });

  it("launches a neutral browser without accepting or emitting a renderer URL", async () => {
    const process = new FakeEdgeChild();
    process.emitSpawnOnListen = true;
    const { launcher, spawnProcess } = injectedLauncher(process);

    await expect(launcher.launchBrowser(112)).resolves.toEqual({ providerId: "edge", profileKind: "dedicated" });
    const args = spawnProcess.mock.calls[0]?.[1] as string[];
    expect(args).toContain("--new-window");
    expect(args).toContain("--user-data-dir=C:\\WallTouch\\edge-profiles\\edge");
    expect(args.some((argument) => argument.startsWith("--app="))).toBe(false);
    expect(args.some((argument) => /^https?:/i.test(argument))).toBe(false);
  });

  it("fails closed when the selected Edge executable is not publisher verified", async () => {
    const process = new FakeEdgeChild();
    const verifyEdgeForLaunch = vi.fn(async () => false);
    const makeDirectory = vi.fn(async () => undefined);
    const { launcher, spawnProcess } = injectedLauncher(process, {
      verifyEdge: undefined,
      officialApplications: { verifyEdgeForLaunch },
      makeDirectory
    });

    await expect(launcher.launch(photosProvider, 112)).rejects.toThrow("EDGE_PUBLISHER_INVALID");
    expect(verifyEdgeForLaunch).toHaveBeenCalledWith("C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe");
    expect(makeDirectory).not.toHaveBeenCalled();
    expect(spawnProcess).not.toHaveBeenCalled();
  });

  it("shares one pending canonical launch and rejects reuse of the id for another route", async () => {
    const process = new FakeEdgeChild();
    const { launcher, spawnProcess } = injectedLauncher(process);
    const first = launcher.launch(photosProvider, 112);
    const second = launcher.launch({ ...photosProvider }, 112);
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(1));

    process.emit("spawn");
    await expect(Promise.all([first, second])).resolves.toEqual([
      { providerId: "photos", profileKind: "dedicated" },
      { providerId: "photos", profileKind: "dedicated" }
    ]);
    await expect(launcher.launch({ ...photosProvider, url: "https://photos.google.com/library" }, 112))
      .rejects.toThrow("EDGE_PROVIDER_CONFLICT");
  });

  it("does not let an obsolete process exit remove its live replacement", async () => {
    const oldProcess = new FakeEdgeChild();
    const liveProcess = new FakeEdgeChild();
    const unexpectedThird = new FakeEdgeChild();
    const spawnProcess = vi.fn()
      .mockReturnValueOnce(oldProcess as unknown as ChildProcess)
      .mockReturnValueOnce(liveProcess as unknown as ChildProcess)
      .mockReturnValueOnce(unexpectedThird as unknown as ChildProcess);
    const launcher = createVerifiedLauncher({
      findEdge: async () => "C:\\Edge\\msedge.exe",
      getUserDataPath: () => "C:\\WallTouch",
      getPrimaryWorkArea: () => ({ x: 0, y: 0, width: 1440, height: 2560 }),
      makeDirectory: async () => undefined,
      spawnProcess
    });

    const first = launcher.launch(photosProvider, 112);
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(1));
    oldProcess.emit("spawn");
    await first;
    oldProcess.killed = true;
    const second = launcher.launch(photosProvider, 112);
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(2));
    liveProcess.emit("spawn");
    await second;
    oldProcess.emit("exit", 0);

    await expect(launcher.launch(photosProvider, 112)).resolves.toEqual({ providerId: "photos", profileKind: "dedicated" });
    expect(spawnProcess).toHaveBeenCalledTimes(2);
  });

  it("maps Traffic Lab module cancellation to its local Edge process", async () => {
    const process = new FakeEdgeChild();
    const { launcher, spawnProcess } = injectedLauncher(process);
    const launching = launcher.launchLocalApp("trafficResearchLab", "http://127.0.0.1:47831/", 112);
    await vi.waitFor(() => expect(spawnProcess).toHaveBeenCalledTimes(1));

    expect(launcher.terminate("trafficLab")).toBe(true);
    expect(process.kill).toHaveBeenCalledTimes(1);
    process.emit("spawn");
    await expect(launching).rejects.toThrow("cancelled");
  });

  it.each(["initial", "immediate"] as const)("honors cancellation during the %s publisher verification", async (phase) => {
    const process = new FakeEdgeChild();
    const verification = deferred();
    let verificationCalls = 0;
    const verifyEdgeForLaunch = vi.fn(async () => {
      verificationCalls += 1;
      if ((phase === "initial" && verificationCalls === 1) || (phase === "immediate" && verificationCalls === 2)) {
        await verification.promise;
      }
      return true;
    });
    const { launcher, spawnProcess } = injectedLauncher(process, {
      officialApplications: { verifyEdgeForLaunch }
    });
    const controller = new AbortController();
    const launching = launcher.launch(photosProvider, 112, controller.signal);
    await vi.waitFor(() => expect(verificationCalls).toBe(phase === "initial" ? 1 : 2));

    controller.abort();
    verification.resolve();

    await expect(launching).rejects.toMatchObject({ name: "AbortError" });
    expect(spawnProcess).not.toHaveBeenCalled();
  });
});
