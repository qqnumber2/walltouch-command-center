import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { createEmbeddedLocalDepartureCommit, EmbeddedLocalAppsHost } from "./embeddedLocalApps";

describe("EmbeddedLocalAppsHost", () => {
  it("keeps the current local view until an external departure actually commits", () => {
    const host = { hide: vi.fn() };
    const finishDeparture = vi.fn();
    const commit = createEmbeddedLocalDepartureCommit(host, finishDeparture);

    // A failed or cancelled launch never invokes the deferred commit.
    expect(host.hide).not.toHaveBeenCalled();
    expect(finishDeparture).not.toHaveBeenCalled();

    commit();
    expect(host.hide).toHaveBeenCalledOnce();
    expect(finishDeparture).toHaveBeenCalledOnce();

    const failedHost = { hide: vi.fn() };
    const failedCommit = createEmbeddedLocalDepartureCommit(failedHost, () => { throw new Error("commit failed"); });
    expect(() => failedCommit()).toThrow("commit failed");
    expect(failedHost.hide).not.toHaveBeenCalled();
  });

  it("detaches after a native shell departure commits", async () => {
    const harness = createHarness();
    const opening = harness.host.open("pokemon", "http://127.0.0.1:3000/");
    harness.host.setViewport({ moduleId: "pokemon", bounds: { x: 0, y: 40, width: 800, height: 800 }, dockTop: 900 });
    harness.records[0]!.resolveLoad();
    await opening;
    const commit = createEmbeddedLocalDepartureCommit(harness.host, () => {
      expect(harness.window.children).toEqual([harness.views[0]]);
    });

    commit();
    expect(harness.window.children).toEqual([]);
  });
  it("creates sandboxed preload-free persistent views and denies escape paths", async () => {
    const harness = createHarness();
    const opening = harness.host.open("trafficLab", "http://127.0.0.1:47831/");
    const record = harness.records[0]!;
    expect(harness.options[0]).toEqual({ webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      partition: "persist:walltouch-embedded-traffic-lab"
    } });
    expect(harness.options[0]!.webPreferences).not.toHaveProperty("preload");
    expect(record.windowOpenHandler?.({ url: "https://attacker.example/" })).toEqual({ action: "deny" });
    expect(record.permissionCheck?.()).toBe(false);
    const permissionCallback = vi.fn();
    record.permissionRequest?.({}, "camera", permissionCallback);
    expect(permissionCallback).toHaveBeenCalledWith(false);
    const downloadEvent = { preventDefault: vi.fn() };
    record.session.emit("will-download", downloadEvent);
    expect(downloadEvent.preventDefault).toHaveBeenCalledOnce();
    const navigationEvent = { preventDefault: vi.fn() };
    record.emit("will-navigate", navigationEvent, "https://attacker.example/");
    expect(navigationEvent.preventDefault).toHaveBeenCalledOnce();
    record.resolveLoad();
    await opening;
  });

  it("rejects non-loopback and credential-bearing URLs before creating a view", async () => {
    const harness = createHarness();
    await expect(harness.host.open("pokemon", "https://example.com/")).rejects.toThrow("loopback");
    await expect(harness.host.open("pokemon", "http://user:secret@127.0.0.1:3000/")).rejects.toThrow("credentials");
    expect(harness.records).toHaveLength(0);
  });

  it("does not let a late load replace the newer route", async () => {
    const harness = createHarness();
    const traffic = harness.host.open("trafficLab", "http://127.0.0.1:47831/");
    harness.host.setViewport({ moduleId: "trafficLab", bounds: { x: 0, y: 40, width: 800, height: 800 }, dockTop: 900 });
    const pokemon = harness.host.open("pokemon", "http://localhost:3000/");
    harness.host.setViewport({ moduleId: "pokemon", bounds: { x: 0, y: 40, width: 800, height: 800 }, dockTop: 900 });
    harness.records[0]!.resolveLoad();
    await traffic;
    expect(harness.window.children).toEqual([]);
    harness.records[1]!.resolveLoad();
    await pokemon;
    expect(harness.window.children).toEqual([harness.views[1]]);
  });

  it("clamps the child above both reported dock top and a main-owned reserve", async () => {
    const harness = createHarness({ width: 800, height: 1000 });
    const opening = harness.host.open("pokemon", "http://127.0.0.1:3000/");
    harness.host.setViewport({ moduleId: "pokemon", bounds: { x: -20, y: -10, width: 900, height: 1100 }, dockTop: 980 });
    harness.records[0]!.resolveLoad();
    await opening;
    expect(harness.views[0]!.bounds).toEqual({ x: 0, y: 0, width: 800, height: 904 });
  });

  it("does not reopen a hidden view from inactive viewport updates and closes all contents on disposal", async () => {
    const harness = createHarness();
    const traffic = harness.host.open("trafficLab", "http://127.0.0.1:47831/");
    harness.host.setViewport({ moduleId: "trafficLab", bounds: { x: 0, y: 20, width: 800, height: 800 }, dockTop: 900 });
    harness.records[0]!.resolveLoad();
    await traffic;
    harness.host.hide();
    harness.host.setViewport({ moduleId: "trafficLab", bounds: { x: 0, y: 20, width: 800, height: 800 }, dockTop: 900 });
    expect(harness.window.children).toEqual([]);
    const pokemon = harness.host.open("pokemon", "http://127.0.0.1:3000/");
    harness.records[1]!.resolveLoad();
    await pokemon;
    harness.host.dispose();
    expect(harness.records.map(({ close }) => close.mock.calls.length)).toEqual([1, 1]);
    expect(harness.window.children).toEqual([]);
  });

  it("times out a stalled load and publishes a retryable local error", async () => {
    vi.useFakeTimers();
    const harness = createHarness();
    const opening = harness.host.open("pokemon", "http://127.0.0.1:3000/");
    const rejected = expect(opening).rejects.toThrow("timed out");
    await vi.advanceTimersByTimeAsync(15_000);
    await rejected;
    expect(harness.records[0]!.stop).toHaveBeenCalledOnce();
    expect(harness.statuses).toEqual([
      { moduleId: "pokemon", state: "loading" },
      { moduleId: "pokemon", state: "error" }
    ]);
    vi.useRealTimers();
  });

  it("turns a child renderer crash into a retryable error and recreates its view", async () => {
    const harness = createHarness();
    const firstOpen = harness.host.open("trafficLab", "http://127.0.0.1:47831/");
    harness.host.setViewport({ moduleId: "trafficLab", bounds: { x: 0, y: 40, width: 800, height: 800 }, dockTop: 900 });
    harness.records[0]!.resolveLoad();
    await firstOpen;
    harness.records[0]!.emit("render-process-gone", {}, { reason: "crashed" });
    expect(harness.window.children).toEqual([]);
    expect(harness.statuses.at(-1)).toEqual({ moduleId: "trafficLab", state: "error" });

    const retry = harness.host.open("trafficLab", "http://127.0.0.1:47831/");
    expect(harness.records).toHaveLength(2);
    harness.records[1]!.resolveLoad();
    await retry;
    expect(harness.window.children).toEqual([harness.views[1]]);
  });
});

function createHarness(contentBounds = { width: 800, height: 1000 }) {
  const records: FakeWebContents[] = [];
  const views: FakeView[] = [];
  const options: Array<{ webPreferences: Record<string, unknown> }> = [];
  const statuses: Array<{ moduleId: "trafficLab" | "pokemon"; state: "loading" | "ready" | "error" }> = [];
  const window = {
    children: [] as FakeView[],
    addChildView(view: FakeView) { if (!window.children.includes(view)) window.children.push(view); },
    removeChildView(view: FakeView) { window.children = window.children.filter((candidate) => candidate !== view); },
    getContentBounds: () => ({ x: 0, y: 0, ...contentBounds }),
    isDestroyed: () => false
  };
  const host = new EmbeddedLocalAppsHost({
    window,
    createView: (viewOptions) => {
      options.push(viewOptions);
      const webContents = new FakeWebContents();
      const view = new FakeView(webContents);
      records.push(webContents);
      views.push(view);
      return view;
    },
    onStatus: (status) => statuses.push(status)
  });
  return { host, options, records, statuses, views, window };
}

class FakeView {
  bounds: unknown;
  constructor(readonly webContents: FakeWebContents) {}
  setBounds(bounds: unknown): void { this.bounds = bounds; }
}

class FakeWebContents extends EventEmitter {
  readonly session = new FakeSession(this);
  readonly close = vi.fn();
  readonly stop = vi.fn();
  private finishLoad!: () => void;
  windowOpenHandler?: (details: { url: string }) => { action: "deny" };
  permissionCheck?: () => boolean;
  permissionRequest?: (contents: unknown, permission: string, callback: (allowed: boolean) => void) => void;

  loadURL = vi.fn(() => new Promise<void>((resolve) => { this.finishLoad = resolve; }));
  resolveLoad(): void { this.finishLoad(); }
  setWindowOpenHandler(handler: (details: { url: string }) => { action: "deny" }): void { this.windowOpenHandler = handler; }
}

class FakeSession extends EventEmitter {
  constructor(private readonly owner: FakeWebContents) { super(); }
  setPermissionCheckHandler(handler: () => boolean): void { this.owner.permissionCheck = handler; }
  setPermissionRequestHandler(handler: (contents: unknown, permission: string, callback: (allowed: boolean) => void) => void): void { this.owner.permissionRequest = handler; }
}
