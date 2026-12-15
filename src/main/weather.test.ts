import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, afterEach, vi } from "vitest";
import { WeatherService } from "./weather";

const location = {
  id: 7,
  name: "Rochester",
  admin1: "New York",
  country: "United States",
  latitude: 43.1566,
  longitude: -77.6088,
  timezone: "America/New_York"
};

const weather = {
  utc_offset_seconds: -14400,
  current: { temperature_2m: 71, apparent_temperature: 70, is_day: 1, weather_code: 1 },
  daily: {
    time: Array.from({ length: 8 }, (_, i) => Date.parse("2026-09-10T04:00:00Z") / 1000 + i * 86400),
    weather_code: [1, 3, 61, 0, 2, 3, 61, 0],
    temperature_2m_max: [75, 73, 68, 76, 77, 72, 70, 75],
    temperature_2m_min: [58, 56, 54, 57, 59, 58, 55, 57],
    precipitation_probability_max: [5, 10, 85, null, 5, 20, 70, 0]
  },
  hourly: {
    time: Array.from({ length: 192 }, (_, i) => Date.parse("2026-09-10T04:00:00Z") / 1000 + i * 3600),
    temperature_2m: Array.from({ length: 192 }, (_, i) => 60 + i % 24),
    precipitation_probability: Array.from({ length: 192 }, (_, i) => i % 101),
    weather_code: Array(192).fill(1) as number[],
    is_day: Array.from({ length: 192 }, (_, i) => i % 24 >= 7 && i % 24 < 19 ? 1 : 0)
  }
};

const roots: string[] = [];
const makeRoot = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), "walltouch-weather-"));
  roots.push(root);
  return root;
};

const createEncryption = (available = true) => ({
  isAvailable: vi.fn(async () => available),
  encrypt: vi.fn(async (value: string) => Buffer.from(`cipher:${value}`, "utf8")),
  decrypt: vi.fn(async (value: Buffer) => value.toString("utf8").replace("cipher:", ""))
});

const response = (value: unknown, contentType = "application/json", status = 200): Response =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": contentType } });

const bytesResponse = (value: Uint8Array, contentType = "application/json"): Response =>
  new Response(Buffer.from(value), { status: 200, headers: { "content-type": contentType } });

const createFetcher = () => vi.fn(async (url: URL) => response(
  url.hostname === "geocoding-api.open-meteo.com" ? { results: [location] } : weather
));

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("WeatherService", () => {
  it("bypasses a fresh cache for an explicit refresh and preserves it on network failure", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-10T12:15:00Z"));
    const fetcher = createFetcher();
    const service = new WeatherService({ rootDirectory: await makeRoot(), fetcher, encryption: createEncryption() });
    await service.configure("Rochester", 7);
    fetcher.mockClear();
    await service.get(); expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(response({ ...weather, current: { ...weather.current, temperature_2m: 77 } }));
    const fresh = await service.get({ forceRefresh: true });
    expect(fresh.temperatureF).toBe(77); expect(fetcher).toHaveBeenCalledTimes(1);
    fetcher.mockRejectedValueOnce(new Error("offline"));
    expect(await service.get({ forceRefresh: true })).toMatchObject({ temperatureF: 77, stale: true, errorCode: "NETWORK_FAILURE" });
  });
  it.each([undefined, [6.4], Array(192).fill(-1), Array(192).fill("bad")])("preserves the forecast when hourly UV is missing, misaligned or invalid", async (uv) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-10T12:15:00Z"));
    const service = new WeatherService({ rootDirectory: await makeRoot(), encryption: createEncryption(),
      fetcher: async url => response(url.hostname === "geocoding-api.open-meteo.com" ? { results: [location] } : { ...weather, hourly: { ...weather.hourly, uv_index: uv } }) });
    const snapshot = await service.configure("Rochester", 7);
    expect(snapshot.hourlyForecast).toHaveLength(24);
    expect(snapshot.hourlyForecast?.every(hour => hour.uvIndex === null)).toBe(true);
    expect(snapshot.temperatureF).toBe(71);
  });
  it.each([false, true])("refreshes old hourly caches for UV while preserving offline weather: %s", async offline => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-10T12:15:00Z"));
    const root = await makeRoot();
    await new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() }).configure("Rochester", 7);
    const cachePath = join(root, "weather-cache.json");
    const cache = JSON.parse(await readFile(cachePath, "utf8"));
    cache.hourlyForecast.forEach((hour: { uvIndex?: number | null }) => { delete hour.uvIndex; });
    await writeFile(cachePath, JSON.stringify(cache));
    const fetcher = vi.fn(async () => { if (offline) throw Error("offline"); return response({ ...weather, hourly: { ...weather.hourly, uv_index: Array(192).fill(6.4) } }); });
    const result = await new WeatherService({ rootDirectory: root, fetcher, encryption: createEncryption() }).get();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(result.hourlyForecast).toHaveLength(24);
    expect(result.stale).toBe(offline);
    expect(result.hourlyForecast?.[0]?.uvIndex).toBe(offline ? undefined : 6.4);
  });
  it("requests aligned hourly UV values and preserves them in the cache", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-10T12:15:00Z"));
    const root = await makeRoot();
    const fetcher = vi.fn(async (url: URL) => response(url.hostname === "geocoding-api.open-meteo.com" ? { results: [location] }
      : { ...weather, hourly: { ...weather.hourly, uv_index: Array.from({ length: 192 }, (_, i) => i === 9 ? 0 : i === 10 ? null : 6.4) } }));
    const service = new WeatherService({ rootDirectory: root, fetcher, encryption: createEncryption() });
    const snapshot = await service.configure("Rochester", 7);
    expect(fetcher.mock.calls[1]?.[0].searchParams.get("hourly")?.split(",")).toContain("uv_index");
    expect(snapshot.hourlyForecast?.slice(0, 3)).toMatchObject([{ uvIndex: 0 }, { uvIndex: null }, { uvIndex: 6.4 }]);
    const cached = new WeatherService({ rootDirectory: root, fetcher: async () => { throw new Error("offline"); }, encryption: createEncryption() });
    await expect(cached.get()).resolves.toEqual(snapshot);
  });
  it.each([0, 6.4, null])("requests and caches today's peak UV index %s", async (uvIndexMax) => {
    const root = await makeRoot();
    const fetcher = vi.fn(async (url: URL) => response(url.hostname === "geocoding-api.open-meteo.com"
      ? { results: [location] } : { ...weather, daily: { ...weather.daily, uv_index_max: Array(8).fill(uvIndexMax) } }));
    const service = new WeatherService({ rootDirectory: root, fetcher, encryption: createEncryption() });
    const snapshot = await service.configure("Rochester", 7);
    expect(snapshot).toMatchObject({ uvIndexMax });
    expect(fetcher.mock.calls[1]?.[0].searchParams.get("daily")?.split(",")).toContain("uv_index_max");
    const cached = new WeatherService({ rootDirectory: root, fetcher: async () => { throw new Error("offline"); }, encryption: createEncryption() });
    await expect(cached.get()).resolves.toEqual(snapshot);
  });

  it.each([undefined, [-1], Array(8).fill("bad")])("keeps weather available when UV data is missing or invalid: %j", async (uv) => {
    const fetcher = vi.fn(async (url: URL) => response(url.hostname === "geocoding-api.open-meteo.com"
      ? { results: [location] } : { ...weather, daily: { ...weather.daily, uv_index_max: uv } }));
    const service = new WeatherService({ rootDirectory: await makeRoot(), fetcher, encryption: createEncryption() });
    await expect(service.configure("Rochester", 7)).resolves.toMatchObject({ temperatureF: 71, uvIndexMax: null });
  });

  it.each([{ providerDay: 1, isDay: true }, { providerDay: 0, isDay: false }])("preserves provider daylight $isDay through a cache roundtrip", async ({ providerDay, isDay }) => {
    const root = await makeRoot();
    const fetcher = vi.fn(async (url: URL) => response(url.hostname === "geocoding-api.open-meteo.com"
      ? { results: [location] } : { ...weather, current: { ...weather.current, is_day: providerDay } }));
    const service = new WeatherService({ rootDirectory: root, fetcher, encryption: createEncryption() });
    await expect(service.configure("Rochester", 7)).resolves.toMatchObject({ isDay });
    expect(JSON.parse(await readFile(join(root, "weather-cache.json"), "utf8"))).toMatchObject({ isDay });
    const cached = new WeatherService({ rootDirectory: root, encryption: createEncryption(),
      fetcher: async () => { throw new Error("offline"); } });
    await expect(cached.get()).resolves.toMatchObject({ isDay, stale: false });
  });

  it.each([false, true])("refreshes a fresh cache missing daylight and preserves unknown fallback when offline=%s", async (offline) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-10T12:00:00Z"));
    const root = await makeRoot();
    const initial = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await initial.configure("Rochester", 7);
    const cachePath = join(root, "weather-cache.json");
    const cache = JSON.parse(await readFile(cachePath, "utf8")) as Record<string, unknown>;
    delete cache.isDay;
    await writeFile(cachePath, JSON.stringify(cache), "utf8");
    const service = new WeatherService({ rootDirectory: root, encryption: createEncryption(),
      fetcher: offline ? async () => { throw new Error("offline"); } : createFetcher() });
    const restored = await service.get();
    if (offline) {
      expect(restored).toMatchObject({ stale: true, errorCode: "NETWORK_FAILURE", temperatureF: 71 });
      expect(restored).not.toHaveProperty("isDay");
    } else {
      expect(restored).toMatchObject({ stale: false, isDay: true });
      expect(JSON.parse(await readFile(cachePath, "utf8"))).toMatchObject({ isDay: true });
    }
  });

  it("requests eight local days and returns tomorrow through day seven without shifting dates", async () => {
    const fetcher = createFetcher();
    const service = new WeatherService({ rootDirectory: await makeRoot(), fetcher, encryption: createEncryption() });
    const snapshot = await service.configure("Rochester", 7);
    const url = fetcher.mock.calls[1]?.[0] as URL;
    expect(url.searchParams.get("forecast_days")).toBe("8");
    expect(url.searchParams.get("timeformat")).toBe("unixtime");
    expect(url.searchParams.get("hourly")).toBe("temperature_2m,precipitation_probability,weather_code,is_day,uv_index");
    expect(url.searchParams.get("timezone")).toBe("America/New_York");
    expect(url.searchParams.get("daily")?.split(",")).toEqual([
      "weather_code", "temperature_2m_max", "temperature_2m_min", "precipitation_probability_max", "uv_index_max"
    ]);
    expect(snapshot).toMatchObject({ forecastTimeZone: "America/New_York", highF: 75, lowF: 58, dailyForecast: [
      { date: "2026-09-11", weatherCode: 3, highF: 73, lowF: 56, precipitationProbability: 10 },
      { date: "2026-09-12", weatherCode: 61, highF: 68, lowF: 54, precipitationProbability: 85 },
      { date: "2026-09-13", weatherCode: 0, highF: 76, lowF: 57, precipitationProbability: null },
      { date: "2026-09-14", weatherCode: 2, highF: 77, lowF: 59, precipitationProbability: 5 },
      { date: "2026-09-15", weatherCode: 3, highF: 72, lowF: 58, precipitationProbability: 20 },
      { date: "2026-09-16", weatherCode: 61, highF: 70, lowF: 55, precipitationProbability: 70 },
      { date: "2026-09-17", weatherCode: 0, highF: 75, lowF: 57, precipitationProbability: 0 }
    ] });
  });

  it("refreshes current conditions after thirty minutes", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-10T12:00:00Z"));
    const fetcher = createFetcher();
    const service = new WeatherService({ rootDirectory: await makeRoot(), fetcher, encryption: createEncryption() });
    await service.configure("Rochester", 7);
    now.mockReturnValue(Date.parse("2026-09-10T12:30:00Z"));
    const refreshed = await service.get();
    expect(refreshed.updatedAt).toBe("2026-09-10T12:30:00.000Z");
    expect(refreshed.expiresAt).toBe("2026-09-10T13:00:00.000Z");
  });

  it("selects the next 24 actual hours with aligned temperatures and rain probabilities through the cache", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-10T12:15:00Z"));
    const root = await makeRoot();
    const service = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    const snapshot = await service.configure("Rochester", 7);
    expect(snapshot.hourlyForecast).toHaveLength(24);
    expect(snapshot.hourlyForecast?.[0]).toEqual({ at: "2026-09-10T13:00:00.000Z", uvIndex: null, temperatureF: 69, precipitationProbability: 9, weatherCode: 1, isDay: true });
    expect(snapshot.hourlyForecast?.[23]).toEqual({ at: "2026-09-11T12:00:00.000Z", uvIndex: null, temperatureF: 68, precipitationProbability: 32, weatherCode: 1, isDay: true });
    const cached = new WeatherService({ rootDirectory: root, fetcher: async () => { throw new Error("offline"); }, encryption: createEncryption() });
    await expect(cached.get()).resolves.toEqual(snapshot);
  });

  it.each([
    { timezone: "America/New_York", offset: -14400, midnight: "2026-10-31T04:00:00Z", now: "2026-11-01T04:30:00Z", firstDate: "2026-11-01", lastDate: "2026-11-07", firstHour: "2026-11-01T05:00:00.000Z" },
    { timezone: "America/New_York", offset: -18000, midnight: "2026-03-07T05:00:00Z", now: "2026-03-08T05:30:00Z", firstDate: "2026-03-08", lastDate: "2026-03-14", firstHour: "2026-03-08T06:00:00.000Z" },
    { timezone: "Pacific/Kiritimati", offset: 50400, midnight: "2026-09-09T10:00:00Z", now: "2026-09-09T10:30:00Z", firstDate: "2026-09-11", lastDate: "2026-09-17", firstHour: "2026-09-09T11:00:00.000Z" },
    { timezone: "Asia/Kathmandu", offset: 20700, midnight: "2026-09-09T18:15:00Z", now: "2026-09-09T18:45:00Z", firstDate: "2026-09-11", lastDate: "2026-09-17", firstHour: "2026-09-09T19:15:00.000Z" }
  ])("keeps provider dates and UTC hours aligned in $timezone at $now", async ({ timezone, offset, midnight, now, firstDate, lastDate, firstHour }) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse(now));
    const provider = { ...weather, utc_offset_seconds: offset,
      daily: { ...weather.daily, time: Array.from({ length: 8 }, (_, i) => Date.parse(midnight) / 1000 + i * 86400) },
      hourly: { ...weather.hourly, time: Array.from({ length: 192 }, (_, i) => Date.parse(midnight) / 1000 + i * 3600) } };
    const service = new WeatherService({ rootDirectory: await makeRoot(), encryption: createEncryption(),
      fetcher: async (url) => response(url.hostname === "geocoding-api.open-meteo.com" ? { results: [{ ...location, timezone }] } : provider) });
    const snapshot = await service.configure("Rochester", 7);
    expect(snapshot.dailyForecast?.[0]?.date).toBe(firstDate);
    expect(snapshot.dailyForecast?.[6]?.date).toBe(lastDate);
    expect(snapshot.hourlyForecast).toHaveLength(24);
    expect(snapshot.hourlyForecast?.[0]?.at).toBe(firstHour);
    expect(Date.parse(snapshot.hourlyForecast![23]!.at) - Date.parse(firstHour)).toBe(23 * 3600000);
  });

  it.each([undefined, null, { ...weather.hourly, temperature_2m: [70] },
    { ...weather.hourly, time: weather.hourly.time.map(() => weather.hourly.time[0]) },
    { ...weather.hourly, precipitation_probability: Array(192).fill(101) }])("preserves usable current and daily weather when hourly data is unavailable or malformed", async (hourly) => {
    const root = await makeRoot();
    const service = new WeatherService({ rootDirectory: root, encryption: createEncryption(),
      fetcher: async (url) => response(url.hostname === "geocoding-api.open-meteo.com" ? { results: [location] } : { ...weather, hourly }) });
    const snapshot = await service.configure("Rochester", 7);
    expect(snapshot).toMatchObject({ temperatureF: 71, stale: false, hourlyForecast: [] });
    expect(snapshot.dailyForecast).toHaveLength(7);
    const cached = new WeatherService({ rootDirectory: root, fetcher: async () => { throw new Error("offline"); }, encryption: createEncryption() });
    await expect(cached.get()).resolves.toEqual(snapshot);
  });

  it.each([false, true])("upgrades a fresh three-day cache and preserves its data when offline=%s", async (offline) => {
    const root = await makeRoot();
    const initial = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await initial.configure("Rochester", 7);
    const cachePath = join(root, "weather-cache.json");
    const cache = JSON.parse(await readFile(cachePath, "utf8"));
    cache.dailyForecast = cache.dailyForecast.slice(0, 3);
    delete cache.hourlyForecast;
    const legacy = JSON.stringify(cache);
    await writeFile(cachePath, legacy, "utf8");
    const service = new WeatherService({ rootDirectory: root, encryption: createEncryption(),
      fetcher: offline ? async () => { throw new Error("offline"); } : createFetcher() });
    const snapshot = await service.get();
    expect(snapshot.dailyForecast).toHaveLength(offline ? 3 : 7);
    if (offline) {
      expect(snapshot).toMatchObject({ stale: true, temperatureF: 71, errorCode: "NETWORK_FAILURE" });
      expect(snapshot).not.toHaveProperty("hourlyForecast");
      expect(await readFile(cachePath, "utf8")).toBe(legacy);
    } else expect(snapshot.hourlyForecast).toBeDefined();
  });

  it.each([false, true])("refreshes legacy current-only caches and preserves truthful fallback when offline=%s", async (offline) => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-09-10T12:00:00Z"));
    const root = await makeRoot();
    const initial = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await initial.configure("Rochester", 7);
    const cachePath = join(root, "weather-cache.json");
    const cache = JSON.parse(await readFile(cachePath, "utf8")) as Record<string, unknown>;
    delete cache.dailyForecast;
    delete cache.forecastTimeZone;
    await writeFile(cachePath, JSON.stringify({ ...cache, expiresAt: "2026-09-11T12:00:00.000Z" }), "utf8");
    const fetcher = offline ? vi.fn(async () => { throw new Error("offline"); }) : createFetcher();
    const service = new WeatherService({ rootDirectory: root, fetcher, encryption: createEncryption() });
    const restored = await service.get();
    expect(fetcher).toHaveBeenCalledTimes(1);
    if (offline) {
      expect(restored).toMatchObject({ stale: true, errorCode: "NETWORK_FAILURE", updatedAt: "2026-09-10T12:00:00.000Z" });
      expect(restored).not.toHaveProperty("dailyForecast");
    } else {
      expect(restored).toMatchObject({ stale: false, dailyForecast: expect.any(Array) });
    }
  });

  it("refreshes a forecast cache missing its location timezone", async () => {
    const root = await makeRoot();
    const initial = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await initial.configure("Rochester", 7);
    const cachePath = join(root, "weather-cache.json");
    const cache = JSON.parse(await readFile(cachePath, "utf8")) as Record<string, unknown>;
    delete cache.forecastTimeZone;
    await writeFile(cachePath, JSON.stringify(cache), "utf8");
    const service = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await expect(service.get()).resolves.toMatchObject({ forecastTimeZone: "America/New_York" });
  });

  it.each([
    { time: ["2026-09-10", "2026-09-11"] },
    { weather_code: [1, 3, 61] },
    { precipitation_probability_max: [5, 101, 85, 0] },
    { time: ["2026-09-10", "2026-09-10", "2026-09-12", "2026-09-13"] }
  ])("rejects malformed daily forecast arrays %j", async (daily) => {
    const service = new WeatherService({ rootDirectory: await makeRoot(), encryption: createEncryption(),
      fetcher: vi.fn(async (url: URL) => response(url.hostname === "geocoding-api.open-meteo.com"
        ? { results: [location] } : { ...weather, daily: { ...weather.daily, ...daily } })) });
    await expect(service.configure("Rochester", 7)).rejects.toThrow("API_INVALID");
  });

  it("uses the approved encoded geocoding URL and returns bounded choices", async () => {
    const fetcher = createFetcher();
    const service = new WeatherService({ rootDirectory: await makeRoot(), fetcher, encryption: createEncryption() });

    await expect(service.searchLocations("Rochester, NY")).resolves.toEqual([
      { id: 7, displayLabel: "Rochester, New York" }
    ]);
    const url = fetcher.mock.calls[0]?.[0] as URL;
    expect(url.toString()).toBe("https://geocoding-api.open-meteo.com/v1/search?name=Rochester%2C+NY&count=5&language=en&format=json");
  });

  it("blocks redirects and aborts a provider request after the bounded timeout", async () => {
    vi.useFakeTimers();
    let observedAbort = false;
    const fetcher = vi.fn((_url: URL, init?: RequestInit) => {
      if (!init?.signal) return Promise.reject(new Error("missing timeout signal"));
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          observedAbort = true;
          reject(new Error("aborted"));
        }, { once: true });
      });
    });
    const service = new WeatherService({ rootDirectory: await makeRoot(), fetcher, encryption: createEncryption() });

    try {
      const pending = service.searchLocations("Rochester");
      const rejected = expect(pending).rejects.toThrow("NETWORK_FAILURE");
      await vi.advanceTimersByTimeAsync(10_000);
      await rejected;
      expect(fetcher.mock.calls[0]?.[1]?.redirect).toBe("error");
      expect(observedAbort).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the timeout active while reading a provider response body", async () => {
    vi.useFakeTimers();
    let observedAbort = false;
    const fetcher = vi.fn(async (_url: URL, init: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          const fallback = setTimeout(() => controller.error(new Error("body stalled")), 10_001);
          init.signal?.addEventListener("abort", () => {
            clearTimeout(fallback);
            observedAbort = true;
            controller.error(new Error("aborted"));
          }, { once: true });
        }
      });
      return new Response(body, { status: 200, headers: { "content-type": "application/json" } });
    });
    const service = new WeatherService({ rootDirectory: await makeRoot(), fetcher, encryption: createEncryption() });

    try {
      const pending = service.searchLocations("Rochester");
      const rejected = expect(pending).rejects.toThrow("NETWORK_FAILURE");
      await vi.advanceTimersByTimeAsync(10_001);
      await rejected;
      expect(observedAbort).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("requires an explicit selection when configuring an ambiguous search", async () => {
    const root = await makeRoot();
    const fetcher = vi.fn(async (url: URL) => response(url.hostname === "geocoding-api.open-meteo.com"
      ? { results: [location, { ...location, id: 8, name: "Rochester", admin1: "Minnesota", timezone: "America/Chicago" }] }
      : weather));
    const service = new WeatherService({ rootDirectory: root, fetcher, encryption: createEncryption() });

    await expect(service.configure("Rochester", 8)).resolves.toMatchObject({ locationLabel: "Rochester, Minnesota" });
    await expect(service.configure("Rochester", 99)).rejects.toThrow("SELECTION_INVALID");
  });

  it("does not access the network when encryption is unavailable", async () => {
    const fetcher = createFetcher();
    const service = new WeatherService({ rootDirectory: await makeRoot(), fetcher, encryption: createEncryption(false) });

    await expect(service.configure("Rochester", 7)).rejects.toThrow("ENCRYPTION_UNAVAILABLE");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("writes ciphertext-only location storage and an allowlisted public cache", async () => {
    const root = await makeRoot();
    const service = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });

    await service.configure("Rochester", 7);
    const privateDocument = JSON.parse(await readFile(join(root, "weather-location.json"), "utf8")) as Record<string, unknown>;
    const publicDocument = JSON.parse(await readFile(join(root, "weather-cache.json"), "utf8")) as Record<string, unknown>;
    expect(Object.keys(privateDocument).sort()).toEqual(["ciphertext", "updatedAt", "version"]);
    expect(JSON.stringify(privateDocument)).not.toContain("Rochester");
    expect(Object.keys(publicDocument).sort()).toEqual([
      "apparentTemperatureF", "dailyForecast", "expiresAt", "forecastTimeZone", "highF", "hourlyForecast", "isDay", "label", "lowF", "stale", "temperatureF", "updatedAt", "uvIndexMax", "weatherCode"
    ]);
    expect(publicDocument.forecastTimeZone).toBe("America/New_York");
    expect(JSON.stringify(publicDocument)).not.toMatch(/latitude|longitude|query|open-meteo|cipher/i);
  });

  it("returns a fresh cache without network access", async () => {
    const root = await makeRoot();
    const firstFetcher = createFetcher();
    const first = new WeatherService({ rootDirectory: root, fetcher: firstFetcher, encryption: createEncryption() });
    const saved = await first.configure("Rochester", 7);
    const offlineFetcher = vi.fn();
    const restored = new WeatherService({ rootDirectory: root, fetcher: offlineFetcher, encryption: createEncryption() });

    await expect(restored.get()).resolves.toEqual(saved);
    expect(offlineFetcher).not.toHaveBeenCalled();
  });

  it.each(["missing", "corrupt"] as const)("repair verification rejects a fresh cache when the encrypted location is %s", async (condition) => {
    const root = await makeRoot();
    const initial = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await initial.configure("Rochester", 7);
    const locationPath = join(root, "weather-location.json");
    if (condition === "missing") await rm(locationPath, { force: true });
    else await writeFile(locationPath, "{bad", "utf8");
    const fetcher = vi.fn();
    const service = new WeatherService({ rootDirectory: root, fetcher, encryption: createEncryption() });

    await expect(service.verifySavedLocation()).rejects.toThrow("STORAGE_INVALID");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("repair verification rejects an expired cache when the current forecast request fails", async () => {
    const root = await makeRoot();
    const initial = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await initial.configure("Rochester", 7);
    const cachePath = join(root, "weather-cache.json");
    const cache = JSON.parse(await readFile(cachePath, "utf8")) as Record<string, unknown>;
    await writeFile(cachePath, JSON.stringify({ ...cache, updatedAt: "2000-01-01T00:00:00.000Z", expiresAt: "2000-01-02T00:00:00.000Z" }), "utf8");
    const service = new WeatherService({
      rootDirectory: root,
      fetcher: vi.fn(async () => response({}, "text/plain", 503)),
      encryption: createEncryption()
    });

    await expect(service.verifySavedLocation()).rejects.toThrow("NETWORK_FAILURE");
  });

  it("repair verification decrypts the saved location and returns a current non-stale response", async () => {
    const root = await makeRoot();
    const initial = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await initial.configure("Rochester", 7);
    const encryption = createEncryption();
    const fetcher = createFetcher();
    const service = new WeatherService({ rootDirectory: root, fetcher, encryption });

    const verified = await service.verifySavedLocation();

    expect(verified).toMatchObject({ locationLabel: "Rochester, New York", stale: false });
    expect(Date.parse(verified.expiresAt)).toBeGreaterThan(Date.now());
    expect(encryption.decrypt).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect((fetcher.mock.calls[0]?.[0] as URL).hostname).toBe("api.open-meteo.com");
  });

  it("returns a stale cache with a redacted error after refresh fails", async () => {
    const root = await makeRoot();
    const first = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await first.configure("Rochester", 7);
    const cachePath = join(root, "weather-cache.json");
    const cache = JSON.parse(await readFile(cachePath, "utf8")) as Record<string, unknown>;
    await writeFile(cachePath, JSON.stringify({
      ...cache,
      updatedAt: "2000-01-01T00:00:00.000Z",
      expiresAt: "2000-01-02T00:00:00.000Z"
    }), "utf8");
    const failure = new WeatherService({ rootDirectory: root, fetcher: vi.fn(async () => response({}, "text/plain", 503)), encryption: createEncryption() });

    await expect(failure.get()).resolves.toMatchObject({ stale: true, errorCode: "NETWORK_FAILURE" });
  });

  it("refuses an expired refresh before network access when encryption is unavailable", async () => {
    const root = await makeRoot();
    const initial = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await initial.configure("Rochester", 7);
    const cachePath = join(root, "weather-cache.json");
    const cache = JSON.parse(await readFile(cachePath, "utf8")) as Record<string, unknown>;
    await writeFile(cachePath, JSON.stringify({ ...cache, updatedAt: "2000-01-01T00:00:00.000Z", expiresAt: "2000-01-02T00:00:00.000Z" }), "utf8");
    const fetcher = vi.fn();
    const unavailable = new WeatherService({ rootDirectory: root, fetcher, encryption: createEncryption(false) });

    await expect(unavailable.get()).rejects.toThrow("ENCRYPTION_UNAVAILABLE");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects corrupt private location instead of masking it with an expired cache", async () => {
    const root = await makeRoot();
    const initial = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await initial.configure("Rochester", 7);
    const cachePath = join(root, "weather-cache.json");
    const cache = JSON.parse(await readFile(cachePath, "utf8")) as Record<string, unknown>;
    await writeFile(cachePath, JSON.stringify({ ...cache, updatedAt: "2000-01-01T00:00:00.000Z", expiresAt: "2000-01-02T00:00:00.000Z" }), "utf8");
    await writeFile(join(root, "weather-location.json"), "{bad", "utf8");
    const fetcher = vi.fn();
    const service = new WeatherService({ rootDirectory: root, fetcher, encryption: createEncryption() });

    await expect(service.get()).rejects.toThrow("STORAGE_INVALID");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects an unbounded persisted location timestamp before network access", async () => {
    const root = await makeRoot();
    const encryption = createEncryption();
    const initial = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption });
    await initial.configure("Rochester", 7);
    const locationPath = join(root, "weather-location.json");
    const document = JSON.parse(await readFile(locationPath, "utf8")) as Record<string, unknown>;
    await writeFile(locationPath, JSON.stringify({
      ...document,
      updatedAt: `2026-08-30T00:00:00.${"0".repeat(1_000)}Z`
    }), "utf8");
    await rm(join(root, "weather-cache.json"), { force: true });
    const fetcher = createFetcher();
    const service = new WeatherService({ rootDirectory: root, fetcher, encryption });

    await expect(service.get()).rejects.toThrow("STORAGE_INVALID");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("enforces byte limits and an exact JSON media type before parsing provider data", async () => {
    const tooLarge = new Uint8Array((1024 * 1024) + 1);
    tooLarge.fill(65);
    const oversized = new WeatherService({
      rootDirectory: await makeRoot(),
      fetcher: vi.fn(async () => bytesResponse(tooLarge)),
      encryption: createEncryption()
    });
    await expect(oversized.searchLocations("Rochester")).rejects.toThrow("API_INVALID");

    const jsonp = new WeatherService({
      rootDirectory: await makeRoot(),
      fetcher: vi.fn(async () => response({ results: [location] }, "application/jsonp")),
      encryption: createEncryption()
    });
    await expect(jsonp.searchLocations("Rochester")).rejects.toThrow("API_INVALID");
  });

  it("rejects out-of-range provider temperatures and invalid cache expiry invariants", async () => {
    const invalidForecast = new WeatherService({
      rootDirectory: await makeRoot(),
      fetcher: vi.fn(async (url: URL) => response(url.hostname === "geocoding-api.open-meteo.com" ? { results: [location] } : {
        ...weather,
        current: { ...weather.current, temperature_2m: 151 }
      })),
      encryption: createEncryption()
    });
    await expect(invalidForecast.configure("Rochester", 7)).rejects.toThrow("API_INVALID");

    const root = await makeRoot();
    const initial = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await initial.configure("Rochester", 7);
    const cachePath = join(root, "weather-cache.json");
    const cache = JSON.parse(await readFile(cachePath, "utf8")) as Record<string, unknown>;
    await writeFile(cachePath, JSON.stringify({ ...cache, expiresAt: "2099-01-01T00:00:00.000Z" }), "utf8");
    const service = new WeatherService({ rootDirectory: root, fetcher: vi.fn(), encryption: createEncryption() });
    await expect(service.get()).rejects.toThrow("STORAGE_INVALID");
  });

  it("rejects corrupt storage, malformed provider JSON, and selection IDs not in current results", async () => {
    const root = await makeRoot();
    await writeFile(join(root, "weather-location.json"), "{invalid", "utf8");
    const service = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await expect(service.get()).rejects.toThrow("STORAGE_INVALID");

    const malformed = new WeatherService({ rootDirectory: await makeRoot(), fetcher: vi.fn(async () => response({ results: "no" })), encryption: createEncryption() });
    await expect(malformed.searchLocations("Rochester")).rejects.toThrow("API_INVALID");
  });

  it("removes both documents without exposing plaintext", async () => {
    const root = await makeRoot();
    const service = new WeatherService({ rootDirectory: root, fetcher: createFetcher(), encryption: createEncryption() });
    await service.configure("Rochester", 7);

    await expect(service.remove()).resolves.toBeUndefined();
    await expect(readFile(join(root, "weather-location.json"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(join(root, "weather-cache.json"))).rejects.toMatchObject({ code: "ENOENT" });
    await expect(service.remove()).resolves.toBeUndefined();
  });
});


