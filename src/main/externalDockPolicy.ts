import type { ModuleId, WallTouchSettings } from "../shared/contracts";
import { primaryDestinationIds } from "../shared/navigation";

interface ModuleWindowState {
  readonly activeModule: ModuleId;
  readonly photoProvider: WallTouchSettings["photoProvider"];
}

interface ExternalDockState extends ModuleWindowState {
  readonly shellVisible: boolean;
}

export function moduleUsesShellWindow({ activeModule }: ModuleWindowState): boolean {
  return primaryDestinationIds.some((destination) => destination === activeModule)
    || activeModule === "calendar"
    || activeModule === "tasks"
    || activeModule === "news"
    || activeModule === "recipes"
    || activeModule === "cocktails"
    || activeModule === "robinhood"
    || activeModule === "chatgpt"
    || activeModule === "settings"
    || activeModule === "photos"
    || activeModule === "trafficLab"
    || activeModule === "fruitNinja"
    || activeModule === "dj"
    || activeModule === "pokemon";
}

export function externalDockShouldBeVisible(state: ExternalDockState): boolean {
  return !state.shellVisible && !moduleUsesShellWindow(state);
}
