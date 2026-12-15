import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { defaultSettings, type DockApi, type WallTouchDockSnapshot } from "../../shared/contracts";
import { Dock } from "./Dock";

function dockApi(initial: WallTouchDockSnapshot): { api: DockApi; publish: (snapshot: WallTouchDockSnapshot) => void } {
  let listener: ((snapshot: WallTouchDockSnapshot) => void) | undefined;
  return {
    api: {
      navigate: vi.fn(async () => undefined),
      launchChatGptDesktop: vi.fn(async () => ({ status: "launched" as const })),
      getSnapshot: vi.fn(async () => initial),
      getDisplayMetrics: vi.fn(async () => ({ displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 2560 }, layoutVersion: 1 })),
      activity: vi.fn(),
      onSnapshot: vi.fn((callback) => {
        listener = callback;
        return () => { listener = undefined; };
      }),
      onDisplayMetrics: vi.fn(() => () => undefined),
      onInteractionCancellation: vi.fn(() => () => undefined),
      onWakeGeneration: vi.fn(() => () => undefined),
      requestAudioFeedback: vi.fn(async () => undefined)
    },
    publish: (snapshot) => listener?.(snapshot)
  };
}

const base: WallTouchDockSnapshot = {
  version: 1,
  settings: defaultSettings,
  online: true,
  activeRoute: "today",
  recovery: "none",
  services: { displayWatcher: "ok", audioHost: "ok" },
  today: { generatedAt: "2026-09-01T16:30:00.000Z", locale: "en-US", timeZone: "America/Los_Angeles", weather: null, calendar: [], tasks: [], reminders: [], headlines: [], portfolio: null, photo: null, recipe: null, household: { summary: "No household activity", peopleHome: 0, lightsOn: 0 } },
  smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] },
  media: { currentItem: null, playbackState: "stopped", progressSeconds: 0, volumePercent: 0, queuePreview: [], selectedDevice: null, savedContent: [] },
  board: { document: { version: 1, pages: [{ id: "page-default", title: "Board", createdAt: "2026-09-01T16:30:00.000Z", updatedAt: "2026-09-01T16:30:00.000Z" }], items: [] }, dirty: false, recovery: "none" },
  applications: { applications: [] },
  connections: { weather: disconnected(), news: disconnected(), calendar: disconnected(), tasks: disconnected(), portfolio: disconnected(), photos: disconnected(), hue: disconnected(), spotify: disconnected() },
  actionsEnabled: false
};

describe("separate dock readiness", () => {
  beforeEach(() => { delete window.wallTouchDock; });

  it("follows main-owned setup, ready, recovery, and repaired snapshots", async () => {
    const bridge = dockApi(base);
    window.wallTouchDock = bridge.api;
    render(<Dock />);

    await waitFor(() => expect(screen.getByRole("button", { name: "Apps" })).toBeDisabled());
    act(() => bridge.publish({ ...base, actionsEnabled: true }));
    expect(screen.getByRole("button", { name: "Apps" })).toBeEnabled();
    act(() => bridge.publish({ ...base, actionsEnabled: false }));
    expect(screen.getByRole("button", { name: "Apps" })).toBeDisabled();
    act(() => bridge.publish({ ...base, actionsEnabled: true }));
    expect(screen.getByRole("button", { name: "Apps" })).toBeEnabled();
  });

  it("routes each primary destination through the payload-free semantic navigation", async () => {
    const bridge = dockApi({ ...base, actionsEnabled: true });
    window.wallTouchDock = bridge.api;
    render(<Dock />);

    const apps = await screen.findByRole("button", { name: "Apps" });
    await waitFor(() => expect(apps).toBeEnabled());
    fireEvent.click(apps, { detail: 0 });

    expect(bridge.api.navigate).toHaveBeenCalledTimes(1);
    expect(bridge.api.navigate).toHaveBeenCalledWith("apps");
    expect(bridge.api.launchChatGptDesktop).not.toHaveBeenCalled();
  });
});

function disconnected() {
  return { state: "disconnected" as const, updatedAt: null };
}
