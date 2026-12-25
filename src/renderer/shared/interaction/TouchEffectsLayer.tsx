import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useBlackout } from "./useBlackout";
import { TouchEffectsEngine, paintTouchEffects, type TouchEffectsMode } from "./touchEffectsEngine";
import "./touch-effects.css";

export function useTouchEffectsAccessibilityPause(): boolean {
  const [queries] = useState(() => [window.matchMedia?.("(prefers-reduced-motion: reduce)"), window.matchMedia?.("(forced-colors: active)")]);
  const [paused, setPaused] = useState(() => queries.some(query => query?.matches));
  useEffect(() => {
    const changed = (): void => setPaused(queries.some(query => query?.matches));
    queries.forEach(query => query?.addEventListener("change", changed));
    return () => queries.forEach(query => query?.removeEventListener("change", changed));
  }, [queries]);
  return paused;
}

interface TouchEffectsLayerProps {
  readonly targetRef?: RefObject<HTMLElement | null>;
  readonly mode?: TouchEffectsMode;
  readonly scope: "app" | "home" | "preview";
  readonly disabled?: boolean;
}

const inactiveTargets = "[inert],[hidden],[aria-hidden='true'],[data-route-page-active='false']";

function displayed(element: Element): boolean {
  if (element.closest(inactiveTargets)) return false;
  for (let current: Element | null = element; current; current = current.parentElement) {
    const style = getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden") return false;
  }
  return true;
}

function activeEffectHost(): Element {
  const keyboards = [...document.querySelectorAll(".wt-touch-keyboard")];
  const keyboard = keyboards.reverse().find(element => displayed(element)
    && (!element.hasAttribute("popover") || element.matches(":popover-open")));
  return keyboard ?? [...document.querySelectorAll("dialog[open]")].reverse().find(displayed) ?? document.body;
}

/** Passive decoration only. WakeGuard and existing controls retain all input authority. */
export function TouchEffectsLayer({ targetRef, mode = "off", scope, disabled = false }: TouchEffectsLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [host, setHost] = useState<Element>(() => document.body);
  const accessibilityPaused = useTouchEffectsAccessibilityPause();
  const blackout = useBlackout();
  const paused = disabled || accessibilityPaused || blackout;
  useEffect(() => {
    if (mode === "off" || paused) return;
    let paintedCanvas: HTMLCanvasElement | null = null;
    let context: CanvasRenderingContext2D | null = null;
    let paintedRegion: { x: number; y: number; width: number; height: number } | null = null;
    const engine = new TouchEffectsEngine(mode);
    let frame: number | null = null;
    let session: { id: number; pointerType: string; touchId: number | null } | null = null;
    let touchCount = 0, tainted = false, lastPulseAt = -Infinity;
    const contacts = new Set<number>();
    const allowed = (): boolean => document.visibilityState !== "hidden";
    const clear = (): void => {
      session = null; engine.clear();
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
      if (context && paintedCanvas) {
        context.setTransform(1, 0, 0, 1, 0, 0);
        if (paintedRegion) context.clearRect(paintedRegion.x, paintedRegion.y, paintedRegion.width, paintedRegion.height);
      }
      paintedRegion = null;
    };
    const reset = (): void => { clear(); contacts.clear(); touchCount = 0; tainted = false; };
    const paint = (): void => {
      // Input can arrive after RAF's timestamp. A top-layer portal can also
      // change the canvas mid-contact, so read both at callback execution.
      const now = performance.now(), canvas = canvasRef.current;
      frame = null;
      if (!allowed() || !canvas) { clear(); return; }
      if (scope !== "preview") {
        const nextHost = activeEffectHost();
        if (canvas.parentElement?.parentElement !== nextHost) {
          // A button can open/close a top-layer surface after pointerup.
          // Preserve geometry and the contact while React moves the canvas.
          setHost(nextHost);
          frame = requestAnimationFrame(paint);
          return;
        }
      }
      if (paintedCanvas !== canvas) { paintedCanvas = canvas; context = null; paintedRegion = null; }
      const bounds = canvas.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 1.5, 2048 / Math.max(bounds.width, bounds.height, 1));
      const width = Math.max(1, Math.round(bounds.width * scale)), height = Math.max(1, Math.round(bounds.height * scale));
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; paintedRegion = null; }
      context ??= canvas.getContext("2d");
      if (!context) { clear(); return; }
      context.setTransform(1, 0, 0, 1, 0, 0);
      if (paintedRegion) context.clearRect(paintedRegion.x, paintedRegion.y, paintedRegion.width, paintedRegion.height);
      paintedRegion = null;
      const sample = engine.sample(now);
      if (!sample.points.length && !sample.pulses.length) return;
      // All strokes/forks/rings stay within 32 CSS pixels of their samples.
      // Clearing only this region avoids invalidating the entire wall display.
      const points = [...sample.points, ...sample.pulses];
      const left = Math.max(0, Math.floor((Math.min(...points.map(point => point.x)) - bounds.left - 32) * scale));
      const top = Math.max(0, Math.floor((Math.min(...points.map(point => point.y)) - bounds.top - 32) * scale));
      const right = Math.min(width, Math.ceil((Math.max(...points.map(point => point.x)) - bounds.left + 32) * scale));
      const bottom = Math.min(height, Math.ceil((Math.max(...points.map(point => point.y)) - bounds.top + 32) * scale));
      paintedRegion = { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
      context.setTransform(scale, 0, 0, scale, -bounds.left * scale, -bounds.top * scale);
      paintTouchEffects(context, sample, now, mode);
      frame = requestAnimationFrame(paint);
    };
    const schedule = (): void => { if (frame === null) frame = requestAnimationFrame(paint); };
    const follow = (x: number, y: number, initial = false): void => {
      const now = performance.now();
      if (mode !== "subtle") engine.addPoint(x, y, now);
      if (initial || mode === "subtle" && now - lastPulseAt >= 45) {
        engine.addPulse(x, y, now); lastPulseAt = now;
      }
      schedule();
    };
    const down = (event: PointerEvent): void => {
      contacts.add(event.pointerId);
      if (contacts.size > 1 || touchCount > 0) { tainted = true; clear(); return; }
      if (tainted || event.defaultPrevented || event.isPrimary === false || !allowed()
        || !["touch", "pen"].includes(event.pointerType) && !(scope === "preview" && event.pointerType === "mouse" && event.buttons === 1)) return;
      const element = event.composedPath().find(item => item instanceof Element);
      const target = targetRef?.current;
      if (!(element instanceof Element) || target && !target.contains(element)
        || scope === "preview" && !target || element.closest("[data-touch-effects-exclude]")
        || (mode === "ink" || mode === "silver") && element.closest('[data-wt-contact-owner="studio-home-drawing"]')
        || scope !== "preview" && element.closest("[data-touch-effects-preview]") || !displayed(element)) return;
      if (scope !== "preview") {
        // Native modal dialogs and the keyboard popover are above body z-index.
        setHost(element.closest(".wt-touch-keyboard") ?? element.closest("dialog[open]") ?? document.body);
      }
      engine.clear();
      session = { id: event.pointerId, pointerType: event.pointerType, touchId: null };
      follow(event.clientX, event.clientY, true);
    };
    const move = (event: PointerEvent): void => {
      if (!session || session.id !== event.pointerId || session.touchId !== null) return;
      // Moving across controls/pages does not revoke admitted decoration.
      // Never consume admission tokens, capture input or preventDefault here.
      follow(event.clientX, event.clientY);
    };
    const releaseTaint = (): void => { if (!contacts.size && !touchCount) tainted = false; };
    const up = (event: PointerEvent): void => {
      contacts.delete(event.pointerId);
      if (session?.id === event.pointerId && session.touchId === null) session = null;
      releaseTaint();
    };
    const cancel = (event: PointerEvent): void => {
      contacts.delete(event.pointerId);
      // Native pan-y cancels PointerEvents but keeps TouchEvents alive.
      if (session?.id === event.pointerId && session.touchId === null) clear();
      releaseTaint();
    };
    const touchStart = (event: TouchEvent): void => {
      touchCount = event.touches.length;
      if (touchCount > 1) { tainted = true; clear(); return; }
      if (tainted || !session || session.pointerType !== "touch" || session.touchId !== null) return;
      const contact = event.changedTouches[0];
      if (contact) session.touchId = contact.identifier;
    };
    const touchMove = (event: TouchEvent): void => {
      if (tainted || !session || session.touchId === null) return;
      const contact = Array.from(event.changedTouches).find(item => item.identifier === session?.touchId);
      if (contact) follow(contact.clientX, contact.clientY);
    };
    const touchEnd = (event: TouchEvent): void => {
      touchCount = event.touches.length;
      if (session && Array.from(event.changedTouches).some(item => item.identifier === session?.touchId)) {
        contacts.delete(session.id);
        if (event.type === "touchcancel") clear(); else session = null;
      }
      releaseTaint();
    };
    const unsubscribe = window.wallTouch?.onInteractionCancellation?.(reset);
    // WakeGuard's earlier capture listener rejects wake-only contacts first.
    // Other controls can stop bubbling without hiding an admitted contact.
    const options = { capture: true, passive: true };
    window.addEventListener("pointerdown", down, options);
    window.addEventListener("pointermove", move, options);
    window.addEventListener("pointerup", up, options);
    window.addEventListener("pointercancel", cancel, options);
    window.addEventListener("touchstart", touchStart, options);
    window.addEventListener("touchmove", touchMove, options);
    window.addEventListener("touchend", touchEnd, options);
    window.addEventListener("touchcancel", touchEnd, options);
    window.addEventListener("blur", reset);
    window.addEventListener("pagehide", reset);
    window.addEventListener("resize", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      reset(); unsubscribe?.();
      window.removeEventListener("pointerdown", down, true); window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true); window.removeEventListener("pointercancel", cancel, true);
      window.removeEventListener("touchstart", touchStart, true); window.removeEventListener("touchmove", touchMove, true);
      window.removeEventListener("touchend", touchEnd, true); window.removeEventListener("touchcancel", touchEnd, true);
      window.removeEventListener("blur", reset);
      window.removeEventListener("pagehide", reset); window.removeEventListener("resize", reset);
      document.removeEventListener("visibilitychange", reset);
    };
  }, [mode, paused, scope, targetRef]);
  const layer = <div className={`touch-effects-layer touch-effects-layer--${scope}`} data-touch-effects-layer={scope} data-touch-effects-mode={mode} data-touch-effects-paused={paused ? "true" : "false"} aria-hidden="true"><canvas ref={canvasRef} data-touch-effects-canvas /></div>;
  return scope === "preview" ? layer : createPortal(layer, host);
}
