import { weatherCategoryForCode, weatherCategorySchema, weatherSnapshotSchema } from "./weather";

describe("weather snapshot forecasts", () => {
  const snapshot = { locationLabel: "Rochester", temperatureF: 71, apparentTemperatureF: 70, weatherCode: 1,
    highF: 75, lowF: 58, updatedAt: "2026-09-10T12:00:00.000Z", expiresAt: "2026-09-10T12:30:00.000Z", stale: false };
  const day = { date: "2026-09-11", weatherCode: 3, highF: 73, lowF: 56, precipitationProbability: null };

  it.each([true, false])("preserves optional daylight state %s", (isDay) => {
    expect(weatherSnapshotSchema.parse({ ...snapshot, isDay })).toMatchObject({ isDay });
    expect(weatherSnapshotSchema.parse(snapshot)).not.toHaveProperty("isDay");
  });

  it("preserves a forecast and still accepts current-only snapshots", () => {
    expect(weatherSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(weatherSnapshotSchema.parse({ ...snapshot, dailyForecast: [day] })).toEqual({ ...snapshot, dailyForecast: [day] });
  });

  it.each(["America/New_York", "Pacific/Kiritimati", "UTC"])("preserves valid forecast location timezone %s", (forecastTimeZone) => {
    expect(weatherSnapshotSchema.parse({ ...snapshot, forecastTimeZone })).toMatchObject({ forecastTimeZone });
  });

  it.each(["", "Mars/Olympus", "A".repeat(121)])("rejects invalid forecast timezone %s", (forecastTimeZone) => {
    expect(weatherSnapshotSchema.safeParse({ ...snapshot, forecastTimeZone }).success).toBe(false);
  });

  it.each([
    { date: "2026-02-30" }, { date: "2026-09-11T00:00:00Z" }, { highF: 151 },
    { precipitationProbability: -1 }, { precipitationProbability: 101 }, { weatherCode: 100 }
  ])("rejects invalid forecast entries %j", (invalid) => {
    expect(weatherSnapshotSchema.safeParse({ ...snapshot, dailyForecast: [{ ...day, ...invalid }] }).success).toBe(false);
  });

  it("accepts seven forecast days and rejects an eighth", () => {
    expect(weatherSnapshotSchema.safeParse({ ...snapshot, dailyForecast: Array(7).fill(day) }).success).toBe(true);
    expect(weatherSnapshotSchema.safeParse({ ...snapshot, dailyForecast: Array(8).fill(day) }).success).toBe(false);
  });

  const hour = { at: "2026-09-10T13:00:00.000Z", temperatureF: 72, precipitationProbability: null, weatherCode: 1, isDay: true };
  it.each([0, 6.4, null])("accepts optional hourly UV %s without breaking older forecasts", uvIndex => {
    expect(weatherSnapshotSchema.parse({ ...snapshot, hourlyForecast: [{ ...hour, uvIndex }] }).hourlyForecast?.[0]).toEqual({ ...hour, uvIndex });
  });
  it.each([-1, 101, "6.4", Infinity])("rejects invalid hourly UV %s", uvIndex => {
    expect(weatherSnapshotSchema.safeParse({ ...snapshot, hourlyForecast: [{ ...hour, uvIndex }] }).success).toBe(false);
  });
  it("preserves up to 24 hourly entries and accepts older snapshots without them", () => {
    expect(weatherSnapshotSchema.parse({ ...snapshot, hourlyForecast: [hour] }).hourlyForecast).toEqual([hour]);
    expect(weatherSnapshotSchema.safeParse({ ...snapshot, hourlyForecast: Array(24).fill(hour) }).success).toBe(true);
    expect(weatherSnapshotSchema.safeParse({ ...snapshot, hourlyForecast: Array(25).fill(hour) }).success).toBe(false);
  });

  it.each([{ at: "2026-09-10T13:00:00" }, { at: "2026-09-10T13:00:00-04:00" },
    { temperatureF: 151 }, { precipitationProbability: 101 }, { weatherCode: 100 }, { isDay: 1 }])("rejects malformed hourly values %j", (invalid) => {
    expect(weatherSnapshotSchema.safeParse({ ...snapshot, hourlyForecast: [{ ...hour, ...invalid }] }).success).toBe(false);
  });
});

describe("weather categories", () => {
  it.each([
    [0, "clear"],
    [1, "partly-cloudy"],
    [2, "partly-cloudy"],
    [3, "cloudy"],
    [45, "fog"],
    [48, "fog"],
    [51, "rain"],
    [67, "rain"],
    [80, "rain"],
    [82, "rain"],
    [71, "snow"],
    [77, "snow"],
    [85, "snow"],
    [86, "snow"],
    [95, "storm"],
    [99, "storm"],
    [4, "unknown"],
    [50, "unknown"],
    [68, "unknown"],
    [70, "unknown"],
    [78, "unknown"],
    [79, "unknown"],
    [83, "unknown"],
    [84, "unknown"],
    [87, "unknown"],
    [94, "unknown"],
    [-1, "unknown"],
    [50.5, "unknown"],
    [100, "unknown"],
    [Number.NaN, "unknown"],
    [Number.POSITIVE_INFINITY, "unknown"]
  ] as const)("maps WMO code %i to %s", (code, expected) => {
    expect(weatherCategoryForCode(code)).toBe(expected);
  });

  it("rejects provider-specific weather descriptions", () => {
    expect(weatherCategorySchema.safeParse("Mostly Sunny").success).toBe(false);
  });
});
