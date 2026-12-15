import type { ConnectionSnapshot, WallTouchSnapshot } from "../../../shared/contracts";
import { todayProofNow, todayProofSnapshot } from "./TodayProofFixture";
import { buildTodayViewModel, buildPortfolioView } from "./TodayViewModel";

const disconnected: ConnectionSnapshot[keyof ConnectionSnapshot] = { state: "disconnected", updatedAt: null };

function snapshotWithConnections(connections: ConnectionSnapshot): WallTouchSnapshot {
  return { ...todayProofSnapshot, connections };
}

describe("buildTodayViewModel", () => {
  it.each([true, false, undefined])("uses provider daylight %s instead of the dashboard clock", (isDay) => {
    const snapshot = { ...todayProofSnapshot, today: { ...todayProofSnapshot.today,
      timeZone: "Asia/Tokyo", weather: { ...todayProofSnapshot.today.weather!, isDay }
    } };
    expect(buildTodayViewModel({ now: todayProofNow, snapshot }).hero.weatherIsDay).toBe(isDay ?? null);
  });
  it("formats three future forecast dates without shifting a floating day across time zones", () => {
    const dailyForecast = [
      { date: "2026-09-10", weatherCode: 0, highF: 80, lowF: 60, precipitationProbability: 5 },
      { date: "2026-09-11", weatherCode: 61, highF: 76.6, lowF: 59.2, precipitationProbability: 70 },
      { date: "2026-09-12", weatherCode: 2, highF: 79, lowF: 61, precipitationProbability: 0 },
      { date: "2026-09-13", weatherCode: 3, highF: 77, lowF: 60, precipitationProbability: null }
    ];
    const snapshot = { ...todayProofSnapshot, today: { ...todayProofSnapshot.today, timeZone: "America/Los_Angeles", weather: { ...todayProofSnapshot.today.weather!, dailyForecast } } };
    const hero = buildTodayViewModel({ now: new Date("2026-09-11T01:00:00Z"), snapshot }).hero;
    expect(hero.forecast).toEqual([
      { date: "2026-09-11", dayLabel: "Fri", weatherLabel: "Rain", rangeLabel: "77° / 59°", precipitationLabel: "70% precip." },
      { date: "2026-09-12", dayLabel: "Sat", weatherLabel: "Partly cloudy", rangeLabel: "79° / 61°", precipitationLabel: "0% precip." },
      { date: "2026-09-13", dayLabel: "Sun", weatherLabel: "Cloudy", rangeLabel: "77° / 60°", precipitationLabel: null }
    ]);
  });

  it("keeps all three future days when the dashboard is ahead of the weather location", () => {
    const dailyForecast = ["2026-09-11", "2026-09-12", "2026-09-13"].map(date => ({ date, weatherCode: 0, highF: 80, lowF: 60, precipitationProbability: 0 }));
    const snapshot = { ...todayProofSnapshot, today: { ...todayProofSnapshot.today, timeZone: "Asia/Tokyo", weather: { ...todayProofSnapshot.today.weather!, forecastTimeZone: "America/Los_Angeles", dailyForecast } } };
    expect(buildTodayViewModel({ now: new Date("2026-09-11T01:00:00Z"), snapshot }).hero.forecast.map(day => day.date)).toEqual(dailyForecast.map(day => day.date));
  });

  it("keeps older current-only weather snapshots usable without inventing future days", () => {
    expect(buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot }).hero.forecast).toEqual([]);
  });
  it.each(["disconnected", "needs-action"] as const)("offers one Hue setup action instead of invented household readings when %s", (state) => {
    const snapshot = {
      ...todayProofSnapshot,
      connections: { ...todayProofSnapshot.connections, hue: { state, updatedAt: null } },
      media: { ...todayProofSnapshot.media, currentItem: null }
    };
    const model = buildTodayViewModel({ now: todayProofNow, snapshot });
    expect(model.quickControls.items).toEqual([expect.objectContaining({
      title: "Connect Hue lights", meta: "Set up your bridge", action: { kind: "route", route: "settings" }
    })]);
    expect(model.hero.houseLabel).toBe("Connect Hue lights");
    expect(JSON.stringify(model.quickControls)).not.toMatch(/2 home|4 lights on|Household is settled/);
  });

  it("counts real reachable Hue lights without treating unreachable cached states as live", () => {
    const lamp = todayProofSnapshot.smartHome.lights[0]!;
    const snapshot = { ...todayProofSnapshot, smartHome: {
      ...todayProofSnapshot.smartHome, scenes: [],
      lights: [lamp, { ...lamp, id: "off", on: false }, { ...lamp, id: "unknown", reachable: false }]
    }, media: { ...todayProofSnapshot.media, currentItem: null } };
    const model = buildTodayViewModel({ now: todayProofNow, snapshot });
    expect(model.quickControls.items).toEqual([expect.objectContaining({
      title: "Hue lights", meta: "1 on · 1 off · 1 unavailable", action: { kind: "route", route: "home-control" }
    })]);
  });

  it("keeps a connected bridge with no scenes out of the setup flow", () => {
    const snapshot = { ...todayProofSnapshot, smartHome: { ...todayProofSnapshot.smartHome, scenes: [], lights: [] } };
    const model = buildTodayViewModel({ now: todayProofNow, snapshot });
    expect(model.quickControls.items[0]).toMatchObject({ title: "Hue lights", meta: "Bridge connected · No lights found", action: { kind: "route", route: "home-control" } });
    expect(model.quickControls.items.some(item => item.title === "Set up lights")).toBe(false);
  });

  it.each([
    ["stale", "Hue cached"], ["offline", "Hue offline"], ["error", "Hue unavailable"], ["connecting", "Hue connecting"]
  ] as const)("does not expose a scene activation or live household count while Hue is %s", (state, title) => {
    const snapshot = { ...todayProofSnapshot, connections: { ...todayProofSnapshot.connections, hue: { state, updatedAt: null } } };
    const model = buildTodayViewModel({ now: todayProofNow, snapshot });
    expect(model.quickControls.items[0]).toMatchObject({ title, action: { kind: "route", route: "home-control" } });
    expect(model.quickControls.items.some(item => item.action.kind === "activate-scene")).toBe(false);
    expect(model.quickControls.items[0]?.meta).not.toMatch(/\d+ home|\d+ lights on/);
  });

  it.each([
    ["America/Los_Angeles", "August 2026", "2026-08-31", "2026-07-26", "2026-09-05", 42],
    ["Asia/Tokyo", "September 2026", "2026-09-01", "2026-08-30", "2026-10-03", 35]
  ])("builds the current month and today marker in %s across UTC month rollover", (timeZone, label, today, first, last, length) => {
    const snapshot = { ...todayProofSnapshot, today: { ...todayProofSnapshot.today, locale: "en-US", timeZone } };
    const month = buildTodayViewModel({ now: new Date("2026-09-01T03:00:00Z"), snapshot }).calendarMonth;
    expect(month).toMatchObject({ label, weekdays: ["S", "M", "T", "W", "T", "F", "S"] });
    expect(month.days).toHaveLength(length);
    expect(month.days[0]?.date).toBe(first);
    expect(month.days.at(-1)?.date).toBe(last);
    expect(month.days.filter((day) => day.isToday).map((day) => day.date)).toEqual([today]);
    expect(month.days.filter((day) => day.inMonth)).toHaveLength(timeZone === "Asia/Tokyo" ? 30 : 31);
  });

  it("includes leap day and keeps neighboring dates outside the month", () => {
    const snapshot = { ...todayProofSnapshot, today: { ...todayProofSnapshot.today, locale: "en-US", timeZone: "UTC" } };
    const month = buildTodayViewModel({ now: new Date("2024-02-29T12:00:00Z"), snapshot }).calendarMonth;
    expect(month).toMatchObject({ label: "February 2024" });
    expect(month.days.filter((day) => day.inMonth)).toHaveLength(29);
    expect(month.days.find((day) => day.isToday)).toMatchObject({ date: "2024-02-29", label: "29", inMonth: true });
    expect(month.days.at(-1)).toMatchObject({ date: "2024-03-02", inMonth: false, isToday: false });
  });

  it("distinguishes recurring appointments in different weeks with calendar dates", () => {
    const snapshot = { ...todayProofSnapshot, today: {
      ...todayProofSnapshot.today, locale: "en-US", timeZone: "America/Los_Angeles", reminders: [],
      calendar: [9, 16].map((day) => ({
        id: `weekly-${day}`, title: "Weekly game", startAt: `2026-09-${String(day).padStart(2, "0")}T22:00:00Z`,
        endAt: `2026-09-${String(day).padStart(2, "0")}T23:00:00Z`, allDay: false, location: "Park"
      }))
    } };
    const model = buildTodayViewModel({ now: new Date("2026-09-09T19:00:00Z"), snapshot });
    expect(model.schedule.entries.map(({ meta }) => meta)).toEqual([
      "Today · 3:00 PM · Park", "Wed, Sep 16 · 3:00 PM · Park"
    ]);
  });

  it.each(["America/Los_Angeles", "Asia/Tokyo"])("labels future all-day events by their floating date in %s", (timeZone) => {
    const snapshot = { ...todayProofSnapshot, today: {
      ...todayProofSnapshot.today, locale: "en-US", timeZone, reminders: [],
      calendar: [{ id: "holiday", title: "Day off", startAt: "2026-09-16T00:00:00Z", endAt: "2026-09-17T00:00:00Z", allDay: true, location: null }]
    } };
    const model = buildTodayViewModel({ now: new Date("2026-09-09T19:00:00Z"), snapshot });
    expect(model.schedule.entries[0]?.meta).toBe("Wed, Sep 16 · All day");
  });

  it("includes the year for reminders outside the current dashboard year", () => {
    const snapshot = { ...todayProofSnapshot, today: {
      ...todayProofSnapshot.today, locale: "en-US", timeZone: "America/Los_Angeles", calendar: [],
      reminders: [{ ...todayProofSnapshot.today.reminders[0]!, dueAt: "2027-01-01T18:00:00Z" }]
    } };
    const model = buildTodayViewModel({ now: new Date("2026-12-31T18:00:00Z"), snapshot });
    expect(model.schedule.entries[0]?.meta).toBe("Reminder · Fri, Jan 1, 2027 · 10:00 AM");
  });

  it.each([
    [false, "2026-08-31T16:00:00Z", null],
    [true, "2026-08-31T16:00:00Z", "Cached · Aug 31, 8:55 AM"],
    [false, "2026-08-31T16:55:00Z", "Cached · Aug 31, 8:55 AM"]
  ])("labels stale or expired weather without dropping its last temperature (%s, %s)", (stale, instant, label) => {
    const snapshot = { ...todayProofSnapshot, today: { ...todayProofSnapshot.today, timeZone: "America/Los_Angeles", weather: { ...todayProofSnapshot.today.weather!, stale } } };
    const hero = buildTodayViewModel({ now: new Date(instant), snapshot }).hero;
    expect(hero).toMatchObject({ temperatureLabel: "72°", weatherUpdatedLabel: label });
  });

  it("leaves Now empty when only future appointments and reminders exist", () => {
    const model = buildTodayViewModel({ now: todayProofNow, snapshot: todayProofSnapshot });
    expect(model.schedule.horizon.now).toBeNull();
    expect(model.schedule.horizon.next?.id).toBe("proof-agenda-one");
    expect(model.schedule.horizon.later?.id).toBe("proof-reminder");
  });

  it("places a running event in Now and removes it at its exclusive end boundary", () => {
    const current = buildTodayViewModel({ now: new Date("2026-08-31T16:30:00.000Z"), snapshot: todayProofSnapshot });
    expect(current.schedule.horizon.now?.id).toBe("proof-agenda-one");
    expect(current.schedule.horizon.next?.id).toBe("proof-reminder");
    expect(current.schedule.horizon.later?.id).toBe("proof-agenda-two");
    const ended = buildTodayViewModel({ now: new Date("2026-08-31T17:15:00.000Z"), snapshot: todayProofSnapshot });
    expect(ended.schedule.horizon.now).toBeNull();
    expect(ended.schedule.horizon.next?.id).toBe("proof-reminder");
  });

  it("uses the dashboard date for all-day events rather than UTC midnight", () => {
    const snapshot = { ...todayProofSnapshot, today: {
      ...todayProofSnapshot.today, timeZone: "America/Los_Angeles", reminders: [],
      calendar: [{ id: "holiday", title: "Day off", startAt: "2026-09-01T00:00:00.000Z", endAt: "2026-09-02T00:00:00.000Z", allDay: true, location: null }]
    } };
    expect(buildTodayViewModel({ now: new Date("2026-09-01T03:00:00Z"), snapshot }).schedule.horizon.now).toBeNull();
    expect(buildTodayViewModel({ now: new Date("2026-09-01T03:00:00Z"), snapshot }).schedule.horizon.next?.id).toBe("holiday");
    expect(buildTodayViewModel({ now: new Date("2026-09-02T03:00:00Z"), snapshot }).schedule.horizon.now?.id).toBe("holiday");
    expect(buildTodayViewModel({ now: new Date("2026-09-02T07:00:00Z"), snapshot }).schedule.horizon.now).toBeNull();
  });

  it("finds a running appointment beyond the first three rows and prefers it over an all-day event", () => {
    const snapshot = { ...todayProofSnapshot, today: {
      ...todayProofSnapshot.today,
      calendar: [
        { id: "all-day", title: "Day off", startAt: "2026-08-31T00:00:00Z", endAt: "2026-09-01T00:00:00Z", allDay: true, location: null },
        { id: "past-one", title: "Earlier", startAt: "2026-08-31T10:00:00Z", endAt: "2026-08-31T11:00:00Z", allDay: false, location: null },
        { id: "past-two", title: "Also earlier", startAt: "2026-08-31T11:00:00Z", endAt: "2026-08-31T12:00:00Z", allDay: false, location: null },
        ...todayProofSnapshot.today.calendar
      ]
    } };
    const model = buildTodayViewModel({ now: new Date("2026-08-31T16:30:00Z"), snapshot });
    expect(model.schedule.horizon.now?.id).toBe("proof-agenda-one");
    expect(model.schedule.horizon.next?.id).toBe("proof-reminder");
    expect(model.schedule.horizon.later?.id).toBe("proof-agenda-two");
    expect(model.schedule.entries.map(({ id }) => id)).toEqual(["all-day", "past-one", "past-two"]);
  });

  it.each([
    { timeZone: "America/Los_Angeles", now: "2026-09-01T03:00:00Z", earlier: "2026-09-01T05:00:00Z", later: "2026-09-01T09:00:00Z" },
    { timeZone: "Asia/Tokyo", now: "2026-08-31T13:00:00Z", earlier: "2026-08-31T14:00:00Z", later: "2026-08-31T16:00:00Z" }
  ])("orders an all-day event by local date among timed reminders in $timeZone", ({ timeZone, now, earlier, later }) => {
    const snapshot = { ...todayProofSnapshot, today: {
      ...todayProofSnapshot.today, timeZone,
      calendar: [{ id: "holiday", title: "Day off", startAt: "2026-09-01T00:00:00Z", endAt: "2026-09-02T00:00:00Z", allDay: true, location: null }],
      reminders: [
        { ...todayProofSnapshot.today.reminders[0]!, id: "before-midnight", dueAt: earlier },
        { ...todayProofSnapshot.today.reminders[0]!, id: "after-midnight", dueAt: later }
      ]
    } };
    const model = buildTodayViewModel({ now: new Date(now), snapshot });
    expect(model.schedule.horizon.now).toBeNull();
    expect(model.schedule.horizon.next?.id).toBe("before-midnight");
    expect(model.schedule.horizon.later?.id).toBe("holiday");
  });

  it("normalizes partly-cloudy weather into the readable label consumed by the weather symbol", () => {
    const model = buildTodayViewModel({ now: todayProofNow, snapshot: { ...todayProofSnapshot, today: { ...todayProofSnapshot.today, weather: { ...todayProofSnapshot.today.weather!, category: "partly-cloudy" } } } });
    expect(model.hero.weatherLabel).toBe("Partly cloudy");
  });
  it("projects bounded local presentation content without provider messages or URLs", () => {
    const model = buildTodayViewModel({
      now: todayProofNow,
      snapshot: snapshotWithConnections({
        ...todayProofSnapshot.connections,
        news: { state: "stale", updatedAt: "2026-08-31T15:55:00.000Z", message: "provider said token_invalid" }
      }),
      photoAssetOverride: "/fixtures/family.webp"
    });

    expect(model.schedule.entries).toHaveLength(3);
    expect(model.tasks.entries).toHaveLength(5);
    expect(model.signals.headlines).toHaveLength(3);
    expect(model.tasks.entries[0]).toMatchObject({ dueKind: "date-only", source: "local" });
    expect(model.living.photo).toEqual({ title: "Sunday at the lake", assetUrl: "/fixtures/family.webp" });
    expect(JSON.stringify(model)).not.toContain("provider said token_invalid");
    expect(JSON.stringify(model)).not.toContain("https://example.invalid");
  });

  it("projects one main-owned recipe image state without exposing an upstream URL", () => {
    const assetUrl = `walltouch-media://recipe/${"d".repeat(64)}`;
    const model = buildTodayViewModel({
      now: todayProofNow,
      snapshot: todayProofSnapshot,
      recipeImage: { status: "ready", assetUrl }
    });

    expect(model.living.recipe).toMatchObject({ image: { status: "ready", assetUrl } });
    expect(JSON.stringify(model.living.recipe)).not.toContain("google");
  });

  it("retains cached content while reducing unavailable services to stable local copy", () => {
    const model = buildTodayViewModel({
      now: todayProofNow,
      snapshot: snapshotWithConnections({
        ...todayProofSnapshot.connections,
        calendar: { state: "stale", updatedAt: "2026-08-31T15:55:00.000Z" },
        tasks: { state: "offline", updatedAt: "2026-08-31T15:55:00.000Z" }
      })
    });

    expect(model.schedule.entries).toHaveLength(3);
    expect(model.tasks.entries).toHaveLength(5);
    expect(model.schedule.state).toEqual({ tone: "attention", label: "Calendar cached", ageLabel: expect.any(String), action: null });
    expect(model.tasks.state).toEqual({ tone: "attention", label: "Tasks unavailable", ageLabel: expect.any(String), action: null });
  });

  it("uses the exact settings action state when Calendar is disconnected with no cached events", () => {
    const model = buildTodayViewModel({
      now: todayProofNow,
      snapshot: snapshotWithConnections({
        weather: disconnected,
        news: disconnected,
        calendar: disconnected,
        tasks: disconnected,
        portfolio: disconnected,
        photos: disconnected,
        hue: disconnected,
        spotify: disconnected
      })
    });

    expect(model.schedule.state).toEqual({ tone: "attention", label: "Calendar not connected", ageLabel: null, action: "settings" });
  });

  it("uses calm local empty states for connected services with no content", () => {
    const model = buildTodayViewModel({
      now: todayProofNow,
      snapshot: {
        ...todayProofSnapshot,
        today: { ...todayProofSnapshot.today, calendar: [], reminders: [], tasks: [], headlines: [], portfolio: null, photo: null, recipe: null }
      }
    });

    expect(model.schedule).toMatchObject({ entries: [], state: { tone: "quiet", label: "No events today.", action: null } });
    expect(model.tasks).toMatchObject({ entries: [], state: { tone: "quiet", label: "No tasks today.", action: null } });
    expect(model.signals).toMatchObject({ portfolio: null, headlines: [], state: { tone: "quiet", label: "No headlines available.", action: null } });
  });

  it("bounds partial snapshot rows without inventing missing living data", () => {
    const model = buildTodayViewModel({
      now: todayProofNow,
      snapshot: {
        ...todayProofSnapshot,
        today: {
          ...todayProofSnapshot.today,
          weather: null,
          calendar: [
            ...todayProofSnapshot.today.calendar,
            { id: "proof-agenda-three", title: "Late walk", startAt: "2026-08-31T23:30:00.000Z", endAt: "2026-09-01T00:00:00.000Z", allDay: false, location: null },
            { id: "proof-agenda-four", title: "Tomorrow prep", startAt: "2026-09-01T13:00:00.000Z", endAt: "2026-09-01T13:30:00.000Z", allDay: false, location: null }
          ],
          tasks: [
            ...todayProofSnapshot.today.tasks,
            { id: "proof-task-six", title: "Clean inbox", dueDate: "2026-09-08", completed: false, important: false, source: "local" }
          ],
          photo: null,
          recipe: null
        }
      }
    });

    expect(model.schedule.entries).toHaveLength(3);
    expect(model.tasks.entries).toHaveLength(5);
    expect(model.hero).toMatchObject({ weatherLabel: "Weather unavailable", temperatureLabel: null, rangeLabel: null, location: null });
    expect(model.living).toEqual({ recipe: null, photo: null });
  });
});

describe("buildPortfolioView", () => {
  const holding = { symbol: "AAPL", name: "Apple", quantity: 2, price: 100, value: 200, dayChange: null, dayChangePercent: null, totalChange: null, totalChangePercent: null };

  it.each([null, 0])("offers every usable holding history in value order with daily change %s", (change) => {
    const portfolio = buildPortfolioView({
      value: 1300, change, changePercent: change, currency: "CAD", asOf: "2026-08-31T21:00:00Z",
      holdings: [
        { ...holding, symbol: "SMALL", value: 100, priceHistory: [{ at: "2026-07-01T20:00:00Z", value: 50 }, { at: "2026-08-31T20:00:00Z", value: 55 }] },
        { ...holding, symbol: "INVALID", value: 500, priceHistory: [{ at: "not-a-date", value: 80 }, { at: "2026-08-31T20:00:00Z", value: Number.NaN }] },
        { ...holding, symbol: "LARGE", value: 300, priceHistory: [{ at: "2026-08-31T20:00:00Z", value: 100 }, { at: "2026-08-01T20:00:00Z", value: 90 }] },
        { ...holding, symbol: "SINGLE", value: 250, priceHistory: [{ at: "2026-08-31T20:00:00Z", value: 75 }] },
        { ...holding, symbol: "UNLOADED", value: 150 }
      ]
    }, "en-CA");

    expect(portfolio.charts).toEqual([
      { symbol: "LARGE", range: "1M", samples: [{ at: "2026-08-01T20:00:00Z", value: 90 }, { at: "2026-08-31T20:00:00Z", value: 100 }] },
      { symbol: "SMALL", range: "3M", samples: [{ at: "2026-07-01T20:00:00Z", value: 50 }, { at: "2026-08-31T20:00:00Z", value: 55 }] }
    ]);
    expect(portfolio.chart).toBe(portfolio.charts?.[0]);
    expect(portfolio).toMatchObject({ currency: "CAD", locale: "en-CA" });
    expect(portfolio.historyNote).toBeUndefined();
  });

  it("keeps sparse real history visible on Home using an accurately labeled longer range", () => {
    const priceHistory = [{ at: "2026-07-01T20:00:00Z", value: 80 }, { at: "2026-08-31T20:00:00Z", value: 100 }];
    const portfolio = buildPortfolioView({ value: 200, change: null, changePercent: null, currency: "USD", asOf: "2026-08-31T21:00:00Z", holdings: [{ ...holding, priceHistory }] }, "en-US");
    expect(portfolio.chart).toMatchObject({ symbol: "AAPL", range: "3M", samples: priceHistory });
    expect(portfolio.historyNote).toBeUndefined();
  });

  it.each([
    ["unsupported", /connection does not provide stock history/i],
    ["unavailable", /stock history could not load/i],
    [undefined, /stock history not loaded/i]
  ] as const)("projects a truthful missing-history reason for %s", (priceHistoryState, reason) => {
    const portfolio = buildPortfolioView({ value: 200, change: null, changePercent: null, currency: "USD", asOf: "2026-08-31T21:00:00Z", holdings: [{ ...holding, priceHistoryState }] }, "en-US");
    expect(portfolio.chart).toBeUndefined();
    expect(portfolio.historyNote).toMatch(reason);
  });

  it("charts the largest holding with reported history while preserving the holdings order", () => {
    const portfolio = buildPortfolioView({
      value: 950, change: null, changePercent: null, currency: "USD", asOf: "2026-08-31T15:55:00.000Z",
      holdings: [
        { ...holding, symbol: "SMALL", value: 100, priceHistory: [{ at: "2026-08-01T20:00:00Z", value: 50 }, { at: "2026-08-31T20:00:00Z", value: 55 }] },
        { ...holding, symbol: "LARGE", value: 500 },
        { ...holding, symbol: "AAPL", value: 200, priceHistory: [{ at: "2026-08-01T20:00:00Z", value: 90 }, { at: "2026-08-31T20:00:00Z", value: 100 }] },
        { ...holding, symbol: "SINGLE", value: 150, priceHistory: [{ at: "2026-08-31T20:00:00Z", value: 75 }] }
      ]
    }, "en-US");

    expect(portfolio.chart).toEqual({ symbol: "AAPL", range: "1M", samples: [{ at: "2026-08-01T20:00:00Z", value: 90 }, { at: "2026-08-31T20:00:00Z", value: 100 }] });
    expect(portfolio.holdings?.map(item => item.symbol)).toEqual(["LARGE", "AAPL", "SINGLE", "SMALL"]);
    expect(portfolio.change).toBe("Daily change unavailable");
  });

  it("keeps real positive asset values available without creating price history", () => {
    const portfolio = buildPortfolioView({
      value: 95, change: 3, changePercent: 3.26, currency: "USD", asOf: "2026-08-31T15:55:00.000Z",
      assetClassValues: [{ assetClass: "Stocks", value: 60 }, { assetClass: "Cash", value: 40 }, { assetClass: "Debt", value: -5 }, { assetClass: "Options", value: 0 }]
    }, "en-US");

    expect(portfolio.chart).toBeUndefined();
    expect(portfolio.allocation).toEqual([{ label: "Stocks", value: 60 }, { label: "Cash", value: 40 }]);
  });

  it("limits the Home stock chart to the last reported month", () => {
    const portfolio = buildPortfolioView({
      value: 200, change: null, changePercent: null, currency: "USD", asOf: "2026-08-31T21:00:00Z",
      holdings: [{ ...holding, priceHistory: [
        { at: "2026-01-01T20:00:00Z", value: 60 },
        { at: "2026-08-31T20:00:00Z", value: 100 },
        { at: "2026-08-01T20:00:00Z", value: 90 }
      ] }]
    }, "en-US");

    expect(portfolio.chart?.samples).toEqual([{ at: "2026-08-01T20:00:00Z", value: 90 }, { at: "2026-08-31T20:00:00Z", value: 100 }]);
  });

  it("uses reported positive holdings for allocation when asset-class totals are absent", () => {
    const portfolio = buildPortfolioView({
      value: 200, change: null, changePercent: null, currency: "USD", asOf: "2026-08-31T15:55:00.000Z",
      holdings: [{ ...holding }, { ...holding, symbol: "UNKNOWN", value: null }, { ...holding, symbol: "SHORT", value: -20 }]
    }, "en-US");

    expect(portfolio.allocation).toEqual([{ label: "AAPL", value: 200 }]);
    expect(portfolio.holdings?.find(item => item.symbol === "UNKNOWN")?.value).toBe("Unavailable");
  });

  it("derives a daily comparison from the reported value and change", () => {
    const portfolio = buildPortfolioView({ value: 125430.55, change: 825.4, changePercent: 0.66, currency: "USD", asOf: "2026-08-31T15:55:00.000Z" }, "en-US");

    expect(portfolio).toMatchObject({ value: "$125,430.55", change: "+$825.40 (+0.66%)", direction: "up" });
    expect(portfolio.points?.[0]).toBeCloseTo(124605.15, 8);
    expect(portfolio.points?.[1]).toBe(125430.55);
  });

  it.each([[0, 0, "flat", 1000], [-20, -2, "down", 1020]] as const)("preserves a reported daily change of %s", (change, changePercent, direction, start) => {
    const portfolio = buildPortfolioView({ value: 1000, change, changePercent, currency: "USD", asOf: "2026-08-31T15:55:00.000Z" }, "en-US");
    expect(portfolio).toMatchObject({ direction, points: [start, 1000] });
  });

  it.each([[null, null], [20, null], [null, 2]])("does not imply a flat trend when daily change is incomplete (%s, %s)", (change, changePercent) => {
    const portfolio = buildPortfolioView({ value: 1000, change, changePercent, currency: "USD", asOf: "2026-08-31T15:55:00.000Z" }, "en-US");
    expect(portfolio).toMatchObject({ value: "$1,000.00", change: "Daily change unavailable", direction: "unknown", points: null });
  });

  it("shows the snapshot time and cached status in the selected timezone", () => {
    const snapshot = { ...todayProofSnapshot, connections: { ...todayProofSnapshot.connections, portfolio: { state: "stale" as const, updatedAt: "2026-08-31T15:55:00.000Z" } }, today: { ...todayProofSnapshot.today, timeZone: "America/Los_Angeles" } };
    expect(buildTodayViewModel({ now: todayProofNow, snapshot }).signals.portfolio).toMatchObject({ updatedLabel: "Cached · Aug 31, 8:55 AM" });
  });
});
