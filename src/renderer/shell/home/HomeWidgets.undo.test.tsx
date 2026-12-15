import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { teardownPhysicalContactCoordinator } from "../../shared/interaction/physicalContactCoordinator";
import { defaultHomeWidgets, type HomeWidgets as WidgetLayout } from "../../../shared/homeWidgets";
import { todayProofNow, todayProofSnapshot } from "../today/TodayProofFixture";
import { buildTodayViewModel } from "../today/TodayViewModel";
import { HomeWidgets } from "./HomeWidgets";

afterEach(() => {
  cleanup();
  teardownPhysicalContactCoordinator();
  localStorage.removeItem("walltouch-home-widgets");
});

const props = {
  visualTheme: "living-canopy" as const,
  model: buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot }),
  snapshot: todayProofSnapshot,
  interactions: { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() }
};

function layoutStore(initial: WidgetLayout = { ...structuredClone(defaultHomeWidgets), customized: true, revision: 7 }) {
  let current = initial;
  let failNext = false;
  let finishPending: (() => void) | null = null;
  let pauseNext = false;
  const requests: WidgetLayout[] = [];
  return {
    get current() { return current; },
    requests,
    failNextSave() { failNext = true; },
    pauseNextSave() { pauseNext = true; },
    finishSave() { finishPending?.(); },
    api: {
      getHomeWidgets: async () => structuredClone(current),
      saveHomeWidgets: async (next: WidgetLayout) => {
        requests.push(structuredClone(next));
        if (pauseNext) {
          pauseNext = false;
          await new Promise<void>(resolve => { finishPending = resolve; });
        }
        if (failNext) { failNext = false; throw new Error("Disk temporarily unavailable"); }
        if (next.revision !== current.revision) throw new Error("Stale revision");
        current = { ...structuredClone(next), revision: current.revision + 1 };
        return structuredClone(current);
      }
    }
  };
}

async function click(element: HTMLElement): Promise<void> {
  // Let Pressable's registration/options effects settle before a new contact.
  await act(async () => {});
  fireEvent.click(element);
  await act(async () => {});
}

async function changeClockWidth(): Promise<void> {
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  await click(screen.getByRole("button", { name: "Edit Home" }));
  fireEvent.change(screen.getByLabelText("Choose widget"), { target: { value: "clock" } });
  await click(screen.getByRole("button", { name: "Full width" }));
}

// A full-layout rollback or stale revision breaks this: preferences selected
// after a resize must survive the arrangement-only undo and the next reload.
it("undoes a saved arrangement with the current revision while retaining later widget modes", async () => {
  const store = layoutStore();
  const view = render(<HomeWidgets {...props} api={store.api}><div>Theme composition</div></HomeWidgets>);
  await changeClockWidth();
  await click(screen.getByRole("button", { name: "Move later" }));
  await click(screen.getByRole("button", { name: "Save layout" }));
  await screen.findByText("Layout saved");
  expect(document.querySelector('[data-home-widget="clock"]')).toHaveAttribute("data-widget-width", "4");
  await click(screen.getByRole("button", { name: "Month" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Month" })).toHaveAttribute("aria-pressed", "true"));
  fireEvent.change(screen.getByLabelText("Home tasks widget shows"), { target: { value: "lists" } });
  await waitFor(() => expect(screen.getByLabelText("Home tasks widget shows")).toBeEnabled());
  await click(screen.getByRole("button", { name: "Undo layout" }));
  await waitFor(() => expect(document.querySelector('[data-home-widget="clock"]')).toHaveAttribute("data-widget-width", "2"));
  expect([...document.querySelectorAll("[data-home-widget]")].slice(0, 2).map(element => element.getAttribute("data-home-widget"))).toEqual(["clock", "weather"]);
  expect(store.current).toMatchObject({ revision: 11, tasksMode: "lists", calendarMode: "month", customized: true });
  expect(store.requests.map(request => request.revision)).toEqual([7, 8, 9, 10]);
  expect(screen.queryByRole("button", { name: "Undo layout" })).not.toBeInTheDocument();
  view.unmount();
  render(<HomeWidgets {...props} api={store.api}><div>Theme composition</div></HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Month" })).toHaveAttribute("aria-pressed", "true"));
  expect(screen.getByLabelText("Home tasks widget shows")).toHaveValue("lists");
  expect(document.querySelector('[data-home-widget="clock"]')).toHaveAttribute("data-widget-width", "2");
});

// Creating recovery history for mode choices or net-zero edits would expose an
// Undo action that appears to promise an arrangement change but has none.
it("does not offer undo or write an arrangement for mode-only or net-zero edits", async () => {
  const store = layoutStore();
  render(<HomeWidgets {...props} api={store.api}><div /></HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Month" })).toBeEnabled());
  await act(async () => {});
  await click(screen.getByRole("button", { name: "Month" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Month" })).toHaveAttribute("aria-pressed", "true"));
  expect(screen.queryByRole("button", { name: "Undo layout" })).not.toBeInTheDocument();
  await changeClockWidth();
  await click(screen.getByRole("button", { name: "Half width" }));
  await click(screen.getByRole("button", { name: "Save layout" }));
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  expect(store.requests).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Undo layout" })).not.toBeInTheDocument();
});

// Removing the shared write guard would permit a second write with the same
// revision, or allow a draft to start while undo is still awaiting persistence.
it("disables editing and mode changes while undo is pending", async () => {
  const store = layoutStore();
  render(<HomeWidgets {...props} api={store.api}><div /></HomeWidgets>);
  await changeClockWidth();
  await click(screen.getByRole("button", { name: "Save layout" }));
  await screen.findByText("Layout saved");
  store.pauseNextSave();
  const undo = screen.getByRole("button", { name: "Undo layout" });
  await click(undo);
  expect(undo).toBeDisabled();
  expect(screen.getByRole("button", { name: "Edit Home" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Month" })).toBeDisabled();
  expect(screen.getByLabelText("Home tasks widget shows")).toBeDisabled();
  await click(undo);
  await click(screen.getByRole("button", { name: "Edit Home" }));
  await click(screen.getByRole("button", { name: "Month" }));
  expect(store.requests).toHaveLength(2);
  expect(screen.queryByLabelText("Edit Home widgets")).not.toBeInTheDocument();
  await act(async () => { store.finishSave(); });
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  expect(store.current).toMatchObject({ calendarMode: "agenda", revision: 9 });
  expect(document.querySelector('[data-home-widget="clock"]')).toHaveAttribute("data-widget-width", "2");
});

// Clearing the snapshot before an acknowledged save would lose the user's
// recovery option after a disk error; optimistic rendering would lie about it.
it("keeps a failed undo available and preserves the visible layout until retry succeeds", async () => {
  const store = layoutStore();
  render(<HomeWidgets {...props} api={store.api}><div /></HomeWidgets>);
  await changeClockWidth();
  await click(screen.getByRole("button", { name: "Save layout" }));
  await screen.findByText("Layout saved");
  store.failNextSave();
  await click(screen.getByRole("button", { name: "Undo layout" }));
  await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/not restored/i));
  expect(screen.getByRole("button", { name: "Undo layout" })).toBeEnabled();
  expect(document.querySelector('[data-home-widget="clock"]')).toHaveAttribute("data-widget-width", "4");
  expect(store.current.revision).toBe(8);
  await click(screen.getByRole("button", { name: "Undo layout" }));
  await waitFor(() => expect(document.querySelector('[data-home-widget="clock"]')).toHaveAttribute("data-widget-width", "2"));
  expect(store.current.revision).toBe(9);
  expect(screen.queryByRole("button", { name: "Undo layout" })).not.toBeInTheDocument();
});

// The fallback must update durable state, including authored-vs-custom layout,
// not just change React's view of it for the current Home visit.
it("persists undo through the local storage fallback and restores the authored theme", async () => {
  localStorage.setItem("walltouch-home-widgets", JSON.stringify({ ...defaultHomeWidgets, revision: 3, calendarMode: "month", tasksMode: "reminders" }));
  const view = render(<HomeWidgets {...props}><div>Original theme composition</div></HomeWidgets>);
  await changeClockWidth();
  await click(screen.getByRole("button", { name: "Save layout" }));
  await screen.findByText("Layout saved");
  await click(screen.getByRole("button", { name: "Undo layout" }));
  await screen.findByText("Original theme composition");
  expect(JSON.parse(localStorage.getItem("walltouch-home-widgets")!)).toMatchObject({ revision: 5, customized: false, calendarMode: "month", tasksMode: "reminders" });
  view.unmount();
  render(<HomeWidgets {...props}><div>Original theme composition</div></HomeWidgets>);
  await waitFor(() => expect(screen.getByRole("button", { name: "Edit Home" })).toBeEnabled());
  expect(screen.getByText("Original theme composition")).toBeVisible();
  expect(screen.queryByLabelText("Custom Home widgets")).not.toBeInTheDocument();
});
