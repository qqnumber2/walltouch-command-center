import { useState } from "react";
import type { RobinhoodHolding } from "../../../shared/robinhood";
import "./PortfolioMovers.css";

interface PortfolioMoversProps {
  holdings: readonly RobinhoodHolding[];
  currency: string;
  locale: string;
  selectedSymbol?: string;
  onSelect: (symbol: string) => void;
}

export function PortfolioMovers({ holdings, currency, locale, selectedSymbol, onSelect }: PortfolioMoversProps) {
  const [mode, setMode] = useState<"day" | "total">("day");
  const [expanded, setExpanded] = useState(false);
  const money = new Intl.NumberFormat(locale, { style: "currency", currency, signDisplay: "exceptZero" });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2, signDisplay: "exceptZero" });
  const rows = holdings.flatMap(holding => {
    const value = mode === "day" ? holding.dayChange : holding.totalChange;
    const rate = mode === "day" ? holding.dayChangePercent : holding.totalChangePercent;
    return value !== null && Number.isFinite(value)
      ? [{ symbol: holding.symbol, value, rate: rate !== null && Number.isFinite(rate) ? rate : null }] : [];
  }).sort((a, b) => Math.abs(b.value) - Math.abs(a.value) || a.symbol.localeCompare(b.symbol));
  const maximum = Math.max(...rows.map(row => Math.abs(row.value)), 0);
  const missing = holdings.length - rows.length;
  const visible = expanded ? rows : rows.slice(0, 6);

  return <section className="portfolio-chart-card portfolio-movers" aria-label="Holdings gain and loss">
    <header className="portfolio-chart-heading">
      <div><span className="kicker">WHAT'S MOVING YOUR HOLDINGS</span><h2>Gain &amp; loss</h2></div>
      <div className="portfolio-chart-tabs" aria-label="Holding returns period">
        <button type="button" aria-pressed={mode === "day"} onClick={() => setMode("day")}>Today</button>
        <button type="button" aria-pressed={mode === "total"} onClick={() => setMode("total")}>Unrealized</button>
      </div>
    </header>
    {rows.length > 0 ? <>
      <div className="portfolio-movers-scale" aria-hidden="true"><span>Loss</span><span>$0</span><span>Gain</span></div>
      <ul className="portfolio-movers-list" aria-label={mode === "day" ? "Daily holding changes" : "Unrealized holding returns"}>
        {visible.map(row => {
          const width = maximum > 0 ? Math.abs(row.value) / maximum * 50 : 0;
          const label = `${row.symbol} ${money.format(row.value)}${row.rate !== null ? ` (${percent.format(row.rate / 100)})` : ""}`;
          return <li key={row.symbol}>
            <button type="button" className="portfolio-mover-row" aria-label={`${label} — view stock chart`} aria-pressed={selectedSymbol === row.symbol} onClick={() => onSelect(row.symbol)}>
              <strong>{row.symbol}</strong>
              <span className="portfolio-mover-track" aria-hidden="true"><span className="portfolio-mover-bar" data-direction={row.value < 0 ? "loss" : row.value > 0 ? "gain" : "flat"} style={{ left: `${row.value < 0 ? 50 - width : 50}%`, width: `${width}%` }} /></span>
              <span className="portfolio-mover-value">{money.format(row.value)}{row.rate !== null && <small>{percent.format(row.rate / 100)}</small>}</span>
            </button>
          </li>;
        })}
      </ul>
      {rows.length > 6 && <button className="secondary-button portfolio-movers-more" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? "Show largest 6 moves" : `Show all ${rows.length} holdings`}</button>}
    </> : <p className="portfolio-chart-note">{mode === "day" ? "Daily" : "Unrealized"} holding returns are unavailable. Refresh your portfolio to try again.</p>}
    <p className="portfolio-chart-note">Estimated {mode === "day" ? "daily change" : "unrealized return"} on current stocks and ETFs, ranked by dollar move; not total account performance. Tap a holding for its stock chart.{missing > 0 ? ` ${missing} ${missing === 1 ? "holding has" : "holdings have"} no return data and ${missing === 1 ? "is" : "are"} excluded.` : ""}</p>
  </section>;
}
