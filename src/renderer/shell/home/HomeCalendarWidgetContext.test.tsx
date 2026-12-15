import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useContext } from "react";
import { describe, expect, it, vi } from "vitest";
import type { CalendarDetailRequest, CalendarDetailSnapshot, CalendarEventView } from "../../../shared/information";
import { HomeCalendarWidgetContext, HomeCalendarWidgetProvider, type HomeCalendarDataApi } from "./HomeCalendarWidgetContext";

const calendarEvent = (id: string, month = "09"): CalendarEventView => ({
  id, source: "google", calendarId: "work", calendarLabel: "Work", title: id,
  notes: "", startAt: `2026-${month}-15T14:00:00.000Z`, endAt: `2026-${month}-15T15:00:00.000Z`,
  allDay: false, location: null, canEdit: true, canDelete: true, canMove: true, syncState: "live"
});
const snapshot = (events: CalendarEventView[], total = events.length): CalendarDetailSnapshot => ({
  generatedAt: "2026-09-15T12:00:00.000Z", events, calendars: [], total
});

function Harness() {
  const calendar = useContext(HomeCalendarWidgetContext)!;
  return <>
    <output aria-label="anchor">{calendar.anchorDate}</output>
    <output aria-label="events">{calendar.events.map(event => event.id).join(",")}</output>
    <output aria-label="status">{calendar.loading ? "loading" : calendar.error ?? (calendar.limited ? "limited" : "ready")}</output>
    <button onClick={() => calendar.browse(1)}>Next</button>
    <button onClick={calendar.retry}>Retry</button>
  </>;
}

function renderProvider(api: Partial<HomeCalendarDataApi> | undefined, refreshKey = "one") {
  return render(<HomeCalendarWidgetProvider mode="month" disabled={false} changeMode={() => undefined} api={api} refreshKey={refreshKey} now={new Date("2026-09-15T16:00:00.000Z")} timeZone="America/New_York"><Harness /></HomeCalendarWidgetProvider>);
}

describe("HomeCalendarWidgetProvider", () => {
  it("paginates every visible month, deduplicates IDs, and uses cached reads after refreshKey updates", async () => {
    const september = Array.from({ length: 100 }, (_, index) => calendarEvent(`event-${index}`));
    const getCalendarDetail = vi.fn(async (request: CalendarDetailRequest) => {
      if (request.month !== "2026-09") return snapshot([]);
      if (request.offset === 0) return snapshot(september, 101);
      return snapshot([calendarEvent("event-99"), calendarEvent("native-only")], 101);
    });
    const view = renderProvider({ getCalendarDetail });
    await waitFor(() => expect(screen.getByLabelText("events")).toHaveTextContent("native-only"));
    expect(screen.getByLabelText("events").textContent?.split(",")).toHaveLength(101);
    expect(getCalendarDetail).toHaveBeenCalledWith({ mode: "month", month: "2026-09", offset: 0, limit: 100, refresh: true });
    expect(getCalendarDetail).toHaveBeenCalledWith({ mode: "month", month: "2026-09", offset: 100, limit: 100, refresh: false });

    view.rerender(<HomeCalendarWidgetProvider mode="month" disabled={false} changeMode={() => undefined} api={{ getCalendarDetail }} refreshKey="two" now={new Date("2026-09-15T16:00:00.000Z")} timeZone="America/New_York"><Harness /></HomeCalendarWidgetProvider>);
    await waitFor(() => expect(getCalendarDetail.mock.calls.filter(([request]) => request.offset === 0)).toHaveLength(6));
    expect(getCalendarDetail.mock.calls.slice(-4).every(([request]) => request.refresh === false)).toBe(true);
  });

  it("discards an older visible-range response that resolves after navigation", async () => {
    const pending: Array<{ request: CalendarDetailRequest; resolve: (value: CalendarDetailSnapshot) => void }> = [];
    const api = { getCalendarDetail: (request: CalendarDetailRequest) => new Promise<CalendarDetailSnapshot>(resolve => pending.push({ request, resolve })) };
    renderProvider(api);
    await waitFor(() => expect(pending).toHaveLength(3));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(pending).toHaveLength(6));
    await act(async () => {
      for (const item of pending.slice(3)) item.resolve(snapshot(item.request.month === "2026-10" ? [calendarEvent("new-range", "10")] : []));
    });
    await waitFor(() => expect(screen.getByLabelText("events")).toHaveTextContent("new-range"));
    await act(async () => {
      for (const item of pending.slice(0, 3)) item.resolve(snapshot(item.request.month === "2026-09" ? [calendarEvent("late-old-range")] : []));
    });
    expect(screen.getByLabelText("events")).toHaveTextContent("new-range");
    expect(screen.getByLabelText("events")).not.toHaveTextContent("late-old-range");
  });

  it("reports missing and failed data APIs honestly", async () => {
    const view = renderProvider(undefined);
    await waitFor(() => expect(screen.getByLabelText("status")).toHaveTextContent("Calendar details are unavailable"));
    view.unmount();
    renderProvider({ getCalendarDetail: vi.fn(async () => { throw new Error("offline"); }) });
    await waitFor(() => expect(screen.getByLabelText("status")).toHaveTextContent("Could not load calendar details"));
  });
});
