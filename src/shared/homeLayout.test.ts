import {
  canonicalHomeLayout,
  homeLayoutSchema,
  homeModuleRegistry,
  interactionFor,
  legalSpansFor,
  routineActionsMeetLowerHalfTarget
} from "./homeLayout";

const expectedCanonicalLayout = {
  version: 1,
  columns: 4,
  rows: 12,
  activeItems: [
    { moduleId: "today", x: 0, y: 0, width: 4, height: 3, visible: true },
    { moduleId: "news", x: 0, y: 3, width: 4, height: 3, visible: true },
    { moduleId: "photos", x: 0, y: 6, width: 2, height: 3, visible: true },
    { moduleId: "recipes", x: 2, y: 6, width: 2, height: 3, visible: true }
  ],
  tombstones: []
} as const;

function withItem(moduleId: string, patch: Record<string, unknown>) {
  return {
    ...canonicalHomeLayout,
    activeItems: canonicalHomeLayout.activeItems.map((item) => item.moduleId === moduleId ? { ...item, ...patch } : item)
  };
}

describe("HomeLayoutV1", () => {
  it("persists the exact canonical document", () => {
    expect(canonicalHomeLayout).toEqual(expectedCanonicalLayout);
    expect(homeLayoutSchema.parse(canonicalHomeLayout)).toEqual(expectedCanonicalLayout);
  });

  it("derives upper and lower interaction classes", () => {
    expect(interactionFor(canonicalHomeLayout.activeItems[0])).toEqual({ interaction: "glance-only", routineAffordances: 0 });
    expect(interactionFor(canonicalHomeLayout.activeItems[1])).toEqual({ interaction: "glance-only", routineAffordances: 0 });
    expect(interactionFor(canonicalHomeLayout.activeItems[2])).toEqual({ interaction: "routine-action", routineAffordances: 1 });
  });

  it("accepts zero visible routine actions", () => {
    expect(routineActionsMeetLowerHalfTarget([])).toBe(true);
  });

  it("excludes hidden and non-routine actions from the ratio", () => {
    expect(routineActionsMeetLowerHalfTarget([
      { visible: false, routine: true, row: 0 },
      { visible: true, routine: false, row: 0 }
    ])).toBe(true);
  });

  it("accepts exactly 90 percent of visible routine actions below the midpoint", () => {
    expect(routineActionsMeetLowerHalfTarget([
      ...Array.from({ length: 9 }, () => ({ visible: true, routine: true, row: 6 })),
      { visible: true, routine: true, row: 5 }
    ])).toBe(true);
  });

  it("uses the exact ratio boundary without rounding", () => {
    expect(routineActionsMeetLowerHalfTarget([
      ...Array.from({ length: 9 }, () => ({ visible: true, routine: true, row: 6 })),
      { visible: true, routine: true, row: 5 }
    ])).toBe(true);
    expect(routineActionsMeetLowerHalfTarget([
      ...Array.from({ length: 8 }, () => ({ visible: true, routine: true, row: 6 })),
      { visible: true, routine: true, row: 5 }
    ])).toBe(false);
  });

  it("publishes ordered span cycles and the exact optional inventory", () => {
    expect(homeModuleRegistry.today.spans).toEqual([{ width: 4, height: 3 }, { width: 4, height: 2 }]);
    expect(homeModuleRegistry.news.spans).toEqual([{ width: 4, height: 3 }, { width: 4, height: 2 }]);
    expect(homeModuleRegistry.photos.spans).toEqual([{ width: 2, height: 3 }, { width: 2, height: 2 }, { width: 1, height: 2 }]);
    expect(homeModuleRegistry.recipes.spans).toEqual([{ width: 2, height: 3 }, { width: 2, height: 2 }, { width: 1, height: 2 }]);
    expect(legalSpansFor("photos")).toEqual(homeModuleRegistry.photos.spans);
  });

  it("allows a hidden optional module only when it remains non-colliding and legal", () => {
    expect(homeLayoutSchema.safeParse(withItem("news", { visible: false })).success).toBe(true);
    expect(homeLayoutSchema.safeParse(withItem("news", { y: 0, visible: false })).success).toBe(false);
  });

  it("rejects fewer than 90 percent of visible routine actions below the midpoint", () => {
    expect(routineActionsMeetLowerHalfTarget([
      ...Array.from({ length: 8 }, () => ({ visible: true, routine: true, row: 6 })),
      ...Array.from({ length: 2 }, () => ({ visible: true, routine: true, row: 5 }))
    ])).toBe(false);
  });

  it.each([
    ["duplicate active IDs", { ...canonicalHomeLayout, activeItems: [...canonicalHomeLayout.activeItems.slice(0, 3), canonicalHomeLayout.activeItems[2]] }],
    ["overlap", withItem("news", { y: 0 })],
    ["illegal span", withItem("photos", { width: 4 })],
    ["negative coordinate", withItem("today", { x: -1 })],
    ["out-of-range coordinate", withItem("photos", { y: 10 })],
    ["boundary-crossing coordinate", withItem("today", { x: 1 })],
    ["unknown active ID", withItem("photos", { moduleId: "weather" })],
    ["missing Today", { ...canonicalHomeLayout, activeItems: canonicalHomeLayout.activeItems.slice(1) }],
    ["hidden Today", withItem("today", { visible: false })],
    ["midpoint crossing", withItem("today", { y: 4 })],
    ["Recipes upper placement", withItem("recipes", { y: 0 })]
  ])("rejects %s", (_name, layout) => {
    expect(homeLayoutSchema.safeParse(layout).success).toBe(false);
  });

  it("rejects every arbitrary tombstone while the historical registry is empty", () => {
    expect(homeLayoutSchema.safeParse({
      ...canonicalHomeLayout,
      tombstones: [{ moduleId: "today", removedInSchemaVersion: 1, previousX: 0, previousY: 0, previousWidth: 4, previousHeight: 3 }]
    }).success).toBe(false);
  });

  it.each([
    ["unknown document key", { ...canonicalHomeLayout, theme: "moonlit" }],
    ["wrong version", { ...canonicalHomeLayout, version: 2 }],
    ["fractional origin", withItem("photos", { x: 0.5 })],
    ["fractional span", withItem("photos", { height: 2.5 })],
    ["non-boolean visibility", withItem("photos", { visible: "true" })]
  ])("strictly rejects %s", (_name, layout) => {
    expect(homeLayoutSchema.safeParse(layout).success).toBe(false);
  });
});
