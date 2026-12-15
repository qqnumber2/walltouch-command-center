import { useEffect, useRef, useState } from "react";
import type { FocusEventHandler, MouseEvent as ReactMouseEvent, MouseEventHandler, PointerEventHandler } from "react";
import type { DisplayMetricsSnapshot } from "../../../shared/displayContracts";
import {
  idlePointerSession,
  reducePointerSession,
  sampleReleaseVelocity,
  type PointerSessionEffect,
  type PointerSessionKind,
  type PointerSessionState,
  type VelocityDispatchEvent
} from "./pointerSession";
import { interactionDefinition } from "./definition";
import {
  abandonPhysicalContactStream,
  consumeClickAdmission,
  consumeDirectCommitAuthorization,
  consumePointerAdmission,
  createPhysicalContactOwnerId,
  physicalContactOwnerAttribute,
  registerPhysicalContactOwner,
  type PointerAdmissionToken
} from "./physicalContactCoordinator";

export interface UsePointerSessionOptions {
  kind: PointerSessionKind;
  disabled: boolean;
  onCommit: (
    effect: Extract<PointerSessionEffect, { type: "commit" }>,
    event: Event | ReactMouseEvent<HTMLElement>
  ) => void;
  onCancel?: () => void;
  onDragFrame?: (deltaPhysicalPx: Readonly<{ x: number; y: number }>, element: HTMLElement) => void;
}

export interface PointerSessionBinding {
  readonly [physicalContactOwnerAttribute]: string;
  onPointerDown: PointerEventHandler<HTMLElement>;
  onPointerMove: PointerEventHandler<HTMLElement>;
  onPointerUp: PointerEventHandler<HTMLElement>;
  onPointerCancel: PointerEventHandler<HTMLElement>;
  onLostPointerCapture: PointerEventHandler<HTMLElement>;
  onFocus: FocusEventHandler<HTMLElement>;
  onClick: MouseEventHandler<HTMLElement>;
}

export interface UsePointerSessionResult {
  bind: PointerSessionBinding;
}

export function usePointerSession(options: UsePointerSessionOptions): UsePointerSessionResult {
  const optionsRef = useRef(options);
  const stateRef = useRef<PointerSessionState>(idlePointerSession);
  const metricsRef = useRef<DisplayMetricsSnapshot | null>(null);
  const activeAuthorityIsFallbackRef = useRef(false);
  const frameRef = useRef<number | null>(null);
  const pendingDragRef = useRef<Readonly<{ x: number; y: number }> | null>(null);
  const [ownerId] = useState(createPhysicalContactOwnerId);
  const activeAdmissionRef = useRef<PointerAdmissionToken | null>(null);
  const activeElementRef = useRef<HTMLElement | null>(null);
  const velocityEventsRef = useRef<VelocityDispatchEvent[]>([]);

  useEffect(() => {
    optionsRef.current = options;
  }, [options]);

  useEffect(() => registerPhysicalContactOwner(ownerId, () => {
    activeAdmissionRef.current = null;
    activeAuthorityIsFallbackRef.current = false;
    const result = reducePointerSession(stateRef.current, { type: "cancel", reason: "second-pointer" });
    stateRef.current = result.state;
    if (frameRef.current !== null) cancelFrame(frameRef.current);
    frameRef.current = null;
    pendingDragRef.current = null;
    velocityEventsRef.current = [];
    clearVisual(activeElementRef.current);
    if (result.effect?.type === "cancel") optionsRef.current.onCancel?.();
  }), [ownerId]);

  useEffect(() => {
    const api = window.wallTouch ?? window.wallTouchDock;
    if (!api) return;
    let active = true;
    void api.getDisplayMetrics().then((snapshot) => {
      if (active) metricsRef.current = snapshot;
    });
    const unsubscribeMetrics = api.onDisplayMetrics((snapshot) => {
      metricsRef.current = snapshot;
      if (activeAuthorityIsFallbackRef.current) return;
      const result = reducePointerSession(stateRef.current, {
        type: "authority-changed",
        authority: snapshot,
        devicePixelRatio: window.devicePixelRatio
      });
      stateRef.current = result.state;
      if (result.effect?.type === "cancel") {
        clearQueuedDrag();
        velocityEventsRef.current = [];
        clearVisual(activeElementRef.current);
        optionsRef.current.onCancel?.();
      }
    });
    const unsubscribeCancellation = api.onInteractionCancellation(({ reason }) => {
      cancelActiveSession(reason);
    });
    return () => {
      active = false;
      unsubscribeMetrics();
      unsubscribeCancellation();
      clearQueuedDrag();
      stateRef.current = idlePointerSession;
      activeAdmissionRef.current = null;
      activeAuthorityIsFallbackRef.current = false;
      activeElementRef.current = null;
      velocityEventsRef.current = [];
    };

    function cancelActiveSession(reason: "lock" | "suspend" | "display-invalidated" | "wake-generation" | "blur" | "visibility"): void {
      abandonPhysicalContactStream();
      const result = reducePointerSession(stateRef.current, { type: "cancel", reason });
      stateRef.current = result.state;
      clearQueuedDrag();
      velocityEventsRef.current = [];
      clearVisual(activeElementRef.current);
      if (result.effect?.type === "cancel") optionsRef.current.onCancel?.();
    }
  }, []);

  const bind: PointerSessionBinding = {
    [physicalContactOwnerAttribute]: ownerId,
    onPointerDown: (event) => {
      const admission = consumePointerAdmission(event.nativeEvent, ownerId);
      if (!admission || optionsRef.current.disabled) return;
      activeAdmissionRef.current = admission;
      activeElementRef.current = event.currentTarget;
      const dpr = window.devicePixelRatio;
      const authority = metricsRef.current ?? fallbackDisplayMetrics(dpr);
      if (!authority || !scaleAgrees(authority.scaleFactor, dpr)) return;
      activeAuthorityIsFallbackRef.current = metricsRef.current === null;
      event.currentTarget.style.setProperty(
        "--wt-press-depth",
        `${interactionDefinition.pressDepthPhysicalPx / dpr}px`
      );
      setFocusRingWidth(event.currentTarget, dpr);
      const bounds = event.currentTarget.getBoundingClientRect();
      const result = reducePointerSession(stateRef.current, {
        type: "pointer-down",
        pointerId: event.pointerId,
        pointerType: event.pointerType as "mouse" | "pen" | "touch",
        primary: event.isPrimary,
        button: event.button,
        kind: optionsRef.current.kind,
        clientX: event.clientX,
        clientY: event.clientY,
        devicePixelRatio: dpr,
        authority,
        contentWidthCssPx: bounds.width
      });
      stateRef.current = result.state;
      velocityEventsRef.current = result.state.status === "idle" ? [] : [normalizeVelocityEvent(event.nativeEvent)];
      applyImmediateEffect(event.currentTarget, result.effect);
      updateVisual(event.currentTarget, result.state);
      if (result.effect?.type === "cancel") {
        clearQueuedDrag();
        optionsRef.current.onCancel?.();
      }
    },
    onPointerMove: (event) => {
      appendVelocityEvent(event.nativeEvent);
      const bounds = event.currentTarget.getBoundingClientRect();
      const result = reducePointerSession(stateRef.current, {
        type: "pointer-move",
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
        inside: event.clientX >= bounds.left && event.clientX <= bounds.right
          && event.clientY >= bounds.top && event.clientY <= bounds.bottom
      });
      stateRef.current = result.state;
      updateVisual(event.currentTarget, result.state);
      if (result.effect?.type === "cancel") {
        clearQueuedDrag();
        velocityEventsRef.current = [];
        optionsRef.current.onCancel?.();
      }
      if (result.effect?.type === "capture") event.currentTarget.setPointerCapture?.(event.pointerId);
      if (result.effect?.type === "drag") {
        pendingDragRef.current = result.effect.deltaPhysicalPx;
        if (frameRef.current === null) {
          const element = event.currentTarget;
          frameRef.current = requestFrame(() => {
            frameRef.current = null;
            const delta = pendingDragRef.current;
            pendingDragRef.current = null;
            if (delta) optionsRef.current.onDragFrame?.(delta, element);
          });
        }
      }
    },
    onPointerUp: (event) => {
      const authority = metricsRef.current;
      if (authority && !activeAuthorityIsFallbackRef.current) {
        const authorityResult = reducePointerSession(stateRef.current, {
          type: "authority-changed",
          authority,
          devicePixelRatio: window.devicePixelRatio
        });
        stateRef.current = authorityResult.state;
        if (authorityResult.effect?.type === "cancel") {
          clearQueuedDrag();
          optionsRef.current.onCancel?.();
        }
      }
      const bounds = event.currentTarget.getBoundingClientRect();
      const releaseSlopCssPx = interactionDefinition.releaseHitSlopPhysicalPx / window.devicePixelRatio;
      appendVelocityEvent(event.nativeEvent);
      const velocity = sampleReleaseVelocity(velocityEventsRef.current, window.devicePixelRatio);
      const result = reducePointerSession(stateRef.current, {
        type: "pointer-up",
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
        insideReleaseBounds: event.clientX >= bounds.left - releaseSlopCssPx
          && event.clientX <= bounds.right + releaseSlopCssPx
          && event.clientY >= bounds.top - releaseSlopCssPx
          && event.clientY <= bounds.bottom + releaseSlopCssPx,
        velocityPhysicalPxPerMs: velocity.velocityPhysicalPxPerMs ?? undefined,
        velocityTravelPhysicalPx: velocity.travelPhysicalPx
      });
      stateRef.current = result.state;
      velocityEventsRef.current = [];
      if (result.effect?.type === "commit" || result.effect?.type === "cancel") clearQueuedDrag();
      const terminalAdmission = activeAdmissionRef.current?.pointerId === event.pointerId
        ? activeAdmissionRef.current
        : null;
      if (activeAdmissionRef.current?.pointerId === event.pointerId) activeAdmissionRef.current = null;
      activeAuthorityIsFallbackRef.current = false;
      clearVisual(event.currentTarget);
      event.currentTarget.releasePointerCapture?.(event.pointerId);
      if (result.effect?.type === "commit" && optionsRef.current.kind === "press") {
        event.currentTarget.click();
      }
      else if (result.effect?.type === "commit") {
        if (terminalAdmission
          && consumeDirectCommitAuthorization(terminalAdmission, event.nativeEvent, ownerId)) {
          optionsRef.current.onCommit(result.effect, event.nativeEvent);
        }
      }
      else if (result.effect?.type === "cancel") optionsRef.current.onCancel?.();
    },
    onPointerCancel: (event) => {
      cancelFromElement(event.currentTarget, event.pointerId, "pointercancel");
    },
    onLostPointerCapture: (event) => {
      cancelFromElement(event.currentTarget, event.pointerId, "lost-capture");
    },
    onFocus: (event) => {
      setFocusRingWidth(event.currentTarget, window.devicePixelRatio);
    },
    onClick: (event) => {
      const admission = consumeClickAdmission(event.nativeEvent, ownerId);
      if (admission === "pointer") {
        clearQueuedDrag();
        optionsRef.current.onCommit({ type: "commit" }, event);
        return;
      }
      if (admission !== "activation") return;
      const result = reducePointerSession(stateRef.current, {
        type: "activate",
        source: event.detail === 0 ? "keyboard" : "assistive"
      });
      stateRef.current = result.state;
      if (result.effect?.type === "commit") {
        clearQueuedDrag();
        optionsRef.current.onCommit(result.effect, event);
      }
    }
  };

  return { bind };

  function cancelFromElement(
    element: HTMLElement,
    pointerId: number,
    reason: "pointercancel" | "lost-capture"
  ): void {
    if (activeAdmissionRef.current?.pointerId === pointerId) activeAdmissionRef.current = null;
    activeAuthorityIsFallbackRef.current = false;
    const result = reducePointerSession(stateRef.current, { type: "cancel", reason });
    stateRef.current = result.state;
    clearQueuedDrag();
    velocityEventsRef.current = [];
    clearVisual(element);
    if (result.effect?.type === "cancel") optionsRef.current.onCancel?.();
  }

  function appendVelocityEvent(event: PointerEvent): void {
    if (stateRef.current.status === "idle") return;
    const normalized = normalizeVelocityEvent(event);
    velocityEventsRef.current = [...velocityEventsRef.current, normalized]
      .filter((candidate) => candidate.timeStamp >= normalized.timeStamp - 80);
  }

  function clearQueuedDrag(): void {
    if (frameRef.current !== null) cancelFrame(frameRef.current);
    frameRef.current = null;
    pendingDragRef.current = null;
  }

}

function setFocusRingWidth(element: HTMLElement, devicePixelRatio: number): void {
  if (!Number.isFinite(devicePixelRatio) || devicePixelRatio <= 0) return;
  element.style.setProperty(
    "--wt-focus-ring-width",
    `${interactionDefinition.focusRingPhysicalPx / devicePixelRatio}px`
  );
}

function applyImmediateEffect(element: HTMLElement, effect: PointerSessionEffect | undefined): void {
  if (effect?.type === "capture") element.setPointerCapture?.(effect.pointerId);
}

function updateVisual(element: HTMLElement, state: PointerSessionState): void {
  if (state.status === "dragging") element.dataset.pointerState = "dragging";
  else if (state.status === "armed" && state.inside) element.dataset.pointerState = "pressed";
  else element.dataset.pointerState = "idle";
}

function clearVisual(element: HTMLElement | null): void {
  if (element) element.dataset.pointerState = "idle";
}

function normalizeVelocityEvent(event: PointerEvent): VelocityDispatchEvent {
  const coalesced = event.getCoalescedEvents?.().map(({ timeStamp, clientX, clientY }) => ({ timeStamp, clientX, clientY })) ?? [];
  return {
    timeStamp: event.timeStamp,
    clientX: event.clientX,
    clientY: event.clientY,
    getCoalescedEvents: () => coalesced
  };
}

function scaleAgrees(scaleFactor: number, devicePixelRatio: number): boolean {
  return Number.isFinite(scaleFactor) && scaleFactor > 0
    && Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
    && Math.abs(scaleFactor - devicePixelRatio) <= 0.01 + Number.EPSILON * Math.max(scaleFactor, devicePixelRatio);
}

function fallbackDisplayMetrics(devicePixelRatio: number): DisplayMetricsSnapshot | null {
  if (!Number.isFinite(devicePixelRatio) || devicePixelRatio <= 0) return null;
  return {
    displayId: -1,
    scaleFactor: devicePixelRatio,
    workArea: { x: 0, y: 0, width: 1, height: 1 },
    layoutVersion: 0
  };
}

function requestFrame(callback: FrameRequestCallback): number {
  return typeof window.requestAnimationFrame === "function"
    ? window.requestAnimationFrame(callback)
    : window.setTimeout(() => callback(performance.now()), 0);
}

function cancelFrame(frame: number): void {
  if (typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(frame);
  else window.clearTimeout(frame);
}
