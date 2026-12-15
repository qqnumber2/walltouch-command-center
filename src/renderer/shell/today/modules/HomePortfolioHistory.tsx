import { PortfolioSparkline } from "../../portfolio/StockPriceChart";
import { historyGeometry, type PriceSample } from "../../portfolio/portfolioCharts";

/** A labeled preview of reported stock closes, never inferred account performance. */
export function HomePortfolioHistory({ samples, label, currency, locale }: { samples: readonly PriceSample[]; label: string; currency: string; locale: string }) {
  const geometry = historyGeometry(samples);
  if (!geometry) return null;
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  const date = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  const first = geometry.points[0]!, last = geometry.points.at(-1)!;
  return <div className="today-portfolio-history">
    <div className="today-portfolio-history-plot">
      <PortfolioSparkline samples={samples} label={label} />
      <div className="today-portfolio-history-axis" aria-label="Stock price scale"><span>{money.format(geometry.maximum)}</span><span>{money.format(geometry.minimum)}</span></div>
    </div>
    <div className="today-portfolio-history-dates"><time dateTime={first.at}>{date.format(new Date(first.at))}</time><span>Daily closes</span><time dateTime={last.at}>{date.format(new Date(last.at))}</time></div>
  </div>;
}
