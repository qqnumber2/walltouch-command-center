import { expect, it } from "vitest";
import { findWidgetDragTarget, type WidgetDragRect } from "./widgetDragTarget";

const rects: WidgetDragRect[] = [
  { id: "own", left: 0, top: 0, width: 200, height: 100 },
  { id: "next", left: 220, top: 0, width: 200, height: 100 },
];

it("targets a card when the dragged center reaches that card", () => {
  expect(findWidgetDragTarget("own", rects, { x: 220, y: 0 })).toBe("next");
});

it.each([0, 10, 16])("does not target for a %s CSS-pixel gesture", (x) => {
  const adjacent: WidgetDragRect[] = [
    { id: "own", left: 0, top: 0, width: 10, height: 10 },
    { id: "next", left: 10, top: 0, width: 100, height: 10 },
  ];
  expect(findWidgetDragTarget("own", adjacent, { x, y: 0 })).toBeNull();
});

it("does not reorder when a 20-pixel drag leaves its center inside its own card", () => {
  expect(findWidgetDragTarget("own", rects, { x: 20, y: 0 })).toBeNull();
});

it.each([110, 500])("does not target when releasing in a gap or outside all cards (%s)", (x) => {
  expect(findWidgetDragTarget("own", rects, { x, y: 0 })).toBeNull();
});

it.each([NaN, Infinity, -Infinity])("rejects nonfinite delta %s", (value) => {
  expect(findWidgetDragTarget("own", rects, { x: value, y: 0 })).toBeNull();
  expect(findWidgetDragTarget("own", rects, { x: 220, y: value })).toBeNull();
});

it("rejects missing or invalid own geometry", () => {
  expect(findWidgetDragTarget("missing", rects, { x: 220, y: 0 })).toBeNull();
  expect(findWidgetDragTarget("own", [{ ...rects[0], width: 0 }, rects[1]], { x: 220, y: 0 })).toBeNull();
  expect(findWidgetDragTarget("own", [{ ...rects[0], left: Infinity }, rects[1]], { x: 220, y: 0 })).toBeNull();
});

it("ignores invalid target rectangles", () => {
  expect(findWidgetDragTarget("own", [rects[0], { ...rects[1], width: 0 }, { ...rects[1], top: NaN }], { x: 220, y: 0 })).toBeNull();
});

it("keeps its own bounds authoritative even when another rectangle overlaps", () => {
  expect(findWidgetDragTarget("own", [rects[0], { ...rects[1], left: 50 }], { x: 20, y: 0 })).toBeNull();
});

it("chooses the closest center among overlapping target cards", () => {
  const overlapping = [...rects, { id: "closer", left: 260, top: 0, width: 100, height: 100 }];
  expect(findWidgetDragTarget("own", overlapping, { x: 210, y: 0 })).toBe("closer");
});

it("breaks equal-distance overlaps by ID regardless of rectangle order", () => {
  const a = { ...rects[1], id: "a" };
  const b = { ...rects[1], id: "b" };
  expect(findWidgetDragTarget("own", [rects[0], b, a], { x: 220, y: 0 })).toBe("a");
  expect(findWidgetDragTarget("own", [rects[0], a, b], { x: 220, y: 0 })).toBe("a");
});
