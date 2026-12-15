import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { InformationMutationRequest, TasksDetailSnapshot } from "../../../../../shared/information";
import { HomeTasksWidgetProvider } from "../../../home/HomeTasksWidgetContext";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { ConceptRuntimeContext } from "./ConceptRuntimeContext";
import { voltageTodayComposition } from "./PurposeTodayComposition";

afterEach(cleanup);

it("lets Voltage complete and create tasks inline alongside its live calendar and music", async () => {
  const detail: TasksDetailSnapshot = {
    generatedAt: todayProofNow.toISOString(), total: 1, reminders: [], checklists: [], checklistItems: [],
    taskLists: [{ id: "local-inbox", source: "local", title: "Inbox", selected: true, canEdit: true, canDelete: false, syncState: "local" }],
    tasks: [{ id: "plant", source: "local", taskListId: "local-inbox", taskListLabel: "Inbox", title: "Water plants", notes: "", dueDate: null, completed: false, important: false, canEdit: true, canDelete: true, canReorder: false, syncState: "local" }]
  };
  const mutate = vi.fn<(request: InformationMutationRequest) => Promise<{ status: "committed" }>>(async () => ({ status: "committed" }));
  const interactions = { openRoute: vi.fn(), openTasks: vi.fn(), openCalendar: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
  const Body = voltageTodayComposition.Component;
  render(<ConceptRuntimeContext.Provider value={{ snapshot: todayProofSnapshot, now: todayProofNow }}>
    <HomeTasksWidgetProvider mode="tasks" disabled={false} changeMode={vi.fn()} refreshKey="initial" api={{ getTasksDetail: async () => structuredClone(detail), applyInformationMutation: mutate }}>
      <Body model={model} interactions={interactions} motion={{ ambientMotion: "static", weatherMotion: "static", mediaMotion: "static", refreshMotion: "static" }} />
    </HomeTasksWidgetProvider>
  </ConceptRuntimeContext.Provider>);

  fireEvent.click(await screen.findByRole("button", { name: "Mark Water plants complete" }));
  await waitFor(() => expect(mutate).toHaveBeenCalledWith({ kind: "task.complete", source: "local", taskId: "plant", completed: true }));
  const add = screen.getByRole("button", { name: "Add task on Home" });
  await waitFor(() => expect(add).toBeEnabled());
  fireEvent.click(add);
  const dialog = await screen.findByRole("dialog", { name: "New task" });
  fireEvent.change(within(dialog).getByLabelText("Task title"), { target: { value: "  Buy basil  " } });
  fireEvent.click(within(dialog).getByRole("button", { name: "Add task" }));
  await waitFor(() => expect(mutate).toHaveBeenCalledWith({ kind: "task.create", source: "local", taskListId: "local-inbox", title: "Buy basil", notes: "", dueDate: null, important: false }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(interactions.openRoute).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Open calendar item Morning design review" }));
  expect(interactions.selectCalendarItem).toHaveBeenCalledWith("proof-agenda-one");
  expect(screen.getByRole("region", { name: "Spotify controls" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Open portfolio" })).toBeNull();
});
