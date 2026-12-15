import { useEffect, useRef, useState, type CSSProperties, type JSX, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { ModuleId } from "../../../shared/contracts";
import { dockModules } from "../../shared/moduleMeta";
import "./touch-navigation.css";
import "./route-pager.css";

const routeOrder = dockModules;
const axisLockPhysicalPx = 14;
const axisDominance = 1.35;
const commitTravelRatio = 0.22;
const clearVelocityPhysicalPxPerMs = 0.55;
const velocityMinimumDistancePhysicalPx = 48;
type GestureAxis = "pending" | "horizontal";
type PagerPhase = "idle" | "dragging" | "settling";

interface GestureSession {
  readonly pointerId: number;
  readonly route: ModuleId;
  readonly startX: number;
  readonly startY: number;
  readonly startedAt: number;
  readonly onHandle: boolean;
  axis: GestureAxis;
  lastX: number;
  lastAt: number;
  velocityX: number;
}

export interface RouteSwipeGestureProps {
  readonly active: ModuleId;
  readonly reducedMotion: boolean;
  readonly disabled?: boolean;
  readonly children?: ReactNode;
  readonly pages?: readonly { readonly id: ModuleId; readonly content: ReactNode }[];
  readonly onNavigate: (id: ModuleId) => Promise<void>;
  readonly onOpenQuickSettings: () => void;
}

export function RouteSwipeGesture({ active, reducedMotion, disabled = false, children, pages, onNavigate }: RouteSwipeGestureProps): JSX.Element {
  const regionRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef<GestureSession | null>(null);
  const suppressedPointerRef = useRef<number | null>(null);
  const activeContactsRef = useRef(new Set<number>());
  const pendingRef = useRef<{ from: ModuleId; to: ModuleId; navigationSettled: boolean; routeChanged: boolean; animationSettled: boolean } | null>(null);
  const previousActiveRef = useRef(active);
  const activeRef = useRef(active);
  activeRef.current = active;
  const guardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [translate, setTranslate] = useState(0);
  const [visualRoute, setVisualRoute] = useState<ModuleId | null>(null);
  const [phase, setPhase] = useState<PagerPhase>("idle");
  const [snapVersion, setSnapVersion] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const releaseCapture = (pointerId: number): void => {
    const region = regionRef.current;
    try {
      if (region?.hasPointerCapture?.(pointerId)) region.releasePointerCapture(pointerId);
    } catch {
      // Capture can already be gone after blur, cancellation, or route replacement.
    }
  };
  const resetGesture = (): void => {
    const session = sessionRef.current;
    sessionRef.current = null;
    if (session) releaseCapture(session.pointerId);
    setTranslate(0);
    if (session?.axis === "horizontal" && pages) {
      setPhase("settling");
      setBusy(true);
      setSnapVersion((value) => value + 1);
    }
  };
  const completePendingIfReady = (): void => {
    const pending = pendingRef.current;
    if (!pending?.navigationSettled || !pending.routeChanged || !pending.animationSettled) return;
    pendingRef.current = null;
    setBusy(false);
    setPhase("idle");
    setVisualRoute(null);
    setTranslate(0);
  };
  const finishAnimation = (): void => {
    const pending = pendingRef.current;
    if (pending) {
      pending.animationSettled = true;
      completePendingIfReady();
    } else {
      setBusy(false);
      setPhase("idle");
      setVisualRoute(null);
    }
  };
  const returnToActive = (): void => {
    pendingRef.current = null;
    setVisualRoute(null);
    setTranslate(0);
    setBusy(Boolean(pages) && !reducedMotion);
    setPhase(pages && !reducedMotion ? "settling" : "idle");
    setSnapVersion((value) => value + 1);
  };

  useEffect(() => {
    if (phase !== "settling") return;
    // transitionend can be absent when the window is hidden, reduced motion is on,
    // or the browser coalesces a very short canceled drag.
    const timeout = setTimeout(finishAnimation, reducedMotion ? 0 : 300);
    return () => clearTimeout(timeout);
  }, [phase, snapVersion, reducedMotion]);

  useEffect(() => () => {
    if (guardTimerRef.current !== null) clearTimeout(guardTimerRef.current);
    pendingRef.current = null;
  }, []);

  useEffect(() => {
    if (previousActiveRef.current !== active && sessionRef.current) resetGesture();
    previousActiveRef.current = active;
    const pending = pendingRef.current;
    if (pending && active !== pending.from) {
      pending.routeChanged = true;
      if (pages && active !== pending.to) {
        setVisualRoute(active);
        pending.animationSettled = reducedMotion;
        setSnapVersion((value) => value + 1);
      }
      completePendingIfReady();
    }
  }, [active]);

  useEffect(() => {
    if (disabled) resetGesture();
  }, [disabled]);

  useEffect(() => {
    const cancel = (): void => resetGesture();
    const interrupt = (): void => {
      cancel();
      activeContactsRef.current.clear();
      suppressedPointerRef.current = null;
    };
    const cancelWhenHidden = (): void => { if (document.visibilityState === "hidden") interrupt(); };
    const cancelForeignContact = (event: PointerEvent): void => {
      if (event.pointerType === "touch" || event.pointerType === "pen") activeContactsRef.current.add(event.pointerId);
      const session = sessionRef.current;
      if (!session || event.pointerId === session.pointerId || (event.pointerType !== "touch" && event.pointerType !== "pen")) return;
      suppressedPointerRef.current = event.pointerId;
      cancel();
    };
    const releaseSuppressedContact = (event: PointerEvent): void => {
      activeContactsRef.current.delete(event.pointerId);
      if (suppressedPointerRef.current === event.pointerId) suppressedPointerRef.current = null;
    };
    window.addEventListener("blur", interrupt);
    window.addEventListener("pointerdown", cancelForeignContact, true);
    window.addEventListener("pointerup", releaseSuppressedContact, true);
    window.addEventListener("pointercancel", releaseSuppressedContact, true);
    document.addEventListener("visibilitychange", cancelWhenHidden);
    return () => {
      window.removeEventListener("blur", interrupt);
      window.removeEventListener("pointerdown", cancelForeignContact, true);
      window.removeEventListener("pointerup", releaseSuppressedContact, true);
      window.removeEventListener("pointercancel", releaseSuppressedContact, true);
      document.removeEventListener("visibilitychange", cancelWhenHidden);
      activeContactsRef.current.clear();
      suppressedPointerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const region = regionRef.current;
    if (!region || typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => { if (isHomeEditing()) resetGesture(); });
    observer.observe(region, { subtree: true, attributes: true, attributeFilter: ["data-home-editing"] });
    return () => observer.disconnect();
  }, []);

  const capture = (event: ReactPointerEvent<HTMLDivElement>): void => {
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Losing the surface between lock and capture simply leaves the gesture local.
    }
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.pointerType !== "touch" && event.pointerType !== "pen") return;
    if (event.isPrimary === false || activeContactsRef.current.size > 1) return;
    if (suppressedPointerRef.current === event.pointerId) return;
    if (sessionRef.current) {
      resetGesture();
      return;
    }
    const onHandle = event.target instanceof Element && event.target.closest("[data-route-swipe-handle]") !== null;
    if (busy || isGestureBlocked(active, disabled, onHandle)) return;
    if (isProtectedStart(event.target, event.currentTarget)) return;
    if (!routeOrder.includes(active as typeof routeOrder[number])) return;
    sessionRef.current = {
      pointerId: event.pointerId,
      route: active,
      startX: event.clientX,
      startY: event.clientY,
      startedAt: event.timeStamp,
      onHandle,
      axis: "pending",
      lastX: event.clientX,
      lastAt: event.timeStamp,
      velocityX: 0
    };
    setError(null);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const session = sessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    if (isGestureBlocked(active, disabled, session.onHandle)) {
      resetGesture();
      return;
    }
    const dpr = physicalScale();
    const dx = event.clientX - session.startX;
    const dy = event.clientY - session.startY;
    const physicalX = Math.abs(dx) * dpr;
    const physicalY = Math.abs(dy) * dpr;
    if (session.axis === "pending") {
      if (Math.max(physicalX, physicalY) < axisLockPhysicalPx) return;
      if (physicalY > physicalX * axisDominance) {
        resetGesture();
        return;
      } else if (physicalX >= physicalY * axisDominance) {
        session.axis = "horizontal";
        setPhase("dragging");
        capture(event);
      }
    }
    if (session.axis === "pending") return;
    event.preventDefault();
    if (session.axis === "horizontal") {
      const elapsed = event.timeStamp - session.lastAt;
      if (elapsed > 0) session.velocityX = (event.clientX - session.lastX) * dpr / elapsed;
      session.lastX = event.clientX;
      session.lastAt = event.timeStamp;
      const target = adjacentRoute(session.route, dx);
      const width = Math.max(1, event.currentTarget.clientWidth);
      setTranslate(target ? Math.max(-width, Math.min(width, dx)) : dx * 0.18);
    }
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    const session = sessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    if (isGestureBlocked(active, disabled, session.onHandle)) {
      resetGesture();
      return;
    }
    const dpr = physicalScale();
    const dx = event.clientX - session.startX;
    if (session.axis !== "horizontal") {
      resetGesture();
      return;
    }
    const width = Math.max(1, event.currentTarget.clientWidth) * dpr;
    const travel = Math.abs(dx) * dpr;
    const target = adjacentRoute(session.route, dx);
    const elapsed = event.timeStamp - session.startedAt;
    const overallVelocity = elapsed > 0 ? dx * dpr / elapsed : session.velocityX;
    const commits = travel >= width * commitTravelRatio
      || (travel >= velocityMinimumDistancePhysicalPx && Math.abs(overallVelocity) >= clearVelocityPhysicalPxPerMs);
    if (!target || !commits) {
      resetGesture();
      return;
    }
    sessionRef.current = null;
    releaseCapture(session.pointerId);
    // Move directly from the finger offset to the destination. Updating active
    // later changes accessibility/layout ownership, not this visual position.
    setTranslate(0);
    setVisualRoute(pages ? target : null);
    setPhase(pages ? "settling" : "idle");
    setSnapVersion((value) => value + 1);
    const pending = { from: session.route, to: target, navigationSettled: false, routeChanged: false, animationSettled: !pages || reducedMotion };
    pendingRef.current = pending;
    setBusy(true);
    let navigation: Promise<void>;
    try {
      navigation = onNavigate(target);
    } catch {
      navigation = Promise.reject(new Error("Navigation failed"));
    }
    void navigation.then(() => {
      if (pendingRef.current !== pending) return;
      pending.navigationSettled = true;
      completePendingIfReady();
      if (pages && pendingRef.current === pending) {
        // React may commit the route state after the navigation promise resolves.
        // A fulfilled guard that kept the original route must release the pager.
        guardTimerRef.current = setTimeout(() => {
          if (pendingRef.current === pending && activeRef.current === pending.from) returnToActive();
        }, 0);
      }
    }).catch(() => {
      if (pendingRef.current !== pending) return;
      returnToActive();
      setError("Navigation could not be completed. Try again.");
    });
  };

  const cancelPointer = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (sessionRef.current?.pointerId === event.pointerId) resetGesture();
  };
  const previewStyle = { "--wt-route-swipe-x": `${translate}px` } as CSSProperties;
  const activeIndex = pages?.findIndex((page) => page.id === active) ?? -1;
  const visualIndex = pages?.findIndex((page) => page.id === (visualRoute ?? active)) ?? -1;
  return <div
    ref={regionRef}
    className="route-swipe-region"
    data-testid="route-swipe-region"
    data-route-swipe-busy={busy ? "true" : undefined}
    data-route-swipe-enabled={!disabled && active !== "board" ? "true" : "false"}
    data-route-pager={pages ? "true" : undefined}
    data-reduced-motion={reducedMotion ? "true" : undefined}
    style={{ touchAction: "pan-y" }}
    onPointerDown={onPointerDown}
    onPointerMove={onPointerMove}
    onPointerUp={onPointerUp}
    onPointerCancel={cancelPointer}
    onLostPointerCapture={(event) => { if (event.target === event.currentTarget) cancelPointer(event); }}
  >
    {pages ? <>
      <div className="route-pager-strip"
        hidden={activeIndex < 0}
        data-route-pager-phase={phase}
        style={{ transform: `translate3d(calc(${-Math.max(0, visualIndex) * 100}% + ${translate}px), 0, 0)` }}
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget && (!event.propertyName || event.propertyName === "transform")) finishAnimation();
        }}
      >
        {pages.map((page, index) => <div key={page.id}
          className="route-pager-page"
          data-route-page={page.id}
          data-route-page-active={page.id === active ? "true" : "false"}
          inert={page.id !== active}
          aria-hidden={page.id !== active ? true : undefined}
          style={{ left: `${index * 100}%` }}
        >{page.content}</div>)}
      </div>
      {activeIndex < 0 && <div className="route-pager-secondary">{children}</div>}
    </> : <div className="route-swipe-preview" style={previewStyle}>{children}</div>}
    {error && <p className="route-swipe-error" role="alert">{error}</p>}
  </div>;
}

function adjacentRoute(active: ModuleId, deltaX: number): ModuleId | null {
  const index = routeOrder.indexOf(active as typeof routeOrder[number]);
  if (index < 0 || deltaX === 0) return null;
  const targetIndex = index + (deltaX < 0 ? 1 : -1);
  return routeOrder[targetIndex] ?? null;
}

function physicalScale(): number {
  return Math.max(1, window.devicePixelRatio || 1);
}

function hasOpenModal(): boolean {
  return Array.from(document.querySelectorAll("dialog[open], [role='dialog'][aria-modal='true'], [role='alertdialog'], .sheet-backdrop, [data-modal-sheet]")).some(isActiveGestureBlocker);
}

function isHomeEditing(): boolean {
  return Array.from(document.querySelectorAll('[data-home-editing="true"]')).some(isActiveGestureBlocker);
}

function isActiveGestureBlocker(element: Element): boolean {
  // Resident pages retain drafts and dialog state while inactive. Only the
  // interactive, displayed editor/modal owns the current gesture surface.
  if (element.closest('[inert], [hidden], [aria-hidden="true"], [data-route-page-active="false"]')) return false;
  for (let current: Element | null = element; current; current = current.parentElement) {
    const style = getComputedStyle(current);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
  }
  return true;
}

function isGestureBlocked(active: ModuleId, disabled: boolean, onHandle = false): boolean {
  return disabled
    || (active === "board" && !onHandle)
    || document.documentElement.hasAttribute("data-touch-keyboard-open")
    || hasOpenModal()
    || isHomeEditing();
}

function isProtectedStart(target: EventTarget | null, boundary: HTMLElement): boolean {
  if (!(target instanceof Element)) return true;
  if (target.closest("canvas, [data-board-scroll-owner], [data-wt-contact-owner], dialog, [role='dialog'], [role='alertdialog'], .sheet-backdrop, [data-modal-sheet]")) return true;
  if (target.closest("[data-route-swipe-handle]")) return false;
  if (target.closest("button, a[href], input, select, textarea, label, summary, [contenteditable]:not([contenteditable='false']), [role='button'], [role='link'], [role='checkbox'], [role='radio'], [role='switch'], [role='slider'], [role='spinbutton'], [role='combobox']")) return true;
  for (let element: Element | null = target; element && element !== boundary; element = element.parentElement) {
    if (!(element instanceof HTMLElement)) continue;
    const overflowX = getComputedStyle(element).overflowX;
    if (element.scrollWidth > element.clientWidth + 1 && (overflowX === "auto" || overflowX === "scroll")) return true;
  }
  return false;
}
