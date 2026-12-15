import { act, screen, waitFor } from "@testing-library/react";
import { defaultSettings, type DockApi, type WallTouchDockSnapshot } from "../../shared/contracts";

const snapshot: WallTouchDockSnapshot = {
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
  actionsEnabled: true
};

function disconnected() {
  return { state: "disconnected" as const, updatedAt: null };
}

describe("persistent dock renderer", () => {
  it("renders the five primary destinations without Shield or Windows Lock controls", async () => {
    document.body.innerHTML = '<div id="root"></div>';
    const previousShell = window.wallTouch;
    const previousDock = window.wallTouchDock;
    const api: DockApi = {
      navigate: vi.fn(async () => undefined),
      launchChatGptDesktop: vi.fn(async () => ({ status: "launched" as const })),
      getSnapshot: vi.fn(async () => snapshot),
      getDisplayMetrics: vi.fn(async () => ({ displayId: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 1440, height: 112 }, layoutVersion: 1 })),
      activity: vi.fn(),
      onSnapshot: vi.fn(() => () => undefined),
      onDisplayMetrics: vi.fn(() => () => undefined),
      onInteractionCancellation: vi.fn(() => () => undefined),
      onWakeGeneration: vi.fn(() => () => undefined),
      requestAudioFeedback: vi.fn(async () => undefined)
    };
    window.wallTouch = undefined;
    window.wallTouchDock = api;

    try {
      await act(async () => {
        await import("./main");
      });
      await waitFor(() => {
        expect(screen.getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual([
          "Home", "Media", "Home controls", "Board", "Apps"
        ]);
      });
      expect(screen.queryByRole("button", { name: /shield|windows lock/i })).not.toBeInTheDocument();
    } finally {
      window.wallTouch = previousShell;
      window.wallTouchDock = previousDock;
    }
  });
});
