import { render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { ClockMasthead } from "./ClockMasthead";

describe("ClockMasthead", () => {
  it("formats one supplied instant with the supplied locale and time zone", () => {
    render(<ClockMasthead now={new Date("2026-09-01T16:00:00.000Z")} locale="en-US" timeZone="America/Los_Angeles" />);

    const masthead = screen.getByRole("group", { name: "Current date and time" });
    expect(within(masthead).getByRole("timer", { name: "Current time, 9:00 AM" })).toHaveTextContent("9:00 AM");
    expect(within(masthead).getByTestId("today-clock")).toHaveAttribute("dateTime", "2026-09-01T16:00:00.000Z");
    expect(within(masthead).getByRole("heading", { name: "Tuesday, September 1, 2026" })).toBeVisible();
  });

  it("owns no timer and changes only when its supplied instant changes", () => {
    vi.useFakeTimers();
    const view = render(<ClockMasthead now={new Date("2026-09-01T16:00:00.000Z")} locale="en-US" timeZone="America/Los_Angeles" />);
    expect(vi.getTimerCount()).toBe(0);

    vi.advanceTimersByTime(60_000);
    expect(screen.getByTestId("today-clock")).toHaveTextContent("9:00 AM");
    view.rerender(<ClockMasthead now={new Date("2026-09-01T16:01:00.000Z")} locale="en-US" timeZone="America/Los_Angeles" />);
    expect(screen.getByTestId("today-clock")).toHaveTextContent("9:01 AM");
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });
});
