import { expect, it } from "vitest";
import { resizeWidgetFromPointer } from "./widgetResizeGeometry";

const grid = { gridWidth: 430, columnGap: 10, rowHeight: 100, rowGap: 20 };

it.each([
  { startWidth: 1 as const, deltaX: 0, width: 1 },
  { startWidth: 1 as const, deltaX: 110, width: 2 },
  { startWidth: 2 as const, deltaX: 110, width: 3 },
  { startWidth: 2 as const, deltaX: 220, width: 4 },
])("snaps a $startWidth-column widget plus $deltaX CSS pixels to width $width", ({ startWidth, deltaX, width }) => {
  expect(resizeWidgetFromPointer({ ...grid, startWidth, startHeight: 2, deltaX, deltaY: 0, minimumWidth: 1, minimumHeight: 1 })).toEqual({ width, height: 2 });
});

it("clamps width and height to widget minimums and the four-column grid", () => {
  expect(resizeWidgetFromPointer({ ...grid, startWidth: 3, startHeight: 3, deltaX: -900, deltaY: -900, minimumWidth: 2, minimumHeight: 2 })).toEqual({ width: 2, height: 2 });
  expect(resizeWidgetFromPointer({ ...grid, startWidth: 3, startHeight: 3, deltaX: 900, deltaY: 900, minimumWidth: 1, minimumHeight: 1 })).toEqual({ width: 4, height: 6 });
});

it("includes the row gap when converting vertical pointer movement", () => {
  expect(resizeWidgetFromPointer({ ...grid, startWidth: 2, startHeight: 2, deltaX: 0, deltaY: 120, minimumWidth: 1, minimumHeight: 1 })).toEqual({ width: 2, height: 3 });
});

it("keeps the authored width on a narrow screen while resizing height", () => {
  expect(resizeWidgetFromPointer({ ...grid, startWidth: 3, startHeight: 2, deltaX: -900, deltaY: 120, minimumWidth: 1, minimumHeight: 1, narrow: true })).toEqual({ width: 3, height: 3 });
});
