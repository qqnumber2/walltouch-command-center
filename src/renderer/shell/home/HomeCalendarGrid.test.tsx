import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CalendarDetailRequest, CalendarDetailSnapshot, CalendarEventView } from "../../../shared/information";
import { createTodayInteractions } from "../today/TodayInteractions";
import { HomeCalendarWidgetProvider } from "./HomeCalendarWidgetContext";
import { HomeCalendarGrid } from "./HomeCalendarGrid";

const events: CalendarEventView[] = [
  { id: "planning", source: "google", calendarId: "work", calendarLabel: "Work", title: "October planning", notes: "", startAt: "2026-10-12T13:00:00.000Z", endAt: "2026-10-12T14:00:00.000Z", allDay: false, location: null, canEdit: true, canDelete: true, canMove: true, syncState: "live" },
  { id: "retreat", source: "google", calendarId: "work", calendarLabel: "Work", title: "Retreat", notes: "", startAt: "2026-10-11", endAt: "2026-10-14", allDay: true, location: null, canEdit: true, canDelete: true, canMove: true, syncState: "live" }
];
const detail = (request: CalendarDetailRequest): CalendarDetailSnapshot => ({
  generatedAt: "2026-10-12T12:00:00.000Z",
  events: request.month === "2026-10" ? events : [], calendars: [], total: request.month === "2026-10" ? events.length : 0
});

function renderGrid(mode: "week" | "month", api: { getCalendarDetail(request: CalendarDetailRequest): Promise<CalendarDetailSnapshot> } | null = { getCalendarDetail: async request => detail(request) }) {
  const openCalendar = vi.fn();
  const openRoute = vi.fn();
  const interactions = createTodayInteractions({ openRoute, openCalendar, selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() });
  const view = render(<HomeCalendarWidgetProvider mode={mode} disabled={false} changeMode={() => undefined} api={api ?? undefined} refreshKey="one" now={new Date("2026-10-12T16:00:00.000Z")} timeZone="America/New_York"><HomeCalendarGrid interactions={interactions} /></HomeCalendarWidgetProvider>);
  return { ...view, openCalendar, openRoute };
}

describe("HomeCalendarGrid", () => {
  it("inspects seven dates inline and opens only explicit native date/event targets", async () => {
    const { openCalendar, openRoute } = renderGrid("week");
    await waitFor(() => expect(screen.getByRole("button", { name: "Open calendar item October planning" })).toBeVisible());
    expect(screen.getAllByRole("button", { name: /^Show calendar day / })).toHaveLength(7);
    fireEvent.click(screen.getByRole("button", { name: "Show calendar day 2026-10-13" }));
    expect(screen.getByRole("heading", { name: "Tuesday, October 13" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open calendar item October planning" })).not.toBeInTheDocument();
    expect(openCalendar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Show calendar day 2026-10-12" }));
    fireEvent.click(screen.getByRole("button", { name: "Open calendar" }));
    fireEvent.click(screen.getByRole("button", { name: "Open calendar item October planning" }));
    expect(openCalendar.mock.calls).toEqual([[{ date: "2026-10-12" }], [{ date: "2026-10-12", eventId: "planning" }]]);
    expect(openRoute).not.toHaveBeenCalled();
    expect(screen.getAllByRole("button", { name: "Open calendar item Retreat" })).toHaveLength(1);
  });

  it("shows the full zoned time range and floating all-day labels in the selected day", async () => {
    renderGrid("week");
    const planning = await screen.findByRole("button", { name: "Open calendar item October planning" });
    expect(planning).toHaveTextContent("9:00 AM – 10:00 AM");
    const retreat = screen.getByRole("button", { name: "Open calendar item Retreat" });
    expect(retreat).toHaveTextContent("All day");
    fireEvent.click(screen.getByRole("button", { name: "Show calendar day 2026-10-14" }));
    expect(screen.getByText("No events scheduled.")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open calendar item Retreat" })).not.toBeInTheDocument();
  });

  it("resets selected-day details when browsing or returning to Today", async () => {
    renderGrid("week");
    await screen.findByRole("button", { name: "Open calendar item October planning" });
    fireEvent.click(screen.getByRole("button", { name: "Show calendar day 2026-10-13" }));
    fireEvent.click(screen.getByRole("button", { name: "Next week" }));
    expect(screen.getByRole("heading", { name: "Monday, October 19" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByRole("button", { name: "Show calendar day 2026-10-12" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Show calendar day 2026-10-13" }));
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByRole("heading", { name: "Monday, October 12" })).toBeVisible();
  });

  it("keeps both dates in overnight time ranges when inspecting the following day", async () => {
    renderGrid("week", { getCalendarDetail: async () => ({
      generatedAt: "2026-10-12T12:00:00.000Z", calendars: [], total: 1,
      events: [{ ...events[0]!, id: "overnight", title: "Night shift", startAt: "2026-10-13T03:00:00.000Z", endAt: "2026-10-13T05:00:00.000Z" }]
    }) });
    const shift = await screen.findByRole("button", { name: "Open calendar item Night shift" });
    expect(shift).toHaveTextContent("Oct 12, 11:00 PM – Oct 13, 1:00 AM");
    fireEvent.click(screen.getByRole("button", { name: "Show calendar day 2026-10-13" }));
    expect(screen.getByRole("button", { name: "Open calendar item Night shift" })).toHaveTextContent("Oct 12, 11:00 PM – Oct 13, 1:00 AM");
  });

  it("renders month neighbor cells with data and navigates relative to the displayed range", async () => {
    renderGrid("month");
    await waitFor(() => expect(screen.getByRole("button", { name: "Open calendar item October planning" })).toBeVisible());
    const grid = screen.getByRole("grid", { name: "Month calendar" });
    expect(within(grid).getAllByRole("gridcell")).toHaveLength(42);
    expect(screen.getByRole("button", { name: "Open calendar day 2026-09-27" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(screen.getByRole("heading", { name: "November 2026" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(screen.getByRole("heading", { name: "October 2026" })).toBeVisible();
  });

  it("keeps the full event count inside each date target for compact month cards", async () => {
    renderGrid("month");
    const day = screen.getByRole("button", { name: "Open calendar day 2026-10-12" });
    await waitFor(() => expect(within(day).getByLabelText("2 events")).toHaveTextContent("2"));
  });

  it("shows honest missing-API and load-failure notices with a retry action", async () => {
    const missing = renderGrid("week", null);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Calendar details are unavailable"));
    missing.unmount();
    renderGrid("week", { getCalendarDetail: async () => { throw new Error("offline"); } });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load calendar details");
    expect(within(alert).getByRole("button", { name: "Retry calendar" })).toBeVisible();
  });
});
