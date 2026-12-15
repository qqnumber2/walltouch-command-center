import type { BoardItem, BoardRectangle } from "../../../shared/board";

export const PORTRAIT_BOARD_WORKSPACE = Object.freeze({ width: 1_200, height: 1_920 });
export const BOARD_ITEM_MIN_WIDTH = 240;
export const BOARD_ITEM_MIN_HEIGHT = 180;

export interface BoardPoint {
  readonly x: number;
  readonly y: number;
}

interface BoardWorkspace {
  readonly width: number;
  readonly height: number;
}

const defaultSizes: Readonly<Record<BoardItem["kind"], { readonly width: number; readonly height: number }>> = {
  note: { width: 480, height: 300 },
  checklist: { width: 540, height: 420 },
  task: { width: 480, height: 260 },
  reminder: { width: 480, height: 260 },
  recipe: { width: 540, height: 320 },
  photo: { width: 540, height: 420 },
  "hue-scene": { width: 480, height: 260 },
  "spotify-shortcut": { width: 480, height: 260 },
  "drawing-region": { width: 760, height: 520 }
};

const BOARD_ITEM_GAP = 24;
const BOARD_ITEM_MARGIN = 36;
const BOARD_PLACEMENT_STEP = 12;

export function clampBoardMove(
  rectangle: BoardRectangle,
  delta: BoardPoint,
  workspace: BoardWorkspace = PORTRAIT_BOARD_WORKSPACE
): BoardRectangle {
  return {
    ...rectangle,
    x: clamp(rectangle.x + delta.x, 0, Math.max(0, workspace.width - rectangle.width)),
    y: clamp(rectangle.y + delta.y, 0, Math.max(0, workspace.height - rectangle.height))
  };
}

export function clampBoardResize(
  rectangle: BoardRectangle,
  delta: BoardPoint,
  workspace: BoardWorkspace = PORTRAIT_BOARD_WORKSPACE
): BoardRectangle {
  return {
    ...rectangle,
    width: clamp(rectangle.width + delta.x, BOARD_ITEM_MIN_WIDTH, Math.max(BOARD_ITEM_MIN_WIDTH, workspace.width - rectangle.x)),
    height: clamp(rectangle.height + delta.y, BOARD_ITEM_MIN_HEIGHT, Math.max(BOARD_ITEM_MIN_HEIGHT, workspace.height - rectangle.y))
  };
}

export function promoteBoardItem<T extends BoardItem>(item: T, siblings: readonly BoardItem[], updatedAt: string): T {
  const highest = siblings.reduce((maximum, candidate) => Math.max(maximum, candidate.zIndex), 0);
  return { ...item, zIndex: Math.min(10_000, highest + 1), updatedAt };
}

export function createPortraitBoardRectangle(
  kind: BoardItem["kind"],
  occupied: readonly (BoardRectangle | Pick<BoardItem, "rect">)[]
): BoardRectangle {
  const size = defaultSizes[kind];
  const rectangles = occupied.map((candidate) => "rect" in candidate ? candidate.rect : candidate);
  for (let y = BOARD_ITEM_MARGIN; y <= PORTRAIT_BOARD_WORKSPACE.height - size.height - BOARD_ITEM_MARGIN; y += BOARD_PLACEMENT_STEP) {
    for (let x = BOARD_ITEM_MARGIN; x <= PORTRAIT_BOARD_WORKSPACE.width - size.width - BOARD_ITEM_MARGIN; x += BOARD_PLACEMENT_STEP) {
      const candidate = { x, y, ...size };
      if (rectangles.every((rectangle) => separatedByGap(candidate, rectangle))) return candidate;
    }
  }
  throw new Error(`No non-overlapping portrait Board slot is available for ${kind}`);
}

function separatedByGap(left: BoardRectangle, right: BoardRectangle): boolean {
  return left.x + left.width + BOARD_ITEM_GAP <= right.x || right.x + right.width + BOARD_ITEM_GAP <= left.x
    || left.y + left.height + BOARD_ITEM_GAP <= right.y || right.y + right.height + BOARD_ITEM_GAP <= left.y;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}
