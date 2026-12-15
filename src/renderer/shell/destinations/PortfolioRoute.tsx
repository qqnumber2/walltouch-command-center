import { ChartColumn, ChartLine, ChartPie, CircleDollarSign } from "lucide-react";
import { useId, useRef, useState, type JSX } from "react";
import type { ConnectionSnapshot, TodaySnapshot } from "../../../shared/contracts";
import { PortfolioPanel } from "../today/modules/TodayModules";
import { buildPortfolioState, buildPortfolioView } from "../today/TodayViewModel";
import { PortfolioAllocation } from "../portfolio/PortfolioAllocation";
import { StockPriceChart } from "../portfolio/StockPriceChart";
import { PortfolioMovers } from "../portfolio/PortfolioMovers";
import { historyGeometry } from "../portfolio/portfolioCharts";
import "./PortfolioRoute.css";

export interface PortfolioRouteProps {
  readonly portfolio: TodaySnapshot["portfolio"];
  readonly locale?: string;
  readonly connection?: ConnectionSnapshot["portfolio"];
  readonly accountLabel?: string | null;
  readonly authorizing?: boolean;
  readonly onConnect?: () => Promise<void>;
  readonly onRefresh?: () => Promise<void>;
}

export function PortfolioRoute({ portfolio, locale = navigator.language || "en-US", connection, accountLabel, authorizing = false, onConnect, onRefresh }: PortfolioRouteProps): JSX.Element {
  const pending = useRef(false);
  const [busy, setBusy] = useState<"connect" | "refresh" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const chartRegion = useRef<HTMLDivElement>(null);
  const returnsRegion = useRef<HTMLDivElement>(null);
  const allocationRegion = useRef<HTMLDivElement>(null);
  const graphId = useId();
  const showGraph = (element: HTMLDivElement | null): void => {
    if (!element) return;
    element.focus({ preventScroll: true });
    element.scrollIntoView?.({ behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth", block: "start" });
  };
  const currency = portfolio ? new Intl.NumberFormat(locale, { style: "currency", currency: portfolio.currency }) : null;
  const holdings = portfolio ? buildPortfolioView(portfolio, locale).holdings ?? [] : [];
  const rankedHoldings = [...(portfolio?.holdings ?? [])].sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity));
  const chartHolding = rankedHoldings.find(item => item.symbol === selectedSymbol) ?? rankedHoldings.find(item => historyGeometry(item.priceHistory ?? [])) ?? rankedHoldings[0];
  const cached = connection !== undefined && connection.state !== "live";
  const needsConnect = connection ? connection.state === "needs-action" || connection.state === "disconnected" : !portfolio;
  const providerBusy = connection?.state === "connecting";
  const providerUnavailable = connection?.state === "stale" || connection?.state === "offline" || connection?.state === "error";
  const run = async (kind: "connect" | "refresh", action: () => Promise<void>): Promise<void> => {
    if (pending.current || authorizing || providerBusy) return;
    pending.current = true;
    setBusy(kind);
    setError(null);
    try { await action(); }
    catch { setError(kind === "connect" ? "Could not connect to Robinhood. Try again, then finish approval in your browser." : "Could not refresh your portfolio. Your last available values remain below."); }
    finally { pending.current = false; setBusy(null); }
  };
  return (
    <div className="portfolio-route">
      <div className="portfolio-route-intro">
      <header className="stage-destination-heading portfolio-route-heading">
        <span className="portfolio-route-mark" aria-hidden="true"><CircleDollarSign /></span>
        <div><span className="kicker">MARKETS + HOLDINGS</span><h1>Portfolio</h1></div>
      </header>
      {(onConnect || onRefresh) && <section className="portfolio-route-connection" aria-label="Portfolio connection">
        <p>{accountLabel ? `Account ${accountLabel}.` : "Your Robinhood portfolio, here in WallTouch."} {portfolio ? "Showing one account, not combined account totals." : needsConnect ? "Connect once to load your default account. WallTouch does not place trades." : "Waiting for your account values. You can refresh here without signing in again."}</p>
        <div className="portfolio-route-actions">
          {needsConnect && onConnect && <button type="button" className="primary-button" disabled={busy !== null || authorizing || providerBusy} onClick={() => void run("connect", onConnect)}>{portfolio ? "Reconnect" : "Connect"} Robinhood — opens browser</button>}
          {!needsConnect && onRefresh && <button type="button" className="secondary-button" disabled={busy !== null || authorizing || providerBusy} onClick={() => void run("refresh", onRefresh)}>Refresh portfolio</button>}
        </div>
        {(busy || authorizing) && <p role="status">{busy === "refresh" ? "Refreshing portfolio…" : "Finish connecting in your browser, then return here. Values appear after Robinhood confirms access."}</p>}
        {providerBusy && !busy && !authorizing && <p role="status">Checking your Robinhood connection…</p>}
        {error && <p role="alert" className="field-error">{error}</p>}
        {!error && !busy && providerUnavailable && <p role="alert">Robinhood is temporarily unavailable. {portfolio ? "Showing your last available values; tap Refresh portfolio to retry." : "Tap Refresh portfolio to retry loading your account."}</p>}
      </section>}
      {portfolio && <nav className="portfolio-graph-navigation" aria-label="Portfolio graphs">
        <button type="button" aria-controls={`${graphId}-history`} onClick={() => showGraph(chartRegion.current)}><ChartLine aria-hidden="true" /><span>Price history</span></button>
        <button type="button" aria-controls={`${graphId}-returns`} disabled={!rankedHoldings.length} onClick={() => showGraph(returnsRegion.current)}><ChartColumn aria-hidden="true" /><span>Gain &amp; loss</span></button>
        <button type="button" aria-controls={`${graphId}-allocation`} onClick={() => showGraph(allocationRegion.current)}><ChartPie aria-hidden="true" /><span>Allocation</span></button>
      </nav>}
      </div>
      {portfolio
        ? <div className="portfolio-route-summary">
            <PortfolioPanel portfolio={buildPortfolioView(portfolio, locale, { cached })} status={buildPortfolioState(connection ?? { state: "live", updatedAt: portfolio.asOf })} variant="wide-editorial" />
            {portfolio.buyingPower !== undefined && <p className="portfolio-route-metric"><strong>Buying power</strong> {currency!.format(portfolio.buyingPower)}</p>}
            <div ref={chartRegion} id={`${graphId}-history`} tabIndex={-1} className="portfolio-chart-region">
              {chartHolding ? <>
              <label className="portfolio-chart-selector">Chart holding<select value={chartHolding.symbol} onChange={event => setSelectedSymbol(event.target.value)}>{rankedHoldings.map(item => <option key={item.symbol} value={item.symbol}>{item.symbol}{item.name ? ` — ${item.name}` : ""}</option>)}</select></label>
              <StockPriceChart symbol={chartHolding.symbol} samples={chartHolding.priceHistory} state={chartHolding.priceHistoryState} quotePrice={chartHolding.price} cached={cached} currency={portfolio.currency} locale={locale} />
              </> : <section className="portfolio-chart-card portfolio-history-empty" aria-label="Stock price history">
                <ChartLine aria-hidden="true" /><h2>Stock price history</h2>
                <p>{portfolio.holdingsState === "unsupported" ? "This connection does not expose individual stocks, so their price history cannot be charted. Your reported asset allocation is below." : portfolio.holdingsState === "available" ? "No equity holdings in this account. Your reported asset allocation is below." : "Holdings have not loaded yet. Refresh your portfolio to load stock graphs; your last reported asset allocation is below."}</p>
              </section>}
            </div>
            <div ref={returnsRegion} id={`${graphId}-returns`} tabIndex={-1} className="portfolio-graph-target">
              {rankedHoldings.length > 0 && <PortfolioMovers holdings={rankedHoldings} currency={portfolio.currency} locale={locale} selectedSymbol={chartHolding?.symbol} onSelect={symbol => { setSelectedSymbol(symbol); showGraph(chartRegion.current); }} />}
            </div>
            <div ref={allocationRegion} id={`${graphId}-allocation`} tabIndex={-1} className="portfolio-graph-target">
              <PortfolioAllocation currency={portfolio.currency} locale={locale} assets={portfolio.assetClassValues} holdings={portfolio.holdings} />
            </div>
            <section className="portfolio-holdings" aria-label="Your holdings">
              <h2>Equity holdings</h2>
              <p>Stocks and ETFs in this account; options and crypto are not included. Estimated gains use current shares, the previous close, and average cost. They exclude realized trades and cash flows. Missing prices and returns are shown as unavailable.</p>
              {holdings.length > 0 ? <div className="portfolio-holdings-scroll"><table aria-label="Equity holdings"><thead><tr><th>Holding</th><th>Shares</th><th>Price</th><th>Value</th><th>Today</th><th>Unrealized return</th></tr></thead><tbody>{holdings.map(holding => <tr key={holding.symbol}><th scope="row"><button type="button" className="portfolio-holding-select" aria-label={`Chart ${holding.symbol}`} aria-pressed={chartHolding?.symbol === holding.symbol} onClick={() => { setSelectedSymbol(holding.symbol); chartRegion.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }); }}><strong>{holding.symbol}</strong>{holding.name && <small>{holding.name}</small>}</button></th><td>{holding.quantity}</td><td>{holding.price}</td><td>{holding.value}</td><td>{holding.dayChange}</td><td>{holding.totalChange}</td></tr>)}</tbody></table></div> : <p>{portfolio.holdingsState === "available" ? "No equity holdings in this account." : portfolio.holdingsState === "unsupported" ? "This connection does not expose supported individual holdings." : "Individual holdings are unavailable. Refresh your portfolio to try again."}</p>}
              {portfolio.holdingsState === "partial" && <p>Robinhood returned a partial holdings list. Other positions may be missing.</p>}
              {portfolio.holdingsState === "unavailable" && holdings.length > 0 && <p>Holdings could not finish refreshing. Some values may be incomplete.</p>}
            </section>
          </div>
        : <div className="portfolio-route-empty">
            <CircleDollarSign aria-hidden="true" />
            <div><h2>{needsConnect ? "No portfolio connected" : "Portfolio not available yet"}</h2><p>WallTouch will show total value, buying power, and asset classes here. Daily change appears only when Robinhood supplies it.</p></div>
          </div>}
    </div>
  );
}
