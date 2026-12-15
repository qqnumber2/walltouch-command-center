import type { MediaSnapshot } from "../../../shared/contracts";
import type { WeatherCategory } from "../../../shared/weather";

export type TodayWeatherMotion = Exclude<WeatherCategory, "unknown"> | "static";
export type TodayMediaMotion = MediaSnapshot["playbackState"] | "static";
export type TodayRefreshMotion = "idle" | "complete" | "static";

export interface TodayMotionStateInput {
  readonly weather: WeatherCategory | null;
  readonly spotify: {
    readonly hasCurrentItem: boolean;
    readonly playbackState: MediaSnapshot["playbackState"];
  };
  readonly refresh: Exclude<TodayRefreshMotion, "static">;
  readonly reducedMotion?: boolean;
  readonly suppressed?: boolean;
}

export interface TodayMotionState {
  readonly ambientMotion: "drift" | "static";
  readonly weatherMotion: TodayWeatherMotion;
  readonly mediaMotion: TodayMediaMotion;
  readonly refreshMotion: TodayRefreshMotion;
}

function weatherMotionFor(category: WeatherCategory | null): TodayWeatherMotion {
  switch (category) {
    case "clear":
    case "partly-cloudy":
    case "cloudy":
    case "fog":
    case "rain":
    case "snow":
    case "storm":
      return category;
    default:
      return "static";
  }
}

function mediaMotionFor(spotify: TodayMotionStateInput["spotify"]): TodayMediaMotion {
  if (!spotify.hasCurrentItem) return "static";
  switch (spotify.playbackState) {
    case "playing":
    case "paused":
    case "stopped":
      return spotify.playbackState;
    default:
      return "static";
  }
}

export function todayMotionState(input: TodayMotionStateInput): TodayMotionState {
  if (input.suppressed) {
    return { ambientMotion: "static", weatherMotion: "static", mediaMotion: "static", refreshMotion: "static" };
  }
  return {
    ambientMotion: input.reducedMotion ? "static" : "drift",
    weatherMotion: input.reducedMotion ? "static" : weatherMotionFor(input.weather),
    mediaMotion: input.reducedMotion ? "static" : mediaMotionFor(input.spotify),
    refreshMotion: input.refresh
  };
}
