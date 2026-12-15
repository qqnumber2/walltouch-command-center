import { homeLayoutColumns, homeLayoutRows } from "../../../shared/homeLayout";

export interface GridCssSize {
  readonly width: number;
  readonly height: number;
}

export function logicalGridCellPhysicalSize(bounds: GridCssSize, devicePixelRatio: number): Readonly<{ width: number; height: number }> | null {
  if (!Number.isFinite(bounds.width) || !Number.isFinite(bounds.height) || !Number.isFinite(devicePixelRatio)
    || bounds.width <= 0 || bounds.height <= 0 || devicePixelRatio <= 0) return null;
  return Object.freeze({
    width: bounds.width * devicePixelRatio / homeLayoutColumns,
    height: bounds.height * devicePixelRatio / homeLayoutRows
  });
}
