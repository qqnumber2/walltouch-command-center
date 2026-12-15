import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { todayMotionState } from "../../todayMotionState";
import { BathysphereTodayComposition } from "./BathysphereTodayComposition";

const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
const motion = todayMotionState({ weather: "clear", spotify: { hasCurrentItem: false, playbackState: "stopped" }, refresh: "idle" });
function callbacks() {
  return { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), toggleTask: vi.fn(), selectHeadline: vi.fn(), selectQuickControl: vi.fn() };
}

describe("Bathysphere Today", () => {
  it("omits an empty news panel without removing agenda or tasks", () => {
    render(<BathysphereTodayComposition model={{ ...model, signals: { ...model.signals, headlines: [] } }} interactions={callbacks()} motion={motion} />);
    expect(screen.queryByRole("heading", { name: "Briefing" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Agenda" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeVisible();
  });

  it("keeps porthole instruments connected to native item and favorite scene actions", () => {
    const interactions = callbacks();
    render(<BathysphereTodayComposition model={model} interactions={interactions} motion={motion} />);
    expect(screen.getByTestId("bathysphere-porthole-gauges")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Open calendar item Morning design review" }));
    fireEvent.click(screen.getByRole("button", { name: "Open task Order groceries" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark Order groceries complete" }));
    fireEvent.click(screen.getByRole("button", { name: "Open headline Markets steady before Friday report" }));
    fireEvent.click(screen.getByRole("button", { name: "Activate favorite Evening glow" }));
    expect(interactions.selectCalendarItem).toHaveBeenCalledWith("proof-agenda-one");
    expect(interactions.selectTaskItem).toHaveBeenCalledWith("proof-task");
    expect(interactions.toggleTask).toHaveBeenCalledWith("proof-task");
    expect(interactions.selectHeadline).toHaveBeenCalledWith("proof-market");
    expect(interactions.selectQuickControl).toHaveBeenCalledWith("proof-scene");
    for (const name of ["Open portfolio", "Open recipe Weeknight lemon chicken", "Open photo Sunday at the lake"]) fireEvent.click(screen.getByRole("button", { name }));
    expect(interactions.openRoute.mock.calls).toEqual([["robinhood"], ["recipes"], ["photos"]]);
  });

  it("collapses missing personal moments and keeps the unavailable weather action", () => {
    const interactions = callbacks();
    const empty = { ...model, hero: { ...model.hero, temperatureLabel: null }, signals: { ...model.signals, portfolio: null }, living: { recipe: null, photo: null } };
    render(<BathysphereTodayComposition model={empty} interactions={interactions} motion={motion} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose location" }));
    expect(interactions.openRoute).toHaveBeenCalledWith("settings");
    expect(screen.getByRole("button", { name: "Open portfolio" })).toBeVisible();
    expect(screen.queryByTestId("bathysphere-living")).not.toBeInTheDocument();
  });

  it("leaves ambient artwork to the stage and respects weather motion suppression", () => {
    const { rerender } = render(<BathysphereTodayComposition model={model} interactions={callbacks()} motion={motion} />);
    expect(screen.getByTestId("bathysphere-console")).toHaveAttribute("data-ambient-motion", "drift");
    expect(screen.queryByTestId("bathysphere-sonar")).not.toBeInTheDocument();
    rerender(<BathysphereTodayComposition model={model} interactions={callbacks()} motion={{ ...motion, ambientMotion: "static", weatherMotion: "static" }} />);
    expect(screen.getByTestId("bathysphere-console")).toHaveAttribute("data-ambient-motion", "static");
    expect(screen.getByTestId("bathysphere-console")).toHaveAttribute("data-weather-motion", "static");
  });
});
