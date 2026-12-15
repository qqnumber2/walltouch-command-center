import type { HomeLayoutV1, HomeModuleId } from "../../../shared/homeLayout";

export interface LiveHomeGeometryEntry {
  readonly moduleId: HomeModuleId;
  readonly rect: Readonly<{ x: number; y: number; width: number; height: number }>;
  readonly anchor: Readonly<{ x: number; y: number }>;
  readonly span: Readonly<{ width: number; height: number }>;
}

export type LiveHomeGeometryFrame = readonly LiveHomeGeometryEntry[];

export function buildLiveHomeGeometryFrame(
  layout: HomeLayoutV1,
  stageRect: DOMRectReadOnly,
  cardRects: ReadonlyMap<HomeModuleId, DOMRectReadOnly>
): LiveHomeGeometryFrame {
  if (!validRect(stageRect)) return Object.freeze([]);
  const entries = [...layout.activeItems]
    .filter((item) => item.visible)
    .sort((left, right) => left.y - right.y || left.x - right.x || registryOrder(left.moduleId) - registryOrder(right.moduleId))
    .flatMap((item): LiveHomeGeometryEntry[] => {
      const cardRect = cardRects.get(item.moduleId);
      if (!cardRect || !validRect(cardRect)) return [];
      const entry: LiveHomeGeometryEntry = {
        moduleId: item.moduleId,
        rect: Object.freeze({ x: cardRect.left - stageRect.left, y: cardRect.top - stageRect.top, width: cardRect.width, height: cardRect.height }),
        anchor: Object.freeze({ x: item.x / 4, y: item.y / 12 }),
        span: Object.freeze({ width: item.width / 4, height: item.height / 12 })
      };
      return [Object.freeze(entry)];
    });
  return Object.freeze(entries);
}

function validRect(rect: DOMRectReadOnly): boolean {
  return [rect.left, rect.top, rect.width, rect.height].every(Number.isFinite) && rect.width > 0 && rect.height > 0;
}

function registryOrder(moduleId: HomeModuleId): number {
  return ["today", "news", "photos", "recipes"].indexOf(moduleId);
}
