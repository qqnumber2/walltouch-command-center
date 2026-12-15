import { useEffect, useRef, useState } from "react";
import { CloudOff, Droplets, MapPin, RefreshCw, Sun, X } from "lucide-react";
import { weatherCategoryForCode, type WeatherSnapshot } from "../../../shared/weather";
import { Pressable } from "../../shared/interaction/Pressable";
import { WeatherArtwork } from "../today/modules/WeatherArtwork";
import { buildWeatherGraph, type WeatherGraphMetric } from "./weatherGraph";
import "./weather-details.css";
export interface WeatherDetailsProps { weather: WeatherSnapshot | null; now: Date; locale?: string; onClose(): void; onChooseLocation(): void; onRefresh?(): Promise<void> }
const condition = (code: number): string => { const category = weatherCategoryForCode(code); return category === "unknown" ? "Conditions unavailable" : category.charAt(0).toUpperCase() + category.slice(1).replaceAll("-", " "); };
const degrees = (value: number): string => `${Math.round(value)}°`;

export function WeatherDetails({ weather, now, locale = navigator.language || "en-US", onClose, onChooseLocation, onRefresh }: WeatherDetailsProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [metric, setMetric] = useState<WeatherGraphMetric>("temperature");
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const refreshingRef = useRef(false);
  const refresh = async (): Promise<void> => {
    if (!onRefresh || refreshingRef.current) return;
    refreshingRef.current = true; setRefreshing(true); setRefreshError(null);
    try { await onRefresh(); } catch { setRefreshError(weather?.updatedAt ?? ""); }
    finally { refreshingRef.current = false; setRefreshing(false); }
  };
  const showRefreshError = refreshError !== null && (weather?.stale || (weather?.updatedAt ?? "") === refreshError);
  useEffect(() => {
    const panel = dialog.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (panel) {
      if (typeof panel.showModal === "function") panel.showModal();
      else panel.open = true;
      panel.querySelector<HTMLElement>("button")?.focus();
    }
    return () => { if (panel?.open && typeof panel.close === "function") panel.close(); if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  const cached = weather && (weather.stale || Date.parse(weather.expiresAt) <= now.getTime());
  const zone = weather?.forecastTimeZone;
  const hourFormat = new Intl.DateTimeFormat(locale, { hour: "numeric", timeZone: zone });
  const dateFormat = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: zone });
  const updatedFormat = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short", timeZone: zone });
  const localParts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: zone }).formatToParts(now);
  const localDate = ["year", "month", "day"].map(part => localParts.find(value => value.type === part)?.value).join("-");
  const daily = (weather?.dailyForecast ?? []).filter(day => cached || day.date > localDate);
  const hours = weather?.hourlyForecast ?? [];
  const metricLabel = metric === "temperature" ? "temperature" : metric === "uv" ? "UV index" : "precipitation chance";
  const metricUnits = metric === "temperature" ? "Temperatures in °F" : metric === "uv" ? "UV index" : "Precipitation chance (%)";
  const readings = hours.map(hour => ({ at: hour.at, value: metric === "temperature" ? hour.temperatureF : metric === "uv" ? hour.uvIndex ?? null : hour.precipitationProbability }));
  const graph = buildWeatherGraph(readings, metric);
  const formatValue = (value: number | null): string => value === null ? "—" : metric === "temperature" ? degrees(value) : metric === "precipitation" ? `${Math.round(value)}%` : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
  const dayMin = Math.min(...daily.map(day => day.lowF)), dayMax = Math.max(...daily.map(day => day.highF));
  return <dialog ref={dialog} className="weather-details" aria-label="Weather details" onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="weather-details-header"><div><span className="kicker">YOUR LOCAL OUTLOOK</span><h1>{weather?.locationLabel ?? "Weather"}</h1></div><Pressable className="weather-close" aria-label="Close weather" onClick={onClose}><X aria-hidden="true" /></Pressable></header>
    <div className="weather-details-body">
      <div className="weather-refresh-controls"><span>Updates automatically every 15 minutes</span><Pressable aria-label="Refresh weather" disabled={refreshing || !onRefresh} onClick={() => void refresh()}><RefreshCw aria-hidden="true" />{refreshing ? "Refreshing…" : "Refresh now"}</Pressable></div>
      {refreshing && <p role="status">Getting the latest weather…</p>}
      {showRefreshError && <p role="alert">Could not refresh the weather. Your last forecast is still shown; WallTouch will retry automatically.</p>}
      {!weather ? <div className="weather-details-empty"><CloudOff aria-hidden="true" /><h2>No weather data yet</h2><p>Choose your location to see the current weather and forecast here in WallTouch.</p></div> : <>
        <div className="weather-details-current"><div><span className="weather-details-now">{cached ? "Last reported" : "Right now"}</span><strong className="weather-details-temperature">{degrees(weather.temperatureF)}<small>F</small></strong><h2>{condition(weather.weatherCode)}</h2><p>Feels like {degrees(weather.apparentTemperatureF)}</p><p>High {degrees(weather.highF)} <span>·</span> Low {degrees(weather.lowF)}</p></div><div className="weather-detail-art" role="img" aria-label={`${condition(weather.weatherCode)}${weather.isDay === false ? " at night" : ""}`}><WeatherArtwork label={condition(weather.weatherCode)} isDay={weather.isDay} /></div></div>
        <p className="weather-details-freshness" role={cached ? "status" : undefined}>{cached ? "Cached forecast · " : "Updated "}{updatedFormat.format(new Date(weather.updatedAt))}{cached ? ". Weather will refresh when the connection is available." : ""}</p>
        <section className="weather-details-uv" aria-label="UV index">
          <Sun aria-hidden="true" />
          <div><h2>UV index</h2><p>{!cached && dateFormat.format(new Date(weather.updatedAt)) === dateFormat.format(now) ? "Today’s peak" : `${dateFormat.format(new Date(weather.updatedAt))} peak`} · Forecast maximum</p></div>
          <strong>{weather.uvIndexMax == null ? "Unavailable" : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(weather.uvIndexMax)}</strong>
        </section>
        <section className="weather-details-hourly"><div className="weather-details-section-heading"><h2>{cached ? "Saved hourly outlook" : "Hourly outlook"}</h2><span>{metricUnits}</span></div>
          <div className="weather-graph-options" role="group" aria-label="Weather graph">
            {([['temperature', 'Temperature'], ['uv', 'UV index'], ['precipitation', 'Precipitation']] as const).map(([value, label]) => <Pressable key={value} aria-pressed={metric === value} onClick={() => setMetric(value)}>{label}</Pressable>)}
          </div>
          {hours.length ? <>
            {graph.points.length ? <>
              <div className="weather-graph-plot">
                <div className="weather-graph-scale" aria-hidden="true"><span>{formatValue(graph.maximum)}</span><span>{formatValue(graph.minimum)}</span></div>
                <svg className="weather-hourly-curve" viewBox="0 0 1000 140" preserveAspectRatio="none" role="img" aria-label={`Forecast ${metricLabel} trend, ${hours.length} hours, scale ${formatValue(graph.minimum)} to ${formatValue(graph.maximum)}${graph.points.length < hours.length ? ', gaps indicate unavailable readings' : ''}`}>
                  <path d="M0,18 H1000 M0,118 H1000" fill="none" stroke="var(--wt-border)" vectorEffect="non-scaling-stroke" />
                  {graph.segments.map((line, index) => <path key={index} d={line} fill="none" stroke="var(--wt-primary)" strokeWidth="3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />)}
                  {graph.points.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r="4" fill="var(--wt-primary)" />)}
                </svg>
              </div>
              <div className="weather-graph-times"><span>{dateFormat.format(new Date(hours[0]!.at))} · {hourFormat.format(new Date(hours[0]!.at))}</span><span>{dateFormat.format(new Date(hours.at(-1)!.at))} · {hourFormat.format(new Date(hours.at(-1)!.at))}</span></div>
              {graph.points.length < hours.length && <p className="weather-details-note">Gaps indicate unavailable readings.</p>}
            </> : <p className="weather-details-note" role="status">Hourly {metricLabel} is unavailable in this forecast.</p>}
            <ul className="weather-hourly-list" aria-label="Hourly forecast" tabIndex={0}>{hours.map((hour, index) => <li key={hour.at}><time dateTime={hour.at}>{hourFormat.format(new Date(hour.at))}<small>{dateFormat.format(new Date(hour.at))}</small></time><span className="weather-hourly-art" role="img" aria-label={condition(hour.weatherCode)}><WeatherArtwork label={condition(hour.weatherCode)} isDay={hour.isDay} /></span><strong aria-label={`${metricLabel}: ${readings[index]!.value === null ? 'Unavailable' : formatValue(readings[index]!.value)}`}>{formatValue(readings[index]!.value)}</strong>{metric !== "precipitation" && <span className="weather-rain"><Droplets aria-hidden="true" />{hour.precipitationProbability === null ? "—" : `${Math.round(hour.precipitationProbability)}%`}</span>}</li>)}</ul>
            <p className="weather-details-note">Swipe the hours to explore · Times are local to {weather.locationLabel}.</p>
          </> : <p className="weather-details-note">Hourly detail is not available in this forecast yet. Current conditions and daily forecasts remain available below.</p>}
        </section>
        <section className="weather-details-daily"><div className="weather-details-section-heading"><h2>{cached ? "Saved daily outlook" : daily.length ? `Next ${daily.length} ${daily.length === 1 ? "day" : "days"}` : "Daily outlook"}</h2><span>Low / high · Rain chance</span></div>
          {daily.length ? <ul aria-label="Daily forecast">{daily.map(day => <li key={day.date}><time dateTime={day.date}>{new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(new Date(`${day.date}T12:00:00Z`))}<small>{new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(`${day.date}T12:00:00Z`))}</small></time><span className="weather-day-art" role="img" aria-label={condition(day.weatherCode)}><WeatherArtwork label={condition(day.weatherCode)} /></span><span className="weather-day-label">{condition(day.weatherCode)}</span><span className="weather-day-low">{degrees(day.lowF)}</span><span className="weather-day-range" aria-hidden="true"><i style={{ left: `${(day.lowF - dayMin) / Math.max(1, dayMax - dayMin) * 100}%`, width: `${Math.max(2, (day.highF - day.lowF) / Math.max(1, dayMax - dayMin) * 100)}%` }} /></span><strong>{degrees(day.highF)}</strong><span className="weather-rain"><Droplets aria-hidden="true" />{day.precipitationProbability === null ? "—" : `${Math.round(day.precipitationProbability)}%`}</span></li>)}</ul> : <p className="weather-details-note">Daily forecasts are unavailable. Your current conditions are shown above.</p>}
        </section>
      </>}
      <footer className="weather-details-footer"><span>Forecast data: Open-Meteo</span><Pressable className="secondary-button" onClick={onChooseLocation}><MapPin aria-hidden="true" /> {weather ? "Change location" : "Choose location"}</Pressable></footer>
    </div>
  </dialog>;
}
