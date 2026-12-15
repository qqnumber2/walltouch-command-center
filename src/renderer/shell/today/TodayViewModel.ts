import type { ConnectionSnapshot, RecipeImageResult, TodaySnapshot, WallTouchSnapshot } from "../../../shared/contracts";
import { weatherCategoryForCode } from "../../../shared/weather";
import { defaultHistoryRange, historyGeometry, samplesInRange, type PriceHistoryRange } from "../portfolio/portfolioCharts";

export type CompactState = Readonly<{
  tone: "quiet" | "updating" | "attention";
  label: string;
  ageLabel: string | null;
  action: "settings" | null;
}>;

export type TodayEntry = Readonly<{
  id: string;
  title: string;
  meta: string;
  source: "local" | "google" | null;
}>;

export type TodayScheduleEntry = TodayEntry & Readonly<{ kind: "calendar" | "reminder" }>;

export type TodayQuickControl = TodayEntry & Readonly<{
  action: Readonly<
    | { kind: "route"; route: "home-control" | "media" | "settings" }
    | { kind: "activate-scene"; sceneId: string }
  >;
}>;

type PortfolioChartView = Readonly<{ symbol: string; range: PriceHistoryRange; samples: readonly Readonly<{ at: string; value: number }>[] }>;

export type PortfolioView = Readonly<{
  holdings?: readonly Readonly<{ symbol: string; name: string | null; quantity: string; price: string; value: string; dayChange: string; totalChange: string }>[];
  chart?: PortfolioChartView;
  charts?: readonly PortfolioChartView[];
  currency?: string;
  locale?: string;
  historyNote?: string;
  allocation?: readonly Readonly<{ label: string; value: number }>[];
  value: string;
  change: string;
  direction: "up" | "down" | "flat" | "unknown";
  points: readonly [number, number] | null;
  updatedLabel: string;
}>;

export type PortfolioState = Readonly<{ label: string; detail: string }>;

export interface TodayViewModel {
  readonly calendarMonth: Readonly<{
    label: string;
    weekdays: readonly string[];
    days: readonly Readonly<{ date: string; label: string; inMonth: boolean; isToday: boolean }>[];
  }>;
  readonly hero: Readonly<{
    time: string;
    timeParts: readonly Readonly<Intl.DateTimeFormatPart>[];
    period: string;
    date: string;
    weatherLabel: string;
    weatherIsDay: boolean | null;
    temperatureLabel: string | null;
    rangeLabel: string | null;
    weatherUpdatedLabel: string | null;
    forecast: readonly Readonly<{ date: string; dayLabel: string; weatherLabel: string; rangeLabel: string; precipitationLabel: string | null }>[];
    location: string | null;
    online: boolean;
    houseLabel: string;
  }>;
  readonly schedule: Readonly<{
    summary: readonly TodayScheduleEntry[];
    entries: readonly TodayScheduleEntry[];
    horizon: Readonly<{ now: TodayScheduleEntry | null; next: TodayScheduleEntry | null; later: TodayScheduleEntry | null }>;
    state: CompactState;
  }>;
  readonly tasks: Readonly<{ entries: readonly (TodayEntry & { completed: boolean; important: boolean; dueKind: "none" | "date-only" | "instant" })[]; state: CompactState }>;
  readonly signals: Readonly<{ portfolio: PortfolioView | null; portfolioState: PortfolioState; headlines: readonly TodayEntry[]; state: CompactState }>;
  readonly living: Readonly<{ recipe: null | { id: string; title: string; summary: string; meta: string; image: RecipeImageResult | null }; photo: null | { title: string; assetUrl: string } }>;
  readonly quickControls: Readonly<{ items: readonly TodayQuickControl[] }>;
}

export interface BuildTodayViewModelInput {
  readonly now: Date;
  readonly snapshot: WallTouchSnapshot;
  readonly photoAssetOverride?: string;
  readonly recipeImage?: RecipeImageResult | null;
}

type ConnectionStatus = ConnectionSnapshot[keyof ConnectionSnapshot];

function freezeEntries<T>(items: readonly T[]): readonly T[] {
  return Object.freeze(items.map((item) => Object.freeze(item)));
}

function homeControl(snapshot: WallTouchSnapshot): TodayQuickControl {
  const state = snapshot.connections.hue.state;
  const needsSetup = state === "disconnected" || state === "needs-action";
  const title = needsSetup ? "Connect Hue lights" : {
    live: "Hue lights", connecting: "Hue connecting", stale: "Hue cached",
    offline: "Hue offline", error: "Hue unavailable"
  }[state];
  let meta = needsSetup ? "Set up your bridge" : state === "connecting" ? "Looking for your lights"
    : state === "stale" ? "Showing saved light states" : "Open lights to reconnect";
  if (state === "live") {
    const lights = snapshot.smartHome.lights;
    const on = lights.filter(light => light.reachable && light.on).length;
    const off = lights.filter(light => light.reachable && !light.on).length;
    const unavailable = lights.length - on - off;
    meta = lights.length === 0 ? "Bridge connected · No lights found"
      : `${on} on · ${off} off${unavailable ? ` · ${unavailable} unavailable` : ""}`;
  }
  // The legacy household brief contains placeholder presence/light counts.
  // Only report readings backed by the current device connection.
  return Object.freeze({ id: "household", title, meta, source: "local", action: Object.freeze({ kind: "route", route: needsSetup ? "settings" : "home-control" }) });
}

function localHour(now: Date, locale: string, timeZone: string): number {
  const hour = new Intl.DateTimeFormat(locale, { hour: "numeric", hourCycle: "h23", timeZone })
    .formatToParts(now)
    .find((part) => part.type === "hour")?.value;
  return Number(hour ?? 12);
}

function periodForHour(hour: number): string {
  if (hour < 12) return "Morning";
  if (hour < 18) return "Afternoon";
  return "Evening";
}

function connectionAgeLabel(status: ConnectionStatus, locale: string, timeZone: string): string | null {
  if (!status.updatedAt) return null;
  const formatted = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone }).format(new Date(status.updatedAt));
  return `Updated ${formatted}`;
}

function compactState(label: string, status: ConnectionStatus, locale: string, timeZone: string, emptyLabel?: string): CompactState {
  const ageLabel = connectionAgeLabel(status, locale, timeZone);
  switch (status.state) {
    case "live":
      return Object.freeze({ tone: "quiet", label: emptyLabel ?? `${label} live`, ageLabel, action: null });
    case "connecting":
      return Object.freeze({ tone: "updating", label: `${label} updating`, ageLabel, action: null });
    case "stale":
      return Object.freeze({ tone: "attention", label: `${label} cached`, ageLabel, action: null });
    case "disconnected":
    case "needs-action":
      return Object.freeze({ tone: "attention", label: `${label} not connected`, ageLabel: null, action: "settings" });
    case "offline":
    case "error":
      return Object.freeze({ tone: "attention", label: `${label} unavailable`, ageLabel, action: null });
  }
}

function dateTime(iso: string, locale: string, timeZone: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: "short", hour: "numeric", minute: "2-digit", timeZone }).format(new Date(iso));
}

function localDateKey(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit", timeZone }).formatToParts(date);
  return ["year", "month", "day"].map((type) => parts.find((part) => part.type === type)!.value).join("-");
}

function calendarMonth(now: Date, locale: string, timeZone: string): TodayViewModel["calendarMonth"] {
  const today = localDateKey(now, timeZone);
  const [year, month] = today.split("-").map(Number) as [number, number, number];
  // Work with floating dates in UTC after resolving today in the dashboard timezone.
  const first = new Date(Date.UTC(year, month - 1, 1));
  const leadingDays = first.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const cellCount = Math.ceil((leadingDays + daysInMonth) / 7) * 7;
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" });
  const dayFormat = new Intl.NumberFormat(locale, { useGrouping: false });
  return Object.freeze({
    label: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", calendar: "gregory", timeZone: "UTC" }).format(first),
    // Sunday-first matches the editorial daybook reference.
    weekdays: Object.freeze(Array.from({ length: 7 }, (_, index) => weekdayFormat.format(new Date(Date.UTC(2026, 7, 2 + index))))),
    days: freezeEntries(Array.from({ length: cellCount }, (_, index) => {
      const date = new Date(Date.UTC(year, month - 1, 1 - leadingDays + index));
      const key = date.toISOString().slice(0, 10);
      return { date: key, label: dayFormat.format(date.getUTCDate()), inMonth: date.getUTCMonth() === month - 1, isToday: key === today };
    }))
  });
}

function scheduleDate(iso: string, allDay: boolean, now: Date, locale: string, timeZone: string): string {
  // All-day events carry a floating calendar date, not a local midnight instant.
  const date = new Date(allDay ? `${iso.slice(0, 10)}T12:00:00Z` : iso);
  const eventZone = allDay ? "UTC" : timeZone;
  const eventDay = localDateKey(date, eventZone);
  const today = localDateKey(now, timeZone);
  const dayLabel = eventDay === today ? "Today" : new Intl.DateTimeFormat(locale, {
    weekday: "short", month: "short", day: "numeric",
    ...(eventDay.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" as const } : {}),
    timeZone: eventZone
  }).format(date);
  const timeLabel = allDay ? "All day" : new Intl.DateTimeFormat(locale, {
    hour: "numeric", minute: "2-digit", timeZone
  }).format(date);
  return `${dayLabel} · ${timeLabel}`;
}

function dateOnly(date: string, locale: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, day)));
}

function weatherLabel(category: NonNullable<TodaySnapshot["weather"]>["category"] | null): string {
  if (!category || category === "unknown") return "Weather unavailable";
  return category.charAt(0).toUpperCase() + category.slice(1).replaceAll("-", " ");
}

export function buildPortfolioView(portfolio: NonNullable<TodaySnapshot["portfolio"]>, locale: string, options: { readonly timeZone?: string; readonly cached?: boolean } = {}): PortfolioView {
  const currency = new Intl.NumberFormat(locale, { style: "currency", currency: portfolio.currency });
  const updatedAt = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: options.timeZone }).format(new Date(portfolio.asOf));
  const updatedLabel = `${options.cached ? "Cached" : "Updated"} · ${updatedAt}`;
  const amount = (value: number | null): string => value === null ? "Unavailable" : currency.format(value);
  const gain = (value: number | null, percent: number | null): string => {
    const parts = [value === null ? null : `${value >= 0 ? "+" : ""}${currency.format(value)}`, percent === null ? null : `${percent >= 0 ? "+" : ""}${percent.toFixed(2)}%`].filter((item): item is string => item !== null);
    return parts.length === 2 ? `${parts[0]} (${parts[1]})` : parts[0] ?? "Unavailable";
  };
  const rankedHoldings = [...(portfolio.holdings ?? [])].sort((left, right) => (right.value ?? -Infinity) - (left.value ?? -Infinity));
  const charts: PortfolioChartView[] = [];
  for (const holding of rankedHoldings) {
    const history = historyGeometry(holding.priceHistory ?? []);
    if (!history) continue;
    const range = defaultHistoryRange(history.points);
    const samples = samplesInRange(history.points, range).map(({ at, value }) => ({ at, value }));
    if (samples.length < 2) continue;
    charts.push(Object.freeze({ symbol: holding.symbol, range, samples: freezeEntries(samples) }));
  }
  const chart = charts[0];
  const historyNote = chart ? undefined
    : rankedHoldings.some(holding => holding.priceHistoryState === "unsupported") ? "Connection does not provide stock history"
    : rankedHoldings.some(holding => holding.priceHistoryState === "unavailable") ? "Stock history could not load"
    : rankedHoldings.some(holding => (holding.priceHistory?.length ?? 0) > 0) ? "Not enough reported stock history"
    : "Stock history not loaded";
  const allocation = freezeEntries((portfolio.assetClassValues?.map(asset => ({ label: asset.assetClass, value: asset.value }))
    ?? rankedHoldings.map(holding => ({ label: holding.symbol, value: holding.value })))
    .filter((asset): asset is { label: string; value: number } => asset.value !== null && Number.isFinite(asset.value) && asset.value > 0));
  const holdings = rankedHoldings.map(holding => ({
    symbol: holding.symbol, name: holding.name,
    quantity: new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(holding.quantity),
    price: amount(holding.price), value: amount(holding.value),
    dayChange: gain(holding.dayChange, holding.dayChangePercent),
    totalChange: gain(holding.totalChange, holding.totalChangePercent)
  }));
  if (portfolio.change === null || portfolio.changePercent === null) {
    return Object.freeze({
      value: currency.format(portfolio.value),
      holdings,
      chart,
      charts: Object.freeze(charts),
      currency: portfolio.currency,
      locale,
      historyNote,
      allocation,
      change: "Daily change unavailable",
      direction: "unknown",
      points: null,
      updatedLabel
    });
  }
  return Object.freeze({
    value: currency.format(portfolio.value),
    holdings,
    chart,
    charts: Object.freeze(charts),
    currency: portfolio.currency,
    locale,
    historyNote,
    allocation,
    change: `${portfolio.change >= 0 ? "+" : ""}${currency.format(portfolio.change)} (${portfolio.changePercent >= 0 ? "+" : ""}${portfolio.changePercent.toFixed(2)}%)`,
    direction: portfolio.change > 0 ? "up" : portfolio.change < 0 ? "down" : "flat",
    updatedLabel,
    points: Object.freeze([portfolio.value - portfolio.change, portfolio.value]) as readonly [number, number]
  });
}

export function buildPortfolioState(connection: ConnectionSnapshot["portfolio"]): PortfolioState {
  switch (connection.state) {
    case "connecting": return { label: "Loading portfolio…", detail: "Fetching your Robinhood summary." };
    case "needs-action": return { label: "Robinhood needs attention", detail: "Open Robinhood to check the connection." };
    case "live": return { label: "Waiting for portfolio data", detail: "Your portfolio summary is not available yet." };
    case "disconnected": return { label: "Portfolio not loaded", detail: "Open Robinhood to check the connection." };
    default: return { label: "Portfolio unavailable", detail: "Open Robinhood to refresh or check the connection." };
  }
}

export function buildTodayViewModel({ now, snapshot, photoAssetOverride, recipeImage = null }: BuildTodayViewModelInput): TodayViewModel {
  const { today, connections } = snapshot;
  const { locale, timeZone } = today;
  const scheduleCandidates = [
    ...today.calendar.map((event) => ({
      sortAt: Date.parse(event.startAt),
      event,
      entry: Object.freeze({
        id: event.id,
        kind: "calendar",
        title: event.title,
        meta: `${scheduleDate(event.startAt, event.allDay, now, locale, timeZone)}${event.location ? ` · ${event.location}` : ""}`,
        source: null
      }) satisfies TodayScheduleEntry
    })),
    ...today.reminders.map((reminder) => ({
      sortAt: Date.parse(reminder.dueAt),
      event: null,
      entry: Object.freeze({
        id: reminder.id,
        kind: "reminder",
        title: reminder.title,
        meta: `Reminder · ${scheduleDate(reminder.dueAt, false, now, locale, timeZone)}`,
        source: null
      }) satisfies TodayScheduleEntry
    }))
  ].sort((left, right) => left.sortAt - right.sortAt);
  const scheduleEntries = freezeEntries(scheduleCandidates.slice(0, 3).map(({ entry }) => entry));
  const nowAt = now.getTime();
  const localDay = localDateKey(now, timeZone);
  // Google all-day dates are floating calendar dates encoded at UTC midnight, not instants.
  const current = scheduleCandidates.filter(({ event, sortAt }) => event && (event.allDay
    ? event.startAt.slice(0, 10) <= localDay && localDay < event.endAt.slice(0, 10)
    : sortAt <= nowAt && nowAt < Date.parse(event.endAt)));
  const upcoming = scheduleCandidates.filter(({ event, sortAt }) => event?.allDay
    ? event.startAt.slice(0, 10) > localDay
    : sortAt > nowAt);
  const candidateDay = (candidate: typeof scheduleCandidates[number]): string => candidate.event?.allDay
    ? candidate.event.startAt.slice(0, 10)
    : localDateKey(new Date(candidate.sortAt), timeZone);
  upcoming.sort((left, right) => {
    if (left.event?.allDay || right.event?.allDay) {
      const dayOrder = candidateDay(left).localeCompare(candidateDay(right));
      if (dayOrder !== 0) return dayOrder;
      return Number(Boolean(right.event?.allDay)) - Number(Boolean(left.event?.allDay));
    }
    return left.sortAt - right.sortAt;
  });
  const horizon = Object.freeze({
    now: (current.find(({ event }) => !event?.allDay) ?? current[0])?.entry ?? null,
    next: upcoming[0]?.entry ?? null,
    later: upcoming[1]?.entry ?? null
  });
  const taskEntries = freezeEntries(today.tasks.slice(0, 5).map((task) => Object.freeze({
    id: task.id,
    title: task.title,
    meta: task.dueDate ? `Due ${dateOnly(task.dueDate, locale)}` : "No due date",
    source: task.source,
    completed: task.completed,
    important: task.important,
    dueKind: task.dueDate ? "date-only" as const : "none" as const
  })));
  const headlines = freezeEntries(today.headlines.slice(0, 3).map((headline): TodayEntry => Object.freeze({
    id: headline.id,
    title: headline.title,
    meta: headline.publishedAt ? dateTime(headline.publishedAt, locale, timeZone) : "Latest update",
    source: null
  })));
  const hour = localHour(now, locale, timeZone);
  const weather = today.weather;
  const clockFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", minute: "2-digit", timeZone });
  const houseControl = homeControl(snapshot);
  const hero = Object.freeze({
    time: clockFormat.format(now),
    timeParts: freezeEntries(clockFormat.formatToParts(now)),
    period: periodForHour(hour),
    date: new Intl.DateTimeFormat(locale, { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone }).format(now),
    weatherLabel: weatherLabel(weather?.category ?? null),
    weatherIsDay: weather?.isDay ?? null,
    forecast: freezeEntries((weather?.dailyForecast ?? [])
      .filter(day => day.date > localDateKey(now, weather?.forecastTimeZone ?? timeZone)).slice(0, 3)
      .map(day => ({
        date: day.date,
        dayLabel: new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(`${day.date}T12:00:00Z`)),
        weatherLabel: weatherLabel(weatherCategoryForCode(day.weatherCode)),
        rangeLabel: `${Math.round(day.highF)}° / ${Math.round(day.lowF)}°`,
        precipitationLabel: day.precipitationProbability === null ? null : `${Math.round(day.precipitationProbability)}% precip.`
      }))),
    temperatureLabel: weather ? `${Math.round(weather.temperatureF)}°` : null,
    rangeLabel: weather ? `High ${Math.round(weather.highF)}° · Low ${Math.round(weather.lowF)}°` : null,
    weatherUpdatedLabel: weather && (weather.stale || Date.parse(weather.expiresAt) <= now.getTime())
      ? `Cached · ${new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone }).format(new Date(weather.updatedAt))}`
      : null,
    location: weather?.locationLabel ?? null,
    online: snapshot.online,
    houseLabel: houseControl.title
  });
  const favoriteScene = connections.hue.state === "live" ? snapshot.smartHome.scenes[0] : undefined;
  const quickControls = freezeEntries([
    houseControl,
    ...(favoriteScene ? [Object.freeze({ id: favoriteScene.id, title: favoriteScene.name, meta: "Favorite scene", source: "local" as const, action: Object.freeze({ kind: "activate-scene" as const, sceneId: favoriteScene.id }) })] : []),
    ...(snapshot.media.currentItem ? [Object.freeze({ id: snapshot.media.currentItem.id, title: snapshot.media.currentItem.title, meta: `${snapshot.media.playbackState === "playing" ? "Playing" : snapshot.media.playbackState === "paused" ? "Paused" : "Stopped"}${snapshot.media.selectedDevice ? ` · ${snapshot.media.selectedDevice.name}` : ""}`, source: "local" as const, action: Object.freeze({ kind: "route" as const, route: "media" as const }) })] : [])
  ].slice(0, 3));

  return Object.freeze({
    calendarMonth: calendarMonth(now, locale, timeZone),
    hero,
    schedule: Object.freeze({ summary: freezeEntries(scheduleEntries), entries: scheduleEntries, horizon, state: compactState("Calendar", connections.calendar, locale, timeZone, scheduleEntries.length === 0 ? "No events today." : undefined) }),
    tasks: Object.freeze({ entries: taskEntries, state: compactState("Tasks", connections.tasks, locale, timeZone, taskEntries.length === 0 ? "No tasks today." : undefined) }),
    signals: Object.freeze({ portfolio: today.portfolio ? buildPortfolioView(today.portfolio, locale, { timeZone, cached: connections.portfolio.state !== "live" }) : null, portfolioState: Object.freeze(buildPortfolioState(connections.portfolio)), headlines, state: compactState("News", connections.news, locale, timeZone, headlines.length === 0 ? "No headlines available." : undefined) }),
    living: Object.freeze({
      recipe: today.recipe ? Object.freeze({ id: today.recipe.id, title: today.recipe.title, summary: today.recipe.description, meta: `${today.recipe.minutes} min · ${today.recipe.servings} servings`, image: recipeImage }) : null,
      photo: today.photo ? Object.freeze({ title: today.photo.title, assetUrl: photoAssetOverride ?? today.photo.assetUrl }) : null
    }),
    quickControls: Object.freeze({ items: quickControls })
  });
}
