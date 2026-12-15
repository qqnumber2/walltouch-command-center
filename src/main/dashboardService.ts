import { isDeepStrictEqual } from "node:util";
import {
  connectionStatusSchema,
  todaySnapshotSchema,
  type ConnectionSnapshot,
  type NewsSnapshot,
  type PhotoItem,
  type Recipe,
  type TodaySnapshot
} from "../shared/contracts";
import {
  informationTodayProjectionSchema,
  type InformationTodayProjection
} from "../shared/information";
import {
  weatherCategoryForCode,
  weatherSnapshotSchema,
  type WeatherSnapshot
} from "../shared/weather";
import type { AtomicJsonStore } from "./storage";
import {
  ProviderCoordinator,
  type ProviderRefreshResult
} from "./providerCoordinator";
import { WeatherServiceError } from "./weather";
import { robinhoodPortfolioSummarySchema, type RobinhoodPortfolioSummary } from "../shared/robinhood";
import { RobinhoodServiceError } from "./robinhoodService";

export interface DashboardSources {
  weather(): Promise<WeatherSnapshot>;
  news(): Promise<NewsSnapshot>;
  photos(): Promise<readonly PhotoItem[]>;
  recipes(): Promise<readonly Recipe[]>;
  portfolio?(): Promise<RobinhoodPortfolioSummary>;
}

export interface DashboardLocalSources {
  projectInformation(): InformationTodayProjection;
}

export interface DashboardServiceOptions {
  readonly cache: Pick<AtomicJsonStore<TodaySnapshot>, "readWithSource" | "write">;
  readonly providers: ProviderCoordinator;
  readonly sources: DashboardSources;
  readonly now: () => Date;
  readonly locale: string;
  readonly timeZone: string;
  readonly localSources?: DashboardLocalSources;
}

export class DashboardService {
  private readonly listeners = new Set<(snapshot: TodaySnapshot) => void>();
  private current: TodaySnapshot;
  private updateQueue: Promise<void> = Promise.resolve();
  private weatherAvailable = false;
  private newsAvailable = false;
  private photoAvailable = false;
  private portfolioAvailable = false;

  constructor(private readonly options: DashboardServiceOptions) {
    this.current = emptyToday(options.now(), options.locale, options.timeZone);
    options.providers.register({ id: "weather", refresh: () => this.refreshWeather() });
    options.providers.register({ id: "news", refresh: () => this.refreshNews() });
    options.providers.register({ id: "photos", refresh: () => this.refreshPhotos() });
    if (options.sources.portfolio) options.providers.register({ id: "portfolio", refresh: () => this.refreshPortfolio() });
  }

  async loadCached(): Promise<TodaySnapshot> {
    const cached = await this.options.cache.readWithSource();
    const parsed = todaySnapshotSchema.safeParse(cached.value);
    this.current = parsed.success
      // Cached provider data survives a clock/zone correction; display settings
      // belong to this device now, not to the environment that wrote the cache.
      ? { ...parsed.data, locale: this.options.locale, timeZone: this.options.timeZone }
      : emptyToday(this.options.now(), this.options.locale, this.options.timeZone);
    const restored = parsed.success && cached.source !== "default";
    this.weatherAvailable = restored && this.current.weather !== null;
    this.newsAvailable = restored && this.current.headlines.length > 0;
    this.photoAvailable = restored && this.current.photo !== null;
    this.portfolioAvailable = restored && this.current.portfolio !== null;
    this.publish();
    return this.snapshot();
  }

  async refreshAll(): Promise<void> {
    const refreshes: Promise<unknown>[] = [
      this.options.providers.refresh("weather"),
      this.options.providers.refresh("news"),
      this.options.providers.refresh("photos"),
      this.refreshRecipes()
    ];
    if (this.options.sources.portfolio) refreshes.push(this.options.providers.refresh("portfolio"));
    await Promise.allSettled(refreshes);
  }

  snapshot(): TodaySnapshot {
    return immutableClone(this.current);
  }

  connections(): ConnectionSnapshot {
    return this.options.providers.snapshot();
  }

  subscribe(listener: (snapshot: TodaySnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  replaceInformationProjection(projection: InformationTodayProjection): Promise<void> {
    return this.enqueue(async () => {
      const parsed = informationTodayProjectionSchema.parse(projection);
      const calendar = parsed.calendar.map(({ id, title, startAt, endAt, allDay, location }) => ({
        id, title, startAt, endAt, allDay, location
      }));
      const tasks = parsed.tasks.map(({ id, title, dueDate, completed, important, source }) => ({
        id, title, dueDate, completed, important, source
      }));
      const reminders = parsed.reminders.map(({ id, title, dueAt }) => ({ id, title, dueAt }));
      if (isDeepStrictEqual(this.current.calendar, calendar)
        && isDeepStrictEqual(this.current.tasks, tasks)
        && isDeepStrictEqual(this.current.reminders, reminders)) return;
      const candidate = todaySnapshotSchema.parse({
        ...this.current,
        calendar,
        tasks,
        reminders,
        generatedAt: this.options.now().toISOString()
      });
      await this.options.cache.write(candidate);
      this.current = candidate;
      this.publish();
    });
  }

  async acceptPortfolio(rawSummary: RobinhoodPortfolioSummary): Promise<TodaySnapshot> {
    const summary = robinhoodPortfolioSummarySchema.parse(rawSummary);
    await this.replaceField("portfolio", portfolioProjection(summary));
    this.portfolioAvailable = true;
    return this.snapshot();
  }

  reprojectLocalSources(): Promise<void> {
    return this.enqueue(async () => {
      const projection = this.options.localSources?.projectInformation();
      const parsed = projection === undefined ? undefined : informationTodayProjectionSchema.parse(projection);
      const [photos, recipes] = await Promise.all([this.options.sources.photos(), this.options.sources.recipes()]);
      if (!Array.isArray(photos) || !Array.isArray(recipes)) throw new Error("Invalid local Dashboard source");
      const firstPhoto = photos[0];
      const photo = firstPhoto
        ? { id: firstPhoto.id, title: firstPhoto.name, assetUrl: firstPhoto.url, capturedAt: null }
        : null;
      const firstRecipe = recipes[0];
      const recipe = firstRecipe
        ? {
          id: firstRecipe.id,
          title: firstRecipe.title,
          description: firstRecipe.description,
          minutes: firstRecipe.minutes,
          servings: firstRecipe.servings,
          sourceUrl: firstRecipe.sourceUrl
        }
        : null;
      const calendar = parsed === undefined ? this.current.calendar : parsed.calendar.map(({ id, title, startAt, endAt, allDay, location }) => ({
        id, title, startAt, endAt, allDay, location
      }));
      const tasks = parsed === undefined ? this.current.tasks : parsed.tasks.map(({ id, title, dueDate, completed, important, source }) => ({
        id, title, dueDate, completed, important, source
      }));
      const reminders = parsed === undefined ? this.current.reminders : parsed.reminders.map(({ id, title, dueAt }) => ({ id, title, dueAt }));
      this.photoAvailable = photo !== null;
      if (isDeepStrictEqual(this.current.calendar, calendar)
        && isDeepStrictEqual(this.current.tasks, tasks)
        && isDeepStrictEqual(this.current.reminders, reminders)
        && isDeepStrictEqual(this.current.photo, photo)
        && isDeepStrictEqual(this.current.recipe, recipe)) return;
      const candidate = todaySnapshotSchema.parse({
        ...this.current,
        calendar,
        tasks,
        reminders,
        photo,
        recipe,
        generatedAt: this.options.now().toISOString()
      });
      await this.options.cache.write(candidate);
      this.current = candidate;
      this.publish();
    });
  }

  private enqueue(operation: () => Promise<void>): Promise<void> {
    const result = this.updateQueue.then(operation, operation);
    this.updateQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private async refreshWeather(): Promise<ProviderRefreshResult> {
    try {
      const weather = weatherSnapshotSchema.parse(await this.options.sources.weather());
      const status = connectionStatusSchema.parse({
        state: weather.stale ? "stale" : "live",
        updatedAt: weather.updatedAt,
        ...(weather.errorCode ? { message: weather.errorCode } : {})
      });
      await this.replaceField("weather", {
        ...weather,
        category: weatherCategoryForCode(weather.weatherCode)
      });
      this.weatherAvailable = true;
      return status as ProviderRefreshResult;
    } catch (error) {
      if (this.weatherAvailable && this.current.weather) {
        return {
          state: "stale",
          updatedAt: this.current.weather.updatedAt,
          message: errorMessage(error)
        };
      }
      if (error instanceof WeatherServiceError) {
        if (error.code === "NETWORK_FAILURE") {
          return { state: "offline", updatedAt: null, message: error.code };
        }
        if ([
          "ENCRYPTION_UNAVAILABLE",
          "LOCATION_UNAVAILABLE",
          "SELECTION_INVALID",
          "INVALID_QUERY"
        ].includes(error.code)) {
          return { state: "needs-action", updatedAt: null, message: error.code };
        }
      }
      throw error;
    }
  }

  private async refreshNews(): Promise<ProviderRefreshResult> {
    let news: NewsSnapshot;
    try {
      news = await this.options.sources.news();
    } catch (error) {
      if (this.newsAvailable && this.current.headlines.length > 0) {
        return {
          state: "stale",
          updatedAt: null,
          message: errorMessage(error)
        };
      }
      throw error;
    }

    if (!Array.isArray(news.items) || typeof news.stale !== "boolean"
      || (news.error !== undefined && typeof news.error !== "string")) {
      throw new Error("Invalid news response");
    }
    const items = todaySnapshotSchema.shape.headlines.parse(news.items.slice(0, 6));
    const failed = news.stale || news.error !== undefined;
    const message = boundedSourceMessage(news.error);
    if (failed && items.length === 0) {
      if (this.newsAvailable && this.current.headlines.length > 0) {
        return connectionStatusSchema.parse({
          state: "stale",
          updatedAt: news.updatedAt,
          ...(message ? { message } : {})
        }) as ProviderRefreshResult;
      }
      return connectionStatusSchema.parse({
        state: "offline",
        updatedAt: news.updatedAt,
        ...(message ? { message } : {})
      }) as ProviderRefreshResult;
    }

    const status = connectionStatusSchema.parse({
      state: failed ? "stale" : "live",
      updatedAt: news.updatedAt,
      ...(message ? { message } : {})
    });
    await this.replaceField("headlines", items);
    this.newsAvailable = items.length > 0;
    return status as ProviderRefreshResult;
  }

  private async refreshPhotos(): Promise<ProviderRefreshResult> {
    try {
      const photos = await this.options.sources.photos();
      if (!Array.isArray(photos)) throw new Error("Invalid photos response");
      const first = photos[0];
      const photo = first
        ? { id: first.id, title: first.name, assetUrl: first.url, capturedAt: null }
        : null;
      await this.replaceField("photo", photo);
      this.photoAvailable = photo !== null;
      return photo
        ? { state: "live", updatedAt: this.options.now().toISOString() }
        : { state: "needs-action", updatedAt: null, message: "Choose a photo folder" };
    } catch (error) {
      if (this.photoAvailable && this.current.photo) {
        return { state: "stale", updatedAt: null, message: errorMessage(error) };
      }
      throw error;
    }
  }

  private async refreshPortfolio(): Promise<ProviderRefreshResult> {
    try {
      const summary = robinhoodPortfolioSummarySchema.parse(await this.options.sources.portfolio!());
      await this.replaceField("portfolio", portfolioProjection(summary));
      this.portfolioAvailable = true;
      return { state: "live", updatedAt: summary.asOf };
    } catch (error) {
      if (error instanceof RobinhoodServiceError && error.reason === "authorization-required") {
        return {
          state: "needs-action",
          updatedAt: this.current.portfolio?.asOf ?? null,
          message: "Connect Robinhood in Settings"
        };
      }
      if (this.portfolioAvailable && this.current.portfolio) {
        return {
          state: "stale",
          updatedAt: this.current.portfolio.asOf,
          message: "Robinhood is temporarily unavailable"
        };
      }
      throw error;
    }
  }

  private async refreshRecipes(): Promise<void> {
    try {
      const recipes = await this.options.sources.recipes();
      if (!Array.isArray(recipes)) throw new Error("Invalid recipes response");
      const first = recipes[0];
      await this.replaceField("recipe", first
        ? {
          id: first.id,
          title: first.title,
          description: first.description,
          minutes: first.minutes,
          servings: first.servings,
          sourceUrl: first.sourceUrl
        }
        : null);
    } catch {
      // The last validated recipe remains available.
    }
  }

  private replaceField<K extends "weather" | "headlines" | "portfolio" | "photo" | "recipe">(
    field: K,
    value: TodaySnapshot[K]
  ): Promise<void> {
    return this.enqueue(async () => {
      if (isDeepStrictEqual(this.current[field], value)) return;
      const candidate = todaySnapshotSchema.parse({
        ...this.current,
        [field]: value,
        generatedAt: this.options.now().toISOString()
      });
      await this.options.cache.write(candidate);
      this.current = candidate;
      this.publish();
    });
  }

  private publish(): void {
    const validated = todaySnapshotSchema.parse(this.current);
    const snapshot = immutableClone(validated);
    for (const listener of [...this.listeners]) {
      try {
        listener(snapshot);
      } catch {
        // Observer failures cannot change a committed Today value or provider outcome.
      }
    }
  }
}

function emptyToday(now: Date, locale: string, timeZone: string): TodaySnapshot {
  return todaySnapshotSchema.parse({
    generatedAt: now.toISOString(),
    locale,
    timeZone,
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
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim() ? error.message : "Provider refresh failed";
}

function portfolioProjection(summary: RobinhoodPortfolioSummary): NonNullable<TodaySnapshot["portfolio"]> {
  return {
    value: summary.totalValue,
    ...(summary.holdings === undefined ? {} : { holdings: summary.holdings }),
    ...(summary.holdingsState === undefined ? {} : { holdingsState: summary.holdingsState }),
    buyingPower: summary.buyingPower,
    assetClassValues: summary.assetClassValues,
    change: summary.change,
    changePercent: summary.changePercent,
    currency: summary.currency,
    asOf: summary.asOf
  };
}

function boundedSourceMessage(value: string | undefined): string | undefined {
  const bounded = value?.trim().slice(0, 160).trim();
  return bounded || undefined;
}

function immutableClone<T>(value: T): T {
  return deepFreeze(structuredClone(value));
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}
