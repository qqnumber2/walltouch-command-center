import { useEffect, useRef, useState, type JSX, type PointerEvent, type ReactNode } from "react";
import { Pencil, Sparkles, Plus, Undo2 } from "lucide-react";
import { defaultHomeWidgets, defaultWidgetsForTheme, homeWidgetsSchema, minimumWidgetHeight, packWidgets, reorderWidget, resizeWidget, widgetLabels, widgetMinimumWidth, type HomeCalendarMode, type HomeTasksMode, type HomeWidget, type HomeWidgetId, type HomeWidgets as Layout, type HomeWidgetsApi, type HomeWidgetWidth } from "../../../shared/homeWidgets";
import type { WallTouchSnapshot } from "../../../shared/contracts";
import { isConceptTheme, isPurposeTheme, isWorldTheme, type VisualThemeId } from "../../../shared/themeContracts";
import type { SpotifyCommand } from "../../../shared/spotify";
import type { TodayViewModel } from "../today/TodayViewModel";
import type { TodayInteractions } from "../today/TodayInteractions";
import { WeatherScene, AgendaList, TaskList, BriefingPanel, PortfolioPanel, RecipeMoment, PhotoMoment, HouseStatusStrip } from "../today/modules/TodayModules";
import { HomeThemedClock } from "./HomeThemedClock";
import { HomeSpotifyWidget } from "./HomeSpotifyWidget";
import { Pressable } from "../../shared/interaction/Pressable";
import { AuthoredWidgetPreview, findHomeWidgetId, type AuthoredResizeCommit } from "./AuthoredWidgetPreview";
import { WidgetManipulationHandle, type WidgetManipulationDelta } from "./WidgetManipulationHandle";
import { resizeWidgetFromPointer } from "./widgetResizeGeometry";
import { findWidgetDragTarget, type WidgetDragRect } from "./widgetDragTarget";
import { HomeTasksWidgetProvider, type HomeTasksDataApi } from "./HomeTasksWidgetContext";
import { HomeCalendarWidgetProvider, type HomeCalendarDataApi } from "./HomeCalendarWidgetContext";
import { installHomeScrollHandoff } from "./homeScrollHandoff";
import { flushStudioHomeBoard, StudioHomeBoard } from "../today/compositions/concepts/StudioHomeBoard";
import "./home-widgets.css";
import "./home-widget-themes.css";
import "./home-widget-materials.css";

interface Props {
  api?: HomeWidgetsApi & Partial<HomeTasksDataApi> & Partial<HomeCalendarDataApi>;
  visualTheme: VisualThemeId;
  model: TodayViewModel;
  snapshot: WallTouchSnapshot;
  interactions: TodayInteractions;
  children: ReactNode;
  customBackdrop?: ReactNode;
  onSpotifyCommand?: (command: SpotifyCommand) => Promise<void>;
  onRefreshSpotify?: () => Promise<void>;
  reducedMotion?: boolean;
  suspended?: boolean;
}

interface HoldState {
  timer: ReturnType<typeof setTimeout>;
  pointerId: number;
  x: number;
  y: number;
  widgetId: HomeWidgetId;
}

type ResizeEdge = "right" | "bottom" | "corner";
type Arrangement = Pick<Layout, "customized" | "widgets">;

export function HomeWidgets({ api, visualTheme, model, snapshot, interactions, children, customBackdrop, onSpotifyCommand, onRefreshSpotify, reducedMotion, suspended }: Props): JSX.Element {
  const [savedBase, setSaved] = useState<Layout>(defaultHomeWidgets);
  const saved = isConceptTheme(visualTheme) ? { ...savedBase, ...(savedBase.themeLayouts?.[visualTheme] ?? { customized: false, ...(isPurposeTheme(visualTheme) || isWorldTheme(visualTheme) ? { widgets: defaultWidgetsForTheme(visualTheme) } : {}) }) } : savedBase;
  const [draft, setDraft] = useState<Layout | null>(null);
  const [selected, setSelected] = useState<HomeWidgetId | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [undoArrangement, setUndoArrangement] = useState<Arrangement | null>(null);
  const [undoPending, setUndoPending] = useState(false);
  const [message, setMessage] = useState("");
  const [dropTarget, setDropTarget] = useState<HomeWidgetId | null>(null);
  const [narrow, setNarrow] = useState(() => window.matchMedia?.("(max-width: 620px)").matches ?? false);
  const grid = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const hold = useRef<HoldState | null>(null);
  const suppressPointer = useRef<number | null>(null);
  const suppressClick = useRef(false);
  const mounted = useRef(true);
  const writePending = useRef(false);
  const resizeStart = useRef<Layout | null>(null);
  const moveRects = useRef<readonly WidgetDragRect[] | null>(null);
  useEffect(() => { if (host.current) return installHomeScrollHandoff(host.current); }, []);

  const cancelHold = (): void => {
    if (hold.current) clearTimeout(hold.current.timer);
    hold.current = null;
  };

  useEffect(() => {
    const media = window.matchMedia?.("(max-width: 620px)");
    if (!media) return;
    const update = () => setNarrow(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const resetGesture = (): void => { cancelHold(); suppressPointer.current = null; suppressClick.current = false; };
    const hidden = (): void => { if (document.visibilityState === "hidden") resetGesture(); };
    const secondContact = (event: globalThis.PointerEvent): void => {
      if (hold.current && event.pointerId !== hold.current.pointerId) cancelHold();
    };
    window.addEventListener("pointerdown", secondContact, true);
    window.addEventListener("blur", resetGesture);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pointerdown", secondContact, true);
      window.removeEventListener("blur", resetGesture);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);

  useEffect(() => {
    let current = true;
    mounted.current = true;
    const load = async (): Promise<void> => {
      try {
        const next = api ? await api.getHomeWidgets() : homeWidgetsSchema.parse(JSON.parse(localStorage.getItem("walltouch-home-widgets") ?? JSON.stringify(defaultHomeWidgets)));
        if (current) { setSaved(homeWidgetsSchema.parse(next)); setLoaded(true); }
      } catch {
        if (current) setMessage("Home layout could not be loaded. Reopen Home to retry; your saved layout has not been changed.");
      }
    };
    void load();
    return () => { current = false; mounted.current = false; cancelHold(); };
  }, [api]);

  const begin = async (widgetId: HomeWidgetId | null = null): Promise<void> => {
    if (!loaded || busy || writePending.current) return;
    if (!await flushStudioHomeBoard()) { setMessage("Save the drawing board before editing Home. Your drawing is still open."); return; }
    setDraft({ ...saved });
    setSelected(widgetId);
    setMessage("");
  };

  const onHold = (event: PointerEvent<HTMLElement>): void => {
    if (event.target instanceof Element && event.target.closest("dialog, input, textarea, select, [data-studio-board], [data-wt-contact-owner], canvas")) return;
    if (draft || !loaded || busy || writePending.current || event.button !== 0) return;
    if (!event.isPrimary || (hold.current && hold.current.pointerId !== event.pointerId)) {
      cancelHold();
      return;
    }
    const widgetId = findHomeWidgetId(event.target);
    if (!widgetId) return;
    cancelHold();
    const pointerId = event.pointerId;
    hold.current = {
      pointerId,
      x: event.clientX,
      y: event.clientY,
      widgetId,
      timer: setTimeout(() => {
        const pending = hold.current;
        if (!pending || pending.pointerId !== pointerId) return;
        hold.current = null;
        suppressPointer.current = pointerId;
        suppressClick.current = true;
        void begin(pending.widgetId);
      }, 600)
    };
  };

  const releaseHold = (event: PointerEvent<HTMLElement>): void => {
    const suppress = suppressPointer.current === event.pointerId;
    cancelHold();
    if (!suppress) return;
    suppressPointer.current = null;
    event.preventDefault();
    event.stopPropagation();
    window.setTimeout(() => { suppressClick.current = false; }, 0);
  };

  const save = async (): Promise<void> => {
    if (!draft || busy || writePending.current) return;
    if (sameArrangement(draft, saved)) {
      setDraft(null); setSelected(null); setMessage("Layout unchanged"); return;
    }
    writePending.current = true;
    setBusy(true); setMessage("");
    try {
      const proposed = themeStorageLayout(savedBase, draft, visualTheme);
      const next = homeWidgetsSchema.parse(api ? await api.saveHomeWidgets(proposed) : { ...proposed, revision: saved.revision + 1 });
      if (!api) localStorage.setItem("walltouch-home-widgets", JSON.stringify(next));
      if (mounted.current) {
        setUndoArrangement({ customized: saved.customized, widgets: saved.widgets });
        setSaved(next); setDraft(null); setSelected(null); setMessage("Layout saved");
      }
    } catch {
      if (mounted.current) setMessage("Layout was not saved. Your previous layout is safe. Cancel and reopen the editor to retry.");
    } finally {
      writePending.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const undoLayout = async (): Promise<void> => {
    if (!undoArrangement || !loaded || draft || busy || writePending.current) return;
    writePending.current = true;
    setBusy(true); setUndoPending(true); setMessage("");
    try {
      // Undo only placement, size, and visibility. Keep the latest revision and
      // calendar/tasks choices, including changes made after the arrangement.
      const proposed = themeStorageLayout(savedBase, { ...saved, ...undoArrangement }, visualTheme);
      const next = homeWidgetsSchema.parse(api ? await api.saveHomeWidgets(proposed) : { ...proposed, revision: saved.revision + 1 });
      if (!api) localStorage.setItem("walltouch-home-widgets", JSON.stringify(next));
      if (mounted.current) {
        setSaved(next); setUndoArrangement(null); setMessage("Previous layout restored");
      }
    } catch {
      if (mounted.current) setMessage("Layout was not restored. Your current layout is unchanged. Try Undo layout again.");
    } finally {
      writePending.current = false;
      if (mounted.current) { setBusy(false); setUndoPending(false); }
    }
  };

  const persistMode = async (change: Partial<Pick<Layout, "tasksMode" | "calendarMode">>): Promise<void> => {
    if (!loaded || busy || draft || writePending.current) return;
    const proposed = themeStorageLayout(savedBase, { ...saved, ...change }, visualTheme);
    if (proposed.tasksMode === saved.tasksMode && proposed.calendarMode === saved.calendarMode) return;
    writePending.current = true;
    setBusy(true); setMessage("");
    try {
      const next = homeWidgetsSchema.parse(api ? await api.saveHomeWidgets(proposed) : { ...proposed, revision: saved.revision + 1 });
      if (!api) localStorage.setItem("walltouch-home-widgets", JSON.stringify(next));
      if (mounted.current) setSaved(next);
    } catch {
      if (mounted.current) setMessage("The widget choice was not saved. Your previous choice is unchanged. Try again.");
    } finally {
      writePending.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const changeTasksMode = (tasksMode: HomeTasksMode): void => { void persistMode({ tasksMode }); };
  const changeCalendarMode = (calendarMode: HomeCalendarMode): void => { void persistMode({ calendarMode }); };
  const layout = draft ?? saved;
  const chosenRaw = layout.widgets.find(item => item.id === selected);
  const chosen = chosenRaw ? { ...chosenRaw, height: Math.max(chosenRaw.height, minimumWidgetHeight(chosenRaw.id, layout.calendarMode)), width: Math.max(chosenRaw.width, widgetMinimumWidth[chosenRaw.id]) as HomeWidgetWidth } : undefined;

  const updateSize = (id: HomeWidgetId, width: HomeWidgetWidth, height: number): void => {
    if (!draft || busy) return;
    const previous = draft.widgets.find(item => item.id === id);
    const nextHeight = Math.max(minimumWidgetHeight(id, draft.calendarMode), Math.min(6, Math.round(height)));
    const nextWidth = Math.max(widgetMinimumWidth[id], Math.min(4, width)) as HomeWidgetWidth;
    if (previous?.width === nextWidth && Math.max(previous.height, minimumWidgetHeight(id, draft.calendarMode)) === nextHeight) return;
    setDraft(resizeWidget(draft, id, nextWidth, nextHeight));
  };
  const setSize = (width: HomeWidgetWidth, height: number): void => { if (selected) updateSize(selected, width, height); };

  const moveRelative = (direction: -1 | 1): void => {
    if (!selected || !draft || busy) return;
    const visible = draft.widgets.filter(item => item.visible);
    const index = visible.findIndex(item => item.id === selected);
    const target = visible[index + direction];
    if (target) setDraft(reorderWidget(draft, selected, target.id, direction > 0 ? "after" : "before"));
  };

  const targetFor = (item: HomeWidget, delta: WidgetManipulationDelta): HomeWidgetId | null => {
    if (!grid.current) return null;
    const rects = moveRects.current ?? [...grid.current.querySelectorAll<HTMLElement>("[data-home-widget]")].map(card => {
      const { left, top, width, height } = card.getBoundingClientRect();
      return { id: card.dataset.homeWidget!, left, top, width, height };
    });
    return findWidgetDragTarget(item.id, rects, delta) as HomeWidgetId | null;
  };

  const beginMove = (): void => {
    if (!grid.current) return;
    moveRects.current = [...grid.current.querySelectorAll<HTMLElement>("[data-home-widget]")].map(card => {
      const { left, top, width, height } = card.getBoundingClientRect();
      return { id: card.dataset.homeWidget!, left, top, width, height };
    });
  };

  const commitMove = (item: HomeWidget, delta: WidgetManipulationDelta): void => {
    if (!draft || busy) return;
    const target = targetFor(item, delta);
    moveRects.current = null;
    setDropTarget(null);
    if (!target) return;
    const currentIndex = draft.widgets.findIndex(widget => widget.id === item.id);
    const targetIndex = draft.widgets.findIndex(widget => widget.id === target);
    setDraft(reorderWidget(draft, item.id, target, targetIndex > currentIndex ? "after" : "before"));
  };

  const beginResize = (): void => {
    if (draft) resizeStart.current = draft;
  };
  const previewResize = (id: HomeWidgetId, delta: WidgetManipulationDelta, edge: ResizeEdge): void => {
    const start = resizeStart.current;
    if (!start || !grid.current) return;
    setDraft(resizedLayout(start, id, delta, edge, gridMetrics(grid.current)));
  };
  const commitResize = (id: HomeWidgetId, delta: WidgetManipulationDelta, edge: ResizeEdge): void => {
    const start = resizeStart.current;
    resizeStart.current = null;
    if (!start || !grid.current) return;
    setDraft(resizedLayout(start, id, delta, edge, gridMetrics(grid.current)));
  };
  const cancelResize = (): void => {
    if (resizeStart.current) setDraft(resizeStart.current);
    resizeStart.current = null;
  };

  const commitAuthoredMove = (id: HomeWidgetId, target: HomeWidgetId): void => {
    if (!draft || busy) return;
    const currentIndex = draft.widgets.findIndex(widget => widget.id === id);
    const targetIndex = draft.widgets.findIndex(widget => widget.id === target);
    setDraft(reorderWidget(draft, id, target, targetIndex > currentIndex ? "after" : "before"));
  };
  const commitAuthoredResize = (id: HomeWidgetId, change: AuthoredResizeCommit): void => {
    if (!draft || busy) return;
    const item = draft.widgets.find(widget => widget.id === id);
    if (!item) return;
    const effectiveHeight = Math.max(item.height, minimumWidgetHeight(id, draft.calendarMode));
    const metrics = {
      gridWidth: Math.max(4, change.bounds.width / item.width * 4),
      columnGap: 0,
      rowHeight: Math.max(1, change.bounds.height / effectiveHeight),
      rowGap: 0,
      narrow
    };
    const next = resizedLayout(draft, id, change.delta, change.edge, metrics);
    const resized = next.widgets.find(widget => widget.id === id)!;
    if (resized.width !== item.width || resized.height !== item.height) setDraft(next);
  };

  const renderWidget = (item: HomeWidget): ReactNode => {
    switch (item.id) {
      case "clock": return <HomeThemedClock hero={model.hero} visualTheme={visualTheme} />;
      case "weather": return <WeatherScene hero={model.hero} variant="canopy" onOpen={interactions.openWeather} onChooseLocation={() => interactions.openRoute("settings")} />;
      case "calendar": return <AgendaList schedule={{ ...model.schedule, entries: model.schedule.entries.slice(0, Math.max(1, item.height - 1)) }} interactions={interactions} variant="glass" />;
      case "tasks": return <TaskList tasks={model.tasks} interactions={interactions} variant="glass" />;
      case "news": return <BriefingPanel headlines={model.signals.headlines.slice(0, Math.max(1, item.height - 1))} interactions={interactions} variant="glass" />;
      case "portfolio": return <PortfolioPanel portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="glass" onOpen={() => interactions.openRoute("robinhood")} />;
      case "recipes": return model.living.recipe ? <RecipeMoment recipe={model.living.recipe} interactions={interactions} variant="glass" /> : <WidgetEmpty title="Recipes" detail="Add a recipe to your kitchen library" onOpen={() => interactions.openRoute("recipes")} />;
      case "photos": return model.living.photo ? <PhotoMoment photo={model.living.photo} variant="glass" onOpen={() => interactions.openRoute("photos")} /> : <WidgetEmpty title="Family photos" detail="Choose your photos folder" onOpen={() => interactions.openRoute("photos")} />;
      case "house": return <HouseStatusStrip items={model.quickControls.items} variant="glass" onOpenModule={() => interactions.openRoute("home-control")} onOpen={item => interactions.selectQuickControl?.(item.id)} />;
      case "spotify": return <HomeSpotifyWidget media={snapshot.media} connection={snapshot.connections.spotify} onOpen={section => interactions.openSpotify ? interactions.openSpotify(section) : interactions.openRoute("media")} onCommand={onSpotifyCommand} onRefresh={onRefreshSpotify} reducedMotion={reducedMotion} suspended={suspended} />;
      case "ai": return <WidgetEmpty title="Ask AI" detail="Ask a question, plan a meal, or get ideas" icon={<Sparkles />} onOpen={() => interactions.openRoute("chatgpt")} />;
    }
  };

  return <div ref={host} className="home-widgets-host" data-widget-theme={visualTheme} data-home-editing={draft ? "true" : undefined}
    onPointerDownCapture={onHold} onPointerUpCapture={releaseHold}
    onPointerCancelCapture={event => { if (suppressPointer.current === event.pointerId) { suppressPointer.current = null; suppressClick.current = false; } cancelHold(); }}
    onPointerMoveCapture={event => { if (hold.current?.pointerId === event.pointerId && Math.hypot(event.clientX - hold.current.x, event.clientY - hold.current.y) > 8) cancelHold(); }}
    onClickCapture={event => { if (suppressClick.current) { suppressClick.current = false; event.preventDefault(); event.stopPropagation(); } }}>
    <HomeCalendarWidgetProvider mode={layout.calendarMode} disabled={!loaded || busy || Boolean(draft)} changeMode={changeCalendarMode} api={api} refreshKey={snapshot.today.generatedAt} now={new Date(snapshot.today.generatedAt)} timeZone={snapshot.today.timeZone}>
      <HomeTasksWidgetProvider mode={layout.tasksMode} disabled={!loaded || busy || Boolean(draft)} changeMode={changeTasksMode} api={api} refreshKey={snapshot.today.generatedAt}>
        {!draft && <div className="home-edit-entry">
          {undoArrangement && <Pressable className="home-layout-undo" aria-label="Undo layout" disabled={!loaded || busy} onClick={() => void undoLayout()}><Undo2 aria-hidden="true" />{undoPending ? "Restoring…" : "Undo layout"}</Pressable>}
          <Pressable disabled={!loaded || busy} onClick={() => void begin()}><Pencil aria-hidden="true" /> Edit Home</Pressable>
        </div>}
        {draft && <section className="home-widget-editor" aria-label="Edit Home widgets">
          <div className="home-widget-toolbar"><strong>Edit Home</strong><span>{draft.customized ? "Drag to arrange · resize to fit" : "Select a widget to customize"}</span><Pressable disabled={busy} onClick={() => { setDraft(null); setSelected(null); setDropTarget(null); resizeStart.current = null; setMessage(""); }}>Cancel editing</Pressable><Pressable disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save layout"}</Pressable></div>
          <label className="home-widget-picker">Choose widget<select value={selected ?? ""} disabled={busy} onChange={event => setSelected(event.target.value as HomeWidgetId)}><option value="" disabled>Select a widget</option>{draft.widgets.filter(item => item.visible).map(item => <option key={item.id} value={item.id}>{widgetLabels[item.id]}</option>)}</select></label>
          {!draft.customized && <p className="home-widget-hint">Your theme layout stays unchanged until you move, resize, add, or hide a widget.</p>}
          {visualTheme === "playhouse" && <p className="home-widget-hint">Choose Use theme layout to restore the original calendar, Tasks and music arrangement. Your drawings remain available in Board.</p>}
          {narrow && <p className="home-widget-hint">Widgets use full width on this narrow screen. Height remains adjustable; saved widths return on a wider screen.</p>}
          <div className="home-widget-options">
            {chosen && <><strong>{widgetLabels[chosen.id]}</strong><Pressable disabled={busy || draft.widgets.filter(item => item.visible)[0]?.id === chosen.id} onClick={() => moveRelative(-1)}>Move earlier</Pressable><Pressable disabled={busy || draft.widgets.filter(item => item.visible).at(-1)?.id === chosen.id} onClick={() => moveRelative(1)}>Move later</Pressable><Pressable disabled={busy || narrow || widgetMinimumWidth[chosen.id] > 1} aria-pressed={!narrow && chosen.width === 1} onClick={() => setSize(1, chosen.height)}>One column</Pressable><Pressable disabled={busy || narrow || widgetMinimumWidth[chosen.id] > 2} aria-pressed={!narrow && chosen.width === 2} onClick={() => setSize(2, chosen.height)}>Half width</Pressable><Pressable disabled={busy || narrow} aria-pressed={!narrow && chosen.width === 3} onClick={() => setSize(3, chosen.height)}>Three columns</Pressable><Pressable disabled={busy || narrow} aria-pressed={narrow || chosen.width === 4} onClick={() => setSize(4, chosen.height)}>Full width</Pressable><Pressable disabled={busy || chosen.height <= minimumWidgetHeight(chosen.id, draft.calendarMode)} onClick={() => setSize(chosen.width, chosen.height - 1)}>Shorter</Pressable><Pressable disabled={busy || chosen.height >= 6} onClick={() => setSize(chosen.width, chosen.height + 1)}>Taller</Pressable><Pressable disabled={busy} onClick={() => { setDraft({ ...draft, customized: true, widgets: draft.widgets.map(item => item.id === selected ? { ...item, visible: false } : item) }); setSelected(null); }}>Hide widget</Pressable></>}
            <Pressable disabled={busy} onClick={() => { setDraft({ ...structuredClone(defaultHomeWidgets), widgets: defaultWidgetsForTheme(visualTheme), themeLayouts: draft.themeLayouts, customized: true, tasksMode: draft.tasksMode, calendarMode: draft.calendarMode, revision: saved.revision }); setSelected(null); }}>Reset arrangement</Pressable>
            <Pressable disabled={busy} onClick={() => { setDraft({ ...draft, customized: false }); setSelected(null); }}>Use theme layout</Pressable>
          </div>
          <div className="home-widget-add" aria-label="Add widgets">{draft.widgets.filter(item => !item.visible).map(item => <Pressable key={item.id} disabled={busy} onClick={() => { setDraft({ ...draft, customized: true, widgets: draft.widgets.map(widget => widget.id === item.id ? { ...widget, visible: true } : widget) }); setSelected(item.id); }}><Plus aria-hidden="true" />Add {widgetLabels[item.id]}</Pressable>)}</div>
        </section>}
        {message && <p className="home-widget-message" role="status">{message}</p>}
        {layout.customized ? <section className="widget-home" aria-label="Custom Home widgets">{customBackdrop}<div className="home-widget-grid" ref={grid}>{packWidgets(narrow ? layout.widgets.map(item => ({ ...item, width: 4 as const })) : layout.widgets, layout.calendarMode).map(item => <WidgetCard key={item.id} item={item} editing={Boolean(draft)} selected={selected === item.id} busy={busy} dropTarget={dropTarget === item.id} onSelect={() => setSelected(item.id)}
          onMoveStart={beginMove} onMovePreview={delta => setDropTarget(targetFor(item, delta))} onMoveCommit={delta => commitMove(item, delta)} onMoveCancel={() => { moveRects.current = null; setDropTarget(null); }}
          onResizeStart={beginResize} onResizePreview={(delta, edge) => previewResize(item.id, delta, edge)} onResizeCommit={(delta, edge) => commitResize(item.id, delta, edge)} onResizeCancel={cancelResize}>{renderWidget(item)}</WidgetCard>)}</div>{(isWorldTheme(visualTheme) || visualTheme === "living-canopy" || visualTheme === "living-canopy-cinematic") && <section className="custom-home-drawing" aria-label="Drawing board" inert={Boolean(draft)}><StudioHomeBoard onOpenBoard={() => interactions.openRoute("board")} /></section>}</section>
          : draft ? <AuthoredWidgetPreview selected={selected} busy={busy} onSelect={setSelected} onMove={commitAuthoredMove} onResize={commitAuthoredResize}>{children}</AuthoredWidgetPreview>
            : children}
      </HomeTasksWidgetProvider>
    </HomeCalendarWidgetProvider>
  </div>;
}

/** New themes own independent arrangements; legacy/global layouts are retained verbatim. */
function themeStorageLayout(base: Layout, proposed: Layout, theme: VisualThemeId): Layout {
  if (!isConceptTheme(theme)) return proposed;
  return { ...base, tasksMode: proposed.tasksMode, calendarMode: proposed.calendarMode,
    themeLayouts: { ...base.themeLayouts, [theme]: { customized: proposed.customized, widgets: proposed.widgets } } };
}

function sameArrangement(left: Arrangement, right: Arrangement): boolean {
  return left.customized === right.customized && left.widgets.length === right.widgets.length && left.widgets.every((widget, index) => {
    const other = right.widgets[index];
    return other?.id === widget.id && other.width === widget.width && other.height === widget.height && other.visible === widget.visible;
  });
}

function WidgetCard({ item, editing, selected, busy, dropTarget, onSelect, onMoveStart, onMovePreview, onMoveCommit, onMoveCancel, onResizeStart, onResizePreview, onResizeCommit, onResizeCancel, children }: {
  item: HomeWidget & { x: number; y: number };
  editing: boolean;
  selected: boolean;
  busy: boolean;
  dropTarget: boolean;
  onSelect(): void;
  onMoveStart(): void;
  onMovePreview(delta: WidgetManipulationDelta): void;
  onMoveCommit(delta: WidgetManipulationDelta): void;
  onMoveCancel(): void;
  onResizeStart(): void;
  onResizePreview(delta: WidgetManipulationDelta, edge: ResizeEdge): void;
  onResizeCommit(delta: WidgetManipulationDelta, edge: ResizeEdge): void;
  onResizeCancel(): void;
  children: ReactNode;
}): JSX.Element {
  const ref = useRef<HTMLElement>(null);
  return <article ref={ref} className="home-widget-card" data-home-widget={item.id} data-selected={selected || undefined} data-editing={editing || undefined} data-drop-target={dropTarget || undefined} data-widget-width={item.width} data-widget-height={item.height} style={{ gridColumn: `${item.x + 1} / span ${item.width}`, gridRow: `${item.y + 1} / span ${item.height}` }}>
    <div className="home-widget-content" inert={editing}>{children}</div>
    {editing && <><Pressable className="home-widget-select" aria-label={`Select ${widgetLabels[item.id]} widget`} aria-pressed={selected} onClick={onSelect}>{widgetLabels[item.id]}</Pressable>
      <WidgetManipulationHandle className="home-widget-move-handle" label={`Move ${widgetLabels[item.id]} widget`} disabled={busy} targetRef={ref} onStart={onMoveStart} onPreview={onMovePreview} onCommit={onMoveCommit} onCancel={onMoveCancel} />
      {selected && (["right", "bottom", "corner"] as const).map(edge => <WidgetManipulationHandle key={edge} className={`home-widget-resize-handle home-widget-resize-${edge}`} label={`Resize ${edge === "corner" ? "bottom right" : edge} ${widgetLabels[item.id]} widget`} disabled={busy} axis={edge === "right" ? "horizontal" : edge === "bottom" ? "vertical" : "both"} onStart={onResizeStart} onPreview={delta => onResizePreview(delta, edge)} onCommit={delta => onResizeCommit(delta, edge)} onCancel={onResizeCancel} />)}
    </>}
  </article>;
}

function resizedLayout(layout: Layout, id: HomeWidgetId, delta: WidgetManipulationDelta, edge: ResizeEdge, metrics: ReturnType<typeof gridMetrics>): Layout {
  const item = layout.widgets.find(widget => widget.id === id);
  if (!item) return layout;
  const effectiveHeight = Math.max(item.height, minimumWidgetHeight(id, layout.calendarMode));
  const next = resizeWidgetFromPointer({
    ...metrics,
    startWidth: item.width,
    startHeight: effectiveHeight,
    deltaX: edge === "bottom" ? 0 : delta.x,
    deltaY: edge === "right" ? 0 : delta.y,
    minimumWidth: widgetMinimumWidth[id],
    minimumHeight: minimumWidgetHeight(id, layout.calendarMode),
    narrow: metrics.narrow
  });
  if (next.width === item.width && next.height === effectiveHeight) return layout;
  return resizeWidget(layout, id, next.width, next.height);
}

function gridMetrics(element: HTMLElement): { gridWidth: number; columnGap: number; rowHeight: number; rowGap: number; narrow: boolean } {
  const style = getComputedStyle(element);
  const bounds = element.getBoundingClientRect();
  return {
    gridWidth: element.clientWidth || bounds.width || 400,
    columnGap: parseCssNumber(style.columnGap, 0),
    rowHeight: parseCssNumber(style.gridAutoRows, 100),
    rowGap: parseCssNumber(style.rowGap, parseCssNumber(style.gap, 0)),
    narrow: window.matchMedia?.("(max-width: 620px)").matches ?? false
  };
}

function parseCssNumber(value: string, fallback: number): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function WidgetEmpty({ title, detail, icon, onOpen }: { title: string; detail: string; icon?: ReactNode; onOpen(): void }): JSX.Element {
  return <Pressable className="home-widget-empty" aria-label={`Open ${title}`} onClick={onOpen}>{icon}<strong>{title}</strong><span>{detail}</span></Pressable>;
}
