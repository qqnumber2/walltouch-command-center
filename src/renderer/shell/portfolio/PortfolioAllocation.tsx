export interface PortfolioAllocationProps {
  currency: string; locale: string;
  assets?: readonly { assetClass: string; value: number }[];
  holdings?: readonly { symbol: string; value: number | null }[];
}
export function PortfolioAllocation({ currency, locale, assets = [], holdings = [] }: PortfolioAllocationProps) {
  const [mode, setMode] = useState<"assets" | "stocks">(assets.some(item => item.value > 0) ? "assets" : "stocks");
  const [selected, setSelected] = useState<string | null>(null);
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  const percent = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  const data = allocationSegments(mode === "assets" ? assets.map(item => ({ label: item.assetClass.replace(/[_-]/g, " ").replace(/\b\w/g, character => character.toUpperCase()), value: item.value })) : holdings.map(item => ({ label: item.symbol, value: item.value })));
  const active = data.segments.find(item => item.label === selected);
  const title = mode === "assets" ? "Asset mix" : "Stock allocation";
  return <section className="portfolio-allocation portfolio-chart-card" aria-label="Portfolio allocation">
    <header className="portfolio-chart-heading"><div><span className="kicker">YOUR MONEY, AT A GLANCE</span><h2>Allocation</h2></div>
      <div className="portfolio-chart-tabs" aria-label="Allocation view">{(["assets", "stocks"] as const).map(value => <button type="button" key={value} aria-pressed={mode === value} onClick={() => { setMode(value); setSelected(null); }}>{value === "assets" ? "Asset mix" : "Stocks & ETFs"}</button>)}</div>
    </header>
    {data.segments.length ? <div className="portfolio-allocation-body"><div className="portfolio-donut-wrap">
      <svg className="portfolio-donut" viewBox="0 0 120 120" role="img" aria-label={`${title}: ${data.segments.map(item => `${item.label} ${percent.format(item.percent)}%`).join(", ")}`}>
        {data.segments.map((item, index) => <circle key={item.label} className={`portfolio-color-${index}`} cx="60" cy="60" r="46" pathLength="100" fill="none" strokeWidth={selected === item.label ? "12" : "10"} strokeDasharray={`${Math.max(.05, item.percent - .7)} ${100 - Math.max(.05, item.percent - .7)}`} strokeDashoffset={-item.offset} transform="rotate(-90 60 60)" />)}
      </svg>
      <div className="portfolio-donut-detail" role="status"><span>{active?.label ?? "Priced assets"}</span><strong>{active ? `${percent.format(active.percent)}%` : money.format(data.total)}</strong><small>{active ? money.format(active.value) : mode === "stocks" ? "Stocks & ETFs" : "Positive balances"}</small></div>
    </div><div className="portfolio-allocation-legend">{data.segments.map((item, index) => <button type="button" key={item.label} aria-pressed={selected === item.label} onClick={() => setSelected(selected === item.label ? null : item.label)}><i aria-hidden="true" className={`portfolio-color-${index}`} /><span>{item.label}<small>{money.format(item.value)}</small></span><strong>{percent.format(item.percent)}%</strong></button>)}</div></div> : <p className="portfolio-chart-note">No positive, priced balances are available for this view.</p>}
    <p className="portfolio-chart-note">Share of positive, priced {mode === "stocks" ? "equity holdings" : "asset balances"}; not net account value.{data.excluded > 0 ? " Unpriced or non-positive balances are excluded." : ""}</p>
  </section>;
}
import { useState } from "react";
import { allocationSegments } from "./portfolioCharts";
import "./PortfolioCharts.css";
