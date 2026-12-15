import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ReactElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { TodaySnapshot } from "../../../shared/contracts";
import { visualThemeIds } from "../../../shared/themeContracts";
import { TodayCanvas } from "../today/TodayCanvas";
import { todayProofSnapshot } from "../today/TodayProofFixture";
import { layoutForTheme } from "./themeLayoutDefinitions";

const live = { state: "live" as const, updatedAt: "2026-09-01T15:55:00.000Z" };
const today: TodaySnapshot = {
  generatedAt: "2026-09-01T16:00:00.000Z", locale: "en-US", timeZone: "America/Los_Angeles",
  weather: { category: "clear", locationLabel: "Pasadena, CA", temperatureF: 72, apparentTemperatureF: 72, weatherCode: 0, highF: 78, lowF: 61, updatedAt: live.updatedAt!, expiresAt: "2026-09-01T16:55:00.000Z", stale: false },
  calendar: [{ id: "event-one", title: "Design review", startAt: "2026-09-01T17:00:00.000Z", endAt: "2026-09-01T18:00:00.000Z", allDay: false, location: "Studio" }],
  tasks: [], reminders: [], headlines: [],
  portfolio: { value: 125430.55, change: 825.4, changePercent: 0.66, currency: "USD", asOf: live.updatedAt! },
  photo: null, recipe: null,
  household: { summary: "Household is settled", peopleHome: 2, lightsOn: 4 }
};
function canvas(visualTheme: (typeof visualThemeIds)[number], data: TodaySnapshot = today): ReactElement {
  return createElement(TodayCanvas, {
    visualTheme,
    now: new Date("2026-09-01T16:00:00.000Z"),
    snapshot: { ...todayProofSnapshot, today: data, settings: { ...todayProofSnapshot.settings, visualTheme } },
    onNavigate: vi.fn(),
    onSelectHeadline: vi.fn()
  });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Today translucency contracts", () => {
  test.each(visualThemeIds)("renders %s from the validated layout and material definition", (visualTheme) => {
    const definition = layoutForTheme(visualTheme);
    render(canvas(visualTheme));
    const root = screen.getByRole("region", { name: "Portrait Home" });
    expect(root).toHaveAttribute("data-today-layout", definition.today.kind);
    expect(root).toHaveAttribute("data-today-layout-maturity", definition.today.maturity);
    expect(root).toHaveAttribute("data-today-edge", definition.material.edge);
    expect(root).toHaveAttribute("data-today-material", "translucent");
    expect(root).toHaveStyle({
      "--wt-today-surface-alpha": String(definition.material.surfaceAlpha),
      "--wt-today-reading-alpha": String(definition.material.readingAlpha),
      "--wt-today-display-family": definition.typography.displayFamily,
      "--wt-today-clock-weight": String(definition.typography.clockWeight),
      "--wt-today-heading-tracking": `${definition.typography.headingTrackingEm}em`
    });
  });

  test("emits exactly four stable semantic region hooks in reading order", () => {
    render(canvas("open-house"));
    expect(screen.getAllByTestId("today-region").map((region) => region.getAttribute("data-today-region"))).toEqual([
      "hero", "now-next", "signals", "living"
    ]);
  });

  test("switches bounded Today regions to structural system materials in Forced Colors", () => {
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    render(canvas("deep-space"));
    expect(screen.getByRole("region", { name: "Portrait Home" })).toHaveAttribute("data-today-material", "system");
    for (const region of screen.getAllByTestId("today-region")) expect(region).toHaveAttribute("data-today-surface", "bounded");
  });

  test("renders information graphics only from real values and retains text equivalents", () => {
    const view = render(canvas("colorful"));
    expect(screen.getByTestId("forecast-range-graphic")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("High 78° · Low 61°")).toBeVisible();
    expect(screen.getByRole("img", { name: "Portfolio up 0.66 percent" })).toHaveAttribute("data-direction", "up");
    expect(screen.getByText("+$825.40 (+0.66%)")).toBeVisible();
    expect(screen.getByTestId("freshness-dot")).toHaveAttribute("data-freshness", "live");
    expect(screen.getAllByText(/Live/).length).toBeGreaterThan(0);

    view.rerender(canvas("colorful", { ...today, weather: null, portfolio: null }));
    expect(screen.queryByTestId("forecast-range-graphic")).not.toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /Portfolio (up|down|flat)/ })).not.toBeInTheDocument();
  });
});
