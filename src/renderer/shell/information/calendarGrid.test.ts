import { describe, expect, it } from "vitest";
import type { CalendarEventView } from "../../../shared/information";
import {
  calendarMonthsForDates,
  calendarVisibleDates,
  eventOccupiesCalendarDate,
  shiftCalendarAnchor,
  zonedDateKey
} from "./calendarGrid";

const event = (overrides: Partial<CalendarEventView>): CalendarEventView => ({
  id: "event", source: "google", calendarId: "work", calendarLabel: "Work",
  title: "Event", notes: "", startAt: "2026-03-08T06:30:00.000Z",
  endAt: "2026-03-08T08:30:00.000Z", allDay: false, location: null,
  canEdit: true, canDelete: true, canMove: true, syncState: "live", ...overrides
});

describe("Home calendar date helpers", () => {
  it("builds a Sunday-first seven-day week across a year boundary", () => {
    expect(calendarVisibleDates("week", "2026-12-31")).toEqual([
      "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30",
      "2026-12-31", "2027-01-01", "2027-01-02"
    ]);
    expect(calendarMonthsForDates(calendarVisibleDates("week", "2026-12-31"))).toEqual(["2026-12", "2027-01"]);
    expect(shiftCalendarAnchor("week", "2026-12-31", 1)).toBe("2027-01-07");
  });

  it("builds a complete six-row month including populated neighbor-month dates", () => {
    const dates = calendarVisibleDates("month", "2026-09-15");
    expect(dates).toHaveLength(42);
    expect(dates[0]).toBe("2026-08-30");
    expect(dates[41]).toBe("2026-10-10");
    expect(calendarMonthsForDates(dates)).toEqual(["2026-08", "2026-09", "2026-10"]);
  });

  it("uses the dashboard time zone for timed half-open occupancy through DST", () => {
    expect(zonedDateKey(new Date("2026-03-08T04:30:00.000Z"), "America/New_York")).toBe("2026-03-07");
    expect(eventOccupiesCalendarDate(event({}), "2026-03-08", "America/New_York")).toBe(true);
    expect(eventOccupiesCalendarDate(event({}), "2026-03-09", "America/New_York")).toBe(false);
    const endingAtMidnight = event({ startAt: "2026-03-09T03:00:00.000Z", endAt: "2026-03-09T04:00:00.000Z" });
    expect(eventOccupiesCalendarDate(endingAtMidnight, "2026-03-08", "America/New_York")).toBe(true);
    expect(eventOccupiesCalendarDate(endingAtMidnight, "2026-03-09", "America/New_York")).toBe(false);
  });

  it("treats floating all-day end dates as exclusive and spans multi-day events", () => {
    const allDay = event({ allDay: true, startAt: "2026-11-01T00:00:00.000Z", endAt: "2026-11-03T00:00:00.000Z" });
    expect(eventOccupiesCalendarDate(allDay, "2026-10-31", "America/New_York")).toBe(false);
    expect(eventOccupiesCalendarDate(allDay, "2026-11-01", "America/New_York")).toBe(true);
    expect(eventOccupiesCalendarDate(allDay, "2026-11-02", "America/New_York")).toBe(true);
    expect(eventOccupiesCalendarDate(allDay, "2026-11-03", "America/New_York")).toBe(false);
  });
});
