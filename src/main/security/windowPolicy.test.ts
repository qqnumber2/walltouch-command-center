import { join } from "node:path";
import type { BrowserWindowConstructorOptions, WebContents } from "electron";
import { vi } from "vitest";
import { buildProviders } from "../../shared/providers";
import {
  createRemoteWindowOptions,
  createShellWindowIconOptions,
  createTrustedWindow,
  createTrustedWindowOptions,
  remoteAdapterIds,
  type RemoteAdapterId
} from "./windowPolicy";

describe("trusted Electron window policy", () => {
  it("uses the approved app icon only for an unpackaged local shell window", () => {
    expect(createShellWindowIconOptions("C:\\WallTouch", false)).toEqual({
      icon: "C:\\WallTouch\\build\\icon.png"
    });
    expect(createShellWindowIconOptions("C:\\WallTouch", true)).toEqual({});
  });

  it("builds the exact sandboxed shell and dock preferences with only their code-owned preload", () => {
    const preloadDirectory = join("C:\\", "WallTouch", "out", "preload");

    expect(createTrustedWindowOptions("shell", { preloadDirectory, devTools: false })).toEqual({
      preload: join(preloadDirectory, "shell.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      devTools: false,
      backgroundThrottling: false
    });
    expect(createTrustedWindowOptions("dock", { preloadDirectory, devTools: true })).toEqual({
      preload: join(preloadDirectory, "dock.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      devTools: true,
      backgroundThrottling: true
    });

    expect(() =>
      createTrustedWindowOptions("../remote" as "shell", { preloadDirectory, devTools: false })
    ).toThrow("Unknown trusted window role");
  });

  it("builds the hidden audio host with only its code-owned preload and no remote capability", () => {
    const preloadDirectory = join("C:\\", "WallTouch", "out", "preload");
    expect(createTrustedWindowOptions("audio", { preloadDirectory, devTools: false })).toEqual({
      preload: join(preloadDirectory, "audio.cjs"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      devTools: false,
      backgroundThrottling: true
    });
  });

  it("selects the qualification preload only for the trusted shell", () => {
    const preloadDirectory = join("C:\\", "WallTouch", "dist-qualification", "preload");
    expect(createTrustedWindowOptions("shell", { preloadDirectory, devTools: false, shellPreload: "qualification" }).preload)
      .toBe(join(preloadDirectory, "qualification.cjs"));
    expect(() => createTrustedWindowOptions("dock", { preloadDirectory, devTools: false, shellPreload: "qualification" }))
      .toThrow(/shell/i);
    expect(() => createTrustedWindowOptions("audio", { preloadDirectory, devTools: false, shellPreload: "qualification" }))
      .toThrow(/shell/i);
  });

  it("isolates each closed remote adapter in a unique persistent sandbox without a preload", () => {
    expect(remoteAdapterIds).toEqual([
      "outlook-calendar",
      "microsoft-todo",
      "todoist",
      "chatgpt",
      "pokemon"
    ]);

    const partitions = remoteAdapterIds.map((adapterId) => {
      const preferences = createRemoteWindowOptions(adapterId);
      expect(preferences).toEqual({
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        webviewTag: false,
        devTools: false,
        partition: `persist:walltouch-remote:${adapterId}`
      });
      expect(preferences).not.toHaveProperty("preload");
      expect(preferences).not.toHaveProperty("session");
      expect(preferences).not.toHaveProperty("additionalArguments");
      return preferences.partition;
    });

    expect(new Set(partitions).size).toBe(remoteAdapterIds.length);
    for (const invalidId of [
      "robinhood",
      "https://chatgpt.com/",
      "..\\chatgpt",
      "msedge.exe",
      "--disable-web-security",
      "pokemon#fragment"
    ]) {
      expect(() => createRemoteWindowOptions(invalidId as RemoteAdapterId)).toThrow("Unknown remote adapter");
    }
  });

  it("keeps the audited Edge providers external while declaring explicit desktop and embedded-local exceptions", () => {
    const providers = buildProviders();
    expect(providers).not.toHaveLength(0);
    expect(providers.find(({ id }) => id === "chatgpt")).toEqual({
      id: "chatgpt",
      label: "ChatGPT",
      private: true,
      launchMode: "desktopApplication",
      applicationId: "chatgptDesktop"
    });
    expect(providers.find(({ id }) => id === "trafficLab")).toEqual({
      id: "trafficLab",
      label: "Traffic Research Lab",
      private: false,
      launchMode: "embeddedLocal"
    });
    expect(providers.find(({ id }) => id === "pokemon")).toEqual({
      id: "pokemon",
      label: "Pokemon Guide",
      private: false,
      launchMode: "embeddedLocal"
    });
    expect(providers.filter(({ id }) => !["chatgpt", "trafficLab", "pokemon"].includes(id)).every(({ launchMode }) => launchMode === "externalEdge")).toBe(true);
  });

  it.each(["shell", "dock", "audio"] as const)("behaviorally wires the audited %s options and trusted navigation policy", (role) => {
    const preloadDirectory = join("C:\\", "WallTouch", "out", "preload");
    const contents = {} as WebContents;
    const trustedWindow = { webContents: contents };
    const createWindow = vi.fn<(options: BrowserWindowConstructorOptions) => typeof trustedWindow>(() => trustedWindow);
    const installPolicy = vi.fn();

    const result = createTrustedWindow(
      role,
      { preloadDirectory, devTools: false },
      { frame: false, backgroundColor: "#06151b" },
      createWindow,
      installPolicy
    );

    expect(result).toBe(trustedWindow);
    expect(createWindow).toHaveBeenCalledWith({
      frame: false,
      backgroundColor: "#06151b",
      webPreferences: createTrustedWindowOptions(role, { preloadDirectory, devTools: false })
    });
    expect(installPolicy).toHaveBeenCalledWith(contents, { kind: "trusted-local" });
  });
});
