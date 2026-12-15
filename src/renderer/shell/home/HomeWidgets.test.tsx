import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { teardownPhysicalContactCoordinator } from "../../shared/interaction/physicalContactCoordinator";
import { defaultHomeWidgets, type HomeWidgets as WidgetLayout } from "../../../shared/homeWidgets";
import { todayProofNow, todayProofSnapshot } from "../today/TodayProofFixture";
import { buildTodayViewModel } from "../today/TodayViewModel";
import { HomeWidgets } from "./HomeWidgets";
import { AgendaList, TaskList } from "../today/modules/TodayModules";
import type { TasksDetailSnapshot } from "../../../shared/information";

afterEach(() => { cleanup(); teardownPhysicalContactCoordinator(); vi.unstubAllGlobals(); });

const listDetail: TasksDetailSnapshot = {
  generatedAt: todayProofNow.toISOString(), tasks: [], reminders: [], taskLists: [], checklistItems: [], total: 1,
  checklists: [{ id: "packing", source: "local", title: "Trip packing", notes: "", itemCount: 4, completedItemCount: 1, canEdit: true, canDelete: true, syncState: "local" }]
};

it.each([false, true])("changes calendar modes by touch without leaving Home in customized=%s", async customized => {
  let saved: WidgetLayout = { ...structuredClone(defaultHomeWidgets), customized };
  const api = {
    getHomeWidgets: async () => saved,
    saveHomeWidgets: async (next: WidgetLayout) => { saved = { ...next, revision: saved.revision + 1 }; return saved; }
  };
  const interactions = { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
  const props = { api, visualTheme: "open-house" as const, model, snapshot: todayProofSnapshot, interactions };
  const children = <AgendaList schedule={model.schedule} interactions={interactions} variant="gallery" />;
  const view = render(<HomeWidgets {...props}>{children}</HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  await act(async () => {});
  let pointerId = 40;
  for (const [label, mode, gridLabel] of [["7 days", "week", "7 day calendar"], ["Agenda", "agenda", null], ["Month", "month", "Month calendar"]] as const) {
    const button = await screen.findByRole("button", { name: label });
    await waitFor(() => expect(button).toBeEnabled());
    await act(async () => {});
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 100, bottom: 60, width: 100, height: 60, toJSON: () => ({}) });
    pointerId += 1;
    fireEvent.pointerDown(button, { pointerId, pointerType: "touch", isPrimary: true, button: 0, clientX: 50, clientY: 30 });
    fireEvent.pointerUp(button, { pointerId, pointerType: "touch", clientX: 50, clientY: 30 });
    fireEvent.click(button, { detail: 1, pointerId, pointerType: "touch", clientX: 50, clientY: 30 });
    await waitFor(() => expect(button).toHaveAttribute("aria-pressed", "true"));
    expect(saved).toMatchObject({ calendarMode: mode, customized });
    expect(interactions.openRoute).not.toHaveBeenCalled();
    expect(interactions.selectCalendarItem).not.toHaveBeenCalled();
    if (gridLabel) expect(screen.getByRole("grid", { name: gridLabel })).toBeVisible();
    else expect(screen.getByRole("button", { name: `Open calendar item ${model.schedule.entries[0]!.title}` })).toBeVisible();
  }
  view.unmount();
  render(<HomeWidgets {...props}>{children}</HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Month" })).toHaveAttribute("aria-pressed", "true"));
  fireEvent.click(screen.getByRole("button", { name: "Open Calendar" }));
  expect(interactions.openRoute).toHaveBeenCalledWith("calendar");
});

it.each([false, true])("persists Lists in customized=%s and opens the matching native list", async (customized) => {
  let saved: WidgetLayout = { ...structuredClone(defaultHomeWidgets), customized };
  const api = {
    getHomeWidgets: async () => saved,
    saveHomeWidgets: vi.fn(async (next: WidgetLayout) => { saved = { ...next, revision: saved.revision + 1 }; return saved; }),
    getTasksDetail: vi.fn(async () => listDetail)
  };
  const interactions = { openRoute: vi.fn(), openTasks: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
  const props = { api, visualTheme: "open-house" as const, model, snapshot: todayProofSnapshot, interactions };
  const children = <TaskList tasks={model.tasks} interactions={interactions} variant="gallery" />;
  const view = render(<HomeWidgets {...props}>{children}</HomeWidgets>);
  await waitFor(() => expect(screen.getByLabelText("Home tasks widget shows")).toBeEnabled());
  fireEvent.change(screen.getByLabelText("Home tasks widget shows"), { target: { value: "lists" } });
  await screen.findByRole("button", { name: "Open list Trip packing" }, { timeout: 5000 });
  expect(screen.queryByRole("button", { name: "Open task Order groceries" })).not.toBeInTheDocument();
  expect(screen.getByText("1 of 4 complete")).toBeVisible();
  expect(saved).toMatchObject({ tasksMode: "lists", customized });
  expect(api.getTasksDetail).toHaveBeenCalledWith({ mode: "lists", offset: 0, limit: 100 });
  fireEvent.click(screen.getByRole("button", { name: "Open Lists" }));
  fireEvent.click(screen.getByRole("button", { name: "Open list Trip packing" }));
  expect(interactions.openTasks.mock.calls).toEqual([["lists", undefined], ["lists", "packing"]]);
  expect(interactions.toggleTask).not.toHaveBeenCalled();
  view.unmount();
  render(<HomeWidgets {...props}>{children}</HomeWidgets>);
  await screen.findByRole("button", { name: "Open list Trip packing" }, { timeout: 5000 });
  expect(screen.getByLabelText("Home tasks widget shows")).toHaveValue("lists");
});

it("does not show a late Lists response after changing the widget to Reminders", async () => {
  let resolveLists!: (value: TasksDetailSnapshot) => void;
  const api = {
    getHomeWidgets: async () => defaultHomeWidgets,
    saveHomeWidgets: async (next: WidgetLayout) => ({ ...next, revision: next.revision + 1 }),
    getTasksDetail: vi.fn().mockResolvedValueOnce({ ...listDetail, checklists: [] }).mockImplementationOnce(() => new Promise<TasksDetailSnapshot>(resolve => { resolveLists = resolve; })).mockResolvedValue({
      ...listDetail, checklists: [], reminders: [{ id: "remind", source: "local", title: "Water basil", notes: "", dueAt: "2026-09-14T17:00:00.000Z", completed: false, checklistId: null, canEdit: true, canDelete: true, syncState: "local" }]
    })
  };
  const interactions = { openRoute: vi.fn(), openTasks: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
  render(<HomeWidgets api={api} visualTheme="colorful" model={model} snapshot={todayProofSnapshot} interactions={interactions}><TaskList tasks={model.tasks} interactions={interactions} variant="editorial" /></HomeWidgets>);
  await waitFor(() => expect(screen.getByLabelText("Home tasks widget shows")).toBeEnabled());
  fireEvent.change(screen.getByLabelText("Home tasks widget shows"), { target: { value: "lists" } });
  await waitFor(() => expect(api.getTasksDetail).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByLabelText("Home tasks widget shows")).toBeEnabled());
  fireEvent.change(screen.getByLabelText("Home tasks widget shows"), { target: { value: "reminders" } });
  await screen.findByRole("button", { name: "Open reminder Water basil" });
  await act(async () => resolveLists(listDetail));
  expect(screen.queryByText("Trip packing")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open Reminders" }));
  expect(interactions.openTasks).toHaveBeenCalledWith("reminders", undefined);
});

it("preserves the chosen collection when resetting the arrangement", async () => {
  const saved: WidgetLayout = { ...structuredClone(defaultHomeWidgets), tasksMode: "lists", calendarMode: "month" };
  const saveHomeWidgets = vi.fn(async (layout: WidgetLayout) => layout);
  render(<HomeWidgets api={{ getHomeWidgets: async () => saved, saveHomeWidgets }} visualTheme="colorful" model={buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot })} snapshot={todayProofSnapshot} interactions={{ openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() }}><div>Authored home</div></HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Edit Home" }));
  fireEvent.click(screen.getByRole("button", { name: "Reset arrangement" }));
  fireEvent.click(screen.getByRole("button", { name: "Save layout" }));
  await waitFor(() => expect(saveHomeWidgets).toHaveBeenCalledWith(expect.objectContaining({ tasksMode: "lists", calendarMode: "month", customized: true })));
});

it("keeps the authored theme when entering, selecting, and saving without layout changes", async () => {
  const saved = structuredClone(defaultHomeWidgets);
  const saveHomeWidgets = vi.fn(async (layout: WidgetLayout) => layout);
  render(<HomeWidgets api={{ getHomeWidgets: async () => saved, saveHomeWidgets }} visualTheme="colorful" model={buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot })} snapshot={todayProofSnapshot} interactions={{ openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectRecipeItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() }}><div>Prism authored composition</div></HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Edit Home" }));
  expect(screen.getByText("Prism authored composition")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Choose widget"), { target: { value: "tasks" } });
  fireEvent.click(screen.getByRole("button", { name: "Half width" }));
  expect(screen.getByText("Prism authored composition")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Save layout" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeVisible());
  expect(screen.getByText("Prism authored composition")).toBeVisible();
  expect(saveHomeWidgets).not.toHaveBeenCalled();
});

it("edits, saves and cancels widget sizes without losing the last saved layout", async () => {
  let saved: WidgetLayout = structuredClone(defaultHomeWidgets);
  const api = { getHomeWidgets: async () => saved, saveHomeWidgets: async (next: WidgetLayout) => { saved = { ...next, revision: saved.revision + 1 }; return saved; } };
  const interactions = { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectRecipeItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };
  render(<HomeWidgets api={api} visualTheme="living-canopy" model={buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot })} snapshot={todayProofSnapshot} interactions={interactions}><div>Original authored home</div></HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Edit Home" }));
  fireEvent.change(screen.getByLabelText("Choose widget"), { target: { value: "tasks" } });
  fireEvent.click(screen.getByRole("button", { name: "Shorter" }));
  expect(screen.getByRole("button", { name: "Shorter" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Full width" }));
  fireEvent.click(screen.getByRole("button", { name: "Hide widget" }));
  fireEvent.click(screen.getByRole("button", { name: "Save layout" }));
  await waitFor(() => expect(screen.getByText("Layout saved")).toBeVisible());
  await act(async () => {});
  expect(saved.widgets.find(item => item.id === "tasks")).toMatchObject({ width: 4, visible: false });
  fireEvent.click(screen.getByRole("button", { name: "Edit Home" }));
  fireEvent.click(screen.getByRole("button", { name: "Add Tasks" }));
  fireEvent.click(screen.getByRole("button", { name: "Cancel editing" }));
  expect(screen.queryByRole("button", { name: "Open Tasks" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open Calendar" }));
  expect(interactions.openRoute).toHaveBeenCalledWith("calendar");
});

it("long-holds the exact authored widget into selected editing without leaking its release click", async () => {
  const opened = vi.fn();
  render(<HomeWidgets visualTheme="colorful" model={buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot })} snapshot={todayProofSnapshot} interactions={{ openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() }}>
    <button className="today-task-list" onClick={opened}>Open authored tasks</button>
  </HomeWidgets>);
  const widget = await screen.findByRole("button", { name: "Open authored tasks" });
  vi.useFakeTimers();
  try {
    fireEvent.pointerDown(widget, { pointerId: 11, pointerType: "touch", isPrimary: true, button: 0, clientX: 30, clientY: 40 });
    act(() => vi.advanceTimersByTime(600));
    expect(screen.getByLabelText("Edit Home widgets")).toBeVisible();
    expect(screen.getByLabelText("Choose widget")).toHaveValue("tasks");
    expect(screen.getByRole("button", { name: "Move Tasks widget" })).toBeVisible();
    fireEvent.pointerUp(widget, { pointerId: 11, pointerType: "touch", clientX: 30, clientY: 40 });
    fireEvent.click(widget);
    expect(opened).not.toHaveBeenCalled();
    const authoredWidget = screen.getByRole("button", { name: "Open authored tasks" });
    const move = screen.getByRole("button", { name: "Move Tasks widget" });
    fireEvent.pointerDown(move, { pointerId: 13, pointerType: "touch", isPrimary: true, button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(move, { pointerId: 13, pointerType: "touch", clientX: 20, clientY: 10 });
    expect(authoredWidget.style.translate).toBe("20px 10px");
    fireEvent.pointerCancel(move, { pointerId: 13, pointerType: "touch" });
    expect(authoredWidget.style.translate).toBe("");
  } finally {
    vi.useRealTimers();
  }
});

it("cancels an authored long-hold when a second contact starts outside Home", async () => {
  render(<div><HomeWidgets visualTheme="colorful" model={buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot })} snapshot={todayProofSnapshot} interactions={{ openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() }}>
    <button className="today-task-list">Open authored tasks</button>
  </HomeWidgets><button>Dock control</button></div>);
  const widget = await screen.findByRole("button", { name: "Open authored tasks" });
  const dock = screen.getByRole("button", { name: "Dock control" });
  vi.useFakeTimers();
  try {
    fireEvent.pointerDown(widget, { pointerId: 14, pointerType: "touch", isPrimary: true, button: 0, clientX: 30, clientY: 40 });
    fireEvent.pointerDown(dock, { pointerId: 15, pointerType: "touch", isPrimary: false, button: 0, clientX: 500, clientY: 40 });
    act(() => vi.advanceTimersByTime(600));
    expect(screen.queryByLabelText("Edit Home widgets")).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it("lets a moved touch keep scrolling and activating instead of entering edit mode", async () => {
  const opened = vi.fn();
  render(<HomeWidgets visualTheme="colorful" model={buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot })} snapshot={todayProofSnapshot} interactions={{ openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() }}>
    <button className="today-task-list" onClick={opened}>Open authored tasks</button>
  </HomeWidgets>);
  const widget = await screen.findByRole("button", { name: "Open authored tasks" });
  vi.useFakeTimers();
  try {
    fireEvent.pointerDown(widget, { pointerId: 12, pointerType: "touch", isPrimary: true, button: 0, clientX: 30, clientY: 40 });
    fireEvent.pointerMove(widget, { pointerId: 12, pointerType: "touch", clientX: 39, clientY: 40 });
    act(() => vi.advanceTimersByTime(600));
    expect(screen.queryByLabelText("Edit Home widgets")).not.toBeInTheDocument();
    fireEvent.pointerUp(widget, { pointerId: 12, pointerType: "touch", clientX: 39, clientY: 40 });
    fireEvent.click(widget);
    expect(opened).toHaveBeenCalledTimes(1);
  } finally {
    vi.useRealTimers();
  }
});

it("live-resizes a customized card before release, restores on interruption, and persists the committed size", async () => {
  let saved: WidgetLayout = { ...structuredClone(defaultHomeWidgets), customized: true };
  render(<HomeWidgets api={{ getHomeWidgets: async () => saved, saveHomeWidgets: async layout => { saved = { ...layout, revision: layout.revision + 1 }; return saved; } }} visualTheme="living-canopy" model={buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot })} snapshot={todayProofSnapshot} interactions={{ openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() }}><div /></HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Edit Home" }));
  const grid = document.querySelector<HTMLElement>(".home-widget-grid")!;
  Object.defineProperty(grid, "clientWidth", { configurable: true, value: 430 });
  grid.style.gridAutoRows = "100px";
  grid.style.columnGap = "10px";
  grid.style.rowGap = "20px";
  const card = document.querySelector<HTMLElement>('[data-home-widget="clock"]')!;
  fireEvent.click(screen.getByRole("button", { name: "Select Clock & date widget" }));
  const resize = screen.getByRole("button", { name: "Resize bottom right Clock & date widget" });
  fireEvent.pointerDown(resize, { pointerId: 21, pointerType: "touch", isPrimary: true, button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(resize, { pointerId: 21, pointerType: "touch", clientX: 110, clientY: 120 });
  expect(card).toHaveAttribute("data-widget-width", "3");
  expect(card).toHaveAttribute("data-widget-height", "4");
  fireEvent.pointerCancel(resize, { pointerId: 21, pointerType: "touch" });
  expect(card).toHaveAttribute("data-widget-width", "2");
  expect(card).toHaveAttribute("data-widget-height", "3");
  fireEvent.pointerDown(resize, { pointerId: 22, pointerType: "touch", isPrimary: true, button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(resize, { pointerId: 22, pointerType: "touch", clientX: 110, clientY: 120 });
  fireEvent.pointerUp(resize, { pointerId: 22, pointerType: "touch", clientX: 110, clientY: 120 });
  fireEvent.click(screen.getByRole("button", { name: "Save layout" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeVisible());
  expect(saved.widgets.find(item => item.id === "clock")).toMatchObject({ width: 3, height: 4 });
  fireEvent.click(screen.getByRole("button", { name: "Edit Home" }));
  expect(document.querySelector<HTMLElement>('[data-home-widget="clock"]')).toHaveAttribute("data-widget-width", "3");
  expect(document.querySelector<HTMLElement>('[data-home-widget="clock"]')).toHaveAttribute("data-widget-height", "4");
});

it("grows a month calendar from its rendered five-row minimum", async () => {
  const saved: WidgetLayout = { ...structuredClone(defaultHomeWidgets), customized: true, calendarMode: "month" };
  render(<HomeWidgets api={{ getHomeWidgets: async () => saved, saveHomeWidgets: async layout => layout }} visualTheme="living-canopy" model={buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot })} snapshot={todayProofSnapshot} interactions={{ openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() }}><div /></HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Edit Home" }));
  const grid = document.querySelector<HTMLElement>(".home-widget-grid")!;
  Object.defineProperty(grid, "clientWidth", { configurable: true, value: 430 });
  grid.style.gridAutoRows = "100px";
  grid.style.rowGap = "20px";
  const card = document.querySelector<HTMLElement>('[data-home-widget="calendar"]')!;
  expect(card).toHaveAttribute("data-widget-height", "5");
  fireEvent.click(screen.getByRole("button", { name: "Select Calendar widget" }));
  const resize = screen.getByRole("button", { name: "Resize bottom Calendar widget" });
  fireEvent.pointerDown(resize, { pointerId: 23, pointerType: "touch", isPrimary: true, button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(resize, { pointerId: 23, pointerType: "touch", clientX: 0, clientY: 120 });
  expect(card).toHaveAttribute("data-widget-height", "6");
});

it("keeps the stored width when an authored widget is resized on a narrow screen", async () => {
  vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  const saved = structuredClone(defaultHomeWidgets);
  const saveHomeWidgets = vi.fn(async (layout: WidgetLayout) => layout);
  render(<HomeWidgets api={{ getHomeWidgets: async () => saved, saveHomeWidgets }} visualTheme="colorful" model={buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot })} snapshot={todayProofSnapshot} interactions={{ openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() }}><div className="today-task-list">Authored tasks</div></HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Edit Home" }));
  fireEvent.change(screen.getByLabelText("Choose widget"), { target: { value: "tasks" } });
  const resize = await screen.findByRole("button", { name: "Resize right Tasks widget" });
  fireEvent.pointerDown(resize, { pointerId: 24, pointerType: "touch", isPrimary: true, button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(resize, { pointerId: 24, pointerType: "touch", clientX: 220, clientY: 0 });
  fireEvent.pointerUp(resize, { pointerId: 24, pointerType: "touch", clientX: 220, clientY: 0 });
  expect(screen.queryByLabelText("Custom Home widgets")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save layout" }));
  expect(saveHomeWidgets).not.toHaveBeenCalled();
});

it("previews a custom-card drop target, commits reorder, and discards it on editor cancel", async () => {
  const saved: WidgetLayout = { ...structuredClone(defaultHomeWidgets), customized: true };
  render(<HomeWidgets api={{ getHomeWidgets: async () => saved, saveHomeWidgets: async layout => layout }} visualTheme="living-canopy" model={buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot })} snapshot={todayProofSnapshot} interactions={{ openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() }}><div /></HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Edit Home" }));
  const clock = document.querySelector<HTMLElement>('[data-home-widget="clock"]')!;
  const weather = document.querySelector<HTMLElement>('[data-home-widget="weather"]')!;
  Object.defineProperty(clock, "getBoundingClientRect", { configurable: true, value: () => {
    const translated = Number.parseFloat(clock.style.transform.match(/translate3d\(([-\d.]+)px/)?.[1] ?? "0");
    return { left: translated, top: 0, width: 200, height: 100, right: translated + 200, bottom: 100, x: translated, y: 0, toJSON: () => ({}) };
  } });
  Object.defineProperty(weather, "getBoundingClientRect", { configurable: true, value: () => ({ left: 220, top: 0, width: 200, height: 100, right: 420, bottom: 100, x: 220, y: 0, toJSON: () => ({}) }) });
  const move = screen.getByRole("button", { name: "Move Clock & date widget" });
  fireEvent.pointerDown(move, { pointerId: 31, pointerType: "touch", isPrimary: true, button: 0, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(move, { pointerId: 31, pointerType: "touch", clientX: 220, clientY: 0 });
  expect(weather).toHaveAttribute("data-drop-target", "true");
  fireEvent.pointerUp(move, { pointerId: 31, pointerType: "touch", clientX: 220, clientY: 0 });
  expect([...document.querySelectorAll("[data-home-widget]")].slice(0, 2).map(element => element.getAttribute("data-home-widget"))).toEqual(["weather", "clock"]);
  fireEvent.click(screen.getByRole("button", { name: "Cancel editing" }));
  fireEvent.click(screen.getByRole("button", { name: "Edit Home" }));
  expect([...document.querySelectorAll("[data-home-widget]")].slice(0, 2).map(element => element.getAttribute("data-home-widget"))).toEqual(["clock", "weather"]);
});
