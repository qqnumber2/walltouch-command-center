import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { todayMotionState } from "../../todayMotionState";
import { AbyssalKingdomTodayComposition } from "./AbyssalKingdomTodayComposition";

const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
const motion = todayMotionState({ weather: "clear", spotify: { hasCurrentItem: false, playbackState: "stopped" }, refresh: "idle" });
function callbacks() {
  return { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), toggleTask: vi.fn(), selectHeadline: vi.fn(), selectQuickControl: vi.fn() };
}

describe("Abyssal Kingdom Today", () => {
  it("omits an empty news panel without removing agenda or tasks", () => {
    render(<AbyssalKingdomTodayComposition model={{ ...model, signals: { ...model.signals, headlines: [] } }} interactions={callbacks()} motion={motion} />);
    expect(screen.queryByRole("heading", { name: "Briefing" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Agenda" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Tasks" })).toBeVisible();
  });

  it("preserves item actions, task toggles, and favorite scene selection inside pressure columns", () => {
    const interactions = callbacks();
    render(<AbyssalKingdomTodayComposition model={model} interactions={interactions} motion={motion} />);
    expect(screen.getByTestId("abyssal-pressure-columns")).toBeVisible();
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

  it("keeps disconnected settings usable without vacant portfolio or living panels", () => {
    const interactions = callbacks();
    const empty = { ...model, hero: { ...model.hero, temperatureLabel: null }, signals: { ...model.signals, portfolio: null }, living: { recipe: null, photo: null } };
    render(<AbyssalKingdomTodayComposition model={empty} interactions={interactions} motion={motion} />);
    fireEvent.click(screen.getByRole("button", { name: "Choose location" }));
    expect(interactions.openRoute).toHaveBeenCalledWith("settings");
    expect(screen.getByRole("button", { name: "Open portfolio" })).toBeVisible();
    expect(screen.queryByTestId("abyssal-living")).not.toBeInTheDocument();
  });

  it("passes ambient suppression through to its noninteractive current layer", () => {
    const { rerender } = render(<AbyssalKingdomTodayComposition model={model} interactions={callbacks()} motion={motion} />);
    expect(screen.getByTestId("abyssal-observatory")).toHaveAttribute("data-ambient-motion", "drift");
    expect(screen.getByTestId("abyssal-current")).toHaveAttribute("aria-hidden", "true");
    rerender(<AbyssalKingdomTodayComposition model={model} interactions={callbacks()} motion={{ ...motion, ambientMotion: "static", weatherMotion: "static" }} />);
    expect(screen.getByTestId("abyssal-observatory")).toHaveAttribute("data-ambient-motion", "static");
    expect(screen.getByTestId("abyssal-observatory")).toHaveAttribute("data-weather-motion", "static");
  });
});
