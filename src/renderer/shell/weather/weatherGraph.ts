export type WeatherGraphMetric = "temperature" | "uv" | "precipitation";

/** Missing observations split the line; they are never converted to zero. */
export function buildWeatherGraph(readings: readonly { at: string; value: number | null }[], metric: WeatherGraphMetric) {
  const values = readings.flatMap(reading => reading.value === null ? [] : [reading.value]);
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 0;
  const minimum = metric === "temperature" ? low - (low === high ? 1 : 0) : 0;
  const maximum = metric === "precipitation" ? 100 : metric === "uv" ? Math.max(1, Math.ceil(high)) : high + (low === high ? 1 : 0);
  const start = readings[0] ? Date.parse(readings[0].at) : 0;
  const span = readings.length > 1 ? Math.max(1, Date.parse(readings.at(-1)!.at) - start) : 1;
  const segments: string[] = [];
  const points: { x: number; y: number }[] = [];
  let segment = "";
  for (const reading of readings) {
    if (reading.value === null) {
      if (segment) segments.push(segment);
      segment = "";
      continue;
    }
    const x = readings.length === 1 ? 500 : (Date.parse(reading.at) - start) / span * 1000;
    const y = 118 - (reading.value - minimum) / Math.max(1, maximum - minimum) * 100;
    points.push({ x, y });
    segment += `${segment ? " L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
  }
  if (segment) segments.push(segment);
  return { minimum, maximum, segments, points };
}
