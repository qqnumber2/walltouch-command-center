import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, vi } from "vitest";
import { createTodayInteractions } from "../../TodayInteractions";
import { todayMotionState } from "../../todayMotionState";
import { todayProofNow, todayProofSnapshot } from "../../TodayProofFixture";
import { buildTodayViewModel } from "../../TodayViewModel";
import { PrismTodayComposition } from "./PrismTodayComposition";

const model = buildTodayViewModel({
  now: todayProofNow,
  snapshot: todayProofSnapshot,
  photoAssetOverride: "/fixtures/prism-family-photo.webp"
});
const openRoute = vi.fn();
const interactions = createTodayInteractions({
  openRoute,
  selectCalendarItem: vi.fn(),
  selectTaskItem: vi.fn(),
  selectHeadline: vi.fn(),
  toggleTask: vi.fn()
});
const motion = todayMotionState({
  weather: todayProofSnapshot.today.weather?.category ?? null,
  spotify: { hasCurrentItem: true, playbackState: todayProofSnapshot.media.playbackState },
  refresh: "idle",
  reducedMotion: true
});
const prismCss = readFileSync(resolve(process.cwd(), "src/renderer/shell/today/compositions/colorful/colorful.css"), "utf8");

function withPrismStyles(run: () => void): void {
  const stylesheet = document.createElement("style");
  stylesheet.textContent = prismCss;
  document.head.append(stylesheet);
  try {
    run();
  } finally {
    stylesheet.remove();
  }
}

describe("Prism Today composition", () => {
  it("shows a real month beside the agenda with one whole-calendar action", () => {
    render(<PrismTodayComposition model={model} interactions={interactions} motion={motion} />);
    const calendar = screen.getByTestId("prism-calendar");
    const month = within(calendar).getByRole("button", { name: "Open calendar, August 2026" });
    expect(month).toHaveTextContent("August 2026");
    expect(month.querySelectorAll("time")).toHaveLength(42);
    expect(month.querySelector('time[aria-current="date"]')).toHaveAttribute("datetime", "2026-08-31");
    expect(month.querySelector('time[aria-current="date"]')).toHaveTextContent("31");
    expect(within(calendar).getByRole("button", { name: "Open calendar item Morning design review" })).toBeVisible();
    fireEvent.click(month.querySelector('time[aria-current="date"]')!);
    expect(openRoute).toHaveBeenCalledExactlyOnceWith("calendar");
  });

  it("stops its small light effects when ambient motion is disabled", () => {
    const view = render(<PrismTodayComposition model={model} interactions={interactions} motion={{ ...motion, ambientMotion: "drift" }} />);
    expect(view.container.querySelector('.prism-light-effects')).toHaveAttribute("data-light-motion", "animated");
    view.rerender(<PrismTodayComposition model={model} interactions={interactions} motion={motion} />);
    expect(view.container.querySelector('.prism-light-effects')).toHaveAttribute("data-light-motion", "still");
  });
  it("does not label an upcoming appointment as happening Now", () => {
    render(<PrismTodayComposition model={model} interactions={interactions} motion={motion} />);
    const horizon = screen.getByTestId("prism-now-next-later");
    const cells = within(horizon).getAllByRole("article");
    expect(within(cells[0]!).queryByRole("button")).not.toBeInTheDocument();
    expect(cells[0]).toHaveTextContent("No item scheduled");
    expect(cells[1]).toHaveTextContent("Morning design review");
    expect(cells[2]).toHaveTextContent("Water the garden");
  });
  beforeEach(() => vi.clearAllMocks());

  it("keeps the editorial daybook anatomy intact", () => {
    render(<PrismTodayComposition model={model} interactions={interactions} motion={motion} />);

    expect(screen.getByTestId("prism-daybook")).toHaveAttribute("data-composition", "prism-daybook");
    expect(screen.getByTestId("prism-now-next-later").children).toHaveLength(3);
    const body = screen.getByTestId("prism-daybook-body");
    expect(body).toContainElement(screen.getByTestId("prism-calendar"));
    expect(body).toContainElement(screen.getByTestId("prism-tasks"));
    expect(body).toContainElement(screen.getByTestId("prism-news-brief"));
    expect(body).toContainElement(screen.getByTestId("prism-recipe"));
    expect(screen.getByTestId("prism-investments")).toBeVisible();
    expect(screen.getByTestId("prism-photo-filmstrip")).toBeVisible();
    expect(screen.getByTestId("prism-house-cells")).toBeVisible();
  });

  it("keeps the house controls in flow above the reserved dock-safe padding", () => {
    withPrismStyles(() => {
      render(<PrismTodayComposition model={model} interactions={interactions} motion={motion} />);

      const daybook = screen.getByTestId("prism-daybook");
      const houseStrip = screen.getByTestId("prism-house-cells");
      expect(daybook.lastElementChild).toBe(houseStrip);
      expect(getComputedStyle(daybook).paddingBottom).toBe("var(--prism-dock-safe)");
      expect(getComputedStyle(houseStrip).position).toBe("static");
    });
  });

  it("does not reserve stretched empty grid tracks for missing portfolio and photos", () => {
    withPrismStyles(() => {
      render(<PrismTodayComposition model={{ ...model, signals: { ...model.signals, portfolio: null }, living: { ...model.living, photo: null } }} interactions={interactions} motion={motion} />);
      const style = getComputedStyle(screen.getByTestId("prism-daybook"));
      expect(style.alignContent).toBe("start");
      expect(style.gridTemplateRows).not.toContain("fr");
    });
  });

  it("renders the live photo as multiple visible filmstrip frames behind one accessible action", () => {
    withPrismStyles(() => {
      render(<PrismTodayComposition model={model} interactions={interactions} motion={motion} />);

      const filmstrip = screen.getByTestId("prism-photo-filmstrip");
      const frames = within(filmstrip).getAllByTestId("prism-photo-frame");
      const cropPositions = new Set<string>();
      expect(frames).toHaveLength(4);
      for (const frame of frames) {
        expect(frame).toBeVisible();
        expect(getComputedStyle(frame).overflow).toBe("hidden");
        const image = frame.querySelector("img");
        expect(image).toHaveAttribute("src", "/fixtures/prism-family-photo.webp");
        cropPositions.add(getComputedStyle(image!).objectPosition);
      }
      expect(cropPositions.size).toBe(4);
      expect(within(filmstrip).getAllByRole("button", { name: `Open Photos for ${model.living.photo?.title}` })).toHaveLength(1);
    });
  });

  it("routes living, portfolio, photo, and house actions to their semantic destinations", () => {
    render(<PrismTodayComposition model={model} interactions={interactions} motion={motion} />);

    fireEvent.click(within(screen.getByTestId("prism-recipe")).getByRole("button", { name: `Open recipe ${model.living.recipe?.title}` }));
    fireEvent.click(within(screen.getByTestId("prism-investments")).getByRole("button", { name: "Open portfolio" }));
    fireEvent.click(within(screen.getByTestId("prism-photo-filmstrip")).getByRole("button", { name: `Open Photos for ${model.living.photo?.title}` }));
    fireEvent.click(within(screen.getByTestId("prism-house-cells")).getByRole("button", { name: `Open ${model.quickControls.items[0]?.title}` }));

    expect(openRoute.mock.calls).toEqual([["recipes"], ["robinhood"], ["photos"], ["home-control"]]);
  });

  it("keeps three compact horizon cells and exposes recovery when the calendar is empty", () => {
    const emptyModel = buildTodayViewModel({
      now: todayProofNow,
      snapshot: {
        ...todayProofSnapshot,
        today: { ...todayProofSnapshot.today, calendar: [], reminders: [] },
        connections: {
          ...todayProofSnapshot.connections,
          calendar: { state: "disconnected", updatedAt: null }
        }
      }
    });
    render(<PrismTodayComposition model={emptyModel} interactions={interactions} motion={motion} />);

    const horizon = screen.getByTestId("prism-now-next-later");
    expect(horizon.children).toHaveLength(3);
    expect(within(horizon).getAllByText("No item scheduled")).toHaveLength(3);
    expect(within(horizon).getByText("Calendar not connected")).toBeVisible();
    fireEvent.click(within(horizon).getByRole("button", { name: "Open Settings" }));
    expect(openRoute).toHaveBeenCalledWith("settings");
  });
});
