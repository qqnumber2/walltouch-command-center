import { z } from "zod";
import { isPurposeTheme, isWorldTheme, type PurposeThemeId, type VisualThemeId } from "./themeContracts";

export const homeWidgetIds = ["clock", "weather", "house", "calendar", "tasks", "news", "portfolio", "recipes", "photos", "spotify", "ai"] as const;
export type HomeWidgetId = typeof homeWidgetIds[number];
export const homeCalendarModes = ["agenda", "week", "month"] as const;
export const homeCalendarModeSchema = z.enum(homeCalendarModes);
export type HomeCalendarMode = z.infer<typeof homeCalendarModeSchema>;
export const homeCalendarModeLabels: Record<HomeCalendarMode, string> = { agenda: "Agenda", week: "7 days", month: "Month" };
export interface HomeCalendarTarget { readonly date: string; readonly eventId?: string; readonly create?: boolean }
export type HomeWidgetWidth = 1 | 2 | 3 | 4;
export const homeTasksModes = ["tasks", "lists", "reminders"] as const;
export const homeTasksModeSchema = z.enum(homeTasksModes);
export type HomeTasksMode = z.infer<typeof homeTasksModeSchema>;
export const homeTasksModeLabels: Record<HomeTasksMode, string> = { tasks: "Tasks", lists: "Lists", reminders: "Reminders" };
export const widgetLabels: Record<HomeWidgetId, string> = { clock: "Clock & date", weather: "Weather", house: "Home controls", calendar: "Calendar", tasks: "Tasks", news: "Morning briefing", portfolio: "Investments", recipes: "Recipes", photos: "Family photos", spotify: "Spotify", ai: "Ask AI" };
export const widgetMinimumHeight: Record<HomeWidgetId, number> = { clock: 2, weather: 3, house: 1, calendar: 2, tasks: 3, news: 3, portfolio: 3, recipes: 3, photos: 3, spotify: 1, ai: 2 };
export const widgetMinimumWidth: Record<HomeWidgetId, HomeWidgetWidth> = { clock: 1, weather: 1, house: 1, calendar: 2, tasks: 1, news: 1, portfolio: 1, recipes: 1, photos: 1, spotify: 1, ai: 1 };
export function minimumWidgetHeight(id: HomeWidgetId, calendarMode: HomeCalendarMode = "agenda"): number {
  return id === "calendar" ? calendarMode === "month" ? 5 : calendarMode === "week" ? 3 : 2 : widgetMinimumHeight[id];
}
export const homeWidgetSchema = z.strictObject({
  id: z.enum(homeWidgetIds), width: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  height: z.number().int().min(1).max(6), visible: z.boolean()
});
const themeArrangementSchema = z.strictObject({ customized: z.boolean(), widgets: z.array(homeWidgetSchema).length(homeWidgetIds.length) })
  .refine(layout => new Set(layout.widgets.map(item => item.id)).size === homeWidgetIds.length, "Each widget must appear once");
export const homeWidgetsSchema = z.strictObject({
  version: z.literal(1), revision: z.number().int().nonnegative(), customized: z.boolean(),
  tasksMode: homeTasksModeSchema.default("tasks"),
  calendarMode: homeCalendarModeSchema.default("agenda"),
  themeLayouts: z.strictObject({ velvet: themeArrangementSchema.optional(), nightcap: themeArrangementSchema.optional(), jarvis: themeArrangementSchema.optional(), solstice: themeArrangementSchema.optional(), orbital: themeArrangementSchema.optional(), studio: themeArrangementSchema.optional(), voltage: themeArrangementSchema.optional(), stillwater: themeArrangementSchema.optional(), playhouse: themeArrangementSchema.optional(), regatta: themeArrangementSchema.optional(), rainwild: themeArrangementSchema.optional(), edition: themeArrangementSchema.optional(), spellbound: themeArrangementSchema.optional(), mixtape: themeArrangementSchema.optional(), patchwork: themeArrangementSchema.optional() }).optional(),
  widgets: z.array(homeWidgetSchema).length(homeWidgetIds.length)
}).refine(layout => new Set(layout.widgets.map(item => item.id)).size === homeWidgetIds.length, "Each widget must appear once");
export type HomeWidget = z.infer<typeof homeWidgetSchema>;
export type HomeWidgets = z.infer<typeof homeWidgetsSchema>;
export interface HomeWidgetsApi { getHomeWidgets(): Promise<HomeWidgets>; saveHomeWidgets(layout: HomeWidgets): Promise<HomeWidgets> }
export const defaultHomeWidgets: HomeWidgets = {
  version: 1, revision: 0, customized: false, tasksMode: "tasks", calendarMode: "agenda",
  widgets: [
    { id: "clock", width: 2, height: 3, visible: true }, { id: "weather", width: 2, height: 3, visible: true },
    { id: "house", width: 4, height: 1, visible: true }, { id: "calendar", width: 4, height: 2, visible: true },
    { id: "tasks", width: 2, height: 4, visible: true }, { id: "news", width: 2, height: 4, visible: true },
    { id: "portfolio", width: 4, height: 3, visible: true }, { id: "recipes", width: 2, height: 3, visible: true },
    { id: "photos", width: 2, height: 3, visible: true }, { id: "spotify", width: 4, height: 1, visible: false },
    { id: "ai", width: 2, height: 2, visible: false }
  ]
};

const purposeWidgetOrder: Record<PurposeThemeId, readonly HomeWidgetId[]> = {
  voltage: ["clock", "weather", "house", "calendar", "tasks", "spotify"],
  stillwater: ["clock", "weather", "calendar", "tasks", "house", "spotify"],
  playhouse: ["clock", "weather", "calendar", "tasks", "spotify"]
};

/** Fresh arrangement values keep the authored theme's choices without changing saved layouts. */
export function defaultWidgetsForTheme(theme: VisualThemeId): HomeWidget[] {
  if (isWorldTheme(theme)) return defaultHomeWidgets.widgets.map(widget => ({ ...widget, visible: widget.id === "spotify" || widget.visible, ...(widget.id === "spotify" ? { height: 3 } : {}) }));
  if (!isPurposeTheme(theme)) return structuredClone(defaultHomeWidgets.widgets);
  const order = purposeWidgetOrder[theme];
  const ids = [...order, ...homeWidgetIds.filter(id => !order.includes(id))];
  return ids.map(id => {
    const widget = defaultHomeWidgets.widgets.find(item => item.id === id)!;
    return { ...widget, visible: order.includes(id),
      ...(theme === "voltage" && id === "house" ? { height: 3 } : {}),
      ...(theme === "playhouse" && id === "tasks" ? { width: 4 as const, height: 3 } : {})
    };
  });
}

export function packWidgets(widgets: readonly HomeWidget[], calendarMode: HomeCalendarMode = "agenda"): Array<HomeWidget & { x: number; y: number }> {
  const packed: Array<HomeWidget & { x: number; y: number }> = [];
  for (const original of widgets.filter(item => item.visible)) {
    const widget = { ...original, width: Math.max(original.width, widgetMinimumWidth[original.id]) as HomeWidgetWidth, height: Math.max(original.height, minimumWidgetHeight(original.id, calendarMode)) };
    let placed = false;
    for (let y = 0; !placed && y < 66; y++) for (let x = 0; !placed && x <= 4 - widget.width; x++) {
      const overlaps = packed.some(item => x < item.x + item.width && x + widget.width > item.x && y < item.y + item.height && y + widget.height > item.y);
      if (!overlaps) { packed.push({ ...widget, x, y }); placed = true; }
    }
  }
  return packed;
}

export function reorderWidget(layout: HomeWidgets, id: HomeWidgetId, before: HomeWidgetId, placement: "before" | "after" = "before"): HomeWidgets {
  if (id === before) return layout;
  const item = layout.widgets.find(widget => widget.id === id);
  if (!item) return layout;
  const remaining = layout.widgets.filter(widget => widget.id !== id);
  remaining.splice(Math.max(0, remaining.findIndex(widget => widget.id === before)) + (placement === "after" ? 1 : 0), 0, item);
  return { ...layout, customized: true, widgets: remaining };
}

export function resizeWidget(layout: HomeWidgets, id: HomeWidgetId, width: HomeWidgetWidth, height: number): HomeWidgets {
  const fittedWidth = Math.max(widgetMinimumWidth[id], Math.min(4, width)) as HomeWidgetWidth;
  return { ...layout, customized: true, widgets: layout.widgets.map(item => item.id === id ? { ...item, width: fittedWidth, height: Math.max(minimumWidgetHeight(id, layout.calendarMode), Math.min(6, Math.round(height))) } : item) };
}
