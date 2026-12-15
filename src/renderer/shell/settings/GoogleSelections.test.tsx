import { fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { GoogleSelections } from "./GoogleSelections";

const options = (prefix: string, count: number) => Array.from({ length: count }, (_, index) => ({
  id: `${prefix}-${index + 1}`,
  title: `${prefix === "calendar" ? "Calendar" : "Task list"} ${index + 1}`
}));

describe("GoogleSelections", () => {
  it("keeps each preference hidden until its provider collection has loaded", () => {
    const { rerender } = render(<GoogleSelections
      calendars={null}
      taskLists={null}
      selectedCalendarIds={[]}
      selectedTaskListIds={[]}
      onCalendarSelectionChange={vi.fn()}
      onTaskListSelectionChange={vi.fn()}
    />);

    expect(screen.queryByRole("group", { name: "Google calendars" })).not.toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Google task lists" })).not.toBeInTheDocument();

    rerender(<GoogleSelections
      calendars={[{ id: "calendar-1", title: "Family" }]}
      taskLists={null}
      selectedCalendarIds={["calendar-1"]}
      selectedTaskListIds={[]}
      onCalendarSelectionChange={vi.fn()}
      onTaskListSelectionChange={vi.fn()}
    />);

    expect(screen.getByRole("group", { name: "Google calendars" })).toBeVisible();
    expect(screen.queryByRole("group", { name: "Google task lists" })).not.toBeInTheDocument();
  });

  it("enforces 12 selected calendars while still allowing a selected calendar to be removed", () => {
    const onCalendarSelectionChange = vi.fn();
    const calendars = options("calendar", 13);
    render(<GoogleSelections
      calendars={calendars}
      taskLists={null}
      selectedCalendarIds={calendars.slice(0, 12).map(({ id }) => id)}
      selectedTaskListIds={[]}
      onCalendarSelectionChange={onCalendarSelectionChange}
      onTaskListSelectionChange={vi.fn()}
    />);

    const group = screen.getByRole("group", { name: "Google calendars" });
    expect(within(group).getByText("12 selected")).toBeVisible();
    expect(within(group).getByRole("checkbox", { name: "Calendar 13" })).toBeDisabled();

    fireEvent.click(within(group).getByRole("checkbox", { name: "Calendar 1" }));
    expect(onCalendarSelectionChange).toHaveBeenCalledWith(calendars.slice(1, 12).map(({ id }) => id));
  });

  it("enforces 20 selected task lists without silently dropping the current selection", () => {
    const onTaskListSelectionChange = vi.fn();
    const taskLists = options("tasks", 21);
    render(<GoogleSelections
      calendars={null}
      taskLists={taskLists}
      selectedCalendarIds={[]}
      selectedTaskListIds={taskLists.slice(0, 20).map(({ id }) => id)}
      onCalendarSelectionChange={vi.fn()}
      onTaskListSelectionChange={onTaskListSelectionChange}
    />);

    const group = screen.getByRole("group", { name: "Google task lists" });
    expect(within(group).getByText("20 selected")).toBeVisible();
    expect(within(group).getByRole("checkbox", { name: "Task list 21" })).toBeDisabled();

    fireEvent.click(within(group).getByRole("checkbox", { name: "Task list 1" }));
    expect(onTaskListSelectionChange).toHaveBeenCalledWith(taskLists.slice(1, 20).map(({ id }) => id));
  });
});
