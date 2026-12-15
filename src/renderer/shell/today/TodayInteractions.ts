import type { ModuleId } from "../../../shared/contracts";
import type { TodayScheduleEntry } from "./TodayViewModel";
import type { HomeCalendarTarget, HomeTasksMode } from "../../../shared/homeWidgets";

export interface TodayInteractions {
  openRoute(id: ModuleId): void;
  openWeather?(): void;
  openCalendar?(target: HomeCalendarTarget): void;
  openTasks?(mode: HomeTasksMode, id?: string): void;
  openSpotify?(section?: "search" | "queue" | "library" | "devices"): void;
  selectCalendarItem(id: string): void;
  selectReminderItem?(id: string): void;
  selectTaskItem(id: string): void;
  selectRecipeItem?(id: string): void;
  selectHeadline(id: string): void;
  toggleTask(id: string): void;
  selectQuickControl?(id: string): void;
}

export function createTodayInteractions(callbacks: TodayInteractions): TodayInteractions {
  return Object.freeze({ ...callbacks });
}

export function openScheduleEntry(entry: TodayScheduleEntry, interactions: TodayInteractions): void {
  if (entry.kind === "reminder") {
    if (interactions.selectReminderItem) interactions.selectReminderItem(entry.id);
    else interactions.openRoute("tasks");
  }
  else interactions.selectCalendarItem(entry.id);
}
