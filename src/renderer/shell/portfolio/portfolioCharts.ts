export interface AllocationValue { label: string; value: number | null }
export interface AllocationSegment { label: string; value: number; percent: number; offset: number }
export interface PriceSample { at: string; value: number }
export interface PlotPoint extends PriceSample { x: number; y: number }
export const priceHistoryRanges = { "1W": 7, "1M": 30, "3M": 90, "1Y": 366, "All": Infinity } as const;
export type PriceHistoryRange = keyof typeof priceHistoryRanges;

export function samplesInRange(points: readonly PriceSample[], range: PriceHistoryRange): readonly PriceSample[] {
  const last = points.at(-1);
  return last ? points.filter(point => Date.parse(point.at) >= Date.parse(last.at) - priceHistoryRanges[range] * 86_400_000) : [];
}

// Start with one month, widening only when it would hide usable reported history.
// Callers pass the validated, sorted points from historyGeometry.
export function defaultHistoryRange(points: readonly PriceSample[]): PriceHistoryRange {
  return (["1M", "3M", "1Y", "All"] as const).find(range => samplesInRange(points, range).length >= 2) ?? "1M";
}
export function allocationSegments(items: readonly AllocationValue[], limit = 6): { total: number; excluded: number; segments: AllocationSegment[] } {
  const totals = new Map<string, number>();
  let excluded = 0;
  for (const item of items) {
    if (item.value === null || !Number.isFinite(item.value) || item.value <= 0) { excluded++; continue; }
    totals.set(item.label, (totals.get(item.label) ?? 0) + item.value);
  }
  const ranked = [...totals].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
  const total = ranked.reduce((sum, item) => sum + item.value, 0);
  if (!Number.isFinite(total) || total <= 0) return { total: 0, excluded, segments: [] };
  const count = Math.max(2, Math.floor(limit));
  const visible = ranked.length > count ? [...ranked.slice(0, count - 1), { label: "Other", value: ranked.slice(count - 1).reduce((sum, item) => sum + item.value, 0) }] : ranked;
  let offset = 0;
  const segments = visible.map(item => { const percent = item.value / total * 100; const segment = { ...item, percent, offset }; offset += percent; return segment; });
  return { total, excluded, segments };
}

export function historyGeometry(samples: readonly PriceSample[]): { points: PlotPoint[]; line: string; area: string; minimum: number; maximum: number } | null {
  const valid = new Map<number, PriceSample>();
  for (const sample of samples) {
    const time = Date.parse(sample.at);
    if (Number.isFinite(time) && Number.isFinite(sample.value)) valid.set(time, sample);
  }
  const sorted = [...valid].sort(([a], [b]) => a - b);
  if (sorted.length < 2) return null;
  const start = sorted[0]![0], end = sorted.at(-1)![0];
  const values = sorted.map(([, sample]) => sample.value);
  const low = Math.min(...values), high = Math.max(...values);
  const padding = low === high ? Math.max(Math.abs(low) * .02, 1) : (high - low) * .08;
  const minimum = low - padding, maximum = high + padding;
  const points = sorted.map(([time, sample]) => ({ ...sample, x: (time - start) / (end - start) * 1000, y: (maximum - sample.value) / (maximum - minimum) * 240 }));
  const line = points.map((point, index) => `${index ? "L" : "M"}${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(" ");
  return { points, line, area: `${line} L1000,240 L0,240 Z`, minimum, maximum };
}
