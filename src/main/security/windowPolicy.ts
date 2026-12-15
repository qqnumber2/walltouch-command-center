import { join } from "node:path";
import type { BrowserWindowConstructorOptions, WebContents, WebPreferences } from "electron";

export type TrustedWindowRole = "shell" | "dock" | "audio";

export const remoteAdapterIds = [
  "outlook-calendar",
  "microsoft-todo",
  "todoist",
  "chatgpt",
  "pokemon"
] as const;

export type RemoteAdapterId = (typeof remoteAdapterIds)[number];

export interface TrustedWindowPolicyOptions {
  preloadDirectory: string;
  devTools: boolean;
  shellPreload?: "shell" | "qualification";
}

export interface TrustedWindowLike {
  readonly webContents: WebContents;
}

export function createShellWindowIconOptions(
  appPath: string,
  isPackaged: boolean
): Pick<BrowserWindowConstructorOptions, "icon"> {
  return isPackaged ? {} : { icon: join(appPath, "build", "icon.png") };
}

export function createTrustedWindowOptions(
  role: TrustedWindowRole,
  options: TrustedWindowPolicyOptions
): WebPreferences {
  if (role !== "shell" && role !== "dock" && role !== "audio") throw new Error("Unknown trusted window role");
  const shellPreload = options.shellPreload ?? "shell";
  if (role !== "shell" && shellPreload !== "shell") throw new Error("The qualification preload is valid only for the trusted shell");

  return {
    preload: join(options.preloadDirectory, `${role === "shell" ? shellPreload : role}.cjs`),
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    devTools: options.devTools,
    backgroundThrottling: role !== "shell"
  };
}

export function createRemoteWindowOptions(adapterId: RemoteAdapterId): WebPreferences {
  if (!remoteAdapterIds.includes(adapterId)) throw new Error("Unknown remote adapter");

  return {
    nodeIntegration: false,
    contextIsolation: true,
    sandbox: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    devTools: false,
    partition: `persist:walltouch-remote:${adapterId}`
  };
}

export function createTrustedWindow<TWindow extends TrustedWindowLike>(
  role: TrustedWindowRole,
  policyOptions: TrustedWindowPolicyOptions,
  windowOptions: Omit<BrowserWindowConstructorOptions, "webPreferences">,
  createWindow: (options: BrowserWindowConstructorOptions) => TWindow,
  installPolicy: (contents: WebContents, policy: { kind: "trusted-local" }) => void
): TWindow {
  const window = createWindow({
    ...windowOptions,
    webPreferences: createTrustedWindowOptions(role, policyOptions)
  });
  installPolicy(window.webContents, { kind: "trusted-local" });
  return window;
}
