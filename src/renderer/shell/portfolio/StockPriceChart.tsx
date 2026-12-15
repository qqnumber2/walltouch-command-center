import { useId, useMemo, useState } from "react";
import { defaultHistoryRange, historyGeometry, priceHistoryRanges, samplesInRange, type PriceHistoryRange, type PriceSample } from "./portfolioCharts";
import "./PortfolioCharts.css";
interface StockPriceChartProps { symbol: string; samples?: readonly PriceSample[]; currency: string; locale: string; state?: string; quotePrice?: number | null; cached?: boolean }
export function StockPriceChart(props: StockPriceChartProps) {
  return <StockPriceChartContent key={props.symbol} {...props} />;
}
function StockPriceChartContent({ symbol, samples = [], currency, locale, state, quotePrice, cached = false }: StockPriceChartProps) {
  const [selection, setSelection] = useState<{ symbol: string; range: PriceHistoryRange } | null>(null);
  const [inspection, setInspection] = useState<{ range: string; symbol: string; at: string } | null>(null);
  const id = useId().replace(/:/g, "");
  const history = useMemo(() => historyGeometry(samples), [samples]);
  const range = selection?.symbol === symbol ? selection.range : defaultHistoryRange(history?.points ?? []);
  const last = history?.points.at(-1);
  const geometry = useMemo(() => historyGeometry(samplesInRange(history?.points ?? [], range)), [history, range]);
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  const date = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const shortDate = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  const points = geometry?.points ?? [];
  const active = (inspection?.range === range && inspection.symbol === symbol ? points.find(point => point.at === inspection.at) : null) ?? points.at(-1);
  const first = points[0], end = points.at(-1);
  const change = first && end ? end.value - first.value : null;
  const percent = first && change !== null && first.value > 0 ? change / first.value * 100 : null;
  const hasQuote = typeof quotePrice === "number" && Number.isFinite(quotePrice) && quotePrice > 0;
  const quoteLabel = cached ? "Last saved quote" : "Latest reported quote";
  const inspect = (index: number) => { const point = points[index]; if (point) setInspection({ symbol, range, at: point.at }); };
  return <section className="portfolio-chart-card portfolio-stock-history" aria-label={`${symbol} stock chart`}>
    <header className="portfolio-chart-heading"><div><span className="kicker">STOCK PRICE · {symbol}</span><h2>Price history</h2></div><div className="portfolio-chart-tabs" aria-label="Price history range">{(Object.keys(priceHistoryRanges) as PriceHistoryRange[]).map(value => <button type="button" key={value} aria-pressed={range === value} onClick={() => { setSelection({ symbol, range: value }); setInspection(null); }}>{value}</button>)}</div></header>
    {(hasQuote || geometry) && <div className="portfolio-price-value">
      {hasQuote && <div className="portfolio-price-quote" role="group" aria-label={quoteLabel}><span>{quoteLabel}</span><strong>{money.format(quotePrice!)}</strong></div>}
      {geometry && end && <><div className="portfolio-history-close" role="group" aria-label="Latest chart close"><span>Chart close · <time dateTime={end.at}>{date.format(new Date(end.at))}</time></span><strong>{money.format(end.value)}</strong></div><span className={change !== null && change < 0 ? "portfolio-price-negative" : "portfolio-price-positive"}>{change !== null ? `${change >= 0 ? "+" : "−"}${money.format(Math.abs(change))}` : ""}{percent !== null ? ` (${percent >= 0 ? "+" : ""}${percent.toFixed(2)}%)` : ""} over shown period</span></>}
    </div>}
    {geometry && end && first && active ? <>
      <div className="portfolio-price-chart-frame"><svg className="portfolio-price-plot" viewBox="0 0 1000 240" preserveAspectRatio="none" role="img" aria-label={`${symbol} stock price, ${range}, ${points.length} daily prices`} data-point-count={points.length} onPointerMove={event => { const rect = event.currentTarget.getBoundingClientRect(); if (!rect.width) return; const x = (event.clientX - rect.left) / rect.width * 1000; let nearest = 0; for (let index = 1; index < points.length; index++) if (Math.abs(points[index]!.x - x) < Math.abs(points[nearest]!.x - x)) nearest = index; inspect(nearest); }}>
        <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--accent, #b9dc91)" stopOpacity=".25" /><stop offset="100%" stopColor="var(--accent, #b9dc91)" stopOpacity="0" /></linearGradient></defs>
        {[0, 120, 240].map(y => <line key={y} x1="0" x2="1000" y1={y} y2={y} className="portfolio-price-grid" />)}
        <path d={geometry.area} fill={`url(#${id})`} /><path className="portfolio-price-line" d={geometry.line} />
        <line x1={active.x} x2={active.x} y1="0" y2="240" stroke="currentColor" opacity=".4" strokeDasharray="4 5" />
        <circle cx={active.x} cy={active.y} r="4" fill="var(--accent, #b9dc91)" />
      </svg><div className="portfolio-price-axis" aria-hidden="true"><span>{money.format(geometry.maximum)}</span><span>{money.format((geometry.maximum + geometry.minimum) / 2)}</span><span>{money.format(geometry.minimum)}</span></div></div>
      <div className="portfolio-price-dates"><span>{shortDate.format(new Date(first.at))}</span><span>{shortDate.format(new Date(end.at))}</span></div>
      <div className="portfolio-price-inspect"><output role="status">{date.format(new Date(active.at))} · {money.format(active.value)}</output><input type="range" aria-label="Inspect price date" aria-valuetext={`${date.format(new Date(active.at))}, ${money.format(active.value)}`} min="0" max={points.length - 1} step="1" value={points.indexOf(active)} onChange={event => inspect(Number(event.target.value))} /></div>
    </> : <p className="portfolio-chart-note">{state === "unsupported" ? "This connection does not provide stock-price history." : state === "unavailable" ? "Price history could not load. Refresh your portfolio to try again." : samples.length === 0 && state === undefined ? "History is not loaded for this holding." : "Not enough price history for this range. Try a longer range."}</p>}
    <p className="portfolio-chart-note">Daily regular-session prices, split-adjusted; stock price, not account performance.{last ? ` Through ${date.format(new Date(last.at))}.` : " History is loaded for up to ten largest equity holdings."}{hasQuote ? " The reported quote is separate from these daily closes." : ""}{state === "partial" ? " Some dates are missing; only real reported prices are plotted." : ""}</p>
  </section>;
}
export function PortfolioSparkline({ samples, label }: { samples: readonly PriceSample[]; label: string }) {
  const geometry = historyGeometry(samples);
  const id = useId().replace(/:/g, "");
  if (!geometry) return null;
  return <svg className="portfolio-sparkline" viewBox="0 0 1000 240" preserveAspectRatio="none" role="img" aria-label={label} data-point-count={geometry.points.length}><defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--accent, #b9dc91)" stopOpacity=".22" /><stop offset="100%" stopColor="var(--accent, #b9dc91)" stopOpacity="0" /></linearGradient></defs><path d={geometry.area} fill={`url(#${id})`} /><path d={geometry.line} className="portfolio-price-line" /></svg>;
}
