import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { defaultHomeWidgets, type HomeWidgets as Layout } from "../../../shared/homeWidgets";
import { teardownPhysicalContactCoordinator } from "../../shared/interaction/physicalContactCoordinator";
import { todayProofNow, todayProofSnapshot } from "../today/TodayProofFixture";
import { buildTodayViewModel } from "../today/TodayViewModel";
import { HomeWidgets } from "./HomeWidgets";
import { TodayCanvas } from "../today/TodayCanvas";
import { ConceptRuntimeContext } from "../today/compositions/concepts/ConceptRuntimeContext";

afterEach(() => { cleanup(); teardownPhysicalContactCoordinator(); localStorage.removeItem("walltouch-home-widgets"); });
const props = {
  model: buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot }), snapshot: todayProofSnapshot,
  interactions: { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() }
};
const arrangement = (width: 1 | 2 | 3 | 4) => ({ customized: true, widgets: structuredClone(defaultHomeWidgets.widgets).map(widget => widget.id === "clock" ? { ...widget, width } : widget) });
function store() {
  let value: Layout = { ...structuredClone(defaultHomeWidgets), ...arrangement(3), revision: 10,
    themeLayouts: { solstice: arrangement(2), orbital: arrangement(1), studio: arrangement(4) } };
  let fail = false;
  return {
    get value() { return value; }, failNext() { fail = true; },
    api: { getHomeWidgets: async () => structuredClone(value), saveHomeWidgets: vi.fn(async (next: Layout) => {
      if (fail) { fail = false; throw new Error("simulated disk failure"); }
      if (next.revision !== value.revision) throw new Error("stale revision");
      value = { ...structuredClone(next), revision: value.revision + 1 }; return structuredClone(value);
    }) }
  };
}
async function click(name: string) { await act(async () => {}); fireEvent.click(screen.getByRole("button", { name })); await act(async () => {}); }
async function editClock(width: string) {
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  await click("Edit Home"); fireEvent.change(screen.getByLabelText("Choose widget"), { target: { value: "clock" } }); await click(width);
}

it("saves each new theme arrangement independently while preserving the earlier global layout", async () => {
  const state = store(); const original = structuredClone(state.value);
  const view = render(<HomeWidgets {...props} visualTheme="solstice" api={state.api}><div>Authored Home</div></HomeWidgets>);
  await editClock("Full width"); await click("Save layout"); await screen.findByText("Layout saved");
  expect(state.value.widgets).toEqual(original.widgets);
  expect(state.value.themeLayouts?.orbital).toEqual(original.themeLayouts?.orbital);
  expect(state.value.themeLayouts?.studio).toEqual(original.themeLayouts?.studio);
  view.unmount();
  render(<HomeWidgets {...props} visualTheme="orbital" api={state.api}><div>Authored Home</div></HomeWidgets>);
  await editClock("Half width"); await click("Save layout"); await screen.findByText("Layout saved");
  expect(state.value.themeLayouts?.solstice?.widgets.find(widget => widget.id === "clock")?.width).toBe(4);
  expect(state.value.themeLayouts?.orbital?.widgets.find(widget => widget.id === "clock")?.width).toBe(2);
  expect(state.value.widgets).toEqual(original.widgets);
});

it.each(["voltage", "stillwater", "playhouse", "regatta", "rainwild", "edition", "spellbound", "mixtape", "patchwork"] as const)("saves and reopens %s without changing earlier global or theme arrangements", async theme => {
  const state = store(); const original = structuredClone(state.value);
  const home = <ConceptRuntimeContext.Provider value={{ now: todayProofNow, snapshot: todayProofSnapshot }}><HomeWidgets {...props} visualTheme={theme} api={state.api}><div>Authored purpose Home</div></HomeWidgets></ConceptRuntimeContext.Provider>;
  const view = render(home);
  await editClock("Full width"); await click("Save layout"); await screen.findByText("Layout saved");
  const expected = structuredClone(state.value.themeLayouts?.[theme]);
  expect(expected?.customized).toBe(true);
  expect(expected?.widgets.find(widget => widget.id === "clock")?.width).toBe(4);
  expect(state.value.widgets).toEqual(original.widgets);
  for (const other of ["solstice", "orbital", "studio"] as const) expect(state.value.themeLayouts?.[other]).toEqual(original.themeLayouts?.[other]);
  view.unmount();
  render(home);
  await waitFor(() => expect(document.querySelector('[data-home-widget="clock"]')).toHaveAttribute("data-widget-width", "4"));
  await click("Edit Home"); await click("Use theme layout"); await click("Save layout"); await screen.findByText("Layout saved");
  expect(screen.getByText("Authored purpose Home")).toBeVisible();
  expect(state.value.themeLayouts?.[theme]).toEqual({ ...expected, customized: false });
  expect(state.value.widgets).toEqual(original.widgets);
});

it("resetting a legacy arrangement preserves all independently saved concept layouts", async () => {
  const state = store(); const original = structuredClone(state.value.themeLayouts);
  render(<HomeWidgets {...props} visualTheme="living-canopy" api={state.api}><div>Authored Home</div></HomeWidgets>);
  await editClock("Half width"); await click("Reset arrangement"); await click("Save layout"); await screen.findByText("Layout saved");
  expect(state.value.themeLayouts).toEqual(original);
});

it("does not offer a previous theme's undo after switching the active theme", async () => {
  const state = store();
  localStorage.setItem("walltouch-home-widgets", JSON.stringify(state.value));
  const canvasProps = { now: todayProofNow, snapshot: todayProofSnapshot, onNavigate: vi.fn(), onSelectHeadline: vi.fn(), motionLevel: "still" as const };
  const view = render(<TodayCanvas {...canvasProps} visualTheme="solstice" />);
  await editClock("Full width"); await click("Save layout"); await screen.findByText("Layout saved");
  expect(screen.getByRole("button", { name: "Undo layout" })).toBeEnabled();
  view.rerender(<TodayCanvas {...canvasProps} visualTheme="orbital" />);
  expect(screen.queryByRole("button", { name: "Undo layout" })).not.toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  expect(document.querySelector('[data-home-widget="clock"]')).toHaveAttribute("data-widget-width", "1");
});

it("keeps failed saves and failed undo isolated while retaining later widget modes", async () => {
  const state = store(); const original = structuredClone(state.value);
  render(<HomeWidgets {...props} visualTheme="orbital" api={state.api}><div>Authored Home</div></HomeWidgets>);
  await editClock("Full width"); state.failNext(); await click("Save layout");
  await screen.findByText(/Layout was not saved/); expect(state.value).toEqual(original);
  await click("Cancel editing"); await editClock("Full width"); await click("Save layout"); await screen.findByText("Layout saved");
  await click("Month"); await waitFor(() => expect(screen.getByRole("button", { name: "Month" })).toHaveAttribute("aria-pressed", "true"));
  fireEvent.change(screen.getByLabelText("Home tasks widget shows"), { target: { value: "lists" } });
  await waitFor(() => expect(screen.getByLabelText("Home tasks widget shows")).toBeEnabled());
  const beforeUndo = structuredClone(state.value); state.failNext(); await click("Undo layout");
  await screen.findByText(/Layout was not restored/); expect(state.value).toEqual(beforeUndo);
  await click("Undo layout"); await screen.findByText("Previous layout restored");
  expect(state.value).toMatchObject({ tasksMode: "lists", calendarMode: "month" });
  expect(state.value.themeLayouts?.orbital).toEqual(original.themeLayouts?.orbital);
  expect(state.value.themeLayouts?.solstice).toEqual(original.themeLayouts?.solstice);
  expect(state.value.themeLayouts?.studio).toEqual(original.themeLayouts?.studio);
  expect(state.value.widgets).toEqual(original.widgets);
});
