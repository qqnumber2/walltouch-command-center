import type { NewsSnapshot, PhotoItem, Recipe, TodaySnapshot } from "../shared/contracts";
import type { InformationTodayProjection } from "../shared/information";
import type { WeatherSnapshot } from "../shared/weather";
import { DashboardService, type DashboardSources } from "./dashboardService";
import { ProviderCoordinator } from "./providerCoordinator";
import { WeatherServiceError } from "./weather";
import { RobinhoodServiceError } from "./robinhoodService";
import type { RobinhoodPortfolioSummary } from "../shared/robinhood";
import { buildTodayViewModel } from "../renderer/shell/today/TodayViewModel";
import { todayProofSnapshot } from "../renderer/shell/today/TodayProofFixture";

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

const cachedToday: TodaySnapshot = {
  generatedAt: "2026-08-31T18:00:00.000Z",
  locale: "en-US",
  timeZone: "America/Los_Angeles",
  weather: {
    locationLabel: "Tacoma",
    temperatureF: 64,
    apparentTemperatureF: 63,
    weatherCode: 3,
    highF: 70,
    lowF: 55,
    updatedAt: "2026-08-31T17:55:00.000Z",
    expiresAt: "2026-08-31T18:25:00.000Z",
    stale: false,
    category: "cloudy"
  },
  calendar: [],
  tasks: [],
  reminders: [],
  headlines: [],
  portfolio: null,
  photo: null,
  recipe: null,
  household: { summary: "No household activity", peopleHome: 0, lightsOn: 0 }
};

const liveWeather: WeatherSnapshot = {
  locationLabel: "Tacoma",
  temperatureF: 72,
  apparentTemperatureF: 72,
  weatherCode: 1,
  highF: 76,
  lowF: 58,
  updatedAt: "2026-09-01T12:00:00.000Z",
  expiresAt: "2026-09-01T12:30:00.000Z",
  stale: false
};

const liveNews: NewsSnapshot = {
  items: Array.from({ length: 8 }, (_, index) => ({
    id: `news-${index}`,
    title: `Headline ${index}`,
    source: "Example News",
    publishedAt: "2026-09-01T11:00:00.000Z",
    url: `https://example.com/news/${index}`,
    summary: `Summary ${index}`
  })),
  updatedAt: "2026-09-01T12:00:00.000Z",
  stale: false
};

const photo: PhotoItem = {
  id: "photo-1",
  name: "Living room.jpg",
  url: "walltouch-media://photo/photo-1"
};

const recipe: Recipe = {
  id: "pasta-night",
  title: "Pasta night",
  description: "Fast pantry pasta",
  minutes: 25,
  servings: 4,
  ingredients: ["Pasta"],
  steps: ["Cook pasta"],
  sourceUrl: "",
  updatedAt: "2026-09-01T11:00:00.000Z"
};

const informationProjection: InformationTodayProjection = {
  generatedAt: "2026-09-01T12:05:00.000Z",
  calendar: [{
    id: "design-review",
    source: "google",
    calendarId: "work-calendar",
    calendarLabel: "Work",
    title: "Design review",
    notes: "Review calendar integration",
    startAt: "2026-09-01T13:00:00.000Z",
    endAt: "2026-09-01T14:00:00.000Z",
    allDay: false,
    location: "Studio",
    canEdit: true,
    canDelete: true,
    canMove: true,
    syncState: "live"
  }],
  tasks: [{
    id: "buy-milk",
    source: "local",
    taskListId: "local-inbox",
    taskListLabel: "Inbox",
    title: "Buy milk",
    notes: "2%",
    dueDate: "2026-09-01",
    completed: false,
    important: true,
    canEdit: true,
    canDelete: true,
    canReorder: true,
    syncState: "local"
  }],
  reminders: [{
    id: "take-break",
    source: "local",
    title: "Take a break",
    notes: "Step outside",
    dueAt: "2026-09-01T15:00:00.000Z",
    completed: false,
    checklistId: null,
    canEdit: true,
    canDelete: true,
    syncState: "local"
  }]
};

function makeHarness(
  sourceOverrides: Partial<DashboardSources> = {},
  cacheResult: { source: "primary" | "backup" | "default"; value: TodaySnapshot } = {
    source: "primary",
    value: cachedToday
  },
  projectInformation?: () => InformationTodayProjection,
  timeZone = "America/Los_Angeles"
) {
  const sources: DashboardSources = {
    weather: vi.fn(async () => liveWeather),
    news: vi.fn(async () => liveNews),
    photos: vi.fn(async () => [photo]),
    recipes: vi.fn(async () => [recipe]),
    ...sourceOverrides
  };
  const cache = {
    readWithSource: vi.fn(async () => structuredClone(cacheResult)),
    write: vi.fn<(value: TodaySnapshot) => Promise<void>>(async () => undefined)
  };
  const providers = new ProviderCoordinator();
  const service = new DashboardService({
    cache,
    providers,
    sources,
    now: () => new Date("2026-09-01T12:00:00.000Z"),
    locale: "en-US",
    timeZone,
    ...(projectInformation ? { localSources: { projectInformation } } : {})
  });
  return { cache, providers, service, sources };
}

describe("DashboardService", () => {
  it.each(["primary", "backup"] as const)("uses the current system zone when restoring a %s cache from another time zone", async (source) => {
    const saved: TodaySnapshot = {
      ...cachedToday,
      calendar: [{ id: "meeting", title: "Planning", startAt: "2026-09-15T19:40:00Z", endAt: "2026-09-15T20:10:00Z", allDay: false, location: null }],
      tasks: [{ id: "task", title: "Shopping", dueDate: "2026-09-15", completed: false, important: false, source: "google" }]
    };
    const { service } = makeHarness({}, { source, value: saved }, undefined, "America/New_York");
    const publications: TodaySnapshot[] = [];
    service.subscribe(value => publications.push(value));

    const today = await service.loadCached();
    const updatedAt = "2026-09-15T14:36:00Z";
    const model = buildTodayViewModel({ now: new Date("2026-09-15T14:40:00Z"), snapshot: {
      ...todayProofSnapshot,
      today,
      connections: { ...todayProofSnapshot.connections, calendar: { state: "live", updatedAt }, tasks: { state: "live", updatedAt } }
    } });

    expect(model.hero.time).toBe("10:40 AM");
    expect(model.schedule.entries[0]?.meta).toBe("Today · 3:40 PM");
    expect(model.schedule.state.ageLabel).toBe("Updated 10:36 AM");
    expect(model.tasks.state.ageLabel).toBe("Updated 10:36 AM");
    expect(model.tasks.entries[0]?.meta).toBe("Due Sep 15, 2026");
    expect(today).toEqual({ ...saved, timeZone: "America/New_York" });
    expect(publications[0]?.timeZone).toBe("America/New_York");
    await service.replaceInformationProjection(informationProjection);
    expect(service.snapshot().timeZone).toBe("America/New_York");
  });

  it("projects a read-only Robinhood summary into the cached Portfolio route", async () => {
    const portfolio: RobinhoodPortfolioSummary = {
      totalValue: 12_500,
      buyingPower: 1_250,
      assetClassValues: [{ assetClass: "stocks", value: 12_500 }],
      change: null,
      changePercent: null,
      currency: "USD",
      asOf: "2026-09-01T12:00:00.000Z"
    };
    const { service, providers } = makeHarness({ portfolio: vi.fn(async () => portfolio) });
    await service.loadCached();

    await service.refreshAll();

    expect(service.snapshot().portfolio).toEqual({
      value: 12_500,
      buyingPower: 1_250,
      assetClassValues: [{ assetClass: "stocks", value: 12_500 }],
      change: null,
      changePercent: null,
      currency: "USD",
      asOf: portfolio.asOf
    });
    expect(providers.snapshot().portfolio).toEqual({ state: "live", updatedAt: portfolio.asOf });
  });

  it("accepts an already-confirmed connect result without issuing a second provider request", async () => {
    const portfolio: RobinhoodPortfolioSummary = {
      totalValue: 500,
      buyingPower: 75,
      assetClassValues: [{ assetClass: "cash", value: 500 }],
      change: null,
      changePercent: null,
      currency: "USD",
      asOf: "2026-09-01T12:00:00.000Z"
    };
    const source = vi.fn(async () => portfolio);
    const { service } = makeHarness({ portfolio: source });
    await service.loadCached();

    await service.acceptPortfolio(portfolio);

    expect(service.snapshot().portfolio).toMatchObject({ value: 500, buyingPower: 75 });
    expect(source).not.toHaveBeenCalled();
  });

  it("keeps a cached portfolio honest when authorization is absent", async () => {
    const cachedPortfolio: TodaySnapshot = {
      ...cachedToday,
      portfolio: {
        value: 12_500,
        buyingPower: 1_250,
        assetClassValues: [{ assetClass: "stocks", value: 12_500 }],
        change: null,
        changePercent: null,
        currency: "USD",
        asOf: "2026-08-31T18:00:00.000Z"
      }
    };
    const { service, providers } = makeHarness({
      portfolio: vi.fn(async () => { throw new RobinhoodServiceError("authorization-required"); })
    }, { source: "primary", value: cachedPortfolio });
    await service.loadCached();

    await service.refreshAll();

    expect(service.snapshot().portfolio).toEqual(cachedPortfolio.portfolio);
    expect(providers.snapshot().portfolio).toEqual({
      state: "needs-action",
      updatedAt: cachedPortfolio.portfolio?.asOf,
      message: "Connect Robinhood in Settings"
    });
  });

  it("reprojects information, photo, and recipe local sources in one Today write", async () => {
    const projection = {
      ...informationProjection,
      tasks: [{ ...informationProjection.tasks[0]!, title: "Buy oat milk" }]
    };
    const { cache, service } = makeHarness(
      {},
      { source: "default", value: { ...cachedToday, photo: null, recipe: null } },
      () => projection
    );
    await service.loadCached();
    cache.write.mockClear();

    await service.reprojectLocalSources();

    expect(service.snapshot()).toMatchObject({
      calendar: [{ id: "design-review" }],
      tasks: [{ id: "buy-milk", title: "Buy oat milk" }],
      reminders: [{ id: "take-break" }],
      photo: { id: "photo-1", title: "Living room.jpg" },
      recipe: { id: "pasta-night", title: "Pasta night" }
    });
    expect(cache.write).toHaveBeenCalledTimes(1);
  });

  it("replaces the committed information projection together without clobbering other Today fields", async () => {
    const starting = {
      ...cachedToday,
      headlines: [liveNews.items[0]!],
      household: { summary: "Dinner soon", peopleHome: 2, lightsOn: 4 }
    };
    const { cache, service } = makeHarness({}, { source: "primary", value: starting });
    await service.loadCached();

    await service.replaceInformationProjection(informationProjection);

    expect(service.snapshot()).toMatchObject({
      calendar: [{
        id: "design-review",
        title: "Design review",
        startAt: "2026-09-01T13:00:00.000Z",
        endAt: "2026-09-01T14:00:00.000Z",
        allDay: false,
        location: "Studio"
      }],
      tasks: [{
        id: "buy-milk",
        title: "Buy milk",
        dueDate: "2026-09-01",
        completed: false,
        important: true,
        source: "local"
      }],
      reminders: [{ id: "take-break", title: "Take a break", dueAt: "2026-09-01T15:00:00.000Z" }],
      headlines: [liveNews.items[0]!],
      household: { summary: "Dinner soon", peopleHome: 2, lightsOn: 4 }
    });
    expect(cache.write).toHaveBeenCalledTimes(1);
  });

  it("loads valid cached Today without starting live sources", async () => {
    const { service, sources } = makeHarness();

    await expect(service.loadCached()).resolves.toEqual(cachedToday);
    expect(sources.weather).not.toHaveBeenCalled();
    expect(sources.news).not.toHaveBeenCalled();
    expect(sources.photos).not.toHaveBeenCalled();
    expect(sources.recipes).not.toHaveBeenCalled();
  });

  it("publishes successful sources independently and retains cached weather on failure", async () => {
    const weather = deferred<WeatherSnapshot>();
    const news = deferred<NewsSnapshot>();
    const { service } = makeHarness({
      weather: vi.fn(() => weather.promise),
      news: vi.fn(() => news.promise),
      photos: vi.fn(async () => []),
      recipes: vi.fn(async () => [])
    });
    const published: TodaySnapshot[] = [];
    service.subscribe((snapshot) => published.push(snapshot));
    await service.loadCached();

    const refresh = service.refreshAll();
    news.resolve(liveNews);
    await vi.waitFor(() => expect(published.at(-1)?.headlines).toEqual(liveNews.items.slice(0, 6)));
    weather.reject(new Error("offline"));
    await refresh;

    expect(service.snapshot().weather).toEqual(cachedToday.weather);
    expect(service.connections().weather.state).toBe("stale");
    expect(service.snapshot().headlines).toEqual(liveNews.items.slice(0, 6));
  });

  it("maps a network weather failure with no fallback to offline", async () => {
    const noWeather = { ...cachedToday, weather: null };
    const { providers, service } = makeHarness(
      { weather: vi.fn(async () => { throw new WeatherServiceError("NETWORK_FAILURE"); }) },
      { source: "default", value: noWeather }
    );
    await service.loadCached();

    await providers.refresh("weather");

    expect(service.connections().weather).toEqual({
      state: "offline",
      updatedAt: null,
      message: "NETWORK_FAILURE"
    });
  });

  it.each([
    "ENCRYPTION_UNAVAILABLE",
    "LOCATION_UNAVAILABLE",
    "SELECTION_INVALID",
    "INVALID_QUERY"
  ] as const)("maps actionable weather failure %s to needs-action", async (code) => {
    const noWeather = { ...cachedToday, weather: null };
    const { providers, service } = makeHarness(
      { weather: vi.fn(async () => { throw new WeatherServiceError(code); }) },
      { source: "default", value: noWeather }
    );
    await service.loadCached();

    await providers.refresh("weather");

    expect(service.connections().weather).toEqual({ state: "needs-action", updatedAt: null, message: code });
  });

  it.each(["API_INVALID", "STORAGE_INVALID"] as const)(
    "maps non-actionable weather failure %s to error",
    async (code) => {
      const noWeather = { ...cachedToday, weather: null };
      const { providers, service } = makeHarness(
        { weather: vi.fn(async () => { throw new WeatherServiceError(code); }) },
        { source: "default", value: noWeather }
      );
      await service.loadCached();

      await providers.refresh("weather");

      expect(service.connections().weather).toEqual({ state: "error", updatedAt: null, message: code });
    }
  );

  it("maps a malformed weather snapshot with no fallback to error", async () => {
    const noWeather = { ...cachedToday, weather: null };
    const malformed = { ...liveWeather, temperatureF: Number.POSITIVE_INFINITY };
    const { providers, service } = makeHarness(
      { weather: vi.fn(async () => malformed) },
      { source: "default", value: noWeather }
    );
    await service.loadCached();

    await providers.refresh("weather");

    expect(service.connections().weather.state).toBe("error");
    expect(service.snapshot().weather).toBeNull();
  });

  it("retains validated weather as stale for any WeatherServiceError", async () => {
    const { providers, service } = makeHarness({
      weather: vi.fn(async () => { throw new WeatherServiceError("LOCATION_UNAVAILABLE"); })
    });
    await service.loadCached();

    await providers.refresh("weather");

    expect(service.snapshot().weather).toEqual(cachedToday.weather);
    expect(service.connections().weather.state).toBe("stale");
  });

  it("retains fallback headlines for a resolved stale empty NewsService result", async () => {
    const starting = { ...cachedToday, headlines: [liveNews.items[0]!] };
    const staleNews: NewsSnapshot = { items: [], updatedAt: null, stale: true, error: "offline" };
    const { cache, providers, service } = makeHarness(
      { news: vi.fn(async () => staleNews) },
      { source: "primary", value: starting }
    );
    await service.loadCached();

    await providers.refresh("news");

    expect(service.snapshot().headlines).toEqual(starting.headlines);
    expect(service.connections().news).toEqual({ state: "stale", updatedAt: null, message: "offline" });
    expect(cache.write).not.toHaveBeenCalled();
  });

  it("maps a resolved stale empty NewsService result with no fallback to offline", async () => {
    const staleNews: NewsSnapshot = { items: [], updatedAt: null, stale: true, error: "offline" };
    const { cache, providers, service } = makeHarness(
      { news: vi.fn(async () => staleNews) },
      { source: "default", value: cachedToday }
    );
    await service.loadCached();

    await providers.refresh("news");

    expect(service.snapshot().headlines).toEqual([]);
    expect(service.connections().news).toEqual({ state: "offline", updatedAt: null, message: "offline" });
    expect(cache.write).not.toHaveBeenCalled();
  });

  it("accepts nonempty validated stale news cache from the source", async () => {
    const staleNews: NewsSnapshot = {
      items: [liveNews.items[0]!],
      updatedAt: liveNews.updatedAt,
      stale: true,
      error: "offline"
    };
    const { cache, providers, service } = makeHarness(
      { news: vi.fn(async () => staleNews) },
      { source: "default", value: cachedToday }
    );
    await service.loadCached();

    await providers.refresh("news");

    expect(service.snapshot().headlines).toEqual(staleNews.items);
    expect(service.connections().news.state).toBe("stale");
    expect(cache.write).toHaveBeenCalledTimes(1);
  });

  it("maps a malformed resolved news snapshot to error", async () => {
    const malformed = { items: [], updatedAt: null, stale: "yes", error: "offline" } as unknown as NewsSnapshot;
    const { providers, service } = makeHarness(
      { news: vi.fn(async () => malformed) },
      { source: "default", value: cachedToday }
    );
    await service.loadCached();

    await providers.refresh("news");

    expect(service.connections().news.state).toBe("error");
  });

  it("retains fallback headlines but reports error for a malformed resolved news snapshot", async () => {
    const starting = { ...cachedToday, headlines: [liveNews.items[0]!] };
    const malformed = { items: [], updatedAt: null, stale: "yes", error: "offline" } as unknown as NewsSnapshot;
    const { cache, providers, service } = makeHarness(
      { news: vi.fn(async () => malformed) },
      { source: "primary", value: starting }
    );
    await service.loadCached();

    await providers.refresh("news");

    expect(service.snapshot().headlines).toEqual(starting.headlines);
    expect(service.connections().news.state).toBe("error");
    expect(cache.write).not.toHaveBeenCalled();
  });

  it("derives weather category and maps local photo and recipe values", async () => {
    const { service } = makeHarness();
    await service.loadCached();

    await service.refreshAll();

    expect(service.snapshot().weather?.category).toBe("partly-cloudy");
    expect(service.snapshot().photo).toEqual({
      id: "photo-1",
      title: "Living room.jpg",
      assetUrl: "walltouch-media://photo/photo-1",
      capturedAt: null
    });
    expect(service.snapshot().recipe).toEqual({
      id: "pasta-night",
      title: "Pasta night",
      description: "Fast pantry pasta",
      minutes: 25,
      servings: 4,
      sourceUrl: ""
    });
  });

  it("treats no configured photo folder and an empty recipe library as neutral empty fields", async () => {
    const starting = structuredClone(cachedToday);
    starting.photo = {
      id: "old-photo",
      title: "Old photo",
      assetUrl: "walltouch-media://photo/old-photo",
      capturedAt: null
    };
    starting.recipe = {
      id: "old-recipe",
      title: "Old recipe",
      description: "Old",
      minutes: 10,
      servings: 1,
      sourceUrl: ""
    };
    const { service } = makeHarness(
      { photos: vi.fn(async () => []), recipes: vi.fn(async () => []) },
      { source: "primary", value: starting }
    );
    await service.loadCached();

    await service.refreshAll();

    expect(service.snapshot().photo).toBeNull();
    expect(service.snapshot().recipe).toBeNull();
    expect(service.connections().photos.state).toBe("needs-action");
  });

  it("recovers an invalid cache result to a validated empty Today value", async () => {
    const invalid = { ...cachedToday, household: { activeLights: -1 } } as unknown as TodaySnapshot;
    const { cache, service } = makeHarness({}, { source: "primary", value: invalid });

    const loaded = await service.loadCached();

    expect(loaded).toEqual({
      generatedAt: "2026-09-01T12:00:00.000Z",
      locale: "en-US",
      timeZone: "America/Los_Angeles",
      weather: null,
      calendar: [],
      tasks: [],
      reminders: [],
      headlines: [],
      portfolio: null,
      photo: null,
      recipe: null,
      household: { summary: "No household activity", peopleHome: 0, lightsOn: 0 }
    });
    expect(cache.write).not.toHaveBeenCalled();
  });

  it("does not label a default document as restored cached weather", async () => {
    const { service } = makeHarness(
      {
        weather: vi.fn(async () => {
          throw new WeatherServiceError("NETWORK_FAILURE");
        }),
        news: vi.fn(async () => ({ items: [], updatedAt: null, stale: false })),
        photos: vi.fn(async () => []),
        recipes: vi.fn(async () => [])
      },
      { source: "default", value: cachedToday }
    );
    await service.loadCached();

    await service.refreshAll();

    expect(service.connections().weather.state).toBe("offline");
  });

  it("writes only validated snapshots after an actual domain change", async () => {
    const unchangedNews: NewsSnapshot = { items: [], updatedAt: null, stale: false };
    const noWeatherToday = { ...cachedToday, weather: null };
    const { cache, service } = makeHarness(
      {
        weather: vi.fn(async () => {
          throw new Error("offline");
        }),
        news: vi.fn(async () => unchangedNews),
        photos: vi.fn(async () => []),
        recipes: vi.fn(async () => [])
      },
      { source: "default", value: noWeatherToday }
    );
    await service.loadCached();

    await service.refreshAll();

    expect(cache.write).not.toHaveBeenCalled();
  });

  it("does not clear successful data when another source returns invalid data", async () => {
    const { cache, service } = makeHarness({
      weather: vi.fn(async () => liveWeather),
      news: vi.fn(async () => ({ ...liveNews, items: [{ ...liveNews.items[0]!, url: "file:///forbidden" }] }))
    });
    await service.loadCached();

    await service.refreshAll();

    expect(service.snapshot().weather?.temperatureF).toBe(72);
    expect(service.snapshot().headlines).toEqual([]);
    expect(service.connections().news.state).toBe("error");
    for (const [value] of cache.write.mock.calls) {
      expect(value.headlines).toEqual([]);
    }
  });

  it("retains cached local fields when source ports return non-array values", async () => {
    const starting = structuredClone(cachedToday);
    starting.photo = {
      id: "old-photo",
      title: "Old photo",
      assetUrl: "walltouch-media://photo/old-photo",
      capturedAt: null
    };
    starting.recipe = {
      id: "old-recipe",
      title: "Old recipe",
      description: "Old",
      minutes: 10,
      servings: 1,
      sourceUrl: ""
    };
    const { service } = makeHarness(
      {
        photos: vi.fn(async () => ({ invalid: true }) as unknown as readonly PhotoItem[]),
        recipes: vi.fn(async () => ({ invalid: true }) as unknown as readonly Recipe[])
      },
      { source: "backup", value: starting }
    );
    await service.loadCached();

    await service.refreshAll();

    expect(service.snapshot().photo).toEqual(starting.photo);
    expect(service.snapshot().recipe).toEqual(starting.recipe);
    expect(service.connections().photos.state).toBe("stale");
  });

  it("publishes frozen copies that cannot mutate service state", async () => {
    const { service } = makeHarness();
    const published: TodaySnapshot[] = [];
    service.subscribe((snapshot) => published.push(snapshot));
    await service.loadCached();

    expect(() => {
      (published[0]!.household as { summary: string }).summary = "mutated";
    }).toThrow();
    expect(() => {
      (service.snapshot().calendar as unknown[]).push({});
    }).toThrow();
    expect(service.snapshot().household.summary).toBe("No household activity");
  });

  it("isolates throwing and unsubscribing observers after a committed refresh", async () => {
    const noWeather = { ...cachedToday, weather: null };
    const { cache, providers, service } = makeHarness({}, { source: "default", value: noWeather });
    await service.loadCached();
    const calls: string[] = [];
    let unsubscribeLater: () => void = () => undefined;
    service.subscribe(() => {
      calls.push("throwing");
      throw new Error("dashboard observer failed");
    });
    service.subscribe(() => {
      calls.push("unsubscribing");
      unsubscribeLater();
    });
    unsubscribeLater = service.subscribe(() => calls.push("later"));

    await expect(providers.refresh("weather")).resolves.toEqual({
      state: "live",
      updatedAt: liveWeather.updatedAt
    });

    expect(service.snapshot().weather?.temperatureF).toBe(72);
    expect(service.connections().weather.state).toBe("live");
    expect(cache.write).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["throwing", "unsubscribing", "later"]);
  });

  it("retains both fields when opposite-order sources commit through delayed writes", async () => {
    const weather = deferred<WeatherSnapshot>();
    const news = deferred<NewsSnapshot>();
    const noWeather = { ...cachedToday, weather: null };
    const { cache, service } = makeHarness(
      {
        weather: vi.fn(() => weather.promise),
        news: vi.fn(() => news.promise),
        photos: vi.fn(async () => []),
        recipes: vi.fn(async () => [])
      },
      { source: "default", value: noWeather }
    );
    const pendingWrites: Deferred<void>[] = [];
    cache.write.mockImplementation(() => {
      const pending = deferred<void>();
      pendingWrites.push(pending);
      return pending.promise;
    });
    await service.loadCached();

    const refresh = service.refreshAll();
    news.resolve(liveNews);
    await vi.waitFor(() => expect(cache.write).toHaveBeenCalledTimes(1));
    weather.resolve(liveWeather);
    pendingWrites[0]!.resolve();
    await vi.waitFor(() => expect(cache.write).toHaveBeenCalledTimes(2));
    const secondWrite = cache.write.mock.calls[1]![0];
    expect(secondWrite.headlines).toEqual(liveNews.items.slice(0, 6));
    expect(secondWrite.weather?.temperatureF).toBe(72);
    pendingWrites[1]!.resolve();
    await refresh;

    expect(service.snapshot().headlines).toEqual(liveNews.items.slice(0, 6));
    expect(service.snapshot().weather?.temperatureF).toBe(72);
  });
});
