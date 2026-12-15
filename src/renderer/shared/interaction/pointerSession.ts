import type { DisplayMetricsSnapshot, InteractionCancellationReason } from "../../../shared/displayContracts";
import { interactionDefinition } from "./definition";

export type PointerSessionKind = "press" | "swipe" | "arrange";
export type PointerType = "mouse" | "pen" | "touch";

export interface IdlePointerSession {
  readonly status: "idle";
}

export interface ActivePointerSession {
  readonly status: "armed" | "dragging";
  readonly pointerId: number;
  readonly pointerType: PointerType;
  readonly kind: PointerSessionKind;
  readonly originX: number;
  readonly originY: number;
  readonly clientX: number;
  readonly clientY: number;
  readonly devicePixelRatio: number;
  readonly authority: DisplayMetricsSnapshot;
  readonly contentWidthCssPx: number;
  readonly inside: boolean;
}

export type PointerSessionState = IdlePointerSession | ActivePointerSession;
export const idlePointerSession: IdlePointerSession = Object.freeze({ status: "idle" });

export type PointerSessionEffect =
  | Readonly<{ type: "capture"; pointerId: number }>
  | Readonly<{ type: "commit"; direction?: -1 | 1; deltaPhysicalPx?: Readonly<{ x: number; y: number }> }>
  | Readonly<{ type: "cancel"; reason: string }>
  | Readonly<{ type: "drag"; deltaPhysicalPx: Readonly<{ x: number; y: number }> }>;

export interface PointerDownEvent {
  type: "pointer-down";
  pointerId: number;
  pointerType: PointerType;
  primary: boolean;
  button: number;
  kind: PointerSessionKind;
  clientX: number;
  clientY: number;
  devicePixelRatio: number;
  authority: DisplayMetricsSnapshot;
  contentWidthCssPx: number;
}

export interface ActivationEvent {
  type: "activate";
  source: "keyboard" | "assistive";
}

export interface MoveEvent {
  type: "pointer-move";
  pointerId: number;
  clientX: number;
  clientY: number;
  inside: boolean;
}

export interface UpEvent {
  type: "pointer-up";
  pointerId: number;
  clientX: number;
  clientY: number;
  insideReleaseBounds: boolean;
  velocityPhysicalPxPerMs?: number;
  velocityTravelPhysicalPx?: number;
}

export interface CancelEvent {
  type: "cancel";
  reason: InteractionCancellationReason | "pointercancel" | "lost-capture" | "blur" | "visibility" | "second-pointer";
}

export interface AuthorityChangedEvent {
  type: "authority-changed";
  authority: DisplayMetricsSnapshot;
  devicePixelRatio: number;
}

export type PointerSessionEvent = PointerDownEvent | ActivationEvent | MoveEvent | UpEvent | CancelEvent | AuthorityChangedEvent;
export interface PointerSessionResult {
  state: PointerSessionState;
  effect?: PointerSessionEffect;
}

export function reducePointerSession(state: PointerSessionState, event: PointerSessionEvent): PointerSessionResult {
  if (state.status !== "idle" && event.type === "pointer-down" && event.pointerId !== state.pointerId) {
    return { state: idlePointerSession, effect: { type: "cancel", reason: "second-pointer" } };
  }
  if (state.status !== "idle" && event.type === "cancel") {
    return { state: idlePointerSession, effect: { type: "cancel", reason: event.reason } };
  }
  if (state.status !== "idle" && event.type === "authority-changed") {
    if (state.devicePixelRatio !== event.devicePixelRatio || !sameAuthority(state.authority, event.authority)) {
      return { state: idlePointerSession, effect: { type: "cancel", reason: "authority-changed" } };
    }
    return { state };
  }
  if (state.status === "idle" && event.type === "activate") {
    return { state, effect: { type: "commit" } };
  }
  if (state.status === "idle" && event.type === "pointer-down") {
    if (!event.primary || event.button !== 0 || (event.kind === "swipe" && event.pointerType === "mouse")
      || !Number.isFinite(event.devicePixelRatio) || event.devicePixelRatio <= 0) {
      return { state };
    }
    const next: ActivePointerSession = {
      status: event.kind === "arrange" ? "dragging" : "armed",
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      kind: event.kind,
      originX: event.clientX,
      originY: event.clientY,
      clientX: event.clientX,
      clientY: event.clientY,
      devicePixelRatio: event.devicePixelRatio,
      authority: structuredClone(event.authority),
      contentWidthCssPx: event.contentWidthCssPx,
      inside: true
    };
    return event.kind === "press" || event.kind === "arrange"
      ? { state: next, effect: { type: "capture", pointerId: event.pointerId } }
      : { state: next };
  }
  if (state.status === "armed" && state.kind === "press" && event.type === "pointer-move" && event.pointerId === state.pointerId) {
    const distancePhysicalPx = Math.hypot(event.clientX - state.originX, event.clientY - state.originY) * state.devicePixelRatio;
    if (distancePhysicalPx > interactionDefinition.tapSlopPhysicalPx) {
      return { state: idlePointerSession, effect: { type: "cancel", reason: "tap-slop" } };
    }
    return { state: { ...state, clientX: event.clientX, clientY: event.clientY, inside: event.inside } };
  }
  if (state.status === "armed" && state.kind === "press" && event.type === "pointer-up" && event.pointerId === state.pointerId) {
    const distancePhysicalPx = Math.hypot(event.clientX - state.originX, event.clientY - state.originY) * state.devicePixelRatio;
    if (event.insideReleaseBounds && distancePhysicalPx <= interactionDefinition.tapSlopPhysicalPx) {
      return { state: idlePointerSession, effect: { type: "commit" } };
    }
    return { state: idlePointerSession, effect: { type: "cancel", reason: "invalid-release" } };
  }
  if (state.status === "armed" && state.kind === "swipe" && event.type === "pointer-move" && event.pointerId === state.pointerId) {
    const dx = (event.clientX - state.originX) * state.devicePixelRatio;
    const dy = (event.clientY - state.originY) * state.devicePixelRatio;
    const crossedAxisLock = Math.max(Math.abs(dx), Math.abs(dy)) >= interactionDefinition.axisLockPhysicalPx;
    if (crossedAxisLock && Math.abs(dx) >= interactionDefinition.horizontalDominanceRatio * Math.abs(dy)) {
      return {
        state: { ...state, status: "dragging", clientX: event.clientX, clientY: event.clientY, inside: event.inside },
        effect: { type: "capture", pointerId: state.pointerId }
      };
    }
    if (crossedAxisLock) return { state: idlePointerSession, effect: { type: "cancel", reason: "axis-yield" } };
  }
  if (state.status === "armed" && state.kind === "swipe" && event.type === "pointer-up" && event.pointerId === state.pointerId) {
    return { state: idlePointerSession, effect: { type: "cancel", reason: "axis-not-locked" } };
  }
  if (state.status === "dragging" && event.type === "pointer-move" && event.pointerId === state.pointerId) {
    const deltaPhysicalPx = {
      x: (event.clientX - state.originX) * state.devicePixelRatio,
      y: (event.clientY - state.originY) * state.devicePixelRatio
    };
    return {
      state: { ...state, clientX: event.clientX, clientY: event.clientY, inside: event.inside },
      effect: { type: "drag", deltaPhysicalPx }
    };
  }
  if (state.status === "dragging" && state.kind === "swipe" && event.type === "pointer-up" && event.pointerId === state.pointerId) {
    const travelPhysicalPx = (event.clientX - state.originX) * state.devicePixelRatio;
    const thresholdPhysicalPx = state.contentWidthCssPx * state.devicePixelRatio * interactionDefinition.swipeTravelRatio;
    if (Math.abs(travelPhysicalPx) >= thresholdPhysicalPx) {
      return { state: idlePointerSession, effect: { type: "commit", direction: travelPhysicalPx < 0 ? 1 : -1 } };
    }
    if ((event.velocityPhysicalPxPerMs ?? 0) >= interactionDefinition.swipeVelocityPhysicalPxPerMs
      && (event.velocityTravelPhysicalPx ?? 0) >= interactionDefinition.velocityCommitMinTravelPhysicalPx) {
      return { state: idlePointerSession, effect: { type: "commit", direction: travelPhysicalPx < 0 ? 1 : -1 } };
    }
    return { state: idlePointerSession, effect: { type: "cancel", reason: "insufficient-swipe" } };
  }
  if (state.status === "dragging" && state.kind === "arrange" && event.type === "pointer-up" && event.pointerId === state.pointerId) {
    return {
      state: idlePointerSession,
      effect: {
        type: "commit",
        deltaPhysicalPx: {
          x: (event.clientX - state.originX) * state.devicePixelRatio,
          y: (event.clientY - state.originY) * state.devicePixelRatio
        }
      }
    };
  }
  return { state };
}

function sameAuthority(left: DisplayMetricsSnapshot, right: DisplayMetricsSnapshot): boolean {
  return left.displayId === right.displayId
    && left.scaleFactor === right.scaleFactor
    && left.layoutVersion === right.layoutVersion
    && left.workArea.x === right.workArea.x
    && left.workArea.y === right.workArea.y
    && left.workArea.width === right.workArea.width
    && left.workArea.height === right.workArea.height;
}

export interface VelocityPointLike {
  readonly timeStamp: number;
  readonly clientX: number;
  readonly clientY: number;
}

export interface VelocityDispatchEvent extends VelocityPointLike {
  readonly getCoalescedEvents?: () => readonly VelocityPointLike[];
}

export interface ReleaseVelocitySample {
  readonly timeStamp: number;
  readonly physicalX: number;
}

export interface ReleaseVelocityResult {
  readonly samples: readonly ReleaseVelocitySample[];
  readonly velocityPhysicalPxPerMs: number | null;
  readonly travelPhysicalPx: number;
  readonly comparisonAgeMs: number | null;
}

export function sampleReleaseVelocity(
  dispatchEvents: readonly VelocityDispatchEvent[],
  devicePixelRatio: number
): ReleaseVelocityResult {
  const expanded: Array<VelocityPointLike & { order: number }> = [];
  let order = 0;
  for (const dispatchEvent of dispatchEvents) {
    const coalesced = dispatchEvent.getCoalescedEvents?.() ?? [];
    for (const point of coalesced) expanded.push({ ...point, order: order++ });
    const represented = coalesced.some((point) => point.timeStamp === dispatchEvent.timeStamp
      && point.clientX === dispatchEvent.clientX
      && point.clientY === dispatchEvent.clientY);
    if (!represented) expanded.push({ ...dispatchEvent, order: order++ });
  }

  expanded.sort((left, right) => left.timeStamp - right.timeStamp || left.order - right.order);
  const ordered: VelocityPointLike[] = [];
  for (const point of expanded) {
    if (!Number.isFinite(point.timeStamp) || !Number.isFinite(point.clientX) || !Number.isFinite(point.clientY)) continue;
    if (ordered.length > 0 && point.timeStamp <= ordered[ordered.length - 1].timeStamp) continue;
    ordered.push(point);
  }

  const newestTime = ordered.at(-1)?.timeStamp;
  const retained = newestTime === undefined
    ? []
    : ordered.filter((point) => point.timeStamp >= newestTime - 80);
  const samples = retained.map(({ timeStamp, clientX }) => ({ timeStamp, physicalX: clientX * devicePixelRatio }));
  const newest = samples.at(-1);
  const comparison = newest
    ? samples.find((sample) => newest.timeStamp - sample.timeStamp >= 16 && newest.timeStamp - sample.timeStamp <= 80)
    : undefined;
  if (!newest || !comparison) {
    return { samples, velocityPhysicalPxPerMs: null, travelPhysicalPx: 0, comparisonAgeMs: null };
  }

  const comparisonAgeMs = newest.timeStamp - comparison.timeStamp;
  const travelPhysicalPx = Math.abs(newest.physicalX - comparison.physicalX);
  return {
    samples,
    velocityPhysicalPxPerMs: travelPhysicalPx / comparisonAgeMs,
    travelPhysicalPx,
    comparisonAgeMs
  };
}

export function applyEdgeResistance(extraTravelPhysicalPx: number): number {
  return extraTravelPhysicalPx
    / (1 + Math.abs(extraTravelPhysicalPx) / interactionDefinition.edgeResistanceRangePhysicalPx);
}
