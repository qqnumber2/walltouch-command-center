import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PortfolioRoute } from "./PortfolioRoute";

describe("PortfolioRoute", () => {
  it("passes the chosen holding quote and cached status to its chart", () => {
    const { rerender } = render(<PortfolioRoute locale="en-US" portfolio={moverPortfolio} connection={{ state: "live", updatedAt: null }} />);
    expect(screen.getByRole("group", { name: "Latest reported quote" })).toHaveTextContent("$1,000.00");
    rerender(<PortfolioRoute locale="en-US" portfolio={moverPortfolio} connection={{ state: "stale", updatedAt: null }} />);
    expect(screen.getByRole("group", { name: "Last saved quote" })).toHaveTextContent("$1,000.00");
    expect(screen.queryByRole("group", { name: "Latest reported quote" })).not.toBeInTheDocument();
  });
  it("explains unavailable stock graphs next to the chart navigation without inventing history", () => {
    render(<PortfolioRoute locale="en-US" portfolio={{ value: 200, change: null, changePercent: null, currency: "USD", asOf: "2026-09-10T16:00:00Z", holdingsState: "unsupported" }} />);
    const history = screen.getByRole("region", { name: "Stock price history" });
    expect(history).toHaveTextContent(/connection does not expose individual stocks/i);
    expect(within(history).queryByRole("img")).not.toBeInTheDocument();
  });

  it("jumps directly to the chosen graph inside WallTouch", async () => {
    const user = userEvent.setup();
    render(<PortfolioRoute locale="en-US" portfolio={moverPortfolio} />);
    const navigation = screen.getByRole("navigation", { name: "Portfolio graphs" });
    await user.click(within(navigation).getByRole("button", { name: "Allocation" }));
    expect(document.activeElement).toContainElement(screen.getByRole("region", { name: "Portfolio allocation" }));
    await user.click(within(navigation).getByRole("button", { name: "Price history" }));
    expect(document.activeElement).toContainElement(screen.getByRole("img", { name: /UP stock price/ }));
  });
  const moverHoldings = [
    { symbol: "UP", dayChange: 100, dayChangePercent: 10, totalChange: -200, totalChangePercent: -20 },
    { symbol: "DOWN", dayChange: -50, dayChangePercent: -5, totalChange: 400, totalChangePercent: 40 },
    { symbol: "FLAT", dayChange: 0, dayChangePercent: 0, totalChange: 0, totalChangePercent: 0 },
    { symbol: "MISSING", dayChange: null, dayChangePercent: null, totalChange: null, totalChangePercent: null }
  ].map(item => ({ ...item, name: null, quantity: 1, price: 1000, value: 1000,
    priceHistoryState: "available" as const, priceHistory: [{ at: "2026-09-01T00:00:00Z", value: 900 }, { at: "2026-09-10T00:00:00Z", value: 1000 }] }));
  const moverPortfolio = { value: 4000, change: null, changePercent: null, currency: "USD", asOf: "2026-09-10T16:00:00Z", holdings: moverHoldings };

  it("compares signed holding gains on one scale without treating missing returns as zero", () => {
    render(<PortfolioRoute locale="en-US" portfolio={moverPortfolio} />);
    const comparison = screen.getByRole("region", { name: "Holdings gain and loss" });
    const rows = within(comparison).getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent("UP");
    expect(rows[0]).toHaveTextContent("+$100.00");
    expect(rows[0]!.querySelector(".portfolio-mover-bar")).toHaveStyle({ left: "50%", width: "50%" });
    expect(rows[1]).toHaveTextContent("DOWN");
    expect(rows[1]!.querySelector(".portfolio-mover-bar")).toHaveStyle({ left: "25%", width: "25%" });
    expect(rows[2]).toHaveTextContent("FLAT");
    expect(rows[2]).toHaveTextContent("$0.00");
    expect(within(comparison).queryByText("MISSING")).not.toBeInTheDocument();
    expect(comparison).toHaveTextContent("1 holding has no return data");
    expect(comparison).toHaveTextContent(/not total account performance/);
  });

  it("switches the comparison to unrealized returns and opens the tapped stock chart in place", async () => {
    const user = userEvent.setup();
    render(<PortfolioRoute locale="en-US" portfolio={moverPortfolio} />);
    const comparison = screen.getByRole("region", { name: "Holdings gain and loss" });
    await user.click(within(comparison).getByRole("button", { name: "Unrealized" }));
    expect(within(comparison).getAllByRole("listitem")[0]).toHaveTextContent("DOWN");
    expect(within(comparison).getAllByRole("listitem")[0]).toHaveTextContent("+$400.00");
    await user.click(within(comparison).getByRole("button", { name: /DOWN.*\+\$400\.00/ }));
    expect(screen.getByRole("img", { name: /DOWN stock price/ })).toBeVisible();
    expect(screen.getByLabelText("Chart holding")).toHaveValue("DOWN");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("keeps zero-only comparisons finite and reports unavailable returns without plotting a fake bar", () => {
    const { rerender } = render(<PortfolioRoute locale="en-US" portfolio={{ ...moverPortfolio, holdings: [moverHoldings[2]!] }} />);
    const comparison = screen.getByRole("region", { name: "Holdings gain and loss" });
    expect(comparison.querySelector(".portfolio-mover-bar")).toHaveStyle({ left: "50%", width: "0%" });
    rerender(<PortfolioRoute locale="en-US" portfolio={{ ...moverPortfolio, holdings: [moverHoldings[3]!] }} />);
    expect(within(comparison).queryByRole("list")).not.toBeInTheDocument();
    expect(comparison).toHaveTextContent(/returns are unavailable/);
  });

  it("reveals every holding in a longer comparison instead of silently truncating it", async () => {
    const user = userEvent.setup();
    const holdings = Array.from({ length: 9 }, (_, index) => ({ ...moverHoldings[0]!, symbol: `STOCK${index}`, dayChange: 90 - index * 10 }));
    render(<PortfolioRoute locale="en-US" portfolio={{ ...moverPortfolio, holdings }} />);
    const comparison = screen.getByRole("region", { name: "Holdings gain and loss" });
    expect(within(comparison).getAllByRole("listitem")).toHaveLength(6);
    await user.click(within(comparison).getByRole("button", { name: "Show all 9 holdings" }));
    expect(within(comparison).getAllByRole("listitem")).toHaveLength(9);
    expect(within(comparison).getAllByRole("listitem")[8]).toHaveTextContent("STOCK8");
    expect(within(comparison).getByRole("button", { name: "Show largest 6 moves" })).toHaveAttribute("aria-expanded", "true");
  });

  it("opens real price history for the chosen holding without leaving WallTouch", async () => {
    const user = userEvent.setup();
    const holdings = ["ABC", "XYZ"].map((symbol, index) => ({ symbol, name: symbol, quantity: 1, price: 120, value: 120 - index, dayChange: null, dayChangePercent: null, totalChange: null, totalChangePercent: null, priceHistoryState: "available" as const, priceHistory: [{ at: "2026-09-01T00:00:00Z", value: 100 }, { at: "2026-09-10T00:00:00Z", value: 120 }] }));
    render(<PortfolioRoute locale="en-US" portfolio={{ value: 240, change: null, changePercent: null, currency: "USD", asOf: "2026-09-10T16:00:00Z", holdings }} />);
    expect(screen.getByRole("img", { name: /ABC stock price/ })).toBeVisible();
    await user.selectOptions(screen.getByLabelText("Chart holding"), "XYZ");
    expect(screen.getByRole("img", { name: /XYZ stock price/ })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Chart ABC" }));
    expect(screen.getByRole("img", { name: /ABC stock price/ })).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
  it("shows individual holdings and keeps absent prices unavailable", () => {
    render(<PortfolioRoute locale="en-US" portfolio={{ value: 250, change: null, changePercent: null, currency: "USD", asOf: "2026-09-03T16:00:00.000Z", holdingsState: "available", holdings: [{ symbol: "ABC", name: "Example company", quantity: 2.5, price: null, value: 250, dayChange: null, dayChangePercent: null, totalChange: 25, totalChangePercent: 11.11 }] }} />);
    const table = screen.getByRole("table", { name: "Equity holdings" });
    expect(table).toHaveTextContent("ABC");
    expect(table).toHaveTextContent("Example company");
    expect(table).toHaveTextContent("2.5");
    expect(table).toHaveTextContent("+$25.00 (+11.11%)");
    expect(table).toHaveTextContent("Unavailable");
  });
  it("retries a first-load provider outage without asking the user to authorize again", async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    const onConnect = vi.fn();
    const user = userEvent.setup();
    render(<PortfolioRoute portfolio={null} connection={{ state: "error", updatedAt: null }} onConnect={onConnect} onRefresh={onRefresh} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/unavailable/i);
    expect(screen.queryByRole("button", { name: /opens browser/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Refresh portfolio" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(onConnect).not.toHaveBeenCalled();
  });

  it("does not start authorization during an automatic provider refresh", async () => {
    const onConnect = vi.fn();
    const user = userEvent.setup();
    render(<PortfolioRoute portfolio={null} connection={{ state: "connecting", updatedAt: null }} onConnect={onConnect} onRefresh={vi.fn()} />);
    const connect = screen.getByRole("button", { name: "Refresh portfolio" });
    expect(connect).toBeDisabled();
    await user.click(connect);
    expect(onConnect).not.toHaveBeenCalled();
  });

  it("explains a failed refresh reported as a resolved stale provider status", async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    const portfolio = { value: 12500, change: null, changePercent: null, currency: "USD", asOf: "2026-09-03T16:00:00.000Z" };
    const user = userEvent.setup();
    const { rerender } = render(<PortfolioRoute portfolio={portfolio} connection={{ state: "live", updatedAt: portfolio.asOf }} onRefresh={onRefresh} />);
    await user.click(screen.getByRole("button", { name: "Refresh portfolio" }));
    rerender(<PortfolioRoute portfolio={portfolio} connection={{ state: "stale", updatedAt: portfolio.asOf }} onRefresh={onRefresh} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/unavailable/i);
    expect(screen.getByText("$12,500.00")).toBeVisible();
    expect(screen.getByRole("button", { name: "Refresh portfolio" })).toBeEnabled();
  });

  it("starts authorization only after a tap and prevents repeated connect requests", async () => {
    let finish!: () => void;
    const onConnect = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    const user = userEvent.setup();
    render(<PortfolioRoute portfolio={null} onConnect={onConnect} />);
    expect(onConnect).not.toHaveBeenCalled();
    const connect = screen.getByRole("button", { name: "Connect Robinhood — opens browser" });
    await user.click(connect);
    expect(screen.getByRole("status")).toHaveTextContent(/browser/i);
    expect(connect).toBeDisabled();
    await user.click(connect);
    expect(onConnect).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(connect).toBeEnabled();
  });

  it("offers reconnect alongside cached values and recovers from an authorization failure", async () => {
    const onConnect = vi.fn().mockRejectedValue(new Error("provider detail"));
    const user = userEvent.setup();
    render(<PortfolioRoute portfolio={{ value: 12500, change: null, changePercent: null, currency: "USD", asOf: "2026-09-03T16:00:00.000Z" }}
      connection={{ state: "needs-action", updatedAt: null }} onConnect={onConnect} />);
    await user.click(screen.getByRole("button", { name: "Reconnect Robinhood — opens browser" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/could not connect/i);
    expect(screen.getByText("$12,500.00")).toBeVisible();
    expect(screen.getByRole("button", { name: /Reconnect Robinhood/ })).toBeEnabled();
    expect(screen.queryByText("provider detail")).not.toBeInTheDocument();
  });

  it("refreshes in place and identifies the displayed account without offering browser launch", async () => {
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<PortfolioRoute portfolio={{ value: 12500, change: null, changePercent: null, currency: "USD", asOf: "2026-09-03T16:00:00.000Z" }}
      connection={{ state: "live", updatedAt: "2026-09-03T16:00:00.000Z" }} accountLabel="•••• 0000" onConnect={vi.fn()} onRefresh={onRefresh} />);
    expect(screen.getByText(/Account •••• 0000/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Refresh portfolio" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: /opens browser/ })).not.toBeInTheDocument();
  });

  it("renders a real WallTouch portfolio summary without an external-launch control", () => {
    render(<PortfolioRoute locale="en-US" portfolio={{
      value: 12_500,
      change: 325,
      changePercent: 2.67,
      currency: "USD",
      asOf: "2026-09-03T16:00:00.000Z"
    }} />);

    expect(screen.getByRole("heading", { name: "Portfolio" })).toBeVisible();
    expect(screen.getByText("$12,500.00")).toBeVisible();
    expect(screen.getByText("+$325.00 (+2.67%)")).toBeVisible();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /opens browser/ })).not.toBeInTheDocument();
  });

  it("is honest when no portfolio source is connected", () => {
    render(<PortfolioRoute locale="en-US" portfolio={null} />);

    expect(screen.getByRole("heading", { name: "Portfolio" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "No portfolio connected" })).toBeVisible();
    expect(screen.getByText(/Daily change appears only when Robinhood supplies it/i)).toBeVisible();
  });

  it("labels cached data and never invents daily change", () => {
    render(<PortfolioRoute locale="en-US" connection={{ state: "needs-action", updatedAt: "2026-09-03T16:00:00.000Z" }} portfolio={{
      value: 12_500,
      buyingPower: 1_250,
      assetClassValues: [{ assetClass: "stocks", value: 12_500 }],
      change: null,
      changePercent: null,
      currency: "USD",
      asOf: "2026-09-03T16:00:00.000Z"
    }} />);

    expect(screen.getByText("Daily change unavailable")).toBeVisible();
    expect(screen.getByText(/Cached ·/i)).toBeVisible();
    expect(screen.queryByText(/Updated ·/i)).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Asset mix/ })).toBeVisible();
    expect(screen.queryByRole("img", { name: /stock price/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Buying power/i)).toBeVisible();
    expect(screen.getByText("$1,250.00")).toBeVisible();
    expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
  });
});
