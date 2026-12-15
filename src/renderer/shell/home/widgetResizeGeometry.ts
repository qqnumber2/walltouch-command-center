import type { HomeWidgetWidth } from "../../../shared/homeWidgets";

export interface WidgetResizeGeometry {
  gridWidth: number;
  columnGap: number;
  rowHeight: number;
  rowGap: number;
  startWidth: HomeWidgetWidth;
  startHeight: number;
  deltaX: number;
  deltaY: number;
  minimumWidth: HomeWidgetWidth;
  minimumHeight: number;
  narrow?: boolean;
}

export interface WidgetResizeResult {
  width: HomeWidgetWidth;
  height: number;
}

/** Converts pointer movement and CSS Grid tracks in the same CSS-pixel coordinate space. */
export function resizeWidgetFromPointer(input: WidgetResizeGeometry): WidgetResizeResult {
  const columnGap = finiteNonnegative(input.columnGap);
  const rowGap = finiteNonnegative(input.rowGap);
  const gridWidth = finitePositive(input.gridWidth, 4);
  const rowHeight = finitePositive(input.rowHeight, 1);
  const columnWidth = Math.max(1, (gridWidth - columnGap * 3) / 4);
  const columnPitch = columnWidth + columnGap;
  const rowPitch = rowHeight + rowGap;
  const width = input.narrow
    ? input.startWidth
    : clamp(Math.round((widgetPixels(input.startWidth, columnWidth, columnGap) + finite(input.deltaX) + columnGap) / columnPitch), input.minimumWidth, 4) as HomeWidgetWidth;
  const height = clamp(Math.round((widgetPixels(input.startHeight, rowHeight, rowGap) + finite(input.deltaY) + rowGap) / rowPitch), input.minimumHeight, 6);
  return { width, height };
}

function widgetPixels(span: number, track: number, gap: number): number {
  return span * track + Math.max(0, span - 1) * gap;
}

function finite(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function finiteNonnegative(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function finitePositive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
