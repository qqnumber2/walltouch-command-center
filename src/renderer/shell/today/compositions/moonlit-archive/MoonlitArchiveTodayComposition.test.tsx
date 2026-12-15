import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, vi } from "vitest";
import { createTodayInteractions } from "../../TodayInteractions";
import { todayMotionState } from "../../todayMotionState";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { MoonlitArchiveTodayComposition, moonlitArchiveTodayComposition } from "./MoonlitArchiveTodayComposition";

const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot, photoAssetOverride: "/fixtures/archive-photo.webp" });
const callbacks = {
  openRoute: vi.fn(),
  selectCalendarItem: vi.fn(),
  selectTaskItem: vi.fn(),
  selectHeadline: vi.fn(),
  toggleTask: vi.fn(),
  selectQuickControl: vi.fn()
};
const interactions = createTodayInteractions(callbacks);
const staticMotion = todayMotionState({ weather: "clear", spotify: { hasCurrentItem: true, playbackState: "playing" }, refresh: "idle", reducedMotion: true });
const driftingMotion = todayMotionState({ weather: "clear", spotify: { hasCurrentItem: true, playbackState: "playing" }, refresh: "idle" });
const css = readFileSync(resolve(process.cwd(), "src/renderer/shell/today/compositions/moonlit-archive/moonlit-archive.css"), "utf8");

function withStyles(run: (sheet: HTMLStyleElement) => void): void {
  const sheet = document.createElement("style");
  sheet.textContent = css;
  document.head.append(sheet);
  try { run(sheet); } finally { sheet.remove(); }
}

describe("Moonlit Archive Today composition", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps agenda and tasks without reserving an empty news panel or evening ledger", () => {
    const empty = { ...model, signals: { ...model.signals, headlines: [], portfolio: null }, living: { recipe: null, photo: null } };
    render(<MoonlitArchiveTodayComposition model={empty} interactions={interactions} motion={staticMotion} />);
    expect(screen.queryByRole("heading", { name: "Briefing" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Evening ledger")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Agenda" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeVisible();
  });

  it("exports the authored archive daybook and renders columned reading anatomy", () => {
    render(<MoonlitArchiveTodayComposition model={model} interactions={interactions} motion={staticMotion} />);

    expect(moonlitArchiveTodayComposition).toMatchObject({ themeId: "moonlit-archive", compositionId: "archive-daybook", maturity: "authored-v2" });
    const root = screen.getByTestId("archive-daybook");
    expect(root).toHaveAttribute("data-composition", "archive-daybook");
    expect(root).toHaveAttribute("data-weather-motion", staticMotion.weatherMotion);
    expect(root).toHaveAttribute("data-ambient-motion", "static");
    const columns = screen.getByTestId("archive-reading-columns");
    for (const id of ["archive-agenda", "archive-tasks", "archive-briefing"]) expect(columns).toContainElement(screen.getByTestId(id));
    for (const id of ["archive-portfolio", "archive-recipe", "archive-photo", "archive-house-strip"]) expect(screen.getByTestId(id)).toBeVisible();
  });

  it("keeps every shared widget connected to its native callback", () => {
    render(<MoonlitArchiveTodayComposition model={model} interactions={interactions} motion={staticMotion} />);
    const event = model.schedule.entries[0]!;
    const task = model.tasks.entries[0]!;
    const headline = model.signals.headlines[0]!;
    const control = model.quickControls.items[0]!;

    fireEvent.click(screen.getByRole("button", { name: `Open calendar item ${event.title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Open task ${task.title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Mark ${task.title} ${task.completed ? "incomplete" : "complete"}` }));
    fireEvent.click(screen.getByRole("button", { name: `Open headline ${headline.title}` }));
    fireEvent.click(within(screen.getByTestId("archive-house-strip")).getByRole("button", { name: `Open ${control.title}` }));
    fireEvent.click(screen.getByRole("button", { name: "Open portfolio" }));
    fireEvent.click(screen.getByRole("button", { name: `Open recipe ${model.living.recipe?.title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Open photo ${model.living.photo?.title}` }));

    expect(callbacks.selectCalendarItem).toHaveBeenCalledWith(event.id);
    expect(callbacks.selectTaskItem).toHaveBeenCalledWith(task.id);
    expect(callbacks.toggleTask).toHaveBeenCalledWith(task.id);
    expect(callbacks.selectHeadline).toHaveBeenCalledWith(headline.id);
    expect(callbacks.selectQuickControl).toHaveBeenCalledWith(control.id);
    expect(callbacks.openRoute.mock.calls).toEqual([["robinhood"], ["recipes"], ["photos"]]);
  });

  it("keeps every native action large enough for touch", () => {
    withStyles(() => {
      render(<MoonlitArchiveTodayComposition model={model} interactions={interactions} motion={driftingMotion} />);
      const root = screen.getByTestId("archive-daybook");
      for (const action of root.querySelectorAll<HTMLElement>("button")) expect(getComputedStyle(action).minHeight).toBe("72px");
    });
  });
});
