import { Cloud, CloudFog, CloudLightning, CloudOff, CloudRain, CloudSnow, Moon, Sun } from "lucide-react";
import type { JSX } from "react";
import type { ConnectionSnapshot, TodaySnapshot } from "../../../shared/contracts";
import { Pressable } from "../../shared/interaction/Pressable";
import { ConnectionStatus } from "./ConnectionStatus";

type Weather = TodaySnapshot["weather"];
type WeatherConnection = ConnectionSnapshot["weather"];

export interface WeatherVisualProps {
  readonly weather: Weather;
  readonly connection: WeatherConnection;
  readonly isNight: boolean;
  readonly onChooseLocation: () => void;
}

const conditions = {
  clear: "Clear",
  "partly-cloudy": "Partly cloudy",
  cloudy: "Cloudy",
  fog: "Fog",
  rain: "Rain",
  snow: "Snow",
  storm: "Storm",
  unknown: "Forecast unavailable"
} as const;

function WeatherGlyph({ category, isNight }: { category: NonNullable<Weather>["category"]; isNight: boolean }): JSX.Element {
  const common = { "aria-hidden": true } as const;
  switch (category) {
    case "clear": return isNight ? <Moon {...common} /> : <Sun {...common} />;
    case "partly-cloudy": return <span className="weather-glyph-layer"><Cloud {...common} />{isNight ? <Moon {...common} /> : <Sun {...common} />}</span>;
    case "cloudy": return <Cloud {...common} />;
    case "fog": return <CloudFog {...common} />;
    case "rain": return <CloudRain {...common} />;
    case "snow": return <CloudSnow {...common} />;
    case "storm": return <CloudLightning {...common} />;
    default: return <CloudOff {...common} />;
  }
}

export function WeatherVisual({ weather, connection, isNight, onChooseLocation }: WeatherVisualProps): JSX.Element {
  if (!weather || weather.category === "unknown") {
    return <section
      className="today-weather weather-unavailable weather-unavailable-compact"
      aria-label="Weather unavailable"
      data-weather-variant="unavailable"
      data-weather-period={isNight ? "night" : "day"}
      style={{ display: "flex", alignItems: "center", gap: 12 }}
    >
      <CloudOff className="weather-compact-mark" aria-hidden="true" size={20} />
      <span>Weather unavailable</span>
      <Pressable className="today-weather-compact-action" onClick={onChooseLocation}>Choose location</Pressable>
    </section>;
  }

  const condition = conditions[weather.category];
  const temperature = Math.round(weather.temperatureF);
  return <section
    className={`today-weather weather-${weather.category}`}
    aria-label={`${condition} weather, ${temperature} degrees Fahrenheit`}
    data-weather-variant={weather.category}
    data-weather-period={isNight ? "night" : "day"}
  >
    <div className="weather-art"><WeatherGlyph category={weather.category} isNight={isNight} /></div>
    <div className="weather-reading">
      <strong>{temperature}°</strong>
      <span>{condition}</span>
    </div>
    <p>High {Math.round(weather.highF)}° · Low {Math.round(weather.lowF)}°</p>
    <p>{weather.locationLabel}</p>
    <ConnectionStatus label="Weather" status={connection} compact />
  </section>;
}
