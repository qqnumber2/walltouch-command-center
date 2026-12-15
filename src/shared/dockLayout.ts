export const dockPhysicalHeightPx = 112;
export const dockMinimumPhysicalTargetPx = 72;
export const dockHorizontalPaddingCssPx = 18;
export const dockVerticalPaddingCssPx = 8;
export const dockGapCssPx = 10;

export function dockWindowHeightCssPx(scaleFactor: number): number {
  const normalizedScale = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;
  return Math.max(80, Math.round(dockPhysicalHeightPx / normalizedScale));
}
