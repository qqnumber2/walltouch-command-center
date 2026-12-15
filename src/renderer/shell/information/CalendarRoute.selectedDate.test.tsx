import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CalendarDetailSnapshot } from "../../../shared/information";
import { CalendarRoute, type CalendarRouteCallbacks } from "./CalendarRoute";

const snapshot: CalendarDetailSnapshot = {
  generatedAt: "2026-10-01T12:00:00.000Z", calendars: [], total: 1,
  events: [{ id: "planning", source: "google", calendarId: "work", calendarLabel: "Work", title: "October planning", notes: "", startAt: "2026-10-12T13:00:00.000Z", endAt: "2026-10-12T14:00:00.000Z", allDay: false, location: null, canEdit: true, canDelete: true, canMove: true, syncState: "live" }]
};
const callbacks: CalendarRouteCallbacks = { setMode: vi.fn(), mutate: vi.fn(async () => true), setCalendarSelection: vi.fn(), openInGoogle: vi.fn() };

describe("CalendarRoute selectedDate", () => {
  it("uses an external date seed once and retains the user's later date selection", () => {
    const props = { snapshot, connection: { state: "live" as const, updatedAt: snapshot.generatedAt }, activeMode: "month" as const, month: "2026-10", focusedEventId: null, busyOperation: null, callbacks, selectedDate: "2026-10-12" };
    const view = render(<CalendarRoute {...props} />);
    expect(screen.getByRole("heading", { name: "Monday, October 12" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "October planning" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "October 13, 2026" }));
    expect(screen.getByRole("heading", { name: "Tuesday, October 13" })).toBeVisible();
    view.rerender(<CalendarRoute {...props} snapshot={{ ...snapshot }} />);
    expect(screen.getByRole("heading", { name: "Tuesday, October 13" })).toBeVisible();
  });
});
