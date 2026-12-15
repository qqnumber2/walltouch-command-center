import { describe, expect, it } from "vitest";
import type { BoardItem, BoardRectangle } from "../../../shared/board";
import {
  BOARD_ITEM_MIN_HEIGHT,
  BOARD_ITEM_MIN_WIDTH,
  PORTRAIT_BOARD_WORKSPACE,
  clampBoardMove,
  clampBoardResize,
  createPortraitBoardRectangle,
  promoteBoardItem
} from "./boardLayout";

const timestamp = "2026-09-02T18:00:00.000Z";

function note(id: string, zIndex: number): BoardItem {
  return {
    id,
    pageId: "page-one",
    kind: "note",
    title: `Note ${id}`,
    body: "",
    rect: { x: 40, y: 50, width: 360, height: 260 },
    zIndex,
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

describe("boardLayout", () => {
  it("clamps a moved rectangle to every portrait workspace edge", () => {
    const rectangle: BoardRectangle = { x: 40, y: 60, width: 360, height: 260 };

    expect(clampBoardMove(rectangle, { x: -500, y: -500 })).toEqual({ x: 0, y: 0, width: 360, height: 260 });
    expect(clampBoardMove(rectangle, { x: 5_000, y: 5_000 })).toEqual({
      x: PORTRAIT_BOARD_WORKSPACE.width - 360,
      y: PORTRAIT_BOARD_WORKSPACE.height - 260,
      width: 360,
      height: 260
    });
  });

  it("clamps resize to the card minimum and remaining workspace", () => {
    expect(clampBoardResize({ x: 900, y: 1_300, width: 280, height: 260 }, { x: -1_000, y: -1_000 })).toEqual({
      x: 900,
      y: 1_300,
      width: BOARD_ITEM_MIN_WIDTH,
      height: BOARD_ITEM_MIN_HEIGHT
    });
    expect(clampBoardResize({ x: 900, y: 1_300, width: 280, height: 260 }, { x: 2_000, y: 2_000 })).toEqual({
      x: 900,
      y: 1_300,
      width: PORTRAIT_BOARD_WORKSPACE.width - 900,
      height: PORTRAIT_BOARD_WORKSPACE.height - 1_300
    });
  });

  it("promotes the selected item one layer above its siblings", () => {
    const selected = note("selected", 2);

    expect(promoteBoardItem(selected, [selected, note("middle", 4), note("front", 9)], "2026-09-02T18:05:00.000Z")).toMatchObject({
      id: "selected",
      zIndex: 10,
      updatedAt: "2026-09-02T18:05:00.000Z"
    });
  });

  it("supplies readable, staggered portrait defaults for every Board item kind", () => {
    const first = createPortraitBoardRectangle("note", []);
    const second = createPortraitBoardRectangle("checklist", [first]);
    const drawing = createPortraitBoardRectangle("drawing-region", [first, second]);

    expect(first).toEqual({ x: 36, y: 36, width: 480, height: 300 });
    expect(second.x).toBeGreaterThan(first.x);
    expect(second.y).toBe(first.y);
    expect(second.x - (first.x + first.width)).toBeGreaterThanOrEqual(24);
    expect(second.width).toBeGreaterThanOrEqual(BOARD_ITEM_MIN_WIDTH);
    expect(second.height).toBeGreaterThanOrEqual(BOARD_ITEM_MIN_HEIGHT);
    expect(drawing).toMatchObject({ width: 760, height: 520 });
    expect(drawing.x + drawing.width).toBeLessThanOrEqual(PORTRAIT_BOARD_WORKSPACE.width);
    expect(drawing.y + drawing.height).toBeLessThanOrEqual(PORTRAIT_BOARD_WORKSPACE.height);
  });

  it("keeps the first six representative mixed items disjoint with a useful opening gap", () => {
    const kinds = ["note", "drawing-region", "checklist", "task", "recipe", "photo"] as const;
    const rectangles = placeSequence(kinds);
    const [first, second] = rectangles;

    expect(hasUsefulGap(first, second)).toBe(true);
    for (let left = 0; left < rectangles.length; left += 1) {
      const candidate = rectangles[left];
      expect(candidate.x).toBeGreaterThanOrEqual(0);
      expect(candidate.y).toBeGreaterThanOrEqual(0);
      expect(candidate.x + candidate.width).toBeLessThanOrEqual(PORTRAIT_BOARD_WORKSPACE.width);
      expect(candidate.y + candidate.height).toBeLessThanOrEqual(PORTRAIT_BOARD_WORKSPACE.height);
      for (let right = left + 1; right < rectangles.length; right += 1) {
        expect(intersectionArea(candidate, rectangles[right])).toBe(0);
        expect(hasUsefulGap(candidate, rectangles[right])).toBe(true);
      }
    }
  });

  it.each([
    [["note", "drawing-region"] as const],
    [["drawing-region", "note", "checklist"] as const]
  ])("packs size-aware creation order %j without overlap", (kinds) => {
    const rectangles = placeSequence(kinds);
    for (let left = 0; left < rectangles.length; left += 1) for (let right = left + 1; right < rectangles.length; right += 1) {
      expect(intersectionArea(rectangles[left], rectangles[right])).toBe(0);
      expect(hasUsefulGap(rectangles[left], rectangles[right])).toBe(true);
    }
  });
});

function placeSequence(kinds: readonly BoardItem["kind"][]): BoardRectangle[] {
  const rectangles: BoardRectangle[] = [];
  for (const kind of kinds) rectangles.push(createPortraitBoardRectangle(kind, rectangles));
  return rectangles;
}

function hasUsefulGap(left: BoardRectangle, right: BoardRectangle): boolean {
  return left.x + left.width + 24 <= right.x || right.x + right.width + 24 <= left.x
    || left.y + left.height + 24 <= right.y || right.y + right.height + 24 <= left.y;
}

function intersectionArea(left: BoardRectangle, right: BoardRectangle): number {
  const width = Math.max(0, Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x));
  const height = Math.max(0, Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y));
  return width * height;
}
