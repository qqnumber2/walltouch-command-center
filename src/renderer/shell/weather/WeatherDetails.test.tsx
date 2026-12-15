import { fireEvent, render, screen, within } from "@testing-library/react";
import type { WeatherSnapshot } from "../../../shared/weather";
import { WeatherDetails } from "./WeatherDetails";

const weather = {
  locationLabel: "Vienna, Virginia", temperatureF: 74, apparentTemperatureF: 76, isDay: false, weatherCode: 0, highF: 81, lowF: 65,
  dailyForecast: [{ date: "2026-09-12", weatherCode: 61, highF: 79, lowF: 63, precipitationProbability: 80 }],
  hourlyForecast: [{ at: "2026-09-12T00:00:00Z", temperatureF: 73, weatherCode: 0, precipitationProbability: 0, isDay: false }, { at: "2026-09-12T01:00:00Z", temperatureF: 70, weatherCode: 61, precipitationProbability: 40, isDay: false }],
  forecastTimeZone: "America/New_York", updatedAt: "2026-09-11T23:30:00Z", expiresAt: "2026-09-12T00:00:00Z", stale: false
} satisfies WeatherSnapshot;

describe("WeatherDetails", () => {
  it("refreshes on demand, prevents duplicate requests, and keeps the forecast after a failure", async () => {
    let reject!: (error: Error) => void;
    const refresh = vi.fn(() => new Promise<void>((_resolve, fail) => { reject = fail; }));
    const { rerender } = render(<WeatherDetails weather={weather} now={new Date("2026-09-11T23:35:00Z")} onClose={vi.fn()} onChooseLocation={vi.fn()} onRefresh={refresh} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh weather" }));
    expect(screen.getByRole("button", { name: "Refresh weather" })).toBeDisabled();
    expect(refresh).toHaveBeenCalledTimes(1);
    reject(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not refresh");
    expect(screen.getByRole("button", { name: "Refresh weather" })).toBeEnabled();
    expect(screen.getByText("74°")).toBeInTheDocument();
    rerender(<WeatherDetails weather={{ ...weather, updatedAt: "2026-09-11T23:36:00Z" }} now={new Date("2026-09-11T23:36:00Z")} onClose={vi.fn()} onChooseLocation={vi.fn()} onRefresh={refresh} />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
  it("switches the graph and hourly values between temperature, UV and precipitation chance", () => {
    const forecast = { ...weather, hourlyForecast: weather.hourlyForecast.map((hour, index) => ({ ...hour, uvIndex: index ? 6.4 : 0 })) };
    render(<WeatherDetails weather={forecast} now={new Date("2026-09-11T23:35:00Z")} locale="en-US" onClose={vi.fn()} onChooseLocation={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Temperature" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("img", { name: /Forecast temperature trend/ })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "UV index" }));
    expect(screen.getByRole("button", { name: "UV index" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("img", { name: /Forecast UV index trend/ })).toBeVisible();
    expect(within(screen.getByRole("list", { name: "Hourly forecast" })).getByText("6.4")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Precipitation" }));
    expect(screen.getByRole("img", { name: /Forecast precipitation chance trend/ })).toBeVisible();
    expect(screen.getByText("Precipitation chance (%)")).toBeVisible();
    const values = screen.getByRole("list", { name: "Hourly forecast" }).querySelectorAll("strong");
    expect(Array.from(values, value => value.textContent)).toEqual(["0%", "40%"]);
    fireEvent.click(screen.getByRole("button", { name: "Temperature" }));
    expect(screen.getByRole("img", { name: /Forecast temperature trend/ })).toBeVisible();
  });
  it("does not substitute the daily peak or zero for missing hourly UV", () => {
    render(<WeatherDetails weather={{ ...weather, uvIndexMax: 8 }} now={new Date("2026-09-11T23:35:00Z")} onClose={vi.fn()} onChooseLocation={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "UV index" }));
    expect(screen.getByText("Hourly UV index is unavailable in this forecast.")).toBeVisible();
    expect(screen.queryByRole("img", { name: /Forecast UV index trend/ })).not.toBeInTheDocument();
    expect(Array.from(screen.getByRole("list", { name: "Hourly forecast" }).querySelectorAll("strong"), value => value.textContent)).toEqual(["—", "—"]);
  });
  it.each([0, 6.4])("shows peak UV %s without calling it current conditions", (uvIndexMax) => {
    render(<WeatherDetails weather={{ ...weather, uvIndexMax }} now={new Date("2026-09-11T23:35:00Z")} locale="en-US" onClose={vi.fn()} onChooseLocation={vi.fn()} />);
    const card = screen.getByRole("region", { name: "UV index" });
    expect(card).toHaveTextContent(String(uvIndexMax));
    expect(card).toHaveTextContent("Today’s peak");
  });
  it("shows unavailable UV for older forecasts and labels cached peaks by date", () => {
    const { rerender } = render(<WeatherDetails weather={weather} now={new Date("2026-09-11T23:35:00Z")} onClose={vi.fn()} onChooseLocation={vi.fn()} />);
    expect(screen.getByRole("region", { name: "UV index" })).toHaveTextContent("Unavailable");
    rerender(<WeatherDetails weather={{ ...weather, uvIndexMax: 6.4 }} now={new Date("2026-09-13T00:00:00Z")} locale="en-US" onClose={vi.fn()} onChooseLocation={vi.fn()} />);
    const card = screen.getByRole("region", { name: "UV index" });
    expect(card).toHaveTextContent("Sep 11 peak");
    expect(card).not.toHaveTextContent("Today’s peak");
  });
  it("shows real local-hour forecasts and keeps location changes explicit", () => {
    const onChooseLocation = vi.fn();
    render(<WeatherDetails weather={weather} now={new Date("2026-09-11T23:35:00Z")} locale="en-US" onClose={vi.fn()} onChooseLocation={onChooseLocation} />);
    const panel = screen.getByRole("dialog", { name: "Weather details" });
    expect(within(panel).getByRole("heading", { name: "Vienna, Virginia" })).toBeVisible();
    expect(within(panel).getByText("Feels like 76°")).toBeVisible();
    expect(within(panel).getByRole("list", { name: "Hourly forecast" })).toHaveTextContent("8 PM");
    expect(within(panel).getByRole("list", { name: "Daily forecast" })).toHaveTextContent("80%");
    expect(onChooseLocation).not.toHaveBeenCalled();
    fireEvent.click(within(panel).getByRole("button", { name: "Change location" }));
    expect(onChooseLocation).toHaveBeenCalledOnce();
  });
  it("marks expired forecasts cached instead of presenting them as current", () => {
    render(<WeatherDetails weather={weather} now={new Date("2026-09-13T00:00:00Z")} locale="en-US" onClose={vi.fn()} onChooseLocation={vi.fn()} />);
    expect(screen.getByRole("status")).toHaveTextContent(/cached forecast/i);
    expect(screen.getByRole("list", { name: "Hourly forecast" })).toHaveTextContent("Sep 11");
  });
  it("excludes today when a fresh forecast crosses the location's midnight", () => {
    render(<WeatherDetails weather={{ ...weather, updatedAt: "2026-09-12T03:50:00Z", expiresAt: "2026-09-12T04:20:00Z", dailyForecast: [...weather.dailyForecast, { ...weather.dailyForecast[0], date: "2026-09-13" }] }} now={new Date("2026-09-12T04:05:00Z")} locale="en-US" onClose={vi.fn()} onChooseLocation={vi.fn()} />);
    const forecast = screen.getByRole("list", { name: "Daily forecast" });
    expect(forecast).not.toHaveTextContent("Sep 12");
    expect(forecast).toHaveTextContent("Sep 13");
    expect(screen.getByRole("heading", { name: "Next 1 day" })).toBeVisible();
  });
  it("explains missing data and closes without opening settings", () => {
    const onClose = vi.fn(), onChooseLocation = vi.fn();
    render(<WeatherDetails weather={null} now={new Date()} onClose={onClose} onChooseLocation={onChooseLocation} />);
    expect(screen.getByText(/no weather data/i)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Close weather" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(onChooseLocation).not.toHaveBeenCalled();
  });
});
