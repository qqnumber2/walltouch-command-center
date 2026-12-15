import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { defaultHomeWidgets } from "../../../shared/homeWidgets";
import type { VisualThemeId } from "../../../shared/themeContracts";
import { todayProofNow, todayProofSnapshot } from "../today/TodayProofFixture";
import { buildTodayViewModel } from "../today/TodayViewModel";
import { HomeWidgets } from "./HomeWidgets";
import { HomeThemedClock } from "./HomeThemedClock";
import { ConceptRuntimeContext } from "../today/compositions/concepts/ConceptRuntimeContext";

afterEach(cleanup);

const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
const api = {
  getHomeWidgets: async () => ({
    ...defaultHomeWidgets,
    customized: true,
    widgets: defaultHomeWidgets.widgets.map(widget => ({ ...widget, visible: widget.id === "clock" }))
  }),
  saveHomeWidgets: async (layout: typeof defaultHomeWidgets) => layout
};
const interactions = { openRoute: vi.fn(), selectCalendarItem: vi.fn(), selectTaskItem: vi.fn(), selectHeadline: vi.fn(), toggleTask: vi.fn() };

function home(visualTheme: VisualThemeId, hero = model.hero) {
  return <HomeWidgets api={api} visualTheme={visualTheme} model={{ ...model, hero }} snapshot={todayProofSnapshot} interactions={interactions}><div /></HomeWidgets>;
}

it.each([
  ["open-house", "gallery"], ["gallery-two", "gallery"], ["colorful", "editorial"],
  ["techno", "operations"], ["deep-space", "instrument"], ["deep-sea", "observatory"],
  ["fantasy", "vista"], ["nature", "sanctuary"], ["signal-lattice", "instrument"],
  ["bathysphere", "porthole"], ["moonlit-archive", "archive"], ["living-canopy", "canopy"],
  ["living-canopy-cinematic", "canopy"], ["aurora-falls-cinematic", "canopy"]
] as const)("keeps %s's authored clock treatment in a customized Home", async (theme, variant) => {
  render(home(theme));
  const clock = await screen.findByLabelText("Current date and time");
  expect(clock).toHaveClass(`today-module-${variant}`);
  expect(screen.getByRole("timer")).toHaveAccessibleName(`Current time, ${model.hero.time}`);
  expect(clock).toHaveTextContent(model.hero.date);
});

it.each(["voltage", "stillwater", "playhouse"] as const)("keeps %s's purpose clock form and model-local time in custom Home", theme => {
  const hero = { ...model.hero, time: "23:07", timeParts: [{ type: "hour", value: "23" }, { type: "literal", value: ":" }, { type: "minute", value: "07" }] as Intl.DateTimeFormatPart[], date: "Tuesday, September 15, 2026" };
  const view = render(<ConceptRuntimeContext.Provider value={{ now: new Date("2026-09-15T23:07:00Z"), snapshot: { ...todayProofSnapshot, today: { ...todayProofSnapshot.today, timeZone: "UTC" } } }}><HomeThemedClock hero={hero} visualTheme={theme} /></ConceptRuntimeContext.Provider>);
  expect(screen.getByRole("timer")).toHaveAccessibleName("Current time, 11:07 PM");
  expect(view.container.querySelector(`[data-purpose-clock="${theme}"]`)).not.toBeNull();
  expect(screen.getByLabelText("Current date and time")).toHaveTextContent(hero.date);
  expect(Boolean(view.container.querySelector(".purpose-analog"))).toBe(theme === "playhouse");
});

it.each(["voltage", "stillwater", "playhouse"] as const)("keeps %s's custom clock accurate with localized digits and day periods", theme => {
  const now = new Date("2026-09-16T00:20:00Z");
  for (const locale of ["zh-TW", "ar-EG"]) {
    const snapshot = { ...todayProofSnapshot, today: { ...todayProofSnapshot.today, locale, timeZone: "America/Los_Angeles" } };
    const hero = buildTodayViewModel({ now, snapshot }).hero;
    const view = render(<ConceptRuntimeContext.Provider value={{ now, snapshot }}><HomeThemedClock hero={hero} visualTheme={theme} /></ConceptRuntimeContext.Provider>);
    expect(screen.getByRole("timer")).toHaveAccessibleName("Current time, 5:20 PM");
    expect(screen.getByRole("timer")).toHaveAttribute("datetime", now.toISOString());
    expect(screen.getByLabelText("Current date and time")).toHaveTextContent(hero.date);
    if (theme === "playhouse") {
      const analog = view.container.querySelector<HTMLElement>(".purpose-analog")!;
      expect(analog.style.getPropertyValue("--hour-angle")).toBe("160deg");
      expect(analog.style.getPropertyValue("--minute-angle")).toBe("120deg");
    }
    view.unmount();
  }
});

it("keeps Bathysphere's porthole around the live clock when changing themes", async () => {
  const view = render(home("living-canopy"));
  await screen.findByRole("timer");
  const nextHero = {
    ...model.hero,
    time: "23:07",
    timeParts: [{ type: "hour", value: "23" }, { type: "literal", value: ":" }, { type: "minute", value: "07" }] as Intl.DateTimeFormatPart[],
    date: "Tuesday, September 15, 2026"
  };
  view.rerender(home("bathysphere", nextHero));
  const timer = screen.getByRole("timer", { name: "Current time, 23:07" });
  expect(timer.closest(".bathysphere-clock-porthole")).not.toBeNull();
  expect(timer).toHaveTextContent("23:07");
  expect(screen.getByLabelText("Current date and time")).toHaveTextContent("Tuesday, September 15, 2026");
  expect(screen.getByText("Bathysphere")).toBeVisible();
  expect(timer.querySelector(".today-clock-day-period")).toBeNull();
});
