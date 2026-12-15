import { describe, expect, it } from "vitest";
import { allocationSegments, historyGeometry } from "./portfolioCharts";

describe("portfolio chart data", () => {
  it("uses the displayed positive values as the allocation denominator, not net account value", () => {
    const result = allocationSegments([{ label: "Stocks", value: 300 }, { label: "Cash", value: 100 }, { label: "Debt", value: -50 }, { label: "Unknown", value: null }]);
    expect(result.total).toBe(400);
    expect(result.excluded).toBe(2);
    expect(result.segments.map(item => ({ label: item.label, percent: item.percent }))).toEqual([{ label: "Stocks", percent: 75 }, { label: "Cash", percent: 25 }]);
  });
  it("keeps the smallest allocations in a labelled remainder and avoids division by zero", () => {
    expect(allocationSegments([{ label: "A", value: 0 }]).segments).toEqual([]);
    const result = allocationSegments([{ label: "A", value: 50 }, { label: "B", value: 30 }, { label: "C", value: 20 }], 2);
    expect(result.segments.map(item => ({ label: item.label, value: item.value }))).toEqual([{ label: "A", value: 50 }, { label: "Other", value: 50 }]);
  });
  it("draws time-scaled real samples without inventing history or NaN for flat data", () => {
    expect(historyGeometry([{ at: "2026-09-01T00:00:00Z", value: 100 }])).toBeNull();
    const geometry = historyGeometry([{ at: "2026-09-01T00:00:00Z", value: 100 }, { at: "2026-09-02T00:00:00Z", value: 100 }, { at: "2026-09-05T00:00:00Z", value: 100 }]);
    expect(geometry?.points.map(point => point.x)).toEqual([0, 250, 1000]);
    expect(geometry?.points.map(point => point.y)).toEqual([120, 120, 120]);
    expect(geometry?.line).not.toMatch(/NaN|Infinity/);
  });
  it("sorts and deduplicates timestamps and rejects nonfinite history values", () => {
    const geometry = historyGeometry([{ at: "2026-09-02T00:00:00Z", value: 120 }, { at: "invalid", value: 200 }, { at: "2026-09-01T00:00:00Z", value: 100 }, { at: "2026-09-02T00:00:00Z", value: 130 }, { at: "2026-09-03T00:00:00Z", value: NaN }]);
    expect(geometry?.points.map(point => point.value)).toEqual([100, 130]);
  });
});
