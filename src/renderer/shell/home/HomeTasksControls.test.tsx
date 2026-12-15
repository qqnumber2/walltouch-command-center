import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { InformationMutationRequest, TasksDetailSnapshot } from "../../../shared/information";
import { teardownPhysicalContactCoordinator } from "../../shared/interaction/physicalContactCoordinator";
import { todayProofNow, todayProofSnapshot } from "../today/TodayProofFixture";
import { buildTodayViewModel } from "../today/TodayViewModel";
import { TaskList } from "../today/modules/TodayModules";
import { HomeTasksWidgetProvider } from "./HomeTasksWidgetContext";

afterEach(() => { cleanup(); teardownPhysicalContactCoordinator(); });
const detail: TasksDetailSnapshot = {
  generatedAt: todayProofNow.toISOString(), total: 1, reminders: [], checklists: [], checklistItems: [],
  taskLists: [
    { id: "local-inbox", source: "local", title: "Inbox", selected: true, canEdit: true, canDelete: false, syncState: "local" },
    { id: "work", source: "google", title: "Work", selected: true, canEdit: false, canDelete: false, syncState: "live" }
  ],
  tasks: [{ id: "plant", source: "google", taskListId: "work", taskListLabel: "Work", title: "Water plants", notes: "", dueDate: null, completed: false, important: false, canEdit: true, canDelete: true, canReorder: false, syncState: "live" }]
};
function setup(mutate = vi.fn(async (_request: InformationMutationRequest) => ({ status: "committed" as const }))) {
  const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
  const interactions = { openRoute: vi.fn(), openTasks: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  const getTasksDetail = vi.fn(async () => structuredClone(detail));
  render(<HomeTasksWidgetProvider mode="tasks" disabled={false} changeMode={vi.fn()} api={{ getTasksDetail, applyInformationMutation: mutate }} refreshKey="initial"><TaskList tasks={model.tasks} interactions={interactions} variant="canopy" /></HomeTasksWidgetProvider>);
  return { mutate, getTasksDetail, interactions };
}

it("places the collection choice and add action in one compact header, not a separate full-width row", async () => {
  setup();
  const add = await screen.findByRole("button", { name: "Add task on Home" });
  await waitFor(() => expect(add).toBeEnabled());
  const toolbar = screen.getByRole("group", { name: "Home task controls" });
  expect(within(toolbar).getByLabelText("Home tasks widget shows")).toBeVisible();
  expect(toolbar).toContainElement(add);
  expect(await screen.findByRole("button", { name: "Mark Water plants complete" })).toBeVisible();
});

it("creates a Google task in the chosen list without leaving Home", async () => {
  const { mutate, interactions, getTasksDetail } = setup();
  const add = await screen.findByRole("button", { name: "Add task on Home" });
  await waitFor(() => expect(add).toBeEnabled());
  fireEvent.click(add);
  const form = await screen.findByRole("dialog", { name: "New task" });
  fireEvent.change(within(form).getByLabelText("Task title"), { target: { value: "  Buy basil  " } });
  fireEvent.change(within(form).getByLabelText("Save task in"), { target: { value: "work" } });
  fireEvent.click(within(form).getByRole("button", { name: "Add task" }));
  await waitFor(() => expect(mutate).toHaveBeenCalledExactlyOnceWith({ kind: "task.create", source: "google", taskListId: "work", title: "Buy basil", notes: "", dueDate: null, important: false }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(getTasksDetail.mock.calls.length).toBeGreaterThan(1);
  expect(interactions.openRoute).not.toHaveBeenCalled();
  expect(interactions.openTasks).not.toHaveBeenCalled();
});

it("retains a rejected draft and never reports it saved", async () => {
  const mutate = vi.fn().mockResolvedValue({ status: "rejected", reason: "provider-unavailable" });
  setup(mutate);
  const add = await screen.findByRole("button", { name: "Add task on Home" });
  await waitFor(() => expect(add).toBeEnabled());
  fireEvent.click(add);
  fireEvent.change(screen.getByLabelText("Task title"), { target: { value: "Keep this draft" } });
  fireEvent.click(screen.getByRole("button", { name: "Add task" }));
  await screen.findAllByRole("alert");
  expect(screen.getByLabelText("Task title")).toHaveValue("Keep this draft");
  expect(screen.getByRole("dialog", { name: "New task" })).toBeVisible();
  expect(screen.queryByText("Task added")).not.toBeInTheDocument();
});

it("serializes completion taps and paints only the committed state", async () => {
  let finish!: (value: { status: "committed" }) => void;
  const mutate = vi.fn(() => new Promise<{ status: "committed" }>(resolve => { finish = resolve; }));
  const { interactions } = setup(mutate);
  const toggle = await screen.findByRole("button", { name: "Mark Water plants complete" });
  fireEvent.click(toggle); fireEvent.click(toggle);
  expect(mutate).toHaveBeenCalledExactlyOnceWith({ kind: "task.complete", source: "google", taskId: "plant", completed: true });
  expect(toggle).toBeDisabled();
  expect(toggle).toHaveAttribute("aria-pressed", "false");
  await act(async () => finish({ status: "committed" }));
  expect(interactions.toggleTask).not.toHaveBeenCalled();
});
