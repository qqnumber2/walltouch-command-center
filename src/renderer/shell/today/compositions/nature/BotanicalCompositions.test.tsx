import { fireEvent, render as baseRender, screen, cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { createTodayInteractions } from "../../TodayInteractions";
import { buildTodayViewModel } from "../../TodayViewModel";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { todayMotionState } from "../../todayMotionState";
import { WildheartTodayComposition } from "./WildheartTodayComposition";
import { LivingCanopyTodayComposition } from "../living-canopy/LivingCanopyTodayComposition";

import type { ReactElement } from "react";
import { ConceptRuntimeContext } from "../concepts/ConceptRuntimeContext";
const render = (element: ReactElement) => baseRender(<ConceptRuntimeContext.Provider value={{ snapshot: todayProofSnapshot, now: todayProofNow }}>{element}</ConceptRuntimeContext.Provider>);
afterEach(cleanup);
const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
const motion = todayMotionState({ weather: "clear", spotify: { hasCurrentItem: false, playbackState: "stopped" }, refresh: "idle" });

it("Canopy keeps useful setup actions in the preferred paired-card layout", () => {
  const interactions = createTodayInteractions({ openRoute() {}, toggleTask() {}, selectCalendarItem() {}, selectTaskItem() {}, selectHeadline() {} });
  const empty = { ...model, signals: { ...model.signals, portfolio: null, headlines: [] }, living: { recipe: null, photo: null } };
  const view = render(<LivingCanopyTodayComposition model={empty} interactions={interactions} motion={motion} />);
  expect(screen.queryByRole("heading", { name: "Briefing" })).not.toBeInTheDocument();
  expect(view.container.querySelector(".canopy-daily-brief")).toBeNull();
  expect(view.container.querySelector(".canopy-living-band")).not.toBeNull();
  expect(screen.getByRole("heading", { name: "Morning briefing" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Tasks" })).toBeVisible();
});

it("Canopy keeps portfolio in a lower full-width ribbon", () => {
  const interactions = createTodayInteractions({ openRoute() {}, toggleTask() {}, selectCalendarItem() {}, selectTaskItem() {}, selectHeadline() {} });
  const view = render(<LivingCanopyTodayComposition model={model} interactions={interactions} motion={motion} />);
  const atrium = screen.getByTestId("canopy-atrium");
  const columns = view.container.querySelector<HTMLElement>(".canopy-day-columns");
  const portfolio = view.container.querySelector<HTMLElement>(".canopy-portfolio-ribbon");

  expect(columns).toContainElement(screen.getByRole("heading", { name: "Tasks" }).closest("section"));
  expect(columns).toContainElement(screen.getByRole("heading", { name: "Briefing" }).closest("section"));
  expect(columns).not.toContainElement(portfolio);
  expect(atrium).toContainElement(portfolio);
  expect(portfolio?.parentElement).toHaveClass("canopy-reference-frame");
  expect(columns?.nextElementSibling).toBe(portfolio);
});

it("Wildheart removes the empty living region while keeping useful empty agenda and tasks", () => {
  const interactions = createTodayInteractions({ openRoute() {}, toggleTask() {}, selectCalendarItem() {}, selectTaskItem() {}, selectHeadline() {} });
  const empty = { ...model, signals: { ...model.signals, portfolio: null, headlines: [] }, living: { recipe: null, photo: null } };
  const view = render(<WildheartTodayComposition model={empty} interactions={interactions} motion={motion} />);
  expect(screen.queryByRole("heading", { name: "Briefing" })).not.toBeInTheDocument();
  expect(view.container.querySelector(".wildheart-living")).toBeNull();
  expect(screen.getByRole("heading", { name: "Agenda" })).toBeVisible();
  expect(screen.getByRole("heading", { name: "Tasks" })).toBeVisible();
});

it.each([["Wildheart", WildheartTodayComposition], ["Canopy", LivingCanopyTodayComposition]] as const)("%s keeps native task, recipe and quick-control actions available", (_name, Component) => {
  const openRoute = vi.fn();
  const toggleTask = vi.fn();
  const selectQuickControl = vi.fn();
  const interactions = createTodayInteractions({ openRoute, toggleTask, selectQuickControl, selectCalendarItem() {}, selectTaskItem() {}, selectHeadline() {} });
  render(<Component model={model} interactions={interactions} motion={motion} />);
  fireEvent.click(screen.getByRole("button", { name: "Mark Order groceries complete" }));
  expect(toggleTask).toHaveBeenCalledWith("proof-task");
  fireEvent.click(screen.getByRole("button", { name: `Open recipe ${model.living.recipe!.title}` }));
  expect(openRoute).toHaveBeenCalledWith("recipes");
  fireEvent.click(screen.getByRole("button", { name: "Activate favorite Evening glow" }));
  expect(selectQuickControl).toHaveBeenCalledWith(model.quickControls.items[1].id);
  if (_name === "Wildheart") expect(screen.queryByRole("link")).not.toBeInTheDocument();
  else expect(screen.getByRole("link", { name: /Music, lighting/ })).toHaveAttribute("href", "#canopy-more");
});

it.each([["Wildheart", WildheartTodayComposition], ["Canopy", LivingCanopyTodayComposition]] as const)("%s keeps portfolio recovery, omits missing photos and suppresses decorative motion", (_name, Component) => {
  const interactions = createTodayInteractions({ openRoute() {}, toggleTask() {}, selectCalendarItem() {}, selectTaskItem() {}, selectHeadline() {} });
  const sparse = { ...model, signals: { ...model.signals, portfolio: null }, living: { recipe: null, photo: null } };
  const view = render(<Component model={sparse} interactions={interactions} motion={{ ...motion, ambientMotion: "static", weatherMotion: "static" }} />);
  expect(screen.getByRole("button", { name: "Open portfolio" })).toBeVisible();
  expect(view.container.querySelector(".today-photo-moment")).toBeNull();
  expect(view.container.querySelector(".wildheart-moments")).toBeNull();
  expect(view.container.querySelector(".today-composition")).toHaveAttribute("data-ambient-motion", "static");
  if (_name === "Wildheart") expect(view.container.querySelector("[data-ambient-art]")).toHaveAttribute("aria-hidden", "true");
});
