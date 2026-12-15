import { fireEvent, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { vi } from "vitest";
import { createTodayInteractions } from "../TodayInteractions";
import { todayProofNow, todayProofSnapshot } from "../TodayProofFixture";
import { buildPortfolioView, buildTodayViewModel } from "../TodayViewModel";
import {
  AgendaList,
  BriefingPanel,
  CompactStateLine,
  HeroClock,
  HouseStatusStrip,
  PhotoMoment,
  PortfolioPanel,
  RecipeMoment,
  TaskList,
  WeatherScene
} from "./TodayModules";

const model = buildTodayViewModel({
  now: todayProofNow,
  snapshot: todayProofSnapshot,
  photoAssetOverride: "/fixtures/family.webp"
});
const sharedCss = readFileSync(resolve(process.cwd(), "src/renderer/shell/today/today-shared.css"), "utf8")
  .replace(/^@import[^;]+;\s*/, "");
const colorfulCss = readFileSync(resolve(process.cwd(), "src/renderer/shell/today/compositions/colorful/colorful.css"), "utf8");
const openHouseCss = readFileSync(resolve(process.cwd(), "src/renderer/shell/today/compositions/open-house/open-house.css"), "utf8");

function interactionSpies() {
  const spies = {
    openRoute: vi.fn(),
    selectCalendarItem: vi.fn(),
    selectTaskItem: vi.fn(),
    selectHeadline: vi.fn(),
    toggleTask: vi.fn()
  };
  return { spies, interactions: createTodayInteractions(spies) };
}

describe("shared Today modules", () => {
  it.each(["Clear", "Partly cloudy"])("shows a moon for %s at night without changing daily forecast artwork", (weatherLabel) => {
    const hero = { ...model.hero, weatherLabel, weatherIsDay: false, forecast: [
      { date: "2026-09-11", dayLabel: "Fri", weatherLabel: "Clear", rangeLabel: "77° / 59°", precipitationLabel: null }
    ] };
    const view = render(<WeatherScene hero={hero} variant="gallery" onChooseLocation={vi.fn()} />);
    const current = screen.getByRole("img", { name: `${weatherLabel} weather at night` });
    expect(current.querySelector('[data-weather-part="moon"]')).not.toBeNull();
    expect(current.querySelector('[data-weather-part="sun"]')).toBeNull();
    expect(Boolean(current.querySelector('[data-weather-part="cloud"]'))).toBe(weatherLabel === "Partly cloudy");
    expect(within(screen.getByRole("list", { name: "Upcoming weather forecast" })).getByRole("img", { name: "Clear" }).querySelector('[data-weather-part="sun"]')).not.toBeNull();
    view.rerender(<WeatherScene hero={{ ...hero, weatherIsDay: true }} variant="gallery" onChooseLocation={vi.fn()} />);
    const daytime = screen.getByRole("img", { name: `${weatherLabel} weather` });
    expect(daytime.querySelector('[data-weather-part="sun"]')).not.toBeNull();
    expect(daytime.querySelector('[data-weather-part="moon"]')).toBeNull();
  });
  it("shows future days with condition artwork, high/low and a real zero rain chance", () => {
    const hero = { ...model.hero, forecast: [
      { date: "2026-09-11", dayLabel: "Fri", weatherLabel: "Rain", rangeLabel: "77° / 59°", precipitationLabel: "70% rain" },
      { date: "2026-09-12", dayLabel: "Sat", weatherLabel: "Clear", rangeLabel: "80° / 60°", precipitationLabel: "0% rain" },
      { date: "2026-09-13", dayLabel: "Sun", weatherLabel: "Cloudy", rangeLabel: "78° / 61°", precipitationLabel: null }
    ] };
    const view = render(<WeatherScene hero={hero} variant="gallery" onChooseLocation={vi.fn()} />);
    const forecast = screen.getByRole("list", { name: "Upcoming weather forecast" });
    expect(within(forecast).getAllByRole("listitem")).toHaveLength(3);
    expect(within(forecast).getByText("Fri")).toHaveAttribute("datetime", "2026-09-11");
    expect(within(forecast).getByRole("img", { name: "Rain" })).toBeVisible();
    expect(within(forecast).getByText("77° / 59°")).toBeVisible();
    expect(within(forecast).getByText("0% rain")).toBeVisible();
    expect(within(forecast).getAllByText(/rain$/)).toHaveLength(2);
    view.rerender(<WeatherScene hero={{ ...hero, forecast: [] }} variant="gallery" onChooseLocation={vi.fn()} />);
    expect(screen.queryByRole("list", { name: "Upcoming weather forecast" })).not.toBeInTheDocument();
  });
  it("reduces a setup state to safe local copy and one compact Settings action", () => {
    const onAction = vi.fn();
    render(<CompactStateLine state={{ tone: "attention", label: "Calendar not connected", ageLabel: null, action: "settings" }} onAction={onAction} />);

    expect(screen.getByText("Calendar not connected")).toBeVisible();
    const action = screen.getByRole("button", { name: "Open Settings" });
    expect(action).toHaveClass("today-compact-action");
    expect(screen.queryByText(/token_invalid|provider/i)).not.toBeInTheDocument();
    fireEvent.click(action);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("keeps the hero clock as a live time value with variant chrome", () => {
    render(<HeroClock hero={model.hero} variant="editorial" testId="hero-clock" className="prism-hero-clock" />);

    const clock = screen.getByTestId("hero-clock");
    expect(clock).toHaveAttribute("data-module-variant", "editorial");
    expect(clock).toHaveClass("prism-hero-clock");
    expect(within(clock).getByRole("timer", { name: `Current time, ${model.hero.time}` })).toHaveTextContent(model.hero.time);
    expect(within(clock).getByText(model.hero.date)).toBeVisible();
  });

  it.each([
    ["en-US", "2026-09-01T00:05:00Z", "12:05 AM", "AM"],
    ["en-US", "2026-09-01T12:05:00Z", "12:05 PM", "PM"],
    ["en-GB", "2026-09-01T19:05:00Z", "19:05", null],
    ["zh-TW", "2026-09-01T19:05:00Z", "下午7:05", "下午"]
  ])("keeps %s time readable with a separately styled day period at %s", (locale, instant, label, dayPeriod) => {
    const clockModel = buildTodayViewModel({ now: new Date(instant), snapshot: {
      ...todayProofSnapshot, today: { ...todayProofSnapshot.today, locale, timeZone: "UTC" }
    } });
    render(<HeroClock hero={clockModel.hero} variant="gallery" />);
    const timer = screen.getByRole("timer", { name: `Current time, ${label}` });
    expect(timer).toHaveTextContent(label);
    const marker = timer.querySelector(".today-clock-day-period");
    if (dayPeriod) expect(marker).toHaveTextContent(dayPeriod);
    else expect(marker).toBeNull();
  });

  it("identifies cached weather and hides that notice after a fresh update", () => {
    const cachedModel = buildTodayViewModel({ now: new Date("2026-08-31T18:00:00Z"), snapshot: todayProofSnapshot });
    const view = render(<WeatherScene hero={cachedModel.hero} variant="gallery" onChooseLocation={vi.fn()} />);
    expect(screen.getByRole("region", { name: "Cached weather" })).toHaveTextContent("72°");
    expect(screen.getByText("Cached · Aug 31, 11:55 AM")).toBeVisible();
    view.rerender(<WeatherScene hero={model.hero} variant="gallery" onChooseLocation={vi.fn()} />);
    expect(screen.queryByText(/Cached ·/)).not.toBeInTheDocument();
  });

  it("uses an accessible weather condition and a compact unavailable action", () => {
    const onChooseLocation = vi.fn();
    const view = render(<WeatherScene hero={model.hero} variant="illustrated" onChooseLocation={onChooseLocation} />);

    expect(screen.getByRole("img", { name: new RegExp(`${model.hero.weatherLabel} weather`, "i") })).toBeVisible();
    expect(screen.getByText(model.hero.temperatureLabel ?? "")).toBeVisible();

    view.rerender(<WeatherScene
      hero={{ ...model.hero, weatherLabel: "Weather unavailable", temperatureLabel: null, rangeLabel: null, location: null }}
      variant="illustrated"
      onChooseLocation={onChooseLocation}
    />);
    expect(screen.getByText("Weather unavailable")).toBeVisible();
    expect(screen.queryByText(/no forecast is available/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Choose location" }));
    expect(onChooseLocation).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["Clear", ["sun"], ["cloud", "rain", "snow", "bolt", "fog"]],
    ["Partly cloudy", ["sun", "cloud"], ["rain", "snow", "bolt", "fog"]],
    ["Cloudy", ["cloud"], ["sun", "rain", "snow", "bolt", "fog"]],
    ["Rain", ["cloud", "rain"], ["sun", "snow", "bolt", "fog"]],
    ["Snow", ["cloud", "snow"], ["sun", "rain", "bolt", "fog"]],
    ["Storm", ["cloud", "bolt"], ["sun", "snow", "fog"]],
    ["Fog", ["cloud", "fog"], ["sun", "rain", "snow", "bolt"]]
  ] as const)("illustrates %s without implying a different weather condition", (label, present, absent) => {
    render(<WeatherScene hero={{ ...model.hero, weatherLabel: label }} variant="illustrated" onChooseLocation={() => {}} />);
    const symbol = screen.getByRole("img", { name: `${label} weather` });
    for (const part of present) expect(symbol.querySelector(`[data-weather-part="${part}"]`)).not.toBeNull();
    for (const part of absent) expect(symbol.querySelector(`[data-weather-part="${part}"]`)).toBeNull();
    expect(symbol.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(symbol.querySelector("svg")).toHaveAttribute("focusable", "false");
  });

  it("keeps unknown conditions neutral and gradients isolated between simultaneous weather scenes", () => {
    const view = render(<>
      <WeatherScene hero={{ ...model.hero, weatherLabel: "Clear" }} variant="gallery" onChooseLocation={() => {}} />
      <WeatherScene hero={{ ...model.hero, weatherLabel: "Partly cloudy" }} variant="illustrated" onChooseLocation={() => {}} />
      <WeatherScene hero={{ ...model.hero, weatherLabel: "Unknown" }} variant="instrument" onChooseLocation={() => {}} />
    </>);
    const unknown = screen.getByRole("img", { name: "Unknown weather" });
    expect(unknown.querySelector('[data-weather-part="sun"]')).toBeNull();
    expect(unknown.querySelector('[data-weather-part="unknown"]')).not.toBeNull();
    const ids = [...view.container.querySelectorAll("svg [id]")].map(node => node.id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    for (const svg of view.container.querySelectorAll("svg")) {
      for (const node of svg.querySelectorAll('[fill^="url("]')) {
        const id = node.getAttribute("fill")!.slice(5, -1);
        expect([...svg.querySelectorAll("[id]")].some(definition => definition.id === id)).toBe(true);
      }
    }
  });

  it("exposes dense agenda, task, briefing, and house rows through native actions", () => {
    const { spies, interactions } = interactionSpies();
    render(<>
      <AgendaList schedule={model.schedule} interactions={interactions} variant="timeline" />
      <TaskList tasks={model.tasks} interactions={interactions} variant="up-next" />
      <BriefingPanel headlines={model.signals.headlines} interactions={interactions} variant="ruled" />
      <HouseStatusStrip items={model.quickControls.items} onOpen={() => spies.openRoute("home-control")} variant="cells" />
    </>);

    fireEvent.click(screen.getByRole("button", { name: `Open calendar item ${model.schedule.entries[0].title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Open task ${model.tasks.entries[0].title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Mark ${model.tasks.entries[0].title} complete` }));
    fireEvent.click(screen.getByRole("button", { name: `Open headline ${model.signals.headlines[0].title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Open ${model.quickControls.items[0].title}` }));

    expect(spies.selectCalendarItem).toHaveBeenCalledWith(model.schedule.entries[0].id);
    expect(spies.selectTaskItem).toHaveBeenCalledWith(model.tasks.entries[0].id);
    expect(spies.toggleTask).toHaveBeenCalledWith(model.tasks.entries[0].id);
    expect(spies.selectHeadline).toHaveBeenCalledWith(model.signals.headlines[0].id);
    expect(spies.openRoute).toHaveBeenCalledWith("home-control");
    for (const action of screen.getAllByRole("button")) {
      expect(action).toHaveStyle({ minHeight: "72px", minWidth: "72px" });
    }
  });

  it("opens native tools from widget headings and unused card surfaces", () => {
    const { spies, interactions } = interactionSpies();
    render(<>
      <AgendaList schedule={model.schedule} interactions={interactions} variant="timeline" testId="open-agenda" />
      <TaskList tasks={model.tasks} interactions={interactions} variant="up-next" testId="open-tasks" />
      <BriefingPanel headlines={model.signals.headlines} interactions={interactions} variant="ruled" testId="open-news" />
      <RecipeMoment recipe={model.living.recipe} interactions={interactions} variant="ruled" testId="open-recipes" />
      <HouseStatusStrip items={model.quickControls.items} onOpen={() => undefined} onOpenModule={() => spies.openRoute("home-control")} variant="cells" testId="open-house" />
    </>);

    fireEvent.click(within(screen.getByTestId("open-agenda")).getByRole("button", { name: "Open Calendar" }));
    fireEvent.click(within(screen.getByTestId("open-tasks")).getByRole("button", { name: "Open Tasks" }));
    fireEvent.click(within(screen.getByTestId("open-news")).getByRole("button", { name: "Open News" }));
    fireEvent.click(within(screen.getByTestId("open-recipes")).getByRole("button", { name: "Open Recipes" }));
    const houseSurface = within(screen.getByTestId("open-house")).getByRole("button", { name: "Open Home controls widget" });
    expect(houseSurface).not.toHaveAttribute("tabindex", "-1");
    fireEvent.click(houseSurface);

    expect(spies.openRoute.mock.calls).toEqual([
      ["calendar"], ["tasks"], ["news"], ["recipes"], ["home-control"]
    ]);
  });

  it("reserves the full touch target for a heading action above its rows", () => {
    const { interactions } = interactionSpies();
    const stylesheet = document.createElement("style");
    stylesheet.textContent = sharedCss;
    document.head.append(stylesheet);
    try {
      render(<AgendaList schedule={model.schedule} interactions={interactions} variant="timeline" testId="touch-agenda" />);
      const widget = screen.getByTestId("touch-agenda");
      const heading = within(widget).getByRole("heading", { name: "Agenda" });
      const action = within(widget).getByRole("button", { name: "Open Calendar" });

      expect(Number.parseFloat(getComputedStyle(heading).minHeight)).toBeGreaterThanOrEqual(72);
      expect(getComputedStyle(action).position).toBe("absolute");
      expect(getComputedStyle(action).height).toBe("100%");
    } finally {
      stylesheet.remove();
    }
  });

  it("keeps open-card surfaces contained when a theme makes the card position static", () => {
    const { interactions } = interactionSpies();
    const stylesheet = document.createElement("style");
    stylesheet.textContent = `${sharedCss}\n${colorfulCss}\n${openHouseCss}`;
    document.head.append(stylesheet);
    try {
      render(<>
        <HouseStatusStrip className="prism-house-cells" items={model.quickControls.items} onOpen={() => undefined} onOpenModule={() => interactions.openRoute("home-control")} variant="cells" testId="prism-house" />
        <HouseStatusStrip className="gallery-house-dock" items={model.quickControls.items} onOpen={() => undefined} onOpenModule={() => interactions.openRoute("home-control")} variant="gallery" testId="gallery-house" />
      </>);

      for (const testId of ["prism-house", "gallery-house"]) {
        const card = screen.getByTestId(testId);
        expect(getComputedStyle(card).position).toBe("relative");
        expect(getComputedStyle(within(card).getByRole("button", { name: "Open Home controls widget" })).position).toBe("absolute");
      }
    } finally {
      stylesheet.remove();
    }
  });

  it("keeps item and quick-control actions independent from widget navigation", () => {
    const { spies, interactions } = interactionSpies();
    const selectRecipeItem = vi.fn();
    const recipeInteractions = createTodayInteractions({ ...interactions, selectRecipeItem });
    render(<>
      <AgendaList schedule={model.schedule} interactions={interactions} variant="timeline" />
      <TaskList tasks={model.tasks} interactions={interactions} variant="up-next" />
      <RecipeMoment recipe={model.living.recipe} interactions={recipeInteractions} variant="ruled" />
      <HouseStatusStrip items={model.quickControls.items} onOpen={() => undefined} onOpenModule={() => spies.openRoute("home-control")} variant="cells" />
    </>);

    fireEvent.click(screen.getByRole("button", { name: `Open calendar item ${model.schedule.entries[0].title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Open task ${model.tasks.entries[0].title}` }));
    fireEvent.click(screen.getByRole("button", { name: `Mark ${model.tasks.entries[0].title} complete` }));
    fireEvent.click(screen.getByRole("button", { name: `Open recipe ${model.living.recipe?.title}` }));

    expect(spies.selectCalendarItem).toHaveBeenCalledExactlyOnceWith(model.schedule.entries[0].id);
    expect(spies.selectTaskItem).toHaveBeenCalledExactlyOnceWith(model.tasks.entries[0].id);
    expect(spies.toggleTask).toHaveBeenCalledExactlyOnceWith(model.tasks.entries[0].id);
    expect(selectRecipeItem).toHaveBeenCalledExactlyOnceWith("proof-recipe");
    expect(spies.openRoute).not.toHaveBeenCalled();
  });

  it.each([
    [{ tone: "attention", label: "Calendar cached", ageLabel: "Updated 8:55 AM", action: null }, "Calendar cached · Updated 8:55 AM", false],
    [{ tone: "updating", label: "Calendar updating", ageLabel: null, action: null }, "Calendar updating", false],
    [{ tone: "attention", label: "Calendar not connected", ageLabel: null, action: "settings" }, "Calendar not connected", true],
    [{ tone: "attention", label: "Calendar unavailable", ageLabel: null, action: null }, "Calendar unavailable", false]
  ] as const)("retains the %s state in the agenda summary strip", (state, label, hasAction) => {
    const { spies, interactions } = interactionSpies();
    render(<AgendaList schedule={{ ...model.schedule, state }} interactions={interactions} variant="summary-strip" testId="summary-strip" />);

    const strip = screen.getByTestId("summary-strip");
    expect(within(strip).getByText(label)).toBeVisible();
    const settings = within(strip).queryByRole("button", { name: "Open Settings" });
    expect(Boolean(settings)).toBe(hasAction);
    if (settings) {
      fireEvent.click(settings);
      expect(spies.openRoute).toHaveBeenCalledWith("settings");
    }
  });

  it("separates the actual summary-strip targets while keeping state on a compact row", () => {
    const { interactions } = interactionSpies();
    const stylesheet = document.createElement("style");
    stylesheet.textContent = sharedCss;
    document.head.append(stylesheet);
    try {
      render(<AgendaList schedule={model.schedule} interactions={interactions} variant="summary-strip" testId="spaced-summary-strip" />);

      const strip = screen.getByTestId("spaced-summary-strip");
      const stripStyle = getComputedStyle(strip);
      expect(strip).toHaveClass("today-module-summary-strip");
      expect(stripStyle.display).toBe("grid");
      expect(Number.parseFloat(stripStyle.gap)).toBeGreaterThanOrEqual(12);

      const entryActions = within(strip).getAllByRole("button", { name: /Open (calendar item|reminder)/i });
      expect(entryActions).toHaveLength(3);
      for (const action of entryActions) {
        expect(Number.parseFloat(getComputedStyle(action).minHeight)).toBeGreaterThanOrEqual(72);
        expect(Number.parseFloat(getComputedStyle(action).minWidth)).toBeGreaterThanOrEqual(72);
      }
      expect(within(strip).getByRole("button", { name: "Open Calendar widget" })).not.toHaveAttribute("tabindex", "-1");

      const state = strip.querySelector<HTMLElement>(".today-compact-state");
      expect(state).not.toBeNull();
      expect(getComputedStyle(state!).gridColumn).toBe("1 / -1");
    } finally {
      stylesheet.remove();
    }
  });

  it("does not turn a balance and daily change into invented price history", () => {
    const { spies, interactions } = interactionSpies();
    render(<PortfolioPanel portfolio={model.signals.portfolio} status={model.signals.portfolioState} variant="editorial" onOpen={() => interactions.openRoute("robinhood")} />);

    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("$125,430.55")).toBeVisible();
    expect(screen.queryByText(/Daily comparison/)).not.toBeInTheDocument();
    expect(screen.getByText(/Updated · Aug 31/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Open portfolio" }));
    expect(spies.openRoute).toHaveBeenCalledWith("robinhood");
  });

  it("shows labeled stock history alongside the top three holdings", () => {
    const portfolio = buildPortfolioView({
      value: 500, change: null, changePercent: null, currency: "USD", asOf: "2026-08-31T15:55:00.000Z",
      holdings: [
        { symbol: "AAPL", name: "Apple", quantity: 2, price: 100, value: 200, dayChange: null, dayChangePercent: null, totalChange: null, totalChangePercent: null, priceHistory: [{ at: "2026-08-01T20:00:00Z", value: 90 }, { at: "2026-08-15T20:00:00Z", value: 105 }, { at: "2026-08-31T20:00:00Z", value: 100 }] },
        ...["MSFT", "GOOG", "NVDA"].map(symbol => ({ symbol, name: null, quantity: 1, price: 100, value: 100, dayChange: 0, dayChangePercent: 0, totalChange: null, totalChangePercent: null }))
      ]
    }, "en-US");
    render(<PortfolioPanel portfolio={portfolio} status={model.signals.portfolioState} variant="editorial" onOpen={vi.fn()} />);

    expect(screen.getByRole("img", { name: "AAPL · Stock price · 1M" })).toBeVisible();
    expect(screen.getByText("AAPL · Stock price · 1M")).toBeVisible();
    const holdings = screen.getByLabelText("Top holdings");
    expect(within(holdings).getByText("AAPL")).toBeVisible();
    expect(within(holdings).getByText("MSFT")).toBeVisible();
    expect(within(holdings).getByText("GOOG")).toBeVisible();
    expect(within(holdings).queryByText("NVDA")).not.toBeInTheDocument();
    expect(screen.getByText("Daily change unavailable")).toBeVisible();
    expect(screen.queryByRole("img", { name: /asset allocation/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open portfolio" })).toHaveTextContent("Charts");
  });

  it("shows positive asset allocation and a legend when stock history is absent", () => {
    const portfolio = buildPortfolioView({
      value: 95, change: null, changePercent: null, currency: "USD", asOf: "2026-08-31T15:55:00.000Z",
      assetClassValues: [{ assetClass: "Stocks", value: 60 }, { assetClass: "Cash", value: 40 }, { assetClass: "Debt", value: -5 }]
    }, "en-US");
    render(<PortfolioPanel portfolio={portfolio} status={model.signals.portfolioState} variant="editorial" onOpen={vi.fn()} />);

    const allocation = screen.getByRole("img", { name: "Asset allocation: Stocks 60%, Cash 40%" });
    expect(allocation).toBeVisible();
    expect([...allocation.children].map(segment => (segment as HTMLElement).style.width)).toEqual(["60%", "40%"]);
    const legend = screen.getByRole("list", { name: "Asset allocation legend" });
    expect(within(legend).getByText("Stocks 60%")).toBeVisible();
    expect(within(legend).getByText("Cash 40%")).toBeVisible();
    expect(within(legend).queryByText(/Debt/)).not.toBeInTheDocument();
    expect(screen.getByText("Share of positive reported values")).toBeVisible();
    expect(screen.getByText(/stock history not loaded/i)).toBeVisible();
    expect(screen.queryByText(/Stock price/)).not.toBeInTheDocument();
  });

  it("switches real Home stock graphs and allocation without opening another screen", () => {
    const onOpen = vi.fn();
    const holding = { name: null, quantity: 2, price: 100, dayChange: null, dayChangePercent: null, totalChange: null, totalChangePercent: null };
    const source = {
      value: 600, change: null, changePercent: null, currency: "USD", asOf: "2026-08-31T20:00:00Z",
      assetClassValues: [{ assetClass: "Stocks", value: 500 }, { assetClass: "Cash", value: 100 }],
      holdings: [
        { ...holding, symbol: "AAPL", value: 300, priceHistory: [{ at: "2026-08-01T20:00:00Z", value: 90 }, { at: "2026-08-31T20:00:00Z", value: 100 }] },
        { ...holding, symbol: "MSFT", value: 200, priceHistory: [{ at: "2026-08-01T20:00:00Z", value: 200 }, { at: "2026-08-31T20:00:00Z", value: 180 }] }
      ]
    };
    const view = render(<PortfolioPanel portfolio={buildPortfolioView(source, "en-US")} status={model.signals.portfolioState} variant="glass" onOpen={onOpen} />);
    const selector = screen.getByRole("combobox", { name: "Home portfolio graph" });
    expect(screen.getByRole("img", { name: "AAPL · Stock price · 1M" })).toBeVisible();
    fireEvent.change(selector, { target: { value: "MSFT" } });
    expect(screen.getByRole("img", { name: "MSFT · Stock price · 1M" })).toBeVisible();
    expect(screen.getByText("Aug 1")).toBeVisible();
    expect(screen.getByText("Aug 31")).toBeVisible();
    expect(screen.getByText("$201.60")).toBeVisible();
    expect(screen.getByText("$178.40")).toBeVisible();
    fireEvent.change(selector, { target: { value: "allocation" } });
    expect(screen.getByRole("img", { name: "Asset allocation: Stocks 83%, Cash 17%" })).toBeVisible();
    expect(screen.queryByRole("img", { name: /Stock price/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Home portfolio graph" }), { target: { value: "MSFT" } });
    view.rerender(<PortfolioPanel portfolio={buildPortfolioView({ ...source, holdings: source.holdings.slice(0, 1) }, "en-US")} status={model.signals.portfolioState} variant="glass" onOpen={onOpen} />);
    expect(screen.getByRole("img", { name: "AAPL · Stock price · 1M" })).toBeVisible();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("explains missing history even when there are no positive allocation values", () => {
    const portfolio = buildPortfolioView({ value: 0, change: null, changePercent: null, currency: "USD", asOf: "2026-08-31T15:55:00.000Z", assetClassValues: [{ assetClass: "Stocks", value: 0 }, { assetClass: "Debt", value: -5 }] }, "en-US");
    render(<PortfolioPanel portfolio={portfolio} status={model.signals.portfolioState} variant="editorial" onOpen={vi.fn()} />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText(/stock history not loaded/i)).toBeVisible();
    expect(screen.getByRole("button", { name: "Open portfolio" })).toHaveTextContent("Charts");
  });

  it("shows the balance without a chart when the daily change is unavailable", () => {
    const snapshot = { ...todayProofSnapshot, today: { ...todayProofSnapshot.today, portfolio: { ...todayProofSnapshot.today.portfolio!, change: null, changePercent: null } } };
    const portfolio = buildTodayViewModel({ now: todayProofNow, snapshot }).signals.portfolio;
    render(<PortfolioPanel portfolio={portfolio} status={model.signals.portfolioState} variant="editorial" />);
    expect(screen.getByText("$125,430.55")).toBeVisible();
    expect(screen.getByText("Daily change unavailable")).toBeVisible();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.queryByText(/Daily comparison/)).not.toBeInTheDocument();
  });

  it("omits photo and recipe modules when their real content is absent", () => {
    const view = render(<>
      <PhotoMoment photo={null} variant="filmstrip" onOpen={vi.fn()} />
      <RecipeMoment recipe={null} variant="ruled" interactions={interactionSpies().interactions} />
    </>);
    expect(view.container).toBeEmptyDOMElement();
  });

  it("keeps an unreadable Home photo openable and recovers for a new photo", () => {
    const onOpen = vi.fn();
    const view = render(<PhotoMoment photo={model.living.photo} variant="filmstrip" onOpen={onOpen} />);
    fireEvent.error(screen.getByRole("img", { name: model.living.photo?.title }));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("Open photo frame")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: `Open photo ${model.living.photo!.title}` }));
    expect(onOpen).toHaveBeenCalledOnce();
    view.rerender(<PhotoMoment photo={{ title: "Next photo", assetUrl: "/fixtures/next.webp" }} variant="filmstrip" onOpen={onOpen} />);
    expect(screen.getByRole("img", { name: "Next photo" })).toHaveAttribute("src", "/fixtures/next.webp");
  });

  it("shows Home photos without a visible caption while keeping their accessible name", () => {
    const onOpen = vi.fn();
    const view = render(<PhotoMoment photo={{ title: "Photo", assetUrl: "/fixtures/family.webp" }} variant="filmstrip" onOpen={onOpen} />);
    expect(view.container.textContent).toBe("");
    expect(screen.getByRole("img", { name: "Photo" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Open photo Photo" }));
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it("renders real living content without embedding provider URLs", () => {
    render(<>
      <PhotoMoment photo={model.living.photo} variant="filmstrip" onOpen={vi.fn()} />
      <RecipeMoment recipe={model.living.recipe} variant="ruled" interactions={interactionSpies().interactions} />
    </>);

    expect(screen.getByRole("img", { name: model.living.photo?.title })).toHaveAttribute("src", "/fixtures/family.webp");
    expect(screen.getByText(model.living.recipe?.title ?? "")).toBeVisible();
    expect(document.body.textContent).not.toMatch(/https?:\/\/|provider/i);
  });

  it("renders the recipe capability image and honest unavailable states", () => {
    const recipe = model.living.recipe!;
    const assetUrl = `walltouch-media://recipe/${"e".repeat(64)}`;
    const interactions = interactionSpies().interactions;
    const view = render(<RecipeMoment recipe={{ ...recipe, image: { status: "ready", assetUrl } }} variant="ruled" interactions={interactions} />);
    expect(screen.getByRole("img", { name: `${recipe.title} recipe` })).toHaveAttribute("src", assetUrl);

    view.rerender(<RecipeMoment recipe={{ ...recipe, image: { status: "missing-key" } }} variant="ruled" interactions={interactions} />);
    expect(screen.getByText("Set up recipe images in Recipes or Settings.")).toBeVisible();

    view.rerender(<RecipeMoment recipe={{ ...recipe, image: { status: "no-image" } }} variant="ruled" interactions={interactions} />);
    expect(screen.getByText("No Google image was available for this recipe.")).toBeVisible();
  });
});
