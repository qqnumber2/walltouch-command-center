import { fireEvent, render, screen } from "@testing-library/react";
import type { ConnectionSnapshot, TodaySnapshot } from "../../../shared/contracts";
import { WeatherVisual } from "./WeatherVisual";

const live: ConnectionSnapshot["weather"] = { state: "live", updatedAt: "2026-09-01T15:55:00.000Z" };

function weather(category: NonNullable<TodaySnapshot["weather"]>["category"]): NonNullable<TodaySnapshot["weather"]> {
  return {
    category,
    locationLabel: "Pasadena, CA",
    temperatureF: 72,
    apparentTemperatureF: 72,
    weatherCode: 0,
    highF: 78,
    lowF: 61,
    updatedAt: "2026-09-01T15:55:00.000Z",
    expiresAt: "2026-09-01T16:55:00.000Z",
    stale: false
  };
}

describe("WeatherVisual", () => {
  it.each([
    ["clear", "Clear"],
    ["partly-cloudy", "Partly cloudy"],
    ["cloudy", "Cloudy"],
    ["fog", "Fog"],
    ["rain", "Rain"],
    ["snow", "Snow"],
    ["storm", "Storm"]
  ] as const)("renders the %s composed variant with complete text equivalents", (category, condition) => {
    render(<WeatherVisual weather={weather(category)} connection={live} isNight={false} onChooseLocation={vi.fn()} />);

    const visual = screen.getByLabelText(`${condition} weather, 72 degrees Fahrenheit`);
    expect(visual).toHaveAttribute("data-weather-variant", category);
    expect(visual).toHaveAttribute("data-weather-period", "day");
    expect(screen.getByText(condition)).toBeVisible();
    expect(screen.getByText("High 78° · Low 61°")).toBeVisible();
    expect(screen.getByText("Pasadena, CA")).toBeVisible();
  });

  it("retains a stale forecast while replacing raw status messages with compact local freshness", () => {
    render(<WeatherVisual
      weather={{ ...weather("rain"), stale: true }}
      connection={{ state: "stale", updatedAt: "2026-09-01T15:55:00.000Z", message: "Cached forecast" }}
      isNight
      onChooseLocation={vi.fn()}
    />);

    expect(screen.getByLabelText("Rain weather, 72 degrees Fahrenheit")).toHaveAttribute("data-weather-period", "night");
    expect(screen.getByText(/Weather cached/)).toBeVisible();
    expect(screen.queryByText(/Cached forecast/)).not.toBeInTheDocument();
  });

  it("renders unavailable weather as one compact accessible line without inventing zero degrees", () => {
    const onChooseLocation = vi.fn();
    render(<WeatherVisual weather={null} connection={{ state: "disconnected", updatedAt: null }} isNight={false} onChooseLocation={onChooseLocation} />);

    const unavailable = screen.getByLabelText("Weather unavailable");
    expect(unavailable).toHaveAttribute("data-weather-variant", "unavailable");
    expect(unavailable).toHaveClass("weather-unavailable-compact");
    expect(unavailable).toHaveStyle({ display: "flex", alignItems: "center", gap: "12px" });
    expect(unavailable.children).toHaveLength(3);
    expect(unavailable.querySelector(".weather-art")).not.toBeInTheDocument();
    expect(unavailable.querySelector("svg")).toHaveAttribute("width", "20");
    expect(screen.getByText("Weather unavailable")).toBeVisible();
    expect(screen.queryByText(/No forecast is available/)).not.toBeInTheDocument();
    expect(screen.queryByText(/0°/)).not.toBeInTheDocument();
    const actions = screen.getAllByRole("button");
    expect(actions).toHaveLength(1);
    expect(actions[0]).toHaveClass("today-weather-compact-action");
    fireEvent.click(actions[0]);
    expect(onChooseLocation).toHaveBeenCalledTimes(1);
  });
});
