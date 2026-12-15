import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, vi } from "vitest";
import { createTodayInteractions } from "../../TodayInteractions";
import { todayMotionState } from "../../todayMotionState";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { SkykeepTodayComposition, skykeepTodayComposition } from "./SkykeepTodayComposition";

const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot, photoAssetOverride: "/fixtures/skykeep-photo.webp" });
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
const css = readFileSync(resolve(process.cwd(), "src/renderer/shell/today/compositions/fantasy/fantasy.css"), "utf8");

function withStyles(run: (sheet: HTMLStyleElement) => void): void {
  const sheet = document.createElement("style");
  sheet.textContent = css;
  document.head.append(sheet);
  try { run(sheet); } finally { sheet.remove(); }
}

describe("Skykeep Today composition", () => {
  beforeEach(() => vi.clearAllMocks());

  it("keeps portfolio recovery without losing agenda and tasks", () => {
    const empty = { ...model, signals: { ...model.signals, portfolio: null, headlines: [] }, living: { recipe: null, photo: null } };
    const view = render(<SkykeepTodayComposition model={empty} interactions={interactions} motion={staticMotion} />);
    expect(screen.queryByRole("heading", { name: "Briefing" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open portfolio" })).toBeVisible();
    expect(view.container.querySelector(".skykeep-living-column")).toBeNull();
    expect(screen.getByRole("heading", { name: "Agenda" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeVisible();
  });

  it("exports the authored fantasy briefing and renders its sky-vista anatomy", () => {
    render(<SkykeepTodayComposition model={model} interactions={interactions} motion={staticMotion} />);

    expect(skykeepTodayComposition).toMatchObject({ themeId: "fantasy", compositionId: "skykeep-briefing", maturity: "authored-v2" });
    const root = screen.getByTestId("skykeep-briefing");
    expect(root).toHaveAttribute("data-composition", "skykeep-briefing");
    expect(root).toHaveAttribute("data-weather-motion", staticMotion.weatherMotion);
    expect(root).toHaveAttribute("data-ambient-motion", "static");
    expect(screen.getByTestId("skykeep-vista")).toContainElement(screen.getByTestId("skykeep-agenda"));
    expect(screen.getByTestId("skykeep-briefing-columns")).toContainElement(screen.getByTestId("skykeep-tasks"));
    expect(screen.getByTestId("skykeep-house-strip")).toBeVisible();
    for (const id of ["skykeep-portfolio", "skykeep-news", "skykeep-recipe", "skykeep-photo"]) expect(screen.getByTestId(id)).toBeVisible();
  });

  it("keeps every shared widget connected to its native callback", () => {
    render(<SkykeepTodayComposition model={model} interactions={interactions} motion={staticMotion} />);
    const event = model.schedule.entries[0]!;
    const task = model.tasks.entries[0]!;
    const headline = model.signals.headlines[0]!;
    const control = model.quickControls.items[0]!;

    fireEvent.click(screen.getByRole("button", { name: `Open calendar item ${event.title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Open task ${task.title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Mark ${task.title} ${task.completed ? "incomplete" : "complete"}` }));
    fireEvent.click(screen.getByRole("button", { name: `Open headline ${headline.title}` }));
    fireEvent.click(within(screen.getByTestId("skykeep-house-strip")).getByRole("button", { name: `Open ${control.title}` }));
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

  it("only reserves cloud compositor work while ambient motion is drifting", () => {
    withStyles(() => {
      const { rerender } = render(<SkykeepTodayComposition model={model} interactions={interactions} motion={staticMotion} />);
      expect(getComputedStyle(screen.getByTestId("skykeep-cloud-layer")).willChange).toBe("auto");
      rerender(<SkykeepTodayComposition model={model} interactions={interactions} motion={driftingMotion} />);
      expect(getComputedStyle(screen.getByTestId("skykeep-cloud-layer")).willChange).toBe("transform");
    });
  });

  it("defines compact, target-size, reduced-motion, and forced-colors safeguards", () => {
    withStyles((sheet) => {
      render(<SkykeepTodayComposition model={model} interactions={interactions} motion={driftingMotion} />);
      const root = screen.getByTestId("skykeep-briefing");
      for (const action of root.querySelectorAll<HTMLElement>("button")) expect(getComputedStyle(action).minHeight).toBe("72px");
      const media = Array.from(sheet.sheet?.cssRules ?? []).filter((rule): rule is CSSMediaRule => rule instanceof CSSMediaRule);
      expect(media.some((rule) => rule.conditionText === "(max-width: 820px)")).toBe(true);
      for (const condition of ["(prefers-reduced-motion: reduce)", "(forced-colors: active)"]) {
        const rule = media.find((candidate) => candidate.conditionText === condition);
        expect(rule?.cssText).toContain("will-change: auto");
        expect(rule?.cssText).toContain("animation: none");
      }
    });
  });
});
