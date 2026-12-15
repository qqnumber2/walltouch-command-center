import { useEffect, useState, type JSX } from "react";
import { defaultSettings, type ModuleId, type WallTouchDockSnapshot } from "../../shared/contracts";
import { DockBar } from "../shared/DockBar";
import { runConfirmedSemantic } from "../shared/interaction/semanticAudio";

const initialSnapshot: WallTouchDockSnapshot = {
  version: 1,
  settings: defaultSettings,
  online: true,
  activeRoute: "today",
  recovery: "none",
  services: { displayWatcher: "recovering", audioHost: "recovering" },
  today: { generatedAt: "2026-09-01T00:00:00.000Z", locale: "en-US", timeZone: "UTC", weather: null, calendar: [], tasks: [], reminders: [], headlines: [], portfolio: null, photo: null, recipe: null, household: { summary: "No household activity", peopleHome: 0, lightsOn: 0 } },
  smartHome: { bridges: [], rooms: [], zones: [], lights: [], scenes: [], recentCommands: [] },
  media: { currentItem: null, playbackState: "stopped", progressSeconds: 0, volumePercent: 0, queuePreview: [], selectedDevice: null, savedContent: [] },
  board: { document: { version: 1, pages: [{ id: "page-default", title: "Board", createdAt: "2026-09-01T00:00:00.000Z", updatedAt: "2026-09-01T00:00:00.000Z" }], items: [] }, dirty: false, recovery: "none" },
  applications: { applications: [] },
  connections: { weather: disconnected(), news: disconnected(), calendar: disconnected(), tasks: disconnected(), portfolio: disconnected(), photos: disconnected(), hue: disconnected(), spotify: disconnected() },
  actionsEnabled: true
};

export function Dock(): JSX.Element {
  const [snapshot, setSnapshot] = useState(initialSnapshot);

  useEffect(() => {
    const api = window.wallTouchDock;
    if (!api) return;
    void api.getSnapshot().then(setSnapshot);
    return api.onSnapshot(setSnapshot);
  }, []);

  const runCommand = (operation: (api: NonNullable<typeof window.wallTouchDock>) => Promise<void>): void => {
    if (!snapshot.actionsEnabled) return;
    const api = window.wallTouchDock;
    if (!api) return;
    api.activity();
    void runConfirmedSemantic(api, () => operation(api)).catch(() => undefined);
  };

  const navigate = (id: ModuleId): void => {
    if (id === "chatgpt") {
      runCommand(async (api) => { await api.launchChatGptDesktop(); });
      return;
    }
    runCommand((api) => api.navigate(id));
  };

  return <DockBar active={snapshot.activeRoute} actionsEnabled={snapshot.actionsEnabled} onNavigate={navigate} />;
}

function disconnected() {
  return { state: "disconnected" as const, updatedAt: null };
}
