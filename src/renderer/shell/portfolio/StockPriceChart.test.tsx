import { fireEvent, render, screen, within } from "@testing-library/react";
import { StockPriceChart } from "./StockPriceChart";

const samples = [{ at: "2026-01-01T00:00:00Z", value: 80 }, { at: "2026-09-01T00:00:00Z", value: 100 }, { at: "2026-09-08T00:00:00Z", value: 110 }, { at: "2026-09-10T00:00:00Z", value: 120 }];
describe("StockPriceChart", () => {
  it("keeps the reported quote separate from daily history and date inspection", () => {
    render(<StockPriceChart symbol="ABC" samples={samples} quotePrice={125} currency="USD" locale="en-US" />);
    expect(screen.getByRole("group", { name: "Latest reported quote" })).toHaveTextContent("$125.00");
    const close = screen.getByRole("group", { name: "Latest chart close" });
    expect(close).toHaveTextContent("$120.00");
    expect(close).toHaveTextContent("Sep 10, 2026");
    fireEvent.change(screen.getByRole("slider", { name: "Inspect price date" }), { target: { value: "0" } });
    expect(screen.getByRole("status")).toHaveTextContent("$100.00");
    expect(screen.getByRole("group", { name: "Latest reported quote" })).toHaveTextContent("$125.00");
    expect(within(close).queryByText("$125.00")).not.toBeInTheDocument();
    expect(screen.getByRole("img")).toHaveAttribute("data-point-count", "3");
  });
  it("labels saved quotes as cached even when history cannot load", () => {
    render(<StockPriceChart symbol="ABC" state="unavailable" quotePrice={125} cached currency="USD" locale="en-US" />);
    expect(screen.getByRole("group", { name: "Last saved quote" })).toHaveTextContent("$125.00");
    expect(screen.queryByRole("group", { name: "Latest reported quote" })).not.toBeInTheDocument();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });
  it.each([null, 0, -10, NaN, Infinity])("does not present an invalid quote (%s) as a price", quotePrice => {
    render(<StockPriceChart symbol="ABC" samples={samples} quotePrice={quotePrice} currency="USD" locale="en-US" />);
    expect(screen.queryByRole("group", { name: "Latest reported quote" })).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Latest chart close" })).toHaveTextContent("$120.00");
  });
  it("opens sparse reported history in a usable range and preserves an explicit range choice", () => {
    const sparse = [{ at: "2026-07-01T00:00:00Z", value: 80 }, { at: "2026-09-10T00:00:00Z", value: 120 }];
    const { rerender } = render(<StockPriceChart symbol="ABC" samples={sparse} currency="USD" locale="en-US" />);
    expect(screen.getByRole("img", { name: /ABC stock price, 3M/ })).toHaveAttribute("data-point-count", "2");
    fireEvent.click(screen.getByRole("button", { name: "1M" }));
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText(/not enough price history/i)).toBeVisible();
    rerender(<StockPriceChart symbol="XYZ" samples={sparse} currency="USD" locale="en-US" />);
    expect(screen.getByRole("img", { name: /XYZ stock price, 3M/ })).toBeVisible();
    rerender(<StockPriceChart symbol="ABC" samples={sparse} currency="USD" locale="en-US" />);
    expect(screen.getByRole("img", { name: /ABC stock price, 3M/ })).toBeVisible();
  });
  it("explains unrequested history without suggesting an ineffective refresh", () => {
    render(<StockPriceChart symbol="SMALL" currency="USD" locale="en-US" />);
    expect(screen.getByText(/history is not loaded for this holding/i)).toBeVisible();
    expect(screen.getByText(/up to ten largest equity holdings/i)).toBeVisible();
    expect(screen.queryByText(/refresh/i)).not.toBeInTheDocument();
  });
  it.each([
    ["unsupported", /does not provide stock-price history/i],
    ["unavailable", /price history could not load/i]
  ])("distinguishes %s history from an unrequested holding", (state, message) => {
    render(<StockPriceChart symbol="ABC" state={state} currency="USD" locale="en-US" />);
    expect(screen.getByText(message)).toBeVisible();
    expect(screen.queryByText(/history is not loaded for this holding/i)).not.toBeInTheDocument();
  });
  it("plots real samples, changes range, and inspects actual prices", () => {
    render(<StockPriceChart symbol="ABC" samples={samples} currency="USD" locale="en-US" />);
    expect(screen.getByRole("img", { name: /ABC stock price/ })).toHaveAttribute("data-point-count", "3");
    fireEvent.click(screen.getByRole("button", { name: "1Y" }));
    expect(screen.getByRole("img", { name: /ABC stock price/ })).toHaveAttribute("data-point-count", "4");
    fireEvent.change(screen.getByRole("slider", { name: "Inspect price date" }), { target: { value: "0" } });
    expect(screen.getByRole("status")).toHaveTextContent("$80.00");
    fireEvent.click(screen.getByRole("button", { name: "1W" }));
    expect(screen.getByRole("img", { name: /ABC stock price/ })).toHaveAttribute("data-point-count", "2");
    expect(screen.getByRole("status")).toHaveTextContent("$120.00");
    expect(screen.getByText(/not account performance/)).toBeVisible();
  });
  it("does not fabricate a trend from one sample", () => {
    render(<StockPriceChart symbol="ABC" samples={samples.slice(0, 1)} currency="USD" locale="en-US" />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText(/not enough price history/i)).toBeVisible();
  });
});
