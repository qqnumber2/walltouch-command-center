import {
  displayMetricsSnapshotSchema,
  type DisplayMetricsSnapshot,
  type InteractionCancellationReason
} from "../shared/displayContracts";

export interface DipRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DisplayLike {
  id: number;
  scaleFactor: number;
  bounds: DipRectangle;
  workArea: DipRectangle;
}

export function selectAuthoritativeDisplay(
  windowBounds: DipRectangle,
  displays: readonly DisplayLike[],
  layoutVersion: number
): DisplayMetricsSnapshot | null {
  let selected: DisplayLike | undefined;
  let selectedArea = 0;

  for (const display of displays) {
    const width = Math.min(windowBounds.x + windowBounds.width, display.bounds.x + display.bounds.width)
      - Math.max(windowBounds.x, display.bounds.x);
    const height = Math.min(windowBounds.y + windowBounds.height, display.bounds.y + display.bounds.height)
      - Math.max(windowBounds.y, display.bounds.y);
    const area = Math.max(0, width) * Math.max(0, height);
    if (area > selectedArea || (area === selectedArea && area > 0 && selected && display.id < selected.id)) {
      selected = display;
      selectedArea = area;
    }
  }

  if (!selected || selectedArea <= 0) return null;
  const parsed = displayMetricsSnapshotSchema.safeParse({
    displayId: selected.id,
    scaleFactor: selected.scaleFactor,
    workArea: { ...selected.workArea },
    layoutVersion
  });
  return parsed.success ? parsed.data : null;
}

export type DisplayMetricsRole = "shell" | "dock";
export type DisplayMetricsUpdate =
  | Readonly<{ type: "metrics"; snapshot: DisplayMetricsSnapshot }>
  | Readonly<{ type: "invalidated"; reason: Extract<InteractionCancellationReason, "display-invalidated"> }>;

export class DisplayMetricsTracker {
  readonly #current = new Map<DisplayMetricsRole, DisplayMetricsSnapshot>();
  readonly #invalid = new Set<DisplayMetricsRole>();

  current(role: DisplayMetricsRole): DisplayMetricsSnapshot | null {
    const snapshot = this.#current.get(role);
    return snapshot ? structuredClone(snapshot) : null;
  }

  update(
    role: DisplayMetricsRole,
    windowBounds: DipRectangle,
    displays: readonly DisplayLike[],
    layoutVersion: number
  ): DisplayMetricsUpdate | null {
    const next = selectAuthoritativeDisplay(windowBounds, displays, layoutVersion);
    if (!next) {
      this.#current.delete(role);
      if (this.#invalid.has(role)) return null;
      this.#invalid.add(role);
      return { type: "invalidated", reason: "display-invalidated" };
    }

    this.#invalid.delete(role);
    const previous = this.#current.get(role);
    if (previous && snapshotsEqual(previous, next)) return null;
    this.#current.set(role, next);
    return { type: "metrics", snapshot: structuredClone(next) };
  }
}

function snapshotsEqual(left: DisplayMetricsSnapshot, right: DisplayMetricsSnapshot): boolean {
  return left.displayId === right.displayId
    && left.scaleFactor === right.scaleFactor
    && left.layoutVersion === right.layoutVersion
    && left.workArea.x === right.workArea.x
    && left.workArea.y === right.workArea.y
    && left.workArea.width === right.workArea.width
    && left.workArea.height === right.workArea.height;
}

export function displayScaleAgrees(scaleFactor: number, devicePixelRatio: number): boolean {
  return Number.isFinite(scaleFactor)
    && scaleFactor > 0
    && Number.isFinite(devicePixelRatio)
    && devicePixelRatio > 0
    && Math.abs(scaleFactor - devicePixelRatio) <= 0.01 + Number.EPSILON * Math.max(scaleFactor, devicePixelRatio);
}
