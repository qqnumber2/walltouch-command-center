import { TouchEffectsEngine } from "./touchEffectsEngine";

it("expires every point and pulse within 300ms and bounds a long stroke", () => {
  const engine = new TouchEffectsEngine();
  expect(engine.sample(0)).toEqual({ points: [], pulses: [] });
  for (let i = 0; i < 500; i++) engine.addPoint(i * 3, i, i / 10);
  for (let i = 0; i < 20; i++) engine.addPulse(i, i, 50);
  const frame = engine.sample(60);
  expect(frame.points.length).toBeLessThanOrEqual(64);
  expect(frame.points.at(-1)).toMatchObject({ x: 1497, y: 499 });
  expect(frame.pulses.length).toBeLessThanOrEqual(4);
  expect(engine.sample(350)).toEqual({ points: [], pulses: [] });
});

it("rejects invalid samples, avoids stationary accumulation and clears canceled strokes", () => {
  const engine = new TouchEffectsEngine();
  engine.addPoint(10, 20, 10);
  engine.addPoint(10, 20, 11);
  engine.addPoint(NaN, 20, 12);
  engine.addPoint(20, 20, 9);
  expect(engine.sample(15).points).toHaveLength(1);
  engine.addPulse(10, 20, 15);
  engine.clear();
  expect(engine.sample(16)).toEqual({ points: [], pulses: [] });
});
