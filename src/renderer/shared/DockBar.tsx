import type { CSSProperties, JSX } from "react";
import { Clipboard, ClipboardList, House, LayoutGrid, Music, Tv, SlidersHorizontal, Sun, type LucideIcon } from "lucide-react";
import type { ModuleId } from "../../shared/contracts";
import type { ConceptThemeId } from "../../shared/themeContracts";
import {
  dockGapCssPx,
  dockHorizontalPaddingCssPx,
  dockMinimumPhysicalTargetPx,
  dockPhysicalHeightPx,
  dockVerticalPaddingCssPx
} from "../../shared/dockLayout";
import { Pressable } from "./interaction/Pressable";
import { dockModules, moduleMeta } from "./moduleMeta";

const conceptDockIcons: Record<ConceptThemeId, Record<typeof dockModules[number], LucideIcon>> = {
  regatta: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: Clipboard, apps: LayoutGrid },
  rainwild: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: Clipboard, apps: LayoutGrid },
  edition: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: Clipboard, apps: LayoutGrid },
  spellbound: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: Clipboard, apps: LayoutGrid },
  mixtape: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: Clipboard, apps: LayoutGrid },
  velvet: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: Clipboard, apps: LayoutGrid },
  nightcap: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: Clipboard, apps: LayoutGrid },
  jarvis: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: Clipboard, apps: LayoutGrid },
  patchwork: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: Clipboard, apps: LayoutGrid },
  solstice: { today: House, remote: Tv, media: Music, "home-control": Sun, board: ClipboardList, apps: LayoutGrid },
  orbital: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: ClipboardList, apps: LayoutGrid },
  studio: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: Clipboard, apps: LayoutGrid },
  voltage: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: ClipboardList, apps: LayoutGrid },
  stillwater: { today: House, remote: Tv, media: Music, "home-control": Sun, board: ClipboardList, apps: LayoutGrid },
  playhouse: { today: House, remote: Tv, media: Music, "home-control": SlidersHorizontal, board: Clipboard, apps: LayoutGrid }
};

interface DockBarProps {
  active: ModuleId;
  conceptTheme?: ConceptThemeId;
  layout?: "single-row" | "two-row" | "wrapped";
  actionsEnabled?: boolean;
  onNavigate: (id: ModuleId) => void;
}

export function DockBar({ active, conceptTheme, layout = "single-row", actionsEnabled = true, onNavigate }: DockBarProps): JSX.Element {
  const controlCount = dockModules.length;
  const layoutStyle = {
    gridTemplateColumns: layout === "wrapped"
      ? `repeat(auto-fit, minmax(${dockMinimumPhysicalTargetPx}px, 1fr))`
      : layout === "two-row"
        ? `repeat(3, minmax(${dockMinimumPhysicalTargetPx}px, 1fr))`
        : `repeat(${controlCount}, minmax(0, 1fr))`,
    "--wt-dock-physical-height": `${dockPhysicalHeightPx}px`,
    "--wt-dock-min-physical-target": `${dockMinimumPhysicalTargetPx}px`,
    "--wt-dock-padding-x": `${dockHorizontalPaddingCssPx}px`,
    "--wt-dock-padding-y": `${dockVerticalPaddingCssPx}px`,
    "--wt-dock-gap": `${dockGapCssPx}px`
  } as CSSProperties;
  return (
    <nav className="dock-bar" aria-label="WallTouch apps" data-dock-label-layout={layout} style={layoutStyle}>
      {dockModules.map((id) => {
        const item = moduleMeta[id];
        const Icon = conceptTheme ? conceptDockIcons[conceptTheme][id] : item.icon;
        return (
          <Pressable
            className={`dock-button dock-${id} ${active === id ? "selected" : ""}`}
            key={id}
            disabled={!actionsEnabled}
            onClick={() => onNavigate(id)}
            aria-current={active === id ? "page" : undefined}
            aria-label={item.label}
            data-primary-return={id === "today" ? "true" : undefined}
          >
            <span className="dock-icon-wrap">
              <Icon aria-hidden="true" />
            </span>
            <span>{item.shortLabel}</span>
          </Pressable>
        );
      })}
    </nav>
  );
}
