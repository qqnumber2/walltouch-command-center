import { fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vi } from "vitest";
import { buildTodayViewModel } from "../../TodayViewModel";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { todayMotionState } from "../../todayMotionState";
import { NeonForgeTodayComposition } from "./NeonForgeTodayComposition";

const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
const motion = todayMotionState({ weather: "clear", spotify: { hasCurrentItem: false, playbackState: "stopped" }, refresh: "idle" });
function callbacks() {
  return { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn(), selectQuickControl: vi.fn() };
}

describe("NeonForgeTodayComposition", () => {
  it.each([".forge-reactor-band", ".forge-panel", ".forge-house-conduit"])("keeps %s from filtering the moving scene while authored motion remains available", (selector) => {
    const stylesheet = document.createElement("style");
    stylesheet.textContent = readFileSync(resolve(process.cwd(), "src/renderer/shell/today/compositions/techno/techno.css"), "utf8");
    document.head.append(stylesheet);
    try {
      const view = render(<NeonForgeTodayComposition model={model} interactions={callbacks()} motion={motion} />);
      const surfaces = [...view.container.querySelectorAll(selector)];
      expect(surfaces.length).toBeGreaterThan(0);
      for (const surface of surfaces) expect(getComputedStyle(surface).getPropertyValue("backdrop-filter")).toBe("none");
      for (const conduit of view.container.querySelectorAll(".forge-conduit")) expect(getComputedStyle(conduit).animation).toContain("forge-conduit-flow");
      expect(getComputedStyle(view.container.querySelector(".forge-reactor-glow")!).animation).toContain("forge-core-breathe");
    } finally {
      stylesheet.remove();
    }
  });

  it.each([true, false])("labels network availability separately from Hue setup (network=%s)", (online) => {
    const snapshot = { ...todayProofSnapshot, online, connections: { ...todayProofSnapshot.connections, hue: { state: "disconnected" as const, updatedAt: null } } };
    const viewModel = buildTodayViewModel({ now: todayProofNow, snapshot });
    const interactions = callbacks();
    render(<NeonForgeTodayComposition model={viewModel} interactions={interactions} motion={motion} />);
    expect(screen.getByText(online ? "Network available" : "Network offline")).toBeVisible();
    expect(screen.queryByText("Connected", { exact: true })).not.toBeInTheDocument();
    const setup = screen.getByRole("button", { name: "Set up Philips Hue" });
    expect(setup).toHaveTextContent("Connect Hue lights");
    fireEvent.click(setup);
    expect(interactions.selectQuickControl).toHaveBeenCalledWith("household");
  });

  it("renders its authored anatomy and applies ambient suppression", () => {
    const interactions = callbacks();
    const view = render(<NeonForgeTodayComposition model={model} interactions={interactions} motion={motion} />);
    expect(screen.getByTestId("forge-operations")).toHaveAttribute("data-composition", "forge-operations");
    expect(screen.getByTestId("forge-reactor-band")).toBeVisible();
    expect(screen.getByTestId("forge-operations")).toHaveAttribute("data-ambient-motion", "drift");
    view.rerender(<NeonForgeTodayComposition model={model} interactions={interactions} motion={{ ...motion, ambientMotion: "static", weatherMotion: "static" }} />);
    expect(screen.getByTestId("forge-operations")).toHaveAttribute("data-ambient-motion", "static");
    expect(screen.getByTestId("forge-operations")).toHaveAttribute("data-weather-motion", "static");
  });

  it("preserves item actions, task toggles, and favorite Hue scene selection", () => {
    const interactions = callbacks();
    render(<NeonForgeTodayComposition model={model} interactions={interactions} motion={motion} />);
    const event = model.schedule.entries[0]!;
    const task = model.tasks.entries[0]!;
    const headline = model.signals.headlines[0]!;
    fireEvent.click(screen.getByRole("button", { name: `Open calendar item ${event.title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Open task ${task.title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Mark ${task.title} ${task.completed ? "incomplete" : "complete"}` }));
    fireEvent.click(screen.getByRole("button", { name: `Open headline ${headline.title}` }));
    const favorite = model.quickControls.items.find(item => item.action.kind === "activate-scene")!;
    fireEvent.click(screen.getByRole("button", { name: `Activate favorite ${favorite.title}` }));
    expect(interactions.selectCalendarItem).toHaveBeenCalledWith(event.id);
    expect(interactions.selectTaskItem).toHaveBeenCalledWith(task.id);
    expect(interactions.toggleTask).toHaveBeenCalledWith(task.id);
    expect(interactions.selectHeadline).toHaveBeenCalledWith(headline.id);
    expect(interactions.selectQuickControl).toHaveBeenCalledWith(favorite.id);
  });

  it("opens portfolio, recipe, and photos through native routes", () => {
    const interactions = callbacks();
    render(<NeonForgeTodayComposition model={model} interactions={interactions} motion={motion} />);
    fireEvent.click(screen.getByRole("button", { name: "Open portfolio" }));
    fireEvent.click(screen.getByRole("button", { name: `Open recipe ${model.living.recipe!.title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Open photo ${model.living.photo!.title}` }));
    expect(interactions.openRoute.mock.calls).toEqual([["robinhood"], ["recipes"], ["photos"]]);
  });

  it("keeps portfolio recovery and omits absent living content", () => {
    const interactions = callbacks();
    const state = { tone: "attention", label: "Signals not connected", ageLabel: null, action: "settings" } as const;
    render(<NeonForgeTodayComposition model={{ ...model, signals: { ...model.signals, portfolio: null, headlines: [], state }, living: { recipe: null, photo: null } }} interactions={interactions} motion={motion} />);
    expect(screen.getByRole("button", { name: "Open portfolio" })).toBeVisible();
    expect(document.querySelector(".today-recipe-moment")).toBeNull();
    expect(document.querySelector(".today-photo-moment")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Briefing" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Settings" }));
    expect(interactions.openRoute).toHaveBeenCalledWith("settings");
  });
});
