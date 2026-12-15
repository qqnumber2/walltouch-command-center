import { z } from "zod";

export const homeModuleIds = ["today", "news", "photos", "recipes"] as const;
export type HomeModuleId = (typeof homeModuleIds)[number];

export const homeLayoutColumns = 4;
export const homeLayoutRows = 12;
export const historicalTombstoneIds: readonly [] = [];

export interface HomeLayoutSpan {
  width: 1 | 2 | 4;
  height: 2 | 3;
}

interface HomeModuleDefinition {
  required: boolean;
  zone: "glance" | "routine";
  routineAffordances: number;
  spans: readonly HomeLayoutSpan[];
}

export const homeModuleRegistry: Record<HomeModuleId, HomeModuleDefinition> = {
  today: {
    required: true,
    zone: "glance",
    routineAffordances: 0,
    spans: [{ width: 4, height: 3 }, { width: 4, height: 2 }]
  },
  news: {
    required: false,
    zone: "glance",
    routineAffordances: 0,
    spans: [{ width: 4, height: 3 }, { width: 4, height: 2 }]
  },
  photos: {
    required: false,
    zone: "routine",
    routineAffordances: 1,
    spans: [{ width: 2, height: 3 }, { width: 2, height: 2 }, { width: 1, height: 2 }]
  },
  recipes: {
    required: false,
    zone: "routine",
    routineAffordances: 1,
    spans: [{ width: 2, height: 3 }, { width: 2, height: 2 }, { width: 1, height: 2 }]
  }
};

export function legalSpansFor(moduleId: HomeModuleId): readonly HomeLayoutSpan[] {
  return homeModuleRegistry[moduleId].spans;
}

const activeItemSchema = z.strictObject({
  moduleId: z.enum(homeModuleIds),
  x: z.number().int().min(0).max(homeLayoutColumns - 1),
  y: z.number().int().min(0).max(homeLayoutRows - 1),
  width: z.union([z.literal(1), z.literal(2), z.literal(4)]),
  height: z.union([z.literal(2), z.literal(3)]),
  visible: z.boolean()
});

const tombstoneSchema = z.never();
export type HomeLayoutItemV1 = z.infer<typeof activeItemSchema>;

function hasSpan(moduleId: HomeModuleId, width: number, height: number): boolean {
  return legalSpansFor(moduleId).some((span) => span.width === width && span.height === height);
}

function isInDeclaredZone(item: HomeLayoutItemV1): boolean {
  const zone = homeModuleRegistry[item.moduleId].zone;
  return zone === "glance"
    ? item.y >= 0 && item.y + item.height <= 6
    : item.y >= 6 && item.y + item.height <= homeLayoutRows;
}

function intersects(a: HomeLayoutItemV1, b: HomeLayoutItemV1): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function interactionFor(item: HomeLayoutItemV1): { interaction: "glance-only" | "routine-action"; routineAffordances: number } {
  const definition = homeModuleRegistry[item.moduleId];
  return definition.zone === "glance"
    ? { interaction: "glance-only", routineAffordances: 0 }
    : { interaction: "routine-action", routineAffordances: definition.routineAffordances };
}

export interface RoutineActionAffordance {
  visible: boolean;
  routine: boolean;
  row: number;
}

export function routineActionsMeetLowerHalfTarget(actions: readonly RoutineActionAffordance[]): boolean {
  const visibleRoutine = actions.filter((action) => action.visible && action.routine);
  return visibleRoutine.length === 0 || visibleRoutine.filter((action) => action.row >= 6).length / visibleRoutine.length >= 0.9;
}

export const homeLayoutSchema = z.strictObject({
  version: z.literal(1),
  columns: z.literal(homeLayoutColumns),
  rows: z.literal(homeLayoutRows),
  activeItems: z.array(activeItemSchema).min(1).max(homeModuleIds.length),
  tombstones: z.array(tombstoneSchema).max(0)
}).superRefine((layout, ctx) => {
  const ids = new Set<HomeModuleId>();
  for (const [index, item] of layout.activeItems.entries()) {
    if (ids.has(item.moduleId)) {
      ctx.addIssue({ code: "custom", path: ["activeItems", index], message: "Duplicate module" });
    }
    ids.add(item.moduleId);

    if (!hasSpan(item.moduleId, item.width, item.height)) {
      ctx.addIssue({ code: "custom", path: ["activeItems", index], message: "Illegal span" });
    }
    if (item.x + item.width > homeLayoutColumns || item.y + item.height > homeLayoutRows) {
      ctx.addIssue({ code: "custom", path: ["activeItems", index], message: "Out of bounds" });
    }
    if (!isInDeclaredZone(item)) {
      ctx.addIssue({ code: "custom", path: ["activeItems", index], message: "Item is outside its declared zone" });
    }
  }

  const today = layout.activeItems.find((item) => item.moduleId === "today");
  if (!today?.visible) {
    ctx.addIssue({ code: "custom", path: ["activeItems"], message: "Today is required and visible" });
  }

  for (let left = 0; left < layout.activeItems.length; left += 1) {
    for (let right = left + 1; right < layout.activeItems.length; right += 1) {
      if (intersects(layout.activeItems[left], layout.activeItems[right])) {
        ctx.addIssue({ code: "custom", path: ["activeItems", right], message: "Overlap" });
      }
    }
  }

  const actions = layout.activeItems.flatMap((item) => Array.from(
    { length: interactionFor(item).routineAffordances },
    () => ({ visible: item.visible, routine: true, row: item.y })
  ));
  if (!routineActionsMeetLowerHalfTarget(actions)) {
    ctx.addIssue({ code: "custom", path: ["activeItems"], message: "Routine actions must remain below midpoint" });
  }
});

export type HomeLayoutV1 = z.infer<typeof homeLayoutSchema>;
export type HomeLayout = HomeLayoutV1;

export const canonicalHomeLayout: HomeLayoutV1 = {
  version: 1,
  columns: homeLayoutColumns,
  rows: homeLayoutRows,
  activeItems: [
    { moduleId: "today", x: 0, y: 0, width: 4, height: 3, visible: true },
    { moduleId: "news", x: 0, y: 3, width: 4, height: 3, visible: true },
    { moduleId: "photos", x: 0, y: 6, width: 2, height: 3, visible: true },
    { moduleId: "recipes", x: 2, y: 6, width: 2, height: 3, visible: true }
  ],
  tombstones: []
};

export const qualificationLayoutFixtureIds = ["canonical", "sparse", "compact", "resized", "edge-dense"] as const;
export type QualificationLayoutFixtureId = (typeof qualificationLayoutFixtureIds)[number];

export const qualificationLayoutFixtures: Readonly<Record<QualificationLayoutFixtureId, HomeLayoutV1>> = Object.freeze({
  canonical: canonicalHomeLayout,
  sparse: {
    ...canonicalHomeLayout,
    activeItems: canonicalHomeLayout.activeItems.filter((item) => item.moduleId === "today")
  },
  compact: {
    ...canonicalHomeLayout,
    activeItems: [
      { moduleId: "today", x: 0, y: 0, width: 4, height: 2, visible: true },
      { moduleId: "news", x: 0, y: 2, width: 4, height: 2, visible: true },
      { moduleId: "photos", x: 0, y: 6, width: 2, height: 2, visible: true },
      { moduleId: "recipes", x: 2, y: 6, width: 2, height: 2, visible: true }
    ]
  },
  resized: {
    ...canonicalHomeLayout,
    activeItems: [
      { moduleId: "today", x: 0, y: 0, width: 4, height: 2, visible: true },
      { moduleId: "news", x: 0, y: 2, width: 4, height: 2, visible: true },
      { moduleId: "photos", x: 0, y: 6, width: 1, height: 2, visible: true },
      { moduleId: "recipes", x: 2, y: 6, width: 1, height: 2, visible: true }
    ]
  },
  "edge-dense": {
    ...canonicalHomeLayout,
    activeItems: [
      { moduleId: "today", x: 0, y: 0, width: 4, height: 2, visible: true },
      { moduleId: "news", x: 0, y: 2, width: 4, height: 3, visible: true },
      { moduleId: "photos", x: 0, y: 6, width: 2, height: 3, visible: true },
      { moduleId: "recipes", x: 2, y: 10, width: 2, height: 2, visible: true }
    ]
  }
});
