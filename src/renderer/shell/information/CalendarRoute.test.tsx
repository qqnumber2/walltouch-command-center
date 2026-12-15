import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { CalendarDetailSnapshot } from "../../../shared/information";
import { CalendarRoute, type CalendarRouteCallbacks } from "./CalendarRoute";

const snapshot: CalendarDetailSnapshot = {
  generatedAt: "2026-09-02T18:00:00.000Z",
  events: [
    { id: "design-review", source: "google", calendarId: "work", calendarLabel: "Work", title: "Design review", notes: "Bring the approved concepts.", startAt: "2026-09-03T16:00:00.000Z", endAt: "2026-09-03T17:00:00.000Z", allDay: false, location: "Studio", canEdit: true, canDelete: true, canMove: true, syncState: "live" },
    { id: "labor-day", source: "google", calendarId: "holidays", calendarLabel: "Holidays", title: "Labor Day", notes: "", startAt: "2026-09-07T00:00:00.000Z", endAt: "2026-09-08T00:00:00.000Z", allDay: true, location: null, canEdit: true, canDelete: false, canMove: false, syncState: "stale" }
  ],
  calendars: [
    { id: "work", title: "Work", selected: true, source: "google", canWrite: true },
    { id: "personal", title: "Personal", selected: false, source: "google", canWrite: true },
    { id: "holidays", title: "Holidays", selected: true, source: "google", canWrite: false }
  ],
  total: 2
};

function callbacks(): CalendarRouteCallbacks {
  return {
    setMode: vi.fn(),
    mutate: vi.fn(async () => true),
    setCalendarSelection: vi.fn(async () => undefined),
    openInGoogle: vi.fn(),
    openSettings: vi.fn(),
    retry: vi.fn(),
    focus: vi.fn()
  };
}

describe("CalendarRoute", () => {
  it("previews event titles and selects the event opened from Home", async () => {
    render(<CalendarRoute snapshot={snapshot} connection={{ state: "live", updatedAt: snapshot.generatedAt }} activeMode="month" month="2026-09" focusedEventId="labor-day" busyOperation={null} callbacks={callbacks()} />);
    const day = screen.getByRole("button", { name: "September 7, 2026" });
    expect(day).toHaveTextContent("Labor Day");
    await waitFor(() => expect(day).toHaveAttribute("aria-pressed", "true"));
    expect(screen.getByRole("heading", { name: "Labor Day" })).toBeVisible();
  });
  it("selects a month date and prefills a new event on that date", () => {
    const actions = { ...callbacks(), setMonth: vi.fn() };
    render(<CalendarRoute snapshot={snapshot} connection={{ state: "live", updatedAt: snapshot.generatedAt }} activeMode="month" month="2026-09" focusedEventId={null} busyOperation={null} callbacks={actions} />);
    fireEvent.click(screen.getByRole("button", { name: "September 7, 2026" }));
    expect(screen.getByRole("heading", { name: "Labor Day" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Design review" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    expect(screen.getByLabelText("Start")).toHaveValue("2026-09-07T09:00");
    expect(screen.getByLabelText("End")).toHaveValue("2026-09-07T10:00");
    fireEvent.click(screen.getByLabelText("All day"));
    expect(screen.getByLabelText("Start")).toHaveValue("2026-09-07");
    expect(screen.getByLabelText("End")).toHaveValue("2026-09-08");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(actions.setMonth).toHaveBeenCalledWith("2026-10");
  });
  it.each(["scope-required", "api-not-enabled", "provider-unavailable"] as const)("keeps %s instructions specific to Calendar", reason => {
    render(<CalendarRoute snapshot={snapshot} connection={{ state: "needs-action", updatedAt: null, reason }} activeMode="upcoming" focusedEventId={null} busyOperation={null} callbacks={callbacks()} />);
    const notice = screen.getByRole("status");
    expect(notice).toHaveTextContent("Google Calendar");
    expect(notice).not.toHaveTextContent("Google Tasks");
  });
  it("identifies Calendar rather than Tasks when its provider fails", () => {
    const actions = callbacks();
    render(<CalendarRoute snapshot={snapshot} connection={{ state: "error", updatedAt: null }} activeMode="upcoming" focusedEventId={null} busyOperation={null} callbacks={actions} />);
    expect(screen.getByRole("status")).toHaveTextContent("Google Calendar could not refresh");
    fireEvent.click(screen.getByRole("button", { name: "Retry Google Calendar" }));
    expect(actions.retry).toHaveBeenCalledOnce();
    expect(actions.openInGoogle).not.toHaveBeenCalled();
  });

  it("edits an event in WallTouch without opening Google", () => {
    const actions = callbacks();
    render(<CalendarRoute snapshot={snapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="upcoming" focusedEventId={null} busyOperation={null} callbacks={actions} />);

    expect(screen.getByRole("heading", { name: "Calendar" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit Design review" }));
    fireEvent.click(screen.getByRole("button", { name: "Save event" }));

    expect(actions.mutate).toHaveBeenCalledWith(expect.objectContaining({ kind: "calendar-event.update", eventId: "design-review" }));
    expect(actions.openInGoogle).not.toHaveBeenCalled();
  });

  it("round-trips an offset event through the machine local time zone", async () => {
    const previousTimeZone = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      const actions = callbacks();
      const offsetSnapshot: CalendarDetailSnapshot = {
        ...snapshot,
        events: [
          { ...snapshot.events[0], startAt: "2026-09-03T16:00:00+02:00", endAt: "2026-09-03T17:00:00+02:00" },
          snapshot.events[1]
        ]
      };
      render(<CalendarRoute snapshot={offsetSnapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="upcoming" focusedEventId={null} busyOperation={null} callbacks={actions} />);

      fireEvent.click(screen.getByRole("button", { name: "Edit Design review" }));
      expect(screen.getByLabelText("Start")).toHaveValue("2026-09-03T07:00");
      expect(screen.getByLabelText("End")).toHaveValue("2026-09-03T08:00");
      fireEvent.click(screen.getByRole("button", { name: "Save event" }));

      await waitFor(() => expect(actions.mutate).toHaveBeenCalledWith(expect.objectContaining({
        startAt: "2026-09-03T14:00:00.000Z",
        endAt: "2026-09-03T15:00:00.000Z"
      })));
    } finally {
      if (previousTimeZone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimeZone;
    }
  });

  it("keeps all-day events readable and prevents moving them to another calendar", () => {
    render(<CalendarRoute snapshot={snapshot} connection={{ state: "stale", updatedAt: "2026-09-02T17:00:00.000Z", reason: "offline" }} activeMode="day" focusedEventId="labor-day" busyOperation={null} callbacks={callbacks()} />);

    expect(screen.getByText("All day")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Edit Labor Day" }));
    expect(screen.getByRole("combobox", { name: "Calendar" })).toBeDisabled();
    expect(screen.getByText("WallTouch is offline. Cached Google items and local items remain available.")).toBeVisible();
  });

  it("turns a one-day all-day event into a one-hour local event", () => {
    render(<CalendarRoute snapshot={snapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="day" focusedEventId="labor-day" busyOperation={null} callbacks={callbacks()} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit Labor Day" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "All day" }));

    expect(screen.getByLabelText("Start")).toHaveValue("2026-09-07T09:00");
    expect(screen.getByLabelText("End")).toHaveValue("2026-09-07T10:00");
  });

  it("changes calendar visibility from the native route", () => {
    const actions = callbacks();
    render(<CalendarRoute snapshot={snapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="upcoming" focusedEventId={null} busyOperation={null} callbacks={actions} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Holidays" }));
    expect(actions.setCalendarSelection).toHaveBeenCalledWith(["work"]);
  });

  it("creates an event in WallTouch on the chosen Google calendar", async () => {
    const actions = callbacks();
    render(<CalendarRoute snapshot={snapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="upcoming" focusedEventId={null} busyOperation={null} callbacks={actions} />);

    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    expect(screen.getByRole("form", { name: "Add calendar event" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "Calendar" })).toBeEnabled();
    expect(screen.queryByRole("option", { name: "Holidays" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox", { name: "Event title" }), { target: { value: "Dentist" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "All day" }));
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "2026-09-04" } });
    fireEvent.change(screen.getByLabelText("End"), { target: { value: "2026-09-05" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Calendar" }), { target: { value: "personal" } });
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));

    await waitFor(() => expect(actions.mutate).toHaveBeenCalledWith(expect.objectContaining({
      kind: "calendar-event.create",
      source: "google",
      calendarId: "personal",
      title: "Dentist",
      startAt: "2026-09-04T00:00:00.000Z",
      endAt: "2026-09-05T00:00:00.000Z",
      allDay: true
    })));
    expect(actions.openInGoogle).not.toHaveBeenCalled();
  });

  it("replaces the event list with the focused event editor", () => {
    render(<CalendarRoute snapshot={snapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="upcoming" focusedEventId={null} busyOperation={null} callbacks={callbacks()} />);

    const addEvent = screen.getByRole("button", { name: "Add event" });
    const firstEvent = screen.getByRole("heading", { name: "Design review" });
    expect(addEvent.compareDocumentPosition(firstEvent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(addEvent);

    expect(screen.getByRole("form", { name: "Add calendar event" })).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Event title" })).toHaveFocus();
    expect(screen.queryByRole("heading", { name: "Design review" })).not.toBeInTheDocument();
  });

  it("keeps invalid event times in the native editor", () => {
    const actions = callbacks();
    render(<CalendarRoute snapshot={snapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="upcoming" focusedEventId={null} busyOperation={null} callbacks={actions} />);

    fireEvent.click(screen.getByRole("button", { name: "Add event" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Event title" }), { target: { value: "Backwards meeting" } });
    fireEvent.change(screen.getByLabelText("Start"), { target: { value: "2026-09-04T11:00" } });
    fireEvent.change(screen.getByLabelText("End"), { target: { value: "2026-09-04T10:00" } });
    fireEvent.click(screen.getByRole("button", { name: "Add event" }));

    expect(screen.getByRole("alert")).toHaveTextContent("End must be after start.");
    expect(actions.mutate).not.toHaveBeenCalled();
    expect(screen.getByRole("form", { name: "Add calendar event" })).toBeVisible();
  });

  it("shows mutation errors and leaves the event editor open", async () => {
    const actions: CalendarRouteCallbacks = { ...callbacks(), mutate: vi.fn(async () => false) };
    const { rerender } = render(<CalendarRoute snapshot={snapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="upcoming" focusedEventId={null} busyOperation={null} callbacks={actions} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit Design review" }));
    fireEvent.click(screen.getByRole("button", { name: "Save event" }));

    await waitFor(() => expect(actions.mutate).toHaveBeenCalledOnce());
    rerender(<CalendarRoute snapshot={snapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="upcoming" focusedEventId={null} busyOperation={null} loadError="The change was not saved (provider unavailable)." callbacks={actions} />);
    expect(screen.getByRole("alert")).toHaveTextContent("The change was not saved (provider unavailable).");
    expect(screen.getByRole("form", { name: "Edit Design review" })).toBeVisible();
  });
});
