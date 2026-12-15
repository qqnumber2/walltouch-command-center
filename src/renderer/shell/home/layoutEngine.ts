import {
  canonicalHomeLayout,
  homeLayoutColumns,
  homeLayoutRows,
  homeLayoutSchema,
  homeModuleIds,
  homeModuleRegistry,
  legalSpansFor,
  type HomeLayoutItemV1,
  type HomeLayoutV1,
  type HomeModuleId
} from "../../../shared/homeLayout";

export type GridOrigin = Readonly<{ x: number; y: number }>;
export type GridCellSize = Readonly<{ width: number; height: number }>;
export type MoveDirection = "up" | "down" | "left" | "right";
export type LayoutRejectionReason =
  | "unknown-module"
  | "not-optional"
  | "not-addable"
  | "unchanged"
  | "out-of-bounds"
  | "overlap"
  | "illegal-destination"
  | "invalid-layout";

export type LayoutActionResult =
  | { status: "accepted"; layout: HomeLayoutV1 }
  | { status: "rejected"; reason: LayoutRejectionReason };

const optionalModuleIds = ["news", "photos", "recipes"] as const;

function cloneLayout(layout: HomeLayoutV1): HomeLayoutV1 {
  return {
    ...layout,
    activeItems: layout.activeItems.map((item) => ({ ...item })),
    tombstones: [...layout.tombstones]
  };
}

function findItem(layout: HomeLayoutV1, moduleId: HomeModuleId): HomeLayoutItemV1 | undefined {
  return layout.activeItems.find((item) => item.moduleId === moduleId);
}

function overlaps(a: HomeLayoutItemV1, b: HomeLayoutItemV1): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function hasCollision(layout: HomeLayoutV1, candidate: HomeLayoutItemV1, ignoredModuleId?: HomeModuleId): boolean {
  return layout.activeItems.some((item) => item.moduleId !== ignoredModuleId && overlaps(item, candidate));
}

function isWithinGrid(item: HomeLayoutItemV1): boolean {
  return item.x >= 0 && item.y >= 0 && item.x + item.width <= homeLayoutColumns && item.y + item.height <= homeLayoutRows;
}

function validatedCandidate(layout: HomeLayoutV1, candidate: HomeLayoutItemV1, replaceModuleId?: HomeModuleId): LayoutActionResult {
  if (!isWithinGrid(candidate)) return { status: "rejected", reason: "out-of-bounds" };
  if (hasCollision(layout, candidate, replaceModuleId)) return { status: "rejected", reason: "overlap" };

  const proposal = cloneLayout(layout);
  if (replaceModuleId) {
    proposal.activeItems = proposal.activeItems.map((item) => item.moduleId === replaceModuleId ? candidate : item);
  } else {
    proposal.activeItems = [...proposal.activeItems, candidate];
  }
  const parsed = homeLayoutSchema.safeParse(proposal);
  return parsed.success
    ? { status: "accepted", layout: parsed.data }
    : { status: "rejected", reason: "invalid-layout" };
}

function itemAtOrigin(item: HomeLayoutItemV1, origin: GridOrigin): HomeLayoutItemV1 {
  return { ...item, x: origin.x, y: origin.y };
}

export function moveToOrigin(layout: HomeLayoutV1, moduleId: HomeModuleId, origin: GridOrigin): LayoutActionResult {
  const current = findItem(layout, moduleId);
  if (!current) return { status: "rejected", reason: "unknown-module" };
  if (current.x === origin.x && current.y === origin.y) return { status: "rejected", reason: "unchanged" };
  return validatedCandidate(layout, itemAtOrigin(current, origin), moduleId);
}

export function moveItem(layout: HomeLayoutV1, moduleId: HomeModuleId, direction: MoveDirection): LayoutActionResult {
  const offsets: Record<MoveDirection, GridOrigin> = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 }
  };
  const current = findItem(layout, moduleId);
  if (!current) return { status: "rejected", reason: "unknown-module" };
  return moveToOrigin(layout, moduleId, { x: current.x + offsets[direction].x, y: current.y + offsets[direction].y });
}

export function roundHalfAwayFromZero(value: number): number {
  return value < 0 ? -Math.floor(Math.abs(value) + 0.5) : Math.floor(value + 0.5);
}

export function dragTarget(origin: GridOrigin, deltaPhysicalPx: GridOrigin, cellPhysicalPx: GridCellSize): GridOrigin {
  if (!Number.isFinite(origin.x) || !Number.isFinite(origin.y) || !Number.isFinite(deltaPhysicalPx.x) || !Number.isFinite(deltaPhysicalPx.y) || !Number.isFinite(cellPhysicalPx.width) || !Number.isFinite(cellPhysicalPx.height) || cellPhysicalPx.width <= 0 || cellPhysicalPx.height <= 0) {
    return origin;
  }
  return {
    x: origin.x + roundHalfAwayFromZero(deltaPhysicalPx.x / cellPhysicalPx.width),
    y: origin.y + roundHalfAwayFromZero(deltaPhysicalPx.y / cellPhysicalPx.height)
  };
}

export function resizeItem(layout: HomeLayoutV1, moduleId: HomeModuleId): LayoutActionResult {
  const current = findItem(layout, moduleId);
  if (!current) return { status: "rejected", reason: "unknown-module" };
  const spans = legalSpansFor(moduleId);
  const currentIndex = spans.findIndex((span) => span.width === current.width && span.height === current.height);
  if (currentIndex < 0) return { status: "rejected", reason: "invalid-layout" };
  const next = spans[(currentIndex + 1) % spans.length];
  return validatedCandidate(layout, { ...current, ...next }, moduleId);
}

export function removeItem(layout: HomeLayoutV1, moduleId: HomeModuleId): LayoutActionResult {
  if (!optionalModuleIds.includes(moduleId as (typeof optionalModuleIds)[number])) return { status: "rejected", reason: "not-optional" };
  if (!findItem(layout, moduleId)) return { status: "rejected", reason: "unknown-module" };
  const proposal = cloneLayout(layout);
  proposal.activeItems = proposal.activeItems.filter((item) => item.moduleId !== moduleId);
  const parsed = homeLayoutSchema.safeParse(proposal);
  return parsed.success
    ? { status: "accepted", layout: parsed.data }
    : { status: "rejected", reason: "invalid-layout" };
}

export function availableAddModuleIds(layout: HomeLayoutV1): readonly (typeof optionalModuleIds)[number][] {
  return optionalModuleIds.filter((moduleId) => !findItem(layout, moduleId));
}

export function legalDestinations(layout: HomeLayoutV1, moduleId: (typeof optionalModuleIds)[number]): readonly GridOrigin[] {
  if (!availableAddModuleIds(layout).includes(moduleId)) return [];
  const span = legalSpansFor(moduleId)[0];
  const destinations: GridOrigin[] = [];
  for (let y = 0; y <= homeLayoutRows - span.height; y += 1) {
    for (let x = 0; x <= homeLayoutColumns - span.width; x += 1) {
      const candidate: HomeLayoutItemV1 = { moduleId, x, y, ...span, visible: true };
      if (validatedCandidate(layout, candidate).status === "accepted") destinations.push({ x, y });
    }
  }
  return destinations;
}

export function legalMoveDestinations(layout: HomeLayoutV1, moduleId: HomeModuleId): readonly GridOrigin[] {
  const item = findItem(layout, moduleId);
  if (!item) return [];
  const destinations: GridOrigin[] = [];
  for (let y = 0; y <= homeLayoutRows - item.height; y += 1) {
    for (let x = 0; x <= homeLayoutColumns - item.width; x += 1) {
      if (moveToOrigin(layout, moduleId, { x, y }).status === "accepted") destinations.push({ x, y });
    }
  }
  return destinations;
}

export function addToHome(layout: HomeLayoutV1, moduleId: (typeof optionalModuleIds)[number], origin: GridOrigin): LayoutActionResult {
  if (!availableAddModuleIds(layout).includes(moduleId)) return { status: "rejected", reason: "not-addable" };
  const isOffered = legalDestinations(layout, moduleId).some((destination) => destination.x === origin.x && destination.y === origin.y);
  if (!isOffered) {
    const span = legalSpansFor(moduleId)[0];
    const candidate: HomeLayoutItemV1 = { moduleId, x: origin.x, y: origin.y, ...span, visible: true };
    if (!isWithinGrid(candidate)) return { status: "rejected", reason: "out-of-bounds" };
    if (hasCollision(layout, candidate)) return { status: "rejected", reason: "overlap" };
    return { status: "rejected", reason: "illegal-destination" };
  }
  const span = legalSpansFor(moduleId)[0];
  return validatedCandidate(layout, { moduleId, x: origin.x, y: origin.y, ...span, visible: true });
}

export function resetLayout(layout: HomeLayoutV1): LayoutActionResult {
  if (JSON.stringify(layout) === JSON.stringify(canonicalHomeLayout)) return { status: "rejected", reason: "unchanged" };
  const parsed = homeLayoutSchema.parse(canonicalHomeLayout);
  return { status: "accepted", layout: parsed };
}

export const homeLayoutEngineModuleIds = homeModuleIds;
export const homeLayoutEngineRegistry = homeModuleRegistry;
