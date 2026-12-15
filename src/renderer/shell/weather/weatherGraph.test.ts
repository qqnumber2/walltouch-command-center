import { buildWeatherGraph } from "./weatherGraph";

describe("weather graph geometry", () => {
  const times = Array.from({ length: 5 }, (_, i) => `2026-09-19T${String(i + 12).padStart(2, "0")}:00:00Z`);
  it("leaves gaps for missing readings and keeps a zero reading", () => {
    const graph = buildWeatherGraph(times.map((at, i) => ({ at, value: [0, 20, null, 40, 80][i]! })), "precipitation");
    expect(graph.segments).toHaveLength(2);
    expect(graph.minimum).toBe(0);
    expect(graph.maximum).toBe(100);
    expect(graph.points).toHaveLength(4);
    expect(graph.segments[0]).toContain("0.0,118.0");
    expect(graph.segments[1]).toMatch(/^M750.0,/);
  });
  it("renders isolated valid points without connecting across missing data", () => {
    const graph = buildWeatherGraph(times.slice(0, 3).map((at, i) => ({ at, value: i === 1 ? null : 0 })), "uv");
    expect(graph.points).toHaveLength(2);
    expect(graph.segments.every(segment => !segment.includes("L"))).toBe(true);
    expect(graph.maximum).toBeGreaterThan(0);
  });
  it("handles all missing, one reading and flat temperatures without invalid coordinates", () => {
    expect(buildWeatherGraph([{ at: times[0]!, value: null }], "uv").points).toEqual([]);
    const one = buildWeatherGraph([{ at: times[0]!, value: 6.4 }], "uv");
    expect(one.points).toHaveLength(1);
    expect(JSON.stringify(one)).not.toMatch(/NaN|Infinity/);
    const flat = buildWeatherGraph(times.map(at => ({ at, value: 70 })), "temperature");
    expect(flat.maximum).toBeGreaterThan(flat.minimum);
    expect(flat.segments[0]).not.toMatch(/NaN|Infinity/);
  });
});
