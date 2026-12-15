import { render, cleanup } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach } from "vitest";
import { createTodayInteractions } from "../TodayInteractions";
import { buildTodayViewModel } from "../TodayViewModel";
import { todayProofNow, todayProofSnapshot } from "../TodayProofFixture";
import { todayMotionState } from "../todayMotionState";
import { GalleryTodayComposition } from "./open-house/GalleryTodayComposition";
import { PrismTodayComposition } from "./colorful/PrismTodayComposition";
import { StarfallTodayComposition } from "./deep-space/StarfallTodayComposition";

const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
const interactions = createTodayInteractions({ openRoute() {}, selectCalendarItem() {}, selectTaskItem() {}, selectHeadline() {}, toggleTask() {} });
const input = { weather: null, spotify: { hasCurrentItem: false, playbackState: "stopped" as const }, refresh: "idle" as const };
let stylesheet: HTMLStyleElement;

beforeEach(() => {
  stylesheet = document.createElement("style");
  stylesheet.textContent = ["today-shared.css", "compositions/open-house/open-house.css", "compositions/colorful/colorful.css", "compositions/deep-space/deep-space.css", "../design/starfall-light-effects.css", "../design/prism-light-effects.css"]
    .map((file) => readFileSync(resolve(process.cwd(), "src/renderer/shell/today", file), "utf8")).join("\n");
  document.head.append(stylesheet);
});
afterEach(() => { cleanup(); stylesheet.remove(); });

it.each([
  ["Gallery", GalleryTodayComposition, ".gallery-daylight-layer"],
  ["Prism", PrismTodayComposition, ".prism-light-violet"],
  ["Starfall", StarfallTodayComposition, ".starfall-trail-a"]
] as const)("%s keeps ambient motion visible inside its artwork even without weather or music", (_name, Component, selector) => {
  const view = render(<Component model={model} interactions={interactions} motion={todayMotionState(input)} />);
  const layer = view.container.querySelector(selector);
  expect(layer).not.toBeNull();
  const style = getComputedStyle(layer!);
  expect(style.animation).toContain("infinite");
  expect(style.position).toBe("absolute");
  expect(style.pointerEvents).toBe("none");
  expect(layer!.closest('[aria-hidden="true"]')).not.toBeNull();
  for (const constraint of [{ reducedMotion: true }, { suppressed: true }]) {
    view.rerender(<Component model={model} interactions={interactions} motion={todayMotionState({ ...input, ...constraint })} />);
    expect(getComputedStyle(layer!).animation).not.toContain("infinite");
  }
});

it.each([
  ["clear", "Clear", "sun", true],
  ["partly-cloudy", "Partly cloudy", "cloud", true],
  ["cloudy", "Cloudy", "cloud", true],
  ["fog", "Fog", "fog", true],
  ["rain", "Rain", "rain", true],
  ["snow", "Snow", "snow", true],
  ["storm", "Storm", "bolt", true],
  ["clear", "Clear", "moon", false]
] as const)("animates %s artwork without moving its reading position, and honors motion suppression", (weather, label, part, isDay) => {
  const weatherModel = { ...model, hero: { ...model.hero, weatherLabel: label, weatherIsDay: isDay } };
  const view = render(<PrismTodayComposition model={weatherModel} interactions={interactions} motion={todayMotionState({ ...input, weather })} />);
  const artwork = view.container.querySelector(`[data-weather-part="${part}"]`);
  expect(artwork).not.toBeNull();
  expect(getComputedStyle(artwork!).animation).toContain("infinite");
  expect(getComputedStyle(view.container.querySelector(".today-weather-condition svg")!).animation).not.toContain("infinite");
  for (const constraint of [{ suppressed: true }, { reducedMotion: true }]) {
    view.rerender(<PrismTodayComposition model={weatherModel} interactions={interactions} motion={todayMotionState({ ...input, weather, ...constraint })} />);
    for (const node of view.container.querySelectorAll("[data-weather-part]")) {
      expect(getComputedStyle(node).animation).not.toContain("infinite");
    }
  }
});
