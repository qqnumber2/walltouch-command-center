import { describe, expect, it } from "vitest";
import { defaultHomeWidgets, homeWidgetsSchema, packWidgets, reorderWidget, resizeWidget } from "./homeWidgets";

describe("Home widget layout", () => {
  it("keeps old layouts in Agenda and preserves an explicit calendar view without customizing", () => {
    const legacy = JSON.parse(JSON.stringify(defaultHomeWidgets));
    delete legacy.calendarMode;
    expect(homeWidgetsSchema.parse(legacy)).toMatchObject({ calendarMode: "agenda", customized: false });
    expect(homeWidgetsSchema.parse({ ...legacy, calendarMode: "month" })).toMatchObject({ calendarMode: "month", customized: false });
    expect(homeWidgetsSchema.safeParse({ ...legacy, calendarMode: "invalid" }).success).toBe(false);
  });
  it("allows single-column and three-column sizes and packs adjacent cells without overlap", () => {
    const next = resizeWidget(resizeWidget(defaultHomeWidgets, "clock", 1, 3), "weather", 3, 3);
    expect(homeWidgetsSchema.safeParse(next).success).toBe(true);
    const packed = packWidgets(next.widgets);
    expect(packed.find(item => item.id === "clock")).toMatchObject({ x: 0, y: 0, width: 1 });
    expect(packed.find(item => item.id === "weather")).toMatchObject({ x: 1, y: 0, width: 3 });
  });
  it("reserves usable calendar grid space without rewriting saved dimensions", () => {
    const month = { ...defaultHomeWidgets, calendarMode: "month" as const };
    const packed = packWidgets(month.widgets, month.calendarMode);
    expect(packed.find(item => item.id === "calendar")).toMatchObject({ height: 5 });
    expect(month.widgets.find(item => item.id === "calendar")).toMatchObject({ height: 2 });
    expect(resizeWidget(month, "calendar", 1, 1).widgets.find(item => item.id === "calendar")).toMatchObject({ width: 2, height: 5 });
    expect(packWidgets(month.widgets, "week").find(item => item.id === "calendar")?.height).toBe(3);
  });
  it("defaults legacy layouts to Tasks and preserves a valid content preference without rearranging the theme", () => {
    const { tasksMode: _legacyMode, ...legacy } = { ...defaultHomeWidgets, tasksMode: "tasks" };
    void _legacyMode;
    expect(homeWidgetsSchema.parse(legacy)).toMatchObject({ tasksMode: "tasks", customized: false });
    expect(homeWidgetsSchema.parse({ ...legacy, tasksMode: "reminders" })).toMatchObject({ tasksMode: "reminders", customized: false });
    expect(homeWidgetsSchema.safeParse({ ...legacy, tasksMode: "unknown" }).success).toBe(false);
  });
  it("packs resized cards without overlap and preserves explicit ordering", () => {
    const layout = resizeWidget(reorderWidget(defaultHomeWidgets, "portfolio", "tasks"), "portfolio", 2, 3);
    const packed = packWidgets(layout.widgets);
    expect(packed.find(item => item.id === "portfolio")).toMatchObject({ x: 0, y: 6, width: 2, height: 3 });
    for (let i = 0; i < packed.length; i++) for (let j = i + 1; j < packed.length; j++) {
      const a = packed[i]!, b = packed[j]!;
      expect(a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y).toBe(false);
    }
  });
  it("does not mutate saved state when resizing a draft", () => {
    const resized = resizeWidget(defaultHomeWidgets, "tasks", 4, 5);
    expect(resized.widgets.find(item => item.id === "tasks")).toMatchObject({ width: 4, height: 5 });
    expect(defaultHomeWidgets.widgets.find(item => item.id === "tasks")).toMatchObject({ width: 2, height: 4 });
  });
  it("moves a widget after its successor and clamps small widgets to usable heights", () => {
    const moved = reorderWidget(defaultHomeWidgets, "tasks", "news", "after");
    expect(moved.widgets.findIndex(item => item.id === "tasks")).toBe(5);
    expect(resizeWidget(defaultHomeWidgets, "weather", 2, 1).widgets.find(item => item.id === "weather")?.height).toBe(3);
  });
  it("rejects duplicates, unknown widgets and invalid spans", () => {
    expect(homeWidgetsSchema.safeParse({ ...defaultHomeWidgets, widgets: [...defaultHomeWidgets.widgets, defaultHomeWidgets.widgets[0]] }).success).toBe(false);
    expect(homeWidgetsSchema.safeParse({ ...defaultHomeWidgets, widgets: [{ id: "unknown", width: 8, height: 1, visible: true }] }).success).toBe(false);
  });
});
