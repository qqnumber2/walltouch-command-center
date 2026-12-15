import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { widgetLabels, type HomeWidgetId } from "../../../shared/homeWidgets";
import { Pressable } from "../../shared/interaction/Pressable";
import { WidgetManipulationHandle, type WidgetManipulationDelta } from "./WidgetManipulationHandle";
import { findWidgetDragTarget } from "./widgetDragTarget";

export const authoredWidgetSelectors: Partial<Record<HomeWidgetId, string>> = {
  clock: ".today-hero-clock", weather: ".today-weather-scene", house: ".today-house-status-strip",
  calendar: ".today-agenda-list, .world-calendar-grid", tasks: ".today-task-list", news: ".today-briefing-panel",
  portfolio: ".today-portfolio-panel", recipes: ".today-recipe-moment", photos: ".today-photo-moment",
  spotify: ".today-spotify-mini, .concept-media"
};

export function findHomeWidgetId(target: EventTarget | null): HomeWidgetId | null {
  if (!(target instanceof Element)) return null;
  const card = target.closest<HTMLElement>("[data-home-widget]");
  if (card?.dataset.homeWidget) return card.dataset.homeWidget as HomeWidgetId;
  for (const [id, selector] of Object.entries(authoredWidgetSelectors)) {
    if (target.closest(selector)) return id as HomeWidgetId;
  }
  return null;
}

interface Slot { id: HomeWidgetId; left: number; top: number; width: number; height: number }
export interface AuthoredResizeCommit { delta: WidgetManipulationDelta; edge: "right" | "bottom" | "corner"; bounds: Pick<Slot, "width" | "height"> }
interface OriginalVisual { element: HTMLElement; translate: string; scale: string; transformOrigin: string }

/** Selection and live previews stay on the authored composition until a meaningful manipulation commits. */
export function AuthoredWidgetPreview({ children, selected, busy, onSelect, onMove, onResize }: {
  children: ReactNode;
  selected: HomeWidgetId | null;
  busy: boolean;
  onSelect(id: HomeWidgetId): void;
  onMove(id: HomeWidgetId, target: HomeWidgetId): void;
  onResize(id: HomeWidgetId, change: AuthoredResizeCommit): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLDivElement>(null);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [dropTarget, setDropTarget] = useState<HomeWidgetId | null>(null);
  const [resizePreview, setResizePreview] = useState<{ id: HomeWidgetId; delta: WidgetManipulationDelta; edge: AuthoredResizeCommit["edge"] } | null>(null);
  const originalVisuals = useRef(new Map<HomeWidgetId, OriginalVisual>());
  const measureRef = useRef<() => void>(() => undefined);
  useEffect(() => () => {
    for (const original of originalVisuals.current.values()) restoreVisual(original);
    originalVisuals.current.clear();
  }, []);
  useLayoutEffect(() => {
    const host = root.current;
    if (!host) return;
    let active = true;
    const measure = () => {
      if (!active || originalVisuals.current.size > 0) return;
      const bounds = host.getBoundingClientRect();
      const next: Slot[] = [];
      for (const [id, selector] of Object.entries(authoredWidgetSelectors)) {
        const element = host.querySelector(selector);
        const rect = element?.getBoundingClientRect();
        if (rect && (rect.width > 0 || id === selected) && (rect.height > 0 || id === selected)) {
          next.push({ id: id as HomeWidgetId, left: rect.left - bounds.left, top: rect.top - bounds.top, width: Math.max(48, rect.width), height: Math.max(48, rect.height) });
        }
      }
      setSlots(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
    };
    measureRef.current = measure;
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(host);
    for (const selector of Object.values(authoredWidgetSelectors)) { const element = host.querySelector(selector); if (element) observer?.observe(element); }
    window.addEventListener("resize", measure);
    void document.fonts?.ready.then(measure);
    return () => {
      active = false;
      if (measureRef.current === measure) measureRef.current = () => undefined;
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [children, selected]);
  return <div ref={root} className="home-authored-preview">
    <div inert>{children}</div>
    {slots.map(slot => {
      const isSelected = selected === slot.id;
      const preview = resizePreview?.id === slot.id ? resizeStyle(slot, resizePreview.delta, resizePreview.edge) : {};
      return <div ref={isSelected ? overlay : undefined} key={slot.id} className="home-authored-select" style={{ left: slot.left, top: slot.top, width: slot.width, height: slot.height, ...preview }}
        data-authored-widget={slot.id} data-home-widget={slot.id} data-selected={isSelected || undefined} data-drop-target={dropTarget === slot.id || undefined}>
        <Pressable className="home-authored-select-surface" disabled={busy} aria-label={`Select ${widgetLabels[slot.id]} widget`} aria-pressed={isSelected} onClick={() => onSelect(slot.id)}><span>{widgetLabels[slot.id]}</span></Pressable>
        {isSelected && <>
          <WidgetManipulationHandle className="home-widget-move-handle" label={`Move ${widgetLabels[slot.id]} widget`} disabled={busy} targetRef={overlay}
            onPreview={delta => { previewMove(slot.id, delta); setDropTarget(findAuthoredTarget(slot.id, slots, delta)); }}
            onCommit={delta => { const target = findAuthoredTarget(slot.id, slots, delta); clearVisual(slot.id); setDropTarget(null); if (target) onMove(slot.id, target); }}
            onCancel={() => { clearVisual(slot.id); setDropTarget(null); }} />
          <ResizeHandles id={slot.id} busy={busy} slot={slot} setPreview={setResizePreview} onResize={onResize}
            onLivePreview={(delta, edge) => previewResize(slot.id, slot, delta, edge)} onLiveCancel={() => clearVisual(slot.id)} />
        </>}
      </div>;
    })}
  </div>;

  function elementFor(id: HomeWidgetId): HTMLElement | null {
    const selector = authoredWidgetSelectors[id];
    return selector ? root.current?.querySelector<HTMLElement>(selector) ?? null : null;
  }

  function rememberVisual(id: HomeWidgetId): OriginalVisual | null {
    const remembered = originalVisuals.current.get(id);
    if (remembered) return remembered;
    const element = elementFor(id);
    if (!element) return null;
    const original = {
      element,
      translate: element.style.getPropertyValue("translate"),
      scale: element.style.getPropertyValue("scale"),
      transformOrigin: element.style.getPropertyValue("transform-origin")
    };
    originalVisuals.current.set(id, original);
    return original;
  }

  function previewMove(id: HomeWidgetId, delta: WidgetManipulationDelta): void {
    const original = rememberVisual(id);
    original?.element.style.setProperty("translate", `${delta.x}px ${delta.y}px`);
  }

  function previewResize(id: HomeWidgetId, slot: Slot, delta: WidgetManipulationDelta, edge: AuthoredResizeCommit["edge"]): void {
    const original = rememberVisual(id);
    if (!original) return;
    const scaleX = edge === "bottom" ? 1 : Math.max(48, slot.width + delta.x) / slot.width;
    const scaleY = edge === "right" ? 1 : Math.max(48, slot.height + delta.y) / slot.height;
    original.element.style.setProperty("transform-origin", "top left");
    original.element.style.setProperty("scale", `${scaleX} ${scaleY}`);
  }

  function clearVisual(id: HomeWidgetId): void {
    const original = originalVisuals.current.get(id);
    if (!original) return;
    restoreVisual(original);
    originalVisuals.current.delete(id);
    if (originalVisuals.current.size === 0) queueMicrotask(() => measureRef.current());
  }
}

function ResizeHandles({ id, busy, slot, setPreview, onResize, onLivePreview, onLiveCancel }: {
  id: HomeWidgetId;
  busy: boolean;
  slot: Slot;
  setPreview(value: { id: HomeWidgetId; delta: WidgetManipulationDelta; edge: AuthoredResizeCommit["edge"] } | null): void;
  onResize(id: HomeWidgetId, change: AuthoredResizeCommit): void;
  onLivePreview(delta: WidgetManipulationDelta, edge: AuthoredResizeCommit["edge"]): void;
  onLiveCancel(): void;
}) {
  return <>
    {(["right", "bottom", "corner"] as const).map(edge => <WidgetManipulationHandle key={edge} className={`home-widget-resize-handle home-widget-resize-${edge}`}
      label={`Resize ${edge === "corner" ? "bottom right" : edge} ${widgetLabels[id]} widget`} disabled={busy}
      axis={edge === "right" ? "horizontal" : edge === "bottom" ? "vertical" : "both"}
      onPreview={delta => { setPreview({ id, delta, edge }); onLivePreview(delta, edge); }}
      onCommit={delta => { setPreview(null); onLiveCancel(); onResize(id, { delta, edge, bounds: slot }); }}
      onCancel={() => { setPreview(null); onLiveCancel(); }} />)}
  </>;
}

function findAuthoredTarget(id: HomeWidgetId, slots: readonly Slot[], delta: WidgetManipulationDelta): HomeWidgetId | null {
  return findWidgetDragTarget(id, slots, delta) as HomeWidgetId | null;
}

function resizeStyle(slot: Slot, delta: WidgetManipulationDelta, edge: AuthoredResizeCommit["edge"]): CSSProperties {
  return {
    width: edge === "bottom" ? slot.width : Math.max(48, slot.width + delta.x),
    height: edge === "right" ? slot.height : Math.max(48, slot.height + delta.y)
  };
}

function restoreVisual(original: OriginalVisual): void {
  setOrRemove(original.element, "translate", original.translate);
  setOrRemove(original.element, "scale", original.scale);
  setOrRemove(original.element, "transform-origin", original.transformOrigin);
}

function setOrRemove(element: HTMLElement, property: string, value: string): void {
  if (value) element.style.setProperty(property, value);
  else element.style.removeProperty(property);
}
