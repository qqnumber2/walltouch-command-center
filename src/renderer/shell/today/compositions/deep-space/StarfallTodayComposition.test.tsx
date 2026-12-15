import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, vi } from "vitest";
import { createTodayInteractions } from "../../TodayInteractions";
import { todayMotionState } from "../../todayMotionState";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { StarfallTodayComposition } from "./StarfallTodayComposition";

const model = buildTodayViewModel({
  now: todayProofNow,
  snapshot: todayProofSnapshot,
  photoAssetOverride: "/fixtures/starfall-family-photo.webp"
});
const openRoute = vi.fn();
const selectCalendarItem = vi.fn();
const selectTaskItem = vi.fn();
const selectHeadline = vi.fn();
const toggleTask = vi.fn();
const interactions = createTodayInteractions({
  openRoute,
  selectCalendarItem,
  selectTaskItem,
  selectHeadline,
  toggleTask
});
const motion = todayMotionState({
  weather: todayProofSnapshot.today.weather?.category ?? null,
  spotify: { hasCurrentItem: true, playbackState: todayProofSnapshot.media.playbackState },
  refresh: "idle",
  reducedMotion: true
});
const driftingMotion = todayMotionState({
  weather: "clear",
  spotify: { hasCurrentItem: true, playbackState: "playing" },
  refresh: "idle"
});
const starfallCss = readFileSync(resolve(process.cwd(), "src/renderer/shell/today/compositions/deep-space/deep-space.css"), "utf8");

function withStarfallStyles(run: (stylesheet: HTMLStyleElement) => void): void {
  const stylesheet = document.createElement("style");
  stylesheet.textContent = starfallCss + readFileSync(resolve(process.cwd(), "src/renderer/shell/design/starfall-light-effects.css"), "utf8");
  document.head.append(stylesheet);
  try {
    run(stylesheet);
  } finally {
    stylesheet.remove();
  }
}

describe("Starfall Today composition", () => {
  beforeEach(() => vi.clearAllMocks());

  it("renders the complete cosmic-command anatomy with suppression-ready ambient layers", () => {
    render(<StarfallTodayComposition model={model} interactions={interactions} motion={motion} />);

    const command = screen.getByTestId("starfall-command");
    expect(command).toHaveAttribute("data-composition", "starfall-command");
    expect(command).toHaveAttribute("data-ambient-motion", "static");
    expect(screen.getByTestId("starfall-orbit-layer")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByTestId("starfall-status-rail")).toBeVisible();
    expect(screen.getByTestId("starfall-timeline")).toHaveClass("starfall-luminous-timeline");
    expect(screen.getByTestId("starfall-up-next")).toBeVisible();
    expect(screen.getByTestId("starfall-portfolio")).toBeVisible();
    const briefingBand = screen.getByTestId("starfall-briefing-band");
    expect(briefingBand).toContainElement(screen.getByTestId("starfall-briefing"));
    expect(briefingBand).toContainElement(screen.getByTestId("starfall-recipe"));
    expect(briefingBand).toContainElement(screen.getByTestId("starfall-photo"));
  });

  it.each([
    ["Reduced Motion", todayMotionState({
      weather: "storm",
      spotify: { hasCurrentItem: true, playbackState: "playing" },
      refresh: "complete",
      reducedMotion: true
    })],
    ["Safe Home", todayMotionState({
      weather: "storm",
      spotify: { hasCurrentItem: true, playbackState: "playing" },
      refresh: "complete",
      suppressed: true
    })],
    ["suspension", todayMotionState({
      weather: "clear",
      spotify: { hasCurrentItem: true, playbackState: "paused" },
      refresh: "idle",
      suppressed: true
    })],
    ["performance latch", todayMotionState({
      weather: "rain",
      spotify: { hasCurrentItem: true, playbackState: "stopped" },
      refresh: "complete",
      suppressed: true
    })]
  ] as const)("keeps the orbit static under %s suppression without reserving a compositor layer", (_reason, suppressedMotion) => {
    withStarfallStyles(() => {
      render(<StarfallTodayComposition model={model} interactions={interactions} motion={suppressedMotion} />);

      expect(screen.getByTestId("starfall-command")).toHaveAttribute("data-ambient-motion", "static");
      expect(getComputedStyle(screen.getByTestId("starfall-orbit-layer")).willChange).toBe("auto");
      expect(getComputedStyle(document.querySelector(".starfall-trail-a")!).animation).not.toContain("infinite");
    });
  });

  it("animates small lights while leaving the full orbital artwork static", () => {
    withStarfallStyles(() => {
      render(<StarfallTodayComposition model={model} interactions={interactions} motion={driftingMotion} />);

      expect(screen.getByTestId("starfall-command")).toHaveAttribute("data-ambient-motion", "drift");
      expect(getComputedStyle(screen.getByTestId("starfall-orbit-layer")).willChange).toBe("auto");
      expect(getComputedStyle(screen.getByTestId("starfall-orbit-layer")).animation).not.toContain("infinite");
      expect(getComputedStyle(document.querySelector(".starfall-trail-a")!).willChange).toBe("transform, opacity");
    });
  });

  it.each([
    ["Reduced Motion", "(prefers-reduced-motion: reduce)"],
    ["Forced Colors", "(forced-colors: active)"]
  ] as const)("lets the %s media cascade suppress the localized light effects", (mode, conditionText) => {
    withStarfallStyles((stylesheet) => {
      render(<StarfallTodayComposition model={model} interactions={interactions} motion={driftingMotion} />);
      const orbit = screen.getByTestId("starfall-orbit-layer");
      expect(getComputedStyle(orbit).willChange).toBe("auto");

      const mediaRules = Array.from(stylesheet.sheet?.cssRules ?? []).filter((rule): rule is CSSMediaRule =>
        rule instanceof CSSMediaRule && rule.conditionText === conditionText
      );
      expect(mediaRules.length).toBeGreaterThan(0);
      const activeMediaStyles = document.createElement("style");
      activeMediaStyles.textContent = mediaRules.flatMap((rule) => Array.from(rule.cssRules)).map((rule) => rule.cssText).join("\n");
      document.head.append(activeMediaStyles);
      try {
        expect(getComputedStyle(orbit).animation).toBe("none");
        expect(getComputedStyle(orbit).transform).toBe("none");
        expect(getComputedStyle(orbit).willChange).toBe("auto");
        if (mode === "Reduced Motion") {
          expect(getComputedStyle(document.querySelector(".starfall-trail-a")!).animation).toBe("none");
          expect(getComputedStyle(document.querySelector(".starfall-trail-a")!).willChange).toBe("auto");
        } else {
          expect(getComputedStyle(document.querySelector(".starfall-light-effects")!).display).toBe("none");
        }
      } finally {
        activeMediaStyles.remove();
      }
    });
  });

  it("keeps the lower command modules in one continuous stacked briefing band", () => {
    withStarfallStyles(() => {
      render(<StarfallTodayComposition model={model} interactions={interactions} motion={motion} />);

      const band = screen.getByTestId("starfall-briefing-band");
      expect(Array.from(band.children)).toEqual([
        screen.getByTestId("starfall-briefing"),
        screen.getByTestId("starfall-recipe"),
        screen.getByTestId("starfall-photo")
      ]);
      expect(getComputedStyle(band).gridTemplateColumns).toBe("1fr");
      expect(getComputedStyle(band).gap).toBe("0px");
      expect(getComputedStyle(band).borderTopWidth).toBe("1px");
      for (const row of Array.from(band.children)) {
        expect(getComputedStyle(row).borderRadius).toBe("0px");
      }
    });
  });

  it("keeps dense, task, and status actions at least 12px apart with 72px targets", () => {
    withStarfallStyles(() => {
      render(<StarfallTodayComposition model={model} interactions={interactions} motion={motion} />);

      const timeline = screen.getByTestId("starfall-timeline");
      const upNext = screen.getByTestId("starfall-up-next");
      const statusRail = screen.getByTestId("starfall-status-rail");
      const denseRows = screen.getByTestId("starfall-command").querySelectorAll<HTMLElement>(".today-dense-rows");
      expect(denseRows.length).toBeGreaterThanOrEqual(3);
      for (const rows of denseRows) {
        expect(getComputedStyle(rows).gap).toBe("12px");
      }
      expect(getComputedStyle(statusRail).gap).toBe("12px");
      for (const task of within(upNext).getAllByRole("article")) {
        expect(getComputedStyle(task).columnGap).toBe("12px");
      }
      for (const action of [
        ...timeline.querySelectorAll<HTMLElement>(".today-dense-action"),
        ...upNext.querySelectorAll<HTMLElement>(".today-dense-action"),
        ...upNext.querySelectorAll<HTMLElement>(".today-task-toggle"),
        ...statusRail.querySelectorAll<HTMLElement>(".today-house-action")
      ]) {
        expect(getComputedStyle(action).minHeight).toBe("72px");
      }
      for (const toggle of upNext.querySelectorAll<HTMLElement>(".today-task-toggle")) {
        expect(getComputedStyle(toggle).minWidth).toBe("72px");
      }
    });
  });

  it("routes the command rails to their semantic destinations", () => {
    render(<StarfallTodayComposition model={model} interactions={interactions} motion={motion} />);

    fireEvent.click(within(screen.getByTestId("starfall-status-rail")).getByRole("button", { name: `Open ${model.quickControls.items[0]?.title}` }));
    fireEvent.click(within(screen.getByTestId("starfall-portfolio")).getByRole("button", { name: "Open portfolio" }));
    fireEvent.click(within(screen.getByTestId("starfall-recipe")).getByRole("button", { name: `Open recipe ${model.living.recipe?.title}` }));
    fireEvent.click(within(screen.getByTestId("starfall-photo")).getByRole("button", { name: `Open photo ${model.living.photo?.title}` }));

    expect(openRoute.mock.calls).toEqual([["home-control"], ["robinhood"], ["recipes"], ["photos"]]);
  });

  it("routes timeline, task, and briefing rows through their item callbacks", () => {
    render(<StarfallTodayComposition model={model} interactions={interactions} motion={motion} />);

    const calendarItem = model.schedule.entries[0]!;
    const taskItem = model.tasks.entries[0]!;
    const headline = model.signals.headlines[0]!;
    fireEvent.click(within(screen.getByTestId("starfall-timeline")).getByRole("button", { name: `Open calendar item ${calendarItem.title}` }));
    fireEvent.click(within(screen.getByTestId("starfall-up-next")).getByRole("button", { name: `Open task ${taskItem.title}` }));
    fireEvent.click(within(screen.getByTestId("starfall-up-next")).getByRole("button", { name: `Mark ${taskItem.title} ${taskItem.completed ? "incomplete" : "complete"}` }));
    fireEvent.click(within(screen.getByTestId("starfall-briefing")).getByRole("button", { name: `Open headline ${headline.title}` }));

    expect(selectCalendarItem).toHaveBeenCalledWith(calendarItem.id);
    expect(selectTaskItem).toHaveBeenCalledWith(taskItem.id);
    expect(toggleTask).toHaveBeenCalledWith(taskItem.id);
    expect(selectHeadline).toHaveBeenCalledWith(headline.id);
  });

  it("removes the household briefing band when none of its content is available", () => {
    render(<StarfallTodayComposition model={{ ...model, signals: { ...model.signals, headlines: [] }, living: { recipe: null, photo: null } }} interactions={interactions} motion={motion} />);
    expect(screen.queryByTestId("starfall-briefing-band")).not.toBeInTheDocument();
    expect(screen.getByTestId("starfall-timeline")).toBeVisible();
    expect(screen.getByTestId("starfall-portfolio")).toBeVisible();
  });

  it("keeps a recipe-only band without an empty news heading", () => {
    render(<StarfallTodayComposition model={{ ...model, signals: { ...model.signals, headlines: [] }, living: { ...model.living, photo: null } }} interactions={interactions} motion={motion} />);
    const band = screen.getByTestId("starfall-briefing-band");
    expect(band).toContainElement(screen.getByTestId("starfall-recipe"));
    expect(within(band).queryByRole("heading", { name: "Briefing" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("starfall-photo")).not.toBeInTheDocument();
  });
});
