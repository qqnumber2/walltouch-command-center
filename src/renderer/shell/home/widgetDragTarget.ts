export interface WidgetDragRect {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

function isValidRect(rect: WidgetDragRect): boolean {
  return [rect.left, rect.top, rect.width, rect.height,
    rect.left + rect.width, rect.top + rect.height].every(Number.isFinite)
    && rect.width > 0 && rect.height > 0;
}

function contains(rect: WidgetDragRect, x: number, y: number): boolean {
  return x >= rect.left && x <= rect.left + rect.width
    && y >= rect.top && y <= rect.top + rect.height;
}

/** Geometry and movement must both use CSS pixels, with the original untransformed card bounds. */
export function findWidgetDragTarget(
  ownId: string,
  rects: readonly WidgetDragRect[],
  delta: { x: number; y: number },
): string | null {
  if (!Number.isFinite(delta.x) || !Number.isFinite(delta.y)
    || Math.hypot(delta.x, delta.y) <= 16) return null;
  const own = rects.find(rect => rect.id === ownId);
  if (!own || !isValidRect(own)) return null;
  const x = own.left + own.width / 2 + delta.x;
  const y = own.top + own.height / 2 + delta.y;
  if (!Number.isFinite(x) || !Number.isFinite(y) || contains(own, x, y)) return null;
  return rects.filter(rect => rect.id !== ownId && isValidRect(rect) && contains(rect, x, y)).sort((a, b) =>
    Math.hypot(x - a.left - a.width / 2, y - a.top - a.height / 2)
      - Math.hypot(x - b.left - b.width / 2, y - b.top - b.height / 2)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )[0]?.id ?? null;
}
