import { lstat, mkdir, open, rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import writeFileAtomic from "write-file-atomic";
import { z } from "zod";
import { type WeatherEncryption, type WeatherErrorCode, type WeatherFetcher, type WeatherForecastHour, type WeatherLocationChoice, type WeatherServiceOptions, type WeatherSnapshot, weatherSnapshotSchema } from "../shared/weather";

const MAX_DOCUMENT_BYTES = 64 * 1024;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 10_000;
const CACHE_LIFETIME_MS = 30 * 60 * 1000;
const LEGACY_CACHE_LIFETIME_MS = 24 * 60 * 60 * 1000;
const fahrenheitSchema = z.number().finite().min(-150).max(150);
const weatherCodeSchema = z.number().int().safe().min(0).max(99);
const probabilitySchema = z.number().finite().min(0).max(100).nullable();
const epochSecondsSchema = z.number().int().safe().min(0).max(253402214400);
const persistedTimestampSchema = z.string().max(35).datetime({ offset: true });
const privateDocumentSchema = z.strictObject({ version: z.literal(1), ciphertext: z.string().min(4).max(MAX_DOCUMENT_BYTES).regex(/^[A-Za-z0-9+/]+={0,2}$/), updatedAt: persistedTimestampSchema });
const privatePayloadSchema = z.strictObject({ latitude: z.number().finite().min(-90).max(90), longitude: z.number().finite().min(-180).max(180), timezone: z.string().trim().min(1).max(120), displayLabel: z.string().trim().min(1).max(240) });
const persistedCacheSchema = z.strictObject({
  uvIndexMax: weatherSnapshotSchema.shape.uvIndexMax,
  isDay: weatherSnapshotSchema.shape.isDay,
  dailyForecast: weatherSnapshotSchema.shape.dailyForecast,
  hourlyForecast: weatherSnapshotSchema.shape.hourlyForecast,
  forecastTimeZone: weatherSnapshotSchema.shape.forecastTimeZone,
  label: z.string().trim().min(1).max(240), temperatureF: fahrenheitSchema, apparentTemperatureF: fahrenheitSchema, weatherCode: weatherCodeSchema, highF: fahrenheitSchema, lowF: fahrenheitSchema, updatedAt: persistedTimestampSchema, expiresAt: persistedTimestampSchema, stale: z.boolean(), errorCode: z.enum(["ENCRYPTION_UNAVAILABLE", "INVALID_QUERY", "STORAGE_INVALID", "NETWORK_FAILURE", "API_INVALID", "LOCATION_UNAVAILABLE", "SELECTION_INVALID"]).optional()
});
const geocodeResultSchema = z.object({ id: z.number().int().safe().positive(), name: z.string().trim().min(1).max(160), admin1: z.string().trim().min(1).max(160).optional(), country: z.string().trim().min(1).max(160), latitude: z.number().finite().min(-90).max(90), longitude: z.number().finite().min(-180).max(180), timezone: z.string().trim().min(1).max(120) });
const geocodeResponseSchema = z.object({ results: z.array(geocodeResultSchema).min(1).max(5) });
const forecastResponseSchema = z.object({
  utc_offset_seconds: z.number().int().min(-43200).max(50400),
  current: z.object({ temperature_2m: fahrenheitSchema, apparent_temperature: fahrenheitSchema, is_day: z.number().int().min(0).max(1), weather_code: weatherCodeSchema }),
  daily: z.object({
    uv_index_max: z.array(z.number().finite().min(0).max(100).nullable()).length(8).nullish().catch(null),
    time: z.array(epochSecondsSchema).length(8).refine((dates) => dates.every((date, index) => index === 0 || date - dates[index - 1]! === 86400)),
    weather_code: z.array(weatherCodeSchema).length(8),
    temperature_2m_max: z.array(fahrenheitSchema).length(8),
    temperature_2m_min: z.array(fahrenheitSchema).length(8),
    precipitation_probability_max: z.array(probabilitySchema).length(8)
  }),
  hourly: z.unknown().optional()
});
const hourlyResponseSchema = z.object({
  uv_index: z.array(z.number().finite().min(0).max(100).nullable().catch(null)).max(200).nullish().catch(null),
  time: z.array(epochSecondsSchema).max(200).refine((times) => times.every((time, index) => index === 0 || time - times[index - 1]! === 3600)),
  temperature_2m: z.array(fahrenheitSchema).max(200),
  precipitation_probability: z.array(probabilitySchema).max(200),
  weather_code: z.array(weatherCodeSchema).max(200),
  is_day: z.array(z.number().int().min(0).max(1)).max(200).optional()
}).refine((hourly) => [hourly.temperature_2m, hourly.precipitation_probability, hourly.weather_code, ...(hourly.is_day ? [hourly.is_day] : [])].every((values) => values.length === hourly.time.length));
type SavedLocation = z.infer<typeof privatePayloadSchema>;
type GeocodeResult = z.infer<typeof geocodeResultSchema>;
type PersistedCache = z.infer<typeof persistedCacheSchema>;

export class WeatherServiceError extends Error { constructor(readonly code: WeatherErrorCode) { super(code); this.name = "WeatherServiceError"; } }

export class WeatherService {
  private readonly rootDirectory: string;
  private readonly locationPath: string;
  private readonly cachePath: string;
  private readonly fetcher: WeatherFetcher;
  private readonly encryption: WeatherEncryption;

  constructor({ rootDirectory, fetcher, encryption }: WeatherServiceOptions) {
    this.rootDirectory = resolve(rootDirectory);
    this.locationPath = join(this.rootDirectory, "weather-location.json");
    this.cachePath = join(this.rootDirectory, "weather-cache.json");
    this.fetcher = fetcher;
    this.encryption = encryption;
  }

  async searchLocations(query: string): Promise<WeatherLocationChoice[]> { return (await this.geocode(this.validateQuery(query))).map((result) => ({ id: result.id, displayLabel: displayLabel(result) })); }

  async configure(query: string, selectionId: number): Promise<WeatherSnapshot> {
    const normalizedQuery = this.validateQuery(query);
    if (!Number.isSafeInteger(selectionId) || selectionId <= 0) throw this.error("SELECTION_INVALID");
    if (!await this.isEncryptionAvailable()) throw this.error("ENCRYPTION_UNAVAILABLE");
    const selected = (await this.geocode(normalizedQuery)).find((result) => result.id === selectionId);
    if (!selected) throw this.error("SELECTION_INVALID");
    const saved = { latitude: selected.latitude, longitude: selected.longitude, timezone: selected.timezone, displayLabel: displayLabel(selected) };
    const snapshot = await this.fetchSnapshot(saved);
    await this.writeLocation(saved);
    await this.writeCache(snapshot);
    return snapshot;
  }

  async get({ forceRefresh = false }: { forceRefresh?: boolean } = {}): Promise<WeatherSnapshot> {
    const cache = await this.readCache();
    if (!forceRefresh && cache && !cache.stale && cache.uvIndexMax !== undefined && cache.isDay !== undefined && cache.dailyForecast?.length === 7 && cache.hourlyForecast !== undefined && cache.hourlyForecast.every(hour => hour.uvIndex !== undefined) && cache.forecastTimeZone &&
      Date.parse(cache.expiresAt) - Date.parse(cache.updatedAt) === CACHE_LIFETIME_MS &&
      Date.parse(cache.expiresAt) > this.now()) return cache;
    if (!await this.isEncryptionAvailable()) throw this.error("ENCRYPTION_UNAVAILABLE");
    const saved = await this.readLocation();
    try {
      const snapshot = await this.fetchSnapshot(saved);
      await this.writeCache(snapshot);
      return snapshot;
    } catch (error) {
      if (cache && error instanceof WeatherServiceError && isRefreshFailure(error.code)) return this.stale(cache, error.code);
      throw error instanceof WeatherServiceError ? error : this.error("NETWORK_FAILURE");
    }
  }

  async verifySavedLocation(): Promise<WeatherSnapshot> {
    if (!await this.isEncryptionAvailable()) throw this.error("ENCRYPTION_UNAVAILABLE");
    const saved = await this.readLocation();
    const snapshot = await this.fetchSnapshot(saved);
    if (snapshot.stale || Date.parse(snapshot.expiresAt) <= this.now()) throw this.error("API_INVALID");
    await this.writeCache(snapshot);
    return snapshot;
  }

  async remove(): Promise<void> { await Promise.all([rm(this.locationPath, { force: true }), rm(this.cachePath, { force: true })]); }
  private validateQuery(query: string): string { const normalized = typeof query === "string" ? query.trim() : ""; if (normalized.length < 2 || normalized.length > 160) throw this.error("INVALID_QUERY"); return normalized; }
  private async isEncryptionAvailable(): Promise<boolean> { try { return await this.encryption.isAvailable(); } catch { return false; } }

  private async geocode(query: string): Promise<GeocodeResult[]> {
    const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
    url.search = new URLSearchParams({ name: query, count: "5", language: "en", format: "json" }).toString();
    const parsed = geocodeResponseSchema.safeParse(await this.fetchJson(url));
    if (!parsed.success || new Set(parsed.data.results.map((result) => result.id)).size !== parsed.data.results.length) throw this.error("API_INVALID");
    return parsed.data.results;
  }

  private async fetchSnapshot(location: SavedLocation): Promise<WeatherSnapshot> {
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.search = new URLSearchParams({ latitude: String(location.latitude), longitude: String(location.longitude), current: "temperature_2m,apparent_temperature,is_day,weather_code", daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,uv_index_max", hourly: "temperature_2m,precipitation_probability,weather_code,is_day,uv_index", temperature_unit: "fahrenheit", timezone: location.timezone, forecast_days: "8", timeformat: "unixtime" }).toString();
    const parsed = forecastResponseSchema.safeParse(await this.fetchJson(url));
    if (!parsed.success) throw this.error("API_INVALID");
    const updatedAt = new Date(this.now());
    const daily = parsed.data.daily;
    // Open-Meteo daily epochs use the response's fixed offset, including across DST.
    // Applying an IANA zone to each daily epoch could move midnight to the prior date.
    const dailyForecast = daily.time.slice(1).map((time, index) => ({
      date: new Date((time + parsed.data.utc_offset_seconds) * 1000).toISOString().slice(0, 10),
      weatherCode: daily.weather_code[index + 1],
      highF: daily.temperature_2m_max[index + 1],
      lowF: daily.temperature_2m_min[index + 1],
      precipitationProbability: daily.precipitation_probability_max[index + 1]
    }));
    const hourlyForecast = nextForecastHours(parsed.data.hourly, updatedAt.getTime());
    return weatherSnapshotSchema.parse({ uvIndexMax: daily.uv_index_max?.[0] ?? null, locationLabel: location.displayLabel, temperatureF: parsed.data.current.temperature_2m, apparentTemperatureF: parsed.data.current.apparent_temperature, isDay: parsed.data.current.is_day === 1, weatherCode: parsed.data.current.weather_code, highF: daily.temperature_2m_max[0], lowF: daily.temperature_2m_min[0], dailyForecast, hourlyForecast, forecastTimeZone: location.timezone, updatedAt: updatedAt.toISOString(), expiresAt: new Date(updatedAt.getTime() + CACHE_LIFETIME_MS).toISOString(), stale: false });
  }

  private async fetchJson(url: URL): Promise<unknown> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      let response: Response;
      try {
        response = await this.fetcher(url, { redirect: "error", signal: controller.signal });
      } catch {
        throw this.error("NETWORK_FAILURE");
      }
      if (!response.ok || response.redirected) throw this.error("NETWORK_FAILURE");
      const mediaType = response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
      if (mediaType !== "application/json") throw this.error("API_INVALID");
      const contentLength = Number(response.headers.get("content-length"));
      if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) throw this.error("API_INVALID");
      let bytes: Uint8Array;
      try {
        bytes = await readResponseBytes(response, MAX_RESPONSE_BYTES);
      } catch {
        throw this.error(controller.signal.aborted ? "NETWORK_FAILURE" : "API_INVALID");
      }
      try { return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown; } catch { throw this.error("API_INVALID"); }
    } finally {
      clearTimeout(timeout);
    }
  }

  private async readLocation(): Promise<SavedLocation> {
    const document = privateDocumentSchema.safeParse(await this.readJson(this.locationPath));
    if (!document.success) throw this.error("STORAGE_INVALID");
    const ciphertext = Buffer.from(document.data.ciphertext, "base64");
    if (ciphertext.toString("base64") !== document.data.ciphertext) throw this.error("STORAGE_INVALID");
    let plaintext: string;
    try { plaintext = await this.encryption.decrypt(ciphertext); } catch { throw this.error("STORAGE_INVALID"); }
    const payload = privatePayloadSchema.safeParse(parseJson(plaintext));
    if (!payload.success) throw this.error("STORAGE_INVALID");
    return payload.data;
  }

  private async readCache(): Promise<WeatherSnapshot | null> {
    const value = await this.readJson(this.cachePath);
    if (value === undefined) return null;
    const parsed = persistedCacheSchema.safeParse(value);
    if (!parsed.success || !isCacheLifetimeValid(parsed.data)) throw this.error("STORAGE_INVALID");
    return weatherSnapshotSchema.parse({ uvIndexMax: parsed.data.uvIndexMax, locationLabel: parsed.data.label, temperatureF: parsed.data.temperatureF, apparentTemperatureF: parsed.data.apparentTemperatureF, ...(parsed.data.isDay !== undefined ? { isDay: parsed.data.isDay } : {}), weatherCode: parsed.data.weatherCode, highF: parsed.data.highF, lowF: parsed.data.lowF, ...(parsed.data.dailyForecast ? { dailyForecast: parsed.data.dailyForecast } : {}), ...(parsed.data.hourlyForecast ? { hourlyForecast: parsed.data.hourlyForecast } : {}), ...(parsed.data.forecastTimeZone ? { forecastTimeZone: parsed.data.forecastTimeZone } : {}), updatedAt: parsed.data.updatedAt, expiresAt: parsed.data.expiresAt, stale: parsed.data.stale, ...(parsed.data.errorCode ? { errorCode: parsed.data.errorCode } : {}) });
  }

  private async readJson(path: string): Promise<unknown | undefined> { try { return JSON.parse(await readBoundedFile(path, MAX_DOCUMENT_BYTES)) as unknown; } catch (error) { if (isMissingFile(error)) return undefined; throw this.error("STORAGE_INVALID"); } }
  private async writeLocation(location: SavedLocation): Promise<void> { let encrypted: Buffer | Uint8Array; try { encrypted = await this.encryption.encrypt(JSON.stringify(location)); } catch { throw this.error("ENCRYPTION_UNAVAILABLE"); } await this.writeJson(this.locationPath, privateDocumentSchema.parse({ version: 1, ciphertext: Buffer.from(encrypted).toString("base64"), updatedAt: new Date(this.now()).toISOString() })); }
  private async writeCache(snapshot: WeatherSnapshot): Promise<void> {
    const value = weatherSnapshotSchema.parse(snapshot);
    const cache = persistedCacheSchema.parse({ uvIndexMax: value.uvIndexMax, label: value.locationLabel, temperatureF: value.temperatureF, apparentTemperatureF: value.apparentTemperatureF, ...(value.isDay !== undefined ? { isDay: value.isDay } : {}), weatherCode: value.weatherCode, highF: value.highF, lowF: value.lowF, ...(value.dailyForecast ? { dailyForecast: value.dailyForecast } : {}), ...(value.hourlyForecast ? { hourlyForecast: value.hourlyForecast } : {}), ...(value.forecastTimeZone ? { forecastTimeZone: value.forecastTimeZone } : {}), updatedAt: value.updatedAt, expiresAt: value.expiresAt, stale: value.stale, ...(value.errorCode ? { errorCode: value.errorCode } : {}) });
    await this.writeJson(this.cachePath, cache);
  }
  private async writeJson(path: string, value: object): Promise<void> { try { await mkdir(dirname(path), { recursive: true }); await writeFileAtomic(path, `${JSON.stringify(value)}\n`, { encoding: "utf8", fsync: true }); } catch { throw this.error("STORAGE_INVALID"); } }
  private stale(cache: WeatherSnapshot, code: WeatherErrorCode): WeatherSnapshot { return weatherSnapshotSchema.parse({ ...cache, stale: true, errorCode: code }); }
  private error(code: WeatherErrorCode): WeatherServiceError { return new WeatherServiceError(code); }
  private now(): number { return Date.now(); }
}

function nextForecastHours(value: unknown, now: number): WeatherForecastHour[] {
  const parsed = hourlyResponseSchema.safeParse(value);
  if (!parsed.success) return [];
  const hourly = parsed.data;
  const first = hourly.time.findIndex((time) => time * 1000 >= now);
  if (first < 0) return [];
  return hourly.time.slice(first, first + 24).map((time, offset) => {
    const index = first + offset;
    return { at: new Date(time * 1000).toISOString(), uvIndex: hourly.uv_index?.length === hourly.time.length ? hourly.uv_index[index] ?? null : null, temperatureF: hourly.temperature_2m[index]!, precipitationProbability: hourly.precipitation_probability[index]!, weatherCode: hourly.weather_code[index]!, ...(hourly.is_day ? { isDay: hourly.is_day[index] === 1 } : {}) };
  });
}

function displayLabel(result: GeocodeResult): string { return `${result.name}, ${result.admin1 ?? result.country}`; }
function parseJson(value: string): unknown { try { return JSON.parse(value) as unknown; } catch { return undefined; } }
function isMissingFile(error: unknown): error is NodeJS.ErrnoException { return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"; }
function isRefreshFailure(code: WeatherErrorCode): boolean { return code === "NETWORK_FAILURE" || code === "API_INVALID"; }
function isCacheLifetimeValid(cache: PersistedCache): boolean { const updatedAt = Date.parse(cache.updatedAt); const expiresAt = Date.parse(cache.expiresAt); return Number.isFinite(updatedAt) && Number.isFinite(expiresAt) && [CACHE_LIFETIME_MS, LEGACY_CACHE_LIFETIME_MS].includes(expiresAt - updatedAt); }
async function readResponseBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (!response.body) throw new Error("No response body");
  const reader = response.body.getReader(); const chunks: Uint8Array[] = []; let length = 0;
  try { while (true) { const { done, value } = await reader.read(); if (done) break; length += value.byteLength; if (length > maxBytes) { await reader.cancel(); throw new Error("Response too large"); } chunks.push(value); } } finally { reader.releaseLock(); }
  const output = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.byteLength; } return output;
}
async function readBoundedFile(path: string, maxBytes: number): Promise<string> {
  const before = await lstat(path); if (!before.isFile() || before.isSymbolicLink() || before.size > maxBytes) throw new Error("Invalid file");
  const handle = await open(path, "r");
  try { const opened = await handle.stat(); if (!opened.isFile() || opened.dev !== before.dev || opened.ino !== before.ino || opened.size > maxBytes) throw new Error("Invalid file"); const buffer = Buffer.allocUnsafe(Math.min(opened.size + 1, maxBytes + 1)); const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0); if (bytesRead > maxBytes || bytesRead !== opened.size) throw new Error("Invalid file"); return new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, bytesRead)); } finally { await handle.close(); }
}

