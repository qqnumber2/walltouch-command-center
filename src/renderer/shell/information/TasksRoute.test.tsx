import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TasksDetailSnapshot } from "../../../shared/information";
import { TasksRoute, type TasksRouteCallbacks } from "./TasksRoute";

const snapshot: TasksDetailSnapshot = {
  generatedAt: "2026-09-02T18:00:00.000Z",
  tasks: [
    { id: "task-local", source: "local", taskListId: "local-inbox", taskListLabel: "Inbox", title: "Replace air filter", notes: "", dueDate: "2026-09-03", completed: false, important: true, canEdit: true, canDelete: true, canReorder: true, syncState: "local" },
    { id: "task-google", source: "google", taskListId: "google-list", taskListLabel: "My Tasks", title: "Send agenda", notes: "", dueDate: "2026-09-04", completed: false, important: false, canEdit: true, canDelete: true, canReorder: false, indent: 1, syncState: "stale" }
  ],
  reminders: [
    { id: "reminder-local", source: "local", title: "Water plants", notes: "", dueAt: "2026-09-02T19:00:00.000Z", completed: false, checklistId: null, canEdit: true, canDelete: true, syncState: "local" }
  ],
  taskLists: [
    { id: "local-inbox", source: "local", title: "Inbox", selected: true, canEdit: true, canDelete: false, syncState: "local" },
    { id: "google-list", source: "google", title: "My Tasks", selected: true, canEdit: false, canDelete: false, syncState: "stale" }
  ],
  checklists: [
    { id: "groceries", source: "local", title: "Groceries", notes: "", itemCount: 2, completedItemCount: 1, canEdit: true, canDelete: true, syncState: "local" }
  ],
  checklistItems: [
    { id: "milk", checklistId: "groceries", title: "Milk", completed: false, canEdit: true, canDelete: true, canReorder: true },
    { id: "tea", checklistId: "groceries", title: "Tea", completed: true, canEdit: true, canDelete: true, canReorder: true }
  ],
  total: 2
};

function callbacks(): TasksRouteCallbacks {
  return { setMode: vi.fn(), mutate: vi.fn(async () => undefined), openSettings: vi.fn(), retry: vi.fn() };
}

describe("TasksRoute", () => {
  it("renders local and disconnected Google tasks without blocking completion", () => {
    const actions = callbacks();
    render(<TasksRoute snapshot={snapshot} connection={{ state: "disconnected", updatedAt: null }} activeMode="tasks" focusedRecord={null} busyOperation={null} callbacks={actions} />);

    expect(screen.getByRole("heading", { name: "Tasks & Lists" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Add local task" })).toBeEnabled();
    expect(screen.getByText("Google is not connected")).toBeVisible();
    expect(screen.getByText("Thu, Sep 3")).toBeVisible();
    expect(screen.queryByText(/12:00/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Complete Replace air filter" }));
    expect(actions.mutate).toHaveBeenCalledWith(expect.objectContaining({ kind: "task.complete", source: "local", taskId: "task-local", completed: true }));
  });

  it("offers button reorder alternatives only for local tasks", () => {
    render(<TasksRoute snapshot={snapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="tasks" focusedRecord={null} busyOperation={null} callbacks={callbacks()} />);

    expect(screen.getByRole("button", { name: "Move Replace air filter down" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Move Send agenda up" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Move Send agenda down" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Send agenda" }).closest("article")).toHaveStyle({ marginInlineStart: "24px" });
  });

  it("places primary local creation in the lower action zone", () => {
    const actions = callbacks();
    render(<TasksRoute snapshot={snapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="reminders" focusedRecord={null} busyOperation={null} callbacks={actions} />);

    const lowerActions = screen.getByRole("region", { name: "Reminders actions" });
    expect(lowerActions).toHaveAttribute("data-action-placement", "lower-half");
    fireEvent.click(within(lowerActions).getByRole("button", { name: "Add local reminder" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Reminder title" }), { target: { value: "Take bins out" } });
    fireEvent.change(screen.getByLabelText("Reminder time"), { target: { value: "2026-09-02T20:30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save reminder" }));
    expect(actions.mutate).toHaveBeenCalledWith(expect.objectContaining({ kind: "reminder.create", source: "local", title: "Take bins out" }));
  });

  it("supports checklist item completion and visible reorder controls", () => {
    const actions = callbacks();
    render(<TasksRoute snapshot={snapshot} connection={{ state: "live", updatedAt: "2026-09-02T17:55:00.000Z" }} activeMode="lists" focusedRecord={{ kind: "list", id: "groceries" }} busyOperation={null} callbacks={actions} />);

    fireEvent.click(screen.getByRole("button", { name: "Complete Milk" }));
    expect(actions.mutate).toHaveBeenCalledWith({ kind: "checklist-item.complete", source: "local", checklistItemId: "milk", completed: true });
    expect(screen.getByRole("button", { name: "Move Milk down" })).toBeVisible();
  });

  it.each([
    ["2026-09-02T19:12:34.567Z", "2026-09-02T12:12"],
    ["2026-01-02T03:12:34.567Z", "2026-01-01T19:12"],
    ["2026-11-01T08:30:45.123Z", "2026-11-01T01:30"],
    ["2026-11-01T09:30:45.123Z", "2026-11-01T01:30"]
  ])("shows reminder %s in local time and preserves its exact instant when only its title changes", async (dueAt, localInput) => {
    const previousTimeZone = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      const actions = callbacks();
      render(<TasksRoute snapshot={{ ...snapshot, reminders: [{ ...snapshot.reminders[0], dueAt }] }} connection={{ state: "disconnected", updatedAt: null }} activeMode="reminders" focusedRecord={null} busyOperation={null} callbacks={actions} />);

      fireEvent.click(screen.getByRole("button", { name: "Edit Water plants" }));
      expect(screen.getByLabelText("Reminder time")).toHaveValue(localInput);
      fireEvent.change(screen.getByLabelText("Reminder title"), { target: { value: "Water garden" } });
      fireEvent.click(screen.getByRole("button", { name: "Save reminder" }));

      await waitFor(() => expect(actions.mutate).toHaveBeenCalledWith(expect.objectContaining({ kind: "reminder.update", reminderId: "reminder-local", title: "Water garden", dueAt })));
    } finally {
      if (previousTimeZone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimeZone;
    }
  });

  it.each([
    ["2026-09-03T18:15", "2026-09-04T01:15:00.000Z"],
    ["2026-01-03T18:15", "2026-01-04T02:15:00.000Z"]
  ])("saves an edited local reminder time %s as %s", async (localInput, expectedIso) => {
    const previousTimeZone = process.env.TZ;
    process.env.TZ = "America/Los_Angeles";
    try {
      const actions = callbacks();
      render(<TasksRoute snapshot={snapshot} connection={{ state: "disconnected", updatedAt: null }} activeMode="reminders" focusedRecord={null} busyOperation={null} callbacks={actions} />);

      fireEvent.click(screen.getByRole("button", { name: "Edit Water plants" }));
      fireEvent.change(screen.getByLabelText("Reminder time"), { target: { value: localInput } });
      fireEvent.click(screen.getByRole("button", { name: "Save reminder" }));

      await waitFor(() => expect(actions.mutate).toHaveBeenCalledWith(expect.objectContaining({ kind: "reminder.update", dueAt: expectedIso })));
    } finally {
      if (previousTimeZone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimeZone;
    }
  });

  it("keeps empty and degraded states inside the route", () => {
    render(<TasksRoute snapshot={{ ...snapshot, tasks: [], total: 0 }} connection={{ state: "error", updatedAt: "2026-09-02T17:00:00.000Z", reason: "provider-unavailable" }} activeMode="tasks" focusedRecord={null} busyOperation={null} callbacks={callbacks()} />);

    expect(screen.getByRole("heading", { name: "No tasks yet" })).toBeVisible();
    expect(screen.getByText("Google Tasks is temporarily unavailable. Local items remain available.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Add local task" })).toBeEnabled();
  });
});
