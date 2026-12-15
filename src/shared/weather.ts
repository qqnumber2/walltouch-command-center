import { z } from "zod";

export const weatherErrorCodes = [
  "ENCRYPTION_UNAVAILABLE",
  "INVALID_QUERY",
  "STORAGE_INVALID",
  "NETWORK_FAILURE",
  "API_INVALID",
  "LOCATION_UNAVAILABLE",
  "SELECTION_INVALID"
] as const;

export const weatherErrorCodeSchema = z.enum(weatherErrorCodes);
export type WeatherErrorCode = z.infer<typeof weatherErrorCodeSchema>;

export const weatherLocationChoiceSchema = z.strictObject({
  id: z.number().int().safe().positive(),
  displayLabel: z.string().trim().min(1).max(240)
});
export type WeatherLocationChoice = z.infer<typeof weatherLocationChoiceSchema>;

export const weatherCategorySchema = z.enum([
  "clear",
  "partly-cloudy",
  "cloudy",
  "fog",
  "rain",
  "snow",
  "storm",
  "unknown"
]);
export type WeatherCategory = z.infer<typeof weatherCategorySchema>;

export function weatherCategoryForCode(code: number): WeatherCategory {
  if (code === 0) return "clear";
  if ([1, 2].includes(code)) return "partly-cloudy";
  if (code === 3) return "cloudy";
  if ([45, 48].includes(code)) return "fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) return "snow";
  if (code >= 95 && code <= 99) return "storm";
  return "unknown";
}

export const weatherForecastDaySchema = z.strictObject({
  date: z.iso.date(),
  weatherCode: z.number().int().safe().min(0).max(99),
  highF: z.number().finite().min(-150).max(150),
  lowF: z.number().finite().min(-150).max(150),
  precipitationProbability: z.number().finite().min(0).max(100).nullable()
});
export type WeatherForecastDay = z.infer<typeof weatherForecastDaySchema>;

export const weatherForecastHourSchema = z.strictObject({
  at: z.string().max(35).datetime(),
  uvIndex: z.number().finite().min(0).max(100).nullable().optional(),
  temperatureF: z.number().finite().min(-150).max(150),
  precipitationProbability: z.number().finite().min(0).max(100).nullable(),
  weatherCode: z.number().int().safe().min(0).max(99),
  isDay: z.boolean().optional()
});
export type WeatherForecastHour = z.infer<typeof weatherForecastHourSchema>;

export const weatherSnapshotSchema = z.strictObject({
  uvIndexMax: z.number().finite().min(0).max(100).nullable().optional(),
  locationLabel: z.string().trim().min(1).max(240),
  temperatureF: z.number().finite().min(-150).max(150),
  apparentTemperatureF: z.number().finite().min(-150).max(150),
  isDay: z.boolean().optional(),
  weatherCode: z.number().int().safe().min(0).max(99),
  highF: z.number().finite().min(-150).max(150),
  lowF: z.number().finite().min(-150).max(150),
  dailyForecast: z.array(weatherForecastDaySchema).max(7).optional(),
  hourlyForecast: z.array(weatherForecastHourSchema).max(24).readonly().optional(),
  forecastTimeZone: z.string().trim().min(1).max(120).refine((timeZone) => {
    try { new Intl.DateTimeFormat("en-US", { timeZone }); return true; } catch { return false; }
  }, "Invalid forecast timezone").optional(),
  updatedAt: z.string().max(35).datetime({ offset: true }),
  expiresAt: z.string().max(35).datetime({ offset: true }),
  stale: z.boolean(),
  errorCode: weatherErrorCodeSchema.optional()
});
export type WeatherSnapshot = z.infer<typeof weatherSnapshotSchema>;

export interface WeatherEncryption {
  isAvailable(): Promise<boolean>;
  encrypt(value: string): Promise<Buffer | Uint8Array>;
  decrypt(value: Buffer): Promise<string>;
}

export type WeatherFetcher = (url: URL, init: RequestInit) => Promise<Response>;

export interface WeatherServiceOptions {
  rootDirectory: string;
  fetcher: WeatherFetcher;
  encryption: WeatherEncryption;
}
