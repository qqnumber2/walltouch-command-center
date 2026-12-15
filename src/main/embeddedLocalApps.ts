import type { EmbeddedLocalAppId, EmbeddedLocalAppStatus, EmbeddedLocalViewport } from "../shared/embeddedLocalApps";

const LOAD_TIMEOUT_MS = 15_000;
const MINIMUM_BOTTOM_RESERVE = 96;

interface PreventableEvent { preventDefault(): void }

interface EmbeddedSession {
  setPermissionCheckHandler(handler: () => boolean): void;
  setPermissionRequestHandler(handler: (contents: unknown, permission: string, callback: (allowed: boolean) => void) => void): void;
  on(event: "will-download", listener: (event: PreventableEvent) => void): unknown;
}

interface EmbeddedWebContents {
  readonly session: EmbeddedSession;
  loadURL(url: string): Promise<void>;
  stop(): void;
  close(): void;
  setWindowOpenHandler(handler: (details: { url: string }) => { action: "deny" }): void;
  on(event: "will-navigate" | "will-redirect", listener: (event: PreventableEvent, url: string) => void): unknown;
  on(event: "will-attach-webview", listener: (event: PreventableEvent) => void): unknown;
  on(event: "render-process-gone", listener: (event: unknown, details: { reason: string }) => void): unknown;
}

export interface EmbeddedLocalView {
  readonly webContents: EmbeddedWebContents;
  setBounds(bounds: { x: number; y: number; width: number; height: number }): void;
}

interface EmbeddedLocalWindow {
  addChildView(view: EmbeddedLocalView): void;
  removeChildView(view: EmbeddedLocalView): void;
  getContentBounds(): { width: number; height: number };
  isDestroyed(): boolean;
}

export interface EmbeddedLocalAppsHostOptions {
  readonly window: EmbeddedLocalWindow;
  readonly createView: (options: { webPreferences: Record<string, unknown> }) => EmbeddedLocalView;
  readonly onStatus?: (status: EmbeddedLocalAppStatus) => void;
}

interface ViewRecord {
  readonly view: EmbeddedLocalView;
  allowedOrigin: string;
  loaded: boolean;
}

export class EmbeddedLocalAppsHost {
  private readonly records = new Map<EmbeddedLocalAppId, ViewRecord>();
  private activeId: EmbeddedLocalAppId | null = null;
  private viewport: EmbeddedLocalViewport | null = null;
  private attached: EmbeddedLocalView | null = null;
  private generation = 0;
  private disposed = false;

  constructor(private readonly options: EmbeddedLocalAppsHostOptions) {}

  async open(id: EmbeddedLocalAppId, verifiedUrl: string): Promise<void> {
    const url = parseVerifiedLocalUrl(verifiedUrl);
    if (this.disposed || this.options.window.isDestroyed()) throw new Error("Embedded local app host is unavailable");
    const generation = ++this.generation;
    const routeChanged = this.activeId !== id;
    this.activeId = id;
    if (routeChanged) this.viewport = null;
    this.detach();
    const record = this.records.get(id) ?? this.createRecord(id);
    record.allowedOrigin = url.origin;
    record.loaded = false;
    this.options.onStatus?.({ moduleId: id, state: "loading" });
    try {
      await this.loadWithTimeout(record.view.webContents, url.toString());
      if (this.disposed || generation !== this.generation || this.activeId !== id) return;
      record.loaded = true;
      this.options.onStatus?.({ moduleId: id, state: "ready" });
      this.layoutActiveView();
    } catch (error) {
      if (this.disposed || generation !== this.generation || this.activeId !== id) return;
      record.loaded = false;
      this.detach();
      this.options.onStatus?.({ moduleId: id, state: "error" });
      throw error;
    }
  }

  hide(): void {
    this.generation += 1;
    this.activeId = null;
    this.viewport = null;
    this.detach();
  }

  setViewport(viewport: EmbeddedLocalViewport): void {
    if (this.disposed || viewport.moduleId !== this.activeId) return;
    this.viewport = viewport;
    this.layoutActiveView();
  }

  dispose(): void {
    if (this.disposed) return;
    this.hide();
    this.disposed = true;
    for (const { view } of this.records.values()) view.webContents.close();
    this.records.clear();
  }

  private createRecord(id: EmbeddedLocalAppId): ViewRecord {
    const partition = id === "trafficLab"
      ? "persist:walltouch-embedded-traffic-lab"
      : "persist:walltouch-embedded-pokemon";
    const view = this.options.createView({ webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      partition
    } });
    const record: ViewRecord = { view, allowedOrigin: "", loaded: false };
    const allowNavigation = (event: PreventableEvent, candidate: string): void => {
      if (!isSameOrigin(candidate, record.allowedOrigin)) event.preventDefault();
    };
    view.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    view.webContents.on("will-navigate", allowNavigation);
    view.webContents.on("will-redirect", allowNavigation);
    view.webContents.on("will-attach-webview", (event) => event.preventDefault());
    view.webContents.on("render-process-gone", () => {
      if (this.records.get(id)?.view !== view) return;
      if (this.attached === view) this.detach();
      this.records.delete(id);
      view.webContents.close();
      if (this.activeId === id && !this.disposed) {
        this.generation += 1;
        this.options.onStatus?.({ moduleId: id, state: "error" });
      }
    });
    view.webContents.session.setPermissionCheckHandler(() => false);
    view.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    view.webContents.session.on("will-download", (event) => event.preventDefault());
    this.records.set(id, record);
    return record;
  }

  private async loadWithTimeout(webContents: EmbeddedWebContents, url: string): Promise<void> {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        webContents.loadURL(url),
        new Promise<never>((_resolve, reject) => {
          timeout = setTimeout(() => {
            webContents.stop();
            reject(new Error("Embedded local app load timed out"));
          }, LOAD_TIMEOUT_MS);
        })
      ]);
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
    }
  }

  private layoutActiveView(): void {
    if (!this.activeId || !this.viewport?.bounds || this.options.window.isDestroyed()) {
      this.detach();
      return;
    }
    const record = this.records.get(this.activeId);
    if (!record?.loaded) return;
    const bounds = clampViewport(this.viewport, this.options.window.getContentBounds());
    if (!bounds) {
      this.detach();
      return;
    }
    record.view.setBounds(bounds);
    if (this.attached !== record.view) {
      this.detach();
      this.options.window.addChildView(record.view);
      this.attached = record.view;
    }
  }

  private detach(): void {
    if (!this.attached || this.options.window.isDestroyed()) {
      this.attached = null;
      return;
    }
    this.options.window.removeChildView(this.attached);
    this.attached = null;
  }
}

export function createEmbeddedLocalDepartureCommit(
  host: Pick<EmbeddedLocalAppsHost, "hide"> | undefined,
  commit: () => void
): () => void {
  return () => {
    commit();
    host?.hide();
  };
}

function parseVerifiedLocalUrl(value: string): URL {
  let url: URL;
  try { url = new URL(value); } catch { throw new Error("Embedded local app URL must be a loopback HTTP URL"); }
  if (url.username || url.password) throw new Error("Embedded local app URL must not contain credentials");
  if (url.protocol !== "http:" || !isLoopback(url.hostname) || !url.port) {
    throw new Error("Embedded local app URL must be a loopback HTTP URL with an explicit port");
  }
  return url;
}

function isLoopback(hostname: string): boolean {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

function isSameOrigin(candidate: string, allowedOrigin: string): boolean {
  try { return new URL(candidate).origin === allowedOrigin; } catch { return false; }
}

function clampViewport(viewport: EmbeddedLocalViewport, content: { width: number; height: number }): { x: number; y: number; width: number; height: number } | null {
  const requested = viewport.bounds;
  if (!requested || requested.width <= 0 || requested.height <= 0 || content.width <= 0 || content.height <= 0) return null;
  const x = Math.max(0, Math.min(Math.floor(requested.x), content.width));
  const y = Math.max(0, Math.min(Math.floor(requested.y), content.height));
  const right = Math.max(x, Math.min(Math.ceil(requested.x + requested.width), content.width));
  const bottomLimit = Math.max(0, Math.min(Math.floor(viewport.dockTop), content.height - MINIMUM_BOTTOM_RESERVE));
  const bottom = Math.max(y, Math.min(Math.ceil(requested.y + requested.height), bottomLimit));
  const width = right - x;
  const height = bottom - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}
