import type { Session, WebContents } from "electron";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { vi } from "vitest";
import {
  assertNoCertificateBypassSource,
  installNavigationPolicy,
  isAllowedNavigationUrl,
  type IsolatedAdapterId
} from "./navigationPolicy";

type PreventableEvent = { preventDefault: ReturnType<typeof vi.fn> };
type NavigationDetails = PreventableEvent & { url: string; isMainFrame: boolean };
type PopupDetails = { url: string };
type PopupResult = { action: "deny" };

interface PolicyHarness {
  contents: WebContents;
  navigation(event: "will-navigate" | "will-frame-navigate" | "will-redirect", details: NavigationDetails): void;
  contextMenu(event: PreventableEvent): void;
  popup(details: PopupDetails): PopupResult;
  download(event: PreventableEvent): void;
  permissionCheck(): boolean;
  permissionRequest(callback: (granted: boolean) => void): void;
  devicePermission(): boolean;
  sessionInstallCounts(): { permissionCheck: number; permissionRequest: number; devicePermission: number; download: number; certificateVerify: number };
}

describe("navigation URL policy", () => {
  it.each([
    "https://outlook.live.com/",
    "https://outlook.office.com/calendar/",
    "https://login.live.com/signin"
  ])("allows an exact Outlook adapter origin: %s", (candidate) => {
    expect(isAllowedNavigationUrl("outlook-calendar", candidate)).toBe(true);
  });

  it.each([
    "https://outlook.live.com.attacker.test/",
    "https://eviloutlook.live.com/",
    "https://outlook.live.com.evil.test/",
    "https://outlook.live.com:444/",
    "https://user:secret@outlook.live.com/",
    "file:///C:/Windows/System32/config/SAM",
    "data:text/html,<script>alert(1)</script>",
    "javascript:alert(1)",
    "blob:https://calendar.google.com/9d2b",
    "walltouch-command://calendar"
  ])("rejects a non-exact or unsafe Outlook URL: %s", (candidate) => {
    expect(isAllowedNavigationUrl("outlook-calendar", candidate)).toBe(false);
  });

  it("allows only the configured Pokemon localhost origin and port", () => {
    const configuredOrigin = "http://localhost:3000";
    expect(isAllowedNavigationUrl("pokemon", "http://localhost:3000/guide", configuredOrigin)).toBe(true);
    expect(isAllowedNavigationUrl("pokemon", "http://localhost:3001/guide", configuredOrigin)).toBe(false);
    expect(isAllowedNavigationUrl("pokemon", "http://127.0.0.1:3000/guide", configuredOrigin)).toBe(false);
    expect(isAllowedNavigationUrl("pokemon", "http://localhost/guide", configuredOrigin)).toBe(false);
  });

  it("rejects an invalid configured Pokemon origin before policy installation", () => {
    expect(() => isAllowedNavigationUrl("pokemon", "http://localhost:3000/", "http://localhost")).toThrow(
      "Invalid Pokemon navigation origin"
    );
  });
});

describe("installed Electron navigation policy", () => {
  it.each(["will-navigate", "will-redirect"] as const)("allows an exact remote origin during %s", (eventName) => {
    const harness = createHarness();
    installNavigationPolicy(harness.contents, remotePolicy("outlook-calendar"));
    const event = navigationEvent("https://login.live.com/signin", true);

    harness.navigation(eventName, event);

    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it.each(["will-navigate", "will-redirect"] as const)("blocks a different remote origin during %s and emits only the adapter ID", (eventName) => {
    const harness = createHarness();
    const requestExternalEdgeFallback = vi.fn<(adapterId: IsolatedAdapterId) => void>();
    installNavigationPolicy(harness.contents, remotePolicy("outlook-calendar", requestExternalEdgeFallback));
    const event = navigationEvent("https://attacker.test/phish", true);

    harness.navigation(eventName, event);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(requestExternalEdgeFallback).toHaveBeenCalledWith("outlook-calendar");
    expect(requestExternalEdgeFallback).not.toHaveBeenCalledWith("https://attacker.test/phish");
  });

  it("checks and blocks subframe navigation without offering an external fallback", () => {
    const harness = createHarness();
    const requestExternalEdgeFallback = vi.fn<(adapterId: IsolatedAdapterId) => void>();
    installNavigationPolicy(harness.contents, remotePolicy("chatgpt", requestExternalEdgeFallback));
    const event = navigationEvent("https://attacker.test/frame", false);

    harness.navigation("will-frame-navigate", event);

    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(requestExternalEdgeFallback).not.toHaveBeenCalled();
  });

  it("does not double-handle main-frame navigation through will-frame-navigate", () => {
    const harness = createHarness();
    const requestExternalEdgeFallback = vi.fn<(adapterId: IsolatedAdapterId) => void>();
    installNavigationPolicy(harness.contents, remotePolicy("chatgpt", requestExternalEdgeFallback));
    const frameEvent = navigationEvent("https://attacker.test/main", true);
    const navigation = navigationEvent("https://attacker.test/main", true);

    harness.navigation("will-frame-navigate", frameEvent);
    harness.navigation("will-navigate", navigation);

    expect(frameEvent.preventDefault).not.toHaveBeenCalled();
    expect(navigation.preventDefault).toHaveBeenCalledOnce();
    expect(requestExternalEdgeFallback).toHaveBeenCalledOnce();
    expect(requestExternalEdgeFallback).toHaveBeenCalledWith("chatgpt");
  });

  it("denies every trusted-local renderer navigation", () => {
    const harness = createHarness();
    installNavigationPolicy(harness.contents, { kind: "trusted-local" });
    const navigation = navigationEvent("https://example.test/", true);
    const redirect = navigationEvent("file:///C:/secrets.txt", true);
    const frame = navigationEvent("data:text/html,untrusted", false);

    harness.navigation("will-navigate", navigation);
    harness.navigation("will-redirect", redirect);
    harness.navigation("will-frame-navigate", frame);

    expect(navigation.preventDefault).toHaveBeenCalledOnce();
    expect(redirect.preventDefault).toHaveBeenCalledOnce();
    expect(frame.preventDefault).toHaveBeenCalledOnce();
  });

  it("denies popups and emits a semantic fallback only for HTTPS", () => {
    const harness = createHarness();
    const requestExternalEdgeFallback = vi.fn<(adapterId: IsolatedAdapterId) => void>();
    installNavigationPolicy(harness.contents, remotePolicy("todoist", requestExternalEdgeFallback));

    expect(harness.popup({ url: "https://todoist.com/oauth" })).toEqual({ action: "deny" });
    expect(harness.popup({ url: "javascript:alert(1)" })).toEqual({ action: "deny" });
    expect(requestExternalEdgeFallback).toHaveBeenCalledOnce();
    expect(requestExternalEdgeFallback).toHaveBeenCalledWith("todoist");
  });

  it("does not offer unsafe protocols or an unknown Pokemon localhost port to Edge", () => {
    const harness = createHarness();
    const requestExternalEdgeFallback = vi.fn<(adapterId: IsolatedAdapterId) => void>();
    installNavigationPolicy(harness.contents, {
      kind: "isolated-remote",
      adapterId: "pokemon",
      pokemonOrigin: "http://localhost:3000",
      requestExternalEdgeFallback
    });

    const unsafe = navigationEvent("file:///C:/secrets.txt", true);
    const unknownPort = navigationEvent("http://localhost:3001/", true);
    harness.navigation("will-navigate", unsafe);
    harness.navigation("will-navigate", unknownPort);

    expect(unsafe.preventDefault).toHaveBeenCalledOnce();
    expect(unknownPort.preventDefault).toHaveBeenCalledOnce();
    expect(requestExternalEdgeFallback).not.toHaveBeenCalled();
  });

  it("denies context menus, downloads, browser permissions, and device permissions", () => {
    const harness = createHarness();
    installNavigationPolicy(harness.contents, { kind: "trusted-local" });
    const contextMenu = preventableEvent();
    const download = preventableEvent();
    const permissionCallback = vi.fn<(granted: boolean) => void>();

    harness.contextMenu(contextMenu);
    harness.download(download);
    harness.permissionRequest(permissionCallback);

    expect(contextMenu.preventDefault).toHaveBeenCalledOnce();
    expect(download.preventDefault).toHaveBeenCalledOnce();
    expect(harness.permissionCheck()).toBe(false);
    expect(permissionCallback).toHaveBeenCalledWith(false);
    expect(harness.devicePermission()).toBe(false);
  });

  it("installs deny-by-default session handlers only once for a shared session", () => {
    const sessionHarness = createSessionHarness();
    const shell = createHarness(sessionHarness);
    const dock = createHarness(sessionHarness);

    installNavigationPolicy(shell.contents, { kind: "trusted-local" });
    installNavigationPolicy(dock.contents, { kind: "trusted-local" });

    expect(shell.sessionInstallCounts()).toEqual({
      permissionCheck: 1,
      permissionRequest: 1,
      devicePermission: 1,
      download: 1,
      certificateVerify: 0
    });
  });

  it("rejects a second policy installation on the same WebContents", () => {
    const harness = createHarness();
    installNavigationPolicy(harness.contents, { kind: "trusted-local" });

    expect(() => installNavigationPolicy(harness.contents, { kind: "trusted-local" })).toThrow(
      "Navigation policy already installed"
    );
  });

  it("leaves Chromium certificate verification authoritative across production main sources", async () => {
    const harness = createHarness();
    installNavigationPolicy(harness.contents, { kind: "trusted-local" });
    expect(harness.sessionInstallCounts().certificateVerify).toBe(0);

    const productionSources = await readProductionMainSources(resolve("src/main"));
    const combined = productionSources.join("\n");
    expect(() => assertNoCertificateBypassSource(combined)).not.toThrow();
    expect(() => assertNoCertificateBypassSource("session.setCertificateVerifyProc(() => 0)")).toThrow();
    expect(() => assertNoCertificateBypassSource("app.on('certificate-error', () => true)")).toThrow();
    expect(() => assertNoCertificateBypassSource('app.on("certificate-error", () => true)')).toThrow();
    expect(() => assertNoCertificateBypassSource('app.commandLine.appendSwitch("ignore-certificate-errors")')).toThrow();
  });
});

function remotePolicy(adapterId: Exclude<IsolatedAdapterId, "pokemon">, requestExternalEdgeFallback = vi.fn<(adapterId: IsolatedAdapterId) => void>()) {
  return { kind: "isolated-remote" as const, adapterId, requestExternalEdgeFallback };
}

function navigationEvent(url: string, isMainFrame: boolean): NavigationDetails {
  return { ...preventableEvent(), url, isMainFrame };
}

function preventableEvent(): PreventableEvent {
  return { preventDefault: vi.fn() };
}

function createSessionHarness() {
  let permissionCheck: (() => boolean) | undefined;
  let permissionRequest: ((callback: (granted: boolean) => void) => void) | undefined;
  let devicePermission: (() => boolean) | undefined;
  let download: ((event: PreventableEvent) => void) | undefined;
  const counts = { permissionCheck: 0, permissionRequest: 0, devicePermission: 0, download: 0, certificateVerify: 0 };

  const session = {
    setPermissionCheckHandler(handler: () => boolean) {
      counts.permissionCheck += 1;
      permissionCheck = handler;
    },
    setPermissionRequestHandler(handler: (_contents: unknown, _permission: unknown, callback: (granted: boolean) => void) => void) {
      counts.permissionRequest += 1;
      permissionRequest = (callback) => handler({}, "notifications", callback);
    },
    setDevicePermissionHandler(handler: () => boolean) {
      counts.devicePermission += 1;
      devicePermission = handler;
    },
    setCertificateVerifyProc() {
      counts.certificateVerify += 1;
    },
    on(event: string, handler: (event: PreventableEvent) => void) {
      if (event === "will-download") {
        counts.download += 1;
        download = handler;
      }
      return session;
    }
  };

  return {
    session: session as unknown as Session,
    download: (event: PreventableEvent) => requireInstalled(download)(event),
    permissionCheck: () => requireInstalled(permissionCheck)(),
    permissionRequest: (callback: (granted: boolean) => void) => requireInstalled(permissionRequest)(callback),
    devicePermission: () => requireInstalled(devicePermission)(),
    counts: () => ({ ...counts })
  };
}

function createHarness(sharedSession = createSessionHarness()): PolicyHarness {
  const navigationHandlers = new Map<string, (details: NavigationDetails) => void>();
  let contextMenuHandler: ((event: PreventableEvent) => void) | undefined;
  let popupHandler: ((details: PopupDetails) => PopupResult) | undefined;

  const contents = {
    session: sharedSession.session,
    on(event: string, handler: (details: NavigationDetails | PreventableEvent) => void) {
      if (event === "context-menu") contextMenuHandler = handler;
      else navigationHandlers.set(event, handler as (details: NavigationDetails) => void);
      return contents;
    },
    setWindowOpenHandler(handler: (details: PopupDetails) => PopupResult) {
      popupHandler = handler;
    }
  };

  return {
    contents: contents as unknown as WebContents,
    navigation: (event, details) => requireInstalled(navigationHandlers.get(event))(details),
    contextMenu: (event) => requireInstalled(contextMenuHandler)(event),
    popup: (details) => requireInstalled(popupHandler)(details),
    download: sharedSession.download,
    permissionCheck: sharedSession.permissionCheck,
    permissionRequest: sharedSession.permissionRequest,
    devicePermission: sharedSession.devicePermission,
    sessionInstallCounts: sharedSession.counts
  };
}

function requireInstalled<T>(handler: T | undefined): T {
  if (!handler) throw new Error("Expected policy handler to be installed");
  return handler;
}

async function readProductionMainSources(directory: string): Promise<string[]> {
  const sources: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) sources.push(...await readProductionMainSources(path));
    else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) sources.push(await readFile(path, "utf8"));
  }
  return sources;
}
