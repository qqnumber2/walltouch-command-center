import type { CalendarEventView } from "../../../shared/information";
import type { HomeCalendarMode } from "../../../shared/homeWidgets";

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

function dateParts(dateKey: string): readonly [number, number, number] {
  const match = DATE_ONLY.exec(dateKey);
  if (!match) throw new Error(`Invalid calendar date: ${dateKey}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function utcDateKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

export function shiftDateKey(dateKey: string, days: number): string {
  const [year, month, day] = dateParts(dateKey);
  return utcDateKey(new Date(Date.UTC(year, month - 1, day + days, 12)));
}

export function zonedDateKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes): string => parts.find(part => part.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")}`;
}

export function calendarVisibleDates(mode: Exclude<HomeCalendarMode, "agenda">, anchorDate: string): string[] {
  const [year, month, day] = dateParts(anchorDate);
  const anchor = new Date(Date.UTC(year, month - 1, day, 12));
  if (mode === "week") {
    const sunday = shiftDateKey(anchorDate, -anchor.getUTCDay());
    return Array.from({ length: 7 }, (_, index) => shiftDateKey(sunday, index));
  }
  const first = new Date(Date.UTC(year, month - 1, 1, 12));
  const firstVisible = shiftDateKey(utcDateKey(first), -first.getUTCDay());
  return Array.from({ length: 42 }, (_, index) => shiftDateKey(firstVisible, index));
}

export function calendarMonthsForDates(dates: readonly string[]): string[] {
  return [...new Set(dates.map(date => date.slice(0, 7)))];
}

export function shiftCalendarAnchor(mode: Exclude<HomeCalendarMode, "agenda">, anchorDate: string, amount: number): string {
  if (mode === "week") return shiftDateKey(anchorDate, amount * 7);
  const [year, month, day] = dateParts(anchorDate);
  const targetFirst = new Date(Date.UTC(year, month - 1 + amount, 1, 12));
  const lastDay = new Date(Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth() + 1, 0, 12)).getUTCDate();
  return utcDateKey(new Date(Date.UTC(targetFirst.getUTCFullYear(), targetFirst.getUTCMonth(), Math.min(day, lastDay), 12)));
}

export function eventOccupiesCalendarDate(event: Pick<CalendarEventView, "startAt" | "endAt" | "allDay">, dateKey: string, timeZone: string): boolean {
  if (event.allDay) {
    const start = event.startAt.slice(0, 10);
    const exclusiveEnd = event.endAt.slice(0, 10);
    return start <= dateKey && dateKey < exclusiveEnd;
  }
  const start = Date.parse(event.startAt);
  const end = Date.parse(event.endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return false;
  const startDate = zonedDateKey(new Date(start), timeZone);
  const finalDate = zonedDateKey(new Date(end - 1), timeZone);
  return startDate <= dateKey && dateKey <= finalDate;
}

export function eventsForCalendarDate<T extends Pick<CalendarEventView, "startAt" | "endAt" | "allDay">>(events: readonly T[], dateKey: string, timeZone: string): T[] {
  return events.filter(event => eventOccupiesCalendarDate(event, dateKey, timeZone));
}
