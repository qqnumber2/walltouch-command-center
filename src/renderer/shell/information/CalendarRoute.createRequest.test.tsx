import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CalendarRoute, type CalendarRouteProps } from "./CalendarRoute";

const props: CalendarRouteProps = {
  snapshot: { generatedAt: "2026-09-15T16:00:00Z", events: [], total: 0, calendars: [{ id: "home", title: "Home", source: "google", selected: true, canWrite: true }] },
  connection: { state: "live", updatedAt: "2026-09-15T16:00:00Z" },
  activeMode: "month", month: "2026-09", selectedDate: "2026-09-15", focusedEventId: null, busyOperation: null,
  callbacks: { setMode: vi.fn(), mutate: vi.fn(async () => true), setCalendarSelection: vi.fn(), openInGoogle: vi.fn() }
};

describe("Calendar create requests", () => {
  it("opens a draft on the requested day once, and does not reopen it after refresh or cancellation", async () => {
    const view = render(<CalendarRoute {...props} createRequestNonce={1} />);
    expect(await screen.findByRole("form", { name: "Add calendar event" })).toBeVisible();
    expect(screen.getByLabelText("Start")).toHaveValue("2026-09-15T09:00");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    view.rerender(<CalendarRoute {...props} createRequestNonce={1} snapshot={{ ...props.snapshot }} />);
    expect(screen.queryByRole("form", { name: "Add calendar event" })).not.toBeInTheDocument();
    view.rerender(<CalendarRoute {...props} selectedDate="2026-09-16" createRequestNonce={2} />);
    expect(await screen.findByLabelText("Start")).toHaveValue("2026-09-16T09:00");
  });

  it("waits for writable calendar loading before consuming a request", async () => {
    const view = render(<CalendarRoute {...props} snapshot={{ ...props.snapshot, calendars: [] }} busyOperation="calendar.load" createRequestNonce={1} />);
    expect(screen.queryByRole("form", { name: "Add calendar event" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    view.rerender(<CalendarRoute {...props} createRequestNonce={1} />);
    expect(await screen.findByRole("form", { name: "Add calendar event" })).toBeVisible();
  });

  it("explains the missing writable destination and never silently opens an unusable draft", async () => {
    render(<CalendarRoute {...props} snapshot={{ ...props.snapshot, calendars: [{ ...props.snapshot.calendars[0], canWrite: false }] }} createRequestNonce={1} />);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Choose a writable Google calendar"));
    expect(screen.queryByRole("form", { name: "Add calendar event" })).not.toBeInTheDocument();
  });
});
