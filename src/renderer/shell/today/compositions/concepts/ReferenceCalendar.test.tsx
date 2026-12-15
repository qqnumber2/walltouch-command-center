import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { todayMotionState } from "../../todayMotionState";
import { ConceptRuntimeContext } from "./ConceptRuntimeContext";
import { playhouseTodayComposition, stillwaterTodayComposition } from "./PurposeTodayComposition";

afterEach(cleanup);
function setup(theme: "playhouse" | "stillwater", upcomingOnly = false) {
  const snapshot = structuredClone(todayProofSnapshot);
  if (upcomingOnly) snapshot.today.calendar = [];
  snapshot.today.calendar.push({ id: "tomorrow", title: "Tomorrow's lunch", startAt: "2026-09-01T16:00:00Z", endAt: "2026-09-01T17:00:00Z", allDay: false, location: "Kitchen" });
  snapshot.today.calendar.push({ id: "all-day", title: "School holiday", startAt: "2026-09-01", endAt: "2026-09-02", allDay: true, location: null });
  const interactions = { openRoute: vi.fn(), openCalendar: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  const Component = theme === "playhouse" ? playhouseTodayComposition.Component : stillwaterTodayComposition.Component;
  render(<ConceptRuntimeContext.Provider value={{ snapshot, now: todayProofNow, suspended: true }}><Component
    model={buildTodayViewModel({ snapshot, now: todayProofNow })} interactions={interactions}
    motion={todayMotionState({ weather: null, spotify: { hasCurrentItem: false, playbackState: "paused" }, refresh: "idle", suppressed: true })} /></ConceptRuntimeContext.Provider>);
  return interactions;
}

it("selects another week day inside Playhouse and creates an event on that selected day", () => {
  const actions = setup("playhouse");
  fireEvent.click(screen.getByRole("button", { name: "Open calendar for 2026-09-01" }));
  expect(actions.openCalendar).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "Open calendar item Tomorrow's lunch" })).toHaveTextContent("12:00 PM");
  expect(screen.getByRole("button", { name: "Open calendar item School holiday" })).toHaveTextContent("All day");
  expect(screen.queryByRole("button", { name: "Open calendar item Morning design review" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Add to selected day" }));
  expect(actions.openCalendar).toHaveBeenCalledWith({ date: "2026-09-01", create: true });
  fireEvent.click(screen.getByRole("button", { name: "Open calendar item Tomorrow's lunch" }));
  expect(actions.selectCalendarItem).toHaveBeenCalledWith("tomorrow");
});

it("plans tomorrow from Stillwater without confusing the local day with UTC", () => {
  const actions = setup("stillwater");
  fireEvent.click(screen.getByRole("button", { name: "Plan tomorrow" }));
  expect(actions.openCalendar).toHaveBeenCalledWith({ date: "2026-09-01", create: true });
});

it("shows upcoming events in Stillwater after today's events have ended", () => {
  const actions = setup("stillwater", true);
  expect(screen.getByRole("heading", { name: "Coming up" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Open calendar item Tomorrow's lunch" })).toHaveTextContent("Tomorrow");
  expect(screen.getByRole("button", { name: "Open calendar item School holiday" })).toHaveTextContent("Tomorrow");
  expect(screen.queryByText("A little room in your day")).toBeNull();
  const items = screen.getAllByRole("button", { name: /^Open calendar item/ });
  expect(items.map(item => item.getAttribute("aria-label"))).toEqual([
    "Open calendar item School holiday", "Open calendar item Tomorrow's lunch",
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Open Calendar" }));
  expect(actions.openCalendar).toHaveBeenCalledWith({ date: "2026-08-31" });
  fireEvent.click(screen.getByRole("button", { name: "Open calendar item Tomorrow's lunch" }));
  expect(actions.selectCalendarItem).toHaveBeenCalledWith("tomorrow");
});

it("keeps today's events ahead of tomorrow's all-day events in Stillwater", () => {
  setup("stillwater");
  const items = screen.getAllByRole("button", { name: /^Open calendar item/ });
  expect(items[0]).toHaveTextContent("Today");
  expect(items.at(-2)).toHaveTextContent("School holiday");
  expect(items.at(-1)).toHaveTextContent("Tomorrow's lunch");
});
