import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type JSX } from "react";
import { CalendarDays, ChartLine, Gamepad2, Grid2X2, ListChecks, MessageCircle, Settings, Wifi } from "lucide-react";
import {
  canonicalHomeLayout,
  homeModuleIds,
  interactionFor,
  type HomeLayoutItemV1,
  type HomeLayoutV1,
  type HomeModuleId
} from "../../../shared/homeLayout";
import type { ModuleId, NewsSnapshot, Recipe, WallTouchSnapshot } from "../../../shared/contracts";
import { Pressable } from "../../shared/interaction/Pressable";
import { ArrangeHandle } from "../../shared/interaction/ArrangeHandle";
import { moduleMeta } from "../../shared/moduleMeta";
import { buildLiveHomeGeometryFrame, type LiveHomeGeometryFrame } from "./liveHomeGeometry";
import { logicalGridCellPhysicalSize } from "./homeGridGeometry";

export interface HomeGridProps {
  snapshot: WallTouchSnapshot;
  news: NewsSnapshot;
  recipes: readonly Recipe[];
  layout?: HomeLayoutV1;
  arrangeActive?: boolean;
  arrangeBusy?: boolean;
  selectedModuleId?: HomeModuleId | null;
  dragEnabled?: boolean;
  compactColumns?: 1 | 2;
  onSelectModule?(moduleId: HomeModuleId): void;
  onDragModule?(moduleId: HomeModuleId, deltaPhysicalPx: Readonly<{ x: number; y: number }>, cellPhysicalPx: Readonly<{ width: number; height: number }>): void;
  onGeometryFrame?(frame: LiveHomeGeometryFrame): void;
  onNavigate(id: ModuleId): Promise<void>;
}

function itemAttributes(item: HomeLayoutItemV1): Record<string, string> {
  return {
    "data-grid-x": String(item.x),
    "data-grid-y": String(item.y),
    "data-grid-width": String(item.width),
    "data-grid-height": String(item.height),
    "data-interaction": interactionFor(item).interaction
  };
}

function itemStyle(item: HomeLayoutItemV1): CSSProperties {
  return {
    gridColumn: `${item.x + 1} / span ${item.width}`,
    gridRow: `${item.y + 1} / span ${item.height}`,
    willChange: "transform"
  };
}

function rowMajor(items: readonly HomeLayoutItemV1[]): HomeLayoutItemV1[] {
  return [...items].sort((left, right) => left.y - right.y || left.x - right.x || homeModuleIds.indexOf(left.moduleId) - homeModuleIds.indexOf(right.moduleId));
}

export function HomeGrid({
  snapshot,
  news,
  recipes,
  layout = canonicalHomeLayout,
  arrangeActive = false,
  arrangeBusy = false,
  selectedModuleId = null,
  dragEnabled = true,
  compactColumns = 2,
  onSelectModule,
  onDragModule,
  onGeometryFrame,
  onNavigate
}: HomeGridProps): JSX.Element {
  const [allAppsOpen, setAllAppsOpen] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const privateAppsRef = useRef<HTMLElement>(null);
  const cardElements = useRef(new Map<HomeModuleId, HTMLElement>());
  const visibleItems = rowMajor(layout.activeItems.filter((item) => item.visible));
  const presentation = arrangeActive ? "logical" : "compact";

  useLayoutEffect(() => {
    if (privateAppsRef.current) privateAppsRef.current.inert = arrangeActive;
  }, [arrangeActive]);

  useLayoutEffect(() => {
    if (!onGeometryFrame) return;
    let live = true;
    let frameId: number | null = null;
    const publish = (): void => {
      if (!live) return;
      const grid = gridRef.current;
      const stage = grid?.closest<HTMLElement>("[data-theme-stage]");
      if (!grid || !stage) return;
      const rects = new Map<HomeModuleId, DOMRectReadOnly>();
      for (const [moduleId, element] of cardElements.current) {
        if (element.isConnected) rects.set(moduleId, element.getBoundingClientRect());
      }
      onGeometryFrame(buildLiveHomeGeometryFrame(layout, stage.getBoundingClientRect(), rects));
    };
    const schedule = (): void => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        frameId = null;
        publish();
      });
    };
    publish();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    if (gridRef.current) observer?.observe(gridRef.current);
    for (const element of cardElements.current.values()) observer?.observe(element);
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    return () => {
      live = false;
      if (frameId !== null) cancelAnimationFrame(frameId);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
    };
  }, [layout, onGeometryFrame]);

  const setCardRef = useCallback((moduleId: HomeModuleId, element: HTMLElement | null): void => {
    if (element) cardElements.current.set(moduleId, element);
    else cardElements.current.delete(moduleId);
  }, []);

  return (
    <section className="portrait-home-layout" aria-label="Portrait Home" data-home-layout="four-by-twelve" data-home-density="compact" data-home-presentation={presentation}>
      <div ref={gridRef} className="portrait-home-grid" data-home-customizable-grid data-home-presentation={presentation} data-home-grid-rows={presentation === "logical" ? "uniform-12" : "content"} data-home-compact-columns={compactColumns} data-arrange-active={arrangeActive ? "true" : "false"}>
        {visibleItems.map((item) => (
          <HomeModuleCard
            key={item.moduleId}
            item={item}
            snapshot={snapshot}
            news={news}
            recipes={recipes}
            compactColumns={compactColumns}
            arrangeActive={arrangeActive}
            arrangeBusy={arrangeBusy}
            selected={selectedModuleId === item.moduleId}
            dragEnabled={dragEnabled}
            cardRef={(element) => setCardRef(item.moduleId, element)}
            onSelect={() => onSelectModule?.(item.moduleId)}
            onDrag={(delta) => {
              const bounds = gridRef.current?.getBoundingClientRect();
              if (!bounds) return;
              const cellPhysicalPx = logicalGridCellPhysicalSize(bounds, window.devicePixelRatio);
              if (!cellPhysicalPx) return;
              onDragModule?.(item.moduleId, delta, cellPhysicalPx);
            }}
            onNavigate={onNavigate}
          />
        ))}
      </div>
      <section ref={privateAppsRef} data-home-zone="private-apps" data-testid="home-zone-private-apps">
        <h2>Apps</h2>
        <Pressable data-touch-trial-workflow="provider-launch" disabled={arrangeActive} onClick={() => void onNavigate("robinhood")}><ChartLine className="home-app-icon" aria-hidden="true" /><span>Robinhood</span></Pressable>
        <Pressable data-touch-trial-workflow="provider-launch" disabled={arrangeActive} onClick={() => void onNavigate("chatgpt")}><MessageCircle className="home-app-icon" aria-hidden="true" /><span>ChatGPT</span></Pressable>
        <Pressable data-touch-trial-workflow="provider-launch" disabled={arrangeActive} onClick={() => void onNavigate("pokemon")}><Gamepad2 className="home-app-icon" aria-hidden="true" /><span>Pokemon</span></Pressable>
        <Pressable disabled={arrangeActive} onClick={() => void onNavigate("settings")}><Settings className="home-app-icon" aria-hidden="true" /><span>Settings</span></Pressable>
        <Pressable disabled={arrangeActive} aria-expanded={allAppsOpen} onClick={() => setAllAppsOpen((open) => !open)}><Grid2X2 className="home-app-icon" aria-hidden="true" /><span>All Apps</span></Pressable>
        {allAppsOpen && !arrangeActive && <div aria-label="All Apps" data-all-apps>{Object.entries(moduleMeta).map(([id, item]) => <Pressable key={id} onClick={() => void onNavigate(id as ModuleId)}>{item.label}</Pressable>)}</div>}
      </section>
    </section>
  );
}

interface HomeModuleCardProps {
  item: HomeLayoutItemV1;
  snapshot: WallTouchSnapshot;
  news: NewsSnapshot;
  recipes: readonly Recipe[];
  compactColumns: 1 | 2;
  arrangeActive: boolean;
  arrangeBusy: boolean;
  selected: boolean;
  dragEnabled: boolean;
  cardRef(element: HTMLElement | null): void;
  onSelect(): void;
  onDrag(delta: Readonly<{ x: number; y: number }>): void;
  onNavigate(id: ModuleId): Promise<void>;
}

function HomeModuleCard({ item, snapshot, news, recipes, compactColumns, arrangeActive, arrangeBusy, selected, dragEnabled, cardRef, onSelect, onDrag, onNavigate }: HomeModuleCardProps): JSX.Element {
  const statusColumns = compactColumns;
  const localRef = useRef<HTMLElement | null>(null);
  const assignRef = (element: HTMLElement | null): void => {
    localRef.current = element;
    cardRef(element);
  };
  const shared = {
    ref: assignRef,
    "data-home-module": item.moduleId,
    "data-arrange-selected": selected ? "true" : "false",
    style: itemStyle(item),
    ...itemAttributes(item)
  };
  const arrangeControls = arrangeActive ? (
    <div className="home-card-arrange-controls">
      <Pressable disabled={arrangeBusy} aria-pressed={selected} onClick={onSelect}>Select {labelFor(item.moduleId)}</Pressable>
      {selected && <ArrangeHandle enabled={dragEnabled && !arrangeBusy} dragTargetRef={localRef} onMove={onDrag} label={`Drag ${labelFor(item.moduleId)}`} />}
    </div>
  ) : null;

  if (item.moduleId === "today") {
    return <section {...shared} data-home-zone="primary" data-testid="home-zone-primary"><h2>Today</h2><div className="home-status-grid" data-home-status-columns={statusColumns}>
      <div data-testid="home-status-row"><CalendarDays aria-hidden="true" /><span><b>Calendar</b><small>Ready</small></span></div>
      <div data-testid="home-status-row"><ListChecks aria-hidden="true" /><span><b>To-do</b><small>Ready</small></span></div>
      <div data-testid="home-status-row"><Wifi aria-hidden="true" /><span><b>Connection</b><small>{snapshot.online ? "Online" : "Offline"}</small></span></div>
      <div data-testid="home-status-row"><ChartLine aria-hidden="true" /><span><b>WallTouch</b><small>Ready</small></span></div>
    </div>{arrangeControls}</section>;
  }
  if (item.moduleId === "news") {
    return <section {...shared} data-home-zone="briefing" data-testid="home-zone-briefing"><h2>News briefing</h2><div className="home-briefing-list">{news.items.length ? news.items.slice(0, 3).map((entry) => <article key={entry.id} className="home-briefing-row"><strong>{entry.title}</strong><span>{entry.source}{entry.publishedAt ? ` · ${new Date(entry.publishedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}</span></article>) : <p className="home-briefing-empty">No cached headlines yet. Open News and refresh the configured feed.</p>}</div><p data-secondary-summary="true">{news.stale ? "Cached briefing" : "Current briefing"}</p>{arrangeControls}</section>;
  }
  if (item.moduleId === "photos") {
    return <article {...shared} data-testid="home-module-photos"><h2>Photos</h2><p className="home-library-status" data-secondary-summary="true">Local library available</p><Pressable disabled={arrangeActive} onClick={() => void onNavigate("photos")}>Open photos</Pressable>{arrangeControls}</article>;
  }
  return <article {...shared} data-testid="home-module-recipes"><h2>Recipes</h2>{recipes.length > 0 && <p className="home-recipe-summary"><strong>{recipes[0].title}</strong><small>{recipes.length} recipe{recipes.length === 1 ? "" : "s"} in collection</small></p>}<Pressable disabled={arrangeActive} onClick={() => void onNavigate("recipes")}>Open recipes{recipes.length ? ` (${recipes.length})` : ""}</Pressable>{arrangeControls}</article>;
}

function labelFor(moduleId: HomeModuleId): string {
  return moduleId[0].toUpperCase() + moduleId.slice(1);
}
