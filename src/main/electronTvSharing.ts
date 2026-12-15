import { BrowserWindow, desktopCapturer, screen, session } from "electron";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { z } from "zod";
import { TvSharingController, selectSamsungDisplay, matchVerifiedTvBounds, type CaptureSource, type ShareDisplay, type ShareOutput } from "./tvSharing";
import type { TvShareRequest } from "../shared/tvSharing";

export function createElectronTvSharing(options: { rendererPath: string; connectorPath: string }): TvSharingController {
  let verifiedTarget: ShareDisplay | undefined;
  const currentTarget = (): ShareDisplay | undefined => {
    if (!verifiedTarget) return undefined;
    const match = matchVerifiedTvBounds(screen.getAllDisplays(), screen.getPrimaryDisplay().id, verifiedTarget.bounds);
    return match?.id === verifiedTarget.id && match.label === verifiedTarget.label ? match : undefined;
  };
  const verifyTarget = async (signal: AbortSignal): Promise<void> => {
    const { stdout } = await promisify(execFile)(options.connectorPath, ["target"], { windowsHide: true, timeout: 4000, maxBuffer: 1024, signal });
    signal.throwIfAborted();
    const physical = z.object({ x: z.number().int(), y: z.number().int(), width: z.number().int().positive(), height: z.number().int().positive() }).strict().parse(JSON.parse(stdout));
    verifiedTarget = matchVerifiedTvBounds(screen.getAllDisplays(), screen.getPrimaryDisplay().id, screen.screenToDipRect(null, physical));
    if (!verifiedTarget) throw new Error("The verified Samsung display is no longer available.");
  };
  const service = new TvSharingController({
    displays: () => {
      const target = currentTarget();
      return screen.getAllDisplays().map(display => ({ ...display, label: display.id === target?.id ? "[TV] Samsung Q90 Series (85)" : "" }));
    }, primaryId: () => screen.getPrimaryDisplay().id,
    settle: async signal => {
      while (pendingConnection) { await pendingConnection.catch(() => {}); signal.throwIfAborted(); }
      // Revalidate the device on every Start, including an existing connection.
      verifiedTarget = undefined;
    },
    sources: async () => (await desktopCapturer.getSources({ types: ["screen", "window"], thumbnailSize: { width: 0, height: 0 } }))
      .filter(s => !s.name.startsWith("WallTouch TV sharing"))
      .map(s => ({ id: s.id, name: s.name, displayId: s.display_id })),
    connect: async signal => { await connectSamsungCast(options.connectorPath, signal); await verifyTarget(signal); },
    open: async (source, target, fit, ended, signal) => {
      signal.throwIfAborted();
      await verifyTarget(signal);
      let geometry = screen.getPrimaryDisplay().bounds;
      let display = screen.getPrimaryDisplay();
      if (source.id.startsWith("window:")) {
        const handle = /^window:(\d+):\d+$/.exec(source.id)?.[1];
        if (!handle) throw new Error("This window cannot be shared. Choose the wall screen instead.");
        const { stdout } = await promisify(execFile)(options.connectorPath, ["bounds", handle], { windowsHide: true, timeout: 4000, maxBuffer: 1024, signal });
        const rect = z.object({ x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }).parse(JSON.parse(stdout));
        geometry = screen.screenToDipRect(null, rect);
        display = screen.getDisplayMatching(geometry);
      }
      return openTvOutput(options.rendererPath, { ...source, width: geometry.width, height: geometry.height, rotation: display.rotation }, target, fit, ended, signal, currentTarget);
    }
  });
  screen.on("display-removed", () => { verifiedTarget = undefined; service.displaysChanged(); });
  screen.on("display-added", () => { verifiedTarget = undefined; service.displaysChanged(); });
  screen.on("display-metrics-changed", () => service.displaysChanged());
  return service;
}

let pendingConnection: Promise<void> | undefined;
export function connectSamsungCast(executable: string, signal: AbortSignal): Promise<void> {
  return runCastCommand(executable, "connect", signal);
}
export function disconnectSamsungCast(executable: string): Promise<void> {
  return runCastCommand(executable, "disconnect", new AbortController().signal);
}
async function runCastCommand(executable: string, command: "connect" | "disconnect", signal: AbortSignal): Promise<void> {
  // Let an older helper finish its display rollback before retrying.
  while (pendingConnection) {
    await pendingConnection.catch(() => {});
    signal.throwIfAborted();
  }
  signal.throwIfAborted();
  const operation = runCastHelper(executable, command, signal);
  pendingConnection = operation;
  try { await operation; }
  finally { if (pendingConnection === operation) pendingConnection = undefined; }
}

function runCastHelper(executable: string, command: "connect" | "disconnect", signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    // Cooperative cancellation lets the helper restore the saved display modes.
    const child = execFile(executable, [command], { windowsHide: true, timeout: 60000, maxBuffer: 4096 }, (error, stdout, stderr) => {
      signal.removeEventListener("abort", cancel);
      if (signal.aborted) { reject(new Error("TV sharing was cancelled.")); return; }
      if (error || stdout.trim() !== (command === "connect" ? "connected" : "disconnected")) reject(new Error(stderr.trim().slice(0, 400) || "The TV connection did not finish. Open Windows Cast to check the connection."));
      else resolve();
    });
    const cancel = (): void => { if (child.stdin && !child.stdin.destroyed) child.stdin.end("cancel\n"); };
    child.stdin?.on("error", () => {});
    signal.addEventListener("abort", cancel, { once: true });
    if (signal.aborted) cancel();
  });
}

export async function openTvOutput(rendererPath: string, source: CaptureSource, target: ShareDisplay, fit: TvShareRequest["fit"], ended: (message?: string) => void, signal: AbortSignal, verifiedTarget?: () => ShareDisplay | undefined): Promise<ShareOutput> {
  signal.throwIfAborted();
  const localUrl = pathToFileURL(rendererPath).href;
  const captureSession = session.fromPartition(`tv-sharing-${randomUUID()}`, { cache: false });
  const output = new BrowserWindow({ ...target.bounds, frame: false, show: false, skipTaskbar: true, backgroundColor: "#000000", title: "WallTouch TV sharing", resizable: false, movable: false,
    webPreferences: { session: captureSession, nodeIntegration: false, contextIsolation: true, sandbox: true, webSecurity: true, devTools: false, backgroundThrottling: false } });
  let closed = false;
  let ready = false;
  let granted = false;
  // This output owns no editable data. Destroy synchronously so Stop cannot
  // leave a renderer or capture stream alive while close is still pending.
  const close = (): void => { if (!output.isDestroyed()) output.destroy(); };
  const cancel = (): void => { close(); };
  signal.addEventListener("abort", cancel, { once: true });
  captureSession.setPermissionCheckHandler((contents, permission) => contents === output.webContents && permission === "display-capture");
  captureSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    // Electron reports getDisplayMedia as "media" with no camera/mic types.
    // Ordinary getUserMedia requests contain video/audio and remain denied.
    const displayRequest = permission === "display-capture" || (permission === "media" && "mediaTypes" in details && Array.isArray(details.mediaTypes) && details.mediaTypes.length === 0);
    callback(!closed && contents === output.webContents && details.isMainFrame && details.requestingUrl.split("?")[0] === localUrl && displayRequest);
  });
  captureSession.setDisplayMediaRequestHandler((request, callback) => {
    if (closed || granted || request.frame !== output.webContents.mainFrame || request.frame.url.split("?")[0] !== localUrl || request.audioRequested) { callback({}); return; }
    granted = true;
    void desktopCapturer.getSources({ types: [source.id.startsWith("window:") ? "window" : "screen"], thumbnailSize: { width: 0, height: 0 } }).then(sources => {
      const selected = sources.find(s => s.id === source.id && (source.id.startsWith("screen:")
        ? s.display_id === source.displayId && s.display_id === String(screen.getPrimaryDisplay().id)
        : s.name === source.name));
      if (closed || signal.aborted || !selected) callback({}); else callback({ video: selected });
    }).catch(() => callback({}));
  });
  captureSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, (_details, callback) => callback({ cancel: true }));
  output.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  output.webContents.on("will-navigate", event => event.preventDefault());
  output.webContents.on("will-redirect", event => event.preventDefault());
  output.webContents.on("console-message", (_event, _level, message) => {
    if (message === "walltouch:share-ended") { if (ready) ended("The shared window stopped sending video. Choose it again to resume."); close(); }
  });
  output.webContents.on("render-process-gone", () => { if (ready) ended("TV sharing stopped unexpectedly. Try again."); close(); });
  output.once("closed", () => { closed = true; signal.removeEventListener("abort", cancel); captureSession.setDisplayMediaRequestHandler(null); if (ready) ended(); });
  let startTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    await output.loadFile(rendererPath, { query: { fit, width: String(source.width ?? 0), height: String(source.height ?? 0), rotation: String(source.rotation ?? 0) } });
    // The trusted local capture page runs only after an explicit Start action.
    const started = await Promise.race([
      output.webContents.executeJavaScript("window.startWallTouchSharing()", true),
      new Promise<never>((_resolve, reject) => { startTimer = setTimeout(() => reject(new Error("The selected window did not start sharing.")), 12000); startTimer.unref(); })
    ]);
    signal.throwIfAborted();
    const primary = screen.getPrimaryDisplay();
    const currentTarget = verifiedTarget ? verifiedTarget() : selectSamsungDisplay(screen.getAllDisplays(), primary.id);
    if (started !== true || closed || !currentTarget || currentTarget.id !== target.id || JSON.stringify(currentTarget.bounds) !== JSON.stringify(target.bounds)) throw new Error("The TV or selected window is no longer available.");
    const a = primary.bounds, b = currentTarget.bounds;
    if (a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y) throw new Error("Choose Extend in Windows Cast before sharing to the TV.");
    output.setBounds(currentTarget.bounds);
    output.setAlwaysOnTop(true, "screen-saver");
    output.showInactive();
    ready = true;
    return { close };
  } catch (error) { close(); throw error; }
  finally { if (startTimer) clearTimeout(startTimer); }
}
