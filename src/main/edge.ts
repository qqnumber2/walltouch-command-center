import { spawn, type ChildProcess } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { app, screen } from "electron";
import type { ExternalEdgeProvider, ModuleId } from "../shared/contracts";

const edgeCandidates = [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe"
];
const trafficLabUrl = "http://127.0.0.1:47831/";

type LocalEdgeAppId = "trafficResearchLab" | "pokemonGuide";
type EdgeLaunchId = Exclude<ExternalEdgeProvider["id"], "calendar" | "tasks"> | LocalEdgeAppId | "edge";
type EdgeReceipt<T extends EdgeLaunchId = EdgeLaunchId> = { providerId: T; profileKind: "dedicated" };

export class EdgeLauncher {
  private readonly processes = new Map<EdgeLaunchId, EdgeProcessEntry>();
  private readonly options: ResolvedEdgeLauncherOptions;
  private disposed = false;

  constructor(options: EdgeLauncherOptions = {}) {
    this.options = {
      findEdge: options.findEdge ?? findEdge,
      officialApplications: options.officialApplications ?? {
        verifyEdgeForLaunch: options.verifyEdge ?? (async () => false)
      },
      getUserDataPath: options.getUserDataPath ?? (() => app.getPath("userData")),
      getPrimaryWorkArea: options.getPrimaryWorkArea ?? (() => screen.getPrimaryDisplay().workArea),
      makeDirectory: options.makeDirectory ?? ((path) => mkdir(path, { recursive: true }).then(() => undefined)),
      spawnProcess: options.spawnProcess ?? ((executable, args, spawnOptions) => spawn(executable, args, spawnOptions)),
      onProcessExit: options.onProcessExit ?? (() => undefined)
    };
  }

  launch<T extends ExternalEdgeProvider>(
    provider: T,
    dockHeight: number,
    signal: AbortSignal = new AbortController().signal
  ): Promise<EdgeReceipt<T["id"] & EdgeLaunchId>> {
    if (signal.aborted) return Promise.reject(abortedLaunchError());
    if (provider.launchMode !== "externalEdge") return Promise.reject(new Error("Provider is not configured for external Edge"));
    if (provider.id === "calendar" || provider.id === "tasks") return Promise.reject(new Error("EDGE_PROVIDER_RETIRED"));
    const url = new URL(provider.url);
    if (url.protocol !== "https:") return Promise.reject(new Error("Provider URL is not allowed"));
    return this.launchRoute(provider.id as T["id"] & EdgeLaunchId, url.toString(), dockHeight, signal);
  }

  launchLocalApp(
    appId: LocalEdgeAppId,
    url: string,
    dockHeight: number,
    signal: AbortSignal = new AbortController().signal
  ): Promise<EdgeReceipt<LocalEdgeAppId>> {
    if (signal.aborted) return Promise.reject(abortedLaunchError());
    if (appId === "trafficResearchLab") {
      if (url !== trafficLabUrl) return Promise.reject(new Error("EDGE_LOCAL_APP_URL_INVALID"));
      return this.launchRoute(appId, trafficLabUrl, dockHeight, signal);
    }
    if (appId === "pokemonGuide") {
      if (!isPokemonGuideUrl(url)) return Promise.reject(new Error("EDGE_LOCAL_APP_URL_INVALID"));
      return this.launchRoute(appId, url, dockHeight, signal);
    }
    return Promise.reject(new Error("EDGE_LOCAL_APP_ID_INVALID"));
  }

  launchBrowser(
    dockHeight: number,
    signal: AbortSignal = new AbortController().signal
  ): Promise<EdgeReceipt<"edge">> {
    if (signal.aborted) return Promise.reject(abortedLaunchError());
    return this.launchRoute("edge", undefined, dockHeight, signal);
  }

  terminate(providerId: ModuleId | LocalEdgeAppId): boolean {
    const launchId = resolveLaunchId(providerId);
    if (!launchId) return false;
    const entry = this.processes.get(launchId);
    if (!entry) return false;
    return this.terminateEntry(entry);
  }

  terminatePrevious(
    previousProviderId: ModuleId | LocalEdgeAppId,
    nextProviderId: ModuleId | LocalEdgeAppId
  ): boolean {
    if (previousProviderId === nextProviderId) return true;
    const launchId = resolveLaunchId(previousProviderId);
    if (!launchId) return true;
    const entry = this.processes.get(launchId);
    return entry ? this.terminateEntry(entry) : true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of this.processes.values()) {
      if (entry.successfullySpawned) {
        // An explicitly opened browser belongs to the user, not WallTouch's
        // shutdown lifecycle. Stop tracking it without closing its window.
        entry.child?.unref();
        this.clearEntry(entry);
      } else {
        this.terminateEntry(entry);
      }
    }
  }

  private launchRoute<T extends EdgeLaunchId>(
    providerId: T,
    appUrl: string | undefined,
    dockHeight: number,
    signal: AbortSignal
  ): Promise<EdgeReceipt<T>> {
    if (this.disposed || signal.aborted) return Promise.reject(abortedLaunchError());
    const routeIdentity = appUrl ?? "neutral-browser";
    const existing = this.processes.get(providerId);
    if (existing) {
      if (existing.child && (existing.child.exitCode !== null || existing.child.killed)) {
        this.clearEntry(existing);
      } else {
        if (existing.routeIdentity !== routeIdentity) return Promise.reject(new Error("EDGE_PROVIDER_CONFLICT"));
        return existing.launchPromise as Promise<EdgeReceipt<T>>;
      }
    }

    const entry: EdgeProcessEntry = {
      providerId,
      routeIdentity,
      child: undefined,
      successfullySpawned: false,
      terminationRequested: false,
      launchPromise: Promise.resolve({ providerId, profileKind: "dedicated" })
    };
    this.processes.set(providerId, entry);
    entry.launchPromise = this.beginLaunch(entry, appUrl, dockHeight, signal);
    return entry.launchPromise as Promise<EdgeReceipt<T>>;
  }

  private async beginLaunch(
    entry: EdgeProcessEntry,
    appUrl: string | undefined,
    dockHeight: number,
    signal: AbortSignal
  ): Promise<EdgeReceipt> {
    try {
      this.assertLaunchActive(entry, signal);
      const edgePath = await this.options.findEdge(signal);
      this.assertLaunchActive(entry, signal);

      const initiallyVerified = await this.options.officialApplications.verifyEdgeForLaunch(edgePath);
      this.assertLaunchActive(entry, signal);
      if (!initiallyVerified) throw new Error("EDGE_PUBLISHER_INVALID");

      const profilePath = join(this.options.getUserDataPath(), "edge-profiles", entry.providerId);
      await this.options.makeDirectory(profilePath);
      this.assertLaunchActive(entry, signal);

      const { x, y, width, height } = this.options.getPrimaryWorkArea();
      const args = [
        ...(appUrl ? [`--app=${appUrl}`] : ["--new-window"]),
        `--user-data-dir=${profilePath}`,
        "--no-first-run",
        "--disable-background-mode",
        "--disk-cache-size=134217728",
        `--window-position=${x},${y}`,
        `--window-size=${width},${Math.max(600, height - dockHeight)}`
      ];

      const immediatelyVerified = await this.options.officialApplications.verifyEdgeForLaunch(edgePath);
      this.assertLaunchActive(entry, signal);
      if (!immediatelyVerified) throw new Error("EDGE_PUBLISHER_INVALID");

      const child = this.options.spawnProcess(edgePath, args, { windowsHide: false, stdio: "ignore" });
      entry.child = child;
      const receipt = await new Promise<EdgeReceipt>((resolveLaunch, rejectLaunch) => {
        let settled = false;
        const rejectBeforeSpawn = (error: Error): void => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", abortLaunch);
          rejectLaunch(error);
        };
        const abortLaunch = (): void => {
          this.terminateEntry(entry);
          rejectBeforeSpawn(abortedLaunchError());
        };
        child.once("error", (error) => {
          const unexpectedlyExited = this.clearEntry(entry) && entry.successfullySpawned && !entry.terminationRequested;
          if (unexpectedlyExited) this.options.onProcessExit(entry.providerId);
          rejectBeforeSpawn(error);
        });
        child.once("exit", () => {
          const unexpectedlyExited = this.clearEntry(entry) && entry.successfullySpawned && !entry.terminationRequested;
          if (unexpectedlyExited) this.options.onProcessExit(entry.providerId);
          rejectBeforeSpawn(new Error("EDGE_SPAWN_FAILED"));
        });
        child.once("spawn", () => {
          if (signal.aborted) {
            abortLaunch();
            return;
          }
          if (this.disposed || this.processes.get(entry.providerId) !== entry || child.killed || child.exitCode !== null) {
            this.terminateEntry(entry);
            rejectBeforeSpawn(cancelledLaunchError());
            return;
          }
          settled = true;
          entry.successfullySpawned = true;
          signal.removeEventListener("abort", abortLaunch);
          resolveLaunch({ providerId: entry.providerId, profileKind: "dedicated" });
        });
        signal.addEventListener("abort", abortLaunch, { once: true });
        if (signal.aborted) abortLaunch();
        else if (this.processes.get(entry.providerId) !== entry) {
          this.terminateEntry(entry);
          rejectBeforeSpawn(cancelledLaunchError());
        }
      });

      // dispose() may run between spawn acknowledgement and this continuation.
      // It has already released that window; do not kill it during rejection.
      if (this.disposed) throw abortedLaunchError();
      if (signal.aborted) {
        this.terminateEntry(entry);
        throw abortedLaunchError();
      }
      if (this.processes.get(entry.providerId) !== entry || child.killed || child.exitCode !== null) {
        this.terminateEntry(entry);
        throw cancelledLaunchError();
      }
      return receipt;
    } catch (error) {
      if (!entry.successfullySpawned) this.clearEntry(entry);
      throw error;
    }
  }

  private assertLaunchActive(entry: EdgeProcessEntry, signal: AbortSignal): void {
    if (this.disposed) throw abortedLaunchError();
    throwIfAborted(signal);
    if (this.processes.get(entry.providerId) !== entry) throw cancelledLaunchError();
  }

  private terminateEntry(entry: EdgeProcessEntry): boolean {
    const child = entry.child;
    if (!child || child.exitCode !== null || child.killed) {
      this.clearEntry(entry);
      return true;
    }
    entry.terminationRequested = true;
    try {
      if (!child.kill()) {
        entry.terminationRequested = false;
        return false;
      }
    } catch {
      entry.terminationRequested = false;
      return false;
    }
    this.clearEntry(entry);
    return true;
  }

  private clearEntry(entry: EdgeProcessEntry): boolean {
    if (this.processes.get(entry.providerId) !== entry) return false;
    this.processes.delete(entry.providerId);
    return true;
  }
}

interface EdgeProcessEntry {
  providerId: EdgeLaunchId;
  routeIdentity: string;
  child: ChildProcess | undefined;
  successfullySpawned: boolean;
  terminationRequested: boolean;
  launchPromise: Promise<EdgeReceipt>;
}

export interface EdgeLauncherOptions {
  findEdge?: (signal: AbortSignal) => Promise<string>;
  officialApplications?: EdgeApplicationVerifier;
  verifyEdge?: (path: string) => Promise<boolean>;
  getUserDataPath?: () => string;
  getPrimaryWorkArea?: () => { x: number; y: number; width: number; height: number };
  makeDirectory?: (path: string) => Promise<void>;
  spawnProcess?: (
    executable: string,
    args: string[],
    options: { windowsHide: boolean; stdio: "ignore" }
  ) => ChildProcess;
  onProcessExit?: (providerId: EdgeLaunchId) => void;
}

export interface EdgeApplicationVerifier {
  verifyEdgeForLaunch(path: string): Promise<boolean>;
}

interface ResolvedEdgeLauncherOptions {
  findEdge: (signal: AbortSignal) => Promise<string>;
  officialApplications: EdgeApplicationVerifier;
  getUserDataPath: () => string;
  getPrimaryWorkArea: () => { x: number; y: number; width: number; height: number };
  makeDirectory: (path: string) => Promise<void>;
  spawnProcess: NonNullable<EdgeLauncherOptions["spawnProcess"]>;
  onProcessExit: NonNullable<EdgeLauncherOptions["onProcessExit"]>;
}

async function findEdge(signal: AbortSignal): Promise<string> {
  throwIfAborted(signal);
  const { access } = await import("node:fs/promises");
  throwIfAborted(signal);
  for (const candidate of edgeCandidates) {
    throwIfAborted(signal);
    try {
      await access(candidate);
      throwIfAborted(signal);
      return candidate;
    } catch {
      throwIfAborted(signal);
      // Try the next code-owned path.
    }
  }
  throw new Error("Microsoft Edge is not installed in a supported location");
}

function resolveLaunchId(providerId: ModuleId | LocalEdgeAppId): EdgeLaunchId | undefined {
  if (providerId === "trafficLab") return "trafficResearchLab";
  if (providerId === "pokemon") return "pokemonGuide";
  if (providerId === "trafficResearchLab" || providerId === "pokemonGuide") return providerId;
  if (["photos", "chatgpt", "robinhood", "edge"].includes(providerId)) {
    return providerId as EdgeLaunchId;
  }
  return undefined;
}

function isPokemonGuideUrl(value: string): boolean {
  try {
    const url = new URL(value);
    const port = Number(url.port);
    return url.protocol === "http:"
      && url.hostname === "127.0.0.1"
      && url.username === ""
      && url.password === ""
      && /^\d{1,5}$/.test(url.port)
      && port >= 1
      && port <= 65535
      && url.pathname === "/"
      && url.search === ""
      && url.hash === ""
      && url.toString() === value;
  } catch {
    return false;
  }
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw abortedLaunchError();
}

function abortedLaunchError(): Error {
  const error = new Error("Edge launch was cancelled");
  error.name = "AbortError";
  return error;
}

function cancelledLaunchError(): Error {
  return new Error("Edge launch was cancelled before spawn acknowledgement");
}
