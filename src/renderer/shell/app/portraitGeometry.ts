import { minimumTargetCssPx } from "../../shared/interaction/definition";

export interface PortraitGeometryInput {
  viewportWidth: number;
  viewportHeight: number;
  devicePixelRatio: number;
  textScale: number;
}

export interface PortraitGeometry {
  mode: "grid" | "single-column";
  columns: 1 | 4;
  compactColumns: 1 | 2;
  dockColumns: 8 | 12;
  dockRows: 1 | 2;
  controlBandCssPx: number;
  rows: 12;
  minimumTargetCssPx: number;
  gapCssPx: number;
  rowSixTopCssPx: number;
}

const gapCssPx = 12;
const rows = 12 as const;
const stageInsetCssPx = 18;

export function selectPortraitGeometry({ viewportWidth, viewportHeight, devicePixelRatio, textScale }: PortraitGeometryInput): PortraitGeometry {
  const usableWidth = Number.isFinite(viewportWidth) ? viewportWidth : 0;
  const usableHeight = Number.isFinite(viewportHeight) ? viewportHeight : 0;
  const supportedScale = [1, 1.25, 1.5].some((scale) => Math.abs(scale - devicePixelRatio) < 0.01);
  const stageWidth = Math.max(0, usableWidth - (stageInsetCssPx * 2));
  const dockColumns = stageWidth >= 1100 ? 12 : 8;
  const dockRows = 1 as const;
  const controlBandCssPx = minimumTargetCssPx + gapCssPx;
  const minimumGridWidth = (minimumTargetCssPx * 4) + (gapCssPx * 3);
  const minimumGridHeight = (minimumTargetCssPx * rows) + (gapCssPx * (rows - 1));
  const stageHeight = Math.max(0, usableHeight - controlBandCssPx);
  const stageContentHeight = Math.max(0, stageHeight - (stageInsetCssPx * 2));
  const fitsGrid = supportedScale && stageWidth >= minimumGridWidth && stageContentHeight >= minimumGridHeight && textScale < 2;
  const compactColumns = stageWidth >= 700 ? 2 : 1;

  return {
    mode: fitsGrid ? "grid" : "single-column",
    columns: fitsGrid ? 4 : 1,
    compactColumns,
    dockColumns,
    dockRows,
    controlBandCssPx,
    rows,
    minimumTargetCssPx,
    gapCssPx,
    rowSixTopCssPx: stageInsetCssPx + (stageContentHeight / 2) + (gapCssPx / 2)
  };
}
